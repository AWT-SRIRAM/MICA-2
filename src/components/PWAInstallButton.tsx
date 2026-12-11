import React, { useState } from 'react';
import { Download, Share, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return compact ? null : (
      <span className="text-xs text-[var(--mica-text-secondary)]">
        Installed as standalone app
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact
            ? 'px-3.5 py-2 text-xs bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] hover:bg-[var(--mica-accent-hover)]'
            : 'px-4 py-2.5 text-sm bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] hover:bg-[var(--mica-accent-hover)]'
        }`}
      >
        <Download className="w-4 h-4" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--mica-border-strong)] px-3.5 py-2 text-xs font-medium text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <Share className="w-3.5 h-3.5" />
          Install on iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl mica-surface-elevated p-6">
              <h3 className="font-display text-lg font-semibold text-[var(--mica-text)]">
                Install MICA on iPhone / iPad
              </h3>
              <ol className="mt-3 space-y-2 text-sm text-[var(--mica-text-secondary)] list-decimal list-inside">
                <li>Tap the Share button in Safari&apos;s toolbar.</li>
                <li>Scroll down and choose Add to Home Screen.</li>
                <li>Tap Add to launch MICA as a standalone app.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-[var(--mica-accent)] py-2.5 text-sm font-medium text-[var(--mica-accent-contrast)] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return compact ? null : (
    <span className="text-xs text-[var(--mica-text-secondary)]">
      Open in Chrome, Edge, or Safari to install MICA as an app.
    </span>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-24 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Browsing local library cache</span>
    </div>
  );
};
