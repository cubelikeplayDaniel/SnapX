// Scratch uses these exact values as dropdown sentinels. Localized labels are ordinary names.
const menuTargets = new Set(['_mouse_', '_stage_', '_edge_', '_myself_', '_random_']);
export function reservedSpriteName(name: string) {
  return menuTargets.has(name);
}
export function invalidSpriteName(name: string) {
  if (!name || name !== name.trim() || name === '.' || name === '..') return true;
  if (/[\\/\x00-\x1f\r\n]/.test(name)) return true;
  return reservedSpriteName(name);
}
export function invalidCostumeName(name: string) {
  return !name || name !== name.trim() || name === '.' || name === '..' || /[\\/\x00-\x1f\r\n]/.test(name);
}
