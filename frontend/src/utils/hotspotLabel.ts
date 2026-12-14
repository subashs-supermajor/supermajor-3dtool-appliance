/**
 * The name shown for a hotspot: its own title, or "Hotspot N" when it has
 * none. Older hotspots were named "Hotspot #N"; they are shown without the "#".
 */
/** True for the automatic names ("Hotspot 1", or the older "Hotspot #1"), which the Title box leaves empty. */
export function isAutoHotspotName(label: string | undefined | null): boolean {
  return /^\s*Hotspot\s*#?\s*\d+\s*$/i.test(label || '');
}

export function hotspotLabel(label: string | undefined | null, index: number): string {
  const name = (label || '').trim();
  if (!name) return `Hotspot ${index + 1}`;
  return name.replace(/^Hotspot\s*#\s*(\d+)$/i, 'Hotspot $1');
}
