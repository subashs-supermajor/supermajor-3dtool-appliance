/**
 * Floor looks: a floor surface, a backdrop and a pool of light that sit behind
 * the model. The surfaces are drawn in code, so there are no image files.
 */

export type FloorCategory = 'Footwear' | 'Watches';
export const FLOOR_CATEGORIES: FloorCategory[] = ['Footwear', 'Watches'];

type Surface =
  | 'asphalt' | 'track' | 'wet' | 'concrete' | 'sand' | 'grass'
  | 'slate' | 'steel' | 'leather' | 'marble' | 'walnut' | 'gloss';

export interface FloorLook {
  id: string;
  category: FloorCategory;
  name: string;
  surface: Surface;
  /** CSS background behind the floor. */
  backdrop: string;
  /** The backdrop's top, horizon and bottom colours. */
  sky: string[];
  /** Colour of the light pool under the model, as "r,g,b". */
  light: string;
  /** How strong that light is, 0 to 1. */
  glow: number;
  /** A dark backdrop: the stage's icons switch to their light style. */
  dark: boolean;
}

const sky = (top: string, horizon: string, bottom: string) => ({
  sky: [top, horizon, bottom],
  backdrop: `linear-gradient(180deg, ${top} 0%, ${horizon} 52%, ${bottom} 100%)`,
});

export const FLOOR_LOOKS: FloorLook[] = [
  // Footwear
  { id: 'shoe-asphalt', category: 'Footwear', name: 'Cracked asphalt', surface: 'asphalt', ...sky('#0b0b0b', '#333333', '#101010'), light: '255,150,80', glow: 0.34, dark: true },
  { id: 'shoe-track', category: 'Footwear', name: 'Running track', surface: 'track', ...sky('#8fc3ee', '#eaf4fb', '#d9c9bd'), light: '255,246,225', glow: 0.3, dark: false },
  { id: 'shoe-wet', category: 'Footwear', name: 'Neon wet street', surface: 'wet', ...sky('#07061a', '#2a1546', '#08070f'), light: '150,120,255', glow: 0.28, dark: true },
  { id: 'shoe-concrete', category: 'Footwear', name: 'Studio concrete', surface: 'concrete', ...sky('#cfcfcd', '#f2f2f0', '#dcdcda'), light: '255,255,255', glow: 0.35, dark: false },
  { id: 'shoe-sand', category: 'Footwear', name: 'Desert sunset', surface: 'sand', ...sky('#5b3a66', '#f2a362', '#8a5236'), light: '255,190,110', glow: 0.34, dark: true },
  { id: 'shoe-grass', category: 'Footwear', name: 'Morning turf', surface: 'grass', ...sky('#a9d2e8', '#eef6ea', '#9db38d'), light: '255,250,200', glow: 0.26, dark: false },

  // Watches
  { id: 'watch-slate', category: 'Watches', name: 'Black slate', surface: 'slate', ...sky('#050506', '#26282c', '#0a0a0c'), light: '205,220,255', glow: 0.34, dark: true },
  { id: 'watch-steel', category: 'Watches', name: 'Brushed steel', surface: 'steel', ...sky('#aeb4bb', '#eef1f4', '#c3c8ce'), light: '235,244,255', glow: 0.36, dark: false },
  { id: 'watch-leather', category: 'Watches', name: 'Dark leather', surface: 'leather', ...sky('#120b07', '#4a3022', '#170e09'), light: '255,185,115', glow: 0.32, dark: true },
  { id: 'watch-marble', category: 'Watches', name: 'White marble', surface: 'marble', ...sky('#e9e7e4', '#ffffff', '#efedea'), light: '255,255,255', glow: 0.25, dark: false },
  { id: 'watch-walnut', category: 'Watches', name: 'Walnut', surface: 'walnut', ...sky('#2b221d', '#8a705c', '#35291f'), light: '255,214,160', glow: 0.3, dark: true },
  { id: 'watch-gloss', category: 'Watches', name: 'Gloss black', surface: 'gloss', ...sky('#000000', '#1d1d20', '#000000'), light: '255,255,255', glow: 0.42, dark: true },
];

export const findFloorLook = (id?: string): FloorLook | undefined => FLOOR_LOOKS.find((l) => l.id === id);

