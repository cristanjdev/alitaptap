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
