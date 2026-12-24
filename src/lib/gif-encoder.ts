/**
 * Lightweight, zero-dependency GIF89a animated encoder with Median-Cut 256-color
 * quantization and subtle 4x4 Bayer ordered dithering so twilight dusk gradients
 * and pet portraits stay smooth without banding.
 */

export interface GifEncodeOptions {
  width: number;
  height: number;
  /** Frame delay in centiseconds (1/100 s), e.g. 9 = 90 ms (~11 fps), or per-frame delays. */
  delayCs: number | readonly number[];
  /** Optional progress callback receiving 0..1. */
  onProgress?: (progress: number) => void;
}

const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Builds a 256-color palette across sampled pixels using perceptually weighted Median Cut. */
function buildPalette(frames: readonly ImageData[]): Uint8Array {
  const samples: Rgb[] = [];
  const totalPixels = frames[0]!.width * frames[0]!.height * frames.length;
  const stride = Math.max(4, Math.floor(totalPixels / 48000)) * 4;
  for (const frame of frames) {
    const data = frame.data;
    for (let i = 0; i < data.length; i += stride) {
      samples.push({ r: data[i]!, g: data[i + 1]!, b: data[i + 2]! });
    }
  }
  if (samples.length === 0) samples.push({ r: 12, g: 45, b: 60 });

  interface Bucket {
    items: Rgb[];
    range: number;
    channel: 'r' | 'g' | 'b';
  }

  const measure = (items: Rgb[]): Bucket => {
    let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
    for (const p of items) {
      if (p.r < minR) minR = p.r;
      if (p.r > maxR) maxR = p.r;
      if (p.g < minG) minG = p.g;
      if (p.g > maxG) maxG = p.g;
      if (p.b < minB) minB = p.b;
      if (p.b > maxB) maxB = p.b;
    }
    const rR = (maxR - minR) * 1.4;
    const rG = (maxG - minG) * 2.0;
    const rB = (maxB - minB) * 1.0;
    const range = Math.max(rR, rG, rB);
    const channel: 'r' | 'g' | 'b' = rG >= rR && rG >= rB ? 'g' : rR >= rB ? 'r' : 'b';
    return { items, range, channel };
  };

  const buckets: Bucket[] = [measure(samples)];
  while (buckets.length < 256) {
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < buckets.length; i++) {
      const b = buckets[i]!;
      if (b.items.length < 2 || b.range === 0) continue;
      const score = b.range * Math.sqrt(b.items.length);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    const target = buckets.splice(bestIdx, 1)[0]!;
    const ch = target.channel;
    target.items.sort((a, b) => a[ch] - b[ch]);
    const mid = target.items.length >> 1;
    buckets.push(measure(target.items.slice(0, mid)), measure(target.items.slice(mid)));
  }

  const palette = new Uint8Array(256 * 3);
  for (let i = 0; i < buckets.length; i++) {
    const items = buckets[i]!.items;
    let sr = 0, sg = 0, sb = 0;
    for (const p of items) {
      sr += p.r;
      sg += p.g;
      sb += p.b;
    }
    const n = Math.max(1, items.length);
    palette[i * 3] = Math.round(sr / n);
    palette[i * 3 + 1] = Math.round(sg / n);
    palette[i * 3 + 2] = Math.round(sb / n);
  }
  return palette;
}

/** Fast 5-bit RGB lookup table (32x32x32) mapping quantized colors to nearest palette index. */
function buildColorLut(palette: Uint8Array): Uint8Array {
  const lut = new Uint8Array(32 * 32 * 32);
  for (let r5 = 0; r5 < 32; r5++) {
    const r = (r5 << 3) | (r5 >> 2);
    for (let g5 = 0; g5 < 32; g5++) {
      const g = (g5 << 3) | (g5 >> 2);
      for (let b5 = 0; b5 < 32; b5++) {
        const b = (b5 << 3) | (b5 >> 2);
        let best = 0;
        let bestDist = Infinity;
        for (let i = 0; i < 256; i++) {
          const dr = r - palette[i * 3]!;
          const dg = g - palette[i * 3 + 1]!;
          const db = b - palette[i * 3 + 2]!;
          // Perceptually weighted Euclidean distance
          const dist = dr * dr * 2 + dg * dg * 4 + db * db * 1;
          if (dist < bestDist) {
            bestDist = dist;
            best = i;
          }
        }
        lut[(r5 << 10) | (g5 << 5) | b5] = best;
      }
    }
  }
  return lut;
}

