/**
 * Small HEX <-> RGB <-> HSV conversion helpers backing the custom color
 * picker (saturation/value square + hue rail). No external color library is
 * used elsewhere in this project, so these are kept minimal and dependency-free.
 */

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface HSV {
  h: number; // 0-360
  s: number; // 0-100
  v: number; // 0-100
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Parses a hex color string ("#rgb", "#rrggbb", with or without "#") into RGB. Falls back to black on invalid input. */
export function hexToRgb(hex: string): RGB {
  let h = (hex || '').trim().replace('#', '');
  if (h.length === 3) {
    h = h
      .split('')
      .map((c) => c + c)
      .join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(h)) {
    return { r: 0, g: 0, b: 0 };
  }
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16),
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function rgbToHsv({ r, g, b }: RGB): HSV {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  const v = max;

  return { h, s: s * 100, v: v * 100 };
}

export function hsvToRgb({ h, s, v }: HSV): RGB {
  const sn = clamp(s, 0, 100) / 100;
  const vn = clamp(v, 0, 100) / 100;
  const hn = ((h % 360) + 360) % 360;

  const c = vn * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = vn - c;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hn < 60) [r, g, b] = [c, x, 0];
  else if (hn < 120) [r, g, b] = [x, c, 0];
  else if (hn < 180) [r, g, b] = [0, c, x];
  else if (hn < 240) [r, g, b] = [0, x, c];
  else if (hn < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

export function hexToHsv(hex: string): HSV {
  return rgbToHsv(hexToRgb(hex));
}

export function hsvToHex(hsv: HSV): string {
  return rgbToHex(hsvToRgb(hsv));
}

/** True if a hex color is perceptually dark (used to auto-flip light/dark UI chrome). */
export function isHexDark(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  // Perceived luminance (ITU-R BT.601)
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return luma < 128;
}

/** Whether a CSS gradient is dark on average, judged from the hex colours it lists. */
export function isGradientDark(gradient: string): boolean {
  const stops = gradient.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g);
  if (!stops || stops.length === 0) return false;
  const luma =
    stops.reduce((sum, hex) => {
      const { r, g, b } = hexToRgb(hex);
      return sum + 0.299 * r + 0.587 * g + 0.114 * b;
    }, 0) / stops.length;
  return luma < 128;
}

// Common color dictionary for resolving friendly color names
const COLOR_PALETTE: { name: string; hex: string; r: number; g: number; b: number }[] = [
  { name: 'White', hex: '#FFFFFF', r: 255, g: 255, b: 255 },
  { name: 'Cream', hex: '#FFFAEE', r: 255, g: 250, b: 238 },
  // { name: 'Soft Gray', hex: '#F1F0EE', r: 241, g: 240, b: 238 },
  { name: 'Light Gray', hex: '#EDEDED', r: 237, g: 237, b: 237 },
  { name: 'Silver', hex: '#D6D6D6', r: 214, g: 214, b: 214 },
  { name: 'Cool Gray', hex: '#B4B4B4', r: 180, g: 180, b: 180 },
  { name: 'Slate Gray', hex: '#7A7A7A', r: 122, g: 122, b: 122 },
  { name: 'Charcoal', hex: '#3A3A3A', r: 58, g: 58, b: 58 },
  { name: 'Dark Gray', hex: '#242424', r: 36, g: 36, b: 36 },
  { name: 'Jet Black', hex: '#1A1A1A', r: 26, g: 26, b: 26 },
  { name: 'Black', hex: '#000000', r: 0, g: 0, b: 0 },
  { name: 'Off White', hex: '#F4F3EF', r: 244, g: 243, b: 239 },
  { name: 'Red', hex: '#FF0000', r: 255, g: 0, b: 0 },
  { name: 'Crimson', hex: '#DC143C', r: 220, g: 20, b: 60 },
  { name: 'Coral', hex: '#FF7F50', r: 255, g: 127, b: 80 },
  { name: 'Orange', hex: '#FFA500', r: 255, g: 165, b: 0 },
  { name: 'Amber', hex: '#FFBF00', r: 255, g: 191, b: 0 },
  { name: 'Gold', hex: '#FFD700', r: 255, g: 215, b: 0 },
  { name: 'Yellow', hex: '#FFFF00', r: 255, g: 255, b: 0 },
  { name: 'Lime', hex: '#00FF00', r: 0, g: 255, b: 0 },
  { name: 'Olive', hex: '#808000', r: 128, g: 128, b: 0 },
  { name: 'Green', hex: '#008000', r: 0, g: 128, b: 0 },
  { name: 'Emerald', hex: '#50C878', r: 80, g: 200, b: 120 },
  { name: 'Mint', hex: '#98FF98', r: 152, g: 255, b: 152 },
  { name: 'Teal', hex: '#008080', r: 0, g: 128, b: 128 },
  { name: 'Cyan', hex: '#00FFFF', r: 0, g: 255, b: 255 },
  { name: 'Sky Blue', hex: '#87CEEB', r: 135, g: 206, b: 235 },
  { name: 'Blue', hex: '#0000FF', r: 0, g: 0, b: 255 },
  { name: 'Royal Blue', hex: '#4169E1', r: 65, g: 105, b: 225 },
  { name: 'Navy', hex: '#000080', r: 0, g: 0, b: 128 },
  { name: 'Indigo', hex: '#4B0082', r: 75, g: 0, b: 130 },
  { name: 'Purple', hex: '#800080', r: 128, g: 0, b: 128 },
  { name: 'Violet', hex: '#EE82EE', r: 238, g: 130, b: 238 },
  { name: 'Magenta', hex: '#FF00FF', r: 255, g: 0, b: 255 },
  { name: 'Pink', hex: '#FFC0CB', r: 255, g: 192, b: 203 },
  { name: 'Rose', hex: '#FF007F', r: 255, g: 0, b: 127 },
  { name: 'Brown', hex: '#A52A2A', r: 165, g: 42, b: 42 },
  { name: 'Maroon', hex: '#800000', r: 128, g: 0, b: 0 },
  { name: 'Beige', hex: '#F5F5DC', r: 245, g: 245, b: 220 },
  { name: 'Peach', hex: '#FFDAB9', r: 255, g: 218, b: 185 },
];

export function getColorName(hex?: string): string {
  if (!hex) return 'White';
  const clean = hex.trim().toUpperCase();
  
  // Exact match first
  const exact = COLOR_PALETTE.find((c) => c.hex.toUpperCase() === clean);
  if (exact) return exact.name;

  if (clean === '#0D0D0D') return 'Black';

  // Find nearest color using weighted Euclidean distance
  const rgb = hexToRgb(clean);
  let closest = COLOR_PALETTE[0];
  let minDistance = Infinity;

  for (const entry of COLOR_PALETTE) {
    const dr = rgb.r - entry.r;
    const dg = rgb.g - entry.g;
    const db = rgb.b - entry.b;
    const dist = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
    if (dist < minDistance) {
      minDistance = dist;
      closest = entry;
    }
  }

  return closest.name;
}

