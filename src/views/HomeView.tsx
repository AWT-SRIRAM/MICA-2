import React, { useEffect, useState } from 'react';
import { ArrowLeft, Copy, Heart, ListMusic, Loader2, Play, Radio } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import type { OnlinePlaylist, Track } from '../shared/types';
import { MicaDiceShuffleIcon } from '../components/MicaIcons';
import { TrackRow } from '../components/TrackRow';
import {
  getTimeOfDayTamilMoodQuery,
  getTopAffinityArtists,
  isStrictlyTamilTrack,
  loadTamilTasteProfile,
  rankTamilTop10,
} from '../utils/tamilAffinityEngine';

const MICA_CATEGORIES = [
  { label: 'For You', query: '' },
  { label: 'Kollywood', query: 'Latest Tamil Kollywood hits' },
  { label: 'Anirudh', query: 'Anirudh Ravichander Tamil hits' },
  { label: 'AR Rahman', query: 'AR Rahman Tamil classics' },
  { label: 'Harris', query: 'Harris Jayaraj Tamil melodies' },
  { label: 'Yuvan', query: 'Yuvan Shankar Raja Tamil hits' },
  { label: '90s Retro', query: 'Ilayaraja 1990s Tamil hits' },
  { label: 'BGM / OST', query: 'Tamil movie BGM orchestral OST' },
];

interface HomeViewProps {
  onQuickSearch?: (query: string) => void;
}

