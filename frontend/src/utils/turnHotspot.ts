import type { HotspotItem } from '../types';

/** "1m 2m 3m" turned about the vertical axis. */
export function turnVector(value: string, degrees: number): string {
  const parts = value.trim().split(/\s+/);
  const [x, y, z] = parts.map(parseFloat);
  if (parts.length !== 3 || ![x, y, z].every(Number.isFinite)) return value;
  const a = (degrees * Math.PI) / 180;
  const round = (n: number) => Math.round(n * 1e6) / 1e6 + 0;
  const unit = (p: string) => p.replace(/^[-+\d.e]+/i, '');
  return [x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a)]
    .map((n, i) => `${round(n)}${unit(parts[i])}`)
    .join(' ');
}

/** A hotspot moved with the model it sits on, along with its saved camera view. */
export function turnHotspot<T extends HotspotItem>(h: T, degrees: number): T {
  return {
    ...h,
    position: turnVector(h.position, degrees),
    normal: turnVector(h.normal, degrees),
    ...(h.cameraTarget ? { cameraTarget: turnVector(h.cameraTarget, degrees) } : {}),
    ...(h.cameraOrbit
      ? { cameraOrbit: h.cameraOrbit.replace(/^\s*(-?[\d.]+)deg/, (_, t) => `${(parseFloat(t) + degrees) % 360}deg`) }
      : {}),
  };
}
