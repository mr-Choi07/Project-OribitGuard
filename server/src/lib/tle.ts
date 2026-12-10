import { twoline2satrec } from 'satellite.js';

function checksum(line: string): number {
  let sum = 0;
  for (const ch of line.slice(0, 68)) {
    if (ch >= '0' && ch <= '9') sum += Number(ch);
    else if (ch === '-') sum += 1;
  }
  return sum % 10;
}

export function isValidTle(line1: unknown, line2: unknown): boolean {
  if (typeof line1 !== 'string' || typeof line2 !== 'string') return false;
  if (line1.length < 69 || line2.length < 69) return false;
  if (line1[0] !== '1' || line2[0] !== '2') return false;
  if (checksum(line1) !== Number(line1[68]) || checksum(line2) !== Number(line2[68])) return false;
  return line1.slice(2, 7) === line2.slice(2, 7);
}

export function tleEpoch(line1: string, line2: string): Date {
  const rec = twoline2satrec(line1, line2);
  const ms = (rec.jdsatepoch - 2440587.5) * 86_400_000;
  return new Date(ms);
}

export function tleAgeDays(epoch: string | Date, at: Date = new Date()): number {
  return (at.getTime() - new Date(epoch).getTime()) / 86_400_000;
}

// CelesTrak TLE 3줄 포맷 파싱
export interface ParsedTle {
  name: string | null;
  line1: string;
  line2: string;
}

export function parseTleText(text: string): ParsedTle | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean);
  for (let i = 0; i + 1 < lines.length; i++) {
    if (lines[i].startsWith('1 ') && lines[i + 1].startsWith('2 ')) {
      const name = i > 0 ? lines[i - 1].trim() : null;
      return { name, line1: lines[i], line2: lines[i + 1] };
    }
  }
  return null;
}