export const HomeView: React.FC<HomeViewProps> = () => {
  const {
    playTrack,
    playKodaiFm,
    playRandomTamilSong,
    currentTrack,
    notify,
    likedOnlinePlaylistKeys,
    savingOnlinePlaylistKeys,
    toggleLikeOnlinePlaylist,
  } = useMica();

  const [tamilChart, setTamilChart] = useState<Track[]>([]);
  const [shelvesLoading, setShelvesLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState('For You');
  const [quickPicks, setQuickPicks] = useState<Track[]>([]);
  const [quickPicksLoading, setQuickPicksLoading] = useState(false);

  const [featuredPlaylists, setFeaturedPlaylists] = useState<OnlinePlaylist[]>([]);
  const [selectedOnlinePlaylist, setSelectedOnlinePlaylist] = useState<OnlinePlaylist | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [playlistLoading, setPlaylistLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setShelvesLoading(true);
    const profile = loadTamilTasteProfile();
    const topAffinities = getTopAffinityArtists(profile, 2);
    const moodQuery = getTimeOfDayTamilMoodQuery();

    const homePromise = fetch('/api/music/home').then((r) => (r.ok ? r.json() : null));
    const affinityPromise =
      topAffinities.length > 0
        ? fetch(`/api/music/search?q=${encodeURIComponent(`${topAffinities[0]} Tamil`)}&limit=12`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : fetch(`/api/music/search?q=${encodeURIComponent(moodQuery)}&limit=12`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null);

    Promise.all([homePromise, affinityPromise])
      .then(([homeData, affinityData]) => {
        if (!active) return;
        const baseTamil = Array.isArray(homeData?.tamil) ? (homeData.tamil as Track[]) : [];
        const extraTamil = Array.isArray(affinityData?.tracks) ? (affinityData.tracks as Track[]) : [];
        const strictlyTamil = [...extraTamil, ...baseTamil].filter((t) => isStrictlyTamilTrack(t));
        const rankedTop10 = rankTamilTop10(strictlyTamil, profile);
        setTamilChart(baseTamil.filter((t) => isStrictlyTamilTrack(t)).slice(0, 50));
        setQuickPicks(rankedTop10.slice(0, 10));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setShelvesLoading(false);
      });

    fetch('/api/music/playlists')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data && Array.isArray(data.playlists)) {
          setFeaturedPlaylists(data.playlists as OnlinePlaylist[]);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSelectCategory = async (label: string, query: string) => {
    setActiveCategory(label);
    if (label === 'For You') {
      const profile = loadTamilTasteProfile();
      setQuickPicks(rankTamilTop10(tamilChart, profile).slice(0, 10));
      return;
    }
    setQuickPicksLoading(true);
    try {
      const res = await fetch(`/api/music/search?q=${encodeURIComponent(query)}&limit=16`);
      if (res.ok) {
        const data = (await res.json()) as { tracks?: Track[] };
        const filtered = (Array.isArray(data.tracks) ? data.tracks : []).filter((t) =>
          isStrictlyTamilTrack(t)
        );
        if (filtered.length > 0) {
          setQuickPicks(filtered.slice(0, 10));
        }
      }
    } catch {
      notify('Unable to load Tamil category songs.', 'error');
    } finally {
      setQuickPicksLoading(false);
    }
  };

  const openOnlinePlaylist = async (pl: OnlinePlaylist) => {
    setSelectedOnlinePlaylist(pl);
    setPlaylistTracks([]);
    setPlaylistLoading(true);
    try {
      const params = new URLSearchParams({
        id: pl.id,
        title: pl.title,
        q: pl.searchQuery,
        limit: '50',
      });
      const res = await fetch(`/api/music/playlist?${params.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as { tracks?: Track[] };
        setPlaylistTracks(Array.isArray(data.tracks) ? data.tracks : []);
      }
    } catch {
      notify(`Unable to load tracks for "${pl.title}".`, 'error');
    } finally {
      setPlaylistLoading(false);
    }
  };

  const handleCopyKodaiLink = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const url = `${window.location.origin}/kodai`;
    try {
      await navigator.clipboard.writeText(url);
      notify('Copied Kodai FM 100.5 direct link.', 'accent');
    } catch {
      notify(url);
    }
  };

  const isKodaiPlaying = currentTrack?.id === 'radio:kodai-fm-100-5';

  return (
    <div className="space-y-6 pb-10">
      {/* 1. Single-Tap Kodai 100.5 FM Live Card */}
      <div
        role="button"
        tabIndex={0}
        onClick={playKodaiFm}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            playKodaiFm();
          }
        }}
        className={`w-full rounded-2xl p-3 sm:p-4 flex items-center justify-between gap-3 border transition-all cursor-pointer ${
          isKodaiPlaying
            ? 'mica-selected-glass border-[var(--mica-accent)]'
            : 'mica-surface border-[var(--mica-border)] hover:border-[var(--mica-accent)]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <img
            src="/kodai-fm-logo.png"
            alt="Kodai FM 100.5"
            className="w-12 h-12 rounded-xl object-cover border border-white/15 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="font-display text-sm sm:text-base font-bold text-[var(--mica-text)] truncate">
                Kodai FM 100.5
              </span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-[10px] font-bold uppercase tracking-wider shrink-0">
                <Radio className="w-2.5 h-2.5" />
                Live
              </span>
            </div>
            <p className="text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
              Akashvani Kodaikanal · Tap to play live Tamil radio
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => void handleCopyKodaiLink(e)}
            aria-label="Copy Kodai FM direct link"
            title="Copy /kodai direct link"
            className="w-10 h-10 rounded-full mica-surface flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
          >
            <Copy className="w-4 h-4" />
          </button>
          <span className="w-10 h-10 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] flex items-center justify-center shadow-md">
            <Play className="w-4 h-4 fill-current ml-0.5" />
          </span>
        </div>
      </div>

      {/* 2. Strictly Tamil Category Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {MICA_CATEGORIES.map((cat) => {
          const active = activeCategory === cat.label;
          return (
            <button
              key={cat.label}
              type="button"
              onClick={() => void handleSelectCategory(cat.label, cat.query)}
              className={`px-3.5 py-2 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] font-semibold'
                  : 'mica-surface text-[var(--mica-text)] hover:border-[var(--mica-border-strong)]'
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* 3. TOP 10 TAMIL SONGS (No Artists at top!) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--mica-text)] truncate">
              {activeCategory === 'For You' ? 'Top 10 Tamil Songs' : `${activeCategory} · Tamil`}
            </h1>
            <p className="text-xs text-[var(--mica-text-secondary)] truncate">
              Personalized on-device for your Tamil taste
            </p>
          </div>
          {quickPicks.length > 0 ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void playRandomTamilSong()}
                title="Play a random Tamil song"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full mica-surface border border-[var(--mica-border-strong)] text-xs font-semibold text-[var(--mica-accent)] hover:brightness-110 cursor-pointer"
              >
                <MicaDiceShuffleIcon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Random Tamil</span>
              </button>
              <button
                type="button"
                onClick={() => playTrack(quickPicks[0], quickPicks)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play All
              </button>
            </div>
          ) : null}
        </div>

        <div className="rounded-2xl mica-surface p-2 sm:p-3">
          {quickPicksLoading || (shelvesLoading && quickPicks.length === 0) ? (
            <div className="space-y-2 p-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <div
                  key={n}
                  className="h-14 rounded-xl bg-[var(--mica-surface-hover)] animate-pulse"
                />
              ))}
            </div>
          ) : quickPicks.length > 0 ? (
            <div className="space-y-0.5">
              {quickPicks.slice(0, 10).map((track, idx) => (
                <TrackRow
                  key={`${track.id}-${idx}`}
                  track={track}
                  index={idx}
                  contextQueue={quickPicks}
                />
              ))}
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-[var(--mica-text-muted)]">
              Unable to load Tamil songs right now. Try searching directly.
            </div>
          )}
        </div>
      </section>

      {/* 4. PLAYLISTS THIRD (Featured Online Playlists + Like a Playlist + Detail) */}
      {selectedOnlinePlaylist ? (
        <section className="rounded-2xl mica-surface p-5 space-y-4">
          <button
            type="button"
            onClick={() => setSelectedOnlinePlaylist(null)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Playlists
          </button>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <img
                src={selectedOnlinePlaylist.coverUrl}
                alt={selectedOnlinePlaylist.title}
                referrerPolicy="no-referrer"
                className="w-20 h-20 rounded-xl object-cover border border-[var(--mica-border)] shrink-0"
              />
              <div className="min-w-0">
                <h2 className="font-display text-xl font-bold text-[var(--mica-text)] truncate">
                  {selectedOnlinePlaylist.title}
                </h2>
                <p className="text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
                  {selectedOnlinePlaylist.subtitle}
                </p>
                <p className="text-xs text-[var(--mica-accent)] font-medium mt-1">
                  {playlistLoading ? 'Loading tracks…' : `${playlistTracks.length} Tracks`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={playlistTracks.length === 0}
                onClick={() => playTrack(playlistTracks[0], playlistTracks)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play All
              </button>
              {(() => {
                const isLiked = likedOnlinePlaylistKeys.has(selectedOnlinePlaylist.key);
                const isSaving = savingOnlinePlaylistKeys.has(selectedOnlinePlaylist.key);
                return (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void toggleLikeOnlinePlaylist(selectedOnlinePlaylist, playlistTracks)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer ${
                      isLiked
                        ? 'bg-pink-500/15 border-pink-500/50 text-pink-400'
                        : 'mica-surface text-[var(--mica-text)] hover:border-[var(--mica-border-strong)]'
                    }`}
                  >
                    {isSaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current text-pink-400' : ''}`} />
                    )}
                    {isSaving ? 'Saving…' : isLiked ? 'Liked' : 'Like'}
                  </button>
                );
              })()}
            </div>
          </div>
          {playlistLoading ? (
            <div className="py-10 flex items-center justify-center text-xs text-[var(--mica-text-secondary)] gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--mica-accent)]" />
              Loading playlist songs…
            </div>
          ) : (
            <div className="space-y-1 max-h-96 overflow-y-auto pr-1">
              {playlistTracks.map((track, idx) => (
                <TrackRow
                  key={`${track.id}-${idx}`}
                  track={track}
                  index={idx}
                  contextQueue={playlistTracks}
                />
              ))}
            </div>
          )}
        </section>
      ) : featuredPlaylists.length > 0 ? (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <ListMusic className="w-4 h-4 text-[var(--mica-accent)]" />
            <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
              Featured Playlists
            </h2>
          </div>
          <div className="flex gap-3.5 overflow-x-auto pb-2">
            {featuredPlaylists.map((pl) => {
              const isLiked = likedOnlinePlaylistKeys.has(pl.key);
              const isSaving = savingOnlinePlaylistKeys.has(pl.key);
              return (
                <div
                  key={pl.key}
                  className="w-40 shrink-0 rounded-2xl mica-surface p-2.5 group hover:border-[var(--mica-border-strong)] transition-all"
                >
                  <div className="relative aspect-square rounded-xl overflow-hidden mb-2.5 bg-[var(--mica-canvas)]">
                    <button
                      type="button"
                      onClick={() => void openOnlinePlaylist(pl)}
                      className="w-full h-full block cursor-pointer"
                    >
                      <img
                        src={pl.coverUrl}
                        alt={pl.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void toggleLikeOnlinePlaylist(pl)}
                      aria-label={isLiked ? `Unlike ${pl.title}` : `Like ${pl.title}`}
                      className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/55 backdrop-blur-md border border-white/20 flex items-center justify-center text-white hover:scale-105 transition-transform cursor-pointer"
                    >
                      {isSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Heart className={`w-4 h-4 ${isLiked ? 'fill-pink-500 text-pink-500' : 'text-white'}`} />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openOnlinePlaylist(pl)}
                    className="w-full text-left cursor-pointer"
                  >
                    <div className="font-display text-xs font-semibold text-[var(--mica-text)] truncate">
                      {pl.title}
                    </div>
                    <div className="text-[11px] text-[var(--mica-text-secondary)] truncate mt-0.5">
                      {pl.subtitle}
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* 5. TOP 50 TAMIL CHARTBUSTERS */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
            Top 50 Tamil Chartbusters
          </h2>
          {tamilChart.length > 0 ? (
            <button
              type="button"
              onClick={() => playTrack(tamilChart[0], tamilChart)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full mica-surface text-xs font-semibold text-[var(--mica-accent)] hover:border-[var(--mica-accent)] cursor-pointer"
            >
              <Play className="w-3 h-3 fill-current" />
              Play Chart
            </button>
          ) : null}
        </div>

        <div className="rounded-2xl mica-surface p-2 sm:p-3">
          {shelvesLoading ? (
            <div className="space-y-2 p-2">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-14 rounded-xl bg-[var(--mica-surface-hover)] animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="space-y-0.5">
              {tamilChart.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  contextQueue={tamilChart}
                />
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
