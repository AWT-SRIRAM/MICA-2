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
  if (/\{\\p[1-9][^}]*\}/.test(text) || /^m\s+-?\d+\s+-?\d+(?:\s+[lbcs]\s+-?\d+)+/i.test(text.trim())) {
    return '';
  }
  return text
    .replace(/\{[^}]*\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\\N/g, ' ')
    .replace(/\\n/g, ' ')
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const WEAK_TRAILING_WORDS = new Set([
  'a',
  'an',
  'the',
  'to',
  'of',
  'in',
  'on',
  'at',
  'by',
  'for',
  'with',
  'from',
  'and',
  'or',
  'but',
  'so',
  'if',
  'that',
  'is',
  'was',
  'i',
]);

const CONJUNCTION_WORDS = new Set([
  'and',
  'or',
  'but',
  'so',
  'yet',
  'for',
  'with',
  'to',
  'that',
  'when',
  'while',
  'if',
  'because',
  'since',
  'until',
]);

export function splitBalancedTwoLines(rawText: string, maxLineChars = 38): string {
  const text = rawText.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (text.length <= maxLineChars) return text;

  const words = text.split(' ');
  if (words.length <= 1) return text;

  const totalLen = text.length;
  const targetMid = totalLen / 2;

  interface Candidate {
    idx: number;
    tier: number;
    score: number;
  }
  const candidates: Candidate[] = [];
  let leftLen = 0;

  for (let i = 0; i < words.length - 1; i++) {
    leftLen += (i > 0 ? 1 : 0) + words[i].length;
    const rightLen = totalLen - leftLen - 1;
    const wordLower = words[i].toLowerCase().replace(/[^a-z']/g, '');
    const nextLower = words[i + 1].toLowerCase().replace(/[^a-z']/g, '');

    let tier = 4;
    if (/[.!?]["']?$/.test(words[i])) {
      tier = 1;
    } else if (/[,;:]["']?$/.test(words[i])) {
      tier = 2;
    } else if (CONJUNCTION_WORDS.has(nextLower)) {
      tier = 3;
    }

    const overflowPenalty =
      (leftLen > maxLineChars ? (leftLen - maxLineChars) * 6 : 0) +
      (rightLen > maxLineChars ? (rightLen - maxLineChars) * 6 : 0);
    const weakPenalty = WEAK_TRAILING_WORDS.has(wordLower) ? 14 : 0;
    const balanceDist = Math.abs(leftLen - targetMid);

    candidates.push({
      idx: i,
      tier,
      score: tier * 20 + overflowPenalty + weakPenalty + balanceDist,
    });
  }

  candidates.sort((a, b) => a.score - b.score);
  const best = candidates[0];
  if (!best) return text;

  const line1 = words.slice(0, best.idx + 1).join(' ');
  const line2 = words.slice(best.idx + 1).join(' ');
  return `${line1}\n${line2}`;
}

function normalizeContinuationCase(nextText: string): string {
  const trimmed = nextText.trim();
  if (!trimmed) return trimmed;
  if (/^I(?:'|\b)/.test(trimmed)) return trimmed;
  // Lowercase common sentence-continuation starters after a comma
  if (/^(Or|And|But|No|For|With|To|The|That|So|When|While|Because|He|She|They|We|It)\b/.test(trimmed)) {
    return trimmed[0].toLowerCase() + trimmed.slice(1);
  }
  return trimmed;
}

export function normalizeAndSliceSubtitleCues(cues: LocalSubtitleCue[]): LocalSubtitleCue[] {
  if (cues.length === 0) return [];
  const sorted = [...cues]
    .filter((c) => c.text.trim().length > 0 && c.endSec > c.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  const merged: LocalSubtitleCue[] = [];
  for (const cue of sorted) {
    const cleanText = cue.text.replace(/\s+/g, ' ').trim();
    const prev = merged[merged.length - 1];

    if (prev) {
      const gap = cue.startSec - prev.endSec;
      const isSpeakerTurn = /^[-–—]\s/.test(cleanText) || /^[-–—]\s/.test(prev.text);
      const prevEndsSentence = /[.!?]["']?$/.test(prev.text);
      const combinedLen = prev.text.length + 1 + cleanText.length;

      if (
        !isSpeakerTurn &&
        !prevEndsSentence &&
        gap <= 1.25 &&
        combinedLen <= 76 &&
        cue.endSec - prev.startSec <= 7.0
      ) {
        const nextNormalized = /[,;:]$/.test(prev.text)
          ? normalizeContinuationCase(cleanText)
          : cleanText;
        prev.text = `${prev.text} ${nextNormalized}`;
        prev.endSec = Math.max(prev.endSec, cue.endSec);
        continue;
      }
    }

    merged.push({
      startSec: cue.startSec,
      endSec: cue.endSec,
      text: cleanText,
    });
  }

  // Apply 5-tier balanced 2-line split + broadcast timing guard (1.0s-7.0s, 0.08s gap)
  for (let i = 0; i < merged.length; i++) {
    const cur = merged[i];
    const next = merged[i + 1];
    const minEnd = cur.startSec + Math.max(1.0, Math.min(2.5, cur.text.length / 20));
    let end = Math.max(cur.endSec, minEnd);
    end = Math.min(end, cur.startSec + 7.0);
    if (next) {
      const maxAllowed = Math.max(cur.startSec + 0.4, next.startSec - 0.08);
      end = Math.min(end, maxAllowed);
    }
    cur.endSec = end;
    cur.text = splitBalancedTwoLines(cur.text, 38);
  }

  return merged;
}

function formatSrtTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const totalMs = Math.round(clamped * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function serializeCuesToSrt(cues: LocalSubtitleCue[]): string {
  return cues
    .map(
      (c, i) =>
        `${i + 1}\n${formatSrtTime(c.startSec)} --> ${formatSrtTime(c.endSec)}\n${c.text}`
    )
    .join('\n\n');
}

export function parseSubtitleText(raw: string, smartFormat = true): LocalSubtitleCue[] {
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
    const sorted = cues.sort((a, b) => a.startSec - b.startSec);
    return smartFormat ? normalizeAndSliceSubtitleCues(sorted) : sorted;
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
  const sorted = cues.sort((a, b) => a.startSec - b.startSec);
  return smartFormat ? normalizeAndSliceSubtitleCues(sorted) : sorted;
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
