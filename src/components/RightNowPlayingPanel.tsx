import React, { useState } from 'react';
import {
  Copy,
  Heart,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Radio,
  Repeat1,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useMica } from '../context/MicaContext';
import {
  MicaLoopIcon,
  MicaLyricsIcon,
  MicaNextIcon,
  MicaPrevIcon,
  MicaQueueIcon,
  MicaShareIcon,
  MicaShuffleIcon,
} from './MicaIcons';
import { MicaSeekBar } from './MicaSeekBar';
import { TrackArtwork } from './TrackArtwork';

type LowerTab = 'upnext' | 'lyrics';

export const RightNowPlayingPanel: React.FC = () => {
  const {
    rightPanelOpen,
    setRightPanelOpen,
    setNowPlayingOpen,
    currentTrack,
    isPlaying,
    isBuffering,
    autoplayBlocked,
    togglePlay,
    stopPlayback,
    playNext,
    playPrev,
    shuffle,
    toggleShuffle,
    repeat,
    cycleRepeat,
    volume,
    muted,
    setVolume,
    toggleMute,
    queue,
    playTrack,
    playRandomTamilSong,
    removeFromQueue,
    clearQueue,
    lyrics,
    lyricsLoading,
    currentTime,
    duration,
    seekTo,
    favoriteIds,
    toggleFavorite,
    shareTrack,
    notify,
    jamRoom,
    isJamHost,
  } = useMica();

  const [lowerTab, setLowerTab] = useState<LowerTab>('upnext');

  if (!rightPanelOpen || !currentTrack) return null;

  const isFav = favoriteIds.has(currentTrack.id);
  const isKodai = currentTrack.id === 'radio:kodai-fm-100-5';
  const isLive = Boolean(
    currentTrack.isLive ||
      currentTrack.id === 'kodai-fm-1005' ||
      currentTrack.id === 'radio:kodai-fm-100-5' ||
      currentTrack.id?.startsWith('radio-')
  );
  const effectiveDuration = isLive ? 0 : duration || currentTrack.durationSec || 0;
  const listenerLocked = Boolean(jamRoom && !isJamHost);
  const effectiveVolume = muted ? 0 : volume;

  const handleCopyKodaiLink = async () => {
    try {
      const link = `${window.location.origin}/kodai`;
      await navigator.clipboard.writeText(link);
      notify('Copied direct Kodai 100.5 FM link.', 'accent');
    } catch {
      notify('Unable to copy link.', 'error');
    }
  };

  return (
    <aside
      aria-label="Now Playing"
      className="hidden md:flex w-[340px] xl:w-[360px] shrink-0 mica-sidebar border-l border-[var(--mica-border)] flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="h-12 px-4 border-b border-[var(--mica-border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {isLive ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--mica-accent)]">
              <span className="w-2 h-2 rounded-full bg-[var(--mica-accent)]" />
              LIVE
            </span>
          ) : (
            <span className="text-xs font-semibold text-[var(--mica-text)] truncate">
              {currentTrack.album || 'Now Playing'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setNowPlayingOpen(true)}
            title="Expand full screen"
            aria-label="Expand full screen"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRightPanelOpen(false)}
            title="Collapse panel"
            aria-label="Close Now Playing"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Mobile-Display Player Stack */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Static Crisp Square Cover Art (No Breathing) */}
        <div className="relative aspect-square w-full max-w-[260px] mx-auto rounded-2xl overflow-hidden border border-[var(--mica-border-strong)] bg-[var(--mica-surface)] shadow-xl">
          <TrackArtwork
            src={currentTrack.artworkUrl}
            trackId={currentTrack.id}
            alt={currentTrack.title}
            className="w-full h-full"
          />
          {autoplayBlocked && !isPlaying ? (
            <button
              type="button"
              onClick={togglePlay}
              className="absolute inset-0 bg-black/55 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-white cursor-pointer"
            >
              <span className="w-14 h-14 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] flex items-center justify-center shadow-2xl">
                <Play className="w-6 h-6 fill-current ml-0.5" />
              </span>
              <span className="text-xs font-semibold">Tap to Play</span>
            </button>
          ) : null}
        </div>

        {/* Title, Artist & Inline Heart */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-[var(--mica-text)] truncate">
              {currentTrack.title}
            </h2>
            <p className="text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
              {isLive ? 'Akashvani Kodai 100.5 FM · LIVE' : currentTrack.artist}
            </p>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => void toggleFavorite(currentTrack)}
              aria-label={isFav ? 'Remove from favorites' : 'Save to favorites'}
              className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                isFav
                  ? 'text-[var(--mica-accent)]'
                  : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
              }`}
            >
              <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => (isKodai ? void handleCopyKodaiLink() : void shareTrack(currentTrack))}
              aria-label="Share"
              title={isKodai ? 'Copy direct Kodai 100.5 FM link' : 'Share track'}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
            >
              {isKodai ? <Copy className="w-4 h-4" /> : <MicaShareIcon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Exact MICA Android SeekBar */}
        <MicaSeekBar
          currentTime={currentTime}
          duration={effectiveDuration}
          isLive={isLive}
          liveLabel="KODAI 100.5 FM · LIVE"
          onSeek={seekTo}
          showTimes
        />

        {/* Transport Row: Shuffle/Dice · Prev · Play/Pause · Next · Repeat · Stop ■ */}
        <div className="flex items-center justify-between gap-1">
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
            aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
            title={shuffle ? 'Shuffle ON' : 'Shuffle OFF'}
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-40 ${
              shuffle
                ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)]'
                : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
            }`}
          >
            <MicaShuffleIcon className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={playPrev}
            disabled={listenerLocked}
            aria-label="Previous track"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer disabled:opacity-40"
          >
            <MicaPrevIcon className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            disabled={listenerLocked}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-11 h-11 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] flex items-center justify-center shadow-lg hover:bg-[var(--mica-accent-hover)] active:scale-95 transition-transform cursor-pointer disabled:opacity-40"
          >
            {isBuffering ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={playNext}
            disabled={listenerLocked}
            aria-label="Next track"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer disabled:opacity-40"
          >
            <MicaNextIcon className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={cycleRepeat}
            disabled={listenerLocked}
            aria-label={`Repeat: ${repeat}`}
            title={`Repeat: ${repeat}`}
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-40 ${
              repeat !== 'off'
                ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)]'
                : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
            }`}
          >
            {repeat === 'one' ? (
              <Repeat1 className="w-4 h-4" />
            ) : (
              <MicaLoopIcon className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={stopPlayback}
            disabled={listenerLocked}
            aria-label="Stop playback"
            title="Stop (S)"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-rose-400 hover:bg-[var(--mica-surface-hover)] cursor-pointer disabled:opacity-40"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        </div>

        {/* Compact Volume Slider */}
        <div className="flex items-center gap-2.5 px-1">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
          >
            {muted || effectiveVolume === 0 ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={effectiveVolume}
            onChange={(e) => setVolume(Number(e.target.value))}
            aria-label="Volume"
            className="flex-1 h-1 accent-[var(--mica-accent)] cursor-pointer"
          />
        </div>

        {isKodai ? (
          <div className="rounded-xl mica-surface px-3 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-[var(--mica-text-secondary)] min-w-0">
              <Radio className="w-3.5 h-3.5 text-[var(--mica-accent)] shrink-0" />
              <span className="truncate">/kodai</span>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyKodaiLink()}
              className="text-xs font-semibold text-[var(--mica-accent)] hover:underline shrink-0 cursor-pointer"
            >
              Copy
            </button>
          </div>
        ) : null}

        {/* Lower Tabs: Up Next (default) | Lyrics */}
        <div className="border-t border-[var(--mica-border)] pt-3 space-y-2.5">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl mica-surface">
            <button
              type="button"
              onClick={() => setLowerTab('upnext')}
              className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                lowerTab === 'upnext'
                  ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                  : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
              }`}
            >
              <MicaQueueIcon className="w-3.5 h-3.5" />
              Up Next
            </button>
            <button
              type="button"
              onClick={() => setLowerTab('lyrics')}
              className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                lowerTab === 'lyrics'
                  ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                  : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
              }`}
            >
              <MicaLyricsIcon className="w-3.5 h-3.5" />
              Lyrics
            </button>
          </div>

          {lowerTab === 'upnext' ? (
            <div className="space-y-1.5">
              {queue.length > 1 ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={clearQueue}
                    className="text-[11px] text-[var(--mica-text-secondary)] hover:text-rose-400 cursor-pointer"
                  >
                    Clear upcoming
                  </button>
                </div>
              ) : null}
              {queue.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--mica-text-muted)]">
                  Queue is empty.
                </div>
              ) : (
                queue.map((track) => {
                  const active = currentTrack.id === track.id;
                  return (
                    <div
                      key={track.id}
                      className={`flex items-center gap-2.5 p-1.5 rounded-xl ${
                        active ? 'mica-selected-glass' : 'hover:bg-[var(--mica-surface-hover)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => playTrack(track, queue)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <TrackArtwork
                          src={track.artworkUrl}
                          trackId={track.id}
                          alt={track.title}
                          className="w-8 h-8 rounded-lg shrink-0"
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div
                            className={`text-xs font-medium truncate ${
                              active ? 'text-[var(--mica-accent)]' : 'text-[var(--mica-text)]'
                            }`}
                          >
                            {track.title}
                          </div>
                          <div className="text-[11px] text-[var(--mica-text-secondary)] truncate">
                            {track.artist}
                          </div>
                        </div>
                      </button>
                      {!active ? (
                        <button
                          type="button"
                          onClick={() => removeFromQueue(track.id)}
                          aria-label="Remove from queue"
                          className="w-7 h-7 flex items-center justify-center text-[var(--mica-text-muted)] hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              {lyricsLoading ? (
                <div className="py-8 text-center text-xs text-[var(--mica-text-muted)]">
                  Loading lyrics…
                </div>
              ) : lyrics && lyrics.lines.length > 0 ? (
                lyrics.lines.map((line, idx) => {
                  const nextTime = lyrics.lines[idx + 1]?.timeSec ?? Infinity;
                  const active = lyrics.synced && currentTime >= line.timeSec && currentTime < nextTime;
                  return (
                    <button
                      key={`${idx}-${line.timeSec}`}
                      type="button"
                      onClick={() => (lyrics.synced ? seekTo(line.timeSec) : undefined)}
                      className={`block w-full text-left text-xs leading-relaxed px-2 py-1 rounded-lg cursor-pointer ${
                        active
                          ? 'text-[var(--mica-accent)] font-semibold bg-[var(--mica-accent-soft)]'
                          : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                      }`}
                    >
                      {line.text}
                    </button>
                  );
                })
              ) : (
                <div className="py-8 text-center text-xs text-[var(--mica-text-muted)]">
                  No lyrics found for this track.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
