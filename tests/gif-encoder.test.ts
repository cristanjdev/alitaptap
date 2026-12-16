import { describe, expect, it } from 'vitest';
import { encodeGif } from '../src/lib/gif-encoder.ts';
import { shareCardBio } from '../src/lib/share-card.ts';

function makeFrame(width: number, height: number, fill: (x: number, y: number) => [number, number, number]): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = fill(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { width, height, data, colorSpace: 'srgb' } as ImageData;
}

/** Minimal strict GIF89a parser + LZW decoder to verify our encoder produces valid frames. */
function decodeGifFrames(bytes: Uint8Array): { width: number; height: number; delays: number[]; framePixelCounts: number[] } {
  const sig = String.fromCharCode(...bytes.slice(0, 6));
  expect(sig).toBe('GIF89a');
  const width = bytes[6]! | (bytes[7]! << 8);
  const height = bytes[8]! | (bytes[9]! << 8);
  const packed = bytes[10]!;
  expect(packed & 0x80).toBe(0x80); // Global color table present
  const gctSize = 3 * (1 << ((packed & 0x07) + 1));

  let pos = 13 + gctSize;
  const delays: number[] = [];
  const framePixelCounts: number[] = [];

  while (pos < bytes.length) {
    const intro = bytes[pos++]!;
    if (intro === 0x3b) break; // Trailer
    if (intro === 0x21) {
      const label = bytes[pos++]!;
      if (label === 0xf9) {
        const blockSize = bytes[pos++]!;
        expect(blockSize).toBe(4);
        pos += 1; // packed
        delays.push(bytes[pos]! | (bytes[pos + 1]! << 8));
        pos += 3; // delay (2) + transparent idx (1)
        expect(bytes[pos++]!).toBe(0); // terminator
      } else {
        while (bytes[pos]! !== 0) pos += 1 + bytes[pos]!;
        pos++;
      }
      continue;
    }
    if (intro === 0x2c) {
      pos += 4; // left, top
      const fw = bytes[pos]! | (bytes[pos + 1]! << 8);
      const fh = bytes[pos + 2]! | (bytes[pos + 3]! << 8);
      expect(fw).toBe(width);
      expect(fh).toBe(height);
      pos += 5; // w, h, packed

      const minCodeSize = bytes[pos++]!;
      const clearCode = 1 << minCodeSize;
      const eoiCode = clearCode + 1;

      const stream: number[] = [];
      while (bytes[pos]! !== 0) {
        const len = bytes[pos++]!;
        for (let i = 0; i < len; i++) stream.push(bytes[pos++]!);
      }
      pos++; // block terminator

      let bitPos = 0;
      const readCode = (size: number): number => {
        let val = 0;
        for (let b = 0; b < size; b++) {
          const byteIdx = (bitPos + b) >> 3;
          const bitIdx = (bitPos + b) & 7;
          val |= ((stream[byteIdx]! >> bitIdx) & 1) << b;
        }
        bitPos += size;
        return val;
      };

      let codeSize = minCodeSize + 1;
      let dict: number[][] = [];
      const resetDict = () => {
        dict = Array.from({ length: clearCode }, (_, i) => [i]);
        dict.push([], []); // clear, eoi
        codeSize = minCodeSize + 1;
      };
      resetDict();

      let pixels = 0;
      let prev: number[] | null = null;
      while (true) {
        const code = readCode(codeSize);
        if (code === clearCode) {
          resetDict();
          prev = null;
          continue;
        }
        if (code === eoiCode) break;

        let entry: number[];
        if (code < dict.length) {
          entry = dict[code]!;
        } else if (code === dict.length && prev) {
          entry = [...prev, prev[0]!];
        } else {
          throw new Error(`Invalid LZW code ${code} (dict size ${dict.length})`);
        }
        pixels += entry.length;

        if (prev && dict.length < 4096) {
          dict.push([...prev, entry[0]!]);
          if (dict.length === 1 << codeSize && codeSize < 12) codeSize++;
        }
        prev = entry;
      }
      framePixelCounts.push(pixels);
      continue;
    }
    throw new Error(`Unexpected GIF block 0x${intro.toString(16)}`);
  }

  return { width, height, delays, framePixelCounts };
}

describe('encodeGif', () => {
  it('encodes multi-frame looping GIF89a with valid LZW streams and per-frame delays', async () => {
    const frames = [
      makeFrame(32, 24, (x, y) => [8 + x * 4, 27 + y * 5, 41 + x * 3]),
      makeFrame(32, 24, (x, y) => [244 - x * 3, 201 - y * 4, 93 + x * 2]),
      makeFrame(32, 24, (x, y) => [20 + ((x * 17 + y * 31) % 220), 60 + ((x * 23) % 180), 90 + ((y * 19) % 150)]),
    ];
    const progressValues: number[] = [];
    const blob = await encodeGif(frames, {
      width: 32,
      height: 24,
      delayCs: [8, 9, 14],
      onProgress: (p) => progressValues.push(p),
    });

    expect(blob.type).toBe('image/gif');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(bytes[bytes.length - 1]).toBe(0x3b);
    expect(String.fromCharCode(...bytes)).toContain('NETSCAPE2.0');

    const decoded = decodeGifFrames(bytes);
    expect(decoded.width).toBe(32);
    expect(decoded.height).toBe(24);
    expect(decoded.delays).toEqual([8, 9, 14]);
    expect(decoded.framePixelCounts).toEqual([32 * 24, 32 * 24, 32 * 24]);
    expect(progressValues[progressValues.length - 1]).toBe(1);
  });

  it('handles LZW clear-code resets cleanly on high-entropy frames exceeding 4096 dictionary codes', async () => {
    // 140x90 = 12,600 pseudo-random pixels guaranteed to overflow the 12-bit LZW table
    const frame = makeFrame(140, 90, (x, y) => {
      const h = (x * 73856093) ^ (y * 19349663);
      return [(h >>> 16) & 255, (h >>> 8) & 255, h & 255];
    });
    const blob = await encodeGif([frame], { width: 140, height: 90, delayCs: 10 });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const decoded = decodeGifFrames(bytes);
    expect(decoded.framePixelCounts).toEqual([140 * 90]);
  });
});

describe('shareCardBio', () => {
  it('formats natural single-sentence memorial descriptions', () => {
    expect(shareCardBio({ kind: 'Pug', place: 'Abra', years: '2026' })).toBe('A Pug from Abra, remembered in 2026.');
    expect(shareCardBio({ kind: 'Aspin', place: 'Cebu', years: '2014–2026' })).toBe(
      'An Aspin from Cebu, remembered 2014–2026.',
    );
    expect(shareCardBio({ kind: 'Cat', place: null, years: '' })).toBe('A Cat, forever loved and remembered.');
    expect(shareCardBio({ kind: '', place: 'Quezon City', years: '2025' })).toBe(
      'A beloved companion from Quezon City, remembered in 2025.',
    );
  });
});
