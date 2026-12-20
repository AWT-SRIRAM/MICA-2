import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Clock, Flame, Headphones, Heart, ListMusic, ListPlus, Loader2, Play, Search, Shield, Sparkles, Tv, X } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import type { MusicProvider, OnlinePlaylist, SpotifyImportResult, Track } from '../shared/types';
import { platformAdapter, resolveGatewayUrl } from '../platform/adapter';
import { TrackArtwork } from '../components/TrackArtwork';
import { TrackRow } from '../components/TrackRow';
import { dismissMobileKeypad } from '../utils/keypad';

const SEARCH_HOME_CHIPS = [
  'For You',
  'Playlists',
  'Feel Good',
  'Workout',
  'Relax',
  'Sleep',
  'Focus',
  '#trending',
];

interface SearchViewProps {
  initialQuery: string;
}

export const SearchView: React.FC<SearchViewProps> = ({ initialQuery }) => {
  const {
    playTrack,
    importPlaylistWithTracks,
    playlists: savedPlaylists,
    setSelectedPlaylistId,
    setActiveView,
    openHomeChip,
    searchHistory,
    addSearchHistory,
    removeSearchHistory,
    clearSearchHistory,
    decodeAndApplyShare,
    openInShield,
    likedOnlinePlaylistKeys,
    savingOnlinePlaylistKeys,
    toggleLikeOnlinePlaylist,
  } = useMica();
  const [query, setQuery] = useState(initialQuery);
  const [provider, setProvider] = useState<'all' | MusicProvider>('all');
  const [searchFilter, setSearchFilter] = useState<'all' | 'songs' | 'playlists'>('all');
  const [defaultPlaylists, setDefaultPlaylists] = useState<OnlinePlaylist[]>([]);
  const [openedPlaylist, setOpenedPlaylist] = useState<{
    title: string;
    subtitle: string;
    coverUrl?: string;
    tracks: Track[];
    loading: boolean;
    onlinePl?: OnlinePlaylist;
  } | null>(null);
  const [decodingShare, setDecodingShare] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [matchingPlaylists, setMatchingPlaylists] = useState<OnlinePlaylist[]>([]);
  const [resolvedSpotify, setResolvedSpotify] = useState(false);
  const [spotifyImport, setSpotifyImport] = useState<SpotifyImportResult | null>(null);
  const [savingSpotify, setSavingSpotify] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  const trimmedQuery = query.trim();
  const isMicaShareCode =
    /(?:MICA:(?:SONG|PLAYLIST):|mica:\/\/(?:song|playlist)\/|awt-sriram\.github\.io\/MICA\/[sp]\/#)/i.test(
      trimmedQuery
    );
  const isDirectVideoOrStreamUrl =
    !isMicaShareCode &&
    /(?:youtube\.com\/watch|youtu\.be\/|youtube\.com\/shorts\/|music\.apple\.com|music\.amazon\.|\.m3u8|\.mp4|\.webm)/i.test(
      trimmedQuery
    );
  const isYouTubePlaylistUrl =
    !isMicaShareCode &&
    /youtube\.com\/playlist\?list=/i.test(trimmedQuery);

  // 140ms debounced live search autocomplete suggestions (gateway-routed for Web + Tauri Desktop)
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2 || isMicaShareCode || isDirectVideoOrStreamUrl || isYouTubePlaylistUrl) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          resolveGatewayUrl(`/api/music/suggestions?q=${encodeURIComponent(trimmed)}`),
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { suggestions?: string[] };
        if (Array.isArray(data.suggestions)) {
          setSuggestions(data.suggestions.slice(0, 7));
        }
      } catch {
        // Ignore aborted suggestion lookups
      }
    }, 140);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, isMicaShareCode, isDirectVideoOrStreamUrl, isYouTubePlaylistUrl]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || isMicaShareCode) {
      setTracks([]);
      setSpotifyImport(null);
      setResolvedSpotify(false);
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
        const [res, plRes] = isYouTubePlaylistUrl
          ? [
              await fetch('/api/music/import-youtube', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: trimmed }),
                signal: controller.signal,
              }),
              null,
            ]
          : await Promise.all([
              fetch(`/api/music/search?${params.toString()}`, { signal: controller.signal }),
              fetch(`/api/music/playlists?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal }).catch(() => null),
            ]);
        const data = (await res.json()) as {
          name?: string;
          tracks?: Track[];
          resolvedFromSpotify?: boolean;
          spotifyImport?: SpotifyImportResult;
          error?: string;
        };
        if (plRes && plRes.ok) {
          const plData = (await plRes.json()) as { playlists?: OnlinePlaylist[] };
          setMatchingPlaylists(Array.isArray(plData.playlists) ? plData.playlists.slice(0, 6) : []);
        } else {
          setMatchingPlaylists([]);
        }
        if (!res.ok) {
          setError(data.error || 'Search request failed.');
          setTracks([]);
          setSpotifyImport(null);
        } else if (isYouTubePlaylistUrl) {
          const ytTracks = Array.isArray(data.tracks) ? data.tracks : [];
          setTracks(ytTracks);
          setResolvedSpotify(true);
          setSpotifyImport({
            title: data.name || 'YouTube Playlist',
            author: 'YouTube',
            artworkUrl: ytTracks[0]?.artworkUrl || '',
            totalCount: ytTracks.length,
            tracks: ytTracks,
          });
          setHasSearched(true);
        } else {
          const found = Array.isArray(data.tracks) ? data.tracks : [];
          setTracks(found);
          setResolvedSpotify(Boolean(data.resolvedFromSpotify));
          setSpotifyImport(data.spotifyImport ?? null);
          setHasSearched(true);
          if (found.length > 0 && !data.resolvedFromSpotify) {
            addSearchHistory(trimmed);
          }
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
    }, [query, provider, isMicaShareCode, isYouTubePlaylistUrl, addSearchHistory]);

  useEffect(() => {
    if (searchFilter !== 'playlists' || defaultPlaylists.length > 0) return;
    let active = true;
    void fetch(resolveGatewayUrl('/api/music/playlists'))
      .then((r) => (r.ok ? r.json() : { playlists: [] }))
      .then((d: { playlists?: OnlinePlaylist[] }) => {
        if (active && Array.isArray(d.playlists)) {
          setDefaultPlaylists(d.playlists);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [searchFilter, defaultPlaylists.length]);

  const displayPlaylists = useMemo(() => {
    const qLower = query.trim().toLowerCase();
    const map = new Map<
      string,
      {
        key: string;
        title: string;
        subtitle: string;
        coverUrl?: string;
        onlinePl?: OnlinePlaylist;
        savedTracks?: Track[];
      }
    >();

    for (const pl of savedPlaylists) {
      if (qLower && !pl.name.toLowerCase().includes(qLower)) continue;
      map.set(`saved:${pl.name.trim().toLowerCase()}`, {
        key: `saved:${pl.id}`,
        title: pl.name,
        subtitle: `${pl.tracks.length} tracks · Your Playlist`,
        coverUrl: pl.coverUrl || pl.tracks[0]?.artworkUrl,
        savedTracks: pl.tracks,
      });
    }

    const onlineSource = query.trim().length >= 2 ? matchingPlaylists : defaultPlaylists;
    for (const pl of onlineSource) {
      if (qLower && !pl.title.toLowerCase().includes(qLower)) continue;
      const normKey = `saved:${pl.title.trim().toLowerCase()}`;
      if (map.has(normKey)) {
        const existing = map.get(normKey)!;
        if (!existing.onlinePl) existing.onlinePl = pl;
        if (!existing.coverUrl && pl.coverUrl) existing.coverUrl = pl.coverUrl;
        continue;
      }
      map.set(pl.key, {
        key: pl.key,
        title: pl.title,
        subtitle: pl.subtitle || (pl.songCount ? `${pl.songCount} songs` : 'Playlist'),
        coverUrl: pl.coverUrl,
        onlinePl: pl,
      });
    }

    return Array.from(map.values());
  }, [defaultPlaylists, matchingPlaylists, query, savedPlaylists]);

  const openPlaylistDetails = async (item: {
    key: string;
    title: string;
    subtitle: string;
    coverUrl?: string;
    onlinePl?: OnlinePlaylist;
    savedTracks?: Track[];
  }) => {
    if (item.savedTracks && item.savedTracks.length > 0) {
      setOpenedPlaylist({
        title: item.title,
        subtitle: item.subtitle,
        coverUrl: item.coverUrl || item.savedTracks[0]?.artworkUrl,
        tracks: item.savedTracks,
        loading: false,
        onlinePl: item.onlinePl,
      });
      return;
    }
    if (!item.onlinePl) {
      setOpenedPlaylist({
        title: item.title,
        subtitle: item.subtitle,
        coverUrl: item.coverUrl,
        tracks: [],
        loading: false,
      });
      return;
    }
    setOpenedPlaylist({
      title: item.title,
      subtitle: item.subtitle,
      coverUrl: item.coverUrl,
      tracks: [],
      loading: true,
      onlinePl: item.onlinePl,
    });
    try {
      const params = new URLSearchParams({
        id: item.onlinePl.id,
        title: item.onlinePl.title,
        q: item.onlinePl.searchQuery || item.onlinePl.title,
        limit: '50',
      });
      const res = await fetch(resolveGatewayUrl(`/api/music/playlist?${params.toString()}`));
      let loadedTracks: Track[] = [];
      if (res.ok) {
        const data = (await res.json()) as { tracks?: Track[] };
        loadedTracks = Array.isArray(data.tracks) ? data.tracks : [];
      }
      if (loadedTracks.length === 0) {
        const cleanQ = item.onlinePl.title.replace(/[-–—]/g, ' ').replace(/\s+/g, ' ').trim();
        const fbRes = await fetch(
          resolveGatewayUrl(`/api/music/search?q=${encodeURIComponent(cleanQ)}&limit=30`)
        );
        if (fbRes.ok) {
          const fbData = (await fbRes.json()) as { tracks?: Track[] };
          loadedTracks = Array.isArray(fbData.tracks) ? fbData.tracks : [];
        }
      }
      setOpenedPlaylist({
        title: item.title,
        subtitle: item.subtitle,
        coverUrl: item.coverUrl || loadedTracks[0]?.artworkUrl,
        tracks: loadedTracks,
        loading: false,
        onlinePl: item.onlinePl,
      });
    } catch {
      setOpenedPlaylist({
        title: item.title,
        subtitle: item.subtitle,
        coverUrl: item.coverUrl,
        tracks: [],
        loading: false,
        onlinePl: item.onlinePl,
      });
    }
  };

  return (
    <div className="space-y-4 pb-10">
      {/* Search Bar */}
      <div className="flex flex-col md:flex-row gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            dismissMobileKeypad();
            setShowSuggestions(false);
            const submitted = query.trim();
            if (
              submitted &&
              (submitted.toLowerCase().includes('youtube.com') || submitted.toLowerCase().includes('youtu.be')) &&
              !submitted.toLowerCase().includes('music.youtube.com') &&
              !isYouTubePlaylistUrl
            ) {
              const targetUrl = /^https?:\/\//i.test(submitted) ? submitted : `https://${submitted}`;
              openInShield(targetUrl);
            }
          }}
          className="relative flex-1"
        >
          <Search className="w-4 h-4 text-[var(--mica-text-muted)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            enterKeyHint="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShowSuggestions(true);
            }}
            onFocus={() => setShowSuggestions(true)}
            onBlur={() => {
              window.setTimeout(() => setShowSuggestions(false), 160);
            }}
            placeholder={
              searchFilter === 'playlists'
                ? 'Search playlists by title...'
                : 'What do you want to listen or watch?'
            }
            aria-label="Search music"
            className="w-full pl-11 pr-10 py-3 rounded-xl mica-surface text-sm text-[var(--mica-text)] placeholder:text-[var(--mica-text-muted)] focus:outline-none focus:border-[var(--mica-accent)]"
          />
          {showSuggestions && suggestions.length > 0 ? (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-xl mica-surface-elevated border border-[var(--mica-border)] shadow-2xl overflow-hidden">
              {suggestions.map((item) => (
                <button
                  key={item}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    dismissMobileKeypad();
                    setQuery(item);
                    setShowSuggestions(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-2 text-left text-xs text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5 text-[var(--mica-text-muted)] shrink-0" />
                  <span className="truncate">{item}</span>
                </button>
              ))}
            </div>
          ) : null}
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
        </form>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => openInShield(trimmedQuery || 'Trending Music Videos 2025')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl mica-selected-glass text-xs font-semibold text-[var(--mica-accent)] hover:brightness-110 transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5" />
            YouTube Videos
          </button>
        </div>
      </div>

      {/* WhatsApp-style Filter Chips: All · Songs · Playlists */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 mica-no-scrollbar">
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'songs', label: 'Songs' },
            { id: 'playlists', label: 'Playlists' },
          ] as const
        ).map((chip) => {
          const active = searchFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                setSearchFilter(chip.id);
                setOpenedPlaylist(null);
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer border ${
                active
                  ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] border-[var(--mica-accent)] shadow-sm'
                  : 'mica-surface text-[var(--mica-text-secondary)] border-[var(--mica-border)] hover:text-[var(--mica-text)]'
              }`}
            >
              {chip.label}
              {chip.id === 'playlists' && active && displayPlaylists.length > 0
                ? ` ${displayPlaylists.length}`
                : ''}
            </button>
          );
        })}
      </div>

      {/* Smart Action Banners for Pasted MICA Share Codes or YouTube/Stream Links */}
      {isMicaShareCode ? (
        <div className="rounded-2xl mica-selected-glass p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--mica-text)]">
            <Sparkles className="w-4 h-4 text-[var(--mica-accent)]" />
            MICA Share Code Detected
          </div>
          <button
            type="button"
            disabled={decodingShare}
            onClick={async () => {
              setDecodingShare(true);
              try {
                await decodeAndApplyShare(trimmedQuery);
                setQuery('');
              } finally {
                setDecodingShare(false);
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {decodingShare ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            {decodingShare ? 'Resolving…' : 'Open MICA Share'}
          </button>
        </div>
      ) : null}

      {isDirectVideoOrStreamUrl ? (
        <div className="rounded-2xl mica-selected-glass p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--mica-text)]">
            <Shield className="w-4 h-4 text-[var(--mica-accent)]" />
            Direct Stream Link Detected
          </div>
          <button
            type="button"
            onClick={() => openInShield(trimmedQuery)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5" />
            Open in Shield Player
          </button>
        </div>
      ) : null}

      {/* Recent Search History & Quick Suggestions */}
      {!query.trim() && searchFilter !== 'playlists' && !openedPlaylist ? (
        <div className="space-y-5">
          {searchHistory.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--mica-text-secondary)]">
                  <Clock className="w-3.5 h-3.5" />
                  Recent Searches
                </span>
                <button
                  type="button"
                  onClick={clearSearchHistory}
                  className="text-xs text-[var(--mica-text-muted)] hover:text-rose-400 cursor-pointer"
                >
                  Clear all
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map((term) => (
                  <div
                    key={term}
                    className="inline-flex items-center rounded-xl mica-surface overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setQuery(term)}
                      className="pl-3 pr-2 py-1.5 text-xs font-medium text-[var(--mica-text)] hover:text-[var(--mica-accent)] cursor-pointer"
                    >
                      {term}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSearchHistory(term)}
                      aria-label={`Remove ${term} from search history`}
                      className="pr-2.5 pl-1 py-1.5 text-[var(--mica-text-muted)] hover:text-rose-400 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Home Mood Chips — Redirects Straight to Personalized Home Chip */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 mica-no-scrollbar">
            {SEARCH_HOME_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => openHomeChip(chip)}
                className="px-3.5 py-2 rounded-full mica-surface border border-[var(--mica-border)] text-xs font-medium text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] hover:border-[var(--mica-accent)] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Browse all (matching S:\mica\samples SearchHubScreen) */}
          <div className="space-y-3">
            <h2 className="font-display text-base font-bold text-[var(--mica-text)]">
              Browse all
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {[
                {
                  label: 'Music',
                  action: () => setActiveView('home'),
                  gradient: 'from-rose-600 to-pink-600',
                  Icon: Headphones,
                },
                {
                  label: 'Videos',
                  action: () =>
                    platformAdapter.isDesktop
                      ? openInShield('https://m.youtube.com')
                      : window.open('https://m.youtube.com', '_blank', 'noopener,noreferrer'),
                  gradient: 'from-emerald-600 to-teal-600',
                  Icon: Play,
                },
                {
                  label: 'Anime',
                  action: () =>
                    platformAdapter.isDesktop
                      ? openInShield('https://myanimes.in/')
                      : window.open('https://myanimes.in/', '_blank', 'noopener,noreferrer'),
                  gradient: 'from-blue-600 to-indigo-600',
                  Icon: Tv,
                },
                {
                  label: 'Tamilcartoons',
                  action: () =>
                    platformAdapter.isDesktop
                      ? openInShield('https://tamilcartoonsrare.in/')
                      : window.open('https://tamilcartoonsrare.in/', '_blank', 'noopener,noreferrer'),
                  gradient: 'from-violet-600 to-purple-600',
                  Icon: Flame,
                },
                {
                  label: 'Playlists',
                  action: () => setActiveView('library'),
                  gradient: 'from-indigo-600 to-blue-700',
                  Icon: ListMusic,
                },
                {
                  label: 'Made for you',
                  action: () => openHomeChip('For You'),
                  gradient: 'from-fuchsia-600 to-purple-600',
                  Icon: Sparkles,
                },
              ].map((tile) => (
                <button
                  key={tile.label}
                  type="button"
                  onClick={() => tile.action()}
                  className={`relative h-24 rounded-2xl bg-gradient-to-br ${tile.gradient} p-4 text-left overflow-hidden shadow-md hover:brightness-110 transition-all cursor-pointer`}
                >
                  <span className="font-display text-sm sm:text-base font-bold text-white">
                    {tile.label}
                  </span>
                  <tile.Icon className="w-8 h-8 text-white/85 absolute right-3.5 bottom-3" />
                </button>
              ))}
            </div>
          </div>

          {/* Discover something new (matching S:\mica\samples) */}
          <div className="space-y-3">
            <h2 className="font-display text-base font-bold text-[var(--mica-text)]">
              Discover something new
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                {
                  title: 'Workout',
                  subtitle: 'Energy Booster',
                  gradient: 'from-orange-500 to-amber-600',
                },
                {
                  title: 'Relax',
                  subtitle: 'Calm & Unwind',
                  gradient: 'from-rose-600 to-pink-600',
                },
                {
                  title: 'Feel Good',
                  subtitle: 'Breezy Hits',
                  gradient: 'from-teal-600 to-emerald-700',
                },
              ].map((card) => (
                <button
                  key={card.title}
                  type="button"
                  onClick={() => openHomeChip(card.title)}
                  className={`relative h-36 rounded-2xl bg-gradient-to-br ${card.gradient} p-4 flex flex-col justify-between text-left hover:brightness-110 transition-all cursor-pointer shadow-md`}
                >
                  <div>
                    <div className="font-display text-base font-bold text-white">{card.title}</div>
                    <div className="text-xs text-white/85 mt-1">{card.subtitle}</div>
                  </div>
                  <span className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center shadow">
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {spotifyImport && spotifyImport.tracks.length > 0 ? (
        <div className="rounded-2xl mica-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0 border border-[var(--mica-border)]">
              <TrackArtwork
                src={spotifyImport.artworkUrl || spotifyImport.tracks[0]?.artworkUrl}
                alt={spotifyImport.title}
                className="w-full h-full"
              />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--mica-text)] truncate">
                {spotifyImport.title}
              </div>
              <div className="text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
                {spotifyImport.author} ·{' '}
                <span className="font-tabular">
                  {spotifyImport.tracks.length} of {spotifyImport.totalCount}
                </span>{' '}
                playable streams matched
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => playTrack(spotifyImport.tracks[0], spotifyImport.tracks)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Play All
            </button>
            <button
              type="button"
              disabled={savingSpotify}
              onClick={async () => {
                setSavingSpotify(true);
                try {
                  const pl = await importPlaylistWithTracks(
                    spotifyImport.title,
                    spotifyImport.tracks,
                    `Imported from Spotify · ${spotifyImport.author}`
                  );
                  setSelectedPlaylistId(pl.id);
                  setActiveView('library');
                } finally {
                  setSavingSpotify(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--mica-border-strong)] text-xs font-medium text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              <ListPlus className="w-3.5 h-3.5" />
              {savingSpotify ? 'Saving…' : 'Save Playlist'}
            </button>
          </div>
        </div>
      ) : resolvedSpotify ? (
        <div className="text-xs text-[var(--mica-accent)]">Matched from Spotify link</div>
      ) : null}

      {openedPlaylist ? (
        <section className="rounded-2xl mica-surface p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setOpenedPlaylist(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full mica-surface text-xs font-medium text-[var(--mica-text)] hover:text-[var(--mica-accent)] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Playlists
            </button>
            {openedPlaylist.onlinePl ? (
              <button
                type="button"
                disabled={savingOnlinePlaylistKeys.has(openedPlaylist.onlinePl.key)}
                onClick={() =>
                  void toggleLikeOnlinePlaylist(openedPlaylist.onlinePl!, openedPlaylist.tracks)
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full mica-surface text-xs font-medium text-[var(--mica-text)] hover:text-pink-400 cursor-pointer"
              >
                <Heart
                  className={`w-3.5 h-3.5 ${
                    likedOnlinePlaylistKeys.has(openedPlaylist.onlinePl.key)
                      ? 'fill-pink-500 text-pink-500'
                      : ''
                  }`}
                />
                {likedOnlinePlaylistKeys.has(openedPlaylist.onlinePl.key) ? 'Saved' : 'Save Playlist'}
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-4">
            <TrackArtwork
              src={openedPlaylist.coverUrl || openedPlaylist.tracks[0]?.artworkUrl}
              alt={openedPlaylist.title}
              size="lg"
              className="w-16 h-16 rounded-xl shrink-0"
            />
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-lg font-bold text-[var(--mica-text)] truncate">
                {openedPlaylist.title}
              </h3>
              <p className="text-xs text-[var(--mica-text-secondary)] mt-0.5">
                {openedPlaylist.loading
                  ? 'Loading tracks…'
                  : `${openedPlaylist.tracks.length} tracks · ${openedPlaylist.subtitle}`}
              </p>
            </div>
            {openedPlaylist.tracks.length > 0 ? (
              <button
                type="button"
                onClick={() => playTrack(openedPlaylist.tracks[0], openedPlaylist.tracks)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play All
              </button>
            ) : null}
          </div>
          {openedPlaylist.loading ? (
            <div className="space-y-2">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-12 rounded-xl bg-[var(--mica-surface-hover)] animate-pulse" />
              ))}
            </div>
          ) : openedPlaylist.tracks.length > 0 ? (
            <div className="space-y-0.5">
              {openedPlaylist.tracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  contextQueue={openedPlaylist.tracks}
                />
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--mica-text-muted)] py-6 text-center">
              No tracks found in this playlist.
            </p>
          )}
        </section>
      ) : searchFilter !== 'songs' && displayPlaylists.length > 0 ? (
        <section className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--mica-text-muted)]">
            <ListMusic className="w-3.5 h-3.5 text-[var(--mica-accent)]" />
            Playlists ({displayPlaylists.length})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {displayPlaylists.map((item) => {
              const isLiked = item.onlinePl ? likedOnlinePlaylistKeys.has(item.onlinePl.key) : true;
              const isSaving = item.onlinePl ? savingOnlinePlaylistKeys.has(item.onlinePl.key) : false;
              return (
                <div
                  key={item.key}
                  className="rounded-xl mica-surface p-2.5 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => void openPlaylistDetails(item)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <TrackArtwork src={item.coverUrl} alt={item.title} className="w-11 h-11 rounded-lg shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--mica-text)] truncate">{item.title}</div>
                      <div className="text-[11px] text-[var(--mica-text-secondary)] truncate">{item.subtitle}</div>
                    </div>
                  </button>
                  {item.onlinePl ? (
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void toggleLikeOnlinePlaylist(item.onlinePl!)}
                      aria-label={isLiked ? `Unlike ${item.title}` : `Like ${item.title}`}
                      className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[var(--mica-surface-hover)] shrink-0 cursor-pointer"
                    >
                      {isSaving ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[var(--mica-accent)]" />
                      ) : (
                        <Heart className={`w-4 h-4 ${isLiked ? 'fill-pink-500 text-pink-500' : 'text-[var(--mica-text-secondary)]'}`} />
                      )}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : searchFilter === 'playlists' ? (
        <div className="rounded-2xl mica-surface py-12 px-6 text-center text-xs text-[var(--mica-text-muted)]">
          No playlists matching &ldquo;{query}&rdquo;.
        </div>
      ) : null}

      {error ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      ) : null}

      {/* Results List */}
      {searchFilter === 'playlists' || openedPlaylist ? null : loading ? (
        <div className="rounded-2xl mica-surface p-3 space-y-2">
          <div className="flex items-center gap-2 px-2 py-1 text-xs text-[var(--mica-text-secondary)]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--mica-accent)]" />
            Searching MICA…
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
            Try refining the song or artist name.
          </p>
        </div>
      ) : null}
    </div>
  );
};
