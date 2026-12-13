import React, { useRef } from 'react';
import { Check, Download, Monitor, Palette, Upload } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import type { MicaThemeId } from '../shared/types';
import { PWAInstallButton } from '../components/PWAInstallButton';

const MICA_THEMES: Array<{
  id: MicaThemeId;
  name: string;
  canvas: string;
  surface: string;
  accent: string;
}> = [
  {
    id: 'spotify-dark',
    name: 'Spotify Dark (Default)',
    canvas: '#000000',
    surface: '#181818',
    accent: '#1DB954',
  },
  {
    id: 'dark-liquid-glass',
    name: 'Dark Liquid Glass',
    canvas: '#03060C',
    surface: '#111B2E',
    accent: '#00A8FF',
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
    name: 'White Liquid Glass',
    canvas: '#F4F8FF',
    surface: '#FFFFFF',
    accent: '#0284C7',
  },
  {
    id: 'light',
    name: 'Light',
    canvas: '#F5F7FA',
    surface: '#FFFFFF',
    accent: '#0284C7',
  },
];

export const SettingsView: React.FC = () => {
  const { theme, setTheme, exportLibraryBackup, importLibraryBackup, notify } = useMica();
  const backupInputRef = useRef<HTMLInputElement | null>(null);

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

  return (
    <div className="space-y-6 pb-10 max-w-3xl">
      <h1 className="font-display text-2xl font-bold text-[var(--mica-text)]">Settings</h1>

      {/* 1. Theme Selector */}
      <section className="rounded-2xl mica-surface p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-[var(--mica-accent)]" />
          <h2 className="font-display text-base font-semibold text-[var(--mica-text)]">
            Appearance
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
                className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'border-[var(--mica-accent)] bg-[var(--mica-accent-soft)]'
                    : 'border-[var(--mica-border)] bg-[var(--mica-canvas)] hover:border-[var(--mica-border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-3 mb-2">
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
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Library Backup */}
      <section className="rounded-2xl mica-surface p-5 space-y-3">
        <h2 className="font-display text-base font-semibold text-[var(--mica-text)]">
          Library Backup
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Backup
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
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--mica-border-strong)] text-xs font-semibold text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Restore Backup
          </button>
        </div>
      </section>

      {/* 3. Install App */}
      <section className="rounded-2xl mica-surface p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Monitor className="w-4 h-4 text-[var(--mica-accent)]" />
            <h2 className="font-display text-base font-semibold text-[var(--mica-text)]">
              Install App
            </h2>
          </div>
          <PWAInstallButton />
        </div>
      </section>

      {/* 4. About MICA */}
      <section className="rounded-2xl mica-surface p-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-sm font-semibold text-[var(--mica-text)]">
            About MICA
          </h2>
          <p className="text-xs text-[var(--mica-text-secondary)] mt-0.5">
            The Universe of Entertainment · Tamil Music, Kodai 100.5 FM &amp; Ad-Free Video
          </p>
        </div>
        <span className="text-xs font-medium text-[var(--mica-text-muted)] shrink-0">
          Created by SRIRAM S
        </span>
      </section>
    </div>
  );
};
