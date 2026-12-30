import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  ChevronDown,
  Heart,
  MoreVertical,
  Pause,
  Play,
  Repeat1,
  Square,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useMica } from '../context/MicaContext';
import { isStrictlyTamilTrack } from '../utils/tamilAffinityEngine';
import {
  MicaCastIcon,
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
import { MicaSeekBar } from './MicaSeekBar';
import { TrackArtwork } from './TrackArtwork';
import { formatDuration } from './TrackRow';
import { resolveGatewayUrl } from '../platform/adapter';

export const NowPlayingModal: React.FC = () => {
  const {
    nowPlayingOpen,
    setNowPlayingOpen,
    currentTrack,
    queue,
    favorites,
    isPlaying,
    isBuffering,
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
    autoplayMuted,
    unmuteAutoplay,
    activeDrawer,
    playTrack,
    stopPlayback,
    togglePlay,
    playNext,
    playPrev,
    seekTo,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    activeStreamInfo,
    activeEngine,
    activeYtVideoId,
    attachYouTubeContainer,
    toggleFavorite,
    toggleOfflineTrack,
    shareTrack,
    toggleDrawer,
    sleepTimerSec,
    setSleepTimerMinutes,
  } = useMica();

  const [dragY, setDragY] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [swipeAnim, setSwipeAnim] = useState<'next' | 'prev' | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [sleepSheetOpen, setSleepSheetOpen] = useState(false);
  const [trackInfoOpen, setTrackInfoOpen] = useState(false);
  const [rightTab, setRightTab] = useState<'upnext' | 'lyrics'>('upnext');
  const touchStartXRef = useRef(0);
  const touchStartYRef = useRef(0);
  const touchDeltaXRef = useRef(0);
  const touchStartTimeRef = useRef(0);

  const upNextTracks = useMemo(() => {
    if (!currentTrack) return [];
    const curIdx = queue.findIndex((t) => t.id === currentTrack.id);
    // Start strictly AFTER the active track so just-played songs never reappear as "Next"
    const orderedQueue = curIdx >= 0 ? queue.slice(curIdx + 1) : queue;
    const prevIds = new Set<string>(curIdx > 0 ? queue.slice(0, curIdx).map((t) => t.id) : []);
    const seedIsTamil = isStrictlyTamilTrack(currentTrack);
    const seen = new Set<string>([currentTrack.id, ...prevIds]);
    const list = [];
    for (const item of [...orderedQueue, ...favorites]) {
      if (!item || seen.has(item.id)) continue;
      if (seedIsTamil && !isStrictlyTamilTrack(item)) continue;
      seen.add(item.id);
      list.push(item);
      if (list.length >= 25) break;
    }
    return list;
  }, [currentTrack, favorites, queue]);

  const isSubDrawerOpen = activeDrawer === 'lyrics' || activeDrawer === 'queue';
  const prevDrawerOpenRef = useRef(false);
  const drawerClosedAtRef = useRef(0);

  useEffect(() => {
    if (prevDrawerOpenRef.current && !isSubDrawerOpen) {
      drawerClosedAtRef.current = Date.now();
    }
    prevDrawerOpenRef.current = isSubDrawerOpen;
    if (isSubDrawerOpen) {
      setIsDragging(false);
      setDragY(0);
      setDragX(0);
    }
  }, [isSubDrawerOpen]);

  if (!nowPlayingOpen || !currentTrack) return null;

  const isFav = favoriteIds.has(currentTrack.id);
  const isOffline = offlineTrackIds.has(currentTrack.id);
  const isLive = Boolean(currentTrack.isLive || currentTrack.id === 'radio:kodai-fm-100-5');
  const effectiveDuration = isLive ? 0 : duration > 0 ? duration : currentTrack.durationSec || 0;

  const proxiedBackdropUrl = currentTrack.artworkUrl
    ? currentTrack.artworkUrl.startsWith('/api/')
      ? resolveGatewayUrl(currentTrack.artworkUrl)
      : currentTrack.artworkUrl.startsWith('https://')
        ? resolveGatewayUrl(`/api/music/artwork?url=${encodeURIComponent(currentTrack.artworkUrl)}`)
        : currentTrack.artworkUrl
    : '';

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isSubDrawerOpen || Date.now() - drawerClosedAtRef.current < 260) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-mica-seekbar], button, input, [data-scrollable-pane]')) return;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
    touchDeltaXRef.current = 0;
    touchStartTimeRef.current = Date.now();
    setIsDragging(true);
  };

  const triggerTrackSwitch = (dir: 'next' | 'prev') => {
    setSwipeAnim(dir);
    if (dir === 'next') playNext();
    else playPrev();
    window.setTimeout(() => setSwipeAnim(null), 320);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDragging || isSubDrawerOpen || Date.now() - drawerClosedAtRef.current < 260) return;
    const dx = e.touches[0].clientX - touchStartXRef.current;
    const dy = Math.max(0, e.touches[0].clientY - touchStartYRef.current);
    touchDeltaXRef.current = dx;
    if (Math.abs(dx) > Math.abs(dy) + 8) {
      setDragX(Math.max(-140, Math.min(140, dx)));
    } else if (Math.abs(dx) <= dy + 12) {
      setDragY(dy);
    }
  };

  const handleTouchEnd = () => {
    if (!isDragging || isSubDrawerOpen || Date.now() - drawerClosedAtRef.current < 260) {
      setIsDragging(false);
      setDragY(0);
      setDragX(0);
      return;
    }
    const dx = touchDeltaXRef.current;
    const elapsed = Math.max(1, Date.now() - touchStartTimeRef.current);
    const velocity = dragY / elapsed;
    setIsDragging(false);
    setDragX(0);
    if (Math.abs(dx) > 55 && Math.abs(dx) > dragY * 1.2) {
      setDragY(0);
      triggerTrackSwitch(dx < 0 ? 'next' : 'prev');
      return;
    }
    if (dragY > 70 || velocity > 0.35) {
      setDragY(0);
      setNowPlayingOpen(false);
    } else {
      setDragY(0);
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch' || isSubDrawerOpen || Date.now() - drawerClosedAtRef.current < 260) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-mica-seekbar], button, input, [data-scrollable-pane]')) return;
    touchStartXRef.current = e.clientX;
    touchStartYRef.current = e.clientY;
    touchDeltaXRef.current = 0;
    touchStartTimeRef.current = Date.now();
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || e.pointerType === 'touch' || isSubDrawerOpen || Date.now() - drawerClosedAtRef.current < 260) return;
    const dx = e.clientX - touchStartXRef.current;
    const dy = Math.max(0, e.clientY - touchStartYRef.current);
    touchDeltaXRef.current = dx;
    if (Math.abs(dx) > Math.abs(dy) + 8) {
      setDragX(Math.max(-140, Math.min(140, dx)));
    } else {
      setDragY(dy);
    }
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
      className="fixed inset-0 z-50 h-full w-full flex flex-col overflow-hidden select-none touch-none lg:touch-auto"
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
        {autoplayMuted ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              unmuteAutoplay();
            }}
            className="mb-2 px-4 py-1.5 rounded-full bg-rose-500/25 border border-rose-400/50 text-xs font-semibold text-rose-100 flex items-center gap-2 cursor-pointer hover:bg-rose-500/35 transition-colors"
          >
            <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse" />
            Tap here to unmute audio
          </button>
        ) : null}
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
          <div className="relative">
            <button
              type="button"
              onClick={() => setTrackInfoOpen(true)}
              className="w-10 h-10 rounded-full mica-surface flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
              aria-label="Track Info"
              title="Track Info"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Balanced PC 2-Column Stage & Mobile 100dvh Edge-Proportioned Stage */}
      <div className="max-w-6xl w-full mx-auto flex-1 min-h-0 px-5 sm:px-8 lg:px-10 pb-[max(env(safe-area-inset-bottom),20px)] lg:pb-8 flex flex-col justify-between lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(340px,0.92fr)] lg:gap-12 xl:gap-16 lg:items-center">
        {/* Left / Mobile Full Column: Hero Art + Controls */}
        <div className="flex-1 lg:flex-none flex flex-col items-center justify-evenly lg:justify-center gap-4 sm:gap-5 min-h-0 w-full">
          <div
            key={currentTrack.id}
            style={{
              transform: dragX !== 0 ? `translateX(${dragX}px) rotate(${dragX * 0.03}deg)` : undefined,
              opacity: dragX !== 0 ? Math.max(0.45, 1 - Math.abs(dragX) / 260) : 1,
              transition: isDragging ? 'none' : 'transform 300ms cubic-bezier(0.16, 1, 0.3, 1), opacity 250ms ease',
            }}
            className={`touch-none relative w-[min(82vw,360px)] max-h-[38vh] lg:w-[min(36vh,380px)] xl:w-[min(42vh,440px)] min-w-[200px] min-h-[200px] aspect-square rounded-2xl sm:rounded-3xl overflow-hidden border border-white/15 shrink-0 ${
              swipeAnim === 'next' ? 'mica-slide-in-right' : swipeAnim === 'prev' ? 'mica-slide-in-left' : ''
            } ${isPlaying ? 'scale-100 shadow-[0_24px_70px_rgba(0,0,0,0.6)]' : 'scale-[0.92] opacity-90 shadow-[0_12px_36px_rgba(0,0,0,0.45)]'}`}
          >
            {activeEngine === 'yt-iframe' && activeYtVideoId ? (
              <div
                ref={attachYouTubeContainer}
                className="w-full h-full min-w-[200px] min-h-[200px] bg-black"
              />
            ) : (
              <TrackArtwork
                src={currentTrack.artworkUrl}
                alt={currentTrack.title}
                className="w-full h-full"
              />
            )}
            {activeEngine !== 'yt-iframe' && (autoplayBlocked || autoplayMuted || (currentTrack.id === 'radio:kodai-fm-100-5' && !isPlaying && !isBuffering)) ? (
              <button
                type="button"
                onClick={() => {
                  const wasPlayingMuted = autoplayMuted && isPlaying;
                  clearAutoplayBlocked();
                  unmuteAutoplay();
                  if (!wasPlayingMuted) {
                    void playTrack(currentTrack);
                  }
                }}
                className="absolute inset-0 bg-black/65 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-white cursor-pointer"
              >
                <span className="w-16 h-16 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] flex items-center justify-center shadow-xl">
                  <Play className="w-7 h-7 fill-current ml-0.5" />
                </span>
                <span className="text-xs font-bold uppercase tracking-wider">
                  {autoplayMuted ? 'Tap to Unmute' : 'Tap to Play'}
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
                <MicaShuffleIcon className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => triggerTrackSwitch('prev')}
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
                onClick={() => triggerTrackSwitch('next')}
                aria-label="Next track"
                className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
              >
                <MicaNextIcon className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={() => setSleepSheetOpen(true)}
                aria-label="Sleep Timer"
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer ${
                  sleepTimerSec ? 'text-[var(--mica-accent)]' : 'text-white/65 hover:text-white'
                }`}
              >
                <MicaSleepMoonIcon className="w-4 h-4" />
              </button>
            </div>

            {/* Utility Actions (Cast, Lyrics, Download, Share) + Desktop Volume */}
            <div className="flex items-center justify-between lg:justify-between gap-4 pt-1 text-white/75">
              <div className="flex items-center justify-between w-full lg:w-auto lg:gap-5">
                <button
                  type="button"
                  onClick={() => void shareTrack(currentTrack)}
                  aria-label="Cast or Share Device"
                  title="Cast / Share"
                  className="w-9 h-9 rounded-full flex items-center justify-center hover:text-white cursor-pointer"
                >
                  <MicaCastIcon className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
                      setRightTab('lyrics');
                    } else {
                      toggleDrawer('lyrics');
                    }
                  }}
                  aria-label="Lyrics"
                  title="Lyrics"
                  className="w-9 h-9 rounded-full flex items-center justify-center hover:text-white cursor-pointer"
                >
                  <MicaLyricsIcon className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void toggleOfflineTrack(currentTrack)}
                  aria-label={isOffline ? 'Saved offline' : 'Download'}
                  title={isOffline ? 'Saved offline' : 'Download'}
                  className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
                    isOffline ? 'text-[var(--mica-accent)]' : 'hover:text-white'
                  }`}
                >
                  <MicaDownloadIcon className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void shareTrack(currentTrack)}
                  aria-label="Share"
                  title="Share"
                  className="w-9 h-9 rounded-full flex items-center justify-center hover:text-white cursor-pointer"
                >
                  <MicaShareIcon className="w-4 h-4" />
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

            {/* Mobile Queue Pill Card (matching S:\mica\samples) */}
            <button
              type="button"
              onClick={() => {
                toggleDrawer('queue');
              }}
              className="lg:hidden w-full rounded-2xl bg-white/[0.08] border border-white/12 px-4 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-white/[0.12] transition-colors"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white">
                  Queue · {upNextTracks.length + 1} songs
                </div>
                <div className="text-[11px] text-white/65 truncate">
                  Next: {upNextTracks[0]?.title || 'Auto Radio'}
                </div>
              </div>
              <MicaQueueIcon className="w-4 h-4 text-white/80 shrink-0" />
            </button>
          </div>
        </div>

        {/* Desktop Right Stage (lg+ ONLY — Zero Lyrics or Extra Column on Mobile) */}
        <div className="hidden lg:flex lg:flex-col h-[min(76vh,640px)] rounded-3xl bg-white/[0.06] border border-white/12 overflow-hidden isolate">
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
                upNextTracks.map((item, idx) => {
                  const itemFav = favoriteIds.has(item.id);
                  return (
                    <div
                      key={`${item.id}-${idx}`}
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

      {/* Sleep Timer Bottom Sheet (matching S:\mica\samples) */}
      {sleepSheetOpen ? (
        <div
          onClick={() => setSleepSheetOpen(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#141821] border border-white/15 p-5 space-y-3 shadow-2xl"
          >
            <div className="w-10 h-1 rounded-full bg-white/25 mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">Sleep Timer</h3>
              <button
                type="button"
                onClick={() => setSleepSheetOpen(false)}
                aria-label="Close Sleep Timer"
                className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-white/65">Stop audio playback automatically after:</p>
            <div className="space-y-2 pt-1">
              {[
                { label: '15 minutes', mins: 15 },
                { label: '30 minutes', mins: 30 },
                { label: '45 minutes', mins: 45 },
                { label: '1 hour', mins: 60 },
              ].map((opt) => (
                <button
                  key={opt.mins}
                  type="button"
                  onClick={() => {
                    setSleepTimerMinutes(opt.mins);
                    setSleepSheetOpen(false);
                  }}
                  className="w-full py-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/10 text-sm font-semibold text-white cursor-pointer transition-colors"
                >
                  {opt.label}
                </button>
              ))}
              {sleepTimerSec ? (
                <button
                  type="button"
                  onClick={() => {
                    setSleepTimerMinutes(0);
                    setSleepSheetOpen(false);
                  }}
                  className="w-full py-3 rounded-xl bg-rose-500/20 border border-rose-500/40 text-sm font-semibold text-rose-300 cursor-pointer"
                >
                  Turn off timer
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Track Info Bottom Sheet */}
      {trackInfoOpen ? (() => {
        const isYtIframe = activeStreamInfo?.path === 'iframe' || activeEngine === 'yt-iframe';
        const providerLabel = isYtIframe
          ? 'YouTube'
          : currentTrack.provider === 'jiosaavn'
            ? 'JioSaavn'
            : currentTrack.provider === 'ytmusic' || currentTrack.provider === 'invidious'
              ? 'YT Music'
              : currentTrack.provider === 'audius'
                ? 'Audius'
                : currentTrack.provider;
        const codecFormat = isYtIframe
          ? 'YouTube IFrame'
          : (() => {
              const c = (activeStreamInfo?.codec || '').toUpperCase();
              if (c === 'OPUS') return 'Opus';
              if (c === 'AAC') return 'AAC / M4A';
              if (c === 'FLAC') return 'FLAC';
              if (c === 'MP3') return 'MP3';
              if (c === 'HLS') return 'HLS Stream';
              return currentTrack.isHls ? 'HLS Stream' : 'AAC / M4A';
            })();
        const bitrateText = isYtIframe
          ? 'Adaptive (Official Player)'
          : activeStreamInfo?.bitrateKbps
            ? `${activeStreamInfo.bitrateKbps} kbps`
            : currentTrack.bitrate || 'Unknown';
        const fidelityHeadline = isYtIframe
          ? 'YouTube IFrame (Official)'
          : codecFormat === 'FLAC'
            ? 'FLAC Lossless'
            : activeStreamInfo?.codec
              ? `${activeStreamInfo.codec} • ${
                  activeStreamInfo.bitrateKbps ? `${activeStreamInfo.bitrateKbps} kbps` : bitrateText
                } (${providerLabel})`
              : `${codecFormat} • ${bitrateText} (${providerLabel})`;
        const signalPathLabel = isYtIframe
          ? 'YouTube IFrame Player API'
          : activeStreamInfo?.path === 'native'
            ? 'Native Direct <audio>'
            : activeStreamInfo?.path === 'webaudio'
              ? 'WebAudio Graph'
              : 'Direct Fallback';
        return (
          <div
            className="fixed inset-0 z-[130] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setTrackInfoOpen(false)}
          >
            <div
              className="w-full sm:max-w-md max-h-[85dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#111520] border border-white/15 p-5 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Drag handle */}
              <div className="w-10 h-1 rounded-full bg-white/25 mx-auto -mt-1 mb-1 sm:hidden" />
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-white">Track Info</h3>
                <button
                  type="button"
                  onClick={() => setTrackInfoOpen(false)}
                  aria-label="Close Track Info"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Artist Card */}
              <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-white/[0.06] border border-white/10">
                <div className="w-10 h-10 rounded-full bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center shrink-0">
                  <User className="w-5 h-5 text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-white/60">Artist</div>
                  <div className="text-sm font-bold text-white break-words">
                    {currentTrack.artist || 'Unknown Artist'}
                  </div>
                </div>
              </div>

              {/* Audio Bitrate & Fidelity Card */}
              <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-white/[0.06] border border-white/10">
                <div className="w-10 h-10 rounded-full bg-[var(--mica-accent)]/20 border border-[var(--mica-accent)]/40 flex items-center justify-center shrink-0">
                  <AudioLines className="w-5 h-5 text-[var(--mica-accent)]" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-white/60">Audio Bitrate &amp; Fidelity</div>
                  <div className="text-sm font-bold text-white break-words">{fidelityHeadline}</div>
                  {currentTrack.fallbackReason ? (
                    <div className="text-[11px] text-amber-300/90 mt-1 break-words">
                      YT fallback: {currentTrack.fallbackReason}
                    </div>
                  ) : null}
                </div>
              </div>

              {/* File Section */}
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-white/50">
                  File
                </div>
                {[
                  ['File', currentTrack.title],
                  ['Location', `${providerLabel} · ${currentTrack.album || 'Single'}`],
                  ['Size', 'Streaming'],
                  ['Date', currentTrack.releaseYear || '—'],
                  ['Subtitle', 'Synced Lyrics (LRCLIB)'],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-start justify-between gap-4 text-xs">
                    <span className="text-white/55 shrink-0">{k}</span>
                    <span className="text-white/90 text-right break-words min-w-0">{v}</span>
                  </div>
                ))}
              </div>

              {/* Media Section */}
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-white/50">
                  Media
                </div>
                {[
                  ['Format', codecFormat],
                  ['Bitrate', bitrateText],
                  ['Length', formatDuration(duration || currentTrack.durationSec || 0)],
                  ['Encoding SW', signalPathLabel],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-start justify-between gap-4 text-xs">
                    <span className="text-white/55 shrink-0">{k}</span>
                    <span className="text-white/90 text-right break-words min-w-0">{v}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })() : null}
    </div>
  );
};
