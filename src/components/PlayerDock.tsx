import React, { useCallback, useRef, useState } from 'react';
import {
  Heart,
  Loader2,
  PanelRight,
  Pause,
  Play,
  Repeat1,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useMica } from '../context/MicaContext';
import {
  MicaDiceShuffleIcon,
  MicaDownloadIcon,
  MicaLoopIcon,
  MicaLyricsIcon,
  MicaNextIcon,
  MicaPrevIcon,
  MicaQueueIcon,
  MicaShareIcon,
  MicaShuffleIcon,
  MicaSleepMoonIcon,
} from './MicaIcons';
import { PlayingAudioWaveBars } from './PlayingAudioWaveBars';
import { MicaSeekBar } from './MicaSeekBar';
import { TrackArtwork } from './TrackArtwork';
import { formatDuration } from './TrackRow';

export const PlayerDock: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    autoplayMuted,
    currentTime,
    duration,
    volume,
    muted,
    shuffle,
    repeat,
    sleepTimerSec,
    activeDrawer,
    toggleDrawer,
    rightPanelOpen,
    setRightPanelOpen,
    setNowPlayingOpen,
    stopPlayback,
    togglePlay,
    playNext,
    playPrev,
    seekTo,
    setVolume,
    toggleMute,
    toggleShuffle,
    playRandomTamilSong,
    cycleRepeat,
    favoriteIds,
    offlineTrackIds,
    toggleFavorite,
    toggleOfflineTrack,
    shareTrack,
    jamRoom,
    isJamHost,
  } = useMica();

  const timelineRef = useRef<HTMLDivElement | null>(null);
  const volumeRef = useRef<HTMLDivElement | null>(null);

  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubSec, setScrubSec] = useState(0);
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const [showRemaining, setShowRemaining] = useState(false);
  const [isDraggingVolume, setIsDraggingVolume] = useState(false);

  const isLive = Boolean(currentTrack?.isLive || currentTrack?.id === 'kodai-fm-1005' || currentTrack?.id?.startsWith('radio-'));
  const effectiveDuration = isLive ? 0 : duration || currentTrack?.durationSec || 0;
  const isFav = currentTrack ? favoriteIds.has(currentTrack.id) : false;
  const listenerLocked = Boolean(jamRoom && !isJamHost);
  const timelineDisabled = !currentTrack || listenerLocked || isLive || effectiveDuration <= 0;

  const displayedTime = isScrubbing ? scrubSec : Math.min(currentTime, effectiveDuration || currentTime);
  const progressPct =
    effectiveDuration > 0
      ? Math.max(0, Math.min(100, (displayedTime / effectiveDuration) * 100))
      : 0;
  const previewPct = isScrubbing ? progressPct : hoverPct;
  const previewSec =
    previewPct !== null && effectiveDuration > 0 ? (previewPct / 100) * effectiveDuration : null;
  const clampedTooltipPct =
    previewPct !== null ? Math.max(6, Math.min(94, previewPct)) : 50;

  const computeRatioFromClientX = useCallback((el: HTMLDivElement | null, clientX: number) => {
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }, []);

  const handleTimelinePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (timelineDisabled) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const ratio = computeRatioFromClientX(timelineRef.current, e.clientX);
    const nextSec = ratio * effectiveDuration;
    setIsScrubbing(true);
    setScrubSec(nextSec);
    setHoverPct(ratio * 100);
  };

  const handleTimelinePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (timelineDisabled) return;
    const ratio = computeRatioFromClientX(timelineRef.current, e.clientX);
    setHoverPct(ratio * 100);
    if (isScrubbing) {
      setScrubSec(ratio * effectiveDuration);
    }
  };

  const handleTimelinePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    const ratio = computeRatioFromClientX(timelineRef.current, e.clientX);
    const finalSec = ratio * effectiveDuration;
    setIsScrubbing(false);
    seekTo(finalSec);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleTimelineKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (timelineDisabled) return;
    const step = e.shiftKey ? 15 : 5;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      seekTo(Math.min(effectiveDuration, currentTime + step));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      seekTo(Math.max(0, currentTime - step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      seekTo(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      seekTo(effectiveDuration);
    }
  };

  const effectiveVolume = muted ? 0 : volume;
  const volumePct = Math.max(0, Math.min(100, effectiveVolume * 100));

  const handleVolumePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingVolume(true);
    const ratio = computeRatioFromClientX(volumeRef.current, e.clientX);
    setVolume(ratio);
  };

  const handleVolumePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingVolume) return;
    const ratio = computeRatioFromClientX(volumeRef.current, e.clientX);
    setVolume(ratio);
  };

  const handleVolumePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingVolume) return;
    setIsDraggingVolume(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const remainingSec = Math.max(0, effectiveDuration - displayedTime);

  return (
    <>
      {/* Dedicated Mobile Mini-Player (< md) — Zero k.../m... truncation, Inline Heart */}
      <div
        aria-label="Mobile mini player"
        className="md:hidden mica-dock relative h-14 shrink-0 px-3 flex items-center justify-between gap-2 z-30 border-t border-[var(--mica-border)]"
      >
        <div
          className="absolute top-0 left-0 h-[2px] bg-[var(--mica-accent)] transition-all duration-150 pointer-events-none"
          style={{ width: `${isLive ? 100 : progressPct}%` }}
        />
        {currentTrack ? (
          <>
            <button
              type="button"
              onClick={() => setNowPlayingOpen(true)}
              className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden text-left cursor-pointer"
            >
              <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-[var(--mica-border)]">
                <TrackArtwork
                  src={currentTrack.artworkUrl}
                  trackId={currentTrack.id}
                  alt={currentTrack.title}
                  className="w-full h-full"
                  size="sm"
                />
              </div>
              <div className="min-w-0 flex-1 overflow-hidden">
                <div className="text-xs font-semibold text-[var(--mica-text)] truncate">
                  {currentTrack.title}
                </div>
                <div className="text-[11px] text-[var(--mica-text-secondary)] truncate">
                  {isLive ? 'Akashvani 100.5 FM · LIVE' : currentTrack.artist}
                </div>
              </div>
            </button>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  void toggleFavorite(currentTrack);
                }}
                aria-label={isFav ? 'Remove from favorites' : 'Save to favorites'}
                className={`w-11 h-11 flex items-center justify-center rounded-lg transition-transform active:scale-90 cursor-pointer ${
                  isFav ? 'text-pink-500' : 'text-[var(--mica-text-muted)]'
                }`}
              >
                <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  stopPlayback();
                }}
                disabled={listenerLocked}
                aria-label="Stop"
                title="Stop playback"
                className="w-9 h-9 flex items-center justify-center rounded-full text-[var(--mica-text-muted)] hover:text-[var(--mica-text)] active:scale-95 cursor-pointer disabled:opacity-40"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  togglePlay();
                }}
                disabled={listenerLocked}
                aria-label={autoplayMuted ? 'Tap to Unmute' : isPlaying ? 'Pause' : 'Play'}
                className="w-11 h-11 flex items-center justify-center rounded-full text-[var(--mica-text)] active:scale-95 cursor-pointer disabled:opacity-40"
              >
                {isBuffering ? (
                  <Loader2 className="w-5 h-5 animate-spin text-[var(--mica-accent)]" />
                ) : isPlaying && !autoplayMuted ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>
            </div>
          </>
        ) : (
          <div className="flex items-center justify-between gap-2 w-full">
            <span className="text-xs text-[var(--mica-text-muted)] truncate">
              Tap a Tamil song or Kodai 100.5 FM
            </span>
            <button
              type="button"
              onClick={() => void playRandomTamilSong()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold shrink-0 cursor-pointer"
            >
              <MicaDiceShuffleIcon className="w-3.5 h-3.5" />
              Play Tamil
            </button>
          </div>
        )}
      </div>

      {/* Desktop Ultra-Slim 56px Bottom Strip — ONLY shown when a track is playing AND Right Panel is collapsed */}
      {currentTrack && !rightPanelOpen ? (
        <footer
          aria-label="Audio player"
          className="hidden md:flex mica-dock h-14 shrink-0 px-4 lg:px-6 items-center justify-between gap-4 z-30 border-t border-[var(--mica-border)]"
        >
          <button
            type="button"
            onClick={() => setRightPanelOpen(true)}
            title="Open Now Playing panel"
            className="flex items-center gap-2.5 min-w-0 w-[260px] shrink-0 text-left cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 border border-[var(--mica-border)]">
              <TrackArtwork
                src={currentTrack.artworkUrl}
                alt={currentTrack.title}
                className="w-full h-full"
                size="sm"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[var(--mica-text)] truncate group-hover:text-[var(--mica-accent)] transition-colors">
                {currentTrack.title}
              </div>
              <div className="text-[11px] text-[var(--mica-text-secondary)] truncate">
                {isLive ? 'Akashvani 100.5 FM · LIVE' : currentTrack.artist}
              </div>
            </div>
          </button>

          <div className="flex-1 max-w-xl">
            <MicaSeekBar
              currentTime={currentTime}
              duration={effectiveDuration}
              isLive={isLive}
              onSeek={(sec) => seekTo(sec)}
              compact
            />
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={togglePlay}
              disabled={listenerLocked}
              aria-label={autoplayMuted ? 'Tap to Unmute' : isPlaying ? 'Pause' : 'Play'}
              className="w-9 h-9 flex items-center justify-center rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] hover:bg-[var(--mica-accent-hover)] disabled:opacity-40 cursor-pointer"
            >
              {isBuffering ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying && !autoplayMuted ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={stopPlayback}
              disabled={listenerLocked}
              aria-label="Stop playback"
              title="Stop playback (S)"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--mica-text-muted)] hover:text-rose-400 hover:bg-[var(--mica-surface-hover)] disabled:opacity-40 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
            <button
              type="button"
              onClick={() => setRightPanelOpen(true)}
              aria-label="Open Now Playing panel"
              title="Open Right Panel"
              className="px-2.5 h-8 rounded-lg mica-surface text-xs font-medium text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] flex items-center gap-1.5 cursor-pointer"
            >
              <PanelRight className="w-3.5 h-3.5" />
              <span>Now Playing</span>
            </button>
          </div>
        </footer>
      ) : null}
    </>
  );
};

