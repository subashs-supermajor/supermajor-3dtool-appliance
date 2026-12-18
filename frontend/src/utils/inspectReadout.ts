import { formatModelSize } from './formatSize.ts';
import type { GeometryStats } from './meshStats.ts';

/**
 * The Inspect panel's readout: each figure, whether it is fine, and what the
 * best value is (shown when you hover the row).
 */
export type ReadoutStatus = 'pass' | 'warn' | 'fail';

export interface ReadoutRow {
  key: string;
  title: string;
  value: string;
  status: ReadoutStatus;
  /** Plain-words note shown on hover: the best value, and yours. */
  tip: string;
}

export interface ReadoutInput {
  mb: number;
  tris: number;
  materials: number;
  drawCalls?: number;
  geometry?: (GeometryStats & { textures: number; lines: number }) | null;
  budget: number;
  category: string;
}

/** Best values for fast web and AR. Warn above `best`, fail above `fail`. */
export const LIMITS = {
  budgetMin: 10000,
  budgetMax: 120000,
  materials: { best: 10, fail: 25 },
  fileMb: { best: 8, fail: 20 },
  textures: { best: 8, fail: 16 },
  drawCalls: { best: 50, fail: 100 },
  loadSecs: { best: 3, fail: 5 },
  /** Download speed behind the load-time estimate, MB per second (about 12 Mbit/s). */
  mbPerSec: 1.5,
} as const;

const n = (v: number) => Math.round(v).toLocaleString('en-US');

function judge(value: number, best: number, fail: number): ReadoutStatus {
  if (value > fail) return 'fail';
  if (value > best) return 'warn';
  return 'pass';
}

export function loadSeconds(mb: number): number {
  return mb > 0 ? mb / LIMITS.mbPerSec : 0;
}

function countRow(
  key: string,
  title: string,
  value: number,
  best: number,
  fail: number,
  what: string,
  unit = ''
): ReadoutRow {
  const status = judge(value, best, fail);
  const bestText = best === 0 ? 'none' : `${n(best)}${unit} or fewer`;
  const tip =
    status === 'pass'
      ? `Good. Best: ${bestText}, ${what}. You have ${n(value)}${unit}.`
      : `Best: ${bestText}, ${what}. You have ${n(value)}${unit}${best === 0 ? '' : `, ${n(value - best)} over`}.`;
  return { key, title, value: `${n(value)}${unit}`, status, tip };
}

export function buildReadout(input: ReadoutInput): { geometry: ReadoutRow[]; shapes: ReadoutRow[]; delivery: ReadoutRow[] } {
  const { mb, tris, materials, drawCalls, geometry: g, budget, category } = input;

  const trisRow = countRow('triangles', 'Triangles', tris, budget, budget * 2, `for the ${category} category`);

  const budgetStatus: ReadoutStatus = budget > LIMITS.budgetMax || budget < LIMITS.budgetMin ? 'warn' : 'pass';
  const budgetRow: ReadoutRow = {
    key: 'budget',
    title: 'Budget',
    value: n(budget),
    status: budgetStatus,
    tip:
      budgetStatus === 'pass'
        ? `Good. Best budget is ${n(LIMITS.budgetMin)} to ${n(LIMITS.budgetMax)} triangles. Yours is ${n(budget)}.`
        : `Best budget: ${n(LIMITS.budgetMin)} to ${n(LIMITS.budgetMax)} triangles for fast web and AR. Yours is ${n(budget)}.`,
  };

  const matRow = countRow('materials', 'Materials', materials, LIMITS.materials.best, LIMITS.materials.fail, 'as each material can add a draw call');

  const sizeStatus = judge(mb, LIMITS.fileMb.best, LIMITS.fileMb.fail);
  const sizeRow: ReadoutRow = {
    key: 'size',
    title: 'File size',
    value: formatModelSize(mb),
    status: sizeStatus,
    tip:
      sizeStatus === 'pass'
        ? `Good. Best is up to ${LIMITS.fileMb.best} MB. This file is ${formatModelSize(mb)}.`
        : `Best: ${LIMITS.fileMb.best} MB or less. This file is ${formatModelSize(mb)}.`,
  };

  const texRow: ReadoutRow = g
    ? countRow('textures', 'Textures', g.textures, LIMITS.textures.best, LIMITS.textures.fail, 'different pictures on the model')
    : { key: 'textures', title: 'Textures', value: '…', status: 'pass', tip: 'Counting…' };

  const unknown = (key: string, title: string): ReadoutRow => ({ key, title, value: '…', status: 'pass', tip: 'Counting…' });

  const vertRow = g ? countRow('vertices', 'Vertices', g.vertices, budget, budget * 2, 'for this budget') : unknown('vertices', 'Vertices');
  const edgeRow = g ? countRow('edges', 'Edges', g.edges, Math.round(budget * 1.5), Math.round(budget * 3), 'for this budget') : unknown('edges', 'Edges');
  const lineRow = g ? countRow('lines', 'Lines', g.lines, 0, 1000, 'as lines do not show in AR') : unknown('lines', 'Lines');

  const shapes: ReadoutRow[] = g
    ? [
        countRow('triFaces', 'Triangles (faces)', g.triangleFaces, budget, budget * 2, 'for this budget'),
        countRow('quads', 'Quadrilaterals', g.quadFaces, Math.floor(budget / 2), budget, 'for this budget (a quad is two triangles)'),
        (() => {
          const row = countRow('ngons', 'N-gons (5+ sides)', g.ngonFaces, 0, Number.MAX_SAFE_INTEGER, 'as N-gons are split into triangles unevenly');
          if (g.ngonFaces > 0) row.tip += ` The largest has ${g.largestNgon} sides.`;
          return row;
        })(),
      ]
    : [unknown('triFaces', 'Triangles (faces)'), unknown('quads', 'Quadrilaterals'), unknown('ngons', 'N-gons (5+ sides)')];

  const secs = loadSeconds(mb);
  const loadStatus = judge(secs, LIMITS.loadSecs.best, LIMITS.loadSecs.fail);
  const loadRow: ReadoutRow = {
    key: 'load',
    title: 'Load time, 4G',
    value: `${secs.toFixed(1)} s`,
    status: loadStatus,
    tip: `Best: under ${LIMITS.loadSecs.best} s. Estimated as file size (${formatModelSize(mb)}) at about ${LIMITS.mbPerSec} MB per second. Yours: ${secs.toFixed(1)} s.`,
  };

  const callsRow: ReadoutRow =
    drawCalls === undefined
      ? { key: 'calls', title: 'Draw calls', value: '—', status: 'pass', tip: 'Not counted yet.' }
      : countRow('calls', 'Draw calls', drawCalls, LIMITS.drawCalls.best, LIMITS.drawCalls.fail, 'on phones (one per mesh per material)');

  return {
    geometry: [trisRow, budgetRow, matRow, sizeRow, texRow, vertRow, edgeRow, lineRow],
    shapes,
    delivery: [loadRow, callsRow],
  };
}
