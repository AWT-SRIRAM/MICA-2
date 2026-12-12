/// <reference types="@cloudflare/workers-types" />

export interface Env {
  ASSETS: Fetcher;
  JAM_ROOMS: DurableObjectNamespace;
  GEMINI_API_KEY?: string;
  MICA_AI_TOTP_SECRET?: string;
  MICA_SESSION_SECRET?: string;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const AI_COOKIE_NAME = 'mica_ai_session';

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

function isAllowedMediaUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
      return null;
    }
    return ALLOWED_MEDIA_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))
      ? parsed
      : null;
  } catch {
    return null;
  }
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
      const res = await fetch(url, { headers: { 'User-Agent': 'MICA-Edge/1.1' } });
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

function base32ToBytes(secret: string): Uint8Array {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

async function verifyTotpWebCrypto(code: string, secret: string): Promise<boolean> {
  const clean = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const keyBytes = base32ToBytes(secret);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const nowStep = Math.floor(Date.now() / 1000 / 30);
  for (let offset = -1; offset <= 1; offset++) {
    const step = nowStep + offset;
    const msg = new Uint8Array(8);
    let tmp = step;
    for (let i = 7; i >= 0; i--) {
      msg[i] = tmp & 0xff;
      tmp = Math.floor(tmp / 256);
    }
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, msg));
    const binOffset = sig[sig.length - 1] & 0x0f;
    const bin =
      ((sig[binOffset] & 0x7f) << 24) |
      ((sig[binOffset + 1] & 0xff) << 16) |
      ((sig[binOffset + 2] & 0xff) << 8) |
      (sig[binOffset + 3] & 0xff);
    const otp = String(bin % 1_000_000).padStart(6, '0');
    if (otp === clean) return true;
  }
  return false;
}

