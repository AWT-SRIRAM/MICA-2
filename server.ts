import 'dotenv/config';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  generateAiMusicDiscovery,
  transcribeAudioChunkWithGemini,
  translateSubtitlesWithGemini,
} from './server/aiDiscovery.js';
import { attachJamSyncServer } from './server/jamSync.js';
import {
  fetchSyncedLyrics,
  getCuratedHomeShelves,
  resolveYouTubeAudioUrl,
  unifiedMusicSearch,
  validateAllowedMediaUrl,
} from './server/musicGateway.js';
import {
  AI_COOKIE_NAME,
  AI_SESSION_MAX_AGE_MS,
  checkUnlockRateLimit,
  getActiveTotpSecret,
  getOrCreateSetupEnrollment,
  isSetupNeeded,
  resetUnlockRateLimit,
  signAiSessionToken,
  verifyAiSessionToken,
  verifyAndUnlockTotp,
} from './server/totp.js';
import type { MusicProvider } from './src/shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '6mb' }));
app.use(cookieParser());

function verifySameOriginOrHeader(req: Request, res: Response, next: NextFunction): void {
  const requestedWith = req.get('x-requested-with');
  if (requestedWith === 'MICA') {
    next();
    return;
  }
  const origin = req.get('origin');
  const host = req.get('x-forwarded-host') || req.get('host');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // Fall through to reject
    }
  }
  res.status(403).json({ error: 'Cross-site request rejected.' });
}

function setAiSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  if (isHttps) {
    const maxAgeSec = Math.floor(AI_SESSION_MAX_AGE_MS / 1000);
    res.setHeader(
      'Set-Cookie',
      `${AI_COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`
    );
  } else {
    res.cookie(AI_COOKIE_NAME, token, {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: AI_SESSION_MAX_AGE_MS,
    });
  }
}

function clearAiSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  if (isHttps) {
    res.setHeader(
      'Set-Cookie',
      `${AI_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
    );
  } else {
    res.clearCookie(AI_COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'lax' });
  }
}

function requireAiAccess(req: Request, res: Response, next: NextFunction): void {
  const session = verifyAiSessionToken(req.cookies?.[AI_COOKIE_NAME]);
  if (!session.valid) {
    res.status(401).json({
      error: 'AI Access is locked. Unlock it in Settings -> AI Access with your Authenticator code.',
      code: 'AI_LOCKED',
    });
    return;
  }
  next();
}

// ============================================================================
// 1. MUSIC GATEWAY ROUTES (/api/music/*)
// ============================================================================

app.get('/api/music/home', async (_req, res) => {
  try {
    const shelves = await getCuratedHomeShelves();
    res.json(shelves);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to load curated shelves.',
    });
  }
});

app.get('/api/music/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 180) : '';
  const providerRaw = typeof req.query.provider === 'string' ? req.query.provider : 'all';
  const provider: 'all' | MusicProvider =
    providerRaw === 'jiosaavn' || providerRaw === 'ytmusic' || providerRaw === 'itunes'
      ? providerRaw
      : 'all';
  const limit = Math.min(25, Math.max(1, Number(req.query.limit) || 16));

  if (!q.trim()) {
    res.json({ query: '', resolvedFromSpotify: false, tracks: [] });
    return;
  }

  try {
    const result = await unifiedMusicSearch(q, provider, limit);
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Music search failed.',
    });
  }
});

app.get('/api/music/lyrics', async (req, res) => {
  const title = typeof req.query.title === 'string' ? req.query.title.slice(0, 140) : '';
  const artist = typeof req.query.artist === 'string' ? req.query.artist.slice(0, 140) : '';
  const duration = Number(req.query.duration) || undefined;

  if (!title.trim()) {
    res.status(400).json({ error: 'Missing track title.' });
    return;
  }

  const payload = await fetchSyncedLyrics(title, artist, duration);
  res.json(payload);
});

async function streamRemoteMedia(targetUrl: URL, req: Request, res: Response, isAudio: boolean) {
  const headers: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MICA/1.0',
  };
  if (isAudio && req.headers.range) {
    headers.Range = req.headers.range;
  }

  let currentUrl = targetUrl;
  let upstream: globalThis.Response | null = null;

  // Manually follow up to 3 redirects, re-validating each hop against the SSRF allowlist
  for (let hop = 0; hop < 4; hop++) {
    const response = await fetch(currentUrl.toString(), {
      headers,
      redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      if (!loc) break;
      const nextUrl = validateAllowedMediaUrl(new URL(loc, currentUrl).toString());
      if (!nextUrl) {
        res.status(403).json({ error: 'Redirect target is not on the media allowlist.' });
        return;
      }
      currentUrl = nextUrl;
      continue;
    }
    upstream = response;
    break;
  }

  if (!upstream || (!upstream.ok && upstream.status !== 206)) {
    res.status(upstream?.status || 502).json({ error: 'Upstream media unavailable.' });
    return;
  }

  res.status(upstream.status);
  const contentType = upstream.headers.get('content-type');
  if (contentType) res.setHeader('Content-Type', contentType);
  const contentLength = upstream.headers.get('content-length');
  if (contentLength) res.setHeader('Content-Length', contentLength);
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) res.setHeader('Content-Range', contentRange);
  const acceptRanges = upstream.headers.get('accept-ranges');
  if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

  res.setHeader(
    'Cache-Control',
    isAudio ? 'public, max-age=3600' : 'public, max-age=86400, stale-while-revalidate=604800'
  );

  if (!upstream.body) {
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream);
  nodeStream.on('error', () => {
    if (!res.headersSent) res.status(502).end();
    else res.end();
  });
  nodeStream.pipe(res);
}

app.get('/api/music/stream', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
  const safeUrl = validateAllowedMediaUrl(rawUrl);
  if (!safeUrl) {
    res.status(400).json({ error: 'Invalid or disallowed stream URL.' });
    return;
  }
  try {
    await streamRemoteMedia(safeUrl, req, res, true);
  } catch {
    if (!res.headersSent) res.status(502).json({ error: 'Audio stream proxy error.' });
  }
});

app.get('/api/music/yt-stream/:videoId', async (req, res) => {
  const resolved = await resolveYouTubeAudioUrl(req.params.videoId);
  if (!resolved) {
    res.status(502).json({ error: 'Could not resolve YouTube Music audio stream.' });
    return;
  }
  const safeUrl = validateAllowedMediaUrl(resolved);
  if (!safeUrl) {
    res.status(403).json({ error: 'Resolved stream host is not allowlisted.' });
    return;
  }
  try {
    await streamRemoteMedia(safeUrl, req, res, true);
  } catch {
    if (!res.headersSent) res.status(502).json({ error: 'YouTube Music proxy failed.' });
  }
});

app.get('/api/music/artwork', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
  const safeUrl = validateAllowedMediaUrl(rawUrl);
  if (!safeUrl) {
    res.status(400).json({ error: 'Invalid or disallowed artwork URL.' });
    return;
  }
  try {
    await streamRemoteMedia(safeUrl, req, res, false);
  } catch {
    if (!res.headersSent) res.status(502).end();
  }
});

// ============================================================================
// 2. AI ACCESS TOTP GATE & GEMINI ROUTES (/api/ai/*)
// ============================================================================

app.get('/api/ai/status', (req, res) => {
  const { configuredViaEnv } = getActiveTotpSecret();
  const session = verifyAiSessionToken(req.cookies?.[AI_COOKIE_NAME]);
  res.json({
    unlocked: session.valid,
    configuredViaEnv,
    needsSetup: isSetupNeeded(),
    expiresAt: session.expiresAt,
  });
});

app.get('/api/ai/setup', async (_req, res) => {
  const setup = await getOrCreateSetupEnrollment();
  if (!setup) {
    res.status(409).json({
      error: 'Authenticator secret is already configured.',
    });
    return;
  }
  res.json(setup);
});

app.post('/api/ai/unlock', verifySameOriginOrHeader, (req, res) => {
  const ip = req.ip || 'unknown';
  const rate = checkUnlockRateLimit(ip);
  if (!rate.allowed) {
    res.status(429).json({
      error: `Too many verification attempts. Try again in ${rate.retryAfterSec}s.`,
    });
    return;
  }

  const code = typeof req.body?.code === 'string' ? req.body.code : '';
  const result = verifyAndUnlockTotp(code);
  if (!result.valid) {
    res.status(401).json({ error: result.reason || 'Invalid Authenticator code.' });
    return;
  }

  resetUnlockRateLimit(ip);
  const { token, expiresAt } = signAiSessionToken();
  setAiSessionCookie(req, res, token);

  const { configuredViaEnv } = getActiveTotpSecret();
  res.json({
    unlocked: true,
    configuredViaEnv,
    needsSetup: false,
    expiresAt,
  });
});

app.post('/api/ai/lock', verifySameOriginOrHeader, (req, res) => {
  clearAiSessionCookie(req, res);
  const { configuredViaEnv } = getActiveTotpSecret();
  res.json({
    unlocked: false,
    configuredViaEnv,
    needsSetup: isSetupNeeded(),
  });
});

app.post('/api/ai/discover', verifySameOriginOrHeader, requireAiAccess, async (req, res) => {
  const language = typeof req.body?.language === 'string' ? req.body.language : 'Tamil';
  const mood = typeof req.body?.mood === 'string' ? req.body.mood : 'Late Night Chill';
  const recentTracks = Array.isArray(req.body?.recentTracks)
    ? req.body.recentTracks
        .filter(
          (t: unknown): t is { title: string; artist: string } =>
            Boolean(t && typeof (t as { title?: unknown }).title === 'string')
        )
        .slice(0, 8)
    : [];

  try {
    const discovery = await generateAiMusicDiscovery({ language, mood, recentTracks });
    res.json(discovery);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'AI Discovery request failed.',
    });
  }
});

// ============================================================================
// 3. DESKTOP-ONLY COMPANION ROUTES (/api/subtitles/* & AI Auto-Subtitles)
//    Used exclusively by the Windows 10/11 Tauri v2 + libmpv desktop client.
// ============================================================================

app.get('/api/subtitles/search', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.slice(0, 140) : '';
  const lang = typeof req.query.lang === 'string' ? req.query.lang.slice(0, 10) : 'en';
  if (!query.trim()) {
    res.status(400).json({ error: 'Missing media query.' });
    return;
  }
  const apiKey = process.env.OPENSUBTITLES_API_KEY?.trim();
  if (!apiKey) {
    res.json({
      results: [],
      message: 'Configure OPENSUBTITLES_API_KEY on the gateway to search online subtitles.',
    });
    return;
  }
  try {
    const upstream = await fetch(
      `https://api.opensubtitles.com/api/v1/subtitles?query=${encodeURIComponent(
        query
      )}&languages=${encodeURIComponent(lang)}`,
      {
        headers: {
          'Api-Key': apiKey,
          'User-Agent': 'MICA Desktop v1.0',
        },
      }
    );
    const data = await upstream.json();
    res.status(upstream.status).json(data);
  } catch {
    res.status(502).json({ error: 'Online subtitle provider unavailable.' });
  }
});

app.post('/api/ai/subtitles/translate', verifySameOriginOrHeader, requireAiAccess, async (req, res) => {
  const srtContent = typeof req.body?.srtContent === 'string' ? req.body.srtContent : '';
  const targetLanguage =
    typeof req.body?.targetLanguage === 'string' ? req.body.targetLanguage : 'English';
  if (!srtContent.trim()) {
    res.status(400).json({ error: 'Missing SRT subtitle payload.' });
    return;
  }
  try {
    const translated = await translateSubtitlesWithGemini({ srtContent, targetLanguage });
    res.json({ translated });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Subtitle translation failed.',
    });
  }
});

app.post('/api/ai/subtitles/transcribe', verifySameOriginOrHeader, requireAiAccess, async (req, res) => {
  const base64Audio = typeof req.body?.base64Audio === 'string' ? req.body.base64Audio : '';
  const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/mp3';
  if (!base64Audio) {
    res.status(400).json({ error: 'Missing audio payload.' });
    return;
  }
  try {
    const transcript = await transcribeAudioChunkWithGemini({ base64Audio, mimeType });
    res.json({ transcript });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Audio transcription failed.',
    });
  }
});

// ============================================================================
// 4. VITE DEV MIDDLEWARE / STATIC PROD SERVING + WEBSOCKET JAM SYNC
// ============================================================================

async function startServer() {
  const httpServer = http.createServer(app);
  attachJamSyncServer(httpServer);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MICA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MICA server:', err);
  process.exit(1);
});
