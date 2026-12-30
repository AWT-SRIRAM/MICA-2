import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Dumbbell,
  Flame,
  Heart,
  Home,
  ListMusic,
  Loader2,
  Moon,
  Play,
  Radio,
  Search,
  Smile,
  Sparkles,
  Target,
  TrendingUp,
  Waves,
} from 'lucide-react';
import { useMica } from '../context/MicaContext';
import { resolveGatewayUrl } from '../platform/adapter';
import type { OnlinePlaylist, Track } from '../shared/types';
import { MicaDiceShuffleIcon } from '../components/MicaIcons';
import { TrackArtwork } from '../components/TrackArtwork';
import { TrackRow } from '../components/TrackRow';
import { dismissMobileKeypad } from '../utils/keypad';
import {
  getTimeOfDayTamilMoodQuery,
  getTopAffinityArtists,
  isStrictlyTamilTrack,
  loadTamilTasteProfile,
  rankTamilTop10,
} from '../utils/tamilAffinityEngine';

const MICA_PILLS = [
  { id: 'Home', label: 'Home', query: '', icon: Home },
  { id: 'Radio', label: 'Live Radio', query: '__radio__', icon: Radio },
  { id: 'Top Hits', label: 'Top Hits', query: '__top_hits__', icon: Flame },
  { id: 'Playlists', label: 'Playlists', query: '__playlists__', icon: ListMusic },
  { id: 'For You', label: 'For You', query: 'Anirudh AR Rahman Tamil', icon: Sparkles },
  { id: 'Feel Good', label: 'Feel Good', query: 'Harris Jayaraj Tamil', icon: Smile },
  { id: 'Workout', label: 'Workout', query: 'Anirudh mass Tamil', icon: Dumbbell },
  { id: 'Relax', label: 'Relax', query: 'AR Rahman Tamil melody', icon: Waves },
  { id: 'Sleep', label: 'Sleep', query: 'Ilaiyaraaja Tamil', icon: Moon },
  { id: 'Focus', label: 'Focus', query: 'Tamil BGM instrumental', icon: Target },
  { id: '#trending', label: '#trending', query: 'Tamil hits 2025', icon: TrendingUp },
] as const;

function buildCuratedFallbackPlaylists(_chart: Track[]): OnlinePlaylist[] {
  return [
    {
      id: 'curated:anirudh',
      key: 'curated:anirudh',
      title: 'Anirudh Mass & Melodies',
      subtitle: 'Curated Tamil Hits',
      coverUrl: '',
      searchQuery: 'Jailer Anirudh Tamil',
      songCount: 25,
    },
    {
      id: 'curated:arr',
      key: 'curated:arr',
      title: 'A.R. Rahman Evergreen',
      subtitle: 'Timeless Tamil Classics',
      coverUrl: '',
      searchQuery: 'Roja AR Rahman Tamil',
      songCount: 25,
    },
    {
      id: 'curated:harris',
      key: 'curated:harris',
      title: 'Harris Jayaraj Feel Good',
      subtitle: 'Breezy Tamil Melodies',
      coverUrl: '',
      searchQuery: 'Vaaranam Aayiram Harris Jayaraj',
      songCount: 25,
    },
    {
      id: 'curated:yuvan',
      key: 'curated:yuvan',
      title: 'Yuvan Shankar Raja Vibes',
      subtitle: 'Soulful Tamil Hits',
      coverUrl: '',
      searchQuery: 'Paiyaa Yuvan Tamil',
      songCount: 25,
    },
    {
      id: 'curated:ilaiyaraaja',
      key: 'curated:ilaiyaraaja',
      title: 'Ilaiyaraaja Night & Sleep',
      subtitle: 'Soothing 80s & 90s Gold',
      coverUrl: '',
      searchQuery: 'Mouna Ragam Ilaiyaraaja Tamil',
      songCount: 25,
    },
    {
      id: 'curated:top50',
      key: 'curated:top50',
      title: 'Tamil Top 50 Chart',
      subtitle: 'Trending Kollywood Mix',
      coverUrl: '',
      searchQuery: 'Leo Anirudh Tamil',
      songCount: 50,
    },
    {
      id: 'curated:gvprakash',
      key: 'curated:gvprakash',
      title: 'G.V. Prakash Melodies',
      subtitle: 'Soulful Tamil Hits',
      coverUrl: '',
      searchQuery: 'Aadukalam GV Prakash Tamil',
      songCount: 25,
    },
    {
      id: 'curated:santhosh',
      key: 'curated:santhosh',
      title: 'Santhosh Narayanan Indie',
      subtitle: 'Raw & Folk Kollywood',
      coverUrl: '',
      searchQuery: 'Jigarthanda Santhosh Narayanan Tamil',
      songCount: 25,
    },
    {
      id: 'curated:vidyasagar',
      key: 'curated:vidyasagar',
      title: 'Vidyasagar Classics',
      subtitle: 'Golden Melody Hits',
      coverUrl: '',
      searchQuery: 'Ghilli Vidyasagar Tamil',
      songCount: 25,
    },
    {
      id: 'curated:vijayantony',
      key: 'curated:vijayantony',
      title: 'Vijay Antony Mass & Beats',
      subtitle: 'High Energy Kollywood',
      coverUrl: '',
      searchQuery: 'Naan Vijay Antony Tamil',
      songCount: 25,
    },
    {
      id: 'curated:hiphop',
      key: 'curated:hiphop',
      title: 'Hiphop Tamizha Anthems',
      subtitle: 'Workout & Party Mix',
      coverUrl: '',
      searchQuery: 'Meesaya Murukku Hiphop Tamizha',
      songCount: 25,
    },
    {
      id: 'curated:sid',
      key: 'curated:sid',
      title: 'Sid Sriram Romantic',
      subtitle: 'Late Night Tamil Vocals',
      coverUrl: '',
      searchQuery: 'Vinnai Thaandi Varuvaayaa Tamil',
      songCount: 25,
    },
    {
      id: 'curated:spb',
      key: 'curated:spb',
      title: 'S.P.B. Golden Era',
      subtitle: 'Timeless Legends',
      coverUrl: '',
      searchQuery: 'Keladi Kanmani SPB Tamil',
      songCount: 25,
    },
    {
      id: 'curated:90slove',
      key: 'curated:90slove',
      title: '90s Tamil Love Duets',
      subtitle: 'Nostalgic Classics',
      coverUrl: '',
      searchQuery: 'Bombay AR Rahman Tamil',
      songCount: 25,
    },
  ];
}