function quantizeFrame(frame: ImageData, lut: Uint8Array): Uint8Array {
  const { width, height, data } = frame;
  const out = new Uint8Array(width * height);
  let p = 0;
  let o = 0;
  for (let y = 0; y < height; y++) {
    const rowOffset = (y & 3) << 2;
    for (let x = 0; x < width; x++) {
      const d = (BAYER_4X4[rowOffset | (x & 3)]! - 7.5) * 0.5;
      const r = Math.max(0, Math.min(255, data[p]! + d)) >> 3;
      const g = Math.max(0, Math.min(255, data[p + 1]! + d)) >> 3;
      const b = Math.max(0, Math.min(255, data[p + 2]! + d)) >> 3;
      out[o++] = lut[(r << 10) | (g << 5) | b]!;
      p += 4;
    }
  }
  return out;
}

/** Standard GIF variable-width LZW compressor with 8-bit minimum code size. */
function lzwEncode(indices: Uint8Array, out: number[]): void {
  const minCodeSize = 8;
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  out.push(minCodeSize);

  const subBlock: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const flushSubBlock = () => {
    if (subBlock.length === 0) return;
    out.push(subBlock.length);
    for (let i = 0; i < subBlock.length; i++) out.push(subBlock[i]!);
    subBlock.length = 0;
  };

  const emitCode = (code: number, size: number) => {
    bitBuf |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      subBlock.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
      if (subBlock.length === 255) flushSubBlock();
    }
  };

  // Flat hash table for fast prefix+byte lookup without GC churn
  const TABLE_SIZE = 8192;
  const keys = new Int32Array(TABLE_SIZE);
  const vals = new Int16Array(TABLE_SIZE);
  const resetTable = () => {
    keys.fill(-1);
  };

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  resetTable();
  emitCode(clearCode, codeSize);

  let prefix = indices[0] ?? 0;
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]!;
    const key = (prefix << 8) | k;
    let slot = ((key * 2654435761) >>> 19) & (TABLE_SIZE - 1);
    let found = -1;
    while (keys[slot] !== -1) {
      if (keys[slot] === key) {
        found = vals[slot]!;
        break;
      }
      slot = (slot + 1) & (TABLE_SIZE - 1);
    }

    if (found !== -1) {
      prefix = found;
    } else {
      emitCode(prefix, codeSize);
      if (nextCode < 4096) {
        keys[slot] = key;
        vals[slot] = nextCode++;
        if (nextCode > 1 << codeSize && codeSize < 12) codeSize++;
      } else {
        emitCode(clearCode, codeSize);
        resetTable();
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
      }
      prefix = k;
    }
  }

  emitCode(prefix, codeSize);
  // After receiving the final symbol, the decoder adds one more entry; if that reaches
  // 2^codeSize, it widens its reader before reading EOI.
  if (nextCode === 1 << codeSize && codeSize < 12) codeSize++;
  emitCode(eoiCode, codeSize);
  if (bitCount > 0) subBlock.push(bitBuf & 0xff);
  flushSubBlock();
  out.push(0); // Block terminator
}

const yieldFrame = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

export async function encodeGif(frames: readonly ImageData[], options: GifEncodeOptions): Promise<Blob> {
  if (frames.length === 0) throw new Error('no frames');
  const { width, height, delayCs, onProgress } = options;

  const palette = buildPalette(frames);
  onProgress?.(0.12);
  await yieldFrame();

  const lut = buildColorLut(palette);
  onProgress?.(0.24);
  await yieldFrame();

  const bytes: number[] = [];
  const writeStr = (s: string) => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
  };
  const writeU16 = (v: number) => {
    bytes.push(v & 0xff, (v >> 8) & 0xff);
  };

  // GIF89a header + Logical Screen Descriptor (global 256-color table)
  writeStr('GIF89a');
  writeU16(width);
  writeU16(height);
  bytes.push(0xf7, 0x00, 0x00); // GCT flag=1, color res=7, sort=0, size=7 (256 colors)
  for (let i = 0; i < palette.length; i++) bytes.push(palette[i]!);

  // Netscape 2.0 Application Extension for infinite looping
  bytes.push(0x21, 0xff, 0x0b);
  writeStr('NETSCAPE2.0');
  bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);

  for (let i = 0; i < frames.length; i++) {
    const indices = quantizeFrame(frames[i]!, lut);

    // Graphic Control Extension
    const frameDelay = Array.isArray(delayCs) ? (delayCs[i] ?? delayCs[delayCs.length - 1] ?? 9) : delayCs;
    bytes.push(0x21, 0xf9, 0x04, 0x04); // disposal=1 (do not dispose), no transparency
    writeU16(frameDelay);
    bytes.push(0x00, 0x00);

    // Image Descriptor
    bytes.push(0x2c);
    writeU16(0);
    writeU16(0);
    writeU16(width);
    writeU16(height);
    bytes.push(0x00); // No local color table

    lzwEncode(indices, bytes);

    onProgress?.(0.24 + ((i + 1) / frames.length) * 0.74);
    if (i % 3 === 2) await yieldFrame();
  }

  bytes.push(0x3b); // GIF trailer
  onProgress?.(1);
  return new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
}
