import React, { useState } from 'react';
import { Check, KeyRound, Lock, Monitor, Palette, QrCode, ShieldCheck, Unlock } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import type { AiSetupPayload, MicaThemeId } from '../shared/types';
import { PWAInstallButton } from '../components/PWAInstallButton';

const MICA_THEMES: Array<{
  id: MicaThemeId;
  name: string;
  description: string;
  canvas: string;
  surface: string;
  accent: string;
}> = [
  {
    id: 'dark-liquid-glass',
    name: 'Dark Liquid Glass',
    description: 'Deep #03060C canvas with frosted slate glass & #38BDF8 accent',
    canvas: '#03060C',
    surface: '#111B2E',
    accent: '#38BDF8',
  },
  {
    id: 'dark',
    name: 'Dark',
    description: 'Matte #070A0F obsidian canvas with crisp #00A8FF accent',
    canvas: '#070A0F',
    surface: '#121822',
    accent: '#00A8FF',
  },
  {
    id: 'white-liquid-glass',
    name: 'White Liquid Glass',
    description: 'Luminous #F4F8FF canvas with frosted porcelain & #0284C7 accent',
    canvas: '#F4F8FF',
    surface: '#FFFFFF',
    accent: '#0284C7',
  },
  {
    id: 'light',
    name: 'Light',
    description: 'Clean #F3F6FA architectural light surface with #0284C7 accent',
    canvas: '#F3F6FA',
    surface: '#FFFFFF',
    accent: '#0284C7',
  },
];