interface HomeViewProps {
  onQuickSearch?: (query: string) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({ onQuickSearch }) => {
  const {
    activeHomePill,
    setActiveHomePill,
    rightPanelOpen,
    currentTrack,
    playTrack,
    setActiveView,
    playRandomTamilSong,
    likedOnlinePlaylistKeys,
    savingOnlinePlaylistKeys,
    toggleLikeOnlinePlaylist,
  } = useMica();

  const [homeQuery, setHomeQuery] = useState('');
  const [tamilChart, setTamilChart] = useState<Track[]>([]);
  const [shelvesLoading, setShelvesLoading] = useState(true);
  const [homeReloadNonce, setHomeReloadNonce] = useState(0);
  const activePill = activeHomePill;
  const setActivePill = setActiveHomePill;
  const [quickPicks, setQuickPicks] = useState<Track[]>([]);
  const [quickPicksLoading, setQuickPicksLoading] = useState(false);
  const chipCacheRef = React.useRef<Record<string, Track[]>>({});

  const [featuredPlaylists, setFeaturedPlaylists] = useState<OnlinePlaylist[]>([]);
  const [searchedPlaylists, setSearchedPlaylists] = useState<OnlinePlaylist[] | null>(null);
  const [playlistSearchLoading, setPlaylistSearchLoading] = useState(false);
  const [homeSearchTracks, setHomeSearchTracks] = useState<Track[] | null>(null);
  const [homeSearchLoading, setHomeSearchLoading] = useState(false);
  const [selectedOnlinePlaylist, setSelectedOnlinePlaylist] = useState<OnlinePlaylist | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [playlistLoading, setPlaylistLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setShelvesLoading(true);
    const profile = loadTamilTasteProfile();
    const topAffinities = getTopAffinityArtists(profile, 2);
    const moodQuery = getTimeOfDayTamilMoodQuery();

    const homePromise = fetch('/api/music/home', { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) return null;
        const j = await r.json();
        if (Array.isArray(j?.tamil) && j.tamil.length > 0) return j;
        return null;
      })
      .catch(() => null)
      .then(async (first) => {
        if (first) return first;
        // One automatic retry if upstream /api/music/home had a transient cold-start
        return fetch('/api/music/home', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
      });
    const playlistsPromise = fetch('/api/music/playlists')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    const tamilPlaylistsPromise = fetch('/api/music/playlists?q=Tamil')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    const affinityPromise =
      topAffinities.length > 0
        ? fetch(`/api/music/search?q=${encodeURIComponent(`${topAffinities[0]} Tamil`)}&limit=25`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null);
    const moodPromise = fetch(`/api/music/search?q=${encodeURIComponent(moodQuery)}&limit=25`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    Promise.all([homePromise, playlistsPromise, tamilPlaylistsPromise, affinityPromise, moodPromise])
      .then(([homeDataRaw, playlistsData, tamilPlaylistsData, affinityData, moodData]) => {
        if (!active) return;
        const homeData = homeDataRaw || {};
        const rawTamil = Array.isArray(homeData.tamil) ? (homeData.tamil as Track[]) : [];
        const rawChart = Array.isArray(homeData.tamilChart) ? (homeData.tamilChart as Track[]) : rawTamil;
        const rawQuick = Array.isArray(homeData.quickPicks) ? (homeData.quickPicks as Track[]) : rawTamil;
        const affinityTracks = Array.isArray(affinityData?.tracks) ? (affinityData.tracks as Track[]) : [];
        const moodTracks = Array.isArray(moodData?.tracks) ? (moodData.tracks as Track[]) : [];
        if (rawTamil.length === 0 && affinityTracks.length === 0 && moodTracks.length === 0) return;

        const strictChart = rawChart.filter(isStrictlyTamilTrack);
        const pool = [...affinityTracks, ...moodTracks, ...rawQuick, ...strictChart, ...rawTamil];
        const translitKey = (t: Track) =>
          (t.title || '')
            .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
            .replace(/aa/g, 'a')
            .replace(/ae/g, 'e')
            .replace(/oo/g, 'u')
            .replace(/ee/g, 'i')
            .replace(/(.)\1+/g, '$1');
        const isCompCover = (t: Track) =>
          /(love[-_ ]?anthems?|love[-_ ]?notes|star[-_ ]?hits|hits[-_ ]?of|super[-_ ]?hits|dance[-_ ]?hits|melody[-_ ]?hits|party[-_ ]?time|tamil[-_ ]?hits|manirathnam[-_ ]?hits|dhanush[-_ ]?hits|[-_ ]lofi[-_ ]|\bpov[-_ ]|rap[-_ ]?mix|remix|mashup)/i.test(
            (() => {
              try {
                if (t.artworkUrl?.includes('/api/music/artwork?')) {
                  return decodeURIComponent(
                    new URLSearchParams(t.artworkUrl.slice(t.artworkUrl.indexOf('?') + 1)).get('url') || t.artworkUrl
                  );
                }
              } catch {
                // ignore
              }
              return t.artworkUrl || '';
            })()
          );
        const dedupedPoolMap = new Map<string, Track>();
        for (const t of pool) {
          const k = translitKey(t);
          if (!k) continue;
          const prev = dedupedPoolMap.get(k);
          if (!prev || (isCompCover(prev) && !isCompCover(t))) {
            dedupedPoolMap.set(k, t);
          }
        }
        const top25 = rankTamilTop10(Array.from(dedupedPoolMap.values()), profile, 25);

        const resolvedChart = strictChart.length > 0 ? strictChart : rawChart.length > 0 ? rawChart : rawTamil;
        setTamilChart(resolvedChart);
        const homeTop25 = top25.length > 0 ? top25 : rawTamil.slice(0, 25);
        chipCacheRef.current['Home'] = homeTop25;
        if (activePill === 'Home') {
          setQuickPicks(homeTop25);
        }
        const apiPlaylists = Array.isArray(homeData.featuredPlaylists)
          ? (homeData.featuredPlaylists as OnlinePlaylist[])
          : [];
        const livePlaylists = Array.isArray(playlistsData?.playlists)
          ? (playlistsData.playlists as OnlinePlaylist[])
          : [];
        const tamilLivePlaylists = Array.isArray(tamilPlaylistsData?.playlists)
          ? (tamilPlaylistsData.playlists as OnlinePlaylist[])
          : [];
        const curated = buildCuratedFallbackPlaylists(resolvedChart);
        const mergedPlMap = new Map<string, OnlinePlaylist>();
        for (const pl of [...apiPlaylists, ...livePlaylists, ...tamilLivePlaylists, ...curated]) {
          if (!pl?.title) continue;
          const key = pl.title.trim().toLowerCase();
          if (!mergedPlMap.has(key)) mergedPlMap.set(key, pl);
        }
        const rawPlaylists = Array.from(mergedPlMap.values());
        // Deduplicate decade playlist aliases sharing the same cover (e.g., "Tamil 1990s Chartbusters" vs "Tamil 1990s")
        const seenPlCovers = new Set<string>();
        const dedupedPlaylists: OnlinePlaylist[] = [];
        for (const pl of rawPlaylists) {
          const c = (pl.coverUrl || '').toLowerCase();
          if (c && c.includes('charts_tamil') && seenPlCovers.has(c)) continue;
          if (c) seenPlCovers.add(c);
          dedupedPlaylists.push(pl);
        }
        const sortedPlaylists = [...dedupedPlaylists].sort((a, b) => {
          const aMatch = topAffinities.some((art) =>
            `${a.title} ${a.subtitle}`.toLowerCase().includes(art.toLowerCase())
          )
            ? 1
            : 0;
          const bMatch = topAffinities.some((art) =>
            `${b.title} ${b.subtitle}`.toLowerCase().includes(art.toLowerCase())
          )
            ? 1
            : 0;
          return bMatch - aMatch;
        });
        setFeaturedPlaylists(sortedPlaylists);
        // Hydrate unique matching OST cover artwork for curated playlists (avoiding compilation/portrait/duplicate URLs)
        const curatedToHydrate = sortedPlaylists.filter((pl) => pl.id.startsWith('curated:') || !pl.coverUrl);
        if (curatedToHydrate.length > 0) {
          const usedCovers = new Set(
            sortedPlaylists.filter((pl) => !pl.id.startsWith('curated:') && pl.coverUrl).map((pl) => pl.coverUrl)
          );
          const isBadPlArt = (url: string) => {
            const lower = (() => {
              try {
                if (url.includes('/api/music/artwork?')) {
                  return decodeURIComponent(new URLSearchParams(url.slice(url.indexOf('?') + 1)).get('url') || url).toLowerCase();
                }
              } catch {
                // ignore
              }
              return url.toLowerCase();
            })();
            return /\/artists\/|yt3\.|hits|best[-_ ]?of|love[-_ ]?notes|love[-_ ]?anthems?|lofi|mashup|remix|mix|collection|magic[-_ ]?of|blockbuster|star[-_ ]?hits|dhanush[-_ ]?hits|sujatha/i.test(lower);
          };
          void Promise.all(
            curatedToHydrate.map(async (pl) => {
              try {
                const r = await fetch(`/api/music/search?q=${encodeURIComponent(pl.searchQuery)}&limit=8`);
                if (!r.ok) return null;
                const d = (await r.json()) as { tracks?: Track[] };
                const tracks = Array.isArray(d.tracks) ? d.tracks : [];
                const pick =
                  tracks.find((t) => t.artworkUrl && !isBadPlArt(t.artworkUrl) && !usedCovers.has(t.artworkUrl)) ||
                  tracks.find((t) => t.artworkUrl && !t.artworkUrl.includes('/artists/') && !usedCovers.has(t.artworkUrl)) ||
                  tracks.find((t) => Boolean(t.artworkUrl));
                if (pick?.artworkUrl) {
                  usedCovers.add(pick.artworkUrl);
                  return { id: pl.id, coverUrl: pick.artworkUrl };
                }
                return null;
              } catch {
                return null;
              }
            })
          ).then((updates) => {
            if (!active) return;
            const byId = new Map(updates.filter((u): u is NonNullable<typeof u> => Boolean(u)).map((u) => [u.id, u.coverUrl]));
            if (byId.size > 0) {
              setFeaturedPlaylists((prev) => prev.map((pl) => (byId.has(pl.id) ? { ...pl, coverUrl: byId.get(pl.id)! } : pl)));
            }
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setShelvesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [homeReloadNonce]);

  const loadChipRecommendations = React.useCallback(
    async (id: string, query: string) => {
      if (!query || query === '__top_hits__' || query === '__playlists__') {
        if (id === 'Home' && chipCacheRef.current['Home']) {
          setQuickPicks(chipCacheRef.current['Home']);
        }
        return;
      }
      if (chipCacheRef.current[id] && chipCacheRef.current[id].length > 0) {
        setQuickPicks(chipCacheRef.current[id]);
        return;
      }
      setQuickPicksLoading(true);
      try {
        const profile = loadTamilTasteProfile();
        const topArtists = getTopAffinityArtists(profile, 2);
        const personalizedQuery =
          id === 'For You' && topArtists.length > 0
            ? `${topArtists[0]} Tamil hits`
            : topArtists.length > 0 && id !== '#trending'
              ? `${query} ${topArtists[0]}`
              : query;
        const [moodRes, affinityRes] = await Promise.all([
          fetch(`/api/music/search?q=${encodeURIComponent(query)}&limit=35`),
          personalizedQuery !== query
            ? fetch(`/api/music/search?q=${encodeURIComponent(personalizedQuery)}&limit=20`).catch(() => null)
            : Promise.resolve(null),
        ]);
        const moodData = moodRes.ok ? ((await moodRes.json()) as { tracks?: Track[] }) : { tracks: [] };
        const affData =
          affinityRes && affinityRes.ok
            ? ((await affinityRes.json()) as { tracks?: Track[] })
            : { tracks: [] };

        const combined = [...(affData.tracks || []), ...(moodData.tracks || [])];
        const chartIds = new Set(tamilChart.map((t) => t.id));
        const tamilOnly = combined.filter(isStrictlyTamilTrack);
        const basePool = tamilOnly;
        const deduped =
          id === '#trending'
            ? basePool
            : basePool.filter((t) => !chartIds.has(t.id));
        const finalPool = deduped.length >= 6 ? deduped : basePool;
        const ranked = rankTamilTop10(finalPool, profile, 30);
        const picks = [...(ranked.length > 0 ? ranked : finalPool)];
        if (picks.length < 25 && tamilChart.length > 0) {
          const pickedIds = new Set(picks.map((t) => t.id));
          for (const ct of tamilChart) {
            if (!ct?.id || pickedIds.has(ct.id)) continue;
            pickedIds.add(ct.id);
            picks.push(ct);
            if (picks.length >= 25) break;
          }
        }
        const finalPicks = picks.slice(0, 30);
        chipCacheRef.current[id] = finalPicks;
        setQuickPicks(finalPicks);
      } finally {
        setQuickPicksLoading(false);
      }
    },
    [tamilChart]
  );

  useEffect(() => {
    const pill = MICA_PILLS.find((p) => p.id === activePill);
    if (pill) {
      void loadChipRecommendations(pill.id, pill.query);
    }
  }, [activePill, loadChipRecommendations]);

  const handleSelectPill = (id: string) => {
    if (id === 'Radio') {
      setActiveView('radio');
      return;
    }
    setActivePill(id);
    setSelectedOnlinePlaylist(null);
  };

  const handleOpenPlaylist = async (pl: OnlinePlaylist) => {
    setSelectedOnlinePlaylist(pl);
    setPlaylistTracks([]);
    setPlaylistLoading(true);
    try {
      const isRealId = pl.id && !pl.id.startsWith('curated:');
      const url = isRealId
        ? resolveGatewayUrl(`/api/music/playlist?id=${encodeURIComponent(pl.id)}`)
        : resolveGatewayUrl(`/api/music/search?q=${encodeURIComponent(pl.searchQuery || pl.title)}&limit=35`);
      const res = await fetch(url);
      let list: Track[] = [];
      if (res.ok) {
        const data = (await res.json()) as { tracks?: Track[]; songs?: Track[] };
        list = Array.isArray(data.tracks) ? data.tracks : Array.isArray(data.songs) ? data.songs : [];
      }
      if (list.length === 0 && isRealId) {
        const fbRes = await fetch(
          resolveGatewayUrl(`/api/music/search?q=${encodeURIComponent(pl.searchQuery || pl.title)}&limit=35`)
        );
        if (fbRes.ok) {
          const fbData = (await fbRes.json()) as { tracks?: Track[]; songs?: Track[] };
          list = Array.isArray(fbData.tracks) ? fbData.tracks : Array.isArray(fbData.songs) ? fbData.songs : [];
        }
      }
      if (list.length > 0) {
        const tamilOnly = list.filter(isStrictlyTamilTrack);
        setPlaylistTracks(tamilOnly.length > 0 ? tamilOnly : list);
      }
    } finally {
      setPlaylistLoading(false);
    }
  };

  useEffect(() => {
    if (activePill !== 'Playlists') {
      setSearchedPlaylists(null);
      return;
    }
    const q = homeQuery.trim();
    if (!q) {
      setSearchedPlaylists(null);
      setPlaylistSearchLoading(false);
      return;
    }
    let active = true;
    setPlaylistSearchLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(resolveGatewayUrl(`/api/music/playlists?q=${encodeURIComponent(q)}`));
        if (!active) return;
        if (res.ok) {
          const data = (await res.json()) as { playlists?: Array<{ id?: string; title?: string; subtitle?: string; coverUrl?: string; songCount?: number }> };
          const list: OnlinePlaylist[] = (Array.isArray(data.playlists) ? data.playlists : []).map((p, idx) => ({
            id: String(p.id || `pl-${idx}`),
            key: `saavn:${p.id || idx}`,
            title: p.title || 'Playlist',
            subtitle: p.subtitle || 'Playlist',
            coverUrl: p.coverUrl || '',
            searchQuery: p.title || q,
            songCount: p.songCount || 0,
          }));
          setSearchedPlaylists(list);
        } else {
          setSearchedPlaylists([]);
        }
      } catch {
        if (active) setSearchedPlaylists([]);
      } finally {
        if (active) setPlaylistSearchLoading(false);
      }
    }, 320);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [activePill, homeQuery]);

  useEffect(() => {
    const q = homeQuery.trim();
    if (activePill === 'Playlists' || selectedOnlinePlaylist || q.length < 2) {
      setHomeSearchTracks(null);
      setHomeSearchLoading(false);
      return;
    }
    let active = true;
    setHomeSearchLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(resolveGatewayUrl(`/api/music/search?q=${encodeURIComponent(q)}&limit=25`));
        if (!active) return;
        if (res.ok) {
          const data = (await res.json()) as { tracks?: Track[] };
          const list = Array.isArray(data.tracks) ? data.tracks : [];
          setHomeSearchTracks(list);
        } else {
          setHomeSearchTracks([]);
        }
      } catch {
        if (active) setHomeSearchTracks([]);
      } finally {
        if (active) setHomeSearchLoading(false);
      }
    }, 320);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [activePill, homeQuery, selectedOnlinePlaylist]);

  const showTopHitsOnly = activePill === 'Top Hits';
  const showPlaylistsOnly = activePill === 'Playlists';
  const filterQ = homeQuery.trim().toLowerCase();
  const filteredPlaylistTracks = filterQ
    ? playlistTracks.filter(
        (t) =>
          t.title.toLowerCase().includes(filterQ) ||
          (t.artist || '').toLowerCase().includes(filterQ) ||
          (t.album || '').toLowerCase().includes(filterQ)
      )
    : playlistTracks;
  const filteredQuickPicks = React.useMemo(() => {
    const local = filterQ
      ? quickPicks.filter(
          (t) =>
            t.title.toLowerCase().includes(filterQ) ||
            (t.artist || '').toLowerCase().includes(filterQ) ||
            (t.album || '').toLowerCase().includes(filterQ)
        )
      : quickPicks;
    if (!filterQ || !homeSearchTracks || homeSearchTracks.length === 0) return local;
    const seen = new Set(local.map((t) => t.id));
    const merged = [...local];
    for (const t of homeSearchTracks) {
      if (!t?.id || seen.has(t.id)) continue;
      seen.add(t.id);
      merged.push(t);
    }
    return merged;
  }, [filterQ, homeSearchTracks, quickPicks]);
  const filteredPlaylists =
    showPlaylistsOnly && searchedPlaylists !== null
      ? searchedPlaylists
      : filterQ
        ? featuredPlaylists.filter(
            (pl) =>
              pl.title.toLowerCase().includes(filterQ) ||
              (pl.subtitle || '').toLowerCase().includes(filterQ) ||
              (pl.searchQuery || '').toLowerCase().includes(filterQ)
          )
        : featuredPlaylists;
  const filteredChart = filterQ
    ? tamilChart.filter(
        (t) =>
          t.title.toLowerCase().includes(filterQ) ||
          (t.artist || '').toLowerCase().includes(filterQ) ||
          (t.album || '').toLowerCase().includes(filterQ)
      )
    : tamilChart;

  return (
    <div className="space-y-5 pb-20">
      {/* 1. Audio Search Pill (matching S:\mica\samples) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          dismissMobileKeypad();
          if (showPlaylistsOnly) return;
          if (homeQuery.trim() && onQuickSearch) {
            onQuickSearch(homeQuery.trim());
          }
        }}
        className="relative"
      >
        <Search className="w-4 h-4 text-[var(--mica-accent)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          enterKeyHint="search"
          value={homeQuery}
          onChange={(e) => setHomeQuery(e.target.value)}
          placeholder={showPlaylistsOnly ? 'Search Playlists or paste URL...' : 'Search Songs, Artists or paste link...'}
          aria-label={showPlaylistsOnly ? 'Search Playlists or paste URL' : 'Search Songs, Artists or paste link'}
          className="w-full pl-11 pr-4 py-3 rounded-full bg-[var(--mica-surface)] border border-[var(--mica-border)] text-sm text-[var(--mica-text)] placeholder:text-[var(--mica-text-muted)] focus:outline-none focus:border-[var(--mica-accent)]"
        />
      </form>

      {/* 2. Monochrome-Icon Category Pills */}
      <div
        className="flex items-center gap-2 overflow-x-auto pb-1 pr-6 mica-no-scrollbar"
        style={{
          maskImage: 'linear-gradient(to right, black 90%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to right, black 90%, transparent 100%)',
        }}
      >
        {MICA_PILLS.map(({ id, label, icon: Icon }) => {
          const active = activePill === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelectPill(id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                active
                  ? 'bg-[var(--mica-accent-soft)] border-[var(--mica-accent)] text-[var(--mica-text)] font-semibold'
                  : 'bg-[var(--mica-surface)] border-[var(--mica-border)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-[var(--mica-accent)]' : ''}`} />
              {label}
            </button>
          );
        })}
      </div>

      {/* 3. Selected Playlist Detail */}
      {selectedOnlinePlaylist ? (
        <section className="rounded-2xl mica-surface p-4 sm:p-5 space-y-4">
          <button
            type="button"
            onClick={() => setSelectedOnlinePlaylist(null)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-16 h-16 rounded-2xl overflow-hidden border border-white/10 shrink-0">
                <TrackArtwork
                  src={selectedOnlinePlaylist.coverUrl}
                  alt={selectedOnlinePlaylist.title}
                  className="w-full h-full"
                />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-[var(--mica-text)] truncate">
                  {selectedOnlinePlaylist.title}
                </h2>
                <p className="text-xs text-[var(--mica-text-secondary)] truncate">
                  {selectedOnlinePlaylist.subtitle}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={savingOnlinePlaylistKeys.has(selectedOnlinePlaylist.key)}
                onClick={() => void toggleLikeOnlinePlaylist(selectedOnlinePlaylist, playlistTracks)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-semibold cursor-pointer ${
                  likedOnlinePlaylistKeys.has(selectedOnlinePlaylist.key)
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-400'
                    : 'border-[var(--mica-border-strong)] text-[var(--mica-text)]'
                }`}
              >
                <Heart
                  className={`w-3.5 h-3.5 ${
                    likedOnlinePlaylistKeys.has(selectedOnlinePlaylist.key) ? 'fill-current' : ''
                  }`}
                />
                {likedOnlinePlaylistKeys.has(selectedOnlinePlaylist.key) ? 'Saved' : 'Save'}
              </button>
              {playlistTracks.length > 0 ? (
                <button
                  type="button"
                  onClick={() => playTrack(playlistTracks[0], playlistTracks)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Play All
                </button>
              ) : null}
            </div>
          </div>

          {playlistLoading ? (
            <div className="py-10 flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--mica-accent)]" />
            </div>
          ) : (
            <div className="space-y-2">
              {filteredPlaylistTracks.map((track, idx) => (
                <TrackRow
                  key={`${track.id}-${idx}`}
                  track={track}
                  index={idx}
                  contextQueue={filteredPlaylistTracks}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* 4. Quick Picks (Home / Mood Pills) */}
      {!showTopHitsOnly && !showPlaylistsOnly && !selectedOnlinePlaylist ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--mica-text)] truncate">
              {activePill === 'Home' ? 'Quick Picks' : activePill}
            </h1>
            {quickPicks.length > 0 ? (
              <button
                type="button"
                onClick={() => playTrack(quickPicks[0], quickPicks)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] cursor-pointer shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play All
              </button>
            ) : null}
          </div>

          {quickPicksLoading || (shelvesLoading && quickPicks.length === 0) || (homeSearchLoading && filteredQuickPicks.length === 0) ? (
            <div className="space-y-2">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-16 rounded-2xl bg-[var(--mica-surface)] animate-pulse"
                />
              ))}
            </div>
          ) : filteredQuickPicks.length > 0 ? (
            <div className="space-y-2">
              {filteredQuickPicks.slice(0, 30).map((track, idx) => (
                <TrackRow
                  key={`${track.id}-${idx}`}
                  track={track}
                  index={idx}
                  contextQueue={filteredQuickPicks}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl mica-surface py-10 text-center text-xs text-[var(--mica-text-muted)] space-y-3">
              <div>
                {filterQ
                  ? `No Tamil songs matching "${homeQuery.trim()}".`
                  : 'Unable to load Tamil songs right now.'}
              </div>
              {!filterQ ? (
                <button
                  type="button"
                  onClick={() => {
                    delete chipCacheRef.current[activePill];
                    setHomeReloadNonce((n) => n + 1);
                  }}
                  className="px-4 py-1.5 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold cursor-pointer"
                >
                  Retry
                </button>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      {/* 5. Featured / Searched Playlists (matching S:\mica\samples row cards) */}
      {!showTopHitsOnly && !selectedOnlinePlaylist && (playlistSearchLoading || filteredPlaylists.length > 0 || (showPlaylistsOnly && searchedPlaylists !== null)) ? (
        <section className="space-y-3">
          <h2 className="font-display text-xl font-bold text-[var(--mica-text)]">
            {showPlaylistsOnly && homeQuery.trim() ? `Playlists for "${homeQuery.trim()}"` : 'Featured Playlists'}
          </h2>
          {playlistSearchLoading ? (
            <div className="py-8 flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--mica-accent)]" />
            </div>
          ) : filteredPlaylists.length === 0 ? (
            <div className="rounded-2xl mica-surface py-8 text-center text-xs text-[var(--mica-text-muted)]">
              No playlists found for "{homeQuery.trim()}".
            </div>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {filteredPlaylists.map((pl, idx) => {
              const isLiked = likedOnlinePlaylistKeys.has(pl.key);
              const isSaving = savingOnlinePlaylistKeys.has(pl.key);
              return (
                <div
                  key={`${pl.id}-${idx}`}
                  onClick={() => void handleOpenPlaylist(pl)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void handleOpenPlaylist(pl);
                    }
                  }}
                  className="flex items-center gap-3 p-3 rounded-2xl bg-[var(--mica-surface)]/80 border border-[var(--mica-border)] hover:bg-[var(--mica-surface-hover)] hover:border-[var(--mica-border-strong)] transition-colors cursor-pointer"
                >
                  <div className="w-12 h-12 rounded-xl overflow-hidden border border-white/10 shrink-0">
                    <TrackArtwork src={pl.coverUrl} alt={pl.title} className="w-full h-full" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-[var(--mica-text)] truncate">
                      {pl.title}
                    </div>
                    <div className="text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
                      {pl.subtitle}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={(e) => {
                      e.stopPropagation();
                      void toggleLikeOnlinePlaylist(pl);
                    }}
                    aria-label={isLiked ? `Remove ${pl.title}` : `Save ${pl.title}`}
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                      isLiked ? 'text-rose-400' : 'text-[var(--mica-text-muted)] hover:text-[var(--mica-text)]'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                  </button>
                  <ChevronRight className="w-4 h-4 text-[var(--mica-text-muted)] shrink-0" />
                </div>
              );
            })}
          </div>
          )}
        </section>
      ) : null}

      {/* 6. Top 50 Chartbusters (#1, #2, #3 ranks matching S:\mica\samples) */}
      {!showPlaylistsOnly && !selectedOnlinePlaylist && filteredChart.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="w-5 h-5 text-[var(--mica-accent)]" />
              <h2 className="font-display text-xl font-bold text-[var(--mica-text)]">
                Top 50 Chartbusters
              </h2>
            </div>
            <button
              type="button"
              onClick={() => playTrack(filteredChart[0], filteredChart)}
              className="text-xs font-semibold text-[var(--mica-accent)] hover:underline cursor-pointer"
            >
              Play All
            </button>
          </div>
          <div className="space-y-2">
            {filteredChart.slice(0, 50).map((track, idx) => (
              <TrackRow
                key={`${track.id}-${idx}`}
                track={track}
                index={idx}
                showRank
                contextQueue={filteredChart}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Floating Monochrome Dice FAB (hidden when Right Now Playing panel is open, since panel & dock already have Dice) */}
      {!(rightPanelOpen && currentTrack) && (
        <button
          type="button"
          onClick={() => void playRandomTamilSong()}
          aria-label="Play random Tamil song"
          title="Random Tamil Song"
          className="fixed bottom-32 md:bottom-24 right-5 z-20 w-12 h-12 rounded-full mica-surface-elevated border border-[var(--mica-border-strong)] flex items-center justify-center text-[var(--mica-accent)] shadow-xl hover:scale-105 active:scale-95 transition-transform duration-200 cursor-pointer"
        >
          <MicaDiceShuffleIcon className="w-5 h-5" />
        </button>
      )}
    </div>
  );
};
