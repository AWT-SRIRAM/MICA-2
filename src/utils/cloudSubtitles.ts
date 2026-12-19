/**
 * Shared SRM Subtitle Engine API client for Mica PC.
 * Calls the Hugging Face Space FastAPI router (`/api/v1/...`) so no ASR/Gemini keys live in the client.
 */

export const DEFAULT_MICA_CLOUD_URL = 'https://sriiiii7777-srm-online-bot.hf.space';

export interface CloudJobStatus {
  status: 'queued' | 'processing' | 'done' | 'failed';
  format?: 'ass' | 'vtt';
  sha256?: string;
  subtitle?: string;
  error?: string;
}

export interface CloudSubtitleOptions {
  baseUrl?: string;
  apiToken?: string;
  outputFormat?: 'ass' | 'vtt';
  genre?: string;
  shotCuts?: number[];
  pollIntervalMs?: number;
  timeoutMs?: number;
  onStatus?: (status: CloudJobStatus['status']) => void;
}

function authHeaders(apiToken?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (apiToken?.trim()) {
    headers['X-Mica-Key'] = apiToken.trim();
  }
  return headers;
}

export async function checkCloudSubtitleCache(
  audioSha256: string,
  opts: CloudSubtitleOptions = {}
): Promise<string | null> {
  const base = (opts.baseUrl || DEFAULT_MICA_CLOUD_URL).replace(/\/+$/, '');
  const fmt = opts.outputFormat || 'ass';
  const res = await fetch(
    `${base}/api/v1/cache/${encodeURIComponent(audioSha256)}?output_format=${fmt}`,
    { headers: authHeaders(opts.apiToken) }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { hit?: boolean; subtitle?: string | null };
  return data.hit && data.subtitle ? data.subtitle : null;
}

export async function pollCloudSubtitleJob(
  jobId: string,
  opts: CloudSubtitleOptions = {}
): Promise<string> {
  const base = (opts.baseUrl || DEFAULT_MICA_CLOUD_URL).replace(/\/+$/, '');
  const intervalMs = opts.pollIntervalMs ?? 2000;
  const timeoutMs = opts.timeoutMs ?? 240_000;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const res = await fetch(`${base}/api/v1/jobs/${encodeURIComponent(jobId)}`, {
      headers: authHeaders(opts.apiToken),
    });
    if (!res.ok) {
      throw new Error(`Cloud subtitle poll failed (HTTP ${res.status})`);
    }
    const data = (await res.json()) as CloudJobStatus;
    opts.onStatus?.(data.status);
    if (data.status === 'done' && data.subtitle) {
      return data.subtitle;
    }
    if (data.status === 'failed') {
      throw new Error(data.error || 'Cloud subtitle job failed');
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error('Cloud subtitle job timed out');
}

export async function transcribeAudioViaCloud(
  audioBlob: Blob,
  filename: string,
  opts: CloudSubtitleOptions = {}
): Promise<string> {
  const base = (opts.baseUrl || DEFAULT_MICA_CLOUD_URL).replace(/\/+$/, '');
  const form = new FormData();
  form.append('audio', audioBlob, filename.replace(/\.[^.]+$/, '') + '.flac');
  form.append('filename', filename);
  form.append('shot_cuts_json', JSON.stringify(opts.shotCuts ?? []));
  form.append('genre', opts.genre ?? 'anime');
  form.append('output_format', opts.outputFormat ?? 'ass');

  const res = await fetch(`${base}/api/v1/jobs/audio`, {
    method: 'POST',
    headers: authHeaders(opts.apiToken),
    body: form,
  });
  if (!res.ok) {
    throw new Error(`Cloud subtitle upload failed (HTTP ${res.status})`);
  }
  const { job_id } = (await res.json()) as { job_id: string };
  if (!job_id) throw new Error('Cloud subtitle server did not return job_id');
  return pollCloudSubtitleJob(job_id, opts);
}

export async function transcribeStreamUrlViaCloud(
  streamUrl: string,
  filename: string,
  streamHeaders: Record<string, string> = {},
  opts: CloudSubtitleOptions = {}
): Promise<string> {
  const base = (opts.baseUrl || DEFAULT_MICA_CLOUD_URL).replace(/\/+$/, '');
  const res = await fetch(`${base}/api/v1/jobs/url`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(opts.apiToken),
    },
    body: JSON.stringify({
      stream_url: streamUrl,
      filename,
      headers: streamHeaders,
      shot_cuts: opts.shotCuts ?? [],
      genre: opts.genre ?? 'anime',
      output_format: opts.outputFormat ?? 'ass',
    }),
  });
  if (!res.ok) {
    throw new Error(`Cloud stream subtitle request failed (HTTP ${res.status})`);
  }
  const { job_id } = (await res.json()) as { job_id: string };
  if (!job_id) throw new Error('Cloud subtitle server did not return job_id');
  return pollCloudSubtitleJob(job_id, opts);
}
