import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  Heart,
  Pause,
  Play,
  Repeat1,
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
import { TrackArtwork } from './TrackArtwork';
import { formatDuration } from './TrackRow';

export const NowPlayingModal: React.FC = () => {
  const {
    nowPlayingOpen,
    setNowPlayingOpen,
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    shuffle,
    repeat,
    favoriteIds,
    offlineTrackIds,
    lyrics,
    autoplayBlocked,
    clearAutoplayBlocked,
    playTrack,
    togglePlay,
    playNext,
    playPrev,
    seekTo,
    toggleShuffle,
    cycleRepeat,
    toggleFavorite,
    toggleOfflineTrack,
    shareTrack,
    toggleDrawer,
    sleepTimerSec,
    setSleepTimerMinutes,
  } = useMica();

  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const touchStartYRef = useRef(0);
  const touchStartTimeRef = useRef(0);

  if (!nowPlayingOpen || !currentTrack) return null;

  const isFav = favoriteIds.has(currentTrack.id);
  const isOffline = offlineTrackIds.has(currentTrack.id);
  const isLive = Boolean(currentTrack.isLive || currentTrack.id === 'radio:kodai-fm-100-5');
  const effectiveDuration = isLive ? 0 : duration > 0 ? duration : currentTrack.durationSec || 0;
  const pct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;

  const handleTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input[type="range"]')) return;
    touchStartYRef.current = e.touches[0].clientY;
    touchStartTimeRef.current = Date.now();
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDragging) return;
    const delta = Math.max(0, e.touches[0].clientY - touchStartYRef.current);
    setDragY(delta);
  };

  const handleTouchEnd = () => {
    if (!isDragging) return;
    const elapsed = Math.max(1, Date.now() - touchStartTimeRef.current);
    const velocity = dragY / elapsed;
    setIsDragging(false);
    if (dragY > 80 || velocity > 0.4) {
      setDragY(0);
      setNowPlayingOpen(false);
    } else {
      setDragY(0);
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return;
    touchStartYRef.current = e.clientY;
    touchStartTimeRef.current = Date.now();
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || e.pointerType === 'touch') return;
    const delta = Math.max(0, e.clientY - touchStartYRef.current);
    setDragY(delta);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging || e.pointerType === 'touch') return;
    handleTouchEnd();
  };

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      style={{
        overscrollBehavior: 'none',
        transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
        opacity: dragY > 0 ? Math.max(0.25, 1 - dragY / 420) : 1,
        transition: isDragging ? 'none' : 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease',
      }}
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-2xl flex flex-col p-5 sm:p-8 overflow-hidden lg:overflow-y-auto touch-none lg:touch-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Now Playing"
    >
      {/* Mobile Drag Pill (touch-none to block pull-to-refresh) */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="touch-none pt-1 pb-3 -mt-2 flex flex-col items-center cursor-grab active:cursor-grabbing shrink-0"
      >
        <div className="w-10 h-1 rounded-full bg-white/30 mb-3 md:hidden" />
        {/* Top Bar */}
        <div className="max-w-5xl w-full mx-auto flex items-center justify-between">
        <button
          type="button"
          onClick={() => setNowPlayingOpen(false)}
          className="w-10 h-10 rounded-full mica-surface flex items-center justify-center text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
          aria-label="Minimize Now Playing"
        >
          <ChevronDown className="w-5 h-5" />
        </button>
        <div className="text-center">
          <div className="text-[10px] uppercase tracking-widest text-[var(--mica-text-muted)] font-semibold">
            Playing from MICA
          </div>
          <div className="text-xs font-semibold text-[var(--mica-text)] truncate max-w-[220px]">
            {currentTrack.album || 'Single'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setNowPlayingOpen(false);
            toggleDrawer('queue');
          }}
          className="w-11 h-11 rounded-full mica-surface flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
          aria-label="Open Queue"
        >
          <MicaQueueIcon className="w-4 h-4" />
        </button>
      </div>
      </div>

      {/* Main Split Stage (Artwork + Controls | Desktop-Only Live Lyrics) */}
      <div className="max-w-5xl w-full mx-auto flex-1 grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
        <div className="flex flex-col items-center space-y-6">
          <div
            className={`touch-none relative w-64 h-64 sm:w-80 sm:h-80 rounded-3xl overflow-hidden border border-white/15 shadow-2xl transition-transform duration-500 ${
              isPlaying ? 'scale-100' : 'scale-95 opacity-90'
            }`}
          >
            <TrackArtwork
              src={currentTrack.artworkUrl}
              alt={currentTrack.title}
              className="w-full h-full"
            />
            {autoplayBlocked ? (
              <button
                type="button"
                onClick={() => {
                  clearAutoplayBlocked();
                  void playTrack(currentTrack);
                }}
                className="absolute inset-0 bg-black/65 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-white cursor-pointer"
              >
                <span className="w-16 h-16 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] flex items-center justify-center shadow-xl">
                  <Play className="w-7 h-7 fill-current ml-0.5" />
                </span>
                <span className="text-xs font-bold uppercase tracking-wider">
                  Tap to Play
                </span>
              </button>
            ) : null}
          </div>

          <div className="w-full max-w-sm space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white line-clamp-2 leading-snug">
                  {currentTrack.title}
                </h2>
                <p className="text-sm text-white/70 truncate mt-0.5">{currentTrack.artist}</p>
              </div>
              <button
                type="button"
                onClick={() => void toggleFavorite(currentTrack)}
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer ${
                  isFav ? 'text-pink-400' : 'text-white/70 hover:text-white'
                }`}
              >
                <Heart className={`w-5 h-5 ${isFav ? 'fill-current' : ''}`} />
              </button>
            </div>

            {/* Seek Slider */}
            <div className="space-y-1.5">
              <input
                type="range"
                min={0}
                max={effectiveDuration || 1}
                disabled={isLive}
                value={isLive ? 1 : Math.min(currentTime, effectiveDuration || 1)}
                onChange={(e) => !isLive && seekTo(Number(e.target.value))}
                style={{
                  background: isLive
                    ? 'var(--mica-accent)'
                    : `linear-gradient(to right, var(--mica-accent) ${pct}%, rgba(255,255,255,0.2) ${pct}%)`,
                }}
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-[var(--mica-accent)] disabled:cursor-default"
              />
              <div className="flex justify-between text-[11px] font-tabular text-white/60">
                <span>{isLive ? 'LIVE STREAM' : formatDuration(currentTime)}</span>
                <span className={isLive ? 'text-[var(--mica-accent)] font-bold' : ''}>
                  {isLive ? '100.5 FM' : formatDuration(effectiveDuration)}
                </span>
              </div>
            </div>

            {/* Transport */}
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={toggleShuffle}
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer ${
                  shuffle ? 'text-[var(--mica-accent)]' : 'text-white/60 hover:text-white'
                }`}
              >
                <MicaDiceShuffleIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={playPrev}
                className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
              >
                <MicaPrevIcon className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                className="w-14 h-14 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 transition-transform cursor-pointer shadow-xl"
              >
                {isPlaying ? (
                  <Pause className="w-6 h-6 fill-current" />
                ) : (
                  <Play className="w-6 h-6 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={playNext}
                className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
              >
                <MicaNextIcon className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={cycleRepeat}
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer ${
                  repeat !== 'off' ? 'text-[var(--mica-accent)]' : 'text-white/60 hover:text-white'
                }`}
              >
                {repeat === 'one' ? (
                  <Repeat1 className="w-4 h-4" />
                ) : (
                  <MicaLoopIcon className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Utility Actions */}
            <div className="flex items-center justify-center gap-5 pt-2 text-white/70">
              <button
                type="button"
                onClick={() => void toggleOfflineTrack(currentTrack)}
                className={`inline-flex items-center gap-1.5 text-xs cursor-pointer ${
                  isOffline ? 'text-[var(--mica-accent)]' : 'hover:text-white'
                }`}
              >
                <MicaDownloadIcon className="w-4 h-4" />
                {isOffline ? 'Saved' : 'Download'}
              </button>
              <button
                type="button"
                onClick={() => setSleepTimerMinutes(sleepTimerSec ? 0 : 30)}
                className={`inline-flex items-center gap-1.5 text-xs cursor-pointer ${
                  sleepTimerSec ? 'text-[var(--mica-accent)]' : 'hover:text-white'
                }`}
              >
                <MicaSleepMoonIcon className="w-4 h-4" />
                {sleepTimerSec ? `${Math.ceil(sleepTimerSec / 60)}m` : 'Sleep'}
              </button>
              <button
                type="button"
                onClick={() => void shareTrack(currentTrack)}
                className="inline-flex items-center gap-1.5 text-xs hover:text-white cursor-pointer"
              >
                <MicaShareIcon className="w-4 h-4" />
                Share
              </button>
            </div>
          </div>
        </div>

        {/* Live Synced Lyrics Column (Desktop lg+ ONLY — Zero Lyrics on Mobile) */}
        <div className="hidden lg:block rounded-3xl bg-white/5 border border-white/10 p-6 lg:h-[420px] overflow-y-auto space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/60 mb-2">
            <MicaLyricsIcon className="w-4 h-4 text-[var(--mica-accent)]" />
            Live Lyrics
          </div>
          {lyrics && lyrics.lines.length > 0 ? (
            lyrics.lines.map((line, i) => {
              const nextTime = lyrics.lines[i + 1]?.timeSec ?? Infinity;
              const active = lyrics.synced && currentTime >= line.timeSec && currentTime < nextTime;
              return (
                <button
                  key={`${line.timeSec}-${i}`}
                  type="button"
                  onClick={() => (lyrics.synced ? seekTo(line.timeSec) : undefined)}
                  className={`block w-full text-left text-base sm:text-lg leading-relaxed transition-all cursor-pointer ${
                    active ? 'text-white font-bold scale-[1.01]' : 'text-white/45 hover:text-white/80'
                  }`}
                >
                  {line.text}
                </button>
              );
            })
          ) : (
            <div className="h-full flex items-center justify-center text-sm text-white/50">
              No synced lyrics available for this track.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
