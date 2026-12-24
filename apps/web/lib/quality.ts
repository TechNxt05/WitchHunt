import { useEffect, useState } from 'react';

/** `full` and `light` are live 3D; `still` is a painted picture of the scene. */
export type Quality = 'full' | 'light' | 'still';
export type QualityChoice = 'auto' | Quality;

const QUALITY_KEY = 'witches_quality';
const MOTION_KEY = 'witches_reduced_motion';
const CHANGED = 'witches:display-changed';

export function readDisplay(): { choice: QualityChoice; reducedMotion: boolean } {
  if (typeof window === 'undefined') return { choice: 'auto', reducedMotion: false };
  const saved = localStorage.getItem(QUALITY_KEY);
  return {
    choice: saved === 'full' || saved === 'light' || saved === 'still' ? saved : 'auto',
    reducedMotion: localStorage.getItem(MOTION_KEY) === 'true',
  };
}

export function saveDisplay(choice: QualityChoice, reducedMotion: boolean) {
  localStorage.setItem(QUALITY_KEY, choice);
  localStorage.setItem(MOTION_KEY, String(reducedMotion));
  window.dispatchEvent(new Event(CHANGED));
}

/** What the graphics hardware can carry. */
function graphics(): Quality {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'still';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (/SwiftShader|llvmpipe|Basic Render/i.test(name)) return 'still';
    const shared = /Intel(?!.*Arc)|Mali|Adreno|PowerVR|Radeon\(TM\) (Vega )?\d* ?Graphics|Vega/i.test(name);
    return shared ? 'light' : 'full';
  } catch {
    return 'still';
  }
}
let hardware: Quality | null = null;

function resolve(): Quality {
  const { choice, reducedMotion } = readDisplay();
  const calm = reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.toggleAttribute('data-calm', calm);
  hardware ??= graphics();
  // Software drawing can be forced on, but a missing WebGL cannot.
  if (hardware === 'still' && choice === 'auto') return 'still';
  if (choice !== 'auto') return calm ? 'still' : choice;
  if (calm) return 'still';
  const small = matchMedia('(max-width: 820px), (pointer: coarse)').matches;
  return small || (navigator.hardwareConcurrency ?? 8) <= 4 ? 'light' : hardware;
}

/** Null until the browser has been inspected, so the server and client agree. */
export function useQuality(): Quality | null {
  const [quality, setQuality] = useState<Quality | null>(null);
  useEffect(() => {
    const update = () => setQuality(resolve());
    update();
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    motion.addEventListener('change', update);
    window.addEventListener(CHANGED, update);
    return () => {
      motion.removeEventListener('change', update);
      window.removeEventListener(CHANGED, update);
    };
  }, []);
  return quality;
}
