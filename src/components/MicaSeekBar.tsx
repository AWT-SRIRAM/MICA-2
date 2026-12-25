import React, { useCallback, useEffect, useRef, useState } from 'react';

interface MicaSeekBarProps {
  currentTime: number;
  duration: number;
  isLive?: boolean;
  onSeek: (sec: number) => void;
  showTimes?: boolean;
  liveLabel?: string;
  compact?: boolean;
  formatMode?: 'hhmmss' | 'compact';
  showRemaining?: boolean;
  cinemaAccent?: boolean;
  inline?: boolean;
  abLoop?: { a: number | null; b: number | null };
}

function formatTime(sec: number, mode: 'hhmmss' | 'compact' = 'compact'): string {
  if (!Number.isFinite(sec) || sec < 0) return mode === 'hhmmss' ? '00:00:00' : '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (mode === 'hhmmss') {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Exact MICA Android SeekBar (MusicPlayer.kt:761-857):
 * - 4px rounded seek rail (--mica-seek-rail)
 * - Pure white played progress fill (--mica-seek-fill)
 * - Static 13x13px white circle thumb with 1.5px var(--mica-accent) border
 * - 400ms seek-latch on release so thumb never snaps backward
 * - 24px touch hit target + PC hover timestamp preview
 */
export const MicaSeekBar: React.FC<MicaSeekBarProps> = ({
  currentTime,
  duration,
  isLive = false,
  onSeek,
  showTimes = true,
  liveLabel = 'LIVE STREAM',
  compact = false,
  formatMode = 'compact',
  showRemaining = false,
  cinemaAccent = false,
  inline = false,
  abLoop,
}) => {
  const [preferRemaining, setPreferRemaining] = useState(showRemaining);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const latchTimerRef = useRef<number | null>(null);
  const [draggingPct, setDraggingPct] = useState<number | null>(null);
  const [latchedSec, setLatchedSec] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState<number | null>(null);

  useEffect(() => {
    return () => {
      if (latchTimerRef.current !== null) {
        window.clearTimeout(latchTimerRef.current);
      }
    };
  }, []);

  const safeDuration = duration > 0 && Number.isFinite(duration) ? duration : 0;

  const pctFromClientX = useCallback((clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }, []);

  const commitSeek = useCallback(
    (pct: number) => {
      if (isLive || safeDuration <= 0) return;
      const targetSec = pct * safeDuration;
      setLatchedSec(targetSec);
      onSeek(targetSec);
      if (latchTimerRef.current !== null) {
        window.clearTimeout(latchTimerRef.current);
      }
      latchTimerRef.current = window.setTimeout(() => {
        setLatchedSec(null);
      }, 400);
    },
    [isLive, onSeek, safeDuration],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isLive || safeDuration <= 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pct = pctFromClientX(e.clientX);
    setDraggingPct(pct);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isLive || safeDuration <= 0) return;
    const pct = pctFromClientX(e.clientX);
    setHoverPct(pct);
    if (draggingPct !== null) {
      setDraggingPct(pct);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingPct === null) return;
    e.stopPropagation();
    const pct = pctFromClientX(e.clientX);
    setDraggingPct(null);
    commitSeek(pct);
  };

  const handlePointerCancel = () => {
    setDraggingPct(null);
  };

  if (isLive) {
    return (
      <div data-mica-seekbar="true" className="w-full select-none">
        <div className="relative h-6 flex items-center">
          <div className="w-full h-[4px] rounded-full bg-[var(--mica-seek-rail)] overflow-hidden">
            <div className="h-full w-full rounded-full bg-[var(--mica-seek-fill)] opacity-90" />
          </div>
        </div>
        {showTimes && (
          <div className="flex items-center justify-between text-[11px] font-medium tabular-nums text-[var(--mica-text-secondary)]">
            <span className="inline-flex items-center gap-1.5 text-rose-400 font-semibold tracking-wide">
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              {liveLabel}
            </span>
            <span>100.5 FM</span>
          </div>
        )}
      </div>
    );
  }

  const displayedSec =
    draggingPct !== null
      ? draggingPct * safeDuration
      : latchedSec !== null
      ? latchedSec
      : currentTime;

  const progressPct =
    safeDuration > 0
      ? Math.max(0, Math.min(100, (displayedSec / safeDuration) * 100))
      : 0;

  const aPct =
    abLoop?.a !== null && abLoop?.a !== undefined && safeDuration > 0
      ? Math.max(0, Math.min(100, (abLoop.a / safeDuration) * 100))
      : null;
  const bPct =
    abLoop?.b !== null && abLoop?.b !== undefined && safeDuration > 0
      ? Math.max(0, Math.min(100, (abLoop.b / safeDuration) * 100))
      : null;

  const trackEl = (
    <div
      ref={trackRef}
      role="slider"
      aria-label="Playback position"
      aria-valuemin={0}
      aria-valuemax={Math.round(safeDuration)}
      aria-valuenow={Math.round(displayedSec)}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={() => setHoverPct(null)}
      className={`relative overflow-visible w-full ${compact ? 'h-5' : 'h-6'} flex items-center touch-none cursor-pointer group`}
    >
      {hoverPct !== null && safeDuration > 0 && (
        <div
          style={{ left: `${hoverPct * 100}%` }}
          className="hidden md:block absolute bottom-full mb-2.5 -translate-x-1/2 z-50 px-2.5 py-1 rounded-full bg-[rgba(12,16,28,0.72)] backdrop-blur-md text-white text-[11px] font-medium tabular-nums pointer-events-none whitespace-nowrap shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_8px_20px_rgba(0,0,0,0.45)] border border-white/22"
        >
          {formatTime(hoverPct * safeDuration, formatMode)}
        </div>
      )}

      <div
        className={`relative w-full rounded-full overflow-visible transition-[height,background-color] duration-150 ${
          cinemaAccent
            ? 'h-[5px] group-hover:h-[7px] bg-white/15 backdrop-blur-sm border border-white/14 shadow-[inset_0_1px_2px_rgba(0,0,0,0.38)]'
            : 'h-[4px] bg-[var(--mica-seek-rail)]'
        }`}
      >
        {aPct !== null && bPct !== null && bPct > aPct ? (
          <div
            style={{ left: `${aPct}%`, width: `${bPct - aPct}%` }}
            className="absolute inset-y-0 rounded-full bg-amber-400/50 pointer-events-none"
          />
        ) : null}
        <div
          style={{
            transform: `scaleX(${Math.max(0, Math.min(1, progressPct / 100))})`,
            background: cinemaAccent
              ? 'linear-gradient(90deg, var(--mica-accent, #38bdf8) 0%, #60a5fa 55%, #a5f3fc 100%)'
              : undefined,
            boxShadow: cinemaAccent ? '0 0 10px rgba(56, 189, 248, 0.5)' : undefined,
          }}
          className={`h-full w-full origin-left will-change-transform rounded-full ${cinemaAccent ? '' : 'bg-[var(--mica-seek-fill)]'}`}
        />
        {aPct !== null ? (
          <span
            style={{ left: `${aPct}%` }}
            className="absolute -top-1 w-1 h-3 rounded-full bg-amber-400 -translate-x-1/2 pointer-events-none"
          />
        ) : null}
        {bPct !== null ? (
          <span
            style={{ left: `${bPct}%` }}
            className="absolute -top-1 w-1 h-3 rounded-full bg-amber-400 -translate-x-1/2 pointer-events-none"
          />
        ) : null}
        <div
          style={{ left: `${progressPct}%` }}
          className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-[13px] h-[13px] rounded-full pointer-events-none transition-transform duration-150 ${
            cinemaAccent
              ? 'bg-white/95 ring-2 ring-[var(--mica-accent,#38bdf8)]/80 shadow-[0_0_12px_rgba(56,189,248,0.68)] group-hover:scale-110'
              : 'bg-white border-[1.5px] border-[var(--mica-accent)] shadow-sm'
          }`}
        />
      </div>
    </div>
  );

  if (inline) {
    const timeWidthClass = formatMode === 'hhmmss' ? 'w-[60px]' : 'w-[42px]';
    return (
      <div data-mica-seekbar="true" className="w-full overflow-visible select-none flex items-center gap-3">
        <span className={`text-[11px] font-medium tabular-nums text-white/90 shrink-0 text-right ${timeWidthClass}`}>
          {formatTime(displayedSec, formatMode)}
        </span>
        <div className="flex-1 min-w-0">{trackEl}</div>
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            setPreferRemaining((r) => !r);
          }}
          title="Click to toggle remaining / total time"
          className={`text-[11px] font-medium tabular-nums text-white/90 hover:text-white shrink-0 text-left cursor-pointer ${timeWidthClass}`}
        >
          {preferRemaining
            ? formatTime(Math.max(0, safeDuration - displayedSec), formatMode)
            : formatTime(safeDuration, formatMode)}
        </button>
      </div>
    );
  }

  return (
    <div data-mica-seekbar="true" className="w-full overflow-visible select-none">
      {trackEl}

      {showTimes && (
        <div className={`flex items-center justify-between text-[11px] font-medium tabular-nums ${cinemaAccent ? 'text-white/90' : 'text-[var(--mica-text-secondary)]'}`}>
          <span>{formatTime(displayedSec, formatMode)}</span>
          <span>
            {preferRemaining
              ? formatTime(Math.max(0, safeDuration - displayedSec), formatMode)
              : formatTime(safeDuration, formatMode)}
          </span>
        </div>
      )}
    </div>
  );
};
