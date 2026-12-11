import crypto from 'node:crypto';
import QRCode from 'qrcode';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// Runtime-enrolled secret used ONLY when process.env.MICA_AI_TOTP_SECRET is unset in preview.
// Once MICA_AI_TOTP_SECRET is configured in environment secrets, it always overrides this.
let runtimeClaimedSecret: string | null = null;
let runtimePendingSecret: string | null = null;

// Ephemeral HMAC signing secret (falls back to cryptographically random 32 bytes in memory).
const SESSION_SIGNING_KEY =
  process.env.MICA_SESSION_SECRET && process.env.MICA_SESSION_SECRET.trim().length >= 16
    ? process.env.MICA_SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const AI_SESSION_COOKIE = 'mica_ai_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

// Per-IP rate limiter for TOTP unlock attempts
const unlockAttempts = new Map<string, { count: number; resetAt: number }>();

type TotpAlgorithm = 'sha1' | 'sha256' | 'sha512';

interface ParsedOtpConfig {
  secretBase32: string;
  algorithm?: TotpAlgorithm;
  digits?: 6 | 8;
  periodSeconds: number;
}

export function checkUnlockRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const existing = unlockAttempts.get(ip);
  if (!existing || existing.resetAt < now) {
    unlockAttempts.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return { allowed: true };
  }
  if (existing.count >= 12) {
    return { allowed: false, retryAfterSec: Math.ceil((existing.resetAt - now) / 1000) };
  }
  existing.count += 1;
  return { allowed: true };
}

export function resetUnlockRateLimit(ip: string): void {
  unlockAttempts.delete(ip);
}

/**
 * Mirrors MICA Android AiAccessGate.kt: accepts either raw Base32 secrets OR full
 * `otpauth://totp/...` URIs (supporting SHA1, SHA256, SHA512, 6/8 digits, custom period).
 */
function parseOtpSecretInput(rawInput: string): ParsedOtpConfig | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (trimmed.toLowerCase().startsWith('otpauth://')) {
    try {
      const parsed = new URL(trimmed);
      const secretRaw = parsed.searchParams.get('secret') || '';
      const cleaned = secretRaw.toUpperCase().replace(/[^A-Z2-7]/g, '');
      if (cleaned.length < 16) return null;
      const algParam = parsed.searchParams.get('algorithm')?.toLowerCase();
      const algorithm: TotpAlgorithm | undefined =
        algParam === 'sha256' ? 'sha256' : algParam === 'sha512' ? 'sha512' : algParam === 'sha1' ? 'sha1' : undefined;
      const digitsParam = Number(parsed.searchParams.get('digits'));
      const digits: 6 | 8 | undefined = digitsParam === 8 ? 8 : digitsParam === 6 ? 6 : undefined;
      const periodParam = Number(parsed.searchParams.get('period'));
      const periodSeconds = Number.isFinite(periodParam) && periodParam >= 10 && periodParam <= 120 ? periodParam : 30;
      return { secretBase32: cleaned, algorithm, digits, periodSeconds };
    } catch {
      return null;
    }
  }

  const cleaned = trimmed.toUpperCase().replace(/[^A-Z2-7]/g, '');
  if (cleaned.length < 16) return null;
  return { secretBase32: cleaned, periodSeconds: 30 };
}

export function getEnvTotpConfig(): ParsedOtpConfig | null {
  const raw = process.env.MICA_AI_TOTP_SECRET?.trim();
  if (!raw) return null;
  return parseOtpSecretInput(raw);
}

export function getActiveTotpConfig(): { config: ParsedOtpConfig | null; configuredViaEnv: boolean } {
  const envCfg = getEnvTotpConfig();
  if (envCfg) {
    return { config: envCfg, configuredViaEnv: true };
  }
  if (runtimeClaimedSecret) {
    return {
      config: { secretBase32: runtimeClaimedSecret, periodSeconds: 30 },
      configuredViaEnv: false,
    };
  }
  return { config: null, configuredViaEnv: false };
}

export function getActiveTotpSecret(): { secret: string | null; configuredViaEnv: boolean } {
  const active = getActiveTotpConfig();
  return {
    secret: active.config?.secretBase32 ?? null,
    configuredViaEnv: active.configuredViaEnv,
  };
}

export function isSetupNeeded(): boolean {
  const { config } = getActiveTotpConfig();
  return !config;
}

