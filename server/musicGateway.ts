import crypto from 'node:crypto';
import type {
  LyricLine,
  LyricsPayload,
  MusicProvider,
  OnlinePlaylist,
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
  'archive.org',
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
type SumitSongPayload = {
  id?: string;
  name?: string;
  title?: string;
  album?: { name?: string } | string;
  year?: string;
  duration?: number | string;
  language?: string;
  artists?: { primary?: Array<{ name?: string }> };
  primaryArtists?: string;
  image?: Array<{ url?: string; link?: string; quality?: string }>;
  downloadUrl?: Array<{ url?: string; link?: string; quality?: string }>;
};

function mapSumitSongToTrack(item: SumitSongPayload): Track | null {
  const downloads = Array.isArray(item.downloadUrl) ? item.downloadUrl : [];
  const bestDownload =
    downloads.find((d) => d.quality === '320kbps') ||
    downloads.find((d) => d.quality === '160kbps') ||
    downloads[downloads.length - 1];
  const rawStream = (bestDownload?.url || bestDownload?.link || '')
    .replace(/^http:\/\//i, 'https://')
    .replace(/(saavncdn\.com\/[^?#]*)_(?:96|160)\.mp4(\?|$)/i, '$1_320.mp4$2');
  if (!rawStream) return null;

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

  return {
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
  };
}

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

      const tracks = results
        .map((item) => mapSumitSongToTrack(item))
        .filter((t): t is Track => Boolean(t));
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
        const aOpus =
          a.mimeType?.toLowerCase().includes('opus') || a.url?.includes('itag=251') ? 1 : 0;
        const bOpus =
          b.mimeType?.toLowerCase().includes('opus') || b.url?.includes('itag=251') ? 1 : 0;
        if (aOpus !== bOpus) return bOpus - aOpus;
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
        adaptiveFormats?: Array<{ url?: string; type?: string; bitrate?: string; itag?: string }>;
      };
      const audio = (json.adaptiveFormats || []).filter(
        (f) => f.url && f.type?.startsWith('audio/')
      );
      if (audio.length === 0) continue;
      audio.sort((a, b) => {
        const a251 =
          a.itag === '251' || a.type?.toLowerCase().includes('opus') || a.url?.includes('itag=251')
            ? 1
            : 0;
        const b251 =
          b.itag === '251' || b.type?.toLowerCase().includes('opus') || b.url?.includes('itag=251')
            ? 1
            : 0;
        if (a251 !== b251) return b251 - a251;
        return Number(b.bitrate || 0) - Number(a.bitrate || 0);
      });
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
                const ytFound = await searchYouTubeMusic(q, 1);
                return ytFound[0] || null;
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
// Smart Track Normalization, Podcast/Mix Filtering & Deduplication
// ---------------------------------------------------------------------------
export function normalizeTrackTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\((?:from|feat\.?|ft\.?|with|official|lyrical|audio|video|remix|reverb|slowed|320\s*kbps|hd)[^)]*\)/gi, ' ')
    .replace(/\[(?:from|feat\.?|ft\.?|official|lyrical|audio|video)[^\]]*\]/gi, ' ')
    .replace(/\s*[-–|]\s*(?:best of|from|full song|lyrical|official|audio).*$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isLikelyPodcastOrMix(track: Track): boolean {
  const lower = `${track.title} ${track.album}`.toLowerCase();
  if (track.durationSec > 15 * 60) return true; // >15 min mixes/jukeboxes
  return (
    /\b(jukebox|nonstop|mashup mix|1 hour|2 hours|podcast|episode\s+\d+|full album audio)\b/i.test(lower)
  );
}

export function deduplicateTracks(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of tracks) {
    if (!t.title || isLikelyPodcastOrMix(t)) continue;
    const normTitle = normalizeTrackTitle(t.title) || t.title.toLowerCase().trim();
    const firstArtist = (t.artist || '').toLowerCase().split(/[,&•]/)[0]?.trim() || '';
    const key = normTitle.length >= 5 ? normTitle : `${normTitle}::${firstArtist}`;
    if (seen.has(key) || seen.has(`id:${t.id}`)) continue;
    seen.add(key);
    seen.add(`id:${t.id}`);
    out.push(t);
  }
  return out;
}

export function canonicalOnlinePlaylistKey(id: string, title: string): string {
  const cleanId = id.trim().toLowerCase();
  if (cleanId) return `id:${cleanId}`;
  const norm = title.trim().toLowerCase().replace(/\s+/g, ' ');
  return `title:${norm}`;
}

export function getCuratedOnlinePlaylists(): OnlinePlaylist[] {
  const raw: Array<Omit<OnlinePlaylist, 'key'>> = [
    {
      id: '1170578779',
      title: 'Tamil 1990s Chartbusters',
      subtitle: '100 Golden Retro Hits',
      coverUrl: proxyArtwork('https://c.saavncdn.com/editorial/charts_Tamil1990s_190250_20240408062124_500x500.jpg'),
      searchQuery: 'Tamil 1990s Classic Golden Hits',
      songCount: 100,
    },
    {
      id: '1170578783',
      title: 'Tamil 2000s Melodies',
      subtitle: 'Romantic & Dance Beats',
      coverUrl: proxyArtwork('https://c.saavncdn.com/editorial/charts_Tamil2000s_171230_20240408062044_500x500.jpg'),
      searchQuery: 'Tamil 2000s Hits Harris AR Rahman',
      songCount: 100,
    },
    {
      id: '1170578788',
      title: 'Tamil 2010s Viral Hits',
      subtitle: 'Modern Chartbusters',
      coverUrl: proxyArtwork('https://c.saavncdn.com/editorial/charts_Tamil2010s_138543_20240408061942_500x500.jpg'),
      searchQuery: 'Tamil 2010s Anirudh Yuvan Hits',
      songCount: 100,
    },
    {
      id: '1302055776',
      title: 'Top 100 Tamil Today',
      subtitle: 'Weekly Most Streamed Hits',
      coverUrl: proxyArtwork('https://c.saavncdn.com/artists/Anirudh_Ravichander_003_20260121134149_500x500.jpg'),
      searchQuery: 'Top Tamil Songs Anirudh 2026',
      songCount: 100,
    },
    {
      id: '158221976',
      title: 'A.R. Rahman Maestro',
      subtitle: 'Oscar Winning Melodies',
      coverUrl: proxyArtwork('https://c.saavncdn.com/artists/AR_Rahman_002_20210120084455_500x500.jpg'),
      searchQuery: 'AR Rahman Greatest Tamil Hits',
      songCount: 100,
    },
    {
      id: '82903723',
      title: 'Harris Jayaraj Magic',
      subtitle: 'Melody & Romance',
      coverUrl: proxyArtwork('https://c.saavncdn.com/artists/Harris_Jayaraj_002_20230718071330_500x500.jpg'),
      searchQuery: 'Harris Jayaraj Best Tamil Songs',
      songCount: 100,
    },
    {
      id: '1134543202',
      title: 'Top Global & Tamil Hits',
      subtitle: 'Viral Chartbusters',
      coverUrl: proxyArtwork('https://c.saavncdn.com/artists/Arijit_Singh_004_20241118063717_500x500.jpg'),
      searchQuery: 'Tamil and Global Top Hit Songs',
      songCount: 100,
    },
  ];
  return raw.map((p) => ({
    ...p,
    key: canonicalOnlinePlaylistKey(p.id, p.title),
  }));
}

export async function searchJioSaavnPlaylists(query: string): Promise<OnlinePlaylist[]> {
  if (!query.trim()) return getCuratedOnlinePlaylists();
  const q = encodeURIComponent(query.trim());
  const mirrors = [
    `https://saavn.sumit.co/api/search/playlists?query=${q}&limit=12`,
    `https://jiosaavn-api-privatecvc2.vercel.app/search/playlists?query=${q}&limit=12`,
  ];
  for (const endpoint of mirrors) {
    try {
      const res = await fetchWithTimeout(endpoint);
      if (!res.ok) continue;
      const json = (await res.json()) as {
        data?: { results?: Array<Record<string, unknown>> };
      };
      const items = json?.data?.results || [];
      if (!Array.isArray(items) || items.length === 0) continue;
      return items
        .map((item) => {
          const id = String(item.id || '');
          const title = decodeHtmlEntities(String(item.name || item.title || 'Playlist'));
          const subtitle = decodeHtmlEntities(String(item.subtitle || item.language || 'JioSaavn Playlist'));
          const imgs = Array.isArray(item.image) ? (item.image as Array<{ url?: string; link?: string }>) : [];
          const rawImg = imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '';
          const songCount = Number(item.songCount) || 40;
          return {
            id,
            key: canonicalOnlinePlaylistKey(id, title),
            title,
            subtitle,
            coverUrl: rawImg ? proxyArtwork(rawImg) : '',
            searchQuery: title,
            songCount,
          };
        })
        .filter((p) => p.id && p.title);
    } catch {
      // try next mirror
    }
  }
  return [];
}

async function fetchJioSaavnPlaylistById(listId: string): Promise<Track[]> {
  if (!listId.trim()) return [];
  const encodedId = encodeURIComponent(listId.trim());
  const mirrors = [
    `https://saavn.sumit.co/api/playlists?id=${encodedId}&limit=100`,
    `https://jiosaavn-api-privatecvc2.vercel.app/playlists?id=${encodedId}&limit=100`,
  ];
  for (const endpoint of mirrors) {
    try {
      const res = await fetchWithTimeout(endpoint);
      if (!res.ok) continue;
      const json = (await res.json()) as { data?: { songs?: Array<Record<string, unknown>> } };
      const songs = (json?.data?.songs || []) as SumitSongPayload[];
      if (!Array.isArray(songs) || songs.length === 0) continue;
      const mapped = songs
        .map((s) => mapSumitSongToTrack(s))
        .filter((t): t is Track => Boolean(t));
      if (mapped.length > 0) return mapped;
    } catch {
      // try next mirror
    }
  }
  return [];
}

export async function fetchOnlinePlaylistTracks(
  playlist: { id?: string; title?: string; searchQuery?: string },
  targetCount = 50
): Promise<Track[]> {
  const collected: Track[] = [];
  if (playlist.id) {
    collected.push(...(await fetchJioSaavnPlaylistById(playlist.id)));
  }
  let deduped = deduplicateTracks(collected);
  const baseQuery = (playlist.searchQuery || playlist.title || 'Tamil Hits').trim();

  if (deduped.length < targetCount) {
    const queries = [baseQuery, `${baseQuery} hits`, `${playlist.title || baseQuery} tamil`].filter(
      (v, i, a) => Boolean(v) && a.indexOf(v) === i
    );
    for (const q of queries) {
      if (deduped.length >= targetCount) break;
      const more = await searchJioSaavn(q, 25);
      collected.push(...more);
      deduped = deduplicateTracks(collected);
    }
  }
  return deduped.slice(0, targetCount);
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
        tracks: deduplicateTracks(imported.tracks),
      };
    }
  }

  const query = rawQuery.trim();
  if (!query) {
    return { query: '', resolvedFromSpotify: false, tracks: [] };
  }

  if (providerFilter === 'jiosaavn') {
    const tracks = deduplicateTracks(await searchJioSaavn(query, limit)).slice(0, limit);
    return { query, resolvedFromSpotify: false, tracks };
  }
  if (providerFilter === 'ytmusic') {
    const tracks = deduplicateTracks(await searchYouTubeMusic(query, limit)).slice(0, limit);
    return { query, resolvedFromSpotify: false, tracks };
  }
  if (providerFilter === 'invidious') {
    const tracks = deduplicateTracks(await searchInvidious(query, limit)).slice(0, limit);
    return { query, resolvedFromSpotify: false, tracks };
  }
  if (providerFilter === 'audius') {
    const tracks = deduplicateTracks(await searchAudius(query, limit)).slice(0, limit);
    return { query, resolvedFromSpotify: false, tracks };
  }
  if (providerFilter === 'itunes') {
    const tracks = deduplicateTracks(await searchItunes(query, limit)).slice(0, limit);
    return { query, resolvedFromSpotify: false, tracks };
  }

  // Default ('all'): JioSaavn primary -> YT Music/Invidious + Audius full-length fallback (no 30s previews)
  const jioTracks = deduplicateTracks(await searchJioSaavn(query, limit));
  if (jioTracks.length >= Math.min(limit, 8)) {
    return { query, resolvedFromSpotify: false, tracks: jioTracks.slice(0, limit) };
  }

  const remaining = Math.max(6, limit - jioTracks.length);
  const [ytTracks, audiusTracks] = await Promise.all([
    searchYouTubeMusic(query, remaining),
    searchAudius(query, Math.min(6, remaining)),
  ]);

  const deduped = deduplicateTracks([
    ...jioTracks,
    ...ytTracks,
    ...audiusTracks,
  ]).slice(0, limit);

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
    unifiedMusicSearch('Anirudh AR Rahman Tamil hits', 'all', 16).then((r) => r.tracks),
    unifiedMusicSearch('The Weeknd Coldplay acoustic chill', 'all', 16).then((r) => r.tracks),
    unifiedMusicSearch('Arijit Singh Pritam Hindi melody', 'all', 16).then((r) => r.tracks),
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
