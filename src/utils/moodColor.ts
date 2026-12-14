import type { SubtitleCue } from '../shared/types';
import { resolveGatewayUrl } from '../platform/adapter';

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  let h = 0;
  if (delta !== 0) {
    if (max === rn) h = 60 * (((gn - bn) / delta) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / delta + 2);
    else h = 60 * ((rn - gn) / delta + 4);
  }
  if (h < 0) h += 360;
  const s = max === 0 ? 0 : delta / max;
  return [h, s, max];
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/**
 * Exact 24x24 cover-art adaptive mood sampler mirrored from MICA Android LiquidGlassTheme.kt.
 * Extracts primary & secondary vibrant HSV colors and writes CSS custom properties
 * --mica-mood-primary and --mica-mood-secondary onto documentElement.
 */
export async function applyAdaptiveMoodFromArtwork(artworkUrl?: string | null): Promise<void> {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (!artworkUrl) {
    root.style.removeProperty('--mica-mood-primary');
    root.style.removeProperty('--mica-mood-secondary');
    return;
  }

  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Artwork decode failed'));
      img.src = resolveGatewayUrl(artworkUrl);
    });

    const canvas = document.createElement('canvas');
    canvas.width = 24;
    canvas.height = 24;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.drawImage(img, 0, 0, 24, 24);
    const { data } = ctx.getImageData(0, 0, 24, 24);

    let bestScore = -1;
    let bestHsv: [number, number, number] | null = null;
    const candidates: Array<{ hsv: [number, number, number]; score: number }> = [];

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 180) continue;
      const [h, s, v] = rgbToHsv(data[i], data[i + 1], data[i + 2]);
      if (s < 0.22 || v < 0.25) continue;
      const vibrancy = s * 1.4 + v * 0.7 - Math.abs(v - 0.68) * 0.5;
      candidates.push({ hsv: [h, s, v], score: vibrancy });
      if (vibrancy > bestScore) {
        bestScore = vibrancy;
        bestHsv = [h, s, v];
      }
    }

    if (!bestHsv) {
      root.style.removeProperty('--mica-mood-primary');
      root.style.removeProperty('--mica-mood-secondary');
      return;
    }

    let secondBestScore = -1;
    let secondHsv: [number, number, number] | null = null;
    for (const c of candidates) {
      if (hueDistance(c.hsv[0], bestHsv[0]) > 28 && c.score > secondBestScore) {
        secondBestScore = c.score;
        secondHsv = c.hsv;
      }
    }

    const clampSat = (s: number) => Math.max(0.55, Math.min(0.92, s));
    const clampVal = (v: number) => Math.max(0.68, Math.min(1.0, v));

    const pRgb = hsvToRgb(bestHsv[0], clampSat(bestHsv[1]), clampVal(bestHsv[2]));
    const sRgb = secondHsv
      ? hsvToRgb(secondHsv[0], clampSat(secondHsv[1]), clampVal(secondHsv[2]))
      : hsvToRgb((bestHsv[0] + 34) % 360, clampSat(bestHsv[1] * 0.9), clampVal(bestHsv[2]));

    root.style.setProperty('--mica-mood-primary', `${pRgb[0]}, ${pRgb[1]}, ${pRgb[2]}`);
    root.style.setProperty('--mica-mood-secondary', `${sRgb[0]}, ${sRgb[1]}, ${sRgb[2]}`);
  } catch {
    root.style.removeProperty('--mica-mood-primary');
    root.style.removeProperty('--mica-mood-secondary');
  }
}

/**
 * Mirrors MICA Android PlaybackRules.kt parseSubtitleCues for external .srt and .vtt files.
 */
function parseTimestampToSec(raw: string): number | null {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map(Number);
  if (nums.some((n) => Number.isNaN(n))) return null;
  if (nums.length === 3) return nums[0] * 3600 + nums[1] * 60 + nums[2];
  return nums[0] * 60 + nums[1];
}

export function parseSubtitleCues(content: string): SubtitleCue[] {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;

    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx === -1) continue;

    const [startRaw, endRawWithSettings] = lines[timingIdx].split('-->');
    const endRaw = (endRawWithSettings || '').trim().split(/\s+/)[0];
    const startSec = parseTimestampToSec(startRaw);
    const endSec = parseTimestampToSec(endRaw);
    if (startSec === null || endSec === null || endSec <= startSec) continue;

    const text = lines
      .slice(timingIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (!text) continue;

    cues.push({ startSec, endSec, text });
  }

  return cues.sort((a, b) => a.startSec - b.startSec);
}

/**
 * Mirrors MICA Android PlaybackRules.kt abLoopTarget(pos, a, b).
 */
export function computeAbLoopTarget(
  currentSec: number,
  pointA: number | null,
  pointB: number | null
): number | null {
  if (pointA === null || pointB === null) return null;
  if (pointB <= pointA + 0.25) return null;
  if (currentSec >= pointB) return pointA;
  return null;
}
