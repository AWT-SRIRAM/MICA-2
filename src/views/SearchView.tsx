import React, { useEffect, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import type { MusicProvider, Track } from '../shared/types';
import { TrackRow } from '../components/TrackRow';

const QUICK_PROMPTS = [
  'Anirudh Tamil',
  'AR Rahman Classics',
  'Arijit Singh Acoustic',
  'The Weeknd',
  'Coldplay',
  'Yuvan Shankar Raja',
  'Lo-Fi Study Beats',
];

interface SearchViewProps {
  initialQuery: string;
}

export const SearchView: React.FC<SearchViewProps> = ({ initialQuery }) => {
  const [query, setQuery] = useState(initialQuery);
  const [provider, setProvider] = useState<'all' | MusicProvider>('all');
  const [loading, setLoading] = useState(false);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [resolvedSpotify, setResolvedSpotify] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setTracks([]);
      setHasSearched(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          q: trimmed,
          provider,
          limit: '18',
        });
        const res = await fetch(`/api/music/search?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = (await res.json()) as {
          tracks?: Track[];
          resolvedFromSpotify?: boolean;
          error?: string;
        };
        if (!res.ok) {
          setError(data.error || 'Search request failed.');
          setTracks([]);
        } else {
          setTracks(Array.isArray(data.tracks) ? data.tracks : []);
          setResolvedSpotify(Boolean(data.resolvedFromSpotify));
          setHasSearched(true);
        }
      } catch (err) {
        if ((err as { name?: string }).name !== 'AbortError') {
          setError('Unable to reach the music gateway.');
        }
      } finally {
        setLoading(false);
      }
    }, 320);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, provider]);

  return (
    <div className="space-y-6 pb-10">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold text-[var(--mica-text)]">
          Unified Search Hub
        </h1>
        <p className="text-xs text-[var(--mica-text-secondary)]">
          Search across JioSaavn, YouTube Music, and iTunes — or paste a Spotify track link for
          instant lookup
        </p>
      </div>

      {/* Search Bar & Provider Filter */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--mica-text-muted)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search songs, artists, albums, or paste a Spotify URL…"
            aria-label="Search music"
            className="w-full pl-11 pr-10 py-3 rounded-xl mica-surface text-sm text-[var(--mica-text)] placeholder:text-[var(--mica-text-muted)] focus:outline-none focus:border-[var(--mica-accent)]"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-lg text-[var(--mica-text-muted)] hover:text-[var(--mica-text)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : null}
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl mica-surface self-start">
          {(
            [
              ['all', 'All Sources'],
              ['jiosaavn', 'JioSaavn'],
              ['ytmusic', 'YT Music'],
              ['itunes', 'iTunes'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setProvider(id)}
              className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                provider === id
                  ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                  : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Suggestions */}
      {!query.trim() ? (
        <div className="space-y-3">
          <div className="text-xs font-medium text-[var(--mica-text-secondary)]">
            Quick Searches
          </div>
          <div className="flex flex-wrap gap-2">
            {QUICK_PROMPTS.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => setQuery(term)}
                className="px-3.5 py-2 rounded-xl mica-surface text-xs font-medium text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] transition-colors whitespace-nowrap cursor-pointer"
              >
                {term}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {resolvedSpotify ? (
        <div className="text-xs text-[var(--mica-accent)]">
          Resolved Spotify link metadata automatically and matched playable streams below.
        </div>
      ) : null}

      {error ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      ) : null}

      {/* Results List */}
      {loading ? (
        <div className="rounded-2xl mica-surface p-3 space-y-2">
          <div className="flex items-center gap-2 px-2 py-1 text-xs text-[var(--mica-text-secondary)]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--mica-accent)]" />
            Querying streaming providers…
          </div>
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-14 rounded-xl bg-[var(--mica-surface-hover)] animate-pulse"
            />
          ))}
        </div>
      ) : tracks.length > 0 ? (
        <div className="rounded-2xl mica-surface p-2 space-y-0.5">
          {tracks.map((track, idx) => (
            <TrackRow key={track.id} track={track} index={idx} contextQueue={tracks} />
          ))}
        </div>
      ) : hasSearched ? (
        <div className="rounded-2xl mica-surface py-16 px-6 text-center space-y-2">
          <p className="text-sm font-medium text-[var(--mica-text)]">
            No matching tracks found for &ldquo;{query}&rdquo;
          </p>
          <p className="text-xs text-[var(--mica-text-muted)]">
            Try switching source filter to All Sources or refining the artist name.
          </p>
        </div>
      ) : null}
    </div>
  );
};