export function generateBase32Secret(byteLength = 20): string {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/=+$/g, '').replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateHotp(
  secretBuffer: Buffer,
  counter: number,
  digits: 6 | 8,
  algorithm: TotpAlgorithm
): string {
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac(algorithm, secretBuffer).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const modulo = digits === 8 ? 100000000 : 1000000;
  return String(binary % modulo).padStart(digits, '0');
}

/**
 * RFC 6238 TOTP verification mirrored from MICA Android AiAccessGate.kt:
 * supports HMAC-SHA1/SHA256/SHA512, 6- or 8-digit codes, and +-2 step skew tolerance.
 */
export function verifyTotpCode(
  codeRaw: string,
  config: ParsedOtpConfig,
  windowSteps = 2
): boolean {
  const cleaned = codeRaw.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned) && !/^\d{8}$/.test(cleaned)) {
    return false;
  }
  const digits: 6 | 8 = cleaned.length === 8 ? 8 : 6;
  if (config.digits && config.digits !== digits) {
    return false;
  }

  const secretBuffer = decodeBase32(config.secretBase32);
  if (secretBuffer.length < 10) return false;

  const algorithms: TotpAlgorithm[] = config.algorithm
    ? [config.algorithm]
    : ['sha1', 'sha256', 'sha512'];
  const currentStep = Math.floor(Date.now() / 1000 / config.periodSeconds);
  const providedBuf = Buffer.from(cleaned, 'utf8');

  for (const alg of algorithms) {
    for (let offset = -windowSteps; offset <= windowSteps; offset++) {
      const candidate = generateHotp(secretBuffer, currentStep + offset, digits, alg);
      const candidateBuf = Buffer.from(candidate, 'utf8');
      if (
        candidateBuf.length === providedBuf.length &&
        crypto.timingSafeEqual(candidateBuf, providedBuf)
      ) {
        return true;
      }
    }
  }
  return false;
}

export async function getOrCreateSetupEnrollment(): Promise<{
  secret: string;
  otpauthUrl: string;
  qrDataUrl: string;
} | null> {
  if (!isSetupNeeded()) {
    return null;
  }
  if (!runtimePendingSecret) {
    runtimePendingSecret = generateBase32Secret(20);
  }
  const issuer = 'MICA';
  const label = encodeURIComponent(`${issuer}:AI Access`);
  const otpauthUrl = `otpauth://totp/${label}?secret=${runtimePendingSecret}&issuer=${encodeURIComponent(
    issuer
  )}&algorithm=SHA1&digits=6&period=30`;
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, {
    width: 220,
    margin: 2,
    color: { dark: '#03060C', light: '#FFFFFF' },
  });
  return {
    secret: runtimePendingSecret,
    otpauthUrl,
    qrDataUrl,
  };
}

export function verifyAndUnlockTotp(code: string): { valid: boolean; reason?: string } {
  const active = getActiveTotpConfig();
  if (active.config) {
    const ok = verifyTotpCode(code, active.config, 2);
    return ok ? { valid: true } : { valid: false, reason: 'Invalid or expired Authenticator code.' };
  }

  if (!runtimePendingSecret) {
    return { valid: false, reason: 'Start Authenticator setup first to generate your QR code.' };
  }
  const ok = verifyTotpCode(code, { secretBase32: runtimePendingSecret, periodSeconds: 30 }, 2);
  if (!ok) {
    return { valid: false, reason: 'Code did not match your Authenticator enrollment.' };
  }
  runtimeClaimedSecret = runtimePendingSecret;
  runtimePendingSecret = null;
  return { valid: true };
}

export function signAiSessionToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({
      scope: 'mica:ai',
      iat: Date.now(),
      exp: expiresAt,
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

export function verifyAiSessionToken(
  token: string | undefined
): { valid: boolean; expiresAt?: number } {
  if (!token || typeof token !== 'string') return { valid: false };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false };
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      scope?: string;
      exp?: number;
    };
    if (parsed.scope !== 'mica:ai' || !parsed.exp || parsed.exp < Date.now()) {
      return { valid: false };
    }
    return { valid: true, expiresAt: parsed.exp };
  } catch {
    return { valid: false };
  }
}

export const AI_COOKIE_NAME = AI_SESSION_COOKIE;
export const AI_SESSION_MAX_AGE_MS = SESSION_TTL_MS;
