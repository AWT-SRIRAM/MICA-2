import React, { useEffect, useRef, useState } from 'react';

declare const __MICA_VERSION__: string;
import { ChevronDown, Cpu, Download, KeyRound, Lock, Palette, RefreshCw, Unlock, Upload } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import { platformAdapter } from '../platform/adapter';
import type { AudioSourceMode, MicaThemeId } from '../shared/types';
import { CreatorCrest } from '../components/CreatorCrest';
import { dismissMobileKeypad } from '../utils/keypad';
import {
  deriveSyncUsernameFromEmail,
  getStoredGoogleUser,
  isGoogleAuthConfigured,
  signInWithGooglePopup,
  signOutGoogle,
  type GoogleUserProfile,
} from '../auth/googleAuth';

interface MicaEnginesStatus {
  mpv: { active: boolean; hwdec: string; lib_path: string };
  vlc: { active: boolean; bundled: boolean; version: string; hwdec: string };
  shield: { engine: string; rules_count: number; blocked_count: number };
  audio: { engine: string; eq_bands: number; radio: string };
  database: { engine: string; video_count: number; db_ready: boolean };
}

const MICA_THEMES: Array<{
  id: MicaThemeId;
  name: string;
  canvas: string;
  surface: string;
  accent: string;
}> = [
  {
    id: 'rose',
    name: 'MICA Rose (Default)',
    canvas: '#0C0609',
    surface: '#1B0E15',
    accent: '#F43F5E',
  },
  {
    id: 'dark-liquid-glass',
    name: 'Dark Liquid Glass',
    canvas: '#03060C',
    surface: '#111B2E',
    accent: '#38BDF8',
  },
  {
    id: 'dark',
    name: 'Dark',
    canvas: '#070A0F',
    surface: '#121822',
    accent: '#00A8FF',
  },
  {
    id: 'white-liquid-glass',
    name: 'Liquid Glass (iOS)',
    canvas: '#EDF2F9',
    surface: '#FFFFFF',
    accent: '#007AFF',
  },
  {
    id: 'light',
    name: 'Light',
    canvas: '#F3F6FA',
    surface: '#FFFFFF',
    accent: '#0284C7',
  },
];

