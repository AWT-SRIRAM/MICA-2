/// <reference types="@cloudflare/workers-types" />
import { decryptJioSaavnMediaUrl } from './des';

export interface Env {
  ASSETS: Fetcher;
  JAM_ROOMS: DurableObjectNamespace;
  USER_SYNC: DurableObjectNamespace;
  MICA_AI_TOTP_SECRET?: string;
  MICA_AI_SESSION_SECRET?: string;
  YOUTUBE_API_KEY?: string;
}

const ALLOWED_MEDIA_SUFFIXES = [
  'saavncdn.com',
  'jiosaavn.com',
  'mzstatic.com',
  'apple.com',
  'googlevideo.com',
  'googleusercontent.com',
  'ggpht.com',
  'ytimg.com',
  'scdn.co',
  'spotifycdn.com',
  'kavin.rocks',
  'piped.video',
  'piped.yt',
  'yewtu.be',
  'nadeko.net',
  'audius.co',
  'archive.org',
  'bitgravity.com',
  'freecodecamp.org',
  'plaza.one',
  'akamaized.net',
  'cloudfront.net',
];

const BLOCKED_AD_TRACKER_SUFFIXES = [
  'doubleclick.net',
  'googlesyndication.com',
  'google-analytics.com',
  'adservice.google.com',
  'ads.youtube.com',
  'taboola.com',
  'outbrain.com',
];

const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'yclid',
  'si',
  'pp',
  'feature',
  'igshid',
  'mc_cid',
  'mc_eid',
  'ref_src',
]);

function isBlockedAdOrTrackerHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return BLOCKED_AD_TRACKER_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}

function sanitizeExternalUrl(rawUrl: string): { cleanUrl: string; strippedCount: number } {
  try {
    const parsed = new URL(rawUrl);
    let stripped = 0;
    for (const key of Array.from(parsed.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_PARAMS.has(lower)) {
        parsed.searchParams.delete(key);
        stripped++;
      }
    }
    return { cleanUrl: parsed.toString(), strippedCount: stripped };
  } catch {
    return { cleanUrl: rawUrl, strippedCount: 0 };
  }
}

function isAllowedMediaUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
      return null;
    }
    if (isBlockedAdOrTrackerHost(host)) return null;
    return ALLOWED_MEDIA_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function isPrivateOrLoopbackHost(host: string): boolean {
  const h = host.toLowerCase();
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h === 'metadata.google.internal' ||
    h.includes(':')
  ) {
    return true;
  }
  const ipv4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

function isSafePublicImageUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrLoopbackHost(host)) return null;
    if (isBlockedAdOrTrackerHost(host)) return null;
    if ((host.endsWith('saavncdn.com') || host.endsWith('jiosaavn.com')) && parsed.pathname.includes('_150x150')) {
      parsed.pathname = parsed.pathname.replace('_150x150', '_500x500');
    }
    return parsed;
  } catch {
    return null;
  }
}

function applyShieldHeaders(response: Response, strippedCount = 0, isHtmlDocument = false): Response {
  const headers = new Headers(response.headers);
  if (!isHtmlDocument) {
    headers.delete('Set-Cookie');
  }
  headers.delete('X-Powered-By');
  const ct = (headers.get('content-type') || '').toLowerCase();
  headers.set(
    'Referrer-Policy',
    isHtmlDocument || ct.includes('text/html') ? 'strict-origin-when-cross-origin' : 'no-referrer'
  );
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), fullscreen=(self "https://www.youtube-nocookie.com" "https://www.youtube.com")'
  );
  headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://accounts.google.com https://www.youtube.com https://s.ytimg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; media-src 'self' https: blob:; frame-src 'self' https://accounts.google.com https://www.youtube-nocookie.com https://www.youtube.com; connect-src 'self' https: wss:;"
  );
  if (strippedCount > 0) {
    headers.set('X-MICA-Shield-Stripped', String(strippedCount));
  }
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With, Range, If-None-Match');
  headers.set('Access-Control-Expose-Headers', 'ETag, Content-Range, Content-Length, Accept-Ranges');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const DEFAULT_AI_CODE_HASH = '098f42659f5d6870b16b893478038d69d397f49d5b44e7fa1b560e1233a1df1b';

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function decodeBase32(input: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

async function verifyTotpCode(secretBase32: string, code: string): Promise<boolean> {
  const keyBytes = decodeBase32(secretBase32);
  if (keyBytes.length === 0) return false;
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const counter = Math.floor(Date.now() / 1000 / 30);
  for (let offset = -2; offset <= 2; offset++) {
    const step = counter + offset;
    const msg = new Uint8Array(8);
    let tmp = step;
    for (let i = 7; i >= 0; i--) {
      msg[i] = tmp & 0xff;
      tmp = Math.floor(tmp / 256);
    }
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
    const binOffset = sig[sig.length - 1] & 0x0f;
    const binCode =
      ((sig[binOffset] & 0x7f) << 24) |
      ((sig[binOffset + 1] & 0xff) << 16) |
      ((sig[binOffset + 2] & 0xff) << 8) |
      (sig[binOffset + 3] & 0xff);
    const otp = String(binCode % 1_000_000).padStart(6, '0');
    if (constantTimeEqualHex(otp, code)) return true;
  }
  return false;
}

async function signAiSessionToken(secret: string, expMs: number): Promise<string> {
  const payload = String(expMs);
  const sig = await sha256Hex(`${secret}:mica-ai:${payload}`);
  return `${payload}.${sig}`;
}

async function verifyAiSessionCookie(request: Request, secret: string): Promise<boolean> {
  const cookieHeader = request.headers.get('cookie') || '';
  const match = cookieHeader.match(/(?:^|;\s*)mica_ai_session=([^;]+)/);
  if (!match) return false;
  const [expStr, sig] = decodeURIComponent(match[1]).split('.');
  const expMs = Number(expStr);
  if (!Number.isFinite(expMs) || expMs < Date.now() || !sig) return false;
  const expected = await sha256Hex(`${secret}:mica-ai:${expStr}`);
  return constantTimeEqualHex(sig, expected);
}

function decodeHtml(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function normalizeTitle(raw: string): string {
  return raw
    .replace(/\((?:from|feat\.?|ft\.?|with|official|lyrical|audio|video|remix|reverb|slowed|320\s*kbps|hd)[^)]*\)/gi, ' ')
    .replace(/\[(?:from|feat\.?|ft\.?|official|lyrical|audio|video)[^\]]*\]/gi, ' ')
    .replace(/\s*[-–|]\s*(?:best of|from|full song|lyrical|official|audio).*$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

interface EdgeTrack {
  id: string;
  provider: 'jiosaavn' | 'ytmusic' | 'audius';
  title: string;
  artist: string;
  album: string;
  language: string;
  durationSec: number;
  artworkUrl: string;
  streamUrl: string;
  isHls?: boolean;
  isLive?: boolean;
  bitrate?: string;
}

function tamilTranslitKey(title: string): string {
  const base = (normalizeTitle(title) || title.toLowerCase().trim())
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9]/g, '');
  return base
    .replace(/aa/g, 'a')
    .replace(/ae/g, 'e')
    .replace(/oo/g, 'u')
    .replace(/ee/g, 'i')
    .replace(/(.)\1+/g, '$1');
}

function isCompilationLikeTrack(t: EdgeTrack): boolean {
  const rawArt = (() => {
    try {
      if (t.artworkUrl?.includes('/api/music/artwork?')) {
        const p = new URLSearchParams(t.artworkUrl.slice(t.artworkUrl.indexOf('?') + 1));
        return (p.get('url') || t.artworkUrl).toLowerCase();
      }
    } catch {
      // ignore
    }
    return (t.artworkUrl || '').toLowerCase();
  })();
  const combined = `${(t.album || '').toLowerCase()} ${rawArt}`;
  return /(best[-_ ]?of|patriotic|top[-_ ]?\d+|top[-_ ]?tamil[-_ ]?hits|hits[-_ ]?of|evergreen|non[-_ ]?stop|jukebox|super[-_ ]?hits|mashup|on[-_ ]?repeat|dance[-_ ]?hits|beat[-_ ]?the[-_ ]?heat|love[-_ ]?vibes|feelings[-_ ]?pop|pop[-_ ]?remix|love[-_ ]?anthems?|love[-_ ]?notes|star[-_ ]?hits|melody[-_ ]?hits|party[-_ ]?time[-_ ]?hits|tamil[-_ ]?hits|manirathnam[-_ ]?hits|dhanush[-_ ]?hits|[-_ ]lofi[-_ ]|\bpov[-_ ]|chartbusters|reels?|whatsapp[-_ ]?status|shorts[-_ ]?(hits|songs|mix)|(?:hits|top|best|party|remix|mashup|trending|playlist)[-_ ]?(?:of[-_ ]?)?202\d|202\d[-_ ]?(?:hits|top|best|party|remix|mashup|special|tamil))/i.test(
    combined
  );
}

function dedupeEdgeTracks(tracks: EdgeTrack[]): EdgeTrack[] {
  const byKey = new Map<string, EdgeTrack>();
  const seenIds = new Set<string>();
  for (const t of tracks) {
    if (!t.title || t.durationSec > 15 * 60) continue;
    if (seenIds.has(t.id)) continue;
    seenIds.add(t.id);
    const norm = tamilTranslitKey(t.title) || normalizeTitle(t.title) || t.title.toLowerCase().trim();
    const key = norm.length >= 4 ? norm : `${norm}::${t.artist.toLowerCase().split(/[,&•]/)[0]?.trim() || ''}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, t);
    } else if (isCompilationLikeTrack(existing) && !isCompilationLikeTrack(t)) {
      // Prefer genuine OST cover over compilation cover when deduping spelling variants
      byKey.set(key, t);
    }
  }
  return Array.from(byKey.values());
}

function mapSumitSong(item: Record<string, unknown>): EdgeTrack | null {
  const downloads = Array.isArray(item.downloadUrl)
    ? (item.downloadUrl as Array<{ url?: string; link?: string; quality?: string }>)
    : [];
  const bestDl =
    downloads.find((d) => d.quality === '320kbps') ||
    downloads.find((d) => d.quality === '160kbps') ||
    downloads[downloads.length - 1];
  const rawStream = (bestDl?.url || bestDl?.link || '')
    .replace(/^http:\/\//i, 'https://')
    .replace(/(saavncdn\.com\/[^?#]*)_(?:96|160)\.mp4(\?|$)/i, '$1_320.mp4$2');
  if (!rawStream) return null;

  const imgs = Array.isArray(item.image)
    ? (item.image as Array<{ url?: string; link?: string; quality?: string }>)
    : [];
  const bestImg = imgs.find((i) => i.quality === '500x500') || imgs[imgs.length - 1];
  const rawArt = bestImg?.url || bestImg?.link || '';

  const artistsObj = item.artists as { primary?: Array<{ name?: string }> } | undefined;
  const artist =
    artistsObj?.primary?.map((a) => a.name).filter(Boolean).join(', ') ||
    String(item.primaryArtists || 'Unknown Artist');
  const albumObj = item.album as { name?: string } | string | undefined;
  const album = typeof albumObj === 'string' ? albumObj : albumObj?.name || 'Single';

  return {
    id: `jiosaavn:${String(item.id || crypto.randomUUID())}`,
    provider: 'jiosaavn',
    title: decodeHtml(String(item.name || item.title || 'Untitled')),
    artist: decodeHtml(artist),
    album: decodeHtml(album),
    language: String(item.language || 'Global'),
    durationSec: Number(item.duration) || 0,
    artworkUrl: rawArt ? `/api/music/artwork?url=${encodeURIComponent(rawArt.replace(/^http:\/\//i, 'https://'))}` : '',
    streamUrl: `/api/music/stream?url=${encodeURIComponent(rawStream.replace(/^http:\/\//i, 'https://'))}`,
    bitrate: bestDl?.quality || '320kbps',
  };
}

const BLOCKED_SAAVN_KEYWORDS = [
  'karaoke',
  'tribute',
  'originally performed',
  'instrumental',
  'cover version',
  '8d audio',
  'slowed',
  'reverb',
  'ringtone',
];

function normalizeMatchTokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 1)
  );
}

