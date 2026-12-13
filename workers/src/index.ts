/// <reference types="@cloudflare/workers-types" />

export interface Env {
  ASSETS: Fetcher;
  JAM_ROOMS: DurableObjectNamespace;
}

const ALLOWED_MEDIA_SUFFIXES = [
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

function applyShieldHeaders(response: Response, strippedCount = 0): Response {
  const headers = new Headers(response.headers);
  headers.delete('Set-Cookie');
  headers.delete('X-Powered-By');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
  headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; media-src 'self' https: blob:; frame-src 'self' https://www.youtube-nocookie.com; connect-src 'self' https: wss:;"
  );
  if (strippedCount > 0) {
    headers.set('X-MICA-Shield-Stripped', String(strippedCount));
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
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

function dedupeEdgeTracks(tracks: EdgeTrack[]): EdgeTrack[] {
  const seen = new Set<string>();
  const out: EdgeTrack[] = [];
  for (const t of tracks) {
    if (!t.title || t.durationSec > 15 * 60) continue;
    const norm = normalizeTitle(t.title) || t.title.toLowerCase().trim();
    const key = norm.length >= 5 ? norm : `${norm}::${t.artist.toLowerCase().split(/[,&•]/)[0]?.trim() || ''}`;
    if (seen.has(key) || seen.has(`id:${t.id}`)) continue;
    seen.add(key);
    seen.add(`id:${t.id}`);
    out.push(t);
  }
  return out;
}

function mapSumitSong(item: Record<string, unknown>): EdgeTrack | null {
  const downloads = Array.isArray(item.downloadUrl)
    ? (item.downloadUrl as Array<{ url?: string; link?: string; quality?: string }>)
    : [];
  const bestDl =
    downloads.find((d) => d.quality === '320kbps') ||
    downloads.find((d) => d.quality === '160kbps') ||
    downloads[downloads.length - 1];
  const rawStream = bestDl?.url || bestDl?.link || '';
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

async function searchSaavnSongs(query: string, limit = 16): Promise<EdgeTrack[]> {
  const mirrors = [
    `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(query)}&page=0&limit=${limit}`,
    `https://jiosaavn-api-privatecvc2.vercel.app/search/songs?query=${encodeURIComponent(query)}&page=1&limit=${limit}`,
  ];
  for (const url of mirrors) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'MICA-Edge/1.1' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { data?: { results?: Array<Record<string, unknown>> } };
      const results = Array.isArray(json?.data?.results) ? json.data.results : [];
      const tracks = dedupeEdgeTracks(
        results.map(mapSumitSong).filter((t): t is EdgeTrack => Boolean(t))
      );
      if (tracks.length > 0) return tracks.slice(0, limit);
    } catch {
      // try next mirror
    }
  }
  return [];
}

function getCuratedPlaylists() {
  const raw = [
    {
      id: '1170578779',
      title: 'Tamil 1990s Chartbusters',
      subtitle: '100 Golden Retro Hits',
      coverUrl: 'https://c.saavncdn.com/editorial/charts_Tamil1990s_190250_20240408062124_500x500.jpg',
      searchQuery: 'Tamil 1990s Classic Golden Hits',
      songCount: 100,
    },
    {
      id: '1170578783',
      title: 'Tamil 2000s Melodies',
      subtitle: 'Romantic & Dance Beats',
      coverUrl: 'https://c.saavncdn.com/editorial/charts_Tamil2000s_171230_20240408062044_500x500.jpg',
      searchQuery: 'Tamil 2000s Hits Harris AR Rahman',
      songCount: 100,
    },
    {
      id: '1170578788',
      title: 'Tamil 2010s Viral Hits',
      subtitle: 'Modern Chartbusters',
      coverUrl: 'https://c.saavncdn.com/editorial/charts_Tamil2010s_138543_20240408061942_500x500.jpg',
      searchQuery: 'Tamil 2010s Anirudh Yuvan Hits',
      songCount: 100,
    },
    {
      id: '1302055776',
      title: 'Top 100 Tamil Today',
      subtitle: 'Weekly Most Streamed Hits',
      coverUrl: 'https://c.saavncdn.com/artists/Anirudh_Ravichander_003_20260121134149_500x500.jpg',
      searchQuery: 'Top Tamil Songs Anirudh 2026',
      songCount: 100,
    },
    {
      id: '158221976',
      title: 'A.R. Rahman Maestro',
      subtitle: 'Oscar Winning Melodies',
      coverUrl: 'https://c.saavncdn.com/artists/AR_Rahman_002_20210120084455_500x500.jpg',
      searchQuery: 'AR Rahman Greatest Tamil Hits',
      songCount: 100,
    },
    {
      id: '82903723',
      title: 'Harris Jayaraj Magic',
      subtitle: 'Melody & Romance',
      coverUrl: 'https://c.saavncdn.com/artists/Harris_Jayaraj_002_20230718071330_500x500.jpg',
      searchQuery: 'Harris Jayaraj Best Tamil Songs',
      songCount: 100,
    },
  ];
  return raw.map((p) => ({
    ...p,
    key: `id:${p.id.toLowerCase()}`,
    coverUrl: `/api/music/artwork?url=${encodeURIComponent(p.coverUrl)}`,
  }));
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

    // 3. Proxy Music Stream (with CORS-safe .m3u8 manifest rewriting) & Artwork
    if (url.pathname === '/api/music/stream' || url.pathname === '/api/music/artwork') {
      const rawParam = url.searchParams.get('url') || '';
      const { cleanUrl, strippedCount } = sanitizeExternalUrl(rawParam);
      let target = isAllowedMediaUrl(cleanUrl);
      if (!target) {
        return applyShieldHeaders(Response.json({ error: 'Disallowed media URL' }, { status: 403 }), strippedCount);
      }
      const upstreamHeaders = new Headers({ 'User-Agent': 'MICA-Edge/1.1' });
      const range = request.headers.get('range');
      if (range && url.pathname === '/api/music/stream') {
        upstreamHeaders.set('Range', range);
      }

      let res: Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        const candidate = await fetch(target.toString(), {
          headers: upstreamHeaders,
          redirect: 'manual',
        });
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
          'Cache-Control': 'no-cache',
        });
        return applyShieldHeaders(new Response(rewritten, { status: res.status, headers: hlsHeaders }), strippedCount);
      }

      const headers = new Headers(res.headers);
      headers.set('Access-Control-Allow-Origin', '*');
      headers.set('Cache-Control', target.pathname.endsWith('.ts') ? 'public, max-age=60' : 'public, max-age=86400');
      return applyShieldHeaders(new Response(res.body, { status: res.status, headers }), strippedCount);
    }

    if (url.pathname === '/api/music/home' && request.method === 'GET') {
      const onlyTamil = (list: EdgeTrack[]) =>
        list.filter((t) => {
          const lang = (t.language || '').toLowerCase();
          if (lang === 'tamil') return true;
          if (/^(hindi|telugu|malayalam|punjabi|kannada|bhojpuri|english)$/i.test(lang)) return false;
          return /tamil|anirudh|rahman|harris|yuvan|ilayaraja|ilaiyaraaja|santhosh|vidyasagar/i.test(
            `${t.title} ${t.artist} ${t.album}`
          );
        });
      const [trendingRaw, melodiesRaw, classicsRaw] = await Promise.all([
        searchSaavnSongs('Latest Tamil Hit Songs Anirudh', 24),
        searchSaavnSongs('Harris Jayaraj AR Rahman Tamil Melody', 20),
        searchSaavnSongs('Ilayaraja Yuvan Tamil Classics', 20),
      ]);
      const tamil = dedupeEdgeTracks([...onlyTamil(trendingRaw), ...onlyTamil(melodiesRaw), ...onlyTamil(classicsRaw)]).slice(0, 50);
      return applyShieldHeaders(
        Response.json({
          tamil,
          classics: onlyTamil(classicsRaw).slice(0, 16),
          melodies: onlyTamil(melodiesRaw).slice(0, 16),
          english: [],
          hindi: [],
        })
      );
    }

    if (url.pathname === '/api/music/search' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 180);
      const limit = Math.min(60, Math.max(1, Number(url.searchParams.get('limit')) || 24));
      if (!q) return applyShieldHeaders(Response.json({ query: '', resolvedFromSpotify: false, tracks: [] }));
      const tracks = await searchSaavnSongs(q, limit);
      return applyShieldHeaders(Response.json({ query: q, resolvedFromSpotify: false, tracks }));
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
      if (!q) return applyShieldHeaders(Response.json({ playlists: getCuratedPlaylists() }));
      try {
        const res = await fetch(
          `https://saavn.sumit.co/api/search/playlists?query=${encodeURIComponent(q)}&limit=12`,
          { signal: AbortSignal.timeout(4500) }
        );
        const json = (await res.json()) as { data?: { results?: Array<Record<string, unknown>> } };
        const items = Array.isArray(json?.data?.results) ? json.data.results : [];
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
        return applyShieldHeaders(Response.json({ playlists: [] }));
      }
    }

    if (url.pathname === '/api/music/playlist' && request.method === 'GET') {
      const id = (url.searchParams.get('id') || '').trim();
      const q = (url.searchParams.get('q') || url.searchParams.get('title') || 'Tamil Hits').trim();
      const limit = Math.min(100, Math.max(10, Number(url.searchParams.get('limit')) || 50));
      let collected: EdgeTrack[] = [];
      if (id) {
        try {
          const res = await fetch(
            `https://saavn.sumit.co/api/playlists?id=${encodeURIComponent(id)}&limit=100`,
            { signal: AbortSignal.timeout(5000) }
          );
          if (res.ok) {
            const json = (await res.json()) as { data?: { songs?: Array<Record<string, unknown>> } };
            const songs = Array.isArray(json?.data?.songs) ? json.data.songs : [];
            collected = dedupeEdgeTracks(
              songs.map(mapSumitSong).filter((t): t is EdgeTrack => Boolean(t))
            );
          }
        } catch {
          // fallback below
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
              const q = `${v.title || ''} ${v.author || ''}`.trim();
              const hits = q ? await searchSaavnSongs(q, 1) : [];
              return hits[0] || null;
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
          artworkUrl: '/mica-logo.png',
          streamUrl: '/api/music/stream?url=' + encodeURIComponent('https://air.pc.cdn.bitgravity.com/air/live/pbaudio051/chunklist.m3u8'),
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
      const title = (url.searchParams.get('title') || '').trim();
      const artist = (url.searchParams.get('artist') || '').trim();
      if (!title) return applyShieldHeaders(Response.json({ synced: false, lines: [], source: 'Unavailable' }));
      try {
        const res = await fetch(
          `https://lrclib.net/api/search?q=${encodeURIComponent(`${title} ${artist}`)}`,
          { signal: AbortSignal.timeout(4000) }
        );
        const list = (await res.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string }>;
        const first = Array.isArray(list) ? list.find((x) => x.syncedLyrics) || list[0] : null;
        if (!first?.plainLyrics && !first?.syncedLyrics) {
          return applyShieldHeaders(Response.json({ synced: false, lines: [], source: 'Unavailable' }));
        }
        return applyShieldHeaders(
          Response.json({
            synced: Boolean(first.syncedLyrics),
            lines: (first.plainLyrics || '')
              .split('\n')
              .filter(Boolean)
              .map((text, idx) => ({ timeSec: idx * 4, text })),
            plainLyrics: first.plainLyrics,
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
      return applyShieldHeaders(assetRes);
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
