import React, { useEffect, useState } from 'react';
import { ArrowLeft, Compass, Heart, ListMusic, Loader2, Lock, Play, Sparkles } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import type { AiDiscoverySection, OnlinePlaylist, Track } from '../shared/types';
import { TrackArtwork } from '../components/TrackArtwork';
import { MicaDiceShuffleIcon } from '../components/MicaIcons';
import { TrackRow } from '../components/TrackRow';

const MICA_CATEGORIES = [
  { label: 'For You', query: 'Latest Tamil English Hindi hit songs' },
  { label: 'Top Hits', query: 'Top Tamil English Hindi Hits 2025' },
  { label: 'Kollywood', query: 'Anirudh AR Rahman Kollywood hits' },
  { label: 'Feel Good', query: 'Feel good acoustic chill melody' },
  { label: 'Workout', query: 'High energy workout bass hits' },
  { label: 'Relax', query: 'Late night acoustic slow melody' },
  { label: 'Focus', query: 'Deep focus instrumental piano lofi' },
  { label: 'BGM / OST', query: 'Tamil movie BGM orchestral OST' },
];

const CURATED_ARTISTS = [
  { name: 'Anirudh Ravichander', artworkUrl: '/api/music/artwork?url=' + encodeURIComponent('https://c.saavncdn.com/artists/Anirudh_Ravichander_003_20260121134149_500x500.jpg') },
  { name: 'A.R. Rahman', artworkUrl: '/api/music/artwork?url=' + encodeURIComponent('https://c.saavncdn.com/artists/AR_Rahman_002_20210120084455_500x500.jpg') },
  { name: 'Harris Jayaraj', artworkUrl: '/api/music/artwork?url=' + encodeURIComponent('https://c.saavncdn.com/artists/Harris_Jayaraj_002_20230718071330_500x500.jpg') },
  { name: 'Arijit Singh', artworkUrl: '/api/music/artwork?url=' + encodeURIComponent('https://c.saavncdn.com/artists/Arijit_Singh_004_20241118063717_500x500.jpg') },
  { name: 'The Weeknd', artworkUrl: '/src/assets/images/collection_english_chill_1796992073710.jpg' },
];

const AI_LANGUAGES = ['Tamil', 'English', 'Hindi', 'Malayalam', 'Telugu'];
const AI_MOODS = [
  'Late Night Chill',
  'Monsoon Acoustic',
  'Deep Focus',
  'High-Energy Drive',
  'Morning Coffee',
];