function isValidJioSaavnMatch(
  expectedTitle: string,
  expectedArtist: string,
  expectedDurationSec: number | undefined,
  candidateTitle: string,
  candidateArtist: string,
  candidateDurationSec: number | undefined
): boolean {
  const combined = `${candidateTitle.toLowerCase()} ${candidateArtist.toLowerCase()}`;
  const queryCombined = `${expectedTitle.toLowerCase()} ${expectedArtist.toLowerCase()}`;

  if (BLOCKED_SAAVN_KEYWORDS.some((kw) => combined.includes(kw) && !queryCombined.includes(kw))) {
    return false;
  }

  const expectedTitleTokens = normalizeMatchTokens(expectedTitle);
  const candidateTitleTokens = normalizeMatchTokens(candidateTitle);
  if (expectedTitleTokens.size > 0) {
    let hits = 0;
    for (const tok of expectedTitleTokens) {
      if (candidateTitleTokens.has(tok)) hits++;
    }
    if (hits / expectedTitleTokens.size < 0.6) return false;
  }

  const expectedArtistTokens = normalizeMatchTokens(expectedArtist);
  const candidateArtistTokens = normalizeMatchTokens(candidateArtist);
  if (expectedArtistTokens.size > 0) {
    let artistHit = false;
    for (const tok of expectedArtistTokens) {
      if (candidateArtistTokens.has(tok)) {
        artistHit = true;
        break;
      }
    }
    if (!artistHit) return false;
  }

  if (
    expectedDurationSec &&
    candidateDurationSec &&
    expectedDurationSec > 0 &&
    candidateDurationSec > 0 &&
    Math.abs(expectedDurationSec - candidateDurationSec) > 12
  ) {
    return false;
  }

  return true;
}

const COMPILATION_ALBUM_KEYWORDS = [
  'hits',
  'best of',
  'top ',
  'melody',
  'patriotic',
  'non-stop',
  'nonstop',
  'collection',
  'evergreen',
  'playlist',
  'vol.',
  'essentials',
  'romantic ',
  'konjam paatu',
  'party mix',
  'super hits',
  'golden ',
  'classics',
  'chartbusters',
  'trending',
  'love songs',
  'sad songs',
  'songs 20',
];

function scoreAlbumPreference(track: EdgeTrack, expectedTitle: string): number {
  const albumLower = (track.album || '').toLowerCase();
  const artLower = (track.artworkUrl || '').toLowerCase();
  const combined = `${albumLower} ${artLower}`;
  let score = 0;
  const fromMatch = expectedTitle.match(/from\s+["']([^"']+)["']/i)?.[1]?.toLowerCase().trim();
  if (fromMatch && (albumLower.includes(fromMatch) || artLower.includes(fromMatch.replace(/\s+/g, '-')))) {
    score += 100;
  }
  if (COMPILATION_ALBUM_KEYWORDS.some((kw) => combined.includes(kw))) {
    score -= 80;
  }
  const cleanTitle = expectedTitle.replace(/\(.*?\)|\[.*?\]/g, '').toLowerCase().trim();
  if (cleanTitle.length >= 4 && albumLower.includes(cleanTitle)) {
    score += 40;
  }
  return score;
}

