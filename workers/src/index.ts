/// <reference types="@cloudflare/workers-types" />

export interface Env {
  JAM_ROOMS: DurableObjectNamespace;
  GEMINI_API_KEY: string;
  MICA_AI_TOTP_SECRET: string;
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
  'kavin.rocks',
  'piped.video',
  'archive.org',
];

function isAllowedMediaUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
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

function hasValidCsrfCheck(request: Request): boolean {
  if (request.headers.get('x-requested-with') === 'MICA') return true;
  const origin = request.headers.get('origin');
  const host = new URL(request.url).host;
  if (origin) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

function decodeBase32(input: string): Uint8Array {
  const cleaned = input.toUpperCase().replace(/=+$/g, '').replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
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

async function signSessionValue(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  );
  const sigHex = Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${payload}.${sigHex}`;
}

async function verifyTotpWebCrypto(codeRaw: string, secretBase32: string): Promise<boolean> {
  const cleaned = codeRaw.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned) && !/^\d{8}$/.test(cleaned)) return false;
  const digits = cleaned.length === 8 ? 8 : 6;
  const keyBytes = decodeBase32(secretBase32);
  if (keyBytes.length < 10) return false;

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const step = Math.floor(Date.now() / 1000 / 30);
  const mod = digits === 8 ? 100000000 : 1000000;

  // RFC 6238 +-2 step skew tolerance
  for (let offset = -2; offset <= 2; offset++) {
    const counter = step + offset;
    const buf = new ArrayBuffer(8);
    const view = new DataView(buf);
    view.setUint32(0, Math.floor(counter / 0x100000000));
    view.setUint32(4, counter >>> 0);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, buf));
    const off = mac[mac.length - 1] & 0x0f;
    const bin =
      ((mac[off] & 0x7f) << 24) |
      ((mac[off + 1] & 0xff) << 16) |
      ((mac[off + 2] & 0xff) << 8) |
      (mac[off + 3] & 0xff);
    const candidate = String(bin % mod).padStart(digits, '0');
    if (candidate === cleaned) return true;
  }
  return false;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // WebSocket Jam Sync routed to Durable Object by room code
    if (url.pathname === '/ws/jam') {
      const roomCode = (url.searchParams.get('room') || 'LOBBY').toUpperCase().slice(0, 6);
      const id = env.JAM_ROOMS.idFromName(roomCode);
      const stub = env.JAM_ROOMS.get(id);
      return stub.fetch(request);
    }

    // Music Stream & Artwork Edge Proxy with strict host allowlist & redirect hop validation
    if (url.pathname === '/api/music/stream' || url.pathname === '/api/music/artwork') {
      let target = isAllowedMediaUrl(url.searchParams.get('url') || '');
      if (!target) {
        return Response.json({ error: 'Disallowed media URL' }, { status: 400 });
      }
      const upstreamHeaders = new Headers({
        'User-Agent': 'MICA-Edge/1.0',
      });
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

      if (!res) {
        return Response.json({ error: 'Upstream unavailable' }, { status: 502 });
      }
      const headers = new Headers(res.headers);
      headers.set('Cache-Control', 'public, max-age=86400');
      return new Response(res.body, { status: res.status, headers });
    }

    // Server-side TOTP AI Access unlock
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

    if (url.pathname === '/api/ai/status' && request.method === 'GET') {
      const cookieHeader = request.headers.get('cookie') || '';
      const hasSession = cookieHeader.includes(`${AI_COOKIE_NAME}=`);
      return Response.json({
        unlocked: hasSession,
        configuredViaEnv: Boolean(env.MICA_AI_TOTP_SECRET),
        needsSetup: !env.MICA_AI_TOTP_SECRET,
      });
    }

    if (url.pathname === '/api/music/search' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 180);
      const limit = Math.min(60, Math.max(1, Number(url.searchParams.get('limit')) || 24));
      if (!q) return Response.json({ query: '', resolvedFromSpotify: false, tracks: [] });
      try {
        const res = await fetch(
          `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(q)}&page=0&limit=${limit}`
        );
        const json = (await res.json()) as { data?: { results?: Array<Record<string, unknown>> } };
        const results = Array.isArray(json?.data?.results) ? json.data.results : [];
        const tracks = results
          .map((item) => {
            const downloads = Array.isArray(item.downloadUrl)
              ? (item.downloadUrl as Array<{ url?: string; link?: string; quality?: string }>)
              : [];
            const bestDl =
              downloads.find((d) => d.quality === '320kbps') || downloads[downloads.length - 1];
            const rawStream = bestDl?.url || bestDl?.link || '';
            if (!rawStream) return null;
            const imgs = Array.isArray(item.image)
              ? (item.image as Array<{ url?: string; link?: string }>)
              : [];
            const rawArt = imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '';
            return {
              id: `jiosaavn:${String(item.id || '')}`,
              provider: 'jiosaavn',
              title: String(item.name || item.title || 'Untitled'),
              artist: String(item.primaryArtists || 'Unknown Artist'),
              album: 'Single',
              language: String(item.language || 'Global'),
              durationSec: Number(item.duration) || 0,
              artworkUrl: rawArt ? `/api/music/artwork?url=${encodeURIComponent(rawArt)}` : '',
              streamUrl: `/api/music/stream?url=${encodeURIComponent(rawStream)}`,
              bitrate: bestDl?.quality || '320kbps',
            };
          })
          .filter(Boolean);
        return Response.json({ query: q, resolvedFromSpotify: false, tracks });
      } catch {
        return Response.json({ error: 'Edge music search failed' }, { status: 502 });
      }
    }

    if (url.pathname === '/api/music/playlists' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) {
        return Response.json({
          playlists: [
            {
              id: '1302055776',
              key: 'id:1302055776',
              title: 'Top 100 Tamil Today',
              subtitle: 'Weekly Most Streamed Hits',
              coverUrl: `/api/music/artwork?url=${encodeURIComponent('https://c.saavncdn.com/artists/Anirudh_Ravichander_003_20260121134149_500x500.jpg')}`,
              searchQuery: 'Top Tamil Songs Anirudh 2026',
              songCount: 100,
            },
            {
              id: '158221976',
              key: 'id:158221976',
              title: 'A.R. Rahman Maestro',
              subtitle: 'Oscar Winning Melodies',
              coverUrl: `/api/music/artwork?url=${encodeURIComponent('https://c.saavncdn.com/artists/AR_Rahman_002_20210120084455_500x500.jpg')}`,
              searchQuery: 'AR Rahman Greatest Tamil Hits',
              songCount: 100,
            },
          ],
        });
      }
      try {
        const res = await fetch(
          `https://saavn.sumit.co/api/search/playlists?query=${encodeURIComponent(q)}&limit=12`
        );
        const json = (await res.json()) as { data?: { results?: Array<Record<string, unknown>> } };
        const items = Array.isArray(json?.data?.results) ? json.data.results : [];
        const playlists = items.map((item) => {
          const id = String(item.id || '');
          const title = String(item.name || item.title || 'Playlist');
          const imgs = Array.isArray(item.image)
            ? (item.image as Array<{ url?: string; link?: string }>)
            : [];
          const rawArt = imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '';
          return {
            id,
            key: `id:${id.toLowerCase()}`,
            title,
            subtitle: String(item.subtitle || 'Playlist'),
            coverUrl: rawArt ? `/api/music/artwork?url=${encodeURIComponent(rawArt)}` : '',
            searchQuery: title,
            songCount: Number(item.songCount) || 40,
          };
        });
        return Response.json({ playlists });
      } catch {
        return Response.json({ playlists: [] });
      }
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