interface HomeViewProps {
  onQuickSearch: (query: string) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({ onQuickSearch }) => {
  const {
    playTrack,
    topArtists,
    aiStatus,
    setActiveView,
    notify,
    likedOnlinePlaylistKeys,
    savingOnlinePlaylistKeys,
    toggleLikeOnlinePlaylist,
  } = useMica();

  const [shelves, setShelves] = useState<{
    tamil: Track[];
    english: Track[];
    hindi: Track[];
  }>({ tamil: [], english: [], hindi: [] });
  const [shelvesLoading, setShelvesLoading] = useState(true);
  const [activeShelf, setActiveShelf] = useState<'tamil' | 'english' | 'hindi'>('tamil');
  const [activeCategory, setActiveCategory] = useState('For You');
  const [quickPicks, setQuickPicks] = useState<Track[]>([]);
  const [quickPicksLoading, setQuickPicksLoading] = useState(false);

  const [featuredPlaylists, setFeaturedPlaylists] = useState<OnlinePlaylist[]>([]);
  const [selectedOnlinePlaylist, setSelectedOnlinePlaylist] = useState<OnlinePlaylist | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [playlistLoading, setPlaylistLoading] = useState(false);

  // AI Discovery state
  const [selectedLang, setSelectedLang] = useState('Tamil');
  const [selectedMood, setSelectedMood] = useState('Late Night Chill');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AiDiscoverySection | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setShelvesLoading(true);
    fetch('/api/music/home')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) {
          const tamil = Array.isArray(data.tamil) ? (data.tamil as Track[]) : [];
          const english = Array.isArray(data.english) ? (data.english as Track[]) : [];
          const hindi = Array.isArray(data.hindi) ? (data.hindi as Track[]) : [];
          setShelves({ tamil, english, hindi });
          setQuickPicks(tamil.slice(0, 8));
        }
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
    setQuickPicksLoading(true);
    try {
      const res = await fetch(`/api/music/search?q=${encodeURIComponent(query)}&limit=12`);
      if (res.ok) {
        const data = (await res.json()) as { tracks?: Track[] };
        if (Array.isArray(data.tracks) && data.tracks.length > 0) {
          setQuickPicks(data.tracks.slice(0, 8));
        }
      }
    } catch {
      notify('Unable to load category songs.', 'error');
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

  const handleAiDiscover = async () => {
    if (!aiStatus.unlocked) {
      setActiveView('settings');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/discover', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'MICA',
        },
        body: JSON.stringify({
          language: selectedLang,
          mood: selectedMood,
        }),
      });
      const data = (await res.json()) as AiDiscoverySection & { error?: string };
      if (!res.ok) {
        setAiError(data.error || 'AI Discovery failed.');
        return;
      }
      setAiResult(data);
    } catch {
      setAiError('Unable to reach AI Discovery gateway.');
    } finally {
      setAiLoading(false);
    }
  };

  const displayArtists =
    topArtists.length > 0
      ? topArtists.slice(0, 10).map((a) => ({
          name: a.name,
          subtitle: `${a.count} ${a.count === 1 ? 'play' : 'plays'}`,
          artworkUrl: a.artworkUrl || '',
        }))
      : CURATED_ARTISTS.map((a) => ({
          name: a.name,
          subtitle: 'Popular Artist',
          artworkUrl: a.artworkUrl,
        }));

  const activeShelfTracks = shelves[activeShelf] || [];

  return (
    <div className="space-y-8 pb-10">
      {/* 1. Category / Mood Chips */}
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

      {/* 2. SONGS FIRST (Quick Picks — MICA Android Architecture) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--mica-text)]">
              {activeCategory === 'For You' ? 'Quick Picks' : activeCategory}
            </h1>
            <p className="text-xs text-[var(--mica-text-secondary)]">
              Tap any song to start listening right away
            </p>
          </div>
          {quickPicks.length > 0 ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const pool = shelves.tamil.length > 0 ? shelves.tamil : quickPicks;
                  const pick = pool[Math.floor(Math.random() * pool.length)];
                  if (pick) {
                    playTrack(pick, pool);
                    notify(`Playing random Tamil pick: "${pick.title}"`, 'accent');
                  }
                }}
                title="Play a random Tamil song"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full mica-surface border border-[var(--mica-border-strong)] text-xs font-semibold text-[var(--mica-accent)] hover:brightness-110 cursor-pointer"
              >
                <MicaDiceShuffleIcon className="w-3.5 h-3.5" />
                Random Tamil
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
              {quickPicks.map((track, idx) => (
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
              Unable to load songs right now. Try searching directly.
            </div>
          )}
        </div>
      </section>

      {/* 3. ARTISTS SECOND */}
      <section className="space-y-4">
        <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
          Artists
        </h2>
        <div className="flex gap-4 overflow-x-auto pb-2">
          {displayArtists.map((artist) => (
            <button
              key={artist.name}
              type="button"
              onClick={() => onQuickSearch(artist.name)}
              className="w-32 shrink-0 rounded-2xl mica-surface p-3 flex flex-col items-center text-center gap-2.5 hover:border-[var(--mica-border-strong)] transition-all cursor-pointer group"
            >
              <div className="w-20 h-20 rounded-full overflow-hidden border border-[var(--mica-border-strong)] bg-[var(--mica-canvas)]">
                <TrackArtwork
                  src={artist.artworkUrl}
                  alt={artist.name}
                  className="w-full h-full group-hover:scale-105 transition-transform duration-300"
                />
              </div>
              <div className="w-full min-w-0">
                <div className="text-xs font-semibold text-[var(--mica-text)] truncate">
                  {artist.name}
                </div>
                <div className="text-[11px] text-[var(--mica-text-muted)] truncate mt-0.5">
                  {artist.subtitle}
                </div>
              </div>
            </button>
          ))}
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

      {/* 5. TRENDING & RECOMMENDED HITS FOURTH */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
            Trending &amp; Recommended Hits
          </h2>
          <div className="inline-flex items-center gap-1 p-1 rounded-xl mica-surface self-start">
            {(
              [
                ['tamil', 'Tamil'],
                ['english', 'English'],
                ['hindi', 'Hindi'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveShelf(key)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeShelf === key
                    ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] font-semibold'
                    : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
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
              {activeShelfTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  contextQueue={activeShelfTracks}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 6. AI Discovery */}
      <section className="rounded-2xl mica-surface p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--mica-accent)]" />
            <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
              AI Discovery
            </h2>
          </div>

          {!aiStatus.unlocked ? (
            <button
              type="button"
              onClick={() => setActiveView('settings')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Unlock in Settings
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleAiDiscover()}
              disabled={aiLoading}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Compass className="w-3.5 h-3.5" />}
              {aiLoading ? 'Curating…' : 'Curate Session'}
            </button>
          )}
        </div>

        {aiStatus.unlocked ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-4">
              <div className="flex flex-wrap gap-1.5">
                {AI_LANGUAGES.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setSelectedLang(lang)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      selectedLang === lang
                        ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                        : 'bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-[var(--mica-text-secondary)]'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {AI_MOODS.map((mood) => (
                  <button
                    key={mood}
                    type="button"
                    onClick={() => setSelectedMood(mood)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      selectedMood === mood
                        ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                        : 'bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-[var(--mica-text-secondary)]'
                    }`}
                  >
                    {mood}
                  </button>
                ))}
              </div>
            </div>

            {aiError ? <div className="text-xs text-rose-400">{aiError}</div> : null}

            {aiResult ? (
              <div className="space-y-1">
                {aiResult.recommendations
                  .map((r) => r.track)
                  .filter((t): t is Track => Boolean(t))
                  .map((track, idx, arr) => (
                    <TrackRow key={track.id} track={track} index={idx} contextQueue={arr} />
                  ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
};
