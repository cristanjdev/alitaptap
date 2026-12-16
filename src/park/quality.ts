/**
 * How much 3D this device gets. Without WebGL 2, or with data saver on, the park starts as
 * the list (plan: weak devices and low-data mode get the 2D map and list). Phones and small
 * computers get fewer fireflies and a lower pixel ratio; the scene also steps the pixel
 * ratio down on its own if frames run slow. This stands in for detect-gpu, whose benchmark
 * files would have to be self-hosted.
 */
export interface Quality {
  webgl2: boolean;
  saveData: boolean;
  tier: 'high' | 'low' | 'none';
  dpr: number;
  fireflies: number;
  antialias: boolean;
}

interface NavigatorHints {
  connection?: { saveData?: boolean };
  deviceMemory?: number;
}

export function detectQuality(): Quality {
  let webgl2 = false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    webgl2 = gl !== null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webgl2 = false;
  }
  const hints = navigator as Navigator & NavigatorHints;
  const saveData = hints.connection?.saveData === true;
  const cores = navigator.hardwareConcurrency || 4;
  const memory = hints.deviceMemory ?? 8;
  const phone = window.matchMedia('(pointer: coarse)').matches;
  const low = phone || cores <= 4 || memory <= 4;
  const tier = !webgl2 ? 'none' : low ? 'low' : 'high';
  return {
    webgl2,
    saveData,
    tier,
    dpr: tier === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : Math.min(window.devicePixelRatio || 1, 1.25),
    fireflies: tier === 'high' ? 520 : 220,
    antialias: tier === 'high',
  };
}