export const SettingsView: React.FC = () => {
  const { theme, setTheme, aiStatus, unlockAi, lockAi, notify } = useMica();

  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setupData, setSetupData] = useState<AiSetupPayload | null>(null);
  const [loadingSetup, setLoadingSetup] = useState(false);

  const handleLoadSetup = async () => {
    setLoadingSetup(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/setup', { credentials: 'include' });
      const data = (await res.json()) as AiSetupPayload & { error?: string };
      if (!res.ok) {
        setError(data.error || 'Authenticator setup is already configured.');
      } else {
        setSetupData(data);
      }
    } catch {
      setError('Unable to reach server for Authenticator setup.');
    } finally {
      setLoadingSetup(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.replace(/\s+/g, '');
    if (cleaned.length !== 6 && cleaned.length !== 8) {
      setError('Enter a 6-digit or 8-digit Authenticator code.');
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await unlockAi(cleaned);
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error || 'Verification failed.');
    } else {
      setCode('');
      setSetupData(null);
    }
  };

  return (
    <div className="space-y-8 pb-10 max-w-4xl">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold text-[var(--mica-text)]">Settings</h1>
        <p className="text-xs text-[var(--mica-text-secondary)]">
          Customize MICA appearance, install the PWA, and manage Authenticator-gated Cloud AI Access
        </p>
      </div>

      {/* 1. AI Access (Server-Side RFC 6238 TOTP Gate) */}
      <section className="rounded-2xl mica-surface p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {aiStatus.unlocked ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
              ) : (
                <Lock className="w-4 h-4 text-[var(--mica-accent)]" />
              )}
              <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
                AI Access (Authenticator TOTP Gate)
              </h2>
            </div>
            <p className="text-xs text-[var(--mica-text-secondary)]">
              Status: {aiStatus.unlocked ? 'Unlocked' : 'Locked'} ·{' '}
              {aiStatus.configuredViaEnv
                ? 'Enforced by server MICA_AI_TOTP_SECRET'
                : aiStatus.needsSetup
                  ? 'First-run preview enrollment available'
                  : 'Verified via preview Authenticator enrollment'}
            </p>
          </div>

          {aiStatus.unlocked ? (
            <button
              type="button"
              onClick={() => void lockAi()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--mica-border-strong)] text-xs font-semibold text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Lock AI Access
            </button>
          ) : null}
        </div>

        {!aiStatus.unlocked ? (
          <div className="space-y-5">
            {/* One-time preview enrollment when MICA_AI_TOTP_SECRET is unset */}
            {aiStatus.needsSetup ? (
              <div className="rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] p-4 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-sm font-medium text-[var(--mica-text)]">
                      One-Time Authenticator Enrollment
                    </div>
                    <p className="text-xs text-[var(--mica-text-secondary)]">
                      No production <span className="font-mono">MICA_AI_TOTP_SECRET</span> is set
                      yet. Scan a one-time QR code in Google Authenticator, Authy, or 1Password to
                      test AI Discovery now. Setting <span className="font-mono">MICA_AI_TOTP_SECRET</span>{' '}
                      on deploy automatically takes over.
                    </p>
                  </div>
                  {!setupData ? (
                    <button
                      type="button"
                      disabled={loadingSetup}
                      onClick={() => void handleLoadSetup()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <QrCode className="w-4 h-4" />
                      {loadingSetup ? 'Generating…' : 'Show Setup QR'}
                    </button>
                  ) : null}
                </div>

                {setupData ? (
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 pt-2 border-t border-[var(--mica-border)]">
                    <img
                      src={setupData.qrDataUrl}
                      alt="Authenticator TOTP QR code"
                      className="w-40 h-40 rounded-xl bg-white p-2 shrink-0"
                    />
                    <div className="space-y-2.5 min-w-0">
                      <div className="text-xs font-medium text-[var(--mica-text)]">
                        Scan with any RFC 6238 Authenticator app
                      </div>
                      <div className="text-xs text-[var(--mica-text-secondary)]">
                        Manual Base32 setup key:
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <code className="font-tabular text-xs px-3 py-1.5 rounded-lg bg-[var(--mica-surface)] border border-[var(--mica-border)] text-[var(--mica-accent)] break-all">
                          {setupData.secret}
                        </code>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(setupData.secret);
                            notify('Copied setup key.');
                          }}
                          className="text-xs text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] underline cursor-pointer"
                        >
                          Copy key
                        </button>
                      </div>
                      <p className="text-xs text-[var(--mica-text-muted)]">
                        Enter the generated 6- or 8-digit code below to complete enrollment and
                        unlock AI Discovery.
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Verification Code Form (RFC 6238 6- or 8-digit, ±2 step tolerance) */}
            <form onSubmit={handleUnlockSubmit} className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--mica-text-secondary)]">
                  Authenticator Verification Code (6 or 8 digits)
                </span>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1 max-w-xs">
                    <KeyRound className="w-4 h-4 text-[var(--mica-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={code}
                      onChange={(e) =>
                        setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))
                      }
                      placeholder="000000"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] font-tabular text-base tracking-[0.25em] text-[var(--mica-text)] focus:outline-none focus:border-[var(--mica-accent)]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || (code.length !== 6 && code.length !== 8)}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-sm font-semibold hover:bg-[var(--mica-accent-hover)] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Unlock className="w-4 h-4" />
                    {submitting ? 'Verifying…' : 'Unlock AI Access'}
                  </button>
                </div>
              </label>

              {error ? <p className="text-xs text-rose-400">{error}</p> : null}
              <p className="text-xs text-[var(--mica-text-muted)]">
                Verified strictly on the server using RFC 6238 TOTP with ±2 time-step skew
                tolerance and HttpOnly session cookies.
              </p>
            </form>
          </div>
        ) : (
          <div className="text-sm text-[var(--mica-text-secondary)]">
            AI Discovery is unlocked via a server-signed HttpOnly session cookie
            {aiStatus.expiresAt
              ? ` until ${new Date(aiStatus.expiresAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : ''}
            . You can lock it again at any time.
          </div>
        )}
      </section>

      {/* 2. Four Signature MICA Themes */}
      <section className="rounded-2xl mica-surface p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-[var(--mica-accent)]" />
          <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
            Signature MICA Themes
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {MICA_THEMES.map((item) => {
            const active = theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTheme(item.id)}
                className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                  active
                    ? 'border-[var(--mica-accent)] bg-[var(--mica-accent-soft)]'
                    : 'border-[var(--mica-border)] bg-[var(--mica-canvas)] hover:border-[var(--mica-border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-3 mb-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-5 h-5 rounded-full border border-white/20"
                      style={{ backgroundColor: item.canvas }}
                    />
                    <span
                      className="w-5 h-5 rounded-full border border-white/20 -ml-2"
                      style={{ backgroundColor: item.surface }}
                    />
                    <span
                      className="w-5 h-5 rounded-full -ml-2"
                      style={{ backgroundColor: item.accent }}
                    />
                  </div>
                  {active ? <Check className="w-4 h-4 text-[var(--mica-accent)]" /> : null}
                </div>
                <div className="font-display text-sm font-semibold text-[var(--mica-text)]">
                  {item.name}
                </div>
                <div className="text-xs text-[var(--mica-text-secondary)] mt-0.5 leading-relaxed">
                  {item.description}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Installable PWA & Platform Profile */}
      <section className="rounded-2xl mica-surface p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Monitor className="w-4 h-4 text-[var(--mica-accent)]" />
          <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
            App Installation & Platform
          </h2>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-medium text-[var(--mica-text)]">
              MICA Web App (Streaming-Only PWA)
            </div>
            <p className="text-xs text-[var(--mica-text-secondary)]">
              Install MICA to your home screen or desktop dock for standalone fullscreen playback
              and offline library access. Native local video cinema runs exclusively on the Windows
              10/11 Tauri v2 desktop build.
            </p>
          </div>
          <PWAInstallButton />
        </div>
      </section>
    </div>
  );
};
