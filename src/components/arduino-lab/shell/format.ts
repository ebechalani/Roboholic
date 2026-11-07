/**
 * Small wordings of the lab's shell, kept as pure functions.
 */

/** The running clock of the top bar: millis() of the sketch as seconds, "12.3 s". */
export function formatRunTime(millis: number): string {
  const ms = Number.isFinite(millis) && millis > 0 ? millis : 0;
  return `${(Math.floor(ms / 100) / 10).toFixed(1)} s`;
}

/** "1 part", "3 parts". */
export function plural(count: number, one: string, many: string = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** What a tab's count badge shows: the number, "99+" beyond two digits, nothing for zero. */
export function badgeText(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  return count > 99 ? '99+' : String(Math.floor(count));
}
