import React, { useState } from 'react';
import { Heart, ListPlus, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import type { MusicProvider, Track } from '../shared/types';
import { MicaShareIcon } from './MicaIcons';
import { PlayingAudioWaveBars } from './PlayingAudioWaveBars';
import { TrackArtwork } from './TrackArtwork';

export function cleanTrackTitle(title: string): string {
  return (
    title
      .replace(/\s*\(\s*from\s+["']?[^)]*["']?\s*\)/gi, '')
      .replace(/\s*\[\s*from\s+["']?[^\]]*["']?\s*\]/gi, '')
      .trim() || title
  );
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatProviderName(provider: MusicProvider): string {
  if (provider === 'jiosaavn') return 'MICA Audio';
  if (provider === 'ytmusic') return 'MICA Stream';
  if (provider === 'invidious') return 'MICA Shield';
  if (provider === 'audius') return 'MICA Live';
  return 'MICA Audio';
}

interface TrackRowProps {
  track: Track;
  index?: number;
  showRank?: boolean;
  contextQueue?: Track[];
  onRemove?: () => void;
  removeLabel?: string;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  index,
  showRank = false,
  contextQueue,
  onRemove,
  removeLabel = 'Remove',
}) => {
  const {
    currentTrack,
    isPlaying,
    playTrack,
    togglePlay,
    favoriteIds,
    toggleFavorite,
    enqueueTrack,
    playlists,
    addToPlaylist,
    createPlaylist,
    shareTrack,
  } = useMica();

  const [menuOpen, setMenuOpen] = useState(false);
  const [quickPlName, setQuickPlName] = useState('');

  const isCurrent = currentTrack?.id === track.id;
  const isFav = favoriteIds.has(track.id);

  const handlePlayClick = () => {
    if (isCurrent) {
      togglePlay();
    } else {
      playTrack(track, contextQueue);
    }
  };

  const handleQuickCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPlName.trim()) return;
    const pl = await createPlaylist(quickPlName.trim());
    await addToPlaylist(pl.id, track);
    setQuickPlName('');
    setMenuOpen(false);
  };

  return (
    <div
      className={`group relative flex items-center gap-3 px-3 py-2.5 rounded-2xl mica-row-interactive ${
        menuOpen ? 'z-50' : 'mica-track-row'
      } ${
        isCurrent
          ? 'mica-selected-glass'
          : 'bg-[var(--mica-surface)]/70 border border-[var(--mica-border)] hover:bg-[var(--mica-surface-hover)] hover:border-[var(--mica-border-strong)]'
      }`}
    >
      {/* Rank #1..#50 (when showRank) or Desktop Index */}
      {showRank && typeof index === 'number' ? (
        <span
          className={`w-7 shrink-0 text-center font-display text-xs font-bold tabular-nums ${
            index === 0
              ? 'text-amber-400'
              : index === 1
                ? 'text-zinc-300'
                : index === 2
                  ? 'text-amber-600'
                  : 'text-[var(--mica-accent)]'
          }`}
        >
          #{index + 1}
        </span>
      ) : null}

      {/* Artwork */}
      <button
        type="button"
        onClick={handlePlayClick}
        className="w-12 h-12 shrink-0 rounded-xl overflow-hidden cursor-pointer border border-white/10"
      >
        <TrackArtwork
          src={track.artworkUrl}
          trackId={track.id}
          alt={track.title}
          className="w-full h-full"
          size="sm"
        />
      </button>

      {/* Primary title & artist */}
      <button
        type="button"
        onClick={handlePlayClick}
        className="min-w-0 flex-1 text-left cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          {isCurrent ? <PlayingAudioWaveBars isPlaying={isPlaying} height={13} /> : null}
          <span
            className={`text-sm font-semibold truncate ${
              isCurrent ? 'text-[var(--mica-accent)]' : 'text-[var(--mica-text)]'
            }`}
          >
            {cleanTrackTitle(track.title)}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
          <span className="truncate">{track.artist}</span>
          {track.album ? (
            <>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="truncate hidden sm:inline">{track.album}</span>
            </>
          ) : null}
        </div>
      </button>

      {/* Duration (tabular numerals) */}
      <div className="font-tabular text-xs text-[var(--mica-text-muted)] shrink-0 hidden md:block w-11 text-right">
        {formatDuration(track.durationSec)}
      </div>

      {/* Actions (44x44px Heart + Circular Play button matching samples) */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            void toggleFavorite(track);
          }}
          aria-label={isFav ? 'Remove from favorites' : 'Save to favorites'}
          className={`w-10 h-10 flex items-center justify-center rounded-full transition-transform active:scale-90 cursor-pointer ${
            isFav
              ? 'text-rose-400'
              : 'text-[var(--mica-text-muted)] hover:text-[var(--mica-text)]'
          }`}
        >
          <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
        </button>

        <button
          type="button"
          onClick={handlePlayClick}
          aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            isCurrent
              ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
              : 'bg-white/10 text-[var(--mica-text)] hover:bg-white/20'
          }`}
        >
          {isCurrent && isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void shareTrack(track);
          }}
          aria-label="Share MICA song code"
          title="Share MICA:SONG code"
          className="hidden sm:flex w-9 h-9 items-center justify-center rounded-lg text-[var(--mica-text-muted)] hover:text-[var(--mica-text)] transition-colors cursor-pointer"
        >
          <MicaShareIcon className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            enqueueTrack(track);
          }}
          aria-label="Add to queue"
          title="Add to queue"
          className="hidden sm:flex w-9 h-9 items-center justify-center rounded-lg text-[var(--mica-text-muted)] hover:text-[var(--mica-text)] transition-colors cursor-pointer"
        >
          <ListPlus className="w-4 h-4" />
        </button>

        <div className="relative hidden sm:block">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((o) => !o);
            }}
            aria-label="Add to playlist"
            title="Add to playlist"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--mica-text-muted)] hover:text-[var(--mica-text)] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>

          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setMenuOpen(false)}
                aria-hidden="true"
              />
              <div className="absolute right-0 top-10 z-40 w-60 rounded-xl mica-surface-elevated mica-menu-bloom p-2">
                <div className="px-2 py-1.5 text-xs font-medium text-[var(--mica-text-secondary)]">
                  Add to playlist
                </div>
                {playlists.length > 0 ? (
                  <div className="max-h-40 overflow-y-auto space-y-0.5">
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          void addToPlaylist(pl.id, track);
                          setMenuOpen(false);
                        }}
                        className="w-full text-left px-2.5 py-2 rounded-lg text-xs text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] truncate transition-colors cursor-pointer"
                      >
                        {pl.name}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="px-2.5 py-1.5 text-xs text-[var(--mica-text-muted)]">
                    No playlists yet. Create one below.
                  </p>
                )}
                <form
                  onSubmit={handleQuickCreatePlaylist}
                  className="mt-2 pt-2 border-t border-[var(--mica-border)] flex gap-1.5"
                >
                  <input
                    type="text"
                    value={quickPlName}
                    onChange={(e) => setQuickPlName(e.target.value)}
                    placeholder="New playlist…"
                    className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-[var(--mica-text)] focus:outline-none focus:border-[var(--mica-accent)]"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Create
                  </button>
                </form>
              </div>
            </>
          )}
        </div>

        {onRemove ? (
          <button
            type="button"
            onClick={onRemove}
            aria-label={removeLabel}
            title={removeLabel}
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--mica-text-muted)] hover:text-rose-400 transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        ) : null}
      </div>
    </div>
  );
};