function mapDirectSaavnSong(item: Record<string, unknown>): EdgeTrack | null {
  const more = (item.more_info || {}) as Record<string, unknown>;
  const enc = String(more.encrypted_media_url || item.encrypted_media_url || '').trim();
  const decrypted = decryptJioSaavnMediaUrl(enc);
  if (!decrypted) return null;

  const rawArt = String(item.image || '')
    .replace(/^http:\/\//i, 'https://')
    .replace(/_(?:50x50|150x150)\.jpg/i, '_500x500.jpg');

  const artistMap = more.artistMap as { primary_artists?: Array<{ name?: string }> } | undefined;
  const artist =
    artistMap?.primary_artists
      ?.map((a) => String(a.name || '').trim())
      .filter(Boolean)
      .join(', ') ||
    String(more.music || item.subtitle || 'Unknown Artist').split(' - ')[0].trim();

  return {
    id: `jiosaavn:${String(item.id || crypto.randomUUID())}`,
    provider: 'jiosaavn',
    title: decodeHtml(String(item.title || 'Untitled')),
    artist: decodeHtml(artist),
    album: decodeHtml(String(more.album || item.album || 'Single')),
    language: String(item.language || 'Global'),
    durationSec: Number(more.duration || item.duration) || 0,
    artworkUrl: rawArt ? `/api/music/artwork?url=${encodeURIComponent(rawArt)}` : '',
    streamUrl: `/api/music/stream?url=${encodeURIComponent(decrypted)}`,
    bitrate: '320kbps',
  };
}

async function searchDirectJioSaavn(query: string, limit = 16): Promise<EdgeTrack[]> {
  try {
    const apiUrl =
      `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0` +
      `&api_version=4&ctx=web6dot0&q=${encodeURIComponent(query)}&n=${limit}`;
    const res = await fetch(apiUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Referer: 'https://www.jiosaavn.com/',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
    const results = Array.isArray(json?.results) ? json.results : [];
    return results.map(mapDirectSaavnSong).filter((t): t is EdgeTrack => Boolean(t));
  } catch {
    return [];
  }
}

async function searchSaavnSongs(query: string, limit = 16): Promise<EdgeTrack[]> {
  const lowerQuery = query.toLowerCase();
  const filterAndSort = (rawList: EdgeTrack[]) =>
    dedupeEdgeTracks(
      rawList.filter((t) => {
        const combined = `${t.title.toLowerCase()} ${t.artist.toLowerCase()}`;
        return !BLOCKED_SAAVN_KEYWORDS.some((kw) => combined.includes(kw) && !lowerQuery.includes(kw));
      })
    )
      .sort((a, b) => scoreAlbumPreference(b, query) - scoreAlbumPreference(a, query))
      .slice(0, limit);

  // 1. Primary: Official direct jiosaavn.com/api.php (zero third-party quota/402/429 outages)
  const direct = filterAndSort(await searchDirectJioSaavn(query, limit));
  if (direct.length > 0) return direct;

  // 2. Secondary fallback: saavn.sumit.co mirror
  try {
    const res = await fetch(
      `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(query)}&page=0&limit=${limit}`,
      { headers: { 'User-Agent': 'MICA-Edge/1.1' }, signal: AbortSignal.timeout(4500) }
    );
    if (res.ok) {
      const json = (await res.json()) as { data?: { results?: Array<Record<string, unknown>> } };
      const results = Array.isArray(json?.data?.results) ? json.data.results : [];
      const fallback = filterAndSort(results.map(mapSumitSong).filter((t): t is EdgeTrack => Boolean(t)));
      if (fallback.length > 0) return fallback;
    }
  } catch {
    // ignore
  }
  return [];
}

async function getCuratedPlaylists() {
  const defs = [
    {
      id: '1170578779',
      title: 'Tamil 1990s Chartbusters',
      subtitle: '100 Golden Retro Hits',
      coverQuery: 'Roja AR Rahman Tamil',
      searchQuery: 'Tamil 1990s Classic Golden Hits',
      songCount: 100,
    },
    {
      id: '1170578783',
      title: 'Tamil 2000s Melodies',
      subtitle: 'Romantic & Dance Beats',
      coverQuery: 'Minnale Harris Jayaraj Tamil',
      searchQuery: 'Tamil 2000s Hits Harris AR Rahman',
      songCount: 100,
    },
    {
      id: '1170578788',
      title: 'Tamil 2010s Viral Hits',
      subtitle: 'Modern Chartbusters',
      coverQuery: '3 Moonu Anirudh Tamil',
      searchQuery: 'Tamil 2010s Anirudh Yuvan Hits',
      songCount: 100,
    },
    {
      id: '1302055776',
      title: 'Top 100 Tamil Today',
      subtitle: 'Weekly Most Streamed Hits',
      coverQuery: 'Jailer Anirudh Tamil',
      searchQuery: 'Top Tamil Songs Anirudh 2026',
      songCount: 100,
    },
    {
      id: '158221976',
      title: 'A.R. Rahman Maestro',
      subtitle: 'Oscar Winning Melodies',
      coverQuery: 'Alaipayuthey AR Rahman Tamil',
      searchQuery: 'AR Rahman Greatest Tamil Hits',
      songCount: 100,
    },
    {
      id: '82903723',
      title: 'Harris Jayaraj Magic',
      subtitle: 'Melody & Romance',
      coverQuery: 'Vaaranam Aayiram Harris Jayaraj',
      searchQuery: 'Harris Jayaraj Best Tamil Songs',
      songCount: 100,
    },
  ];
  const results = await Promise.all(
    defs.map(async (d) => {
      try {
        const songs = await searchSaavnSongs(d.coverQuery, 6);
        const pick =
          songs.find((s) => s.artworkUrl && !isCompilationLikeTrack(s) && !s.artworkUrl.includes('/artists/')) ||
          songs.find((s) => s.artworkUrl && !s.artworkUrl.includes('/artists/'));
        return {
          id: d.id,
          key: `id:${d.id.toLowerCase()}`,
          title: d.title,
          subtitle: d.subtitle,
          searchQuery: d.searchQuery,
          songCount: d.songCount,
          coverUrl: pick?.artworkUrl || '',
        };
      } catch {
        return {
          id: d.id,
          key: `id:${d.id.toLowerCase()}`,
          title: d.title,
          subtitle: d.subtitle,
          searchQuery: d.searchQuery,
          songCount: d.songCount,
          coverUrl: '',
        };
      }
    })
  );
  return results;
}

async function raceYouTubeSearch(query: string, limit: number) {
  const fromInnerTube = async () => {
    const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      signal: AbortSignal.timeout(3000),
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: '2.20241126.01.00' } },
        query,
      }),
    });
    if (!res.ok) throw new Error('innertube');
    const json = (await res.json()) as {
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{
                    videoRenderer?: {
                      videoId?: string;
                      title?: { runs?: Array<{ text?: string }> };
                      ownerText?: { runs?: Array<{ text?: string }> };
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };
    };
    const secs =
      json?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const out: Array<Record<string, unknown>> = [];
    for (const sec of secs) {
      for (const item of sec.itemSectionRenderer?.contents || []) {
        const vr = item.videoRenderer;
        if (!vr?.videoId) continue;
        out.push({
          videoId: vr.videoId,
          title: vr.title?.runs?.map((r) => r.text || '').join('') || 'YouTube Video',
          author: vr.ownerText?.runs?.[0]?.text || 'YouTube',
          durationSec: 0,
          thumbnailUrl: `/api/music/artwork?url=${encodeURIComponent(`https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`)}`,
          watchUrl: `https://www.youtube.com/watch?v=${vr.videoId}`,
        });
        if (out.length >= limit) break;
      }
    }
    if (out.length === 0) throw new Error('empty');
    return out;
  };

  const fromInvidious = async (host: string) => {
    const res = await fetch(
      `${host}/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(3000) }
    );
    if (!res.ok) throw new Error('invidious');
    const items = (await res.json()) as Array<{
      videoId?: string;
      title?: string;
      author?: string;
      lengthSeconds?: number;
    }>;
    if (!Array.isArray(items) || items.length === 0) throw new Error('empty');
    return items.slice(0, limit).map((it) => ({
      videoId: it.videoId || '',
      title: it.title || 'YouTube Video',
      author: it.author || 'YouTube',
      durationSec: Number(it.lengthSeconds) || 0,
      thumbnailUrl: `/api/music/artwork?url=${encodeURIComponent(`https://i.ytimg.com/vi/${it.videoId}/hqdefault.jpg`)}`,
      watchUrl: `https://www.youtube.com/watch?v=${it.videoId}`,
    }));
  };

  try {
    return await Promise.any([
      fromInnerTube(),
      fromInvidious('https://invidious.nerdvpn.de'),
      fromInvidious('https://inv.nadeko.net'),
      fromInvidious('https://yewtu.be'),
    ]);
  } catch {
    return [];
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-Requested-With, Range, If-None-Match',
          'Access-Control-Expose-Headers': 'ETag, Content-Range, Content-Length, Accept-Ranges',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    const url = new URL(request.url);

    // 1. Health Check
    if (url.pathname === '/api/health') {
      return applyShieldHeaders(Response.json({ ok: true, shield: 'active' }));
    }

    // 2. WebSocket Jam Sync -> Durable Object Room
    if (url.pathname === '/ws/jam' || url.pathname.startsWith('/ws/jam/')) {
      const roomCode = (url.searchParams.get('room') || 'default').toUpperCase();
      const id = env.JAM_ROOMS.idFromName(roomCode);
      return env.JAM_ROOMS.get(id).fetch(request);
    }

    // 2b. Cross-Device Library Sync -> SQLite-backed Durable Object (100k writes/day free tier)
    const syncMatch = url.pathname.match(/^\/sync\/([^/]+?)(?:\/(merge|ws))?\/?$/);
    if (syncMatch) {
      const rawUser = decodeURIComponent(syncMatch[1] || '').trim().replace(/^@+/, '');
      if (!/^[a-zA-Z0-9._-]{3,32}$/.test(rawUser)) {
        return applyShieldHeaders(Response.json({ error: 'Invalid sync username' }, { status: 400 }));
      }
      const id = env.USER_SYNC.idFromName(rawUser.toLowerCase());
      const stub = env.USER_SYNC.get(id);
      const doUrl = new URL(request.url);
      doUrl.searchParams.set('username', rawUser);
      doUrl.pathname = syncMatch[2] === 'merge' ? '/merge' : syncMatch[2] === 'ws' ? '/ws' : '/';
      const res = await stub.fetch(new Request(doUrl.toString(), request));
      if (syncMatch[2] === 'ws') return res;
      return applyShieldHeaders(res);
    }

    // 3a. Exact MICA Android AiAccessGate (6-digit code + optional TOTP)
    if (url.pathname === '/api/ai/status') {
      const secret = env.MICA_AI_SESSION_SECRET || 'mica-edge-session-v1';
      const unlocked = await verifyAiSessionCookie(request, secret);
      return applyShieldHeaders(Response.json({ unlocked }));
    }

    if (url.pathname === '/api/ai/unlock' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { code?: string };
      const clean = String(body.code || '').replace(/\D/g, '').slice(0, 6);
      if (clean.length !== 6) {
        return applyShieldHeaders(Response.json({ unlocked: false, error: 'Enter 6 digits' }, { status: 400 }));
      }
      const hashed = await sha256Hex(`mica-default-v1:${clean}`);
      let valid = constantTimeEqualHex(hashed, DEFAULT_AI_CODE_HASH);
      if (!valid && env.MICA_AI_TOTP_SECRET) {
        valid = await verifyTotpCode(env.MICA_AI_TOTP_SECRET, clean);
      }
      if (!valid) {
        return applyShieldHeaders(Response.json({ unlocked: false, error: 'Invalid 6-digit code' }, { status: 401 }));
      }
      const secret = env.MICA_AI_SESSION_SECRET || 'mica-edge-session-v1';
      const token = await signAiSessionToken(secret, Date.now() + 7 * 24 * 60 * 60 * 1000);
      const res = Response.json({ unlocked: true });
      res.headers.set(
        'Set-Cookie',
        `mica_ai_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Secure; Path=/; Max-Age=${7 * 24 * 60 * 60}`
      );
      return applyShieldHeaders(res, 0, true);
    }

    if (url.pathname === '/api/ai/lock' && request.method === 'POST') {
      const res = Response.json({ unlocked: false });
      res.headers.set(
        'Set-Cookie',
        'mica_ai_session=; HttpOnly; SameSite=Lax; Secure; Path=/; Max-Age=0'
      );
      return applyShieldHeaders(res, 0, true);
    }

    // 3b. SSRF-Safe Public HTTPS Artwork Proxy (24h edge cache, 2MB cap)
    if (url.pathname === '/api/music/artwork') {
      const rawParam = url.searchParams.get('url') || '';
      const { cleanUrl, strippedCount } = sanitizeExternalUrl(rawParam);
      let target = isSafePublicImageUrl(cleanUrl);
      if (!target) {
        return applyShieldHeaders(Response.json({ error: 'Invalid artwork URL' }, { status: 403 }), strippedCount);
      }
      const cache = caches.default;
      const cacheKey = new Request(`https://mica-artwork-cache.internal/${encodeURIComponent(target.toString())}`);
      const cached = await cache.match(cacheKey);
      if (cached) {
        return applyShieldHeaders(cached, strippedCount);
      }

      let res: Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        const candidate = await fetch(target.toString(), {
          headers: { 'User-Agent': 'MICA-Edge/1.1' },
          redirect: 'manual',
        });
        if (candidate.status >= 300 && candidate.status < 400) {
          const loc = candidate.headers.get('location');
          if (!loc) break;
          const nextTarget = isSafePublicImageUrl(new URL(loc, target).toString());
          if (!nextTarget) {
            return applyShieldHeaders(Response.json({ error: 'Disallowed artwork redirect' }, { status: 403 }), strippedCount);
          }
          target = nextTarget;
          continue;
        }
        res = candidate;
        break;
      }

      if (!res || !res.ok) {
        return applyShieldHeaders(Response.json({ error: 'Artwork unavailable' }, { status: 502 }), strippedCount);
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.startsWith('image/')) {
        return applyShieldHeaders(Response.json({ error: 'Non-image response' }, { status: 415 }), strippedCount);
      }
      const buf = await res.arrayBuffer();
      if (buf.byteLength > 2 * 1024 * 1024) {
        return applyShieldHeaders(Response.json({ error: 'Artwork too large' }, { status: 413 }), strippedCount);
      }
      const imgRes = new Response(buf, {
        status: 200,
        headers: {
          'Content-Type': ct,
          'Cache-Control': 'public, max-age=86400, s-maxage=86400',
          'Access-Control-Allow-Origin': '*',
        },
      });
      ctx.waitUntil(cache.put(cacheKey, imgRes.clone()));
      return applyShieldHeaders(imgRes, strippedCount);
    }

    // 3c. Proxy Music Stream (with CORS-safe .m3u8 manifest rewriting & Kodai edge caching)
    if (url.pathname === '/api/music/stream') {
      const rawParam = url.searchParams.get('url') || '';
      const { cleanUrl, strippedCount } = sanitizeExternalUrl(rawParam);
      let target = isAllowedMediaUrl(cleanUrl);
      if (!target) {
        return applyShieldHeaders(Response.json({ error: 'Disallowed media URL' }, { status: 403 }), strippedCount);
      }
      const isKodaiSegment =
        target.hostname.includes('bitgravity.com') && /\.(ts|aac|m4s)$/i.test(target.pathname);
      const isKodaiManifest =
        target.hostname.includes('bitgravity.com') && target.pathname.endsWith('.m3u8');
      const cache = caches.default;
      const streamCacheKey =
        isKodaiSegment || isKodaiManifest
          ? new Request(`https://mica-kodai-cache.internal/${encodeURIComponent(target.toString())}`)
          : null;
      if (streamCacheKey) {
        const cached = await cache.match(streamCacheKey);
        if (cached) return applyShieldHeaders(cached, strippedCount);
      }

      const upstreamHeaders = new Headers({
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: '*/*',
      });
      const range = request.headers.get('range');
      if (range) {
        upstreamHeaders.set('Range', range);
      }

      const fetchWithRetry = async (targetUrl: string): Promise<Response> => {
        const first = await fetch(targetUrl, { headers: upstreamHeaders, redirect: 'manual' });
        if (first.status === 502 || first.status === 503) {
          await new Promise((r) => setTimeout(r, 180));
          return fetch(targetUrl, { headers: upstreamHeaders, redirect: 'manual' });
        }
        return first;
      };

      let res: Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        const candidate = await fetchWithRetry(target.toString());
        if (candidate.status >= 300 && candidate.status < 400) {
          const loc = candidate.headers.get('location');
          if (!loc) break;
          const nextTarget = isAllowedMediaUrl(new URL(loc, target).toString());
          if (!nextTarget) {
            return applyShieldHeaders(Response.json({ error: 'Disallowed redirect target' }, { status: 403 }), strippedCount);
          }
          target = nextTarget;
          continue;
        }
        res = candidate;
        break;
      }

      if (!res) return applyShieldHeaders(Response.json({ error: 'Upstream unavailable' }, { status: 502 }), strippedCount);

      if (!res.ok && target.hostname.includes('bitgravity.com') && target.pathname.includes('pbaudio051')) {
        target = new URL('https://radio.wavespb.com/live/eef8fc0421c2cc48/eef8fc0421c2cc48.m3u8');
        res = await fetchWithRetry(target.toString());
      }

      const contentType = res.headers.get('content-type') || '';
      if (
        url.pathname === '/api/music/stream' &&
        (target.pathname.endsWith('.m3u8') || contentType.includes('mpegurl'))
      ) {
        const text = await res.text();
        const rewritten = text
          .split('\n')
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) return line;
            try {
              const abs = new URL(trimmed, target).toString();
              return `/api/music/stream?url=${encodeURIComponent(abs)}`;
            } catch {
              return line;
            }
          })
          .join('\n');
        const hlsHeaders = new Headers({
          'Content-Type': 'application/vnd.apple.mpegurl',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': isKodaiManifest ? 'public, max-age=2, s-maxage=2' : 'no-cache',
        });
        const m3u8Res = new Response(rewritten, { status: res.status, headers: hlsHeaders });
        if (streamCacheKey && res.ok) {
          ctx.waitUntil(cache.put(streamCacheKey, m3u8Res.clone()));
        }
        return applyShieldHeaders(m3u8Res, strippedCount);
      }

      const headers = new Headers(res.headers);
      headers.set('Access-Control-Allow-Origin', '*');
      headers.set('Access-Control-Expose-Headers', 'ETag, Content-Range, Content-Length, Accept-Ranges');
      // Never cache HTTP 206 byte-range responses at the edge (prevents mismatched Content-Range stalls)
      const isPartialOrRange = res.status === 206 || Boolean(range);
      headers.set(
        'Cache-Control',
        isPartialOrRange
          ? 'no-store'
          : isKodaiSegment
            ? 'public, max-age=60, s-maxage=60'
            : target.pathname.endsWith('.ts')
              ? 'public, max-age=60'
              : 'public, max-age=86400'
      );
      const mediaRes = new Response(res.body, { status: res.status, headers });
      if (streamCacheKey && res.ok && !isPartialOrRange) {
        ctx.waitUntil(cache.put(streamCacheKey, mediaRes.clone()));
      }
      return applyShieldHeaders(mediaRes, strippedCount);
    }

    if (url.pathname === '/api/music/home' && request.method === 'GET') {
      // 6-hour Cloudflare Cache API entry so cold-cache subrequests stay rare & fast
      const homeCacheKey = new Request('https://mica-home-cache.internal/v5/ost-home', { method: 'GET' });
      const cachedHome = await caches.default.match(homeCacheKey);
      if (cachedHome) {
        return applyShieldHeaders(cachedHome);
      }

      // Strictly 22 + 10 + 6 = 38 single-mirror subrequests (12 below Cloudflare's 50-subrequest cap)
      const tamilOsts: Array<[string, string]> = [
        ['Hukum Jailer', 'jailer'],
        ['Badass Leo', 'leo'],
        ['Vikram Title Track', 'vikram'],
        ['Manasilaayo Vettaiyan', 'vettaiyan'],
        ['Hey Minnale Amaran', 'amaran'],
        ['Vaathi Coming Master', 'master'],
        ['Selfie Pulla Kaththi', 'kaththi'],
        ['Marana Mass Petta', 'petta'],
        ['Machi Open the Bottle Mankatha', 'mankatha'],
        ['Kilimanjaro Enthiran', 'enthiran'],
        ['Donu Donu Donu Maari', 'maari'],
        ['Idhazhin Oram 3', '3'],
        ['Vaadi Pulla Vaadi Meesaya Murukku', 'meesaya'],
        ['Kill and Destroy Kaithi', 'kaithi'],
        ['Chellamma Doctor', 'doctor'],
        ['Arabic Kuthu Beast', 'beast'],
        ['Megham Karukatha Thiruchitrambalam', 'thiruchitrambalam'],
        ['Maara Theme Soorarai Pottru', 'soorarai'],
        ['Yennoda Vaazhkai Asuran', 'asuran'],
        ['Goindhamma Vada Chennai', 'vada-chennai'],
        ['Assaultu Jigarthanda', 'jigarthanda'],
        ['Othaiyadi Pathayila Kanaa', 'kanaa'],
      ];
      const classicOsts: Array<[string, string]> = [
        ['Kaadhal Rojave Roja', 'roja'],
        ['Pachai Nirame Alaipayuthey', 'alaipayuthey'],
        ['Uyire Bombay', 'bombay'],
        ['Randakka Anniyan', 'anniyan'],
        ['Balleilakka Sivaji', 'sivaji'],
        ['Devathaiya Kandein Kadhal Kondaen', 'kadhal-kondaen'],
        ['Rakkamma Kaiya Thattu Thalapathi', 'thalapathi'],
        ['Mandram Vandha Mouna Ragam', 'mouna-ragam'],
        ['Google Google Thuppakki', 'thuppakki'],
        ['Munbe Vaa Sillunu Oru Kaadhal', 'sillunu'],
      ];
      const melodyOsts: Array<[string, string]> = [
        ['Annul Maelae Vaaranam Aayiram', 'vaaranam'],
        ['Vaseegara Minnale', 'minnale'],
        ['Hosanna Vinnaithaandi Varuvaayaa', 'vinnaithaandi'],
        ['Adada Mazhaida Paiyaa', 'paiyaa'],
        ['Nenje Nenje Ayan', 'ayan'],
        ['Kaathalae Kaathalae 96', '96'],
      ];

      const strictBadRe =
        /(best[-_ ]?of|patriotic|top[-_ ]?\d+|top[-_ ]?tamil|top[-_ ]?singers|hits[-_ ]?of|evergreen|non[-_ ]?stop|jukebox|super[-_ ]?hits|mashup|on[-_ ]?repeat|dance[-_ ]?hits|dancing[-_ ]?dhamaka|beat[-_ ]?the[-_ ]?heat|love[-_ ]?vibes|feelings[-_ ]?pop|pop[-_ ]?remix|love[-_ ]?anthems?|love[-_ ]?notes|star[-_ ]?hits|melody[-_ ]?hits|party[-_ ]?time|tamil[-_ ]?hits|manirathnam[-_ ]?hits|dhanush[-_ ]?hits|yuvan[-_ ]?hits|dhanush[-_ ]?and[-_ ]?simbu|summer[-_ ]?vibes|favorites[-_ ]?of|love[-_ ]?diaries|kollywood[-_ ]?|chartbusters|reels?|whatsapp|shorts|rap[-_ ]?mix|remix|lofi|lo[-_ ]?fi|slowed|reverb|karaoke|instrumental|8d[-_ ]?audio|\/artists\/|yt3\.|\bpov[-_ ]|(?:hits|top|best|party|remix|mashup|trending|playlist)[-_ ]?(?:of[-_ ]?)?202\d|202\d[-_ ]?(?:hits|top|best|party|remix|mashup|special|tamil))/i;
      const otherLangRe = /\((telugu|hindi|malayalam|kannada|punjabi|bengali|marathi)\)/i;
      const otherLangSlugRe = /(?:[-_/]|^)(telugu|hindi|malayalam|kannada|punjabi|bhojpuri|bengali|marathi)(?:[-_/]|$)/i;

      const decodeRawArt = (artUrl: string) => {
        try {
          if (artUrl.includes('/api/music/artwork?')) {
            return (
              new URLSearchParams(artUrl.slice(artUrl.indexOf('?') + 1)).get('url') || artUrl
            ).toLowerCase();
          }
        } catch {
          // ignore
        }
        return artUrl.toLowerCase();
      };

      const fetchOstCandidates = async (query: string, movieSlug: string): Promise<EdgeTrack[]> => {
        try {
          // Single direct jiosaavn.com/api.php fetch (1 subrequest per OST, zero mirror quota limits)
          const rawTracks = await searchDirectJioSaavn(query, 8);
          const mapped = rawTracks
            .filter((t): t is EdgeTrack => Boolean(t && t.artworkUrl && t.streamUrl))
            .filter((t) => {
              const lang = (t.language || '').toLowerCase();
              const rawArt = decodeRawArt(t.artworkUrl);
              const meta = `${t.title} ${t.album}`.toLowerCase();
              if (lang && lang !== 'tamil') return false;
              if (otherLangRe.test(meta) || otherLangSlugRe.test(rawArt)) return false;
              if (strictBadRe.test(meta) || strictBadRe.test(rawArt)) return false;
              if (/\b(bgm|love[-_ ]?duet|beats[-_ ]?of[-_ ]?love|duet[-_ ]?songs)\b/i.test(`${meta} ${rawArt}`)) return false;
              if (isCompilationLikeTrack(t)) return false;
              return true;
            });
          const slugNorm = movieSlug.replace(/[^a-z0-9]/g, '');
          mapped.sort((a, b) => {
            const aArt = decodeRawArt(a.artworkUrl).replace(/[^a-z0-9]/g, '');
            const bArt = decodeRawArt(b.artworkUrl).replace(/[^a-z0-9]/g, '');
            const aAlb = (a.album || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            const bAlb = (b.album || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            const aScore =
              (slugNorm.length >= 2 && (aArt.includes(slugNorm) || aAlb.includes(slugNorm)) ? 100 : 0) +
              (a.streamUrl.includes('_320') ? 20 : 0) +
              (a.album.toLowerCase().includes('original') || aArt.includes('soundtrack') ? 15 : 0);
            const bScore =
              (slugNorm.length >= 2 && (bArt.includes(slugNorm) || bAlb.includes(slugNorm)) ? 100 : 0) +
              (b.streamUrl.includes('_320') ? 20 : 0) +
              (b.album.toLowerCase().includes('original') || bArt.includes('soundtrack') ? 15 : 0);
            return bScore - aScore;
          });
          return mapped;
        } catch {
          return [];
        }
      };

      const [tamilLists, classicLists, melodyLists] = await Promise.all([
        Promise.all(tamilOsts.map(([q, slug]) => fetchOstCandidates(q, slug))),
        Promise.all(classicOsts.map(([q, slug]) => fetchOstCandidates(q, slug))),
        Promise.all(melodyOsts.map(([q, slug]) => fetchOstCandidates(q, slug))),
      ]);

      const seenIds = new Set<string>();
      const seenArt = new Set<string>();
      const pickUnique = (lists: EdgeTrack[][]): EdgeTrack[] => {
        const out: EdgeTrack[] = [];
        for (const list of lists) {
          const hit = list.find((t) => {
            const artKey = decodeRawArt(t.artworkUrl);
            return !seenIds.has(t.id) && !seenArt.has(artKey);
          });
          if (hit) {
            seenIds.add(hit.id);
            seenArt.add(decodeRawArt(hit.artworkUrl));
            out.push(hit);
          }
        }
        return out;
      };

      const tamil = pickUnique(tamilLists);
      const classics = pickUnique(classicLists);
      const melodies = pickUnique(melodyLists);

      const canCache = tamil.length >= 10;
      const response = Response.json(
        { tamil, classics, melodies, english: [], hindi: [] },
        {
          headers: {
            // Never cache empty/partial error responses!
            'Cache-Control': canCache ? 'public, max-age=21600' : 'no-store',
          },
        }
      );
      if (canCache) {
        ctx.waitUntil(caches.default.put(homeCacheKey, response.clone()));
      }
      return applyShieldHeaders(response);
    }

    // Official YouTube Data API v3 lookup (cached 7 days in Cloudflare Cache API).
    // Returns { videoId: null } gracefully when YOUTUBE_API_KEY is unset, quota exceeded, or no match.
    if (url.pathname === '/api/music/yt-id' && request.method === 'GET') {
      const title = (url.searchParams.get('title') || '').trim().slice(0, 120);
      const artist = (url.searchParams.get('artist') || '').trim().slice(0, 120);
      if (!title) {
        return applyShieldHeaders(Response.json({ videoId: null, reason: 'Missing title' }));
      }
      const apiKey = (env.YOUTUBE_API_KEY || '').trim();
      if (!apiKey) {
        return applyShieldHeaders(
          Response.json({ videoId: null, reason: 'YOUTUBE_API_KEY not configured' })
        );
      }

      const normKey = `${title.toLowerCase()}::${artist.toLowerCase()}`.replace(/\s+/g, ' ').trim();
      const cacheReq = new Request(
        `${url.origin}/__mica_cache/yt-id/${encodeURIComponent(normKey)}`,
        { method: 'GET' }
      );
      const cached = await caches.default.match(cacheReq);
      if (cached) {
        return applyShieldHeaders(cached);
      }

      const query = `${title} ${artist} audio`.trim();
      const ytApiUrl =
        `https://www.googleapis.com/youtube/v3/search` +
        `?part=snippet&type=video&videoCategoryId=10&maxResults=3` +
        `&q=${encodeURIComponent(query)}&key=${encodeURIComponent(apiKey)}`;
      try {
        const res = await fetch(ytApiUrl, { signal: AbortSignal.timeout(4500) });
        if (!res.ok) {
          const reason =
            res.status === 403 || res.status === 429
              ? `YouTube API quota/key HTTP ${res.status}`
              : `YouTube API HTTP ${res.status}`;
          return applyShieldHeaders(Response.json({ videoId: null, reason }));
        }
        const json = (await res.json()) as {
          items?: Array<{
            id?: { videoId?: string };
            snippet?: { title?: string; channelTitle?: string };
          }>;
        };
        const items = (json.items || []).filter((it) => Boolean(it.id?.videoId));
        if (items.length === 0) {
          const missRes = Response.json(
            { videoId: null, reason: 'No YouTube music match' },
            { headers: { 'Cache-Control': 'public, max-age=3600' } }
          );
          ctx.waitUntil(caches.default.put(cacheReq, missRes.clone()));
          return applyShieldHeaders(missRes);
        }

        const titleLower = title.toLowerCase();
        const artistFirst = artist.toLowerCase().split(/[,&•]/)[0]?.trim() || '';
        const badWords = /\b(lyric|lyrics|lyrical|karaoke|cover|slowed|reverb|8d|instrumental|reaction|tutorial|remix)\b/i;

        const scoreItem = (it: { snippet?: { title?: string; channelTitle?: string } }): number => {
          const st = (it.snippet?.title || '').toLowerCase();
          const ch = (it.snippet?.channelTitle || '').toLowerCase();
          let score = 0;
          if (ch.endsWith('- topic')) score += 60;
          if (ch.includes('official') || ch.includes('vevo') || ch.includes('music')) score += 20;
          if (artistFirst && (ch.includes(artistFirst) || st.includes(artistFirst))) score += 25;
          if (st.includes(titleLower)) score += 30;
          if (badWords.test(st) && !badWords.test(titleLower)) score -= 50;
          return score;
        };

        items.sort((a, b) => scoreItem(b) - scoreItem(a));
        const best = items[0];
        const videoId = best.id?.videoId || null;
        const payload = {
          videoId,
          channelTitle: best.snippet?.channelTitle || '',
          matchedTitle: best.snippet?.title || '',
        };
        const out = Response.json(payload, {
          headers: { 'Cache-Control': 'public, max-age=604800' }, // 7 days
        });
        ctx.waitUntil(caches.default.put(cacheReq, out.clone()));
        return applyShieldHeaders(out);
      } catch (err) {
        const reason = err instanceof Error && err.name === 'TimeoutError'
          ? 'YouTube API timeout'
          : 'YouTube API network error';
        return applyShieldHeaders(Response.json({ videoId: null, reason }));
      }
    }

    if (url.pathname === '/api/music/resolve-audio' && request.method === 'GET') {
      const title = (url.searchParams.get('title') || '').trim().slice(0, 120);
      const artist = (url.searchParams.get('artist') || '').trim().slice(0, 120);
      const expectedSec = Number(url.searchParams.get('duration')) || 0;
      const sourceMode = (url.searchParams.get('source') || 'auto').toLowerCase();
      if (!title) {
        return applyShieldHeaders(Response.json({ error: 'Missing title' }, { status: 400 }));
      }

      const pipedHosts = [
        'https://pipedapi.kavin.rocks',
        'https://api.piped.private.coffee',
        'https://pipedapi.adminforge.de',
      ];
      const badTitleRe = /\b(lyric|lyrics|lyrical|official\s+video|music\s+video|video\s+song|karaoke|slowed|reverb|8d|instrumental|cover)\b/i;

      const tryResolveYtOpus = async (
        timeoutMs: number
      ): Promise<{
        result: {
          streamUrl: string;
          provider: string;
          codec: string;
          bitrateKbps: number;
          bitrate: string;
          loudnessDb?: number;
        } | null;
        reason: string;
      }> => {
        const q = `${title} ${artist}`.trim();
        const reasons: string[] = [];
        for (const host of pipedHosts) {
          const shortHost = host.replace(/^https?:\/\//, '');
          try {
            const sRes = await fetch(
              `${host}/search?q=${encodeURIComponent(q)}&filter=music_songs`,
              { signal: AbortSignal.timeout(timeoutMs) }
            );
            if (!sRes.ok) {
              reasons.push(`${shortHost} search HTTP ${sRes.status}`);
              continue;
            }
            const sJson = (await sRes.json()) as {
              items?: Array<{ url?: string; title?: string; uploaderName?: string; duration?: number }>;
            };
            const hit = (sJson.items || []).find((it) => {
              const itTitle = String(it.title || '');
              if (badTitleRe.test(itTitle) && !badTitleRe.test(title)) return false;
              const itDur = Number(it.duration) || 0;
              if (expectedSec > 0 && itDur > 0 && Math.abs(itDur - expectedSec) > 5) return false;
              return Boolean(it.url && it.url.includes('v='));
            });
            if (!hit?.url) {
              reasons.push(`${shortHost} no strict match`);
              continue;
            }
            const videoId = new URL(hit.url, 'https://youtube.com').searchParams.get('v');
            if (!videoId) {
              reasons.push(`${shortHost} invalid videoId`);
              continue;
            }
            const stRes = await fetch(`${host}/streams/${encodeURIComponent(videoId)}`, {
              signal: AbortSignal.timeout(timeoutMs),
            });
            if (!stRes.ok) {
              let detail = `HTTP ${stRes.status}`;
              try {
                const errJson = (await stRes.json()) as { error?: string; message?: string };
                if ((errJson.error || '').includes('SignInConfirmNotBot') || (errJson.message || '').includes('LOGIN_REQUIRED')) {
                  detail = `HTTP ${stRes.status} YouTube bot-check`;
                } else if (errJson.message) {
                  detail = `HTTP ${stRes.status} ${errJson.message.slice(0, 60)}`;
                }
              } catch {
                // ignore parse failure
              }
              reasons.push(`${shortHost} streams ${detail}`);
              continue;
            }
            const stJson = (await stRes.json()) as {
              audioStreams?: Array<{ url?: string; mimeType?: string; bitrate?: number; itag?: number }>;
              loudnessDb?: number;
            };
            const streams = (stJson.audioStreams || []).filter((s) => Boolean(s.url));
            if (streams.length === 0) {
              reasons.push(`${shortHost} empty audioStreams`);
              continue;
            }
            streams.sort((a, b) => {
              const aOpus = a.itag === 251 || a.mimeType?.toLowerCase().includes('opus') || a.url?.includes('itag=251') ? 1 : 0;
              const bOpus = b.itag === 251 || b.mimeType?.toLowerCase().includes('opus') || b.url?.includes('itag=251') ? 1 : 0;
              if (aOpus !== bOpus) return bOpus - aOpus;
              return (b.bitrate || 0) - (a.bitrate || 0);
            });
            const best = streams[0];
            if (!best.url) continue;
            const isOpus =
              best.itag === 251 ||
              Boolean(best.mimeType?.toLowerCase().includes('opus')) ||
              best.url.includes('itag=251');
            const kbps = best.bitrate ? Math.round(best.bitrate / 1000) : isOpus ? 160 : 128;
            return {
              result: {
                streamUrl: `/api/music/stream?url=${encodeURIComponent(best.url)}`,
                provider: 'ytmusic',
                codec: isOpus ? 'Opus' : 'AAC',
                bitrateKbps: kbps,
                bitrate: `${kbps}kbps`,
                loudnessDb: typeof stJson.loudnessDb === 'number' ? stJson.loudnessDb : undefined,
              },
              reason: '',
            };
          } catch (err) {
            const msg = err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'network error';
            reasons.push(`${shortHost} ${msg}`);
          }
        }
        return {
          result: null,
          reason: reasons.length > 0 ? reasons.join('; ') : 'All Piped hosts unavailable',
        };
      };

      const tryResolveSaavn = async () => {
        const tracks = await searchSaavnSongs(`${title} ${artist}`.trim(), 5);
        const match = tracks.find((t) => t.streamUrl);
        if (!match) return null;
        return {
          streamUrl: match.streamUrl,
          provider: 'jiosaavn',
          codec: 'AAC',
          bitrateKbps: 320,
          bitrate: match.bitrate || '320kbps',
          loudnessDb: undefined,
        };
      };

      if (sourceMode === 'jiosaavn') {
        const saavn = await tryResolveSaavn();
        return applyShieldHeaders(
          saavn ? Response.json(saavn) : Response.json({ error: 'JioSaavn not found' }, { status: 404 })
        );
      }

      if (sourceMode === 'yt-opus') {
        const yt = await tryResolveYtOpus(5000);
        return applyShieldHeaders(
          yt.result
            ? Response.json(yt.result)
            : Response.json(
                { error: 'YouTube Opus unavailable', fallbackReason: yt.reason },
                { status: 404 }
              )
        );
      }

      // Default: 'auto' -> YT Music Opus (2.5s budget) -> fallback to JioSaavn 320k AAC
      const ytAuto = await tryResolveYtOpus(2500);
      if (ytAuto.result) return applyShieldHeaders(Response.json(ytAuto.result));
      const saavnFallback = await tryResolveSaavn();
      return applyShieldHeaders(
        saavnFallback
          ? Response.json({ ...saavnFallback, fallbackReason: ytAuto.reason })
          : Response.json(
              { error: 'No playable stream found', fallbackReason: ytAuto.reason },
              { status: 404 }
            )
      );
    }

    if (url.pathname === '/api/music/search' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 180);
      const limit = Math.min(60, Math.max(1, Number(url.searchParams.get('limit')) || 24));
      if (!q) return applyShieldHeaders(Response.json({ query: '', resolvedFromSpotify: false, tracks: [] }));
      const hasExplicitLang = /\b(tamil|hindi|telugu|malayalam|kannada|english|bengali|punjabi|bhojpuri|marathi|gujarati|odia)\b/i.test(q);
      const [baseTracks, tamilTracks] = await Promise.all([
        searchSaavnSongs(q, limit),
        hasExplicitLang ? Promise.resolve([]) : searchSaavnSongs(`${q} tamil`, Math.min(20, limit)),
      ]);
      const merged = dedupeEdgeTracks([...tamilTracks, ...baseTracks]);
      const sorted = [
        ...merged.filter((t) => t.language?.toLowerCase() === 'tamil'),
        ...merged.filter((t) => t.language?.toLowerCase() !== 'tamil'),
      ].slice(0, limit);
      return applyShieldHeaders(Response.json({ query: q, resolvedFromSpotify: false, tracks: sorted }));
    }

    if (url.pathname === '/api/music/suggestions' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
      if (!q) return applyShieldHeaders(Response.json({ suggestions: [] }));
      const cacheKey = new Request(url.toString(), { method: 'GET' });
      const cached = await caches.default.match(cacheKey);
      if (cached) return applyShieldHeaders(cached);

      try {
        const res = await fetch(
          `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(q)}`,
          { signal: AbortSignal.timeout(2500) }
        );
        const json = (await res.json()) as [string, string[]];
        const suggestions = Array.isArray(json?.[1]) ? json[1].slice(0, 8) : [];
        const out = Response.json({ suggestions }, { headers: { 'Cache-Control': 'public, max-age=300' } });
        ctx.waitUntil(caches.default.put(cacheKey, out.clone()));
        return applyShieldHeaders(out);
      } catch {
        return applyShieldHeaders(Response.json({ suggestions: [] }));
      }
    }

    if (url.pathname === '/api/music/playlists' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return applyShieldHeaders(Response.json({ playlists: await getCuratedPlaylists() }));
      try {
        const directRes = await fetch(
          `https://www.jiosaavn.com/api.php?__call=search.getPlaylistResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(q)}&n=12`,
          {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
              Referer: 'https://www.jiosaavn.com/',
            },
            signal: AbortSignal.timeout(4500),
          }
        );
        if (directRes.ok) {
          const dJson = (await directRes.json()) as { results?: Array<Record<string, unknown>> };
          const dItems = Array.isArray(dJson?.results) ? dJson.results : [];
          if (dItems.length > 0) {
            const playlists = dItems.map((item) => {
              const id = String(item.id || '');
              const title = decodeHtml(String(item.title || 'Playlist'));
              const rawArt = String(item.image || '').replace(/^http:\/\//i, 'https://').replace(/_(?:50x50|150x150)\.jpg/i, '_500x500.jpg');
              const more = (item.more_info || {}) as Record<string, unknown>;
              return {
                id,
                key: `id:${id.toLowerCase()}`,
                title,
                subtitle: decodeHtml(String(item.subtitle || 'Playlist')),
                coverUrl: rawArt ? `/api/music/artwork?url=${encodeURIComponent(rawArt)}` : '',
                searchQuery: title,
                songCount: Number(more.song_count) || 40,
              };
            });
            return applyShieldHeaders(Response.json({ playlists }));
          }
        }
      } catch {
        // Fallback to mirror below
      }
      const mirrors = [
        `https://saavn.sumit.co/api/search/playlists?query=${encodeURIComponent(q)}&limit=12`,
      ];
      for (const target of mirrors) {
        try {
          const res = await fetch(target, { signal: AbortSignal.timeout(4500) });
          if (!res.ok) continue;
          const json = (await res.json()) as { data?: { results?: Array<Record<string, unknown>> } };
          const items = Array.isArray(json?.data?.results) ? json.data.results : [];
          if (items.length === 0) continue;
          const playlists = items.map((item) => {
            const id = String(item.id || '');
            const title = decodeHtml(String(item.name || item.title || 'Playlist'));
            const imgs = Array.isArray(item.image)
              ? (item.image as Array<{ url?: string; link?: string }>)
              : [];
            const rawArt = imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '';
            return {
              id,
              key: `id:${id.toLowerCase()}`,
              title,
              subtitle: decodeHtml(String(item.subtitle || 'Playlist')),
              coverUrl: rawArt ? `/api/music/artwork?url=${encodeURIComponent(rawArt.replace(/^http:\/\//i, 'https://'))}` : '',
              searchQuery: title,
              songCount: Number(item.songCount) || 40,
            };
          });
          return applyShieldHeaders(Response.json({ playlists }));
        } catch {
          // try next mirror
        }
      }
      return applyShieldHeaders(Response.json({ playlists: [] }));
    }

    if (url.pathname === '/api/music/playlist' && request.method === 'GET') {
      const id = (url.searchParams.get('id') || '').trim();
      const q = (url.searchParams.get('q') || url.searchParams.get('title') || 'Tamil Hits').trim();
      const limit = Math.min(100, Math.max(10, Number(url.searchParams.get('limit')) || 50));
      let collected: EdgeTrack[] = [];
      if (id) {
        try {
          const dRes = await fetch(
            `https://www.jiosaavn.com/api.php?__call=playlist.getDetails&_format=json&_marker=0&api_version=4&ctx=web6dot0&listid=${encodeURIComponent(id)}&n=100`,
            {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                Referer: 'https://www.jiosaavn.com/',
              },
              signal: AbortSignal.timeout(4500),
            }
          );
          if (dRes.ok) {
            const dJson = (await dRes.json()) as { list?: Array<Record<string, unknown>> };
            const tracks = (Array.isArray(dJson?.list) ? dJson.list : [])
              .map(mapDirectSaavnSong)
              .filter((t): t is EdgeTrack => Boolean(t));
            if (tracks.length > 0) {
              return applyShieldHeaders(Response.json({ tracks }));
            }
          }
        } catch {
          // fallback below
        }
        const plMirrors = [
          `https://saavn.sumit.co/api/playlists?id=${encodeURIComponent(id)}&limit=100`,
        ];
        for (const target of plMirrors) {
          try {
            const res = await fetch(target, { signal: AbortSignal.timeout(5000) });
            if (!res.ok) continue;
            const json = (await res.json()) as { data?: { songs?: Array<Record<string, unknown>> } };
            const songs = Array.isArray(json?.data?.songs) ? json.data.songs : [];
            collected = dedupeEdgeTracks(
              songs.map(mapSumitSong).filter((t): t is EdgeTrack => Boolean(t))
            );
            if (collected.length > 0) break;
          } catch {
            // try next mirror
          }
        }
      }
      if (collected.length < limit) {
        const extra = await searchSaavnSongs(q, limit - collected.length);
        collected = dedupeEdgeTracks([...collected, ...extra]).slice(0, limit);
      }
      return applyShieldHeaders(Response.json({ tracks: collected.slice(0, limit) }));
    }

    if (url.pathname === '/api/music/import-youtube' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { url?: string };
      const rawUrl = (body.url || '').trim();
      const listMatch = /[?&]list=([a-zA-Z0-9_-]+)/.exec(rawUrl);
      if (!listMatch) {
        return applyShieldHeaders(Response.json({ error: 'Invalid YouTube playlist URL' }, { status: 400 }));
      }
      const listId = listMatch[1];
      try {
        const res = await fetch(
          `https://invidious.nerdvpn.de/api/v1/playlists/${encodeURIComponent(listId)}`,
          { signal: AbortSignal.timeout(4500) }
        );
        if (res.ok) {
          const json = (await res.json()) as {
            title?: string;
            videos?: Array<{ videoId?: string; title?: string; author?: string }>;
          };
          const titles = (json.videos || []).slice(0, 20);
          const resolved = await Promise.all(
            titles.map(async (v) => {
              const expectedTitle = v.title || '';
              const expectedArtist = v.author || '';
              const q = `${expectedTitle} ${expectedArtist}`.trim();
              const hits = q ? await searchSaavnSongs(q, 5) : [];
              const matched = hits.find(
                (cand) =>
                  cand.bitrate === '320kbps' &&
                  isValidJioSaavnMatch(
                    expectedTitle,
                    expectedArtist,
                    undefined,
                    cand.title,
                    cand.artist,
                    cand.durationSec
                  )
              );
              return matched || null;
            })
          );
          const tracks = dedupeEdgeTracks(resolved.filter((t): t is EdgeTrack => Boolean(t)));
          return applyShieldHeaders(
            Response.json({
              title: json.title || 'YouTube Playlist',
              coverUrl: tracks[0]?.artworkUrl || '',
              tracks,
            })
          );
        }
      } catch {
        // fallback below
      }
      return applyShieldHeaders(Response.json({ error: 'Could not import YouTube playlist right now.' }, { status: 502 }));
    }

    if (url.pathname === '/api/music/radio' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      const tag = (url.searchParams.get('tag') || '').trim();
      const curated: EdgeTrack[] = [
        {
          id: 'radio:kodai-fm-100-5',
          provider: 'audius',
          title: 'Kodai FM 100.5',
          artist: 'Tamil Nadu · Akashvani 100.5 FM',
          album: 'Live Radio',
          language: 'Tamil',
          durationSec: 0,
          artworkUrl: '/kodai-fm-logo.png',
          streamUrl: 'https://air.pc.cdn.bitgravity.com/air/live/pbaudio051/chunklist.m3u8',
          isHls: true,
          isLive: true,
          bitrate: 'Live HLS',
        },
        {
          id: 'radio:fcc-coderadio',
          provider: 'audius',
          title: 'freeCodeCamp Code Radio',
          artist: 'Focus · Instrumental Beats',
          album: 'Live Radio',
          language: 'Global',
          durationSec: 0,
          artworkUrl: '/mica-logo.png',
          streamUrl: 'https://coderadio-admin-v2.freecodecamp.org/listen/coderadio/radio.mp3',
          isHls: false,
          isLive: true,
          bitrate: '128kbps MP3',
        },
        {
          id: 'radio:nightwave-plaza',
          provider: 'audius',
          title: 'Nightwave Plaza',
          artist: 'Synthwave · Vaporwave',
          album: 'Live Radio',
          language: 'Global',
          durationSec: 0,
          artworkUrl: '/mica-logo.png',
          streamUrl: 'https://radio.plaza.one/mp3',
          isHls: false,
          isLive: true,
          bitrate: '128kbps MP3',
        },
      ];
      const params = new URLSearchParams({
        limit: '24',
        hidebroken: 'true',
        order: 'clickcount',
        reverse: 'true',
      });
      if (q) params.set('name', q);
      if (tag) params.set('tag', tag);
      let stations: EdgeTrack[] = [];
      try {
        const res = await fetch(
          `https://de1.api.radio-browser.info/json/stations/search?${params.toString()}`,
          { headers: { 'User-Agent': 'MICA/1.1' }, signal: AbortSignal.timeout(4500) }
        );
        if (res.ok) {
          const rows = (await res.json()) as Array<{
            stationuuid?: string;
            name?: string;
            tags?: string;
            country?: string;
            url_resolved?: string;
            favicon?: string;
            bitrate?: number;
          }>;
          stations = rows
            .filter((r) => Boolean(r.url_resolved?.startsWith('https://')))
            .map((r) => ({
              id: `radio:${r.stationuuid || r.name || ''}`,
              provider: 'audius' as const,
              title: (r.name || 'Live Station').trim(),
              artist: `${(r.tags || 'Radio').split(',').slice(0, 2).join(' · ')} · ${r.country || 'Global'}`,
              album: 'Live Radio',
              language: r.country || 'Global',
              durationSec: 0,
              artworkUrl:
                r.favicon && r.favicon.startsWith('https://')
                  ? `/api/music/artwork?url=${encodeURIComponent(r.favicon)}`
                  : '',
              streamUrl: r.url_resolved || '',
              isHls: (r.url_resolved || '').includes('.m3u8'),
              isLive: true,
              bitrate: r.bitrate ? `${r.bitrate}kbps` : 'Live',
            }));
        }
      } catch {
        // fallback to curated
      }
      return applyShieldHeaders(Response.json({ curated, stations }));
    }

    if (url.pathname === '/api/music/lyrics' && request.method === 'GET') {
      const rawTitle = (url.searchParams.get('title') || '').trim();
      const rawArtist = (url.searchParams.get('artist') || '').trim();
      const targetDuration = Number(url.searchParams.get('duration') || '0') || 0;
      if (!rawTitle) return applyShieldHeaders(Response.json({ synced: false, lines: [], source: 'Unavailable' }));

      const cleanTitle = rawTitle
        .split(/[•·|]/)[0]
        .replace(/\s*\([^)]*from\s+[^)]*\)/gi, '')
        .replace(/\s*\[[^\]]*\]/g, '')
        .replace(/['"`]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || rawTitle;
      const primaryArtist = rawArtist
        .split(/[,&]/)[0]
        .replace(/\b(MICA|Opened files)\b/gi, '')
        .trim();

      const parseLrc = (lrc: string): Array<{ timeSec: number; text: string }> => {
        const out: Array<{ timeSec: number; text: string }> = [];
        for (const rawLine of lrc.split(/\r?\n/)) {
          const matches = Array.from(rawLine.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g));
          if (matches.length === 0) continue;
          const text = rawLine.replace(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g, '').trim();
          if (!text) continue;
          for (const m of matches) {
            const mins = Number(m[1]);
            const secs = Number(m[2]);
            const fracRaw = m[3] || '0';
            const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
            out.push({ timeSec: Math.round((mins * 60 + secs + frac) * 100) / 100, text });
          }
        }
        return out.sort((a, b) => a.timeSec - b.timeSec);
      };

      type LrcEntry = {
        trackName?: string;
        artistName?: string;
        duration?: number;
        syncedLyrics?: string;
        plainLyrics?: string;
      };

      try {
        const queries = Array.from(
          new Set(
            [
              `${cleanTitle} ${primaryArtist}`.trim(),
              cleanTitle,
            ].filter(Boolean)
          )
        );
        let candidates: LrcEntry[] = [];
        for (const q of queries) {
          const res = await fetch(
            `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`,
            { signal: AbortSignal.timeout(4500) }
          );
          if (!res.ok) continue;
          const list = (await res.json()) as LrcEntry[];
          if (Array.isArray(list) && list.length > 0) {
            candidates = candidates.concat(list);
            if (candidates.some((c) => Boolean(c.syncedLyrics))) break;
          }
        }

        const normTitle = cleanTitle.toLowerCase();
        const scored = candidates
          .filter((c) => Boolean(c.syncedLyrics || c.plainLyrics))
          .map((c) => {
            let score = 0;
            if (c.syncedLyrics) score += 20;
            const cTitle = (c.trackName || '').toLowerCase();
            if (cTitle === normTitle) score += 15;
            else if (cTitle.includes(normTitle) || normTitle.includes(cTitle)) score += 8;
            if (primaryArtist && (c.artistName || '').toLowerCase().includes(primaryArtist.toLowerCase())) {
              score += 8;
            }
            if (targetDuration > 0 && typeof c.duration === 'number' && c.duration > 0) {
              const diff = Math.abs(c.duration - targetDuration);
              if (diff <= 3) score += 15;
              else if (diff <= 8) score += 8;
              else if (diff > 20) score -= 12;
            }
            return { c, score };
          })
          .sort((a, b) => b.score - a.score);

        const best = scored[0]?.c;
        if (!best) {
          return applyShieldHeaders(Response.json({ synced: false, lines: [], source: 'Unavailable' }));
        }

        const syncedLines = best.syncedLyrics ? parseLrc(best.syncedLyrics) : [];
        if (syncedLines.length > 0) {
          return applyShieldHeaders(
            Response.json({
              synced: true,
              lines: syncedLines,
              plainLyrics: best.plainLyrics || syncedLines.map((l) => l.text).join('\n'),
              source: 'LRCLIB',
            })
          );
        }

        const plainLines = (best.plainLyrics || '')
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((text, idx) => ({ timeSec: idx * 4, text }));
        return applyShieldHeaders(
          Response.json({
            synced: false,
            lines: plainLines,
            plainLyrics: best.plainLyrics,
            source: 'LRCLIB',
          })
        );
      } catch {
        return applyShieldHeaders(Response.json({ synced: false, lines: [], source: 'Unavailable' }));
      }
    }

    if (url.pathname === '/api/stream/yt-search' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      const limit = Math.min(20, Math.max(1, Number(url.searchParams.get('limit')) || 12));
      if (!q) return applyShieldHeaders(Response.json({ results: [] }));

      const cacheKey = new Request(url.toString(), { method: 'GET' });
      const cached = await caches.default.match(cacheKey);
      if (cached) return applyShieldHeaders(cached);

      const results = await raceYouTubeSearch(q, limit);
      const out = Response.json(
        { results },
        { headers: { 'Cache-Control': results.length > 0 ? 'public, max-age=600' : 'no-store' } }
      );
      if (results.length > 0) {
        ctx.waitUntil(caches.default.put(cacheKey, out.clone()));
      }
      return applyShieldHeaders(out);
    }

    if (url.pathname === '/api/stream/resolve' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { url?: string };
      const { cleanUrl, strippedCount } = sanitizeExternalUrl((body.url || '').trim());
      const ytMatch =
        /(?:v=|youtu\.be\/|\/shorts\/|\/embed\/)([a-zA-Z0-9_-]{11})/.exec(cleanUrl);
      if (ytMatch) {
        const vid = ytMatch[1];
        return applyShieldHeaders(
          Response.json({
            kind: 'youtube-shield',
            originalUrl: cleanUrl,
            streamUrl: `https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&rel=0`,
            embedUrl: `https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&rel=0`,
            videoId: vid,
            title: 'YouTube Shield Playback',
            author: 'YouTube',
            artworkUrl: `/api/music/artwork?url=${encodeURIComponent(`https://i.ytimg.com/vi/${vid}/hqdefault.jpg`)}`,
            durationSec: 0,
            providerLabel: 'MICA Shield Browser',
          }),
          strippedCount
        );
      }
      try {
        const parsed = new URL(cleanUrl);
        if (isBlockedAdOrTrackerHost(parsed.hostname)) {
          return applyShieldHeaders(Response.json({ error: 'Blocked ad/tracker host' }, { status: 403 }), strippedCount);
        }
      } catch {
        return applyShieldHeaders(Response.json({ error: 'Invalid URL' }, { status: 400 }), strippedCount);
      }
      return applyShieldHeaders(
        Response.json({
          kind: cleanUrl.includes('.m3u8') ? 'hls' : 'direct-video',
          originalUrl: cleanUrl,
          streamUrl: cleanUrl,
          title: 'Network Stream',
          author: 'Direct URL',
          artworkUrl: '',
          durationSec: 0,
          providerLabel: 'Direct Stream',
        }),
        strippedCount
      );
    }

    if (url.pathname === '/api/subtitles/search') {
      const q = (url.searchParams.get('q') || '').trim();
      const lang = (url.searchParams.get('lang') || 'eng').trim().toLowerCase();
      if (!q) {
        return applyShieldHeaders(Response.json({ results: [] }));
      }
      try {
        const res = await fetch(
          `https://rest.opensubtitles.org/search/query-${encodeURIComponent(q)}/sublanguageid-${encodeURIComponent(lang)}`,
          {
            headers: {
              'User-Agent': 'TemporaryUserAgent',
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(5000),
          }
        );
        if (!res.ok) {
          return applyShieldHeaders(Response.json({ results: [] }));
        }
        const raw = (await res.json()) as Array<Record<string, unknown>>;
        const results = (Array.isArray(raw) ? raw : []).slice(0, 12).map((item) => ({
          id: String(item.IDSubtitleFile || item.IDSubtitle || ''),
          title: String(item.MovieReleaseName || item.MovieName || q),
          language: String(item.LanguageName || lang),
          format: String(item.SubFormat || 'srt'),
          downloadUrl: String(item.SubDownloadLink || '').replace(/\.gz$/i, ''),
        })).filter((r) => r.downloadUrl);
        return applyShieldHeaders(Response.json({ results }));
      } catch {
        return applyShieldHeaders(Response.json({ results: [] }));
      }
    }

    if (url.pathname === '/api/subtitles/translate' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        text?: string;
        targetLang?: string;
      };
      const text = (body.text || '').trim();
      const tl = (body.targetLang || 'ta').trim();
      if (!text) {
        return applyShieldHeaders(Response.json({ translatedText: '' }));
      }
      try {
        const res = await fetch(
          `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text.slice(0, 1500))}`,
          { signal: AbortSignal.timeout(4500) }
        );
        if (!res.ok) {
          return applyShieldHeaders(Response.json({ translatedText: text }));
        }
        const json = (await res.json()) as Array<Array<[string]>>;
        const translatedText = Array.isArray(json?.[0])
          ? json[0].map((seg) => seg?.[0] || '').join('')
          : text;
        return applyShieldHeaders(Response.json({ translatedText }));
      } catch {
        return applyShieldHeaders(Response.json({ translatedText: text }));
      }
    }

    if (url.pathname === '/api/share/resolve' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { code?: string };
      const raw = (body.code || '').trim();
      if (!raw) return applyShieldHeaders(Response.json({ error: 'Empty share link' }, { status: 400 }));
      return applyShieldHeaders(
        Response.json({ kind: 'unsupported', raw, tracks: [], rawCount: 0 })
      );
    }

    // Serve static Web PWA from Cloudflare Workers Assets (including /kodai SPA route)
    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      const ct = (assetRes.headers.get('content-type') || '').toLowerCase();
      if (url.pathname.startsWith('/assets/') && ct.includes('text/html')) {
        return applyShieldHeaders(new Response('Asset not found', { status: 404 }));
      }
      const res = applyShieldHeaders(assetRes, 0, ct.includes('text/html'));
      if (ct.includes('text/html') || url.pathname === '/sw.js' || url.pathname === '/registerSW.js') {
        const h = new Headers(res.headers);
        h.set('Cache-Control', 'no-store, must-revalidate');
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
      }
      return res;
    }
    return applyShieldHeaders(Response.json({ service: 'MICA Cloudflare Gateway', status: 'ready' }));
  },
};

