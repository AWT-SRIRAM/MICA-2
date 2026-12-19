/**
 * Shared SRM Subtitle Engine Gradio API client for Mica PC.
 * Uses `sdk: gradio` built-in endpoints (`/gradio_api/upload`, `/gradio_api/call/...`)
 * with client-extracted audio only (never sends stream URLs to Hugging Face).
 */

export const DEFAULT_MICA_CLOUD_URL = 'https://sriiiii7777-srm-online-bot.hf.space';

const PREF_CLOUD_URL = 'mica_cloud_url';
const PREF_HF_TOKEN = 'mica_hf_token';
const PREF_API_TOKEN = 'mica_api_token';

export interface CloudSubtitleConfig {
  baseUrl: string;
  hfToken: string;
  apiToken: string;
}

export function loadCloudSubtitleConfig(): CloudSubtitleConfig {
  try {
    return {
      baseUrl: (localStorage.getItem(PREF_CLOUD_URL) || '').trim() || DEFAULT_MICA_CLOUD_URL,
      hfToken: (localStorage.getItem(PREF_HF_TOKEN) || '').trim(),
      apiToken: (localStorage.getItem(PREF_API_TOKEN) || '').trim(),
    };
  } catch {
    return { baseUrl: DEFAULT_MICA_CLOUD_URL, hfToken: '', apiToken: '' };
  }
}

export function saveCloudSubtitleConfig(cfg: Partial<CloudSubtitleConfig>): void {
  try {
    if (cfg.baseUrl !== undefined) {
      localStorage.setItem(PREF_CLOUD_URL, cfg.baseUrl.trim() || DEFAULT_MICA_CLOUD_URL);
    }
    if (cfg.hfToken !== undefined) {
      localStorage.setItem(PREF_HF_TOKEN, cfg.hfToken.trim());
    }
    if (cfg.apiToken !== undefined) {
      localStorage.setItem(PREF_API_TOKEN, cfg.apiToken.trim());
    }
  } catch {
    // ignore storage errors
  }
}

export interface CloudSubtitleOptions {
  baseUrl?: string;
  apiToken?: string;
  hfToken?: string;
  audioSha256?: string;
  outputFormat?: 'ass' | 'vtt';
  genre?: string;
  shotCuts?: number[];
  timeoutMs?: number;
  onStatus?: (status: 'checking-cache' | 'uploading' | 'processing' | 'done') => void;
}

function authHeaders(opts: CloudSubtitleOptions): Record<string, string> {
  const headers: Record<string, string> = {};
  if (opts.hfToken?.trim()) {
    headers['Authorization'] = `Bearer ${opts.hfToken.trim()}`;
  }
  if (opts.apiToken?.trim()) {
    headers['X-Mica-Key'] = opts.apiToken.trim();
  }
  return headers;
}

async function fetchWithWakeRetry(
  url: string,
  init: RequestInit,
  retries = 1
): Promise<Response> {
  const res = await fetch(url, init);
  if ((res.status === 503 || res.status === 504) && retries > 0) {
    await new Promise((r) => setTimeout(r, 6000));
    return fetchWithWakeRetry(url, init, retries - 1);
  }
  return res;
}

async function callGradioSse(
  base: string,
  apiName: string,
  data: unknown[],
  opts: CloudSubtitleOptions
): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 120_000;
  const startRes = await fetchWithWakeRetry(`${base}/gradio_api/call/${apiName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(opts),
    },
    body: JSON.stringify({ data }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!startRes.ok) {
    throw new Error(`Gradio ${apiName} start failed (HTTP ${startRes.status})`);
  }
  const { event_id } = (await startRes.json()) as { event_id?: string };
  if (!event_id) {
    throw new Error(`Gradio ${apiName} did not return event_id`);
  }

  const sseRes = await fetchWithWakeRetry(
    `${base}/gradio_api/call/${apiName}/${encodeURIComponent(event_id)}`,
    {
      method: 'GET',
      headers: authHeaders(opts),
      signal: AbortSignal.timeout(timeoutMs),
    }
  );
  if (!sseRes.ok) {
    throw new Error(`Gradio ${apiName} SSE failed (HTTP ${sseRes.status})`);
  }
  const rawSse = await sseRes.text();
  let lastEvent = '';
  for (const line of rawSse.split(/\r?\n/)) {
    if (line.startsWith('event:')) {
      lastEvent = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      const payload = line.slice(5).trim();
      if (lastEvent === 'error') {
        throw new Error(payload || `Gradio ${apiName} error`);
      }
      if (lastEvent === 'complete') {
        const parsed = JSON.parse(payload) as unknown[];
        const first = parsed?.[0];
        if (typeof first === 'string') return first;
        return JSON.stringify(first ?? '');
      }
    }
  }
  throw new Error(`Gradio ${apiName} stream ended without complete event`);
}

export async function checkCloudSubtitleCache(
  audioSha256: string,
  opts: CloudSubtitleOptions = {}
): Promise<string | null> {
  const base = (opts.baseUrl || DEFAULT_MICA_CLOUD_URL).replace(/\/+$/, '');
  const fmt = opts.outputFormat || 'ass';
  try {
    const raw = await callGradioSse(base, 'mica_cache_check', [audioSha256, fmt], opts);
    const parsed = JSON.parse(raw) as { hit?: boolean; subtitle?: string | null };
    return parsed.hit && parsed.subtitle ? parsed.subtitle : null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/unauthorized|http 401|http 403/i.test(msg)) {
      throw err;
    }
    return null;
  }
}

export async function transcribeAudioViaCloud(
  audioBlob: Blob,
  filename: string,
  opts: CloudSubtitleOptions = {}
): Promise<string> {
  const base = (opts.baseUrl || DEFAULT_MICA_CLOUD_URL).replace(/\/+$/, '');
  const fmt = opts.outputFormat ?? 'ass';

  if (opts.audioSha256) {
    opts.onStatus?.('checking-cache');
    const cached = await checkCloudSubtitleCache(opts.audioSha256, opts);
    if (cached) {
      opts.onStatus?.('done');
      return cached;
    }
  }

  opts.onStatus?.('uploading');
  const form = new FormData();
  const safeAudioName = filename.replace(/\.[^.]+$/, '') + '.flac';
  form.append('files', audioBlob, safeAudioName);

  const uploadRes = await fetchWithWakeRetry(`${base}/gradio_api/upload`, {
    method: 'POST',
    headers: authHeaders(opts),
    body: form,
    signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
  });
  if (!uploadRes.ok) {
    throw new Error(`Gradio audio upload failed (HTTP ${uploadRes.status})`);
  }
  const uploadedPaths = (await uploadRes.json()) as string[];
  const serverPath = uploadedPaths?.[0];
  if (!serverPath) {
    throw new Error('Gradio upload did not return server file path');
  }

  opts.onStatus?.('processing');
  const fileData = { path: serverPath, orig_name: safeAudioName, meta: { _type: 'gradio.FileData' } };
  const subtitle = await callGradioSse(
    base,
    'mica_transcribe',
    [
      fileData,
      filename,
      JSON.stringify(opts.shotCuts ?? []),
      opts.genre ?? 'anime',
      fmt,
    ],
    opts
  );
  opts.onStatus?.('done');
  if (!subtitle || !subtitle.trim()) {
    throw new Error('SRM Cloud returned an empty subtitle payload.');
  }
  return subtitle;
}
