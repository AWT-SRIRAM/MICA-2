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