export const SettingsView: React.FC = () => {
  const {
    theme,
    setTheme,
    normalizationMode,
    setNormalizationMode,
    audioSourceMode,
    setAudioSourceMode,
    exportLibraryBackup,
    importLibraryBackup,
    syncUsername,
    syncBusy,
    syncStatusText,
    linkSyncUsername,
    unlinkSyncUsername,
    syncLibraryNow,
    notify,
  } = useMica();
  const [syncInput, setSyncInput] = useState(syncUsername);
  const [syncOpen, setSyncOpen] = useState(() => !syncUsername);
  const [langOpen, setLangOpen] = useState(false);
  const [favAudioLangs, setFavAudioLangs] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('mica:fav-audio-langs');
      return raw ? (JSON.parse(raw) as string[]) : ['ta', 'en'];
    } catch {
      return ['ta', 'en'];
    }
  });
  const [favSubLangs, setFavSubLangs] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('mica:fav-sub-langs');
      return raw ? (JSON.parse(raw) as string[]) : ['en', 'ta'];
    } catch {
      return ['en', 'ta'];
    }
  });
  const toggleFavLang = (kind: 'audio' | 'sub', code: string) => {
    const setter = kind === 'audio' ? setFavAudioLangs : setFavSubLangs;
    const key = kind === 'audio' ? 'mica:fav-audio-langs' : 'mica:fav-sub-langs';
    setter((prev) => {
      const next = prev.includes(code)
        ? prev.length > 1
          ? prev.filter((c) => c !== code)
          : prev
        : [...prev, code];
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [googleUser, setGoogleUser] = useState<GoogleUserProfile | null>(() => getStoredGoogleUser());
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string>('');
  const googleConfigured = isGoogleAuthConfigured();

  const handleGoogleSignIn = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    setGoogleError('');
    try {
      const profile = await signInWithGooglePopup();
      setGoogleUser(profile);
      const targetSync = syncUsername || deriveSyncUsernameFromEmail(profile.email);
      void linkSyncUsername(targetSync);
      notify(`Signed in as ${profile.name}`, 'accent');
    } catch (err) {
      setGoogleError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setGoogleBusy(false);
    }
  };
  const [engines, setEngines] = useState<MicaEnginesStatus | null>(null);
  const [updateInfo, setUpdateInfo] = useState<{
    current_version: string;
    latest_version: string;
    has_update: boolean;
    download_url: string;
    asset_name: string;
  } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updatingApp, setUpdatingApp] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(0);

  useEffect(() => {
    if (!platformAdapter.isDesktop) return;
    void platformAdapter
      .invokeDesktop<MicaEnginesStatus>('get_mica_engines_status')
      .then((res) => setEngines(res))
      .catch(() => {});

    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<{ percent: number }>('update:progress', (ev) => {
          if (typeof ev.payload?.percent === 'number') {
            setUpdateProgress(ev.payload.percent);
          }
        })
      )
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      unlisten?.();
    };
  }, []);

  const handleCheckUpdate = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const res = await platformAdapter.invokeDesktop<{
        current_version: string;
        latest_version: string;
        has_update: boolean;
        download_url: string;
        asset_name: string;
      }>('app_check_update');
      setUpdateInfo(res);
      if (!res.has_update) {
        notify(`MICA v${res.current_version} is up to date.`, 'accent');
      }
    } catch {
      notify('Unable to check for updates.', 'error');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDownloadAndInstall = async () => {
    if (!updateInfo?.download_url || updatingApp) return;
    setUpdatingApp(true);
    setUpdateProgress(0);
    try {
      await platformAdapter.invokeDesktop('app_download_and_install_update', {
        downloadUrl: updateInfo.download_url,
        assetName: updateInfo.asset_name,
      });
    } catch {
      notify('Update download failed.', 'error');
      setUpdatingApp(false);
    }
  };

  const [videoQuality, setVideoQuality] = useState<string>(() => {
    try {
      return localStorage.getItem('mica:video-quality') || 'Auto HD';
    } catch {
      return 'Auto HD';
    }
  });
  const [backgroundPlay, setBackgroundPlay] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mica:shield-bg-play') !== 'false';
    } catch {
      return true;
    }
  });
  const [aiUnlocked, setAiUnlocked] = useState(false);
  const [aiCode, setAiCode] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/ai/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { unlocked?: boolean } | null) => {
        if (active && data && typeof data.unlocked === 'boolean') {
          setAiUnlocked(data.unlocked);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const currentThemeMeta = MICA_THEMES.find((t) => t.id === theme) || MICA_THEMES[0];

  const handleExportBackup = () => {
    const data = exportLibraryBackup();
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mica-library-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Exported Library backup.', 'accent');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await importLibraryBackup(text);
    e.target.value = '';
  };

  const handleAiUnlock = async (e?: React.FormEvent) => {
    e?.preventDefault();
    dismissMobileKeypad();
    const clean = aiCode.replace(/\D/g, '').slice(0, 6);
    if (clean.length !== 6) {
      notify('Enter 6-digit code', 'error');
      return;
    }
    setAiBusy(true);
    try {
      const res = await fetch('/api/ai/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: clean }),
      });
      const data = (await res.json().catch(() => ({}))) as { unlocked?: boolean; error?: string };
      if (res.ok && data.unlocked) {
        setAiUnlocked(true);
        setAiCode('');
        notify('AI Access unlocked.', 'accent');
      } else {
        notify(data.error || 'Invalid 6-digit code', 'error');
      }
    } catch {
      notify('Unable to reach gateway', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleAiLock = async () => {
    setAiBusy(true);
    try {
      await fetch('/api/ai/lock', { method: 'POST' });
      setAiUnlocked(false);
      notify('AI Access locked.');
    } catch {
      notify('Unable to lock AI Access', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="space-y-5 pb-10 max-w-3xl">
      <h1 className="font-display text-2xl font-bold text-[var(--mica-text)]">Settings</h1>

      {/* 0. Google Account Sign-In (Native MICA Liquid Glass Design — Zero White Iframe) */}
      <section className="rounded-2xl mica-surface p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {googleUser?.photoURL ? (
              <img
                src={googleUser.photoURL}
                alt={googleUser.name}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover border border-[var(--mica-border-strong)] ring-2 ring-[var(--mica-accent)]/30 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-white/[0.06] border border-[var(--mica-border-strong)] flex items-center justify-center shrink-0">
                <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09a6.97 6.97 0 0 1 0-4.18V7.07H2.18A11 11 0 0 0 1 12c0 1.77.43 3.45 1.18 4.93l3.66-2.84z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-base font-semibold text-[var(--mica-text)] truncate">
                  {googleUser ? googleUser.name : 'Google Account'}
                </h2>
                {googleUser ? (
                  <span className="px-2 py-0.5 rounded-full bg-[var(--mica-accent)]/15 border border-[var(--mica-accent)]/35 text-[10.5px] font-semibold text-[var(--mica-accent)]">
                    @{syncUsername || deriveSyncUsernameFromEmail(googleUser.email)}
                  </span>
                ) : null}
              </div>
              <p className="text-[11.5px] text-[var(--mica-text-muted)] truncate mt-0.5">
                {googleUser
                  ? `${googleUser.email} · Synced across Web & Android`
                  : 'Optional — continue as Guest or sign in to sync your library'}
              </p>
            </div>
          </div>

          {googleUser ? (
            <button
              type="button"
              onClick={() => {
                signOutGoogle();
                setGoogleUser(null);
                notify('Signed out of Google. Playback settings preserved.');
              }}
              className="px-4 py-2 rounded-full bg-[var(--mica-canvas)] hover:bg-[var(--mica-surface-hover)] border border-[var(--mica-border-strong)] text-xs font-semibold text-[var(--mica-text)] transition-colors cursor-pointer shrink-0"
            >
              Sign Out
            </button>
          ) : googleConfigured ? (
            <button
              type="button"
              disabled={googleBusy}
              onClick={() => void handleGoogleSignIn()}
              className="inline-flex items-center justify-center gap-2.5 h-10 px-5 rounded-full bg-[var(--mica-canvas)] hover:bg-[var(--mica-surface-hover)] border border-[var(--mica-border-strong)] hover:border-[var(--mica-accent)]/50 text-xs font-semibold text-[var(--mica-text)] shadow-sm transition-all active:scale-[0.98] disabled:opacity-60 cursor-pointer shrink-0"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09a6.97 6.97 0 0 1 0-4.18V7.07H2.18A11 11 0 0 0 1 12c0 1.77.43 3.45 1.18 4.93l3.66-2.84z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
              </svg>
              <span>{googleBusy ? 'Signing in…' : 'Continue with Google'}</span>
            </button>
          ) : (
            <span className="text-[11px] text-amber-300/90 font-medium shrink-0">
              Set VITE_GOOGLE_CLIENT_ID
            </span>
          )}
        </div>
        {googleError ? (
          <p className="text-[11.5px] text-amber-300/90 pl-0.5">{googleError}</p>
        ) : null}
      </section>

      {/* 1. Compact Theme Dropdown Box */}
      <section className="rounded-2xl mica-surface p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Palette className="w-4 h-4 text-[var(--mica-accent)] shrink-0" />
          <h2 className="font-display text-base font-semibold text-[var(--mica-text)]">
            Theme
          </h2>
        </div>

        <div className="relative flex items-center gap-3 w-full sm:w-72">
          <span
            className="w-4 h-4 rounded-full border border-white/25 shrink-0"
            style={{ backgroundColor: currentThemeMeta.accent }}
            aria-hidden="true"
          />
          <div className="relative flex-1">
            <select
              aria-label="Theme"
              value={theme}
              onChange={(e) => setTheme(e.target.value as MicaThemeId)}
              className="w-full appearance-none pl-3.5 pr-9 py-2.5 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border-strong)] text-xs font-semibold text-[var(--mica-text)] focus:outline-none focus:border-[var(--mica-accent)] cursor-pointer"
            >
              {MICA_THEMES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-[var(--mica-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      </section>

      {/* 1.2 Audio Source & Auto Volume Leveling */}
      <section className="rounded-2xl mica-surface p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--mica-text)]">
              Audio Source
            </h2>
            <p className="text-[11px] text-[var(--mica-text-muted)] mt-0.5">
              {audioSourceMode === 'yt-iframe'
                ? 'Official YouTube IFrame Player (auto-falls back to JioSaavn 320k if unavailable)'
                : 'Direct JioSaavn 320k AAC with lockscreen and -14 LUFS leveling'}
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <select
              aria-label="Audio Source"
              value={audioSourceMode}
              onChange={(e) => setAudioSourceMode(e.target.value as AudioSourceMode)}
              className="w-full appearance-none pl-3.5 pr-9 py-2.5 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border-strong)] text-xs font-semibold text-[var(--mica-text)] focus:outline-none focus:border-[var(--mica-accent)] cursor-pointer"
            >
              <option value="yt-iframe">YouTube (Official Player)</option>
              <option value="jiosaavn">JioSaavn (320k AAC)</option>
            </select>
            <ChevronDown className="w-4 h-4 text-[var(--mica-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-3 border-t border-[var(--mica-border)]">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--mica-text)]">
              Auto Volume Leveling
            </h2>
            <p className="text-[11px] text-[var(--mica-text-muted)] mt-0.5">
              {normalizationMode !== 'off'
                ? 'ON (-14 LUFS attenuation-only, zero compressor)'
                : 'OFF (unity gain, untouched dynamics)'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={normalizationMode !== 'off'}
            onClick={() => setNormalizationMode(normalizationMode !== 'off' ? 'off' : 'normal')}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              normalizationMode !== 'off' ? 'bg-[var(--mica-accent)]' : 'bg-white/15'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                normalizationMode !== 'off' ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </section>

      {/* 1.5 Playback Preferences (Video Quality + Background Play Default ON) */}
      <section className="rounded-2xl mica-surface p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h2 className="font-display text-base font-semibold text-[var(--mica-text)]">
            Video Quality
          </h2>
          <div className="relative w-full sm:w-56">
            <select
              aria-label="Default Video Quality"
              value={videoQuality}
              onChange={(e) => {
                const q = e.target.value;
                setVideoQuality(q);
                try {
                  localStorage.setItem('mica:video-quality', q);
                } catch {
                  // ignore
                }
                notify(`Video quality: ${q}`, 'accent');
              }}
              className="w-full appearance-none pl-3.5 pr-9 py-2.5 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border-strong)] text-xs font-semibold text-[var(--mica-text)] focus:outline-none focus:border-[var(--mica-accent)] cursor-pointer"
            >
              {['Auto HD', '2160p', '1080p', '720p', '480p', '360p'].map((q) => (
                <option key={q} value={q}>
                  {q === '2160p' ? '2160p (4K)' : q}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-[var(--mica-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-2 border-t border-[var(--mica-border)]">
          <span className="text-sm font-medium text-[var(--mica-text)]">Background Play</span>
          <button
            type="button"
            role="switch"
            aria-checked={backgroundPlay}
            onClick={() => {
              const next = !backgroundPlay;
              setBackgroundPlay(next);
              try {
                localStorage.setItem('mica:shield-bg-play', String(next));
              } catch {
                // ignore
              }
              notify(`Background Play ${next ? 'ON' : 'OFF'}`, 'accent');
            }}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
              backgroundPlay
                ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                : 'bg-[var(--mica-canvas)] border border-[var(--mica-border-strong)] text-[var(--mica-text-secondary)]'
            }`}
          >
            {backgroundPlay ? 'ON' : 'OFF'}
          </button>
        </div>
      </section>

      {/* 2. Exact MICA Android 6-Digit AI Access Gate (No Clutter) */}
      <section className="rounded-2xl mica-surface p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <KeyRound className="w-4 h-4 text-[var(--mica-accent)] shrink-0" />
          <h2 className="font-display text-base font-semibold text-[var(--mica-text)]">
            AI Access
          </h2>
        </div>

        {aiUnlocked ? (
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <Unlock className="w-3.5 h-3.5" />
              Unlocked
            </span>
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => void handleAiLock()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--mica-border-strong)] text-xs font-semibold text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer disabled:opacity-50"
            >
              <Lock className="w-3.5 h-3.5" />
              Lock
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleAiUnlock(e)} className="flex items-center gap-2">
            <input
              type="password"
              inputMode="numeric"
              enterKeyHint="done"
              maxLength={6}
              value={aiCode}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                setAiCode(digits);
                if (digits.length === 6) {
                  dismissMobileKeypad();
                }
              }}
              placeholder="6-digit code"
              aria-label="6-digit AI access code"
              className="w-32 px-3 py-2 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border-strong)] text-xs font-mono tracking-widest text-center text-[var(--mica-text)] placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:border-[var(--mica-accent)]"
            />
            <button
              type="submit"
              disabled={aiBusy || aiCode.length !== 6}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] cursor-pointer disabled:opacity-50"
            >
              Unlock
            </button>
          </form>
        )}
      </section>

      {/* Active MICA Engines (Desktop) */}
      {platformAdapter.isDesktop && engines ? (
        <section className="rounded-2xl mica-surface p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[var(--mica-accent)]" />
            <h2 className="font-display text-base font-semibold text-[var(--mica-text)]">
              Active MICA Engines
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] p-3 flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[var(--mica-text)]">VideoLAN libVLC</div>
                <div className="text-[11px] text-[var(--mica-text-secondary)]">
                  {engines.vlc.active
                    ? `Bundled ${engines.vlc.version} · ${engines.vlc.hwdec}`
                    : 'Not loaded'}
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  engines.vlc.active
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {engines.vlc.active ? 'Primary' : 'Missing'}
              </span>
            </div>

            <div className="rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] p-3 flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[var(--mica-text)]">libmpv (Fallback)</div>
                <div className="text-[11px] text-[var(--mica-text-secondary)]">
                  {engines.mpv?.active
                    ? `Bundled libmpv-2.dll · ${engines.mpv.hwdec}`
                    : 'Not loaded'}
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  engines.mpv?.active
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {engines.mpv?.active ? 'Fallback' : 'Missing'}
              </span>
            </div>

            <div className="rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] p-3 flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[var(--mica-text)]">{engines.shield.engine}</div>
                <div className="text-[11px] text-[var(--mica-text-secondary)]">
                  {engines.shield.rules_count} rules · {engines.shield.blocked_count} blocked
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300">
                Active
              </span>
            </div>

            <div className="rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] p-3 flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[var(--mica-text)]">{engines.audio.engine}</div>
                <div className="text-[11px] text-[var(--mica-text-secondary)]">
                  {engines.audio.eq_bands}-Band EQ · {engines.audio.radio}
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300">
                Active
              </span>
            </div>

            <div className="rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] p-3 flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[var(--mica-text)]">{engines.database.engine}</div>
                <div className="text-[11px] text-[var(--mica-text-secondary)]">
                  {engines.database.video_count} indexed local videos
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300">
                Ready
              </span>
            </div>
          </div>
        </section>
      ) : null}

      {/* 3. Library Backup */}
      <section className="rounded-2xl mica-surface p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h2 className="font-display text-base font-semibold text-[var(--mica-text)]">
          Library Backup
        </h2>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
          <input
            ref={backupInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportBackup(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => backupInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[var(--mica-border-strong)] text-xs font-semibold text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Restore
          </button>
        </div>
      </section>

      {/* App Updates (PC Only) */}
      {platformAdapter.isDesktop ? (
        <section className="rounded-2xl mica-surface p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <RefreshCw className="w-4 h-4 text-[var(--mica-accent)] shrink-0" />
              <div>
                <h2 className="font-display text-base font-semibold text-[var(--mica-text)]">
                  App Updates
                </h2>
                <p className="text-xs text-[var(--mica-text-secondary)] font-tabular">
                  Current version v{updateInfo?.current_version || (typeof __MICA_VERSION__ !== 'undefined' ? __MICA_VERSION__ : '1.0.0')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {updateInfo?.has_update && updateInfo.download_url ? (
                <button
                  type="button"
                  disabled={updatingApp}
                  onClick={() => void handleDownloadAndInstall()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  {updatingApp
                    ? `Downloading ${updateProgress}%`
                    : `Download & Install v${updateInfo.latest_version}`}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={() => void handleCheckUpdate()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  {checkingUpdate ? 'Checking…' : 'Check for Updates'}
                </button>
              )}
            </div>
          </div>

          {updatingApp ? (
            <div className="space-y-1.5">
              <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-[var(--mica-accent)] transition-all duration-150"
                  style={{ width: `${updateProgress}%` }}
                />
              </div>
              <div className="text-right text-[11px] font-tabular text-[var(--mica-text-secondary)]">
                {updateProgress}%
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 4b. Favorite Languages (Collapsible Dropdown Card) */}
      <section className="rounded-2xl mica-surface overflow-hidden">
        <button
          type="button"
          onClick={() => setLangOpen((o) => !o)}
          className="w-full p-5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
        >
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-[var(--mica-text)]">
              Languages
            </h2>
            <p className="text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
              Audio: {favAudioLangs.map((c) => c.toUpperCase()).join(', ')} · Subtitles: {favSubLangs.map((c) => c.toUpperCase()).join(', ')}
            </p>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-[var(--mica-text-secondary)] transition-transform duration-300 ease-out shrink-0 ${
              langOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        <div
          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
            langOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
          }`}
        >
          <div className="overflow-hidden">
            <div className="px-5 pb-5 pt-2 space-y-4 border-t border-[var(--mica-border)]">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--mica-text)]">Favorite audio languages</div>
              <div className="flex flex-wrap gap-2">
                {[
                  { code: 'ta', label: 'Tamil' },
                  { code: 'en', label: 'English' },
                  { code: 'hi', label: 'Hindi' },
                  { code: 'te', label: 'Telugu' },
                  { code: 'ml', label: 'Malayalam' },
                  { code: 'ja', label: 'Japanese' },
                ].map((lang) => {
                  const active = favAudioLangs.includes(lang.code);
                  return (
                    <button
                      key={`audio-${lang.code}`}
                      type="button"
                      onClick={() => toggleFavLang('audio', lang.code)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--mica-accent-soft)] border-[var(--mica-accent)] text-[var(--mica-text)]'
                          : 'bg-[var(--mica-canvas)] border-[var(--mica-border)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                      }`}
                    >
                      {lang.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--mica-text)]">Favorite subtitle languages</div>
              <div className="flex flex-wrap gap-2">
                {[
                  { code: 'en', label: 'English' },
                  { code: 'ta', label: 'Tamil' },
                  { code: 'hi', label: 'Hindi' },
                  { code: 'te', label: 'Telugu' },
                  { code: 'ml', label: 'Malayalam' },
                  { code: 'ja', label: 'Japanese' },
                ].map((lang) => {
                  const active = favSubLangs.includes(lang.code);
                  return (
                    <button
                      key={`sub-${lang.code}`}
                      type="button"
                      onClick={() => toggleFavLang('sub', lang.code)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--mica-accent-soft)] border-[var(--mica-accent)] text-[var(--mica-text)]'
                          : 'bg-[var(--mica-canvas)] border-[var(--mica-border)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                      }`}
                    >
                      {lang.label}
                    </button>
                  );
                })}
              </div>
            </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Cross-Device Library Sync (Collapsible Dropdown Card) */}
      <section className="rounded-2xl mica-surface overflow-hidden">
        <button
          type="button"
          onClick={() => setSyncOpen((o) => !o)}
          className="w-full p-5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
        >
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-[var(--mica-text)]">
              Cross-Device Library Sync (App · Web · PC)
            </h2>
            <p className="text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
              {syncStatusText}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                syncUsername
                  ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                  : 'bg-white/5 text-[var(--mica-text-muted)] border border-[var(--mica-border)]'
              }`}
            >
              {syncUsername ? `@${syncUsername}` : 'Not Linked'}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[var(--mica-text-secondary)] transition-transform duration-300 ease-out ${
                syncOpen ? 'rotate-180' : ''
              }`}
            />
          </div>
        </button>

        <div
          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
            syncOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
          }`}
        >
          <div className="overflow-hidden">
            <div className="px-5 pb-5 pt-1 space-y-3 border-t border-[var(--mica-border)]">
            <p className="text-xs text-[var(--mica-text-secondary)]">
              Enter the same username on Phone, Web, and PC to auto-merge Liked Songs, Playlists &amp; Recent Tracks.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={syncInput}
                onChange={(e) => setSyncInput(e.target.value)}
                placeholder="Enter username (e.g. sriram)"
                className="flex-1 px-3.5 py-2 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-xs text-[var(--mica-text)] focus:outline-none focus:border-[var(--mica-accent)]"
              />
              <button
                type="button"
                disabled={syncBusy}
                onClick={() => void linkSyncUsername(syncInput)}
                className="px-4 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {syncBusy ? 'Syncing…' : syncUsername ? 'Link / Switch' : 'Link Username'}
              </button>
              {syncUsername ? (
                <>
                  <button
                    type="button"
                    disabled={syncBusy}
                    onClick={() => void syncLibraryNow()}
                    className="px-3.5 py-2 rounded-xl border border-[var(--mica-border)] text-xs font-semibold text-[var(--mica-text)] hover:border-[var(--mica-accent)] cursor-pointer disabled:opacity-50"
                  >
                    Sync Now
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      unlinkSyncUsername();
                      setSyncInput('');
                    }}
                    className="px-3.5 py-2 rounded-xl border border-rose-500/30 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    Unlink
                  </button>
                </>
              ) : null}
            </div>
            <div className="text-[11px] text-[var(--mica-text-muted)]">{syncStatusText}</div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. About MICA */}
      <section className="rounded-2xl mica-surface p-5 text-center">
        <CreatorCrest variant="about" />
      </section>
    </div>
  );
};
