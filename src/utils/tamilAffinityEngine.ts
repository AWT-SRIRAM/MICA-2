import type { Track } from '../shared/types';

export type TamilSignalKind =
  | 'like_song'
  | 'like_playlist'
  | 'complete_70'
  | 'listen_30s'
  | 'search'
  | 'skip_early';

export interface AffinityEntry {
  score: number;
  updatedAt: number;
}

export interface TamilTasteProfile {
  artistScores: Record<string, AffinityEntry>;
  recentPlayed: Array<{ id: string; at: number }>;
  skippedAt: Record<string, number>;
}

const STORAGE_KEY = 'mica:tamil-taste-profile-v1';
const DAY_MS = 86_400_000;

const SIGNAL_WEIGHTS: Record<TamilSignalKind, number> = {
  like_song: 5.0,
  like_playlist: 4.0,
  complete_70: 3.0,
  listen_30s: 1.5,
  search: 2.0,
  skip_early: -2.5,
};

const NON_TAMIL_PATTERN =
  /\b(hindi|telugu|malayalam|punjabi|kannada|bhojpuri|marathi|bengali|gujarati|haryanvi|urdu|bollywood|tollywood|mollywood|sandalwood|english pop)\b/i;

const TAMIL_SIGNAL_PATTERN =
  /\b(tamil|kollywood|anirudh|a\.?\s*r\.?\s*rahman|harris\s*jayaraj|yuvan|ilayaraja|ilaiyaraaja|santhosh\s*narayanan|g\.?\s*v\.?\s*prakash|vijay\s*antony|hiphop\s*tamizha|imman|vidyasagar|deva|sid\s*sriram|haricharan|pradeep\s*kumar|sean\s*roldan|spb|balasubrahmanyam|kodai|chennai|madras|isai|kaadhal|kadhal|en\s*uyire|munbe\s*vaa|kanmani)\b/i;

export function isStrictlyTamilTrack(track: Partial<Track>): boolean {
  const lang = (track.language || '').trim().toLowerCase();
  if (lang && lang !== 'tamil' && lang !== 'english' && NON_TAMIL_PATTERN.test(lang)) {
    return false;
  }
  const haystack = `${track.title || ''} ${track.artist || ''} ${track.album || ''} ${track.language || ''}`.trim();
  if (!haystack) return false;
  const explicitTamil = lang === 'tamil' || /\b(tamil|kollywood)\b/i.test(haystack);
  if (!explicitTamil && NON_TAMIL_PATTERN.test(haystack)) return false;
  if (!explicitTamil && /\b(mashup|valentine|wedding\s*dance|remix\s*by|bhajan|qawwali|arijit\s*singh|shreya\s*ghoshal\s*hindi|badshah|diljit|ap\s*dhillon|karan\s*aujla|taylor\s*swift|the\s*weeknd|coldplay|billie\s*eilish|ed\s*sheeran|justin\s*bieber|dua\s*lipa)\b/i.test(haystack)) {
    return false;
  }
  if (lang && lang !== 'tamil' && lang !== 'english' && lang !== 'unknown') {
    return false;
  }
  if (TAMIL_SIGNAL_PATTERN.test(haystack)) return true;
  return true;
}

export function loadTamilTasteProfile(): TamilTasteProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TamilTasteProfile>;
      return {
        artistScores: parsed.artistScores && typeof parsed.artistScores === 'object' ? parsed.artistScores : {},
        recentPlayed: Array.isArray(parsed.recentPlayed) ? parsed.recentPlayed.slice(0, 60) : [],
        skippedAt: parsed.skippedAt && typeof parsed.skippedAt === 'object' ? parsed.skippedAt : {},
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return { artistScores: {}, recentPlayed: [], skippedAt: {} };
}

function saveTamilTasteProfile(profile: TamilTasteProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore quota errors
  }
}

export function decayedScore(entry: AffinityEntry | undefined, now = Date.now()): number {
  if (!entry) return 0;
  const daysSince = Math.max(0, (now - entry.updatedAt) / DAY_MS);
  return entry.score * Math.exp(-0.08 * daysSince);
}

function normalizeArtistTokens(artistString: string): string[] {
  return artistString
    .split(/[,&/]|\bfeat\.?\b|\bft\.?\b/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 4);
}

export function recordTamilSignal(
  kind: TamilSignalKind,
  payload: { track?: Partial<Track>; query?: string; artists?: string[] }
): TamilTasteProfile {
  const profile = loadTamilTasteProfile();
  const now = Date.now();
  const weight = SIGNAL_WEIGHTS[kind];

  const artists = payload.artists?.length
    ? payload.artists
    : payload.track?.artist
      ? normalizeArtistTokens(payload.track.artist)
      : payload.query
        ? [payload.query.trim()]
        : [];

  for (const rawArtist of artists) {
    const key = rawArtist.toLowerCase();
    if (!key) continue;
    const prev = decayedScore(profile.artistScores[key], now);
    profile.artistScores[key] = {
      score: Math.max(-10, Math.min(50, prev + weight)),
      updatedAt: now,
    };
  }

  if (payload.track?.id) {
    if (kind === 'skip_early') {
      profile.skippedAt[payload.track.id] = now;
    } else if (kind === 'complete_70' || kind === 'listen_30s') {
      profile.recentPlayed = [
        { id: payload.track.id, at: now },
        ...profile.recentPlayed.filter((p) => p.id !== payload.track?.id),
      ].slice(0, 50);
    }
  }

  saveTamilTasteProfile(profile);
  return profile;
}

