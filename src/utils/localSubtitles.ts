export interface LocalSubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
}

export interface SubtitleStyleConfig {
  preset: 'Cinema' | 'Minimal' | 'High Contrast' | 'Amber';
  fontSize: number;
  bold: boolean;
  color: string;
  background: boolean;
  bottomMarginPct: number;
  secondaryTop: boolean;
}

export const SUBTITLE_PRESETS: Record<
  SubtitleStyleConfig['preset'],
  Omit<SubtitleStyleConfig, 'preset' | 'secondaryTop'>
> = {
  Cinema: { fontSize: 24, bold: true, color: '#FFFFFF', background: false, bottomMarginPct: 8 },
  Minimal: { fontSize: 20, bold: false, color: '#F3F4F6', background: false, bottomMarginPct: 7 },
  'High Contrast': { fontSize: 25, bold: true, color: '#FFFF00', background: true, bottomMarginPct: 9 },
  Amber: { fontSize: 24, bold: true, color: '#FCD34D', background: true, bottomMarginPct: 8 },
};

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyleConfig = {
  preset: 'Cinema',
  ...SUBTITLE_PRESETS.Cinema,
  secondaryTop: false,
};

function parseTimestampToSec(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]) || 0;
    const m = Number(parts[1]) || 0;
    const s = Number(parts[2]) || 0;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const m = Number(parts[0]) || 0;
    const s = Number(parts[1]) || 0;
    return m * 60 + s;
  }
  return 0;
}

function stripTags(text: string): string {
  return text
    .replace(/\{[^}]*\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\\N/g, '\n')
    .replace(/\\n/g, '\n')
    .trim();
}

export function parseSubtitleText(raw: string): LocalSubtitleCue[] {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const trimmed = normalized.trim();
  if (!trimmed) return [];

  // ASS / SSA format
  if (/^\[Script Info\]/im.test(trimmed) || /^Dialogue:/im.test(trimmed)) {
    const cues: LocalSubtitleCue[] = [];
    for (const line of trimmed.split('\n')) {
      if (!line.startsWith('Dialogue:')) continue;
      const body = line.slice('Dialogue:'.length).trim();
      const cols = body.split(',');
      if (cols.length < 10) continue;
      const startSec = parseTimestampToSec(cols[1]);
      const endSec = parseTimestampToSec(cols[2]);
      const text = stripTags(cols.slice(9).join(','));
      if (text && endSec > startSec) {
        cues.push({ startSec, endSec, text });
      }
    }
    return cues.sort((a, b) => a.startSec - b.startSec);
  }

  // SRT / WebVTT format
  const blocks = trimmed.replace(/^WEBVTT[^\n]*\n+/i, '').split(/\n{2,}/);
  const cues: LocalSubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx < 0) continue;
    const timingLine = lines[timingIdx];
    const match = timingLine.match(/(\d{1,2}:?\d{2}:\d{2}[.,]\d{2,3}|\d{1,2}:\d{2}[.,]\d{2,3})\s*-->\s*(\d{1,2}:?\d{2}:\d{2}[.,]\d{2,3}|\d{1,2}:\d{2}[.,]\d{2,3})/);
    if (!match) continue;
    const startSec = parseTimestampToSec(match[1]);
    const endSec = parseTimestampToSec(match[2]);
    const text = stripTags(lines.slice(timingIdx + 1).join('\n'));
    if (text && endSec > startSec) {
      cues.push({ startSec, endSec, text });
    }
  }
  return cues.sort((a, b) => a.startSec - b.startSec);
}

export function findActiveSubtitleText(
  cues: LocalSubtitleCue[],
  currentTimeSec: number,
  offsetSec = 0
): string {
  if (cues.length === 0) return '';
  const t = currentTimeSec - offsetSec;
  const active = cues.filter((c) => t >= c.startSec && t <= c.endSec);
  return active.map((c) => c.text).join('\n');
}
