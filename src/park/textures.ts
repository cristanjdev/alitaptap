import * as THREE from 'three';

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Capiz shell panes: pearl squares in a thin wooden grid, warmer in the middle. */
export function capizTexture(): THREE.CanvasTexture {
  return canvasTexture(64, (ctx, size) => {
    const glow = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size * 0.7);
    glow.addColorStop(0, '#FFF6DC');
    glow.addColorStop(1, '#F1DFB8');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#C9B48E';
    ctx.lineWidth = 2;
    for (let i = 0; i <= size; i += size / 4) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
  });
}

/** Soft round glow for lantern halos and the plaza lamp. */
export function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(128, (ctx, size) => {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255, 224, 138, 0.9)');
    gradient.addColorStop(0.35, 'rgba(244, 201, 93, 0.35)');
    gradient.addColorStop(1, 'rgba(244, 201, 93, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  });
}

/** Layered tropical acacia / balete bark with deep fissures and warm sunlit ridges. */
export function barkTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(512, (ctx, size) => {
    ctx.fillStyle = '#5B3E2B';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 240; i++) {
      const x = (i / 240) * size;
      const mod = i % 5;
      ctx.strokeStyle = mod === 0 ? '#26160D' : mod === 1 ? '#3B2518' : mod === 2 ? '#75523B' : '#856046';
      ctx.globalAlpha = mod === 0 ? 0.48 : 0.24 + ((i * 19) % 10) * 0.03;
      ctx.lineWidth = mod === 0 ? 3.6 : 1.8 + (i % 4);
      ctx.beginPath();
      for (let y = 0; y <= size; y += 16) {
        const w = Math.sin((y / size) * Math.PI * 2 * 2 + i * 0.73) * 6.5 + Math.cos((y / size) * Math.PI * 2 * 4 + i * 0.31) * 2.2;
        if (y === 0) ctx.moveTo(x + w, y);
        else ctx.lineTo(x + w, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#24140B';
    for (let i = 0; i < 42; i++) {
      const kx = (i * 97) % (size - 20);
      const ky = (i * 131) % (size - 8);
      ctx.fillRect(kx, ky, 14 + (i % 18), 2.5);
    }
    ctx.globalAlpha = 1;
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  return tex;
}

/** Mottled tropical leaf canopy texture matching the close-up remembrance shrine tree. */
export function foliageTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(256, (ctx, size) => {
    ctx.fillStyle = '#335E46';
    ctx.fillRect(0, 0, size, size);
    const shades = ['#214131', '#2B513D', '#3B6B4F', '#4A7C5C', '#1D392B'];
    for (let i = 0; i < 360; i++) {
      const x = (i * 73) % size;
      const y = (i * 137) % size;
      const rx = 8 + (i % 10);
      const ry = 4 + (i % 5);
      const rot = ((i * 29) % 314) / 100;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          if (x + ox < -20 || x + ox > size + 20 || y + oy < -20 || y + oy > size + 20) continue;
          ctx.save();
          ctx.translate(x + ox, y + oy);
          ctx.rotate(rot);
          ctx.fillStyle = shades[i % shades.length]!;
          ctx.globalAlpha = 0.52;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }
    ctx.globalAlpha = 1;
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

/** Seamless dusk island meadow grass texture with soft organic gradients and fine grass strokes. */
export function grassTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(512, (ctx, size) => {
    ctx.fillStyle = '#395E42';
    ctx.fillRect(0, 0, size, size);
    // Soft radial organic moss & clover tonal variations (no hard circular edges)
    const patches: [string, string][] = [
      ['rgba(40, 72, 52, 0.34)', 'rgba(40, 72, 52, 0)'],
      ['rgba(74, 114, 78, 0.32)', 'rgba(74, 114, 78, 0)'],
      ['rgba(48, 84, 58, 0.3)', 'rgba(48, 84, 58, 0)'],
      ['rgba(86, 124, 84, 0.25)', 'rgba(86, 124, 84, 0)'],
    ];
    for (let i = 0; i < 64; i++) {
      const cx = (i * 89) % size;
      const cy = (i * 151) % size;
      const r = 42 + (i % 56);
      const [c0, c1] = patches[i % patches.length]!;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          if (cx + ox < -r || cx + ox > size + r || cy + oy < -r || cy + oy > size + r) continue;
          const grad = ctx.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
          grad.addColorStop(0, c0);
          grad.addColorStop(1, c1);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx + ox, cy + oy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // Dense fine woven grass blade texture & tiny clover/earth specks
    const blades = ['#58845B', '#284531', '#4A7451', '#659064', '#38583E'];
    for (let i = 0; i < 2400; i++) {
      const x = (i * 67 + (i % 13) * 19) % size;
      const y = (i * 113 + (i % 17) * 23) % size;
      const len = 5 + (i % 9);
      const ang = -Math.PI / 2 + (((i * 37) % 100) / 100 - 0.5) * 1.1;
      ctx.strokeStyle = blades[i % blades.length]!;
      ctx.globalAlpha = 0.36;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Warm Philippine garden flagstone / sandstone texture for the plaza and walking paths. */
export function stoneTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(512, (ctx, size) => {
    ctx.fillStyle = '#9D8666';
    ctx.fillRect(0, 0, size, size);
    const rows = 8;
    const rowH = size / rows;
    const tones = ['#CBB48E', '#C0A67F', '#D4BE98', '#B79E78', '#C6AF88'];
    for (let r = 0; r < rows; r++) {
      const cols = 4 + (r % 2);
      const colW = size / cols;
      const offset = (r % 2) * (colW * 0.45);
      for (let c = -1; c <= cols; c++) {
        const x = c * colW + offset;
        const y = r * rowH;
        const tone = tones[(r * 7 + c * 3 + 10) % tones.length]!;
        ctx.fillStyle = tone;
        ctx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
        // Subtle warm highlight along top-left stone bevel
        ctx.fillStyle = 'rgba(255, 248, 232, 0.14)';
        ctx.fillRect(x + 3, y + 3, colW - 6, 3);
        ctx.fillStyle = 'rgba(58, 42, 26, 0.14)';
        ctx.fillRect(x + 3, y + rowH - 5, colW - 6, 2);
      }
    }
    // Fine natural sandstone grain and tiny mossy crevices
    for (let i = 0; i < 650; i++) {
      const x = (i * 83) % size;
      const y = (i * 149) % size;
      ctx.fillStyle = i % 9 === 0 ? '#4B6746' : i % 2 === 0 ? '#7E684C' : '#E7D6B6';
      ctx.globalAlpha = i % 9 === 0 ? 0.24 : 0.16;
      ctx.fillRect(x, y, 2 + (i % 3), 2 + (i % 2));
    }
    ctx.globalAlpha = 1;
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Rippled dusk beach sand texture with soft shell speckles. */
export function sandTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(256, (ctx, size) => {
    ctx.fillStyle = '#C9AE84';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 10) {
      ctx.strokeStyle = y % 20 === 0 ? '#D9C29B' : '#B79A70';
      ctx.globalAlpha = 0.26;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 16) {
        const dy = Math.sin((x / size) * Math.PI * 2 * 2 + y * 0.08) * 2.5;
        if (x === 0) ctx.moveTo(x, y + dy);
        else ctx.lineTo(x, y + dy);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = i % 3 === 0 ? '#EFE0C4' : '#9B8059';
      ctx.globalAlpha = 0.24;
      ctx.fillRect((i * 59) % size, (i * 107) % size, 2, 2);
    }
    ctx.globalAlpha = 1;
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