// ── Painting ─────────────────────────────────────────────────────────────────

const S = 2048;

/** The same "random" numbers every time, so a floor always looks the same. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

type Ctx = CanvasRenderingContext2D;
type Rnd = () => number;

const fill = (c: Ctx, color: string) => {
  c.fillStyle = color;
  c.fillRect(0, 0, S, S);
};

/** Small light and dark specks. */
const grain = (c: Ctx, r: Rnd, count: number, size: number, light: string, dark: string) => {
  for (let i = 0; i < count; i++) {
    c.fillStyle = r() > 0.5 ? light : dark;
    const s = 1 + r() * size;
    c.fillRect(r() * S, r() * S, s, s);
  }
};

/** Large soft patches. */
const blotches = (c: Ctx, r: Rnd, count: number, radius: number, rgb: string, alpha: number) => {
  for (let i = 0; i < count; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = radius * (0.3 + r());
    const g = c.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g;
    c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
};

/** Wandering lines: cracks and marble veins. */
const veins = (c: Ctx, r: Rnd, count: number, color: string, width: number, steps: number) => {
  c.strokeStyle = color;
  c.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    let x = r() * S;
    let y = r() * S;
    let a = r() * Math.PI * 2;
    c.lineWidth = width * (0.4 + r());
    c.beginPath();
    c.moveTo(x, y);
    for (let s = 0; s < steps; s++) {
      a += (r() - 0.5) * 0.9;
      x += Math.cos(a) * 26;
      y += Math.sin(a) * 26;
      c.lineTo(x, y);
    }
    c.stroke();
  }
};