export class JamSyncRoom {
  private sessions = new Set<WebSocket>();
  private statePayload: string | null = null;

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    this.sessions.add(server);

    if (this.statePayload) {
      server.send(this.statePayload);
    }

    server.addEventListener('message', (event) => {
      if (typeof event.data === 'string' && event.data.length <= 32768) {
        this.statePayload = event.data;
        for (const ws of this.sessions) {
          if (ws !== server) {
            try {
              ws.send(event.data);
            } catch {
              this.sessions.delete(ws);
            }
          }
        }
      }
    });

    server.addEventListener('close', () => {
      this.sessions.delete(server);
    });

    return new Response(null, { status: 101, webSocket: client });
  }
}

interface SyncSnap {
  username: string;
  liked: Record<string, { track: Record<string, unknown>; active: boolean; updatedAt: number }>;
  playlists: Record<string, { name: string; description?: string; coverUrl?: string; tracks: Array<Record<string, unknown>>; updatedAt: number; deletedAt?: number | null }>;
  history: Record<string, { track: Record<string, unknown>; playedAt: number }>;
  updatedAt: number;
}

export class UserSyncStore {
  private ctx: DurableObjectState;
  private sessions = new Set<WebSocket>();

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
    this.ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS sync_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        username TEXT NOT NULL,
        payload TEXT NOT NULL,
        etag TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )`
    );
  }

  private normalizeTitleKey(item: { track?: Record<string, unknown> }): string {
    const raw = String(item?.track?.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!raw) return '';
    const stripped = raw
      .replace(/\s*\([^)]*from\s+[^)]*\)/gi, '')
      .replace(/\s*\[[^\]]*\]/g, '')
      .replace(/\s+-\s+(?:from|ost|tamil|single|theme|version).*$/i, '')
      .trim();
    return stripped.length >= 3 ? stripped : raw;
  }

  private deduplicateLiked(
    map: SyncSnap['liked']
  ): SyncSnap['liked'] {
    const byTitle = new Map<string, { key: string; val: SyncSnap['liked'][string] }>();
    const result: SyncSnap['liked'] = {};
    for (const [k, v] of Object.entries(map || {})) {
      if (!v || typeof v !== 'object') continue;
      const tk = this.normalizeTitleKey(v);
      if (!tk) {
        result[k] = v;
        continue;
      }
      const existing = byTitle.get(tk);
      if (!existing) {
        byTitle.set(tk, { key: k, val: v });
      } else {
        const vTs = v.updatedAt || 0;
        const eTs = existing.val.updatedAt || 0;
        const vRich = String(v.track?.artist || '') !== 'MICA' && !k.startsWith('meta:');
        const eRich = String(existing.val.track?.artist || '') !== 'MICA' && !existing.key.startsWith('meta:');
        if (vTs > eTs || (vTs === eTs && vRich && !eRich)) {
          // Preserve richer track metadata when unliking/updating
          const mergedTrack =
            !vRich && eRich && existing.val.track ? existing.val.track : v.track;
          const bestKey = !vRich && eRich ? existing.key : k;
          byTitle.set(tk, { key: bestKey, val: { ...v, track: mergedTrack } });
        }
      }
    }
    for (const { key, val } of byTitle.values()) {
      result[key] = val;
    }
    return result;
  }

  private readState(fallbackUser: string): { snap: SyncSnap; etag: string } {
    const rows = this.ctx.storage.sql
      .exec<{ username: string; payload: string; etag: string; updated_at: number }>(
        'SELECT username, payload, etag, updated_at FROM sync_state WHERE id = 1'
      )
      .toArray();
    if (rows.length > 0) {
      try {
        const parsed = JSON.parse(rows[0].payload) as SyncSnap;
        return {
          snap: {
            username: rows[0].username || fallbackUser,
            liked: this.deduplicateLiked(parsed.liked || {}),
            playlists: parsed.playlists || {},
            history: parsed.history || {},
            updatedAt: rows[0].updated_at || parsed.updatedAt || 0,
          },
          etag: rows[0].etag,
        };
      } catch {
        // fall through to default
      }
    }
    return {
      snap: { username: fallbackUser, liked: {}, playlists: {}, history: {}, updatedAt: 0 },
      etag: '"0"',
    };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const username = url.searchParams.get('username') || 'user';

    if (url.pathname === '/ws' && request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      this.sessions.add(server);
      server.addEventListener('close', () => {
        this.sessions.delete(server);
      });
      return new Response(null, { status: 101, webSocket: client });
    }

    if (request.method === 'GET') {
      const { snap, etag } = this.readState(username);
      const inm = request.headers.get('If-None-Match');
      if (inm && inm === etag) {
        return new Response(null, { status: 304, headers: { ETag: etag } });
      }
      return Response.json(snap, { headers: { ETag: etag, 'Cache-Control': 'no-store' } });
    }

    if (request.method === 'POST' && url.pathname === '/merge') {
      const incoming = (await request.json().catch(() => ({}))) as Partial<SyncSnap>;
      const { snap: cur } = this.readState(username);
      const now = Date.now();

      const nextLiked: SyncSnap['liked'] = { ...cur.liked };
      const incomingEntries = Object.entries(incoming.liked || {});
      const incomingActiveCount = incomingEntries.filter(([, v]) => v && typeof v === 'object' && v.active === true).length;
      const inactiveTsCounts = new Map<number, number>();
      for (const [, v] of incomingEntries) {
        if (v && typeof v === 'object' && v.active === false) {
          const ts = v.updatedAt || 0;
          inactiveTsCounts.set(ts, (inactiveTsCounts.get(ts) || 0) + 1);
        }
      }
      for (const [k, v] of incomingEntries) {
        if (!v || typeof v !== 'object') continue;
        // Guard against legacy client bulk-wipe bug (3+ active:false sharing exact same timestamp with 0 active)
        if (v.active === false && incomingActiveCount === 0 && (inactiveTsCounts.get(v.updatedAt || 0) || 0) >= 3) {
          continue;
        }
        const tk = this.normalizeTitleKey(v);
        const existingKey = tk
          ? Object.keys(nextLiked).find((ek) => this.normalizeTitleKey(nextLiked[ek]) === tk)
          : undefined;
        const targetKey = existingKey || k;
        const prev = nextLiked[targetKey];
        if (!prev || (v.updatedAt || 0) >= (prev.updatedAt || 0)) {
          const vRich = String(v.track?.artist || '') !== 'MICA' && !k.startsWith('meta:');
          const prevRich = prev && String(prev.track?.artist || '') !== 'MICA' && !targetKey.startsWith('meta:');
          const bestTrack = !vRich && prevRich ? prev.track : v.track;
          const bestKey = !vRich && prevRich ? targetKey : k;
          if (existingKey && bestKey !== existingKey) delete nextLiked[existingKey];
          nextLiked[bestKey] = { ...v, track: bestTrack };
        }
      }

      const dedupedLiked = this.deduplicateLiked(nextLiked);

      const nextPls: SyncSnap['playlists'] = { ...cur.playlists };
      for (const [k, v] of Object.entries(incoming.playlists || {})) {
        if (!v || typeof v !== 'object') continue;
        const prev = nextPls[k];
        if (!prev || (v.updatedAt || 0) >= (prev.updatedAt || 0)) {
          const keepPrevTracks =
            !v.deletedAt &&
            Array.isArray(v.tracks) &&
            v.tracks.length === 0 &&
            Array.isArray(prev?.tracks) &&
            prev.tracks.length > 0;
          nextPls[k] = keepPrevTracks ? { ...v, tracks: prev.tracks } : v;
        }
      }

      const nextHist: SyncSnap['history'] = { ...cur.history };
      for (const [k, v] of Object.entries(incoming.history || {})) {
        if (!v || typeof v !== 'object') continue;
        const prev = nextHist[k];
        if (!prev || (v.playedAt || 0) >= (prev.playedAt || 0)) {
          nextHist[k] = v;
        }
      }

      const merged: SyncSnap = {
        username,
        liked: dedupedLiked,
        playlists: nextPls,
        history: nextHist,
        updatedAt: now,
      };
      const payloadStr = JSON.stringify(merged);
      const etag = `"${now}-${payloadStr.length}"`;

      this.ctx.storage.sql.exec(
        `INSERT INTO sync_state (id, username, payload, etag, updated_at)
         VALUES (1, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           username = excluded.username,
           payload = excluded.payload,
           etag = excluded.etag,
           updated_at = excluded.updated_at`,
        username,
        payloadStr,
        etag,
        now
      );

      const notice = JSON.stringify({ type: 'sync-updated', etag, updatedAt: now });
      for (const ws of this.sessions) {
        try {
          ws.send(notice);
        } catch {
          this.sessions.delete(ws);
        }
      }

      return Response.json(merged, { headers: { ETag: etag, 'Cache-Control': 'no-store' } });
    }

    return new Response('Method Not Allowed', { status: 405 });
  }
}
