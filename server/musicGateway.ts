import crypto from 'node:crypto';
import type {
  LyricLine,
  LyricsPayload,
  MusicProvider,
  SpotifyImportResult,
  Track,
} from '../src/shared/types.js';

const FETCH_TIMEOUT_MS = 9000;

// Strict SSRF allowlist for /api/music/stream and /api/music/artwork
// Extended cleanly for MICA Android's proven fallback hosts (Invidious + Audius + Spotify CDN)
const ALLOWED_MEDIA_HOST_SUFFIXES = [
  'saavncdn.com',
  'jiosaavn.com',
  'mzstatic.com',
  'apple.com',
  'googlevideo.com',
  'ggpht.com',
  'ytimg.com',
  'scdn.co',
  'spotifycdn.com',
  'kavin.rocks',
  'piped.video',
  'piped.yt',
  'adminforge.de',
  'invidious.io',
  'yewtu.be',
  'nadeko.net',
  'nerdvpn.de',
  'audius.co',
  'audius-content-1.figment.io',
  'audius-content-2.figment.io',
  'audius-content-3.figment.io',
  'audius.metadata.fyi',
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
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4) {
    return true; // Reject all raw IPv4 literals for media proxying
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
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MICA/1.1',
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

/**
 * Mirrors MICA Android JioSaavnClient.kt DES-ECB decryption & 320kbps upgrade.
 */
function decryptJioSaavnUrl(encryptedBase64: string): string | null {
  try {
    const key = Buffer.from('38346591', 'utf8');
    const decipher = crypto.createDecipheriv('des-ecb', key, null);
    decipher.setAutoPadding(true);
    let decrypted = decipher.update(encryptedBase64, 'base64', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted
      .replace(/^http:\/\//i, 'https://')
      .replace(/_96\.mp4$/, '_320.mp4')
      .replace(/_160\.mp4$/, '_320.mp4');
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 1. PRIMARY: JioSaavn (Direct 320kbps full-track audio, strong Tamil / Hindi / English)
// ---------------------------------------------------------------------------
async function searchJioSaavn(query: string, limit = 16): Promise<Track[]> {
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

  // Attempt 2: Official JioSaavn web API + DES-ECB media decryption (matches JioSaavnClient.kt)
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
        primary_artists?: string;
        singers?: string;
        more_info?: {
          album?: string;
          duration?: string;
          primary_artists?: string;
          singers?: string;
          encrypted_media_url?: string;
          artistMap?: {
            primary_artists?: Array<{ name?: string }>;
            artists?: Array<{ name?: string }>;
            singers?: Array<{ name?: string }>;
          };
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

      const directArtist =
        item.more_info?.primary_artists ||
        item.primary_artists ||
        item.more_info?.singers ||
        item.singers;
      const safeDirectArtist =
        directArtist && !directArtist.startsWith('{') && !directArtist.startsWith('[')
          ? directArtist
          : null;
      const mapArtists =
        item.more_info?.artistMap?.primary_artists ||
        item.more_info?.artistMap?.artists ||
        item.more_info?.artistMap?.singers;
      const artist =
        safeDirectArtist ||
        mapArtists?.map((a) => a.name).filter(Boolean).join(', ') ||
        'Unknown Artist';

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
// 2. FALLBACK 1: YouTube Music via Piped & Invidious (AltMusicEngineClient.kt)
// ---------------------------------------------------------------------------
const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.yt',
  'https://pipedapi.adminforge.de',
];

const INVIDIOUS_HOSTS = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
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
      // Next Piped instance
    }
  }
  return searchInvidious(query, limit);
}

async function searchInvidious(query: string, limit = 10): Promise<Track[]> {
  for (const host of INVIDIOUS_HOSTS) {
    try {
      const res = await fetchWithTimeout(
        `${host}/api/v1/search?q=${encodeURIComponent(query)}&type=video`
      );
      if (!res.ok) continue;
      const items = (await res.json()) as Array<{
        videoId?: string;
        title?: string;
        author?: string;
        lengthSeconds?: number;
        videoThumbnails?: Array<{ url?: string }>;
      }>;
      if (!Array.isArray(items) || items.length === 0) continue;

      const tracks: Track[] = [];
      for (const item of items.slice(0, limit)) {
        if (!item.videoId || !item.title) continue;
        let thumb = item.videoThumbnails?.[0]?.url || '';
        if (thumb.startsWith('//')) thumb = `https:${thumb}`;
        else if (thumb.startsWith('/')) thumb = `${host}${thumb}`;
        if (!thumb) thumb = `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`;

        tracks.push({
          id: `invidious:${item.videoId}`,
          provider: 'invidious',
          title: decodeHtmlEntities(item.title),
          artist: decodeHtmlEntities((item.author || 'YouTube').replace(/ - Topic$/, '')),
          album: 'Invidious Audio',
          language: 'Global',
          durationSec: Number(item.lengthSeconds) || 0,
          artworkUrl: proxyArtwork(thumb),
          streamUrl: `/api/music/yt-stream/${encodeURIComponent(item.videoId)}`,
          bitrate: 'M4A / Opus',
        });
      }
      if (tracks.length > 0) return tracks;
    } catch {
      // Try next Invidious host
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

  // Fallback: Invidious adaptive audio stream lookup
  for (const host of INVIDIOUS_HOSTS) {
    try {
      const res = await fetchWithTimeout(`${host}/api/v1/videos/${encodeURIComponent(videoId)}`);
      if (!res.ok) continue;
      const json = (await res.json()) as {
        adaptiveFormats?: Array<{ url?: string; type?: string; bitrate?: string }>;
      };
      const audio = (json.adaptiveFormats || []).filter(
        (f) => f.url && f.type?.startsWith('audio/')
      );
      if (audio.length === 0) continue;
      audio.sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
      return audio[0].url || null;
    } catch {
      // Next Invidious host
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 3. FALLBACK 2: Audius Open Streaming Network (ported from AltMusicEngineClient.kt)
// ---------------------------------------------------------------------------
async function searchAudius(query: string, limit = 10): Promise<Track[]> {
  try {
    const res = await fetchWithTimeout(
      `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(
        query
      )}&app_name=MICA&limit=${limit}`
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        title?: string;
        duration?: number;
        genre?: string;
        user?: { name?: string };
        artwork?: { '480x480'?: string; '150x150'?: string };
      }>;
    };
    const tracks: Track[] = [];
    for (const item of json.data || []) {
      if (!item.id || !item.title) continue;
      const art = item.artwork?.['480x480'] || item.artwork?.['150x150'] || '';
      const rawStream = `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(
        item.id
      )}/stream?app_name=MICA`;
      tracks.push({
        id: `audius:${item.id}`,
        provider: 'audius',
        title: item.title,
        artist: item.user?.name || 'Audius Artist',
        album: item.genre || 'Audius',
        language: 'Global',
        durationSec: Number(item.duration) || 0,
        artworkUrl: proxyArtwork(art),
        streamUrl: proxyStream(rawStream),
        bitrate: 'MP3 320kbps',
      });
    }
    return tracks;
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// 4. FALLBACK 3: iTunes Global Catalog
// ---------------------------------------------------------------------------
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
// 5. FULL SPOTIFY PLAYLIST / ALBUM / TRACK IMPORT (Ported from SpotifyClient.kt)
// ---------------------------------------------------------------------------
const SPOTIFY_URL_REGEX =
  /^https?:\/\/open\.spotify\.com\/(playlist|album|track)\/([a-zA-Z0-9]+)(?:\?.*)?$/i;

export function isSpotifyUrl(raw: string): boolean {
  return SPOTIFY_URL_REGEX.test(raw.trim());
}

export async function importSpotifyCollection(rawUrl: string): Promise<SpotifyImportResult | null> {
  const match = SPOTIFY_URL_REGEX.exec(rawUrl.trim());
  if (!match) return null;
  const type = match[1].toLowerCase();
  const id = match[2];
  const embedUrl = `https://open.spotify.com/embed/${type}/${id}`;

  try {
    const res = await fetchWithTimeout(embedUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (res.ok) {
      const html = await res.text();
      const marker = '<script id="__NEXT_DATA__" type="application/json">';
      const start = html.indexOf(marker);
      if (start !== -1) {
        const jsonStart = start + marker.length;
        const jsonEnd = html.indexOf('</script>', jsonStart);
        if (jsonEnd !== -1) {
          const root = JSON.parse(html.slice(jsonStart, jsonEnd).trim()) as {
            props?: {
              pageProps?: {
                state?: {
                  data?: {
                    entity?: {
                      name?: string;
                      title?: string;
                      subtitle?: string;
                      coverArt?: { sources?: Array<{ url?: string }> };
                      artists?: Array<{ name?: string }>;
                      trackList?: Array<{
                        title?: string;
                        subtitle?: string;
                        duration?: number;
                      }>;
                    };
                  };
                };
              };
            };
          };
          const entity = root?.props?.pageProps?.state?.data?.entity;
          if (entity) {
            const title = entity.name || entity.title || 'Spotify Collection';
            const author =
              entity.subtitle ||
              entity.artists?.map((a) => a.name).filter(Boolean).join(', ') ||
              'Spotify';
            const artworkUrl = proxyArtwork(entity.coverArt?.sources?.[0]?.url || '');

            const rawEntries =
              Array.isArray(entity.trackList) && entity.trackList.length > 0
                ? entity.trackList.slice(0, 15)
                : [{ title, subtitle: author }];

            const resolvedTracks = await Promise.all(
              rawEntries.map(async (entry) => {
                const q = `${entry.title || ''} ${entry.subtitle || ''}`.trim();
                if (!q) return null;
                const found = await searchJioSaavn(q, 2);
                if (found[0]) return found[0];
                const itunesFound = await searchItunes(q, 1);
                return itunesFound[0] || null;
              })
            );

            const tracks = resolvedTracks.filter((t): t is Track => Boolean(t));
            return {
              title,
              author,
              artworkUrl,
              totalCount: entity.trackList?.length || rawEntries.length,
              tracks,
            };
          }
        }
      }
    }
  } catch {
    // Fall back to Spotify oEmbed lookup below
  }

  try {
    const oembed = await fetchWithTimeout(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(rawUrl.trim())}`
    );
    if (!oembed.ok) return null;
    const data = (await oembed.json()) as { title?: string; thumbnail_url?: string };
    const title = data.title || '';
    if (!title) return null;
    const search = await unifiedMusicSearch(title, 'all', 8);
    return {
      title,
      author: 'Spotify',
      artworkUrl: proxyArtwork(data.thumbnail_url || ''),
      totalCount: search.tracks.length,
      tracks: search.tracks,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Unified Search Orchestrator: JioSaavn Primary -> YT Music/Invidious -> Audius -> iTunes
// ---------------------------------------------------------------------------
export async function unifiedMusicSearch(
  rawQuery: string,
  providerFilter: 'all' | MusicProvider = 'all',
  limit = 16
): Promise<{
  query: string;
  resolvedFromSpotify: boolean;
  spotifyImport?: SpotifyImportResult | null;
  tracks: Track[];
}> {
  if (isSpotifyUrl(rawQuery)) {
    const imported = await importSpotifyCollection(rawQuery);
    if (imported) {
      return {
        query: imported.title,
        resolvedFromSpotify: true,
        spotifyImport: imported,
        tracks: imported.tracks,
      };
    }
  }

  const query = rawQuery.trim();
  if (!query) {
    return { query: '', resolvedFromSpotify: false, tracks: [] };
  }

  if (providerFilter === 'jiosaavn') {
    const tracks = await searchJioSaavn(query, limit);
    return { query, resolvedFromSpotify: false, tracks };
  }
  if (providerFilter === 'ytmusic') {
    const tracks = await searchYouTubeMusic(query, limit);
    return { query, resolvedFromSpotify: false, tracks };
  }
  if (providerFilter === 'invidious') {
    const tracks = await searchInvidious(query, limit);
    return { query, resolvedFromSpotify: false, tracks };
  }
  if (providerFilter === 'audius') {
    const tracks = await searchAudius(query, limit);
    return { query, resolvedFromSpotify: false, tracks };
  }
  if (providerFilter === 'itunes') {
    const tracks = await searchItunes(query, limit);
    return { query, resolvedFromSpotify: false, tracks };
  }

  // Default ('all'): JioSaavn primary -> YT Music/Invidious + Audius + iTunes fallback
  const jioTracks = await searchJioSaavn(query, limit);
  if (jioTracks.length >= 6) {
    return { query, resolvedFromSpotify: false, tracks: jioTracks };
  }

  const remaining = Math.max(6, limit - jioTracks.length);
  const [ytTracks, audiusTracks, itunesTracks] = await Promise.all([
    searchYouTubeMusic(query, remaining),
    searchAudius(query, Math.min(6, remaining)),
    searchItunes(query, remaining),
  ]);

  const combined = [...jioTracks, ...ytTracks, ...audiusTracks, ...itunesTracks];
  const seen = new Set<string>();
  const deduped: Track[] = [];
  for (const t of combined) {
    const key = `${t.title.toLowerCase()}::${t.artist.toLowerCase().split(',')[0]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(t);
    if (deduped.length >= limit) break;
  }

  return { query, resolvedFromSpotify: false, tracks: deduped };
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
