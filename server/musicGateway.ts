import crypto from 'node:crypto';
import type { LyricLine, LyricsPayload, MusicProvider, Track } from '../src/shared/types.js';

const FETCH_TIMEOUT_MS = 9000;

// Strict SSRF allowlist for /api/music/stream and /api/music/artwork
const ALLOWED_MEDIA_HOST_SUFFIXES = [
  'saavncdn.com',
  'jiosaavn.com',
  'mzstatic.com',
  'apple.com',
  'googlevideo.com',
  'ggpht.com',
  'ytimg.com',
  'scdn.co',
  'kavin.rocks',
  'piped.video',
  'piped.yt',
  'adminforge.de',
  'invidious.io',
  'yewtu.be',
  'nadeko.net',
  'akamaized.net',
  'cloudfront.net',
];

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  // Reject IPv4 literals in private/loopback/link-local ranges
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return true; // Reject raw IP literals altogether for media proxying
  }
  if (lower.includes(':')) return true; // Reject raw IPv6 literals
  return false;
}

export function validateAllowedMediaUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrLoopbackHost(host)) return null;
    const allowed = ALLOWED_MEDIA_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
    return allowed ? parsed : null;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MICA/1.0',
        Accept: 'application/json, text/plain, */*',
        ...(init.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function proxyArtwork(url: string): string {
  if (!url) return '';
  if (url.startsWith('/')) return url;
  const safe = url.replace(/^http:\/\//i, 'https://');
  return `/api/music/artwork?url=${encodeURIComponent(safe)}`;
}

function proxyStream(url: string): string {
  if (!url) return '';
  const safe = url.replace(/^http:\/\//i, 'https://');
  return `/api/music/stream?url=${encodeURIComponent(safe)}`;
}

function decryptJioSaavnUrl(encryptedBase64: string): string | null {
  try {
    const key = Buffer.from('38346591', 'utf8');
    const decipher = crypto.createDecipheriv('des-ecb', key, null);
    decipher.setAutoPadding(true);
    let decrypted = decipher.update(encryptedBase64, 'base64', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted
      .replace(/^http:\/\//i, 'https://')
      .replace(/_96\.mp4$/, '_320.mp4');
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 1. PRIMARY: JioSaavn (Direct full-track audio, strong Tamil / Hindi / English)
// ---------------------------------------------------------------------------
async function searchJioSaavn(query: string, limit = 16): Promise<Track[]> {
  // Attempt 1: Community REST API mirror (returns decrypted 320kbps URLs directly)
  const mirrors = [
    `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(query)}&page=0&limit=${limit}`,
    `https://jiosaavn-api-privatecvc2.vercel.app/search/songs?query=${encodeURIComponent(query)}&page=1&limit=${limit}`,
  ];

  for (const endpoint of mirrors) {
    try {
      const res = await fetchWithTimeout(endpoint);
      if (!res.ok) continue;
      const json = (await res.json()) as {
        data?: {
          results?: Array<{
            id?: string;
            name?: string;
            title?: string;
            duration?: number | string;
            language?: string;
            year?: string;
            album?: { name?: string } | string;
            artists?: { primary?: Array<{ name?: string }> };
            primaryArtists?: string;
            image?: Array<{ url?: string; link?: string; quality?: string }>;
            downloadUrl?: Array<{ url?: string; link?: string; quality?: string }>;
          }>;
        };
      };
      const results = json?.data?.results;
      if (!Array.isArray(results) || results.length === 0) continue;

      const tracks: Track[] = [];
      for (const item of results) {
        const downloads = Array.isArray(item.downloadUrl) ? item.downloadUrl : [];
        const bestDownload =
          downloads.find((d) => d.quality === '320kbps') ||
          downloads.find((d) => d.quality === '160kbps') ||
          downloads[downloads.length - 1];
        const rawStream = bestDownload?.url || bestDownload?.link || '';
        if (!rawStream) continue;

        const images = Array.isArray(item.image) ? item.image : [];
        const bestImage =
          images.find((img) => img.quality === '500x500') || images[images.length - 1];
        const rawArtwork = bestImage?.url || bestImage?.link || '';

        const primaryArtist =
          item.artists?.primary
            ?.map((a) => a.name)
            .filter(Boolean)
            .join(', ') ||
          item.primaryArtists ||
          'Unknown Artist';

        const albumName =
          typeof item.album === 'string'
            ? item.album
            : item.album?.name || 'Single';

        tracks.push({
          id: `jiosaavn:${item.id || crypto.randomUUID()}`,
          provider: 'jiosaavn',
          title: decodeHtmlEntities(item.name || item.title || 'Untitled'),
          artist: decodeHtmlEntities(primaryArtist),
          album: decodeHtmlEntities(albumName),
          language: item.language ? item.language.charAt(0).toUpperCase() + item.language.slice(1) : 'Global',
          durationSec: Number(item.duration) || 0,
          artworkUrl: proxyArtwork(rawArtwork),
          streamUrl: proxyStream(rawStream),
          releaseYear: item.year || undefined,
          bitrate: bestDownload?.quality || '320kbps',
        });
      }
      if (tracks.length > 0) return tracks;
    } catch {
      // Try next mirror
    }
  }

  // Attempt 2: Direct official JioSaavn web API + DES-ECB media decryption
  try {
    const directUrl = `https://www.jiosaavn.com/api.php?__call=search.getResults&q=${encodeURIComponent(
      query
    )}&_format=json&_marker=0&api_version=4&ctx=web6dot0&p=1&n=${limit}`;
    const res = await fetchWithTimeout(directUrl);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        id?: string;
        title?: string;
        image?: string;
        language?: string;
        year?: string;
        more_info?: {
          album?: string;
          duration?: string;
          encrypted_media_url?: string;
          artistMap?: { primary_artists?: Array<{ name?: string }> };
        };
      }>;
    };
    const results = data?.results || [];
    const tracks: Track[] = [];
    for (const item of results) {
      const enc = item.more_info?.encrypted_media_url;
      if (!enc) continue;
      const decrypted = decryptJioSaavnUrl(enc);
      if (!decrypted) continue;

      const artist =
        item.more_info?.artistMap?.primary_artists
          ?.map((a) => a.name)
          .filter(Boolean)
          .join(', ') || 'Unknown Artist';
      const artwork = (item.image || '').replace('150x150', '500x500');

      tracks.push({
        id: `jiosaavn:${item.id || crypto.randomUUID()}`,
        provider: 'jiosaavn',
        title: decodeHtmlEntities(item.title || 'Untitled'),
        artist: decodeHtmlEntities(artist),
        album: decodeHtmlEntities(item.more_info?.album || 'Single'),
        language: item.language ? item.language.charAt(0).toUpperCase() + item.language.slice(1) : 'Global',
        durationSec: Number(item.more_info?.duration) || 0,
        artworkUrl: proxyArtwork(artwork),
        streamUrl: proxyStream(decrypted),
        releaseYear: item.year || undefined,
        bitrate: '320kbps',
      });
    }
    return tracks;
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// 2. FALLBACK 1: YouTube Music via Piped public instances
// ---------------------------------------------------------------------------
const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.yt',
  'https://pipedapi.adminforge.de',
];

async function searchYouTubeMusic(query: string, limit = 10): Promise<Track[]> {
  for (const instance of PIPED_INSTANCES) {
    try {
      const res = await fetchWithTimeout(
        `${instance}/search?q=${encodeURIComponent(query)}&filter=music_songs`
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        items?: Array<{
          url?: string;
          title?: string;
          uploaderName?: string;
          thumbnail?: string;
          duration?: number;
        }>;
      };
      const items = (json.items || []).slice(0, limit);
      const tracks: Track[] = [];
      for (const item of items) {
        const videoId = item.url?.split('v=')[1]?.split('&')[0];
        if (!videoId) continue;
        tracks.push({
          id: `ytmusic:${videoId}`,
          provider: 'ytmusic',
          title: decodeHtmlEntities(item.title || 'Untitled'),
          artist: decodeHtmlEntities(
            (item.uploaderName || 'YouTube Music').replace(/ - Topic$/, '')
          ),
          album: 'YouTube Music',
          language: 'Global',
          durationSec: Number(item.duration) || 0,
          artworkUrl: proxyArtwork(item.thumbnail || ''),
          streamUrl: `/api/music/yt-stream/${encodeURIComponent(videoId)}`,
          bitrate: 'Opus / M4A',
        });
      }
      if (tracks.length > 0) return tracks;
    } catch {
      // Try next Piped instance
    }
  }
  return [];
}

export async function resolveYouTubeAudioUrl(videoId: string): Promise<string | null> {
  if (!/^[a-zA-Z0-9_-]{8,16}$/.test(videoId)) return null;
  for (const instance of PIPED_INSTANCES) {
    try {
      const res = await fetchWithTimeout(`${instance}/streams/${encodeURIComponent(videoId)}`);
      if (!res.ok) continue;
      const json = (await res.json()) as {
        audioStreams?: Array<{ url?: string; mimeType?: string; bitrate?: number }>;
      };
      const streams = (json.audioStreams || []).filter((s) => Boolean(s.url));
      if (streams.length === 0) continue;
      // Prefer mp4/m4a for widest Safari/Chrome compatibility
      streams.sort((a, b) => {
        const aMp4 = a.mimeType?.includes('mp4') ? 1 : 0;
        const bMp4 = b.mimeType?.includes('mp4') ? 1 : 0;
        if (aMp4 !== bMp4) return bMp4 - aMp4;
        return (b.bitrate || 0) - (a.bitrate || 0);
      });
      return streams[0].url || null;
    } catch {
      // Next instance
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 3. FALLBACK 2: iTunes Catalog + Spotify oEmbed Metadata Lookup
// ---------------------------------------------------------------------------
async function resolveSpotifyLinkToQuery(input: string): Promise<string | null> {
  if (!/^https?:\/\/open\.spotify\.com\/(track|album|playlist)\//i.test(input.trim())) {
    return null;
  }
  try {
    const res = await fetchWithTimeout(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(input.trim())}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: string };
    return data.title || null;
  } catch {
    return null;
  }
}

async function searchItunes(query: string, limit = 12): Promise<Track[]> {
  try {
    const res = await fetchWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        query
      )}&media=music&entity=song&limit=${limit}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        trackId?: number;
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        artworkUrl100?: string;
        previewUrl?: string;
        trackTimeMillis?: number;
        releaseDate?: string;
        primaryGenreName?: string;
      }>;
    };
    const tracks: Track[] = [];
    for (const item of data.results || []) {
      if (!item.previewUrl) continue;
      const hiResArt = (item.artworkUrl100 || '').replace('100x100bb', '600x600bb');
      tracks.push({
        id: `itunes:${item.trackId || crypto.randomUUID()}`,
        provider: 'itunes',
        title: item.trackName || 'Untitled',
        artist: item.artistName || 'Unknown Artist',
        album: item.collectionName || 'Single',
        language: item.primaryGenreName || 'Global',
        durationSec: Math.round((item.trackTimeMillis || 30000) / 1000),
        artworkUrl: proxyArtwork(hiResArt),
        streamUrl: proxyStream(item.previewUrl),
        releaseYear: item.releaseDate ? item.releaseDate.slice(0, 4) : undefined,
        bitrate: 'AAC Preview',
      });
    }
    return tracks;
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Unified Search Orchestrator with JioSaavn Primary + YT Music + iTunes Fallback
// ---------------------------------------------------------------------------
export async function unifiedMusicSearch(
  rawQuery: string,
  providerFilter: 'all' | MusicProvider = 'all',
  limit = 16
): Promise<{ query: string; resolvedFromSpotify: boolean; tracks: Track[] }> {
  const spotifyTitle = await resolveSpotifyLinkToQuery(rawQuery);
  const query = (spotifyTitle || rawQuery).trim();
  if (!query) {
    return { query: '', resolvedFromSpotify: false, tracks: [] };
  }

  if (providerFilter === 'jiosaavn') {
    const tracks = await searchJioSaavn(query, limit);
    return { query, resolvedFromSpotify: Boolean(spotifyTitle), tracks };
  }
  if (providerFilter === 'ytmusic') {
    const tracks = await searchYouTubeMusic(query, limit);
    return { query, resolvedFromSpotify: Boolean(spotifyTitle), tracks };
  }
  if (providerFilter === 'itunes') {
    const tracks = await searchItunes(query, limit);
    return { query, resolvedFromSpotify: Boolean(spotifyTitle), tracks };
  }

  // Default ('all'): JioSaavn primary, automatically falling back / supplementing with YT Music & iTunes
  const jioTracks = await searchJioSaavn(query, limit);
  if (jioTracks.length >= 6) {
    return { query, resolvedFromSpotify: Boolean(spotifyTitle), tracks: jioTracks };
  }

  const [ytTracks, itunesTracks] = await Promise.all([
    searchYouTubeMusic(query, Math.max(6, limit - jioTracks.length)),
    searchItunes(query, Math.max(6, limit - jioTracks.length)),
  ]);

  const combined = [...jioTracks, ...ytTracks, ...itunesTracks];
  // Deduplicate by normalized title + artist
  const seen = new Set<string>();
  const deduped: Track[] = [];
  for (const t of combined) {
    const key = `${t.title.toLowerCase()}::${t.artist.toLowerCase().split(',')[0]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(t);
    if (deduped.length >= limit) break;
  }

  return { query, resolvedFromSpotify: Boolean(spotifyTitle), tracks: deduped };
}

// ---------------------------------------------------------------------------
// Home Curated Multilingual Feed (Tamil, English, Hindi)
// ---------------------------------------------------------------------------
export async function getCuratedHomeShelves(): Promise<{
  tamil: Track[];
  english: Track[];
  hindi: Track[];
}> {
  const [tamil, english, hindi] = await Promise.all([
    unifiedMusicSearch('Anirudh AR Rahman Tamil hits', 'all', 8).then((r) => r.tracks),
    unifiedMusicSearch('The Weeknd Coldplay acoustic chill', 'all', 8).then((r) => r.tracks),
    unifiedMusicSearch('Arijit Singh Pritam Hindi melody', 'all', 8).then((r) => r.tracks),
  ]);
  return { tamil, english, hindi };
}

// ---------------------------------------------------------------------------
// Synced Lyrics via LRCLIB
// ---------------------------------------------------------------------------
function parseLrc(lrcText: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/;
  for (const rawLine of lrcText.split('\n')) {
    const match = regex.exec(rawLine.trim());
    if (!match) continue;
    const mins = Number(match[1]);
    const secs = Number(match[2]);
    const msPart = match[3] ? Number(match[3].padEnd(3, '0')) : 0;
    const text = match[4].trim();
    if (!text) continue;
    lines.push({
      timeSec: mins * 60 + secs + msPart / 1000,
      text,
    });
  }
  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

export async function fetchSyncedLyrics(
  title: string,
  artist: string,
  durationSec?: number
): Promise<LyricsPayload> {
  const cleanTitle = title.replace(/\(.*?\)|\[.*?\]/g, '').trim();
  const cleanArtist = artist.split(',')[0].trim();

  try {
    const params = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: cleanArtist,
    });
    if (durationSec && durationSec > 0) {
      params.set('duration', String(Math.round(durationSec)));
    }

    let match: { syncedLyrics?: string; plainLyrics?: string } | null = null;
    const exactRes = await fetchWithTimeout(`https://lrclib.net/api/get?${params.toString()}`);
    if (exactRes.ok) {
      match = (await exactRes.json()) as { syncedLyrics?: string; plainLyrics?: string };
    }

    if (!match || (!match.syncedLyrics && !match.plainLyrics)) {
      const searchRes = await fetchWithTimeout(
        `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${cleanArtist}`)}`
      );
      if (searchRes.ok) {
        const list = (await searchRes.json()) as Array<{
          syncedLyrics?: string;
          plainLyrics?: string;
        }>;
        if (Array.isArray(list) && list.length > 0) {
          match = list.find((item) => Boolean(item.syncedLyrics)) || list[0];
        }
      }
    }

    if (match?.syncedLyrics) {
      return {
        synced: true,
        lines: parseLrc(match.syncedLyrics),
        plainLyrics: match.plainLyrics,
        source: 'LRCLIB',
      };
    }

    if (match?.plainLyrics) {
      const plainLines = match.plainLyrics
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((text, idx) => ({ timeSec: idx * 4, text }));
      return {
        synced: false,
        lines: plainLines,
        plainLyrics: match.plainLyrics,
        source: 'LRCLIB',
      };
    }
  } catch {
    // Graceful empty fallback
  }

  return {
    synced: false,
    lines: [],
    source: 'Unavailable',
  };
}