export function getTopAffinityArtists(profile: TamilTasteProfile, count = 3): string[] {
  const now = Date.now();
  return Object.entries(profile.artistScores)
    .map(([artist, entry]) => ({ artist, score: decayedScore(entry, now) }))
    .filter((item) => item.score > 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map((item) => item.artist);
}

export function getTimeOfDayTamilMoodQuery(date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 11) return 'Tamil Morning Melody Hits';
  if (hour >= 11 && hour < 17) return 'Latest Tamil Chartbuster Songs';
  if (hour >= 17 && hour < 21) return 'Tamil Mass & Trending Hits';
  return 'Tamil Night Romantic Melodies';
}

const COMPILATION_ALBUM_PATTERN =
  /(best[- ]of|patriotic|kollywood[- ]patriotic|on[- ]?repeat|repeat[- ]20|think[- ]?indie|indie[- ]?isai|love[- ]?notes|love[- ]?anthem|-anthems-|certified[- ]bangers|-bangers|this[- ]is[- ]|tamil[- ]classic|-classics|romantic[- ]songs|-for[- ](you|u)|always[- ]with[- ]|relax[- ]is[- ]here|-is[- ]here|kollywood[- ]|tollywood[- ]|bollywood[- ]|mollywood[- ]|sandalwood[- ]|songs[- ]20|hits[- ]20|-(songs|hits)-202\d|love[- ]songs|sad[- ]songs|dance[- ]songs|party[- ]songs|mass[- ]songs|top[- ]\d+|hits[- ]of|evergreen|non[- ]?stop|jukebox|super[- ]?hits|mashup|collection|special|romantic|melody)/i;

export function rankTamilTop10(candidates: Track[], profile = loadTamilTasteProfile(), limit = 25): Track[] {
  const now = Date.now();
  const recentSet = new Set(
    profile.recentPlayed.filter((p) => now - p.at < DAY_MS).map((p) => p.id)
  );

  const unique: Track[] = [];
  const seenIds = new Set<string>();
  for (const t of candidates) {
    if (!t?.id || seenIds.has(t.id)) continue;
    if (!isStrictlyTamilTrack(t)) continue;
    seenIds.add(t.id);
    unique.push(t);
  }

  const scored = unique.map((track, idx) => {
    const tokens = normalizeArtistTokens(track.artist || '');
    const affinity = tokens.reduce(
      (sum, tok) => sum + decayedScore(profile.artistScores[tok.toLowerCase()], now),
      0
    );
    const skipTs = profile.skippedAt[track.id];
    const skipPenalty = skipTs && now - skipTs < 3 * DAY_MS ? 6 : 0;
    const repeatPenalty = recentSet.has(track.id) ? 1.5 : 0;
    const compilationPenalty = COMPILATION_ALBUM_PATTERN.test(`${track.album || ''} ${track.artworkUrl || ''}`) ? 4.5 : 0;
    // Slight tie-breaker preserving curated order on cold-start
    const score = affinity - skipPenalty - repeatPenalty - compilationPenalty - idx * 0.02;
    return { track, score, primaryArtist: (tokens[0] || track.artist || 'unknown').toLowerCase() };
  });

  scored.sort((a, b) => b.score - a.score);

  const selected: Track[] = [];
  const artistCounts = new Map<string, number>();
  const seenArtwork = new Set<string>();

  const maxPerArtist = limit > 15 ? 4 : 2;
  for (const item of scored) {
    const count = artistCounts.get(item.primaryArtist) ?? 0;
    if (count >= maxPerArtist) continue;
    const artKey = (item.track.artworkUrl || '').trim();
    if (artKey && seenArtwork.has(artKey)) continue;
    artistCounts.set(item.primaryArtist, count + 1);
    if (artKey) seenArtwork.add(artKey);
    selected.push(item.track);
    if (selected.length >= limit) break;
  }

  // Backfill if diversity cap filtered too many (preferring unique artwork first)
  if (selected.length < limit) {
    const pickedIds = new Set(selected.map((t) => t.id));
    for (const item of scored) {
      if (pickedIds.has(item.track.id)) continue;
      const artKey = (item.track.artworkUrl || '').trim();
      if (artKey && seenArtwork.has(artKey)) continue;
      if (artKey) seenArtwork.add(artKey);
      pickedIds.add(item.track.id);
      selected.push(item.track);
      if (selected.length >= limit) break;
    }
    if (selected.length < limit) {
      for (const item of scored) {
        if (pickedIds.has(item.track.id)) continue;
        selected.push(item.track);
        if (selected.length >= limit) break;
      }
    }
  }

  return selected;
}
