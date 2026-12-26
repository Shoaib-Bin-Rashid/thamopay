/** Parses "1250" or "1,250.50" taka into paisa without floating point. Returns null if invalid. */
export function parseTaka(input: string): number | null {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(input.trim().replaceAll(',', ''));
  if (!match) return null;
  const minor = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return minor > 0 ? minor : null;
}

export function formatTaka(minor: number): string {
  const abs = Math.abs(minor);
  const taka = Math.trunc(abs / 100).toLocaleString('en-IN');
  const paisa = abs % 100;
  return `${minor < 0 ? '-' : ''}Tk ${taka}${paisa ? `.${String(paisa).padStart(2, '0')}` : ''}`;
}
