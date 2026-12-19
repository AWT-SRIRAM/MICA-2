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

  const validSplits: Array<{ idx: number; l1: string; l2: string }> = [];
  for (let i = 1; i < words.length; i++) {
    const l1 = words.slice(0, i).join(' ');
    const l2 = words.slice(i).join(' ');
    if (l1.length <= maxLineChars && l2.length <= maxLineChars) {
      validSplits.push({ idx: i, l1, l2 });
    }
  }

  if (validSplits.length === 0) {
    let bestI = 1;
    for (let i = 1; i < words.length; i++) {
      if (words.slice(0, i).join(' ').length <= maxLineChars) bestI = i;
      else break;
    }
    return `${words.slice(0, bestI).join(' ')}\n${words.slice(bestI).join(' ')}`;
  }

  const pickBalanced = (list: typeof validSplits) =>
    list.reduce((best, cur) => {
      const curDiff = Math.abs(cur.l1.length - cur.l2.length);
      const bestDiff = Math.abs(best.l1.length - best.l2.length);
      if (curDiff !== bestDiff) return curDiff < bestDiff ? cur : best;
      // Netflix TTSG bottom-heavy pyramid preference
      return cur.l1.length <= cur.l2.length && best.l1.length > best.l2.length ? cur : best;
    });

  // Tier 1: sentence-ending punctuation
  const p1 = validSplits.filter((s) => /[.!?]$/.test(s.l1));
  if (p1.length) {
    const best = pickBalanced(p1);
    return `${best.l1}\n${best.l2}`;
  }

  // Tier 2: comma or semicolon
  const p2 = validSplits.filter((s) => /[,;]$/.test(s.l1));
  if (p2.length) {
    const best = pickBalanced(p2);
    return `${best.l1}\n${best.l2}`;
  }

  // Tier 3: conjunction/preposition at start of line 2
  const p3 = validSplits.filter((s) =>
    CONJUNCTION_WORDS.has(words[s.idx].toLowerCase().replace(/[^a-z']/g, ''))
  );
  if (p3.length) {
    const best = pickBalanced(p3);
    return `${best.l1}\n${best.l2}`;
  }

  // Tier 4: avoid weak trailing words on line 1
  const p4 = validSplits.filter(
    (s) => !WEAK_TRAILING_WORDS.has(words[s.idx - 1].toLowerCase().replace(/[^a-z']/g, ''))
  );
  if (p4.length) {
    const best = pickBalanced(p4);
    return `${best.l1}\n${best.l2}`;
  }

  // Tier 5: balanced length
  const best = pickBalanced(validSplits);
  return `${best.l1}\n${best.l2}`;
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

export interface WordItem {
  word: string;
  start: number;
  end: number;
}

export interface SegmentItem {
  text: string;
  start: number;
  end: number;
  words?: WordItem[];
}

export function createBalancedBlocks(
  segments: SegmentItem[],
  maxCharsPerLine = 42
): LocalSubtitleCue[] {
  const allWords: WordItem[] = [];
  for (const seg of segments) {
    if (seg.words && seg.words.length > 0) {
      for (const w of seg.words) {
        const wordStr = (w.word || '').trim();
        if (!wordStr) continue;
        allWords.push({ word: wordStr, start: Number(w.start || 0), end: Number(w.end || 0) });
      }
    } else if (seg.text && seg.text.trim()) {
      const rawWords = seg.text.trim().split(/\s+/);
      const dur = Math.max(0.1, seg.end - seg.start);
      const perWord = dur / Math.max(1, rawWords.length);
      for (let i = 0; i < rawWords.length; i++) {
        const ws = seg.start + i * perWord;
        allWords.push({ word: rawWords[i], start: ws, end: ws + perWord });
      }
    }
  }
  if (allWords.length === 0) return [];

  // Filter out Whisper decoder loops and YouTube outro hallucinations
  const nonHallucinated = allWords.filter((w) => !isHallucinatedText(w.word));
  if (nonHallucinated.length === 0) return [];

  const maxTotalChars = Math.min(72, maxCharsPerLine * 2);
  const maxDuration = 5.0; // cap unpunctuated continuous speech at 5.0s
  const maxPause = 0.55;
  const blocks: LocalSubtitleCue[] = [];
  let curWords: string[] = [];
  let curStart: number | null = null;
  let curEnd = 0;

  for (let i = 0; i < nonHallucinated.length; i++) {
    const wRaw = nonHallucinated[i];
    const rawDur = wRaw.end - wRaw.start;
    // Anchor stretched leading-silence words near speech end instead of 0.0s
    const clampedStart =
      rawDur > 1.8
        ? Math.max(
            wRaw.start,
            Math.min(wRaw.end - 0.55, (nonHallucinated[i + 1]?.start ?? wRaw.end) - 0.55)
          )
        : wRaw.start;
    const w = { ...wRaw, start: Math.max(0, clampedStart) };
    if (curStart === null) {
      curWords = [w.word];
      curStart = w.start;
      curEnd = w.end;
      continue;
    }
    const silenceGap = w.start - curEnd;
    const curJoined = curWords.join(' ');
    const candidateText = [...curWords, w.word].join(' ');
    const split = splitBalancedTwoLines(candidateText, maxCharsPerLine);
    const lines = split.split('\n');
    const fitsTwoLines =
      candidateText.length <= maxTotalChars &&
      lines.length <= 2 &&
      lines.every((l) => l.length <= maxCharsPerLine);
    const prevEndedSentence = /[.!?。？！]$/.test(curWords[curWords.length - 1]);
    const prevWord = curWords[curWords.length - 1] || '';
    const softClauseSplit =
      curJoined.length >= 38 &&
      (/[,;]$/.test(prevWord) || /^(and|but|or|so|because|when|while|if)$/i.test(w.word));
    const durationOk = w.end - curStart <= maxDuration;

    if (
      silenceGap > 1.2 ||
      (silenceGap > maxPause && curJoined.length >= 12) ||
      !fitsTwoLines ||
      !durationOk ||
      softClauseSplit ||
      (prevEndedSentence && curJoined.length >= 20)
    ) {
      const cueText = curWords.join(' ');
      if (!isHallucinatedText(cueText)) {
        blocks.push({
          startSec: curStart,
          endSec: curEnd,
          text: splitBalancedTwoLines(cueText, maxCharsPerLine),
        });
      }
      curWords = [w.word];
      curStart = w.start;
      curEnd = w.end;
    } else {
      curWords.push(w.word);
      curEnd = w.end;
    }
  }

  if (curWords.length > 0 && curStart !== null) {
    const cueText = curWords.join(' ');
    if (!isHallucinatedText(cueText)) {
      blocks.push({
        startSec: curStart,
        endSec: curEnd,
        text: splitBalancedTwoLines(cueText, maxCharsPerLine),
      });
    }
  }
  return applyTimingRules(blocks);
}

const HALLUCINATION_PATTERNS = [
  /^(?:the end\.?\s*)+$/i,
  /^thank you for watching\.?$/i,
  /^thanks for watching\.?$/i,
  /^subscribe\.?$/i,
  /^[A-Za-z]*([A-Za-z])\1{3,}[!?]*$/,
  /ご\s*視\s*聴\s*あ\s*り\s*が\s*と\s*う\s*ご\s*ざ\s*い\s*ま\s*し\s*た/,
  /^(?:ah|oh|ha|uh|eh|hm|gah|ugh|agh|nngh)[!?.…,\s]*(?:\b(?:ah|oh|ha|uh|eh|hm|gah|ugh|agh|nngh)[!?.…,\s]*){2,}$/i,
  /^[.,!?\-\s]+$/,
];
const REPETITION_LOOP_REGEX = /\b(\w+(?:\s+\w+){0,3})\b(?:\s+\1){2,}/i;

export async function refineCuesWithGemini(
  cues: LocalSubtitleCue[],
  showContext = '',
  maxLineChars = 42
): Promise<LocalSubtitleCue[]> {
  if (cues.length === 0) return cues;
  const out = [...cues];
  const batchSize = 70;
  const overlap = 5;

  for (let start = 0; start < out.length; start += batchSize) {
    const end = Math.min(start + batchSize, out.length);
    const ctxStart = Math.max(0, start - overlap);
    const contextCues = out.slice(ctxStart, start).map((c, idx) => ({
      id: ctxStart + idx,
      text: c.text.replace(/\n/g, ' '),
    }));
    const editCues = out.slice(start, end).map((c, idx) => {
      const txt = c.text.replace(/\n/g, ' ');
      const dur = Math.max(0.1, c.endSec - c.startSec);
      return txt.length / dur > 20.0
        ? { id: start + idx, text: txt, condense: true }
        : { id: start + idx, text: txt };
    });

    const prompt =
      `You are a senior Netflix subtitle editor. ${showContext ? `Media: ${showContext}. ` : ''}` +
      `Fix ASR typos, proper nouns, punctuation, and casing in the edit cues. ` +
      `PHONETIC RULE: Only replace a misspelled proper noun/lore word with one that sounds phonetically similar (e.g. Lumi->Illumi, Kewa->Killua, Kinoa->Killua, God->Gon, Home->Palm, hand->ant); NEVER replace a word that is already a valid character name (e.g. Gon, Killua, Kite, Palm, Knov) with a different character's name, and never map Kinoa->Gon. ` +
      `STRICTLY 1-to-1 per ID: NEVER fold cue N+1 into cue N and clear N+1. Never drop a separate speaker's reaction/question or a sentence subject like 'I'. ` +
      `If two speakers exchange rapid turns in one cue, format as "- Line 1\\n- Line 2". ` +
      `Set text to "" ONLY for pure ASR hallucinations/loops. Keep normal cues verbatim; for cues with condense:true, MUST trim filler/redundant words to stay <=20 CPS, but NEVER delete trailing words that connect grammatically to the next ID. Keep <= ${Math.min(72, maxLineChars * 2)} chars. ` +
      `Return ONLY a JSON array of {"id": number, "text": string}.\n` +
      (contextCues.length ? `Read-only context:\n${JSON.stringify(contextCues)}\n` : '') +
      `Edit these cues:\n${JSON.stringify(editCues)}`;

    try {
      const res = await fetch('https://mica-gateway.tgbsri2006.workers.dev/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, temperature: 0.1 }),
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { text?: string; reply?: string };
      const raw = (data.text || data.reply || '').replace(/```json|```/gi, '').trim();
      const parsed = JSON.parse(raw) as Array<{ id: number; text: string }>;
      if (!Array.isArray(parsed)) continue;
      for (const item of parsed) {
        if (typeof item?.id !== 'number' || item.id < start || item.id >= end) continue;
        const nextText = (item.text || '').trim();
        const dual = nextText ? normalizeDualSpeaker(nextText, maxLineChars) : null;
        out[item.id] = {
          ...out[item.id],
          text: nextText ? (dual ?? splitBalancedTwoLines(nextText, maxLineChars)) : '',
        };
      }
    } catch {
      // Keep original ASR cues on network/AI error
    }
  }
  return out.filter((c) => c.text.trim().length > 0);
}

const SHORT_FILLER_REGEX = /^(?:h+m+|u+h+|u+m+|a+h+|e+h+|o+h+|m+h+m+)[.!?…]*$/i;

function normalizeDualSpeaker(text: string, cpl = 42): string | null {
  const norm = text.replace(/\\N/g, '\n').trim();
  if (norm.includes('\n- ')) {
    const idx = norm.indexOf('\n');
    const p1 = norm.slice(0, idx).trim();
    const p2 = norm.slice(idx + 1).trim();
    if (p1 && p2) {
      const l1 = p1.startsWith('- ') ? p1 : `- ${p1.replace(/^-\s*/, '')}`;
      const l2 = p2.startsWith('- ') ? p2 : `- ${p2.replace(/^-\s*/, '')}`;
      if (l1.length <= cpl && l2.length <= cpl) return `${l1}\n${l2}`;
    }
  }
  const m = norm.match(/([.!?…"'])\s+-\s*(.+)$/);
  if (m && m.index !== undefined) {
    const p1 = norm.slice(0, m.index + 1).trim();
    const p2 = m[2].trim();
    if (p1 && p2) {
      const l1 = p1.startsWith('- ') ? p1 : `- ${p1.replace(/^-\s*/, '')}`;
      const l2 = p2.startsWith('- ') ? p2 : `- ${p2.replace(/^-\s*/, '')}`;
      if (l1.length <= cpl && l2.length <= cpl) return `${l1}\n${l2}`;
    }
  }
  return null;
}

export function isHallucinatedText(text: string): boolean {
  const cleaned = (text || '').trim();
  if (!cleaned) return true;
  if (REPETITION_LOOP_REGEX.test(cleaned)) return true;
  return HALLUCINATION_PATTERNS.some((p) => p.test(cleaned));
}

export function serializeCuesToAss(cues: LocalSubtitleCue[]): string {
  const fmtAss = (sec: number) => {
    const cs = Math.max(0, Math.round(sec * 100));
    const c = cs % 100;
    const totalSec = Math.floor(cs / 100);
    const s = totalSec % 60;
    const totalMin = Math.floor(totalSec / 60);
    const m = totalMin % 60;
    const h = Math.floor(totalMin / 60);
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
  };
  const header =
    '[Script Info]\nScriptType: v4.00+\nCollisions: Normal\nPlayResX: 1920\nPlayResY: 1080\nTimer: 100.0000\n\n' +
    '[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n' +
    'Style: Default,Montserrat,68,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,-1,-1,0,0,100,100,0,0,1,3,1,2,40,40,45,1\n\n' +
    '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n';
  const lines = cues.map((cue) => {
    const hasTop = cue.text.startsWith('{\\an8}');
    const rawBody = hasTop ? cue.text.slice(6) : cue.text;
    const body = rawBody.replace(/[{}]/g, (ch) => (ch === '{' ? '(' : ')')).replace(/\r?\n/g, '\\N');
    return `Dialogue: 0,${fmtAss(cue.startSec)},${fmtAss(cue.endSec)},Default,,0,0,0,,${hasTop ? '{\\an8}' : ''}${body}`;
  });
  return header + lines.join('\n') + '\n';
}

export function applyTimingRules(
  blocks: LocalSubtitleCue[],
  offset = 0.0,
  maxCps = 20.0
): LocalSubtitleCue[] {
  if (blocks.length === 0) return [];
  const sorted = blocks
    .map((b) => {
      const raw = b.text.trim();
      const dual = normalizeDualSpeaker(raw, 42);
      const wrapped = dual
        ? dual
        : splitBalancedTwoLines(raw.replace(/\n+/g, ' ').replace(/\s{2,}/g, ' ').trim(), 42);
      const s = Math.max(0, b.startSec + offset);
      const e = Math.max(s + 0.1, b.endSec + offset + 0.15);
      return { startSec: s, endSec: e, text: wrapped };
    })
    .filter((b) => b.text.length > 0 && !isHallucinatedText(b.text))
    .sort((a, b) => a.startSec - b.startSec);

  const adjusted: LocalSubtitleCue[] = [];
  for (const item of sorted) {
    const prev = adjusted[adjusted.length - 1];
    if (prev) {
      const prevNorm = prev.text.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      const curNorm = item.text.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      if (prevNorm === curNorm && item.startSec - prev.endSec <= 2.5) {
        prev.endSec = Math.min(prev.startSec + 7.0, Math.max(prev.endSec, item.endSec));
        continue;
      }
    }
    adjusted.push(item);
  }

  for (let i = 0; i < adjusted.length; i++) {
    const cur = adjusted[i];
    const charCount = cur.text.replace(/\n/g, ' ').length;
    const nextStart = i + 1 < adjusted.length ? adjusted[i + 1].startSec : null;
    let e = cur.endSec;
    const dur = e - cur.startSec;
    if (dur > 0 && maxCps > 0 && charCount / dur > maxCps) {
      const needed = charCount / maxCps;
      const extra = Math.min(1.5, needed - dur);
      e += Math.max(0, extra);
    }
    const hasCjk = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(cur.text);
    if (!hasCjk && cur.text.replace(/\n/g, ' ').trim().split(/\s+/).length < 3 && e - cur.startSec > 2.5) {
      e = cur.startSec + 1.5;
    }
    if (e - cur.startSec < 0.833) e = cur.startSec + 0.833;
    if (e - cur.startSec > 7.0) e = cur.startSec + 7.0;
    if (nextStart !== null) {
      const maxEnd = nextStart - 0.083;
      if (e > maxEnd) {
        if (maxEnd > cur.startSec + 0.15) e = maxEnd;
        else if (nextStart > cur.startSec + 0.05) e = nextStart - 0.02;
        else e = cur.startSec + 0.1;
      }
    }
    cur.endSec = e;
  }

  // Trailing-silence CPS extender (up to +0.50s) & sub-0.5s filler pruning
  for (let i = 0; i < adjusted.length; i++) {
    const cur = adjusted[i];
    const plainLen = cur.text.replace(/\n/g, ' ').replace(/\{\\an8\}/g, '').length;
    const neededDur = maxCps > 0 ? plainLen / maxCps : 0;
    if (neededDur > cur.endSec - cur.startSec) {
      const nextCap = i + 1 < adjusted.length ? adjusted[i + 1].startSec - 0.083 : cur.endSec + 0.5;
      const hardCap = Math.min(cur.endSec + 0.5, cur.startSec + 7.0, nextCap);
      if (hardCap > cur.endSec) {
        cur.endSec = Math.min(cur.startSec + neededDur, hardCap);
      }
    }
  }

  return adjusted.filter(
    (c) => !(c.endSec - c.startSec < 0.5 && SHORT_FILLER_REGEX.test(c.text.replace(/\n/g, ' ').trim()))
  );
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
