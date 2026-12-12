import dns from 'node:dns/promises';
import net from 'node:net';
import type {
  ResolvedStreamPayload,
  StreamQualityOption,
  Track,
  YouTubeVideoResult,
} from '../src/shared/types.js';
import {
  importSpotifyCollection,
  isSpotifyUrl,
  unifiedMusicSearch,
} from './musicGateway.js';

const FETCH_TIMEOUT_MS = 9500;

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.yt',
  'https://pipedapi.adminforge.de',
];

const INVIDIOUS_HOSTS = [
  'https://yewtu.be',
  'https://invidious.nerdvpn.de',
  'https://inv.nadeko.net',
];

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        Accept: 'application/json, text/plain, text/html, */*',
        'Accept-Language': 'en-US,en;q=0.9',
        ...(init.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function isPrivateIpAddress(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

/**
 * Validates that a user-provided network stream URL points only to a public
 * HTTP/HTTPS host (blocking localhost, private IPv4/IPv6 ranges, and DNS rebinding
 * to RFC1918 / loopback / metadata endpoints).
 */
export async function validatePublicStreamUrl(rawUrl: string): Promise<URL | null> {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;

    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost') ||
      host === 'metadata.google.internal'
    ) {
      return null;
    }

    // Reject all raw IP literals outright
    if (net.isIP(host) !== 0) {
      return null;
    }

    // Resolve DNS and reject if any resolved address is private/loopback/metadata
    const records = await dns.lookup(host, { all: true }).catch(() => []);
    if (records.length === 0) return null;
    for (const rec of records) {
      if (isPrivateIpAddress(rec.address)) {
        return null;
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Extracts the first HTTP(S) URL from pasted share text (e.g. YouTube/Apple/Spotify app share sheets).
 */
export function extractUrlFromInput(rawInput: string): string {
  const trimmed = rawInput.trim();
  const match = /(https?:\/\/[^\s<>"']+)/i.exec(trimmed);
  return match ? match[1] : trimmed;
}

/**
 * Extracts an 11-char YouTube Video ID from standard watch, youtu.be, shorts,
 * embed, live, or music.youtube.com URLs.
 */
export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (
      host === 'youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') &&
        /^[a-zA-Z0-9_-]{11}$/.test(parts[1])
      ) {
        return parts[1];
      }
    }
  } catch {
    // Not a URL
  }
  return null;
}

function buildYouTubeShieldEmbedUrl(videoId: string): string {
  const params = new URLSearchParams({
    autoplay: '1',
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
    enablejsapi: '0',
  });
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
}

function proxyVideoStream(url: string): string {
  return `/api/stream/proxy?url=${encodeURIComponent(url)}`;
}

function proxyArtwork(url: string): string {
  if (!url) return '';
  if (url.startsWith('/')) return url;
  return `/api/music/artwork?url=${encodeURIComponent(url.replace(/^http:\/\//i, 'https://'))}`;
}

function formatViews(views?: number): string | undefined {
  if (!views || !Number.isFinite(views) || views <= 0) return undefined;
  if (views >= 1_000_000_000) return `${(views / 1_000_000_000).toFixed(1)}B views`;
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(1)}M views`;
  if (views >= 1_000) return `${(views / 1_000).toFixed(1)}K views`;
  return `${views} views`;
}

function parseDurationLabelToSec(label?: string): number {
  if (!label) return 0;
  const parts = label
    .trim()
    .split(':')
    .map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

async function searchYouTubeDirect(query: string, limit: number): Promise<YouTubeVideoResult[]> {
  try {
    const res = await fetchWithTimeout(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      {},
      6500
    );
    if (!res.ok) return [];
    const html = await res.text();
    const match = /var\s+ytInitialData\s*=\s*(\{.*?\});<\/script>/s.exec(html);
    if (!match) return [];
    const data = JSON.parse(match[1]) as {
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{
                    videoRenderer?: {
                      videoId?: string;
                      title?: { runs?: Array<{ text?: string }>; simpleText?: string };
                      ownerText?: { runs?: Array<{ text?: string }> };
                      shortBylineText?: { runs?: Array<{ text?: string }> };
                      lengthText?: { simpleText?: string };
                      shortViewCountText?: { simpleText?: string };
                      viewCountText?: { simpleText?: string };
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };
    };

    const sections =
      data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents || [];
    const results: YouTubeVideoResult[] = [];
    const seen = new Set<string>();

    for (const sec of sections) {
      for (const item of sec.itemSectionRenderer?.contents || []) {
        const vr = item.videoRenderer;
        const vid = vr?.videoId;
        if (vid && /^[a-zA-Z0-9_-]{11}$/.test(vid) && !seen.has(vid)) {
          const title =
            vr.title?.runs?.map((r) => r.text || '').join('').trim() ||
            vr.title?.simpleText?.trim() ||
            '';
          if (title) {
            seen.add(vid);
            const author =
              vr.ownerText?.runs?.[0]?.text ||
              vr.shortBylineText?.runs?.[0]?.text ||
              'YouTube';
            results.push({
              videoId: vid,
              title,
              author,
              durationSec: parseDurationLabelToSec(vr.lengthText?.simpleText),
              thumbnailUrl: proxyArtwork(`https://i.ytimg.com/vi/${vid}/hqdefault.jpg`),
              viewsText: vr.shortViewCountText?.simpleText || vr.viewCountText?.simpleText,
              watchUrl: `https://www.youtube.com/watch?v=${vid}`,
            });
            if (results.length >= limit) return results;
          }
        }

        // Also extract Shorts from reelShelfRenderer / gridShelfViewModel
        const itemAny = item as Record<string, unknown>;
        const reelItems =
          ((itemAny.reelShelfRenderer as { items?: unknown[] } | undefined)?.items) ||
          ((itemAny.gridShelfViewModel as { contents?: unknown[] } | undefined)?.contents) ||
          [];
        for (const rItem of reelItems) {
          const rObj = rItem as Record<string, unknown>;
          const reel = rObj.reelItemRenderer as
            | { videoId?: string; headline?: { simpleText?: string }; viewCountText?: { simpleText?: string } }
            | undefined;
          const lockup = rObj.shortsLockupViewModel as
            | {
                onTap?: { innertubeCommand?: { reelWatchEndpoint?: { videoId?: string } } };
                overlayMetadata?: { primaryText?: { content?: string }; secondaryText?: { content?: string } };
              }
            | undefined;
          const sVid =
            reel?.videoId ||
            lockup?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId ||
            '';
          const sTitle =
            reel?.headline?.simpleText ||
            lockup?.overlayMetadata?.primaryText?.content ||
            'YouTube Short';
          if (sVid && /^[a-zA-Z0-9_-]{11}$/.test(sVid) && !seen.has(sVid)) {
            seen.add(sVid);
            results.push({
              videoId: sVid,
              title: sTitle,
              author: 'YouTube Shorts',
              durationSec: 45,
              thumbnailUrl: proxyArtwork(`https://i.ytimg.com/vi/${sVid}/hqdefault.jpg`),
              viewsText:
                reel?.viewCountText?.simpleText ||
                lockup?.overlayMetadata?.secondaryText?.content,
              watchUrl: `https://www.youtube.com/shorts/${sVid}`,
            });
            if (results.length >= limit) return results;
          }
        }
      }
    }
    return results;
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// 1. Ad-Free YouTube Video Search (Direct YouTube -> Piped -> Invidious)
// ---------------------------------------------------------------------------
export async function searchYouTubeVideos(
  query: string,
  limit = 12
): Promise<YouTubeVideoResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const fromDirect = async (): Promise<YouTubeVideoResult[]> => {
    const res = await searchYouTubeDirect(cleanQuery, limit);
    if (res.length === 0) throw new Error('empty');
    return res;
  };

  const fromPiped = async (instance: string): Promise<YouTubeVideoResult[]> => {
    const res = await fetchWithTimeout(
      `${instance}/search?q=${encodeURIComponent(cleanQuery)}&filter=videos`,
      {},
      5000
    );
    if (!res.ok) throw new Error('piped status');
    const json = (await res.json()) as {
      items?: Array<{
        url?: string;
        title?: string;
        uploaderName?: string;
        thumbnail?: string;
        duration?: number;
        views?: number;
      }>;
    };
    const results: YouTubeVideoResult[] = [];
    for (const item of json.items || []) {
      const vid = item.url?.split('v=')[1]?.split('&')[0];
      if (!vid || !/^[a-zA-Z0-9_-]{11}$/.test(vid) || !item.title) continue;
      results.push({
        videoId: vid,
        title: item.title,
        author: item.uploaderName || 'YouTube',
        durationSec: Math.max(0, Number(item.duration) || 0),
        thumbnailUrl: proxyArtwork(
          item.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`
        ),
        viewsText: formatViews(item.views),
        watchUrl: `https://www.youtube.com/watch?v=${vid}`,
      });
      if (results.length >= limit) break;
    }
    if (results.length === 0) throw new Error('empty');
    return results;
  };

  const fromInvidious = async (host: string): Promise<YouTubeVideoResult[]> => {
    const res = await fetchWithTimeout(
      `${host}/api/v1/search?q=${encodeURIComponent(cleanQuery)}&type=video`,
      {},
      5000
    );
    if (!res.ok) throw new Error('invidious status');
    const items = (await res.json()) as Array<{
      videoId?: string;
      title?: string;
      author?: string;
      lengthSeconds?: number;
      viewCount?: number;
      videoThumbnails?: Array<{ url?: string }>;
    }>;
    if (!Array.isArray(items)) throw new Error('invalid');
    const results: YouTubeVideoResult[] = [];
    for (const item of items) {
      if (!item.videoId || !item.title) continue;
      let thumb = item.videoThumbnails?.[0]?.url || '';
      if (thumb.startsWith('//')) thumb = `https:${thumb}`;
      else if (thumb.startsWith('/')) thumb = `${host}${thumb}`;
      if (!thumb) thumb = `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`;

      results.push({
        videoId: item.videoId,
        title: item.title,
        author: item.author || 'YouTube',
        durationSec: Math.max(0, Number(item.lengthSeconds) || 0),
        thumbnailUrl: proxyArtwork(thumb),
        viewsText: formatViews(item.viewCount),
        watchUrl: `https://www.youtube.com/watch?v=${item.videoId}`,
      });
      if (results.length >= limit) break;
    }
    if (results.length === 0) throw new Error('empty');
    return results;
  };

  try {
    return await Promise.any([
      fromDirect(),
      ...INVIDIOUS_HOSTS.map((h) => fromInvidious(h)),
      ...PIPED_INSTANCES.map((p) => fromPiped(p)),
    ]);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// 2. Resolve YouTube Video -> Fast oEmbed + Bounded Direct Stream + Shield Embed
// ---------------------------------------------------------------------------
async function resolveYouTubeVideo(
  videoId: string,
  originalUrl: string
): Promise<ResolvedStreamPayload> {
  let title = 'YouTube Video';
  let author = 'YouTube';
  let durationSec = 0;
  let artworkUrl = proxyArtwork(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);
  const qualities: StreamQualityOption[] = [];
  let hlsUrl = '';

  // Run fast YouTube oEmbed + bounded 2.2s parallel race across Piped/Invidious so playback starts instantly
  const oembedPromise = fetchWithTimeout(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`,
    {},
    3000
  )
    .then(async (r) =>
      r.ok
        ? ((await r.json()) as {
            title?: string;
            author_name?: string;
            thumbnail_url?: string;
          })
        : null
    )
    .catch(() => null);

  const directRacePromise = Promise.any(
    PIPED_INSTANCES.map(async (instance) => {
      const res = await fetchWithTimeout(
        `${instance}/streams/${encodeURIComponent(videoId)}`,
        {},
        2200
      );
      if (!res.ok) throw new Error('piped_fail');
      const json = (await res.json()) as {
        title?: string;
        uploader?: string;
        duration?: number;
        thumbnailUrl?: string;
        hls?: string;
        videoStreams?: Array<{
          url?: string;
          quality?: string;
          mimeType?: string;
          videoOnly?: boolean;
        }>;
      };
      const muxed = (json.videoStreams || []).filter((vs) => vs.url && !vs.videoOnly);
      if (muxed.length === 0 && !json.hls) throw new Error('no_streams');
      return {
        title: json.title,
        author: json.uploader,
        durationSec: Number(json.duration) || 0,
        thumbnailUrl: json.thumbnailUrl,
        hlsUrl: json.hls || '',
        qualities: muxed.map((vs) => ({
          label: vs.quality || 'HD',
          url: proxyVideoStream(vs.url!),
          mimeType: vs.mimeType || 'video/mp4',
        })),
      };
    })
  ).catch(() => null);

  const [oembedData, directData] = await Promise.all([oembedPromise, directRacePromise]);

  if (oembedData) {
    if (oembedData.title) title = oembedData.title;
    if (oembedData.author_name) author = oembedData.author_name;
    if (oembedData.thumbnail_url) artworkUrl = proxyArtwork(oembedData.thumbnail_url);
  }

  if (directData) {
    if (directData.title) title = directData.title;
    if (directData.author) author = directData.author;
    if (directData.durationSec) durationSec = directData.durationSec;
    if (directData.thumbnailUrl) artworkUrl = proxyArtwork(directData.thumbnailUrl);
    if (directData.hlsUrl) hlsUrl = directData.hlsUrl;
    qualities.push(...directData.qualities);
  }

  // Construct an accompanying audio Track so "Play as Background Audio" works seamlessly
  let audioTrack: Track | null = {
    id: `ytmusic:${videoId}`,
    provider: 'ytmusic',
    title,
    artist: author.replace(/ - Topic$/, ''),
    album: 'YouTube Shield',
    language: 'Global',
    durationSec,
    artworkUrl,
    streamUrl: `/api/music/yt-stream/${encodeURIComponent(videoId)}`,
    bitrate: 'Opus / M4A',
  };

  // If JioSaavn has an exact 320kbps match for this music video, attach it as primary background audio fallback
  try {
    const cleanTitle = title.replace(/\(.*?\)|\[.*?\]|official\s*(video|audio|lyric|mv)/gi, '').trim();
    if (cleanTitle.length >= 3) {
      const search = await unifiedMusicSearch(cleanTitle, 'jiosaavn', 1);
      if (search.tracks[0]) {
        audioTrack = search.tracks[0];
      }
    }
  } catch {
    // Keep yt-stream track
  }

  const embedUrl = buildYouTubeShieldEmbedUrl(videoId);

  if (qualities.length > 0) {
    return {
      kind: 'direct-video',
      originalUrl,
      streamUrl: qualities[0].url,
      embedUrl,
      videoId,
      title,
      author,
      artworkUrl,
      durationSec,
      qualities,
      audioTrack,
      providerLabel: 'YouTube Direct + Shield',
    };
  }

  if (hlsUrl) {
    return {
      kind: 'hls',
      originalUrl,
      streamUrl: proxyVideoStream(hlsUrl),
      embedUrl,
      videoId,
      title,
      author,
      artworkUrl,
      durationSec,
      audioTrack,
      providerLabel: 'YouTube HLS + Shield',
    };
  }

  // Guaranteed playable Privacy Shield mode (youtube-nocookie.com)
  return {
    kind: 'youtube-shield',
    originalUrl,
    streamUrl: embedUrl,
    embedUrl,
    videoId,
    title,
    author,
    artworkUrl,
    durationSec,
    audioTrack,
    providerLabel: 'MICA Shield Browser',
  };
}

// ---------------------------------------------------------------------------
// 3. Universal Stream Resolver (Mirrors MICA Android StreamResolver.kt)
// ---------------------------------------------------------------------------
export async function resolveUniversalStream(rawInput: string): Promise<ResolvedStreamPayload> {
  const url = extractUrlFromInput(rawInput);
  if (!url) {
    throw new Error('Paste a YouTube, HLS (.m3u8), MP4, Spotify, or Apple Music URL.');
  }

  // 1. YouTube Watch / Shorts / Music / youtu.be
  const ytId = extractYouTubeVideoId(url);
  if (ytId) {
    return resolveYouTubeVideo(ytId, url);
  }

  // 2. Spotify Track / Album / Playlist -> Audio track
  if (isSpotifyUrl(url)) {
    const imported = await importSpotifyCollection(url);
    if (imported && imported.tracks[0]) {
      const first = imported.tracks[0];
      return {
        kind: 'audio',
        originalUrl: url,
        streamUrl: first.streamUrl,
        title: first.title,
        author: first.artist,
        artworkUrl: first.artworkUrl || imported.artworkUrl,
        durationSec: first.durationSec,
        audioTrack: first,
        providerLabel: 'Spotify -> MICA Audio',
      };
    }
    throw new Error('Could not resolve a playable audio match for that Spotify link.');
  }

  // Validate public URL for all other network URLs
  const safeUrl = await validatePublicStreamUrl(url);
  if (!safeUrl) {
    throw new Error('URL must be a valid public http(s) media link.');
  }

  const host = safeUrl.hostname.toLowerCase();
  const pathLower = safeUrl.pathname.toLowerCase();

  // 3. Apple Music oEmbed resolution (music.apple.com)
  if (host === 'music.apple.com' || host.endsWith('.music.apple.com')) {
    try {
      const oembed = await fetchWithTimeout(
        `https://music.apple.com/oembed?url=${encodeURIComponent(safeUrl.toString())}`
      );
      if (oembed.ok) {
        const data = (await oembed.json()) as { title?: string; thumbnail_url?: string };
        const cleanTitle = (data.title || '').replace(/\s+by\s+/i, ' ').trim();
        if (cleanTitle) {
          const search = await unifiedMusicSearch(cleanTitle, 'all', 4);
          if (search.tracks[0]) {
            const track = search.tracks[0];
            return {
              kind: 'audio',
              originalUrl: url,
              streamUrl: track.streamUrl,
              title: track.title,
              author: track.artist,
              artworkUrl: track.artworkUrl || proxyArtwork(data.thumbnail_url || ''),
              durationSec: track.durationSec,
              audioTrack: track,
              providerLabel: 'Apple Music -> MICA Audio',
            };
          }
        }
      }
    } catch {
      // Fall through
    }
    // Slug fallback from path
    const slug = safeUrl.pathname
      .split('/')
      .filter(Boolean)
      .slice(-2, -1)[0]
      ?.replace(/-/g, ' ');
    if (slug) {
      const search = await unifiedMusicSearch(slug, 'all', 4);
      if (search.tracks[0]) {
        const track = search.tracks[0];
        return {
          kind: 'audio',
          originalUrl: url,
          streamUrl: track.streamUrl,
          title: track.title,
          author: track.artist,
          artworkUrl: track.artworkUrl,
          durationSec: track.durationSec,
          audioTrack: track,
          providerLabel: 'Apple Music -> MICA Audio',
        };
      }
    }
    throw new Error('Could not resolve a matching audio stream for that Apple Music link.');
  }

  // 4. Amazon Music URL resolution
  if (host.includes('music.amazon.')) {
    const slug = safeUrl.pathname
      .split('/')
      .filter(Boolean)
      .pop()
      ?.replace(/[-_]/g, ' ');
    if (slug && slug.length > 2) {
      const search = await unifiedMusicSearch(slug, 'all', 4);
      if (search.tracks[0]) {
        const track = search.tracks[0];
        return {
          kind: 'audio',
          originalUrl: url,
          streamUrl: track.streamUrl,
          title: track.title,
          author: track.artist,
          artworkUrl: track.artworkUrl,
          durationSec: track.durationSec,
          audioTrack: track,
          providerLabel: 'Amazon Music -> MICA Audio',
        };
      }
    }
  }

  // 5. Direct HLS (.m3u8) / MP4 / WebM / Audio Network Streams
  const guessedName = decodeURIComponent(
    safeUrl.pathname.split('/').filter(Boolean).pop() || safeUrl.hostname
  ).replace(/\.[a-z0-9]{2,5}$/i, '');

  const isHls = pathLower.includes('.m3u8') || safeUrl.search.toLowerCase().includes('m3u8');
  if (isHls) {
    return {
      kind: 'hls',
      originalUrl: safeUrl.toString(),
      streamUrl: proxyVideoStream(safeUrl.toString()),
      title: guessedName || 'Live HLS Stream',
      author: safeUrl.hostname,
      artworkUrl: '',
      durationSec: 0,
      providerLabel: 'HLS Adaptive Stream',
    };
  }

  const isAudioExt = /\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i.test(pathLower);
  if (isAudioExt) {
    const proxied = proxyVideoStream(safeUrl.toString());
    const directTrack: Track = {
      id: `stream:${Buffer.from(safeUrl.toString()).toString('base64url').slice(0, 20)}`,
      provider: 'jiosaavn',
      title: guessedName || 'Network Audio Stream',
      artist: safeUrl.hostname,
      album: 'Direct Network Stream',
      language: 'Global',
      durationSec: 0,
      artworkUrl: '',
      streamUrl: proxied,
      bitrate: 'Direct Stream',
    };
    return {
      kind: 'audio',
      originalUrl: safeUrl.toString(),
      streamUrl: proxied,
      title: directTrack.title,
      author: safeUrl.hostname,
      artworkUrl: '',
      durationSec: 0,
      audioTrack: directTrack,
      providerLabel: 'Direct Audio Stream',
    };
  }

  // Default: direct HTML5 video stream (.mp4, .webm, .mkv, .mov, CDN media)
  return {
    kind: 'direct-video',
    originalUrl: safeUrl.toString(),
    streamUrl: proxyVideoStream(safeUrl.toString()),
    title: guessedName || 'Network Video Stream',
    author: safeUrl.hostname,
    artworkUrl: '',
    durationSec: 0,
    providerLabel: 'Direct Network Video',
  };
}
