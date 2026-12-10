const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function nowIso() {
  return new Date().toISOString();
}

// 'YYYY-MM-DD' (KST)
export function kstDateString(date = new Date()) {
  return new Date(date.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

// KST 기준 하루의 [시작, 끝) UTC ISO
export function kstDayRange(dateStr: string): { start: string; end: string } | null {
  const start = new Date(`${dateStr}T00:00:00+09:00`);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start: start.toISOString(), end: end.toISOString() };
}

export function hoursBetween(a: string | Date, b: string | Date): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / 3_600_000;
}
