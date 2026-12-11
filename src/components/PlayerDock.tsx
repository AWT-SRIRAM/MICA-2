import React from 'react';
import {
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useMica } from '../context/MicaContext';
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
    togglePlay,
    playNext,
    playPrev,
    seekTo,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    favoriteIds,
    toggleFavorite,
    jamRoom,
    isJamHost,
  } = useMica();

  const effectiveDuration = duration || currentTrack?.durationSec || 0;
  const isFav = currentTrack ? favoriteIds.has(currentTrack.id) : false;
  const listenerLocked = Boolean(jamRoom && !isJamHost);

  return (
    <footer
      aria-label="Audio player"
      className="mica-dock h-20 shrink-0 px-4 lg:px-6 flex items-center justify-between gap-4 z-30"
    >
      {/* Left: Now Playing Track Info */}
      <div className="flex items-center gap-3 min-w-0 w-[30%] max-w-[320px]">
        {currentTrack ? (
          <>
            <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 border border-[var(--mica-border)]">
              <TrackArtwork
                src={currentTrack.artworkUrl}
                alt={currentTrack.title}
                className="w-full h-full"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-[var(--mica-text)] truncate">
                {currentTrack.title}
              </div>
              <div className="text-xs text-[var(--mica-text-secondary)] truncate">
                {currentTrack.artist}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void toggleFavorite(currentTrack)}
              aria-label={isFav ? 'Remove from favorites' : 'Save to favorites'}
              className={`w-9 h-9 shrink-0 hidden sm:flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                isFav
                  ? 'text-[var(--mica-accent)]'
                  : 'text-[var(--mica-text-muted)] hover:text-[var(--mica-text)]'
              }`}
            >
              <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
            </button>
          </>
        ) : (
          <div className="text-xs text-[var(--mica-text-muted)] truncate">
            Select a track to start streaming
          </div>
        )}
      </div>

      {/* Center: Transport + Scrubber */}
      <div className="flex-1 max-w-xl flex flex-col items-center gap-1.5">
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={toggleShuffle}
            disabled={listenerLocked}
            aria-label="Toggle shuffle"
            className={`hidden sm:flex w-8 h-8 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-40 ${
              shuffle
                ? 'text-[var(--mica-accent)]'
                : 'text-[var(--mica-text-muted)] hover:text-[var(--mica-text)]'
            }`}
          >
            <Shuffle className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={playPrev}
            disabled={!currentTrack || listenerLocked}
            aria-label="Previous track"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] disabled:opacity-40 transition-colors cursor-pointer"
          >
            <SkipBack className="w-4 h-4 fill-current" />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            disabled={!currentTrack || listenerLocked}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-10 h-10 flex items-center justify-center rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] hover:bg-[var(--mica-accent-hover)] disabled:opacity-40 transition-transform active:scale-95 cursor-pointer"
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
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] disabled:opacity-40 transition-colors cursor-pointer"
          >
            <SkipForward className="w-4 h-4 fill-current" />
          </button>

          <button
            type="button"
            onClick={cycleRepeat}
            disabled={listenerLocked}
            aria-label={`Repeat mode: ${repeat}`}
            className={`hidden sm:flex w-8 h-8 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-40 ${
              repeat !== 'off'
                ? 'text-[var(--mica-accent)]'
                : 'text-[var(--mica-text-muted)] hover:text-[var(--mica-text)]'
            }`}
          >
            {repeat === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
          </button>
        </div>

        {/* Scrubber row with tabular timestamps */}
        <div className="w-full flex items-center gap-2.5">
          <span className="font-tabular text-[11px] text-[var(--mica-text-muted)] w-10 text-right shrink-0">
            {formatDuration(currentTime)}
          </span>
          <input
            type="range"
            aria-label="Seek track position"
            min={0}
            max={Math.max(1, effectiveDuration)}
            step={0.5}
            value={Math.min(currentTime, Math.max(1, effectiveDuration))}
            disabled={!currentTrack || listenerLocked}
            onChange={(e) => seekTo(Number(e.target.value))}
            className="mica-range flex-1 disabled:opacity-40"
          />
          <span className="font-tabular text-[11px] text-[var(--mica-text-muted)] w-10 shrink-0">
            {formatDuration(effectiveDuration)}
          </span>
        </div>
      </div>

      {/* Right: Lyrics, 10-Band EQ, Queue & Volume */}
      <div className="flex items-center justify-end gap-1.5 w-[28%] max-w-[300px]">
        {sleepTimerSec !== null ? (
          <span className="hidden xl:inline font-tabular text-[11px] text-[var(--mica-accent)] mr-1 whitespace-nowrap">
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
          <Mic2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer('eq')}
          aria-label="Toggle 10-band equalizer"
          title="10-Band EQ & DSP"
          className={`w-9 h-9 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
            activeDrawer === 'eq'
              ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)]'
              : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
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
          <ListMusic className="w-4 h-4" />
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
          <input
            type="range"
            aria-label="Volume"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="mica-range w-20"
          />
        </div>
      </div>
    </footer>
  );
};
