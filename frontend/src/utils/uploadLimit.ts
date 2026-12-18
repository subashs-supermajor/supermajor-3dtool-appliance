/**
 * The message to show when a 3D file is over the workspace's size limit
 * (Settings → 3D Spec Rules), or null when it may be used.
 */
export function uploadTooLargeMessage(file: Blob & { name?: string }, maxMb: number): string | null {
  if (!(maxMb > 0) || file.size <= maxMb * 1024 * 1024) return null;
  const mb = (file.size / (1024 * 1024)).toFixed(1);
  return `${file.name || 'This file'} is ${mb} MB. The limit is ${maxMb} MB, set by your admin in Settings → 3D Spec Rules.`;
}
