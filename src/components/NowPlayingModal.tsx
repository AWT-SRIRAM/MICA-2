import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Heart,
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
import { MicaSeekBar } from './MicaSeekBar';
import { TrackArtwork } from './TrackArtwork';
import { formatDuration } from './TrackRow';

export const NowPlayingModal: React.FC = () => {
  const {
    nowPlayingOpen,
    setNowPlayingOpen,
    currentTrack,
    queue,
    favorites,
    isPlaying,
    currentTime,
    duration,
    volume,
    muted,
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
    setVolume,
    toggleMute,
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
  const [rightTab, setRightTab] = useState<'upnext' | 'lyrics'>('upnext');
  const touchStartYRef = useRef(0);
  const touchStartTimeRef = useRef(0);

  const upNextTracks = useMemo(() => {
    if (!currentTrack) return [];
    const seen = new Set<string>([currentTrack.id]);
    const list = [];
    for (const item of [...queue, ...favorites]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      list.push(item);
      if (list.length >= 25) break;
    }
    return list;
  }, [currentTrack, favorites, queue]);

  if (!nowPlayingOpen || !currentTrack) return null;

  const isFav = favoriteIds.has(currentTrack.id);
  const isOffline = offlineTrackIds.has(currentTrack.id);
  const isLive = Boolean(currentTrack.isLive || currentTrack.id === 'radio:kodai-fm-100-5');
  const effectiveDuration = isLive ? 0 : duration > 0 ? duration : currentTrack.durationSec || 0;

  const proxiedBackdropUrl = currentTrack.artworkUrl
    ? currentTrack.artworkUrl.startsWith('https://')
      ? `/api/music/artwork?url=${encodeURIComponent(currentTrack.artworkUrl)}`
      : currentTrack.artworkUrl
    : '';

  const handleTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-mica-seekbar], button, input, [data-scrollable-pane]')) return;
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
      className="fixed inset-0 z-50 h-[100dvh] w-full flex flex-col overflow-hidden select-none touch-none lg:touch-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Now Playing"
    >
      {/* Full-Bleed Ambient Artwork Backdrop */}
      <div className="absolute inset-0 -z-10 overflow-hidden bg-[var(--mica-canvas)] pointer-events-none">
        {proxiedBackdropUrl ? (
          <img
            src={proxiedBackdropUrl}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-cover scale-125 blur-3xl opacity-35 saturate-150"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-[#12070C]/78 to-[#090407]/94 [data-theme='light']_&:from-white/75 [data-theme='light']_&:via-white/85 [data-theme='light']_&:to-white/95 [data-theme='white-liquid-glass']_&:from-white/70 [data-theme='white-liquid-glass']_&:via-white/82 [data-theme='white-liquid-glass']_&:to-white/92" />
      </div>

      {/* Responsive Top Header Bar */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="touch-none max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-10 pt-3 pb-2 shrink-0 flex flex-col items-center cursor-grab active:cursor-grabbing"
      >
        <div className="w-11 h-1 rounded-full bg-white/35 mb-2.5 md:hidden" />
        <div className="w-full flex items-center justify-between">
          <button
            type="button"
            onClick={() => setNowPlayingOpen(false)}
            className="w-10 h-10 rounded-full mica-surface flex items-center justify-center text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
            aria-label="Minimize Now Playing"
            title="Minimize (Esc)"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
          <div className="text-center min-w-0 px-2">
            <div className="text-[10px] uppercase tracking-widest text-white/60 font-semibold">
              Playing from MICA
            </div>
            <div className="text-xs font-semibold text-white truncate max-w-[220px] sm:max-w-[320px]">
              {currentTrack.album || 'Single'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setNowPlayingOpen(false);
              toggleDrawer('queue');
            }}
            className="w-10 h-10 rounded-full mica-surface flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
            aria-label="Open Queue"
          >
            <MicaQueueIcon className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Balanced PC 2-Column Stage & Mobile 100dvh Edge-Proportioned Stage */}
      <div className="max-w-6xl w-full mx-auto flex-1 min-h-0 px-5 sm:px-8 lg:px-10 pb-[max(env(safe-area-inset-bottom),20px)] lg:pb-8 flex flex-col justify-between lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(340px,0.92fr)] lg:gap-12 xl:gap-16 lg:items-center">
        {/* Left / Mobile Full Column: Hero Art + Controls */}
        <div className="flex-1 lg:flex-none flex flex-col items-center justify-evenly lg:justify-center gap-4 sm:gap-5 min-h-0 w-full">
          <div className="touch-none relative w-[min(86vw,390px)] max-h-[43dvh] lg:w-[min(46vh,460px)] xl:w-[min(50vh,500px)] lg:max-h-none aspect-square rounded-2xl sm:rounded-3xl overflow-hidden border border-white/15 shadow-[0_24px_70px_rgba(0,0,0,0.6)] shrink-0">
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

          {/* Controls Block */}
          <div className="w-full max-w-[420px] lg:max-w-[500px] mx-auto flex flex-col gap-3.5 sm:gap-4 shrink-0">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white line-clamp-2 leading-snug">
                  {currentTrack.title}
                </h2>
                <p className="text-sm text-white/75 truncate mt-0.5">{currentTrack.artist}</p>
              </div>
              <button
                type="button"
                onClick={() => void toggleFavorite(currentTrack)}
                aria-label={isFav ? 'Remove from favorites' : 'Save to favorites'}
                className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-90 ${
                  isFav ? 'text-rose-400' : 'text-white/70 hover:text-white'
                }`}
              >
                <Heart className={`w-5 h-5 ${isFav ? 'fill-current' : ''}`} />
              </button>
            </div>

            {/* Exact MICA Android 4px SeekBar */}
            <MicaSeekBar
              currentTime={currentTime}
              duration={effectiveDuration}
              isLive={isLive}
              onSeek={seekTo}
            />

            {/* Transport */}
            <div className="flex items-center justify-between pt-0.5">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label="Shuffle"
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer ${
                  shuffle ? 'text-[var(--mica-accent)]' : 'text-white/65 hover:text-white'
                }`}
              >
                <MicaDiceShuffleIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={playPrev}
                aria-label="Previous track"
                className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
              >
                <MicaPrevIcon className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-16 h-16 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer shadow-xl"
              >
                {isPlaying ? (
                  <Pause className="w-7 h-7 fill-current" />
                ) : (
                  <Play className="w-7 h-7 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={playNext}
                aria-label="Next track"
                className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
              >
                <MicaNextIcon className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={cycleRepeat}
                aria-label={`Repeat: ${repeat}`}
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer ${
                  repeat !== 'off' ? 'text-[var(--mica-accent)]' : 'text-white/65 hover:text-white'
                }`}
              >
                {repeat === 'one' ? (
                  <Repeat1 className="w-4 h-4" />
                ) : (
                  <MicaLoopIcon className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Utility Actions + Desktop Volume */}
            <div className="flex items-center justify-center lg:justify-between gap-5 pt-1 text-white/75">
              <div className="flex items-center gap-5">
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

              <div className="hidden lg:flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  className="text-white/75 hover:text-white cursor-pointer"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={muted ? 0 : volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  aria-label="Volume"
                  className="mica-range w-24"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Right Stage (lg+ ONLY — Zero Lyrics or Extra Column on Mobile) */}
        <div className="hidden lg:flex lg:flex-col h-[min(76vh,640px)] rounded-3xl bg-white/[0.06] border border-white/12 backdrop-blur-xl overflow-hidden">
          <div className="flex items-center gap-2 px-5 pt-4 pb-3 border-b border-white/10 shrink-0">
            <button
              type="button"
              onClick={() => setRightTab('upnext')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                rightTab === 'upnext'
                  ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                  : 'text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              <MicaQueueIcon className="w-3.5 h-3.5" />
              Up Next ({upNextTracks.length})
            </button>
            <button
              type="button"
              onClick={() => setRightTab('lyrics')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                rightTab === 'lyrics'
                  ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                  : 'text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              <MicaLyricsIcon className="w-3.5 h-3.5" />
              Lyrics
            </button>
          </div>

          <div
            data-scrollable-pane="true"
            className="flex-1 min-h-0 overflow-y-auto p-4 space-y-1.5"
          >
            {rightTab === 'upnext' ? (
              upNextTracks.length > 0 ? (
                upNextTracks.map((item) => {
                  const itemFav = favoriteIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => playTrack(item, [item, ...upNextTracks])}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          playTrack(item, [item, ...upNextTracks]);
                        }
                      }}
                      className="flex items-center gap-3 p-2 rounded-xl hover:bg-white/10 transition-colors cursor-pointer group"
                    >
                      <div className="w-11 h-11 rounded-lg overflow-hidden shrink-0 border border-white/10">
                        <TrackArtwork
                          src={item.artworkUrl}
                          alt={item.title}
                          className="w-full h-full"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-white truncate group-hover:text-[var(--mica-accent)]">
                          {item.title}
                        </div>
                        <div className="text-xs text-white/60 truncate">{item.artist}</div>
                      </div>
                      <span className="text-[11px] tabular-nums text-white/50 shrink-0">
                        {item.isLive ? 'LIVE' : formatDuration(item.durationSec)}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void toggleFavorite(item);
                        }}
                        aria-label={itemFav ? 'Remove from favorites' : 'Save to favorites'}
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                          itemFav ? 'text-rose-400' : 'text-white/50 hover:text-white'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${itemFav ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-white/50">
                  Play any Tamil song or playlist to populate Up Next.
                </div>
              )
            ) : lyrics && lyrics.lines.length > 0 ? (
              <div className="space-y-3 p-2">
                {lyrics.lines.map((line, i) => {
                  const nextTime = lyrics.lines[i + 1]?.timeSec ?? Infinity;
                  const active =
                    lyrics.synced && currentTime >= line.timeSec && currentTime < nextTime;
                  return (
                    <button
                      key={`${line.timeSec}-${i}`}
                      type="button"
                      onClick={() => (lyrics.synced ? seekTo(line.timeSec) : undefined)}
                      className={`block w-full text-left text-base leading-relaxed transition-colors cursor-pointer ${
                        active ? 'text-white font-bold' : 'text-white/45 hover:text-white/85'
                      }`}
                    >
                      {line.text}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-white/50">
                No synced lyrics available for this track.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
