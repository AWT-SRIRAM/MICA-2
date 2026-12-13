import React, { useCallback, useRef, useState } from 'react';
import {
  Heart,
  Loader2,
  PanelRight,
  Pause,
  Play,
  Repeat1,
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
  MicaSleepMoonIcon,
} from './MicaIcons';
import { PlayingAudioWaveBars } from './PlayingAudioWaveBars';
import { TrackArtwork } from './TrackArtwork';
import { formatDuration } from './TrackRow';

export const PlayerDock: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    isBuffering,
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
                  togglePlay();
                }}
                disabled={listenerLocked}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-11 h-11 flex items-center justify-center rounded-full text-[var(--mica-text)] active:scale-95 cursor-pointer disabled:opacity-40"
              >
                {isBuffering ? (
                  <Loader2 className="w-5 h-5 animate-spin text-[var(--mica-accent)]" />
                ) : isPlaying ? (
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

      {/* Desktop 3-Column Sticky Bottom Dock (hidden on mobile < md) */}
      <footer
        aria-label="Audio player"
        className="hidden md:flex mica-dock h-20 shrink-0 px-4 lg:px-6 items-center justify-between gap-4 z-30"
      >
      {/* Left: Now Playing Track Info */}
      <div className="flex items-center gap-3 min-w-0 w-[30%] max-w-[340px]">
        {currentTrack ? (
          <>
            <button
              type="button"
              onClick={() => setNowPlayingOpen(true)}
              title="Open Now Playing"
              className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
            >
              <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 border border-[var(--mica-border)] group-hover:scale-105 transition-transform">
                <TrackArtwork
                  src={currentTrack.artworkUrl}
                  alt={currentTrack.title}
                  className="w-full h-full"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <PlayingAudioWaveBars isPlaying={isPlaying} height={13} />
                  <div className="text-sm font-medium text-[var(--mica-text)] truncate group-hover:text-[var(--mica-accent)] transition-colors">
                    {currentTrack.title}
                  </div>
                </div>
                <div className="text-xs text-[var(--mica-text-secondary)] truncate">
                  {currentTrack.artist}
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => void toggleFavorite(currentTrack)}
              aria-label={isFav ? 'Remove from favorites' : 'Save to favorites'}
              className={`w-8 h-8 shrink-0 hidden sm:flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                isFav
                  ? 'text-[var(--mica-accent)]'
                  : 'text-[var(--mica-text-muted)] hover:text-[var(--mica-text)]'
              }`}
            >
              <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void shareTrack(currentTrack)}
              aria-label="Share MICA song code"
              title="Copy MICA:SONG share code"
              className="w-8 h-8 shrink-0 hidden xl:flex items-center justify-center rounded-lg text-[var(--mica-text-muted)] hover:text-[var(--mica-text)] transition-colors cursor-pointer"
            >
              <MicaShareIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void toggleOfflineTrack(currentTrack)}
              aria-label="Save track offline"
              title={
                offlineTrackIds.has(currentTrack.id)
                  ? 'Saved offline (click to remove)'
                  : 'Save offline for Library → Downloaded'
              }
              className={`w-8 h-8 shrink-0 hidden xl:flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                offlineTrackIds.has(currentTrack.id)
                  ? 'text-[var(--mica-accent)] bg-[var(--mica-accent-soft)]'
                  : 'text-[var(--mica-text-muted)] hover:text-[var(--mica-text)]'
              }`}
            >
              <MicaDownloadIcon className="w-4 h-4" />
            </button>
          </>
        ) : (
          <div className="text-xs text-[var(--mica-text-muted)] truncate">
            Select a track to play
          </div>
        )}
      </div>

      {/* Center: Transport + Interactive Timeline Scrubber */}
      <div className="flex-1 max-w-xl flex flex-col items-center gap-1">
        <div className="flex items-center justify-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => {
              if (!currentTrack) {
                void playRandomTamilSong();
              } else {
                toggleShuffle();
              }
            }}
            disabled={listenerLocked}
            aria-label={!currentTrack ? 'Play random Tamil song' : shuffle ? 'Disable random shuffle' : 'Enable random shuffle'}
            aria-pressed={shuffle}
            title={!currentTrack ? 'Play random Tamil song' : shuffle ? 'Random / Shuffle ON' : 'Random / Shuffle OFF'}
            className={`flex w-8 h-8 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-40 ${
              shuffle
                ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)]'
                : 'text-[var(--mica-text-muted)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)]'
            }`}
          >
            <MicaDiceShuffleIcon className="w-4 h-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={playPrev}
            disabled={!currentTrack || listenerLocked}
            aria-label="Previous track"
            title="Previous track"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] disabled:opacity-40 transition-colors cursor-pointer"
          >
            <MicaPrevIcon className="w-4 h-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            disabled={!currentTrack || listenerLocked}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-10 h-10 flex items-center justify-center rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] hover:bg-[var(--mica-accent-hover)] disabled:opacity-40 transition-transform active:scale-95 cursor-pointer shadow-md"
          >
            {isBuffering ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={playNext}
            disabled={!currentTrack || listenerLocked}
            aria-label="Next track"
            title="Next track"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] disabled:opacity-40 transition-colors cursor-pointer"
          >
            <MicaNextIcon className="w-4 h-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={cycleRepeat}
            disabled={listenerLocked}
            aria-label={`Repeat mode: ${repeat}`}
            title={`Repeat: ${repeat}`}
            className={`hidden sm:flex w-8 h-8 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-40 ${
              repeat !== 'off'
                ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)]'
                : 'text-[var(--mica-text-muted)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)]'
            }`}
          >
            {repeat === 'one' ? (
              <Repeat1 className="w-4 h-4 shrink-0" />
            ) : (
              <MicaLoopIcon className="w-4 h-4 shrink-0" />
            )}
          </button>
        </div>

        {/* Interactive Liquid Glass Timeline */}
        <div className="w-full flex items-center gap-2.5 select-none">
          <span
            className={`font-tabular text-[11px] w-10 text-right shrink-0 transition-colors ${
              isScrubbing ? 'text-[var(--mica-accent)] font-semibold' : 'text-[var(--mica-text-muted)]'
            }`}
          >
            {formatDuration(displayedTime)}
          </span>

          <div
            ref={timelineRef}
            role="slider"
            tabIndex={timelineDisabled ? -1 : 0}
            aria-label="Seek track position"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveDuration)}
            aria-valuenow={Math.round(displayedTime)}
            aria-valuetext={`${formatDuration(displayedTime)} of ${formatDuration(effectiveDuration)}`}
            aria-disabled={timelineDisabled}
            onPointerDown={handleTimelinePointerDown}
            onPointerMove={handleTimelinePointerMove}
            onPointerUp={handleTimelinePointerUp}
            onPointerCancel={() => setIsScrubbing(false)}
            onPointerLeave={() => {
              if (!isScrubbing) setHoverPct(null);
            }}
            onKeyDown={handleTimelineKeyDown}
            style={
              {
                '--mica-progress-pct': `${progressPct}%`,
                '--mica-hover-pct': `${hoverPct ?? 0}%`,
                '--mica-tooltip-pct': `${clampedTooltipPct}%`,
              } as React.CSSProperties
            }
            className={`group relative flex-1 h-6 flex items-center touch-none focus:outline-none ${
              timelineDisabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
            }`}
          >
            {/* Floating Hover / Scrub Preview Timestamp */}
            {!timelineDisabled && previewSec !== null ? (
              <div className="mica-timeline-tooltip pointer-events-none absolute -top-8 -translate-x-1/2 z-40 px-2 py-0.5 rounded-lg mica-surface-elevated font-tabular text-[11px] font-semibold text-[var(--mica-text)] whitespace-nowrap shadow-lg">
                {formatDuration(previewSec)}
              </div>
            ) : null}

            {/* Track Rail (smoothly expands on hover / scrub) */}
            <div
              className={`mica-timeline-track relative w-full rounded-full overflow-hidden transition-all duration-150 ${
                isScrubbing ? 'h-2' : 'h-1.5 group-hover:h-2'
              }`}
            >
              {/* Hover Preview Ghost Fill */}
              {!timelineDisabled && hoverPct !== null ? (
                <div className="mica-timeline-hover-fill absolute inset-y-0 left-0 rounded-full pointer-events-none" />
              ) : null}

              {/* Active Crystal-Cobalt Progress Fill */}
              <div
                className={`mica-timeline-fill absolute inset-y-0 left-0 rounded-full pointer-events-none transition-shadow duration-150 ${
                  isScrubbing || isPlaying ? 'mica-timeline-fill-active' : ''
                }`}
              />
            </div>

            {/* Interactive Playhead Handle */}
            {!timelineDisabled ? (
              <div
                className={`mica-timeline-thumb pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform duration-150 ${
                  isScrubbing
                    ? 'w-4 h-4 scale-110 mica-timeline-thumb-active'
                    : 'w-3.5 h-3.5 scale-75 opacity-80 group-hover:scale-105 group-hover:opacity-100 group-focus-visible:scale-105 group-focus-visible:opacity-100'
                }`}
              />
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => !isLive && setShowRemaining((v) => !v)}
            title={isLive ? 'Live Broadcast' : showRemaining ? 'Show total duration' : 'Show remaining time'}
            className={`font-tabular text-[11px] w-11 text-left shrink-0 transition-colors ${
              isLive
                ? 'text-[var(--mica-accent)] font-bold uppercase tracking-wider'
                : 'text-[var(--mica-text-muted)] hover:text-[var(--mica-text)] cursor-pointer'
            }`}
          >
            {isLive
              ? 'LIVE'
              : showRemaining && effectiveDuration > 0
                ? `-${formatDuration(remainingSec)}`
                : formatDuration(effectiveDuration)}
          </button>
        </div>
      </div>

      {/* Right: Lyrics, Queue, Side Panel & Interactive Volume */}
      <div className="flex items-center justify-end gap-1.5 w-[28%] max-w-[300px]">
        {sleepTimerSec !== null ? (
          <span className="hidden xl:inline-flex items-center gap-1 font-tabular text-[11px] text-[var(--mica-accent)] mr-1 whitespace-nowrap">
            <MicaSleepMoonIcon className="w-3.5 h-3.5" />
            {formatDuration(sleepTimerSec)}
          </span>
        ) : null}

        <button
          type="button"
          onClick={() => toggleDrawer('lyrics')}
          aria-label="Toggle synced lyrics"
          title="Synced Lyrics"
          className={`w-9 h-9 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
            activeDrawer === 'lyrics'
              ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)]'
              : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
          }`}
        >
          <MicaLyricsIcon className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer('queue')}
          aria-label="Toggle playback queue"
          title="Queue"
          className={`w-9 h-9 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
            activeDrawer === 'queue'
              ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)]'
              : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
          }`}
        >
          <MicaQueueIcon className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setRightPanelOpen(!rightPanelOpen)}
          aria-label="Toggle Now Playing side panel"
          title="Now Playing Side Panel"
          className={`hidden lg:flex w-9 h-9 items-center justify-center rounded-lg transition-colors cursor-pointer ${
            rightPanelOpen
              ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)]'
              : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
          }`}
        >
          <PanelRight className="w-4 h-4" />
        </button>

        <div className="hidden md:flex items-center gap-2 ml-2 pl-2 border-l border-[var(--mica-border)]">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] transition-colors cursor-pointer"
          >
            {muted || volume === 0 ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <div
            ref={volumeRef}
            role="slider"
            tabIndex={0}
            aria-label="Volume"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(volumePct)}
            onPointerDown={handleVolumePointerDown}
            onPointerMove={handleVolumePointerMove}
            onPointerUp={handleVolumePointerUp}
            onPointerCancel={() => setIsDraggingVolume(false)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                e.preventDefault();
                setVolume(Math.min(1, effectiveVolume + 0.05));
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                e.preventDefault();
                setVolume(Math.max(0, effectiveVolume - 0.05));
              }
            }}
            style={{ '--mica-progress-pct': `${volumePct}%` } as React.CSSProperties}
            className="group relative w-20 h-6 flex items-center touch-none cursor-pointer focus:outline-none"
          >
            <div className="mica-timeline-track relative w-full h-1.5 group-hover:h-2 rounded-full overflow-hidden transition-all duration-150">
              <div className="mica-timeline-fill absolute inset-y-0 left-0 rounded-full pointer-events-none" />
            </div>
            <div
              className={`mica-timeline-thumb pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full transition-transform duration-150 ${
                isDraggingVolume
                  ? 'scale-115 mica-timeline-thumb-active'
                  : 'scale-0 group-hover:scale-100 group-focus-visible:scale-100'
              }`}
            />
          </div>
        </div>
      </div>
    </footer>
    </>
  );
};

