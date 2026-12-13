import React, { useState } from 'react';
import { Copy, Heart, Maximize2, Play, Radio, Trash2, X } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import {
  MicaLyricsIcon,
  MicaQueueIcon,
  MicaShareIcon,
  MicaSleepMoonIcon,
} from './MicaIcons';
import { PlayingAudioWaveBars } from './PlayingAudioWaveBars';
import { TrackArtwork } from './TrackArtwork';
import { formatDuration } from './TrackRow';

type PanelTab = 'now' | 'lyrics' | 'queue';

export const RightNowPlayingPanel: React.FC = () => {
  const {
    rightPanelOpen,
    setRightPanelOpen,
    setNowPlayingOpen,
    currentTrack,
    isPlaying,
    autoplayBlocked,
    togglePlay,
    queue,
    playTrack,
    removeFromQueue,
    clearQueue,
    lyrics,
    lyricsLoading,
    currentTime,
    seekTo,
    favoriteIds,
    toggleFavorite,
    shareTrack,
    sleepTimerSec,
    setSleepTimerMinutes,
    notify,
  } = useMica();

  const [tab, setTab] = useState<PanelTab>('now');

  if (!rightPanelOpen || !currentTrack) return null;

  const isFav = favoriteIds.has(currentTrack.id);
  const isKodai = currentTrack.id === 'radio:kodai-fm-100-5';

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
      className="hidden lg:flex w-[340px] xl:w-[360px] shrink-0 mica-sidebar border-l border-[var(--mica-border)] flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="h-14 px-4 border-b border-[var(--mica-border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {currentTrack.isLive ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--mica-accent)]">
              <span className="w-2 h-2 rounded-full bg-[var(--mica-accent)] animate-pulse" />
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
            title="Close panel"
            aria-label="Close Now Playing"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 3-Tab Switcher (Now · Lyrics · Queue — zero EQ) */}
      <div className="px-4 pt-3 pb-2 shrink-0">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl mica-surface">
          {(
            [
              ['now', 'Now'],
              ['lyrics', 'Lyrics'],
              ['queue', `Queue (${queue.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap truncate cursor-pointer ${
                tab === id
                  ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                  : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 pb-5 pt-2 space-y-5">
        {tab === 'now' && (
          <>
            {/* Large 1:1 Cover Artwork + Cold-Link Play Overlay */}
            <div className="relative aspect-square w-full rounded-2xl overflow-hidden border border-[var(--mica-border-strong)] bg-[var(--mica-surface)] shadow-xl">
              <TrackArtwork
                src={currentTrack.artworkUrl}
                alt={currentTrack.title}
                className="w-full h-full"
              />
              {autoplayBlocked && !isPlaying ? (
                <button
                  type="button"
                  onClick={togglePlay}
                  className="absolute inset-0 bg-black/55 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-white cursor-pointer"
                >
                  <span className="w-16 h-16 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] flex items-center justify-center shadow-2xl hover:scale-105 transition-transform">
                    <Play className="w-7 h-7 fill-current ml-0.5" />
                  </span>
                  <span className="text-xs font-semibold">Tap to Play</span>
                </button>
              ) : null}
            </div>

            {/* Track / Station Metadata + Actions */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <PlayingAudioWaveBars isPlaying={isPlaying} height={14} />
                  <h2 className="font-display text-lg font-bold text-[var(--mica-text)] truncate">
                    {currentTrack.title}
                  </h2>
                </div>
                <p className="text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
                  {currentTrack.artist}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void toggleFavorite(currentTrack)}
                  aria-label="Favorite"
                  className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                    isFav ? 'text-pink-500' : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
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

            {isKodai ? (
              <div className="rounded-xl mica-surface p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-[var(--mica-text-secondary)] min-w-0">
                  <Radio className="w-4 h-4 text-[var(--mica-accent)] shrink-0" />
                  <span className="truncate">Direct link: /kodai</span>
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

            {/* Sleep Timer */}
            <div className="rounded-xl mica-surface p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-[var(--mica-text-secondary)] font-medium">
                  <MicaSleepMoonIcon className="w-3.5 h-3.5" />
                  Sleep Timer
                </span>
                <span className="font-tabular text-[var(--mica-accent)] font-semibold">
                  {sleepTimerSec !== null ? formatDuration(sleepTimerSec) : 'Off'}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {[null, 15, 30, 45, 60].map((min) => {
                  const active =
                    (min === null && sleepTimerSec === null) ||
                    (min !== null && sleepTimerSec !== null && Math.ceil(sleepTimerSec / 60) === min);
                  return (
                    <button
                      key={String(min)}
                      type="button"
                      onClick={() => setSleepTimerMinutes(min)}
                      className={`py-1.5 rounded-lg font-tabular text-[11px] font-medium cursor-pointer ${
                        active
                          ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] font-semibold'
                          : 'bg-[var(--mica-canvas)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                      }`}
                    >
                      {min === null ? 'Off' : `${min}m`}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {tab === 'lyrics' && (
          <div className="space-y-2">
            {lyricsLoading ? (
              <div className="py-12 text-center text-xs text-[var(--mica-text-muted)]">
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
                    className={`block w-full text-left text-sm leading-relaxed px-2 py-1 rounded-lg cursor-pointer ${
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
              <div className="py-12 text-center text-xs text-[var(--mica-text-muted)] flex flex-col items-center gap-2">
                <MicaLyricsIcon className="w-5 h-5" />
                No lyrics found for this track.
              </div>
            )}
          </div>
        )}

        {tab === 'queue' && (
          <div className="space-y-2">
            {queue.length > 1 ? (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={clearQueue}
                  className="text-xs text-[var(--mica-text-secondary)] hover:text-rose-400 cursor-pointer"
                >
                  Clear upcoming
                </button>
              </div>
            ) : null}
            {queue.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--mica-text-muted)] flex flex-col items-center gap-2">
                <MicaQueueIcon className="w-5 h-5" />
                Queue is empty.
              </div>
            ) : (
              queue.map((track) => {
                const active = currentTrack.id === track.id;
                return (
                  <div
                    key={track.id}
                    className={`flex items-center gap-2.5 p-2 rounded-xl ${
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
                        alt={track.title}
                        className="w-9 h-9 rounded-lg shrink-0"
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className={`text-xs font-medium truncate ${active ? 'text-[var(--mica-accent)]' : 'text-[var(--mica-text)]'}`}>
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
        )}
      </div>
    </aside>
  );
};