const SURFACES: Record<Surface, (c: Ctx, r: Rnd) => void> = {
  asphalt: (c, r) => {
    fill(c, '#434343');
    blotches(c, r, 70, 240, '0,0,0', 0.28);
    grain(c, r, 45000, 3, 'rgba(255,255,255,0.22)', 'rgba(0,0,0,0.35)');
    veins(c, r, 16, 'rgba(10,10,10,0.9)', 5, 36);
  },
  track: (c, r) => {
    fill(c, '#b3503a');
    grain(c, r, 60000, 3, 'rgba(255,190,170,0.35)', 'rgba(60,10,0,0.3)');
    c.fillStyle = 'rgba(255,255,255,0.85)';
    for (let x = 164; x < S; x += 344) c.fillRect(x, 0, 14, S);
  },
  wet: (c, r) => {
    fill(c, '#14131c');
    grain(c, r, 30000, 3, 'rgba(180,190,255,0.16)', 'rgba(0,0,0,0.4)');
    blotches(c, r, 14, 260, '255,50,170', 0.4);
    blotches(c, r, 14, 260, '40,210,255', 0.36);
    for (let i = 0; i < 700; i++) {
      c.fillStyle = r() > 0.5 ? 'rgba(255,90,200,0.12)' : 'rgba(90,220,255,0.12)';
      c.fillRect(r() * S, r() * S, 2 + r() * 3, 30 + r() * 120);
    }
  },
  concrete: (c, r) => {
    fill(c, '#b9b8b4');
    blotches(c, r, 140, 220, '90,88,82', 0.16);
    blotches(c, r, 90, 180, '255,255,255', 0.18);
    grain(c, r, 30000, 2, 'rgba(255,255,255,0.3)', 'rgba(60,60,55,0.25)');
  },
  sand: (c, r) => {
    fill(c, '#c99a62');
    c.lineWidth = 9;
    for (let y = 0; y < S; y += 46) {
      const phase = r() * 6;
      c.strokeStyle = y % 92 ? 'rgba(120,70,30,0.28)' : 'rgba(255,220,170,0.32)';
      c.beginPath();
      for (let x = 0; x <= S; x += 32) c.lineTo(x, y + Math.sin(x / 170 + phase) * 22);
      c.stroke();
    }
    grain(c, r, 45000, 2, 'rgba(255,235,200,0.45)', 'rgba(100,60,20,0.3)');
  },
  grass: (c, r) => {
    fill(c, '#4c7a32');
    blotches(c, r, 90, 260, '20,50,10', 0.25);
    c.lineWidth = 3;
    const greens = ['#6fa343', '#3d6427', '#8bbd57', '#54863a'];
    for (let i = 0; i < 26000; i++) {
      const x = r() * S;
      const y = r() * S;
      c.strokeStyle = greens[Math.floor(r() * greens.length)];
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + (r() - 0.5) * 12, y - 6 - r() * 16);
      c.stroke();
    }
  },
  slate: (c, r) => {
    fill(c, '#2a2d31');
    blotches(c, r, 130, 200, '0,0,0', 0.3);
    blotches(c, r, 60, 200, '150,165,185', 0.12);
    grain(c, r, 26000, 2, 'rgba(200,215,235,0.18)', 'rgba(0,0,0,0.35)');
    veins(c, r, 12, 'rgba(190,200,215,0.18)', 3, 24);
  },
  steel: (c, r) => {
    fill(c, '#b7bcc2');
    for (let i = 0; i < 5200; i++) {
      c.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.28)' : 'rgba(70,76,84,0.2)';
      c.fillRect(r() * S - 200, r() * S, 80 + r() * 460, 1 + r() * 2);
    }
  },
  leather: (c, r) => {
    fill(c, '#3d261a');
    blotches(c, r, 90, 220, '0,0,0', 0.25);
    c.strokeStyle = 'rgba(0,0,0,0.38)';
    c.lineWidth = 2.5;
    for (let i = 0; i < 15000; i++) {
      c.beginPath();
      c.ellipse(r() * S, r() * S, 6 + r() * 11, 4 + r() * 8, r() * 3, 0, Math.PI * 2);
      c.stroke();
    }
    grain(c, r, 18000, 2, 'rgba(255,200,160,0.2)', 'rgba(0,0,0,0.3)');
  },
  marble: (c, r) => {
    fill(c, '#eceae6');
    blotches(c, r, 80, 320, '150,148,142', 0.14);
    veins(c, r, 16, 'rgba(120,120,125,0.45)', 6, 60);
    veins(c, r, 40, 'rgba(130,130,135,0.25)', 2, 30);
  },
  walnut: (c, r) => {
    const width = 232;
    for (let x = 0; x < S; x += width) {
      c.fillStyle = ['#5a3a24', '#4c301d', '#65432a'][Math.floor(r() * 3)];
      c.fillRect(x, 0, width, S);
      c.lineWidth = 2;
      for (let i = 0; i < 26; i++) {
        const gx = x + r() * width;
        const phase = r() * 6;
        c.strokeStyle = r() > 0.4 ? 'rgba(25,12,4,0.38)' : 'rgba(215,165,110,0.2)';
        c.beginPath();
        for (let y = 0; y <= S; y += 64) c.lineTo(gx + Math.sin(y / 260 + phase) * 16, y);
        c.stroke();
      }
      c.fillStyle = 'rgba(10,5,0,0.6)';
      c.fillRect(x, 0, 4, S);
    }
  },
  gloss: (c, r) => {
    fill(c, '#0c0c0e');
    blotches(c, r, 24, 340, '120,130,150', 0.1);
  },
};

/** The floor as a round picture that fades out at its edge. */
export const paintFloor = (look: FloorLook, size: number): HTMLCanvasElement => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.scale(size / S, size / S);
  SURFACES[look.surface](c, seeded(9137));

  const mid = S / 2;
  const disc = (stops: [number, string][]) => {
    const g = c.createRadialGradient(mid, mid, 0, mid, mid, mid);
    stops.forEach(([at, color]) => g.addColorStop(at, color));
    c.fillStyle = g;
    c.fillRect(0, 0, S, S);
  };
  // Darker away from the model, then the light pool on top.
  disc([[0.25, 'rgba(0,0,0,0)'], [0.9, `rgba(0,0,0,${look.dark ? 0.55 : 0.1})`]]);
  disc([[0, `rgba(${look.light},${look.glow})`], [0.55, `rgba(${look.light},0)`]]);
  // Fade the rim into the backdrop.
  c.globalCompositeOperation = 'destination-in';
  disc([[0.5, 'rgba(0,0,0,1)'], [0.98, 'rgba(0,0,0,0)']]);
  return canvas;
};