async function signSessionValue(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  const sigHex = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${value}.${sigHex}`;
}

function hasValidCsrfCheck(request: Request): boolean {
  if (request.headers.get('x-requested-with') === 'MICA') return true;
  const origin = request.headers.get('origin');
  if (!origin) return true;
  return new URL(origin).origin === new URL(request.url).origin;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // WebSocket Jam Sync -> Durable Object Room
    if (url.pathname === '/ws/jam' || url.pathname.startsWith('/ws/jam/')) {
      const roomCode = (url.searchParams.get('room') || 'default').toUpperCase();
      const id = env.JAM_ROOMS.idFromName(roomCode);
      return env.JAM_ROOMS.get(id).fetch(request);
    }

    // Proxy Music Stream & Artwork with SSRF allowlist
    if (url.pathname === '/api/music/stream' || url.pathname === '/api/music/artwork') {
      let target = isAllowedMediaUrl(url.searchParams.get('url') || '');
      if (!target) {
        return Response.json({ error: 'Disallowed media URL' }, { status: 400 });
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
            return Response.json({ error: 'Disallowed redirect target' }, { status: 403 });
          }
          target = nextTarget;
          continue;
        }
        res = candidate;
        break;
      }

      if (!res) return Response.json({ error: 'Upstream unavailable' }, { status: 502 });
      const headers = new Headers(res.headers);
      headers.set('Cache-Control', 'public, max-age=86400');
      return new Response(res.body, { status: res.status, headers });
    }

    if (url.pathname === '/api/music/home' && request.method === 'GET') {
      const [tamil, english, hindi] = await Promise.all([
        searchSaavnSongs('Anirudh AR Rahman Tamil hits', 16),
        searchSaavnSongs('The Weeknd Coldplay acoustic chill', 16),
        searchSaavnSongs('Arijit Singh Pritam Hindi melody', 16),
      ]);
      return Response.json({ tamil, english, hindi });
    }

    if (url.pathname === '/api/music/search' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 180);
      const limit = Math.min(60, Math.max(1, Number(url.searchParams.get('limit')) || 24));
      if (!q) return Response.json({ query: '', resolvedFromSpotify: false, tracks: [] });
      const tracks = await searchSaavnSongs(q, limit);
      return Response.json({ query: q, resolvedFromSpotify: false, tracks });
    }

    if (url.pathname === '/api/music/playlists' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return Response.json({ playlists: getCuratedPlaylists() });
      try {
        const res = await fetch(
          `https://saavn.sumit.co/api/search/playlists?query=${encodeURIComponent(q)}&limit=12`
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
        return Response.json({ playlists });
      } catch {
        return Response.json({ playlists: [] });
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
            `https://saavn.sumit.co/api/playlists?id=${encodeURIComponent(id)}&limit=100`
          );
          if (res.ok) {
            const json = (await res.json()) as { data?: { songs?: Array<Record<string, unknown>> } };
            const songs = Array.isArray(json?.data?.songs) ? json.data.songs : [];
            collected = dedupeEdgeTracks(
              songs.map(mapSumitSong).filter((t): t is EdgeTrack => Boolean(t))
            );
          }
        } catch {
          // fallback to search below
        }
      }
      if (collected.length < limit) {
        const extra = await searchSaavnSongs(q, limit - collected.length);
        collected = dedupeEdgeTracks([...collected, ...extra]).slice(0, limit);
      }
      return Response.json({ tracks: collected.slice(0, limit) });
    }

    if (url.pathname === '/api/music/radio' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      const tag = (url.searchParams.get('tag') || '').trim();
      const curated = [
        {
          id: 'radio:kodai-fm-100-5',
          provider: 'audius',
          title: 'Kodai FM 100.5',
          artist: 'Tamil Nadu • Akashvani 100.5 FM · India',
          album: 'Live Radio',
          language: 'Tamil',
          durationSec: 0,
          artworkUrl: '',
          streamUrl: 'https://air.pc.cdn.bitgravity.com/air/live/pbaudio051/chunklist.m3u8',
          isHls: true,
          bitrate: 'Live HLS',
        },
        {
          id: 'radio:fcc-coderadio',
          provider: 'audius',
          title: 'freeCodeCamp Code Radio',
          artist: 'Focus • Instrumental Beats · Global 24/7',
          album: 'Live Radio',
          language: 'Global',
          durationSec: 0,
          artworkUrl: '',
          streamUrl: 'https://coderadio-admin-v2.freecodecamp.org/listen/coderadio/radio.mp3',
          isHls: false,
          bitrate: '128kbps MP3',
        },
        {
          id: 'radio:nightwave-plaza',
          provider: 'audius',
          title: 'Nightwave Plaza',
          artist: 'Synthwave • Vaporwave · Global 24/7',
          album: 'Live Radio',
          language: 'Global',
          durationSec: 0,
          artworkUrl: '',
          streamUrl: 'https://radio.plaza.one/mp3',
          isHls: false,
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
        const res = await fetch(`https://de1.api.radio-browser.info/json/stations/search?${params.toString()}`, {
          headers: { 'User-Agent': 'MICA/1.1' },
        });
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
              bitrate: r.bitrate ? `${r.bitrate}kbps` : 'Live',
            }));
        }
      } catch {
        // return curated stations cleanly
      }
      return Response.json({ curated, stations });
    }

    if (url.pathname === '/api/music/lyrics' && request.method === 'GET') {
      const title = (url.searchParams.get('title') || '').trim();
      const artist = (url.searchParams.get('artist') || '').trim();
      if (!title) return Response.json({ synced: false, lines: [], source: 'Unavailable' });
      try {
        const res = await fetch(
          `https://lrclib.net/api/search?q=${encodeURIComponent(`${title} ${artist}`)}`
        );
        const list = (await res.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string }>;
        const first = Array.isArray(list) ? list.find((x) => x.syncedLyrics) || list[0] : null;
        if (!first?.plainLyrics && !first?.syncedLyrics) {
          return Response.json({ synced: false, lines: [], source: 'Unavailable' });
        }
        return Response.json({
          synced: Boolean(first.syncedLyrics),
          lines: (first.plainLyrics || '')
            .split('\n')
            .filter(Boolean)
            .map((text, idx) => ({ timeSec: idx * 4, text })),
          plainLyrics: first.plainLyrics,
          source: 'LRCLIB',
        });
      } catch {
        return Response.json({ synced: false, lines: [], source: 'Unavailable' });
      }
    }

    if (url.pathname === '/api/stream/yt-search' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      const limit = Math.min(20, Math.max(1, Number(url.searchParams.get('limit')) || 12));
      if (!q) return Response.json({ results: [] });
      try {
        const res = await fetch(
          `https://invidious.nerdvpn.de/api/v1/search?q=${encodeURIComponent(q)}&type=video`,
          { headers: { Accept: 'application/json' } }
        );
        if (res.ok) {
          const items = (await res.json()) as Array<{
            videoId?: string;
            title?: string;
            author?: string;
            lengthSeconds?: number;
          }>;
          if (Array.isArray(items)) {
            return Response.json({
              results: items.slice(0, limit).map((it) => ({
                videoId: it.videoId || '',
                title: it.title || 'YouTube Video',
                author: it.author || 'YouTube',
                durationSec: Number(it.lengthSeconds) || 0,
                thumbnailUrl: `/api/music/artwork?url=${encodeURIComponent(
                  `https://i.ytimg.com/vi/${it.videoId}/hqdefault.jpg`
                )}`,
                watchUrl: `https://www.youtube.com/watch?v=${it.videoId}`,
              })),
            });
          }
        }
      } catch {
        // fallback empty so client uses playable cards
      }
      return Response.json({ results: [] });
    }

    if (url.pathname === '/api/stream/resolve' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { url?: string };
      const rawUrl = (body.url || '').trim();
      const ytMatch =
        /(?:v=|youtu\.be\/|\/shorts\/|\/embed\/)([a-zA-Z0-9_-]{11})/.exec(rawUrl);
      if (ytMatch) {
        const vid = ytMatch[1];
        return Response.json({
          kind: 'youtube-shield',
          originalUrl: rawUrl,
          streamUrl: `https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&rel=0`,
          embedUrl: `https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&rel=0`,
          videoId: vid,
          title: 'YouTube Shield Playback',
          author: 'YouTube',
          artworkUrl: `/api/music/artwork?url=${encodeURIComponent(`https://i.ytimg.com/vi/${vid}/hqdefault.jpg`)}`,
          durationSec: 0,
          providerLabel: 'MICA Shield Browser',
        });
      }
      return Response.json({
        kind: rawUrl.includes('.m3u8') ? 'hls' : 'direct-video',
        originalUrl: rawUrl,
        streamUrl: rawUrl,
        title: 'Network Stream',
        author: 'Direct URL',
        artworkUrl: '',
        durationSec: 0,
        providerLabel: 'Direct Stream',
      });
    }

    if (url.pathname === '/api/ai/status' && request.method === 'GET') {
      const cookieHeader = request.headers.get('cookie') || '';
      const hasSession = cookieHeader.includes(`${AI_COOKIE_NAME}=`);
      return Response.json({
        unlocked: hasSession,
        configuredViaEnv: Boolean(env.MICA_AI_TOTP_SECRET),
        needsSetup: !env.MICA_AI_TOTP_SECRET,
      });
    }

    if (url.pathname === '/api/ai/unlock' && request.method === 'POST') {
      if (!hasValidCsrfCheck(request)) {
        return Response.json({ error: 'Cross-site request rejected.' }, { status: 403 });
      }
      if (!env.MICA_AI_TOTP_SECRET) {
        return Response.json(
          { error: 'Configure MICA_AI_TOTP_SECRET in Cloudflare Worker Secrets.' },
          { status: 503 }
        );
      }
      const body = (await request.json().catch(() => ({}))) as { code?: string };
      const ok = await verifyTotpWebCrypto(body.code || '', env.MICA_AI_TOTP_SECRET);
      if (!ok) {
        return Response.json({ error: 'Invalid Authenticator code.' }, { status: 401 });
      }
      const exp = Date.now() + 1000 * 60 * 60 * 12;
      const signingKey = env.MICA_SESSION_SECRET || env.MICA_AI_TOTP_SECRET;
      const signed = await signSessionValue(`ai_${exp}`, signingKey);
      const cookie = `${AI_COOKIE_NAME}=${signed}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=43200`;
      return Response.json(
        { unlocked: true, configuredViaEnv: true, needsSetup: false, expiresAt: exp },
        { headers: { 'Set-Cookie': cookie } }
      );
    }

    if (url.pathname === '/api/ai/lock' && request.method === 'POST') {
      if (!hasValidCsrfCheck(request)) {
        return Response.json({ error: 'Cross-site request rejected.' }, { status: 403 });
      }
      const cookie = `${AI_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;
      return Response.json(
        { unlocked: false, configuredViaEnv: Boolean(env.MICA_AI_TOTP_SECRET), needsSetup: false },
        { headers: { 'Set-Cookie': cookie } }
      );
    }

    // Serve static Web PWA from Cloudflare Workers Assets
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return Response.json({ service: 'MICA Cloudflare Gateway', status: 'ready' });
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
