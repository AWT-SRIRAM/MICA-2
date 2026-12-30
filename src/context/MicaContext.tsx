import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { MicaAudioEngine } from '../audio/audioEngine';
import { YouTubeIframeEngine } from '../audio/youtubeIframeEngine';
import { platformAdapter, resolveGatewayUrl } from '../platform/adapter';
import { mpvClient } from '../platform/mpvClient';
import { isStrictlyTamilTrack, recordTamilSignal } from '../utils/tamilAffinityEngine';
import {
  decodeMicaShareClient,
  encodeMicaPlaylistShareClient,
  encodeMicaSongShareClient,
} from '../utils/micaShareCodec';
import type {
  AudioSourceMode,
  AudioStreamInfo,
  HistoryEntry,
  NormalizationMode,
  JamBridgeMode,
  JamRoomState,
  LyricsPayload,
  MicaShareDecodeResult,
  MicaThemeId,
  OnlinePlaylist,
  Playlist,
  Track,
} from '../shared/types';
import {
  addTrackToExistingPlaylist,
  appendHistoryTrack,
  bulkAddTracksToPlaylist,
  bulkAppendHistoryTracks,
  clearAllHistory,
  createNewPlaylist,
  createPlaylistWithTracks,
  deleteExistingPlaylist,
  deleteFavoriteTrack,
  loadFavorites,
  loadHistory,
  loadPlaylists,
  loadResumeState,
  putFavoriteTrack,
  removeTrackFromExistingPlaylist,
  renameExistingPlaylist,
  saveResumeState,
  toggleFavoriteTrack,
  updateFavoriteTrack,
  updatePlaylistTracksMeta,
} from '../storage/libraryDb';
import { applyAdaptiveMoodFromArtwork } from '../utils/moodColor';
import {
  buildSyncPayload,
  canonicalTrackKey,
  fetchCloudSync,
  getLikedSyncMeta,
  getStoredSyncUsername,
  isSyncableOnlineTrack,
  mergeCloudSync,
  normalizeSyncUsername,
  recordLikedState,
  recordPlaylistDeleted,
  setStoredSyncUsername,
  stripBaseTitle,
  type UsernameSyncSnapshot,
} from '../storage/cloudSyncAdapter';
import {
  loadOfflineTracks,
  removeOfflineTrack,
  saveTrackOffline,
} from '../storage/offlineAudio';

export type ActiveView = 'home' | 'search' | 'radio' | 'shield' | 'local-cinema' | 'library' | 'jam' | 'settings';
export type LibraryTabId = 'favorites' | 'playlists' | 'jam' | 'downloaded' | 'history';
export type ActiveDrawer = 'none' | 'eq' | 'lyrics' | 'queue';

export interface TopArtistStat {
  name: string;
  count: number;
  artworkUrl?: string;
}

interface ToastMessage {
  id: string;
  text: string;
  tone?: 'neutral' | 'accent' | 'error';
}

interface MicaContextValue {
  // Navigation & Drawers
  activeView: ActiveView;
  setActiveView: (v: ActiveView) => void;
  activeHomePill: string;
  setActiveHomePill: (pill: string) => void;
  openHomeChip: (pillId: string) => void;
  canGoBack: boolean;
  goBack: () => void;
  selectedPlaylistId: string | null;
  setSelectedPlaylistId: (id: string | null) => void;
  libraryTab: LibraryTabId;
  setLibraryTab: (tab: LibraryTabId) => void;
  nowPlayingOpen: boolean;
  setNowPlayingOpen: (open: boolean) => void;
  isVideoFullscreen: boolean;
  setIsVideoFullscreen: (fs: boolean) => void;
  rightPanelOpen: boolean;
  setRightPanelOpen: (open: boolean) => void;
  pendingLocalMediaPath: string | null;
  setPendingLocalMediaPath: (path: string | null) => void;
  clearPendingLocalMediaPath: () => void;
  registerVideoStopper: (fn: (() => void) | null) => void;
  acquireVideoFocus: () => void;
  releaseVideoFocus: () => void;
  autoplayBlocked: boolean;
  clearAutoplayBlocked: () => void;
  autoplayMuted: boolean;
  unmuteAutoplay: () => void;
  activeDrawer: ActiveDrawer;
  toggleDrawer: (drawer: Exclude<ActiveDrawer, 'none'>) => void;
  closeDrawer: () => void;
  pendingShieldUrl: string;
  clearPendingShieldUrl: () => void;
  openInShield: (url: string) => void;

  // Theme
  theme: MicaThemeId;
  setTheme: (t: MicaThemeId) => void;

  // Player & Audio DSP
  currentTrack: Track | null;
  queue: Track[];
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  normalizationMode: NormalizationMode;
  setNormalizationMode: (mode: NormalizationMode) => void;
  audioSourceMode: AudioSourceMode;
  setAudioSourceMode: (mode: AudioSourceMode) => void;
  crossfadeSeconds: number;
  setCrossfadeSeconds: (sec: number) => void;
  activeStreamInfo: AudioStreamInfo | null;
  activeEngine: 'native' | 'yt-iframe';
  activeYtVideoId: string | null;
  attachYouTubeContainer: (el: HTMLElement | null) => void;
  sleepTimerSec: number | null;
  playTrack: (track: Track, newQueue?: Track[], options?: { userInitiated?: boolean }) => void;
  playKodaiFm: () => void;
  playRandomTamilSong: () => Promise<void>;
  pauseAudio: () => void;
  stopPlayback: () => void;
  togglePlay: () => void;
  playNext: () => void;
  playPrev: () => void;
  seekTo: (sec: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setSleepTimerMinutes: (minutes: number | null) => void;
  enqueueTrack: (track: Track) => void;
  removeFromQueue: (trackId: string) => void;
  clearQueue: () => void;

  // Synced Lyrics
  lyrics: LyricsPayload | null;
  lyricsLoading: boolean;

  // IndexedDB Library & Personalization
  favorites: Track[];
  favoriteIds: Set<string>;
  offlineTracks: Track[];
  offlineTrackIds: Set<string>;
  toggleOfflineTrack: (track: Track) => Promise<void>;
  playlists: Playlist[];
  history: HistoryEntry[];
  searchHistory: string[];
  topArtists: TopArtistStat[];
  addSearchHistory: (term: string) => void;
  removeSearchHistory: (term: string) => void;
  clearSearchHistory: () => void;
  toggleFavorite: (track: Track) => Promise<void>;
  createPlaylist: (name: string, description?: string) => Promise<Playlist>;
  importPlaylistWithTracks: (
    name: string,
    tracks: Track[],
    description?: string,
    meta?: { sourceKey?: string; coverUrl?: string }
  ) => Promise<Playlist>;
  likedOnlinePlaylistKeys: Set<string>;
  savingOnlinePlaylistKeys: Set<string>;
  toggleLikeOnlinePlaylist: (playlist: OnlinePlaylist, preloadedTracks?: Track[]) => Promise<void>;
  renamePlaylist: (id: string, name: string) => Promise<void>;
  deletePlaylist: (id: string) => Promise<void>;
  addToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  removeFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  clearHistory: () => Promise<void>;

  // Exact MICA Android Share Codes (raw-deflate Base64URL TSV)
  shareTrack: (track: Track) => Promise<void>;
  sharePlaylist: (playlist: Playlist) => Promise<void>;
  decodeAndApplyShare: (rawCode: string) => Promise<MicaShareDecodeResult | null>;

  // Jam Sync Rooms (WebSocket + Android JAM-XXXX ntfy.sh Bridge)
  jamConnected: boolean;
  jamClientId: string | null;
  jamRoom: JamRoomState | null;
  jamDriftMs: number;
  isJamHost: boolean;
  createJamRoom: (displayName: string, bridgeMode?: JamBridgeMode) => void;
  joinJamRoom: (roomCode: string, displayName: string) => void;
  leaveJamRoom: () => void;

  // Backup Export / Import
  exportLibraryBackup: () => string;
  importLibraryBackup: (rawJson: string) => Promise<boolean>;

  // Cross-Device Username Sync
  syncUsername: string;
  syncBusy: boolean;
  syncStatusText: string;
  linkSyncUsername: (raw: string) => Promise<boolean>;
  unlinkSyncUsername: () => void;
  syncLibraryNow: () => Promise<void>;

  // Toast
  toast: ToastMessage | null;
  notify: (text: string, tone?: ToastMessage['tone']) => void;
}

export const KODAI_FM_TRACK: Track = {
  id: 'radio:kodai-fm-100-5',
  provider: 'audius',
  title: 'Kodai FM 100.5',
  artist: 'Tamil Nadu · Akashvani 100.5 FM',
  album: 'Live Radio',
  language: 'Tamil',
  durationSec: 0,
  artworkUrl: '/kodai-fm-logo.png',
  streamUrl: 'https://air.pc.cdn.bitgravity.com/air/live/pbaudio051/chunklist.m3u8',
  isHls: true,
  isLive: true,
  bitrate: 'Live HLS',
};

const THEME_META_COLOR: Record<MicaThemeId, string> = {
  rose: '#0C0609',
  'dark-liquid-glass': '#03060C',
  dark: '#070A0F',
  'white-liquid-glass': '#F4F8FF',
  light: '#F3F6FA',
};

const SEARCH_HISTORY_KEY = 'mica:search-history';
const TOP_ARTISTS_KEY = 'mica:top-artists';

function loadStoredSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 12)
      : [];
  } catch {
    return [];
  }
}

function loadStoredTopArtists(): TopArtistStat[] {
  try {
    const raw = localStorage.getItem(TOP_ARTISTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed
          .filter(
            (x): x is TopArtistStat =>
              Boolean(x && typeof x.name === 'string' && typeof x.count === 'number')
          )
          .slice(0, 24)
      : [];
  } catch {
    return [];
  }
}

const MicaContext = createContext<MicaContextValue | null>(null);

export const MicaProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeView, setActiveViewRaw] = useState<ActiveView>(() =>
    platformAdapter.isDesktop ? 'local-cinema' : 'home'
  );
  const [activeHomePill, setActiveHomePill] = useState<string>('Home');
  const [tabHistory, setTabHistory] = useState<ActiveView[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [libraryTab, setLibraryTab] = useState<LibraryTabId>('favorites');
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [isVideoFullscreen, setIsVideoFullscreen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [pendingLocalMediaPath, setPendingLocalMediaPath] = useState<string | null>(null);
  const clearPendingLocalMediaPath = useCallback(() => setPendingLocalMediaPath(null), []);
  const playbackGenRef = useRef(0);
  const videoFocusActiveRef = useRef(false);
  const videoStopperRef = useRef<(() => void) | null>(null);
  const registerVideoStopper = useCallback((fn: (() => void) | null) => {
    videoStopperRef.current = fn;
  }, []);
  const acquireVideoFocus = useCallback(() => {
    videoFocusActiveRef.current = true;
    playbackGenRef.current += 1;
    engineRef.current?.stop();
    setIsPlaying(false);
    setIsBuffering(false);
    setRightPanelOpen(false);
    setNowPlayingOpen(false);
  }, []);
  const releaseVideoFocus = useCallback(() => {
    videoFocusActiveRef.current = false;
  }, []);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const clearAutoplayBlocked = useCallback(() => setAutoplayBlocked(false), []);
  const [autoplayMuted, setAutoplayMuted] = useState(false);
  const unmuteAutoplay = useCallback(() => {
    engineRef.current?.primeForDirectPlay();
    setAutoplayMuted(false);
  }, []);
  const reported30sRef = useRef<string | null>(null);
  const reported70Ref = useRef<string | null>(null);
  const precomputedSongShareRef = useRef<{
    id: string;
    text: string;
    caption: string;
    url: string;
    title: string;
  } | null>(null);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const didHandleBootDeepLinkRef = useRef(false);
  const bootDeepLinkActiveRef = useRef<boolean>(
    typeof window !== 'undefined' &&
      (/^\/(kodai|100\.5|radio\/kodai)\b/i.test(window.location.pathname) ||
        new URLSearchParams(window.location.search).get('radio')?.toLowerCase() === 'kodai' ||
        window.location.hash.toLowerCase().includes('kodai') ||
        window.location.hash.toLowerCase().includes('100.5') ||
        window.location.hash.startsWith('#s=') ||
        window.location.hash.startsWith('#p='))
  );

  // Sync mobile full-screen player with browser history so Android Back closes it cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (nowPlayingOpen && window.innerWidth < 768) {
      if (window.history.state?.micaNowPlaying !== true) {
        window.history.pushState({ ...(window.history.state || {}), micaNowPlaying: true }, '');
      }
    }
    const onPopState = () => {
      setNowPlayingOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [nowPlayingOpen]);
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>('none');
  const [pendingShieldUrl, setPendingShieldUrl] = useState('');
  const [savingOnlinePlaylistKeys, setSavingOnlinePlaylistKeys] = useState<Set<string>>(new Set());

  const setActiveView = useCallback(
    (target: ActiveView) => {
      setActiveViewRaw((current) => {
        if (current === target) return current;
        if (target === 'home') {
          setTabHistory([]);
        } else {
          setTabHistory((prev) => [...prev.filter((t) => t !== current && t !== target), current].slice(-10));
        }
        return target;
      });
    },
    []
  );

  const openHomeChip = useCallback(
    (pillId: string) => {
      setActiveHomePill(pillId);
      setActiveView('home');
    },
    [setActiveView]
  );

  const goBack = useCallback(() => {
    if (activeDrawer !== 'none') {
      setActiveDrawer('none');
      return;
    }
    if (activeView === 'library' && selectedPlaylistId) {
      setSelectedPlaylistId(null);
      return;
    }
    if (activeView !== 'home') {
      setTabHistory((prev) => {
        const next = [...prev];
        const target = next.pop() || 'home';
        setActiveViewRaw(target);
        return target === 'home' ? [] : next;
      });
    }
  }, [activeDrawer, activeView, selectedPlaylistId]);

  const canGoBack = activeDrawer !== 'none' || (activeView === 'library' && Boolean(selectedPlaylistId)) || activeView !== 'home';

  // 5 Signature MICA Themes (default: rose)
  const [theme, setThemeState] = useState<MicaThemeId>(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('mica:theme') : null;
    if (saved === 'spotify-dark') {
      try {
        localStorage.setItem('mica:theme', 'rose');
      } catch {
        // ignore storage write errors
      }
      return 'rose';
    }
    if (
      saved === 'rose' ||
      saved === 'dark-liquid-glass' ||
      saved === 'dark' ||
      saved === 'white-liquid-glass' ||
      saved === 'light'
    ) {
      return saved;
    }
    return 'rose';
  });

  // Audio state
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<'off' | 'all' | 'one'>('off');
  const [normalizationMode, setNormalizationModeState] = useState<NormalizationMode>(() => {
    try {
      const saved = localStorage.getItem('mica:normalization-mode');
      return saved === 'off' || saved === 'quiet' || saved === 'normal' ? saved : 'normal';
    } catch {
      return 'normal';
    }
  });
  const [audioSourceMode, setAudioSourceModeState] = useState<AudioSourceMode>(() => {
    try {
      const saved = localStorage.getItem('mica:audio-source-mode');
      return saved === 'yt-iframe' || saved === 'jiosaavn' ? saved : 'jiosaavn';
    } catch {
      return 'jiosaavn';
    }
  });
  const [crossfadeSeconds, setCrossfadeSecondsState] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem('mica:crossfade-seconds') || '0');
      return Number.isFinite(raw) ? Math.max(0, Math.min(12, Math.round(raw))) : 0;
    } catch {
      return 0;
    }
  });
  const [activeStreamInfo, setActiveStreamInfo] = useState<AudioStreamInfo | null>(null);
  const [activeEngine, setActiveEngine] = useState<'native' | 'yt-iframe'>('native');
  const [activeYtVideoId, setActiveYtVideoId] = useState<string | null>(null);
  const activeEngineRef = useRef<'native' | 'yt-iframe'>('native');
  activeEngineRef.current = activeEngine;
  const [sleepTimerSec, setSleepTimerSec] = useState<number | null>(null);

  // Synced Lyrics
  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  // Offline-first IndexedDB Library & Personalization
  const [favorites, setFavorites] = useState<Track[]>([]);
  const [libraryReady, setLibraryReady] = useState(false);
  const [offlineTracks, setOfflineTracks] = useState<Track[]>(() =>
    typeof window !== 'undefined' ? loadOfflineTracks() : []
  );
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [searchHistory, setSearchHistory] = useState<string[]>(() =>
    typeof window !== 'undefined' ? loadStoredSearchHistory() : []
  );
  const [topArtists, setTopArtists] = useState<TopArtistStat[]>(() =>
    typeof window !== 'undefined' ? loadStoredTopArtists() : []
  );

  // Jam Sync
  const [jamConnected, setJamConnected] = useState(false);
  const [jamClientId, setJamClientId] = useState<string | null>(null);
  const [jamRoom, setJamRoom] = useState<JamRoomState | null>(null);
  const [jamDriftMs, setJamDriftMs] = useState(0);
  const recentDiceIdsRef = useRef<string[]>([]);
  const resolvedStreamCacheRef = useRef<Map<string, { track: Track; ts: number }>>(new Map());
  const ytIdCacheRef = useRef<Map<string, { videoId: string | null; reason?: string; ts: number }>>(new Map());
  const audioSourceModeRef = useRef<AudioSourceMode>('jiosaavn');
  audioSourceModeRef.current = audioSourceMode;

  const lookupYouTubeVideoId = useCallback(
    async (track: Track): Promise<{ videoId: string | null; reason?: string }> => {
      const key = `${track.title.toLowerCase()}::${track.artist.toLowerCase()}`.replace(/\s+/g, ' ').trim();
      const cached = ytIdCacheRef.current.get(key);
      if (cached && Date.now() - cached.ts < 60 * 60_000) {
        return { videoId: cached.videoId, reason: cached.reason };
      }
      try {
        const params = new URLSearchParams({
          title: track.title,
          artist: track.artist,
        });
        const res = await fetch(resolveGatewayUrl(`/api/music/yt-id?${params.toString()}`), {
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) {
          return { videoId: null, reason: `yt-id HTTP ${res.status}` };
        }
        const data = (await res.json()) as { videoId?: string | null; reason?: string };
        const result = { videoId: data.videoId || null, reason: data.reason };
        if (result.videoId) {
          ytIdCacheRef.current.set(key, { ...result, ts: Date.now() });
        }
        return result;
      } catch (err) {
        return { videoId: null, reason: err instanceof Error ? err.message : 'yt-id timeout' };
      }
    },
    []
  );

  const resolveTrackForSource = useCallback(async (track: Track, _mode: AudioSourceMode): Promise<Track> => {
    return track;
  }, []);

  // Toast
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Mutable refs for audio engine callbacks & Jam Sync reconciliation
  const engineRef = useRef<MicaAudioEngine | null>(null);
  const ytEngineRef = useRef<YouTubeIframeEngine | null>(null);
  const attachYouTubeContainer = useCallback((el: HTMLElement | null) => {
    ytEngineRef.current?.attach(el);
  }, []);
  const wsRef = useRef<WebSocket | null>(null);
  const clockOffsetMsRef = useRef(0);
  const isRemoteSyncRef = useRef(false);
  const currentTrackRef = useRef<Track | null>(null);
  const queueRef = useRef<Track[]>([]);
  const shuffleRef = useRef(false);
  const repeatRef = useRef<'off' | 'all' | 'one'>('off');
  const jamRoomRef = useRef<JamRoomState | null>(null);
  const jamClientIdRef = useRef<string | null>(null);
  const pendingRoomRejoinRef = useRef<{ code: string; name: string } | null>(null);
  const originalQueueRef = useRef<Track[] | null>(null);
  const playedShuffleIdsRef = useRef<Set<string>>(new Set());
  const shuffleHistoryRef = useRef<Track[]>([]);

  currentTrackRef.current = currentTrack;
  queueRef.current = queue;
  shuffleRef.current = shuffle;
  repeatRef.current = repeat;
  jamRoomRef.current = jamRoom;
  jamClientIdRef.current = jamClientId;

  const notify = useCallback((text: string, tone: ToastMessage['tone'] = 'neutral') => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: crypto.randomUUID(), text, tone });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const openInShield = useCallback((url: string) => {
    setPendingShieldUrl(url);
    setActiveView('shield');
  }, []);

  const clearPendingShieldUrl = useCallback(() => {
    setPendingShieldUrl('');
  }, []);

  // Apply theme to documentElement
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    const isDarkTheme = theme === 'dark-liquid-glass' || theme === 'dark';
    root.classList.toggle('dark', isDarkTheme);
    localStorage.setItem('mica:theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_META_COLOR[theme]);
  }, [theme]);

  // Adaptive 24x24 cover-art mood glow (LiquidGlassTheme.kt)
  useEffect(() => {
    void applyAdaptiveMoodFromArtwork(currentTrack?.artworkUrl);
  }, [currentTrack?.artworkUrl]);

  const setTheme = useCallback((next: MicaThemeId) => {
    setThemeState(next);
  }, []);

  const addSearchHistory = useCallback((term: string) => {
    const clean = term.trim();
    if (clean.length < 2 || clean.startsWith('http://') || clean.startsWith('https://')) return;
    setSearchHistory((prev) => {
      const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(
        0,
        12
      );
      try {
        localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
      } catch {
        // Storage quota ignored
      }
      return next;
    });
  }, []);

  const removeSearchHistory = useCallback((term: string) => {
    setSearchHistory((prev) => {
      const next = prev.filter((item) => item !== term);
      try {
        localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
      } catch {
        // Ignored
      }
      return next;
    });
  }, []);

  const clearSearchHistory = useCallback(() => {
    setSearchHistory([]);
    try {
      localStorage.removeItem(SEARCH_HISTORY_KEY);
    } catch {
      // Ignored
    }
  }, []);

  const recordArtistPlay = useCallback((track: Track) => {
    const primary = (track.artist || '').split(',')[0]?.trim();
    if (!primary || primary.toLowerCase() === 'unknown artist') return;
    setTopArtists((prev) => {
      const idx = prev.findIndex((a) => a.name.toLowerCase() === primary.toLowerCase());
      const next = [...prev];
      if (idx >= 0) {
        next[idx] = {
          ...next[idx],
          count: next[idx].count + 1,
          artworkUrl: track.artworkUrl || next[idx].artworkUrl,
        };
      } else {
        next.push({ name: primary, count: 1, artworkUrl: track.artworkUrl });
      }
      next.sort((a, b) => b.count - a.count);
      const trimmed = next.slice(0, 24);
      try {
        localStorage.setItem(TOP_ARTISTS_KEY, JSON.stringify(trimmed));
      } catch {
        // Ignored
      }
      return trimmed;
    });
  }, []);

  const broadcastJamPlayback = useCallback(
    (override?: {
      currentTrack?: Track | null;
      isPlaying?: boolean;
      positionSec?: number;
      queue?: Track[];
    }) => {
      if (isRemoteSyncRef.current) return;
      const room = jamRoomRef.current;
      const clientId = jamClientIdRef.current;
      const ws = wsRef.current;
      if (!room || room.hostId !== clientId || !ws || ws.readyState !== WebSocket.OPEN) return;

      ws.send(
        JSON.stringify({
          type: 'playback:update',
          currentTrack:
            override?.currentTrack !== undefined ? override.currentTrack : currentTrackRef.current,
          isPlaying: override?.isPlaying !== undefined ? override.isPlaying : undefined,
          positionSec:
            override?.positionSec !== undefined
              ? override.positionSec
              : engineRef.current?.getCurrentTime() || 0,
          queue: override?.queue !== undefined ? override.queue : queueRef.current,
        })
      );
    },
    []
  );

  // Initialize audio engine once
  const playNextInternalRef = useRef<() => void>(() => {});
  const playPrevInternalRef = useRef<() => void>(() => {});

  useEffect(() => {
    const engine = new MicaAudioEngine({
      onTimeUpdate: (time, dur) => {
        setCurrentTime(time);
        if (dur > 0) setDuration(dur);
      },
      onPlayStateChange: (playing) => {
        setIsPlaying(playing);
        if (playing) setAutoplayBlocked(false);
      },
      onBufferingChange: (buf) => {
        setIsBuffering(buf);
      },
      onAutoplayBlocked: () => {
        setAutoplayBlocked(true);
      },
      onAutoplayMutedChange: (mutedForAutoplay) => {
        setAutoplayMuted(mutedForAutoplay);
      },
      onEnded: () => {
        if (videoFocusActiveRef.current) return;
        if (repeatRef.current === 'one' && currentTrackRef.current) {
          engine.seek(0);
          void engine.play();
          broadcastJamPlayback({ isPlaying: true, positionSec: 0 });
          return;
        }
        playNextInternalRef.current();
      },
      onDeckTransition: (nextTrack) => {
        if (videoFocusActiveRef.current) return;
        const prev = currentTrackRef.current;
        if (shuffleRef.current && prev) {
          playedShuffleIdsRef.current.add(prev.id);
          playedShuffleIdsRef.current.add(nextTrack.id);
          shuffleHistoryRef.current = [...shuffleHistoryRef.current.slice(-30), prev];
        }
        retriedStreamIdRef.current = null;
        currentTrackRef.current = nextTrack;
        setCurrentTrack(nextTrack);
        setCurrentTime(0);
        setDuration(nextTrack.durationSec || 0);
        setIsPlaying(true);
        setIsBuffering(false);
        broadcastJamPlayback({ currentTrack: nextTrack, isPlaying: true, positionSec: 0 });
        void appendHistoryTrack(nextTrack)
          .then(() => loadHistory())
          .then(setHistory)
          .catch(() => {});
      },
      onStreamInfo: (info) => {
        setActiveStreamInfo(info);
      },
      onError: (msg) => {
        if (videoFocusActiveRef.current) return;
        const tr = currentTrackRef.current;
        if (tr && !tr.isLive && String(tr.provider) !== 'local' && retriedStreamIdRef.current !== tr.id) {
          retriedStreamIdRef.current = tr.id;
          const q = `${tr.title} ${tr.artist && tr.artist !== 'MICA' ? tr.artist : ''}`.trim();
          void fetch(resolveGatewayUrl(`/api/music/search?q=${encodeURIComponent(q)}&limit=5`))
            .then((r) => (r.ok ? r.json() : null))
            .then((data: { tracks?: Track[] } | null) => {
              const hit = data?.tracks?.find((t) => t.streamUrl);
              if (hit && currentTrackRef.current?.id === tr.id) {
                const refreshed: Track = {
                  ...tr,
                  streamUrl: hit.streamUrl,
                  artworkUrl: tr.artworkUrl || hit.artworkUrl,
                  isHls: hit.isHls,
                };
                setCurrentTrack(refreshed);
                void engineRef.current?.loadTrack(refreshed, true, 0);
                return;
              }
              notify(msg, 'error');
            })
            .catch(() => notify(msg, 'error'));
          return;
        }
        notify(msg, 'error');
      },
      onMediaSessionNext: () => {
        if (!videoFocusActiveRef.current) playNextInternalRef.current();
      },
      onMediaSessionPrev: () => {
        if (!videoFocusActiveRef.current) playPrevInternalRef.current();
      },
    });
    engineRef.current = engine;
    const ytEngine = new YouTubeIframeEngine({
      onTimeUpdate: (time, dur) => {
        if (activeEngineRef.current !== 'yt-iframe') return;
        setCurrentTime(time);
        if (dur > 0) setDuration(dur);
      },
      onPlayStateChange: (playing) => {
        if (activeEngineRef.current !== 'yt-iframe') return;
        setIsPlaying(playing);
        if (playing) setAutoplayBlocked(false);
      },
      onBufferingChange: (buf) => {
        if (activeEngineRef.current !== 'yt-iframe') return;
        setIsBuffering(buf);
      },
      onEnded: () => {
        if (activeEngineRef.current !== 'yt-iframe' || videoFocusActiveRef.current) return;
        if (repeatRef.current === 'one' && currentTrackRef.current) {
          ytEngine.seek(0);
          ytEngine.play();
          return;
        }
        playNextInternalRef.current();
      },
      onError: (_code, msg) => {
        if (activeEngineRef.current !== 'yt-iframe') return;
        const tr = currentTrackRef.current;
        ytEngine.stop();
        activeEngineRef.current = 'native';
        setActiveEngine('native');
        setActiveYtVideoId(null);
        if (tr && tr.streamUrl) {
          const fallbackTrack: Track = { ...tr, fallbackReason: msg };
          currentTrackRef.current = fallbackTrack;
          setCurrentTrack(fallbackTrack);
          void engineRef.current?.loadTrack(fallbackTrack, true, 0);
          notify(`Playing JioSaavn 320k (YT fallback: ${msg})`, 'error');
        } else {
          notify(msg, 'error');
        }
      },
    });
    ytEngineRef.current = ytEngine;
    return () => {
      ytEngine.destroy();
      ytEngineRef.current = null;
      engine.destroy();
      engineRef.current = null;
    };
  }, [broadcastJamPlayback, notify]);

  // Load IndexedDB library & resume state on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [favs, pls, hist, resume] = await Promise.all([
          loadFavorites(),
          loadPlaylists(),
          loadHistory(),
          loadResumeState(),
        ]);
        if (!active) return;
        setFavorites(favs);
        setPlaylists(pls);
        setHistory(hist);
        if (resume) {
          setVolumeState(resume.volume ?? 0.85);
          setPlaybackRateState(resume.playbackRate ?? 1);
          setShuffle(Boolean(resume.shuffle));
          setRepeat(resume.repeat ?? 'off');
          if (resume.queue?.length && !bootDeepLinkActiveRef.current) setQueue(resume.queue);
          if (resume.currentTrack && !bootDeepLinkActiveRef.current) {
            setCurrentTrack(resume.currentTrack);
            setDuration(resume.currentTrack.durationSec || 0);
            setCurrentTime(resume.positionSec || 0);
            void engineRef.current?.loadTrack(resume.currentTrack, false, resume.positionSec || 0);
          }
          engineRef.current?.setVolume(resume.volume ?? 0.85);
          engineRef.current?.setPlaybackRate(resume.playbackRate ?? 1);
        }
      } catch {
        // IndexedDB unavailable in private sandbox; continue with memory state
      } finally {
        if (active) setLibraryReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Persist playback resume state periodically
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!currentTrackRef.current && queueRef.current.length === 0) return;
      void saveResumeState({
        currentTrack: currentTrackRef.current,
        queue: queueRef.current,
        positionSec: engineRef.current?.getCurrentTime() || 0,
        volume,
        playbackRate,
        shuffle,
        repeat,
        updatedAt: Date.now(),
      }).catch(() => {});
    }, 5000);
    return () => window.clearInterval(timer);
  }, [volume, playbackRate, shuffle, repeat]);

  // Sync audio normalization, crossfade & repeat mode into engine
  useEffect(() => {
    engineRef.current?.setNormalizationMode(normalizationMode);
  }, [normalizationMode]);

  useEffect(() => {
    engineRef.current?.setCrossfadeSeconds(crossfadeSeconds);
  }, [crossfadeSeconds]);

  useEffect(() => {
    engineRef.current?.setRepeatMode(repeat);
  }, [repeat]);

  // Preload next track candidate for dual-deck gapless/crossfade handoff (JioSaavn native mode only)
  useEffect(() => {
    if (!currentTrack || queue.length < 2 || repeat === 'one' || audioSourceMode === 'yt-iframe') {
      engineRef.current?.setPreloadCandidate(null);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const next =
      idx >= 0
        ? idx + 1 < queue.length
          ? queue[idx + 1]
          : repeat === 'all'
            ? queue[0]
            : null
        : queue[0];
    engineRef.current?.setPreloadCandidate(next ?? null);
  }, [currentTrack, queue, repeat, audioSourceMode]);

  // Fetch Synced Lyrics when currentTrack changes
  useEffect(() => {
    if (!currentTrack) {
      setLyrics(null);
      return;
    }
    let cancelled = false;
    setLyricsLoading(true);
    const params = new URLSearchParams({
      title: currentTrack.title,
      artist: currentTrack.artist,
      duration: String(Math.round(currentTrack.durationSec || 0)),
    });
    fetch(`/api/music/lyrics?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: LyricsPayload | null) => {
        if (!cancelled) setLyrics(data);
      })
      .catch(() => {
        if (!cancelled) setLyrics(null);
      })
      .finally(() => {
        if (!cancelled) setLyricsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentTrack]);

  // Sleep Timer countdown
  useEffect(() => {
    if (sleepTimerSec === null) return;
    if (sleepTimerSec <= 0) {
      engineRef.current?.pause();
      setSleepTimerSec(null);
      notify('Sleep timer finished — playback paused.');
      return;
    }
    const id = window.setInterval(() => {
      setSleepTimerSec((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerSec, notify]);

  // Core playback actions
  const playTrack = useCallback(
    (track: Track, newQueue?: Track[], options?: { userInitiated?: boolean }) => {
      const userInitiated = options?.userInitiated ?? true;
      if (videoFocusActiveRef.current && !userInitiated) {
        return;
      }
      videoFocusActiveRef.current = false;
      const prev = currentTrackRef.current;
      if (
        prev &&
        prev.id !== track.id &&
        !prev.isLive &&
        currentTimeRef.current > 0 &&
        currentTimeRef.current < 15 &&
        durationRef.current > 30
      ) {
        recordTamilSignal('skip_early', { track: prev });
      }
      reported30sRef.current = null;
      reported70Ref.current = null;

      const rawNextQueue = newQueue && newQueue.length > 0 ? newQueue : queueRef.current;
      const seedIsTamil = !track.isLive && isStrictlyTamilTrack(track);
      const nextQueue = seedIsTamil
        ? rawNextQueue.filter((t) => t.id === track.id || isStrictlyTamilTrack(t))
        : rawNextQueue;
      const ensuredQueue = nextQueue.some((t) => t.id === track.id)
        ? nextQueue
        : [track, ...nextQueue];
      setQueue(ensuredQueue);
      setCurrentTrack(track);
      setDuration(track.durationSec || 0);
      setCurrentTime(0);
      currentTimeRef.current = 0;
      durationRef.current = track.durationSec || 0;
      const gen = ++playbackGenRef.current;
      videoStopperRef.current?.();
      setIsVideoFullscreen(false);
      if (platformAdapter.isDesktop) {
        void platformAdapter
          .invokeDesktop('window_set_video_fullscreen', { fullscreen: false })
          .catch(() => {});
        void mpvClient.stop();
        void platformAdapter.invokeDesktop('vlc_command', { cmd: 'stop' }).catch(() => {});
      }

      setAutoplayBlocked(false);
      const wantsYtIframe = audioSourceModeRef.current === 'yt-iframe' && !track.isLive && !track.isHls;
      if (wantsYtIframe || (typeof window !== 'undefined' && window.innerWidth < 768)) {
        setNowPlayingOpen(true);
      } else if (typeof window !== 'undefined' && window.innerWidth >= 768) {
        setRightPanelOpen(true);
      }
      recordArtistPlay(track);
      if (gen !== playbackGenRef.current) return;

      const startNative = (t: Track) => {
        ytEngineRef.current?.stop();
        activeEngineRef.current = 'native';
        setActiveEngine('native');
        setActiveYtVideoId(null);
        void engineRef.current?.loadTrack(t, true, 0);
      };

      if (wantsYtIframe) {
        void lookupYouTubeVideoId(track).then(({ videoId, reason }) => {
          if (gen !== playbackGenRef.current) return;
          if (videoId) {
            engineRef.current?.stop();
            activeEngineRef.current = 'yt-iframe';
            setActiveEngine('yt-iframe');
            setActiveYtVideoId(videoId);
            setActiveStreamInfo({
              source: 'youtube',
              codec: 'YouTube IFrame',
              bitrateKbps: null,
              path: 'iframe',
              urlPath: videoId,
              label: 'YouTube IFrame (Official)',
            });
            const ytTrack: Track = { ...track, fallbackReason: undefined };
            currentTrackRef.current = ytTrack;
            setCurrentTrack(ytTrack);
            ytEngineRef.current?.loadVideoById(videoId, true, 0);
          } else {
            const fb: Track = { ...track, fallbackReason: reason || 'No YouTube videoId' };
            currentTrackRef.current = fb;
            setCurrentTrack(fb);
            startNative(fb);
          }
        });
      } else {
        startNative(track);
      }
      void appendHistoryTrack(track)
        .then(() => loadHistory())
        .then(setHistory)
        .catch(() => {});
      broadcastJamPlayback({
        currentTrack: track,
        isPlaying: true,
        positionSec: 0,
        queue: ensuredQueue,
      });
    },
    [broadcastJamPlayback, recordArtistPlay]
  );

  // Keep refs in sync + record 30s listen and 70% completion signals locally
  useEffect(() => {
    currentTimeRef.current = currentTime;
    durationRef.current = duration;
    if (!currentTrack || currentTrack.isLive) return;
    if (currentTime >= 30 && reported30sRef.current !== currentTrack.id) {
      reported30sRef.current = currentTrack.id;
      recordTamilSignal('listen_30s', { track: currentTrack });
    }
    const effDur = duration || currentTrack.durationSec || 0;
    if (effDur > 30 && currentTime / effDur >= 0.7 && reported70Ref.current !== currentTrack.id) {
      reported70Ref.current = currentTrack.id;
      recordTamilSignal('complete_70', { track: currentTrack });
    }
  }, [currentTrack, currentTime, duration]);

  const pauseAudio = useCallback(() => {
    if (activeEngineRef.current === 'yt-iframe') {
      ytEngineRef.current?.pause();
    } else {
      engineRef.current?.pause();
    }
    broadcastJamPlayback({ isPlaying: false });
  }, [broadcastJamPlayback]);

  const stopPlayback = useCallback(() => {
    ytEngineRef.current?.stop();
    engineRef.current?.pause();
    engineRef.current?.seek(0);
    activeEngineRef.current = 'native';
    setActiveEngine('native');
    setActiveYtVideoId(null);
    setCurrentTime(0);
    currentTimeRef.current = 0;
    setCurrentTrack(null);
    setNowPlayingOpen(false);
    setRightPanelOpen(false);
    if (platformAdapter.isDesktop) {
      void platformAdapter
        .invokeDesktop('smtc_update_metadata', {
          title: 'MICA',
          artist: 'Stopped',
          album: 'MICA',
          isPlaying: false,
        })
        .catch(() => {});
    }
    broadcastJamPlayback({ isPlaying: false, positionSec: 0 });
  }, [broadcastJamPlayback]);

  const fisherYatesShuffle = useCallback(<T,>(items: T[]): T[] => {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }, []);

  const fetchRandomCatalogTracks = useCallback(async (): Promise<Track[]> => {
    const pool: Track[] = [...favorites, ...history.map((h) => h.track)].filter(isStrictlyTamilTrack);
    try {
      const res = await fetch(resolveGatewayUrl('/api/music/home'));
      if (res.ok) {
        const data = (await res.json()) as {
          tamil?: Track[];
        };
        if (Array.isArray(data.tamil)) {
          pool.push(...data.tamil.filter(isStrictlyTamilTrack));
        }
      }
    } catch {
      // Offline — use local Tamil favorites/history pool
    }
    const unique = new Map<string, Track>();
    for (const t of pool) {
      if (t?.id && t.streamUrl && !unique.has(t.id)) {
        unique.set(t.id, t);
      }
    }
    return fisherYatesShuffle(Array.from(unique.values()));
  }, [favorites, fisherYatesShuffle, history]);

  const playNext = useCallback(() => {
    const list = queueRef.current;
    const active = currentTrackRef.current;
    if (list.length === 0) {
      if (shuffleRef.current) {
        void fetchRandomCatalogTracks().then((mix) => {
          if (mix.length > 0) playTrack(mix[0], mix);
        });
      }
      return;
    }
    if (shuffleRef.current) {
      if (active) {
        playedShuffleIdsRef.current.add(active.id);
        shuffleHistoryRef.current = [...shuffleHistoryRef.current.slice(-30), active];
      }
      if (list.length === 1) {
        void fetchRandomCatalogTracks().then((mix) => {
          const filtered = mix.filter((t) => t.id !== active?.id);
          if (filtered.length > 0) {
            const nextQueue = active ? [active, ...filtered] : filtered;
            playTrack(filtered[0], nextQueue);
          }
        });
        return;
      }
      let candidates = list.filter(
        (t) => t.id !== active?.id && !playedShuffleIdsRef.current.has(t.id)
      );
      if (candidates.length === 0) {
        playedShuffleIdsRef.current = active ? new Set([active.id]) : new Set();
        candidates = list.filter((t) => t.id !== active?.id);
      }
      const randomTrack = candidates[Math.floor(Math.random() * candidates.length)];
      if (randomTrack) {
        playedShuffleIdsRef.current.add(randomTrack.id);
        playTrack(randomTrack, list);
      }
      return;
    }
    const idx = active ? list.findIndex((t) => t.id === active.id) : -1;
    const nextIdx = idx + 1;
    if (nextIdx < list.length) {
      playTrack(list[nextIdx], list);
    } else if (repeatRef.current === 'all') {
      playTrack(list[0], list);
    }
  }, [fetchRandomCatalogTracks, playTrack]);

  const playPrev = useCallback(() => {
    const pos = engineRef.current?.getCurrentTime() || 0;
    if (pos > 3) {
      engineRef.current?.seek(0);
      broadcastJamPlayback({ positionSec: 0 });
      return;
    }
    if (shuffleRef.current && shuffleHistoryRef.current.length > 0) {
      const prevTrack = shuffleHistoryRef.current[shuffleHistoryRef.current.length - 1];
      shuffleHistoryRef.current = shuffleHistoryRef.current.slice(0, -1);
      if (prevTrack) {
        playTrack(prevTrack, queueRef.current);
        return;
      }
    }
    const list = queueRef.current;
    const active = currentTrackRef.current;
    if (list.length === 0) return;
    const idx = active ? list.findIndex((t) => t.id === active.id) : 0;
    const prevIdx = idx > 0 ? idx - 1 : repeatRef.current === 'all' ? list.length - 1 : 0;
    playTrack(list[prevIdx], list);
  }, [broadcastJamPlayback, playTrack]);

  playNextInternalRef.current = playNext;
  playPrevInternalRef.current = playPrev;

  const togglePlay = useCallback(() => {
    const active = currentTrackRef.current;
    if (!active) return;
    if (autoplayMuted) {
      unmuteAutoplay();
      if (!isPlaying) {
        if (active.isLive && (engineRef.current?.getReadyState() ?? 0) < 2) {
          playTrack(active, queueRef.current);
        } else {
          void engineRef.current?.play();
          broadcastJamPlayback({ isPlaying: true });
        }
      }
      return;
    }
    if (isPlaying) {
      if (activeEngineRef.current === 'yt-iframe') ytEngineRef.current?.pause();
      else engineRef.current?.pause();
      broadcastJamPlayback({ isPlaying: false });
    } else if (activeEngineRef.current === 'yt-iframe') {
      ytEngineRef.current?.play();
      broadcastJamPlayback({ isPlaying: true });
    } else if (active.isLive && (engineRef.current?.getReadyState() ?? 0) < 2) {
      playTrack(active, queueRef.current);
    } else {
      void engineRef.current?.play();
      broadcastJamPlayback({ isPlaying: true });
    }
  }, [autoplayMuted, broadcastJamPlayback, isPlaying, playTrack, unmuteAutoplay]);

  const seekTo = useCallback(
    (sec: number) => {
      if (activeEngineRef.current === 'yt-iframe') ytEngineRef.current?.seek(sec);
      else engineRef.current?.seek(sec);
      setCurrentTime(sec);
      broadcastJamPlayback({ positionSec: sec });
    },
    [broadcastJamPlayback]
  );

  const setVolume = useCallback((v: number) => {
    setVolumeState(v);
    if (v > 0) setMuted(false);
    engineRef.current?.setMuted(false);
    engineRef.current?.setVolume(v);
    ytEngineRef.current?.setMuted(false);
    ytEngineRef.current?.setVolume(v);
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      engineRef.current?.setMuted(next);
      ytEngineRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    setPlaybackRateState(rate);
    engineRef.current?.setPlaybackRate(rate);
    ytEngineRef.current?.setPlaybackRate(rate);
  }, []);

  const playKodaiFm = useCallback(() => {
    engineRef.current?.primeForDirectPlay();
    playTrack(KODAI_FM_TRACK, [KODAI_FM_TRACK]);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setNowPlayingOpen(true);
    }
  }, [playTrack]);

  const playRandomTamilSong = useCallback(async () => {
    const queries = [
      'Anirudh Ravichander Tamil hits',
      'AR Rahman Tamil classics',
      'Harris Jayaraj Tamil melody',
      'Yuvan Shankar Raja Tamil hits',
      'Latest Tamil hit songs 2025',
    ];
    const q = queries[Math.floor(Math.random() * queries.length)];
    let pool: Track[] = [];
    try {
      const res = await fetch(`/api/music/search?q=${encodeURIComponent(q)}&limit=25`);
      if (res.ok) {
        const data = (await res.json()) as { tracks?: Track[] };
        if (Array.isArray(data.tracks)) pool = data.tracks;
      }
    } catch {
      // fallback to local favorites/history
    }
    if (pool.length === 0) {
      pool = [...favorites, ...history.map((h) => h.track)];
    }
    const recent = new Set(recentDiceIdsRef.current);
    const tamilPool = pool.filter((t) => isStrictlyTamilTrack(t));
    const activePool = tamilPool.length > 0 ? tamilPool : pool;
    const candidates = activePool.filter((t) => !recent.has(t.id));
    const chosenList = fisherYatesShuffle(candidates.length > 0 ? candidates : activePool);
    const pick = chosenList[0];
    if (!pick) {
      notify('Unable to load a random Tamil track right now.', 'error');
      return;
    }
    recentDiceIdsRef.current = [pick.id, ...recentDiceIdsRef.current].slice(0, 10);
    playTrack(pick, chosenList.slice(0, 25));
    notify(`Playing random Tamil pick: "${pick.title}"`, 'accent');
  }, [favorites, fisherYatesShuffle, history, notify, playTrack]);

  const toggleShuffle = useCallback(() => {
    const nextShuffle = !shuffleRef.current;
    setShuffle(nextShuffle);
    shuffleRef.current = nextShuffle;

    if (nextShuffle) {
      engineRef.current?.clearStandby();
      const active = currentTrackRef.current;
      const list = queueRef.current;
      playedShuffleIdsRef.current = active ? new Set([active.id]) : new Set();

      if (list.length > 1) {
        originalQueueRef.current = [...list];
        const rest = fisherYatesShuffle(list.filter((t) => t.id !== active?.id));
        const randomized = active ? [active, ...rest] : rest;
        setQueue(randomized);
        broadcastJamPlayback({ queue: randomized });
        if (!active && randomized[0]) {
          playTrack(randomized[0], randomized);
        }
        notify('Random Shuffle ON · Queue shuffled.', 'accent');
      } else {
        void fetchRandomCatalogTracks().then((mix) => {
          if (mix.length === 0) {
            notify('Random Shuffle ON.');
            return;
          }
          const rest = mix.filter((t) => t.id !== active?.id);
          const randomized = active ? [active, ...rest] : rest;
          originalQueueRef.current = list.length > 0 ? [...list] : null;
          setQueue(randomized);
          broadcastJamPlayback({ queue: randomized });
          if (!active && randomized[0]) {
            playTrack(randomized[0], randomized);
            notify(`Playing random mix (${randomized.length} tracks).`, 'accent');
          } else {
            notify(`Random Shuffle ON · ${rest.length} tracks queued.`, 'accent');
          }
        });
      }
    } else {
      engineRef.current?.clearStandby();
      if (originalQueueRef.current && originalQueueRef.current.length > 0) {
        setQueue(originalQueueRef.current);
        broadcastJamPlayback({ queue: originalQueueRef.current });
        originalQueueRef.current = null;
      }
      playedShuffleIdsRef.current.clear();
      notify('Random Shuffle OFF.');
    }
  }, [broadcastJamPlayback, fetchRandomCatalogTracks, fisherYatesShuffle, notify, playTrack]);
  const setNormalizationMode = useCallback((mode: NormalizationMode) => {
    setNormalizationModeState(mode);
    try {
      localStorage.setItem('mica:normalization-mode', mode);
    } catch {
      // ignore storage failure
    }
  }, []);

  const setAudioSourceMode = useCallback((mode: AudioSourceMode) => {
    setAudioSourceModeState(mode);
    audioSourceModeRef.current = mode;
    resolvedStreamCacheRef.current.clear();
    engineRef.current?.clearStandby();
    try {
      localStorage.setItem('mica:audio-source-mode', mode);
    } catch {
      // ignore storage failure
    }
    const active = currentTrackRef.current;
    if (active && !active.isLive && !active.isHls) {
      const resumePos =
        activeEngineRef.current === 'yt-iframe'
          ? ytEngineRef.current?.getCurrentTime() || 0
          : engineRef.current?.getCurrentTime() || 0;
      const shouldResume = isPlaying;
      const gen = ++playbackGenRef.current;
      if (mode === 'yt-iframe') {
        setNowPlayingOpen(true);
        void lookupYouTubeVideoId(active).then(({ videoId, reason }) => {
          if (gen !== playbackGenRef.current) return;
          if (videoId) {
            engineRef.current?.stop();
            activeEngineRef.current = 'yt-iframe';
            setActiveEngine('yt-iframe');
            setActiveYtVideoId(videoId);
            setActiveStreamInfo({
              source: 'youtube',
              codec: 'YouTube IFrame',
              bitrateKbps: null,
              path: 'iframe',
              urlPath: videoId,
              label: 'YouTube IFrame (Official)',
            });
            ytEngineRef.current?.loadVideoById(videoId, shouldResume, resumePos);
            notify('Switched to YouTube (Official Player).');
          } else {
            const fb: Track = { ...active, fallbackReason: reason || 'No YouTube videoId' };
            currentTrackRef.current = fb;
            setCurrentTrack(fb);
            ytEngineRef.current?.stop();
            activeEngineRef.current = 'native';
            setActiveEngine('native');
            setActiveYtVideoId(null);
            void engineRef.current?.loadTrack(fb, shouldResume, resumePos);
            notify(`Playing JioSaavn 320k (YT fallback: ${fb.fallbackReason})`, 'error');
          }
        });
      } else {
        ytEngineRef.current?.stop();
        activeEngineRef.current = 'native';
        setActiveEngine('native');
        setActiveYtVideoId(null);
        const clean: Track = { ...active, fallbackReason: undefined };
        currentTrackRef.current = clean;
        setCurrentTrack(clean);
        void engineRef.current?.loadTrack(clean, shouldResume, resumePos);
        notify('Switched to JioSaavn (320k AAC).');
      }
    }
  }, [isPlaying, lookupYouTubeVideoId, notify]);

  const setCrossfadeSeconds = useCallback((sec: number) => {
    const clamped = Math.max(0, Math.min(12, Math.round(sec)));
    setCrossfadeSecondsState(clamped);
    try {
      localStorage.setItem('mica:crossfade-seconds', String(clamped));
    } catch {
      // ignore storage failure
    }
  }, []);

  const cycleRepeat = useCallback(
    () => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off')),
    []
  );
  const setSleepTimerMinutes = useCallback(
    (minutes: number | null) => {
      if (minutes === null) {
        setSleepTimerSec(null);
        notify('Sleep timer cleared.');
      } else {
        setSleepTimerSec(minutes * 60);
        notify(`Sleep timer set for ${minutes} min.`);
      }
    },
    [notify]
  );

  const enqueueTrack = useCallback(
    (track: Track) => {
      engineRef.current?.clearStandby();
      setQueue((prev) => {
        if (prev.some((t) => t.id === track.id)) return prev;
        const next = [...prev, track];
        broadcastJamPlayback({ queue: next });
        return next;
      });
      notify(`Added "${track.title}" to queue.`);
    },
    [broadcastJamPlayback, notify]
  );

  const removeFromQueue = useCallback(
    (trackId: string) => {
      engineRef.current?.clearStandby();
      setQueue((prev) => {
        const next = prev.filter((t) => t.id !== trackId);
        broadcastJamPlayback({ queue: next });
        return next;
      });
    },
    [broadcastJamPlayback]
  );

  const clearQueue = useCallback(() => {
    engineRef.current?.clearStandby();
    const active = currentTrackRef.current;
    const next = active ? [active] : [];
    setQueue(next);
    broadcastJamPlayback({ queue: next });
  }, [broadcastJamPlayback]);

  // IndexedDB Library Actions
  const favoriteIds = useMemo(() => new Set(favorites.map((t) => t.id)), [favorites]);

  const toggleFavorite = useCallback(
    async (track: Track) => {
      const nowFav = await toggleFavoriteTrack(track);
      recordLikedState(track, nowFav);
      if (nowFav) {
        recordTamilSignal('like_song', { track });
      }
      const updated = await loadFavorites();
      setFavorites(updated);
      notify(nowFav ? `Saved "${track.title}" to Favorites.` : `Removed "${track.title}" from Favorites.`);
    },
    [notify]
  );

  const offlineTrackIds = useMemo(
    () => new Set(offlineTracks.map((t) => t.id)),
    [offlineTracks]
  );

  const toggleOfflineTrack = useCallback(
    async (track: Track) => {
      const exists = offlineTrackIds.has(track.id);
      if (exists) {
        const next = await removeOfflineTrack(track);
        setOfflineTracks(next);
        notify(`Removed "${track.title}" from Downloaded.`);
      } else {
        try {
          notify(`Saving "${track.title}" for offline playback…`);
          const next = await saveTrackOffline(track);
          setOfflineTracks(next);
          notify(`Saved "${track.title}" to Downloaded.`, 'accent');
        } catch {
          notify(`Unable to cache "${track.title}" offline.`, 'error');
        }
      }
    },
    [notify, offlineTrackIds]
  );

  const createPlaylist = useCallback(
    async (name: string, description?: string) => {
      const pl = await createNewPlaylist(name, description);
      setPlaylists(await loadPlaylists());
      notify(`Created playlist "${pl.name}".`, 'accent');
      return pl;
    },
    [notify]
  );

  const importPlaylistWithTracks = useCallback(
    async (
      name: string,
      tracks: Track[],
      description?: string,
      meta?: { sourceKey?: string; coverUrl?: string }
    ) => {
      const pl = await createPlaylistWithTracks(name, tracks, description, meta);
      setPlaylists(await loadPlaylists());
      notify(`Saved "${pl.name}" (${pl.tracks.length} tracks).`, 'accent');
      return pl;
    },
    [notify]
  );

  const likedOnlinePlaylistKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const pl of playlists) {
      if (pl.sourceKey) keys.add(pl.sourceKey);
    }
    return keys;
  }, [playlists]);

  const toggleLikeOnlinePlaylist = useCallback(
    async (onlinePl: OnlinePlaylist, preloadedTracks?: Track[]) => {
      const key = onlinePl.key;
      if (savingOnlinePlaylistKeys.has(key)) return;
      const existing = playlists.find((p) => p.sourceKey === key);
      setSavingOnlinePlaylistKeys((prev) => new Set(prev).add(key));
      try {
        if (existing) {
          await deleteExistingPlaylist(existing.id);
          setPlaylists(await loadPlaylists());
          if (selectedPlaylistId === existing.id) setSelectedPlaylistId(null);
          notify(`Removed "${existing.name}" from Your Playlists.`);
        } else {
          let tracks = Array.isArray(preloadedTracks) && preloadedTracks.length > 0 ? preloadedTracks : [];
          if (tracks.length === 0) {
            const params = new URLSearchParams({
              id: onlinePl.id,
              title: onlinePl.title,
              q: onlinePl.searchQuery,
              limit: '50',
            });
            const res = await fetch(`/api/music/playlist?${params.toString()}`);
            if (res.ok) {
              const data = (await res.json()) as { tracks?: Track[] };
              tracks = Array.isArray(data.tracks) ? data.tracks : [];
            }
          }
          if (tracks.length === 0) {
            notify(`Couldn't load tracks for "${onlinePl.title}".`, 'error');
            return;
          }
          const safeName =
            /^(favorites|liked songs)$/i.test(onlinePl.title.trim())
              ? `Saved ${onlinePl.title.trim()}`
              : onlinePl.title.trim();
          await createPlaylistWithTracks(safeName, tracks, onlinePl.subtitle, {
            sourceKey: key,
            coverUrl: onlinePl.coverUrl || tracks[0]?.artworkUrl,
          });
          setPlaylists(await loadPlaylists());
          notify(`Saved "${safeName}" (${tracks.length} tracks) to Your Playlists.`, 'accent');
        }
      } catch {
        notify(`Couldn't update "${onlinePl.title}".`, 'error');
      } finally {
        setSavingOnlinePlaylistKeys((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [notify, playlists, savingOnlinePlaylistKeys, selectedPlaylistId]
  );

  const renamePlaylist = useCallback(async (id: string, name: string) => {
    const target = playlists.find((p) => p.id === id);
    const trimmed = name.trim();
    if (target?.name && target.name.trim().toLowerCase() !== trimmed.toLowerCase()) {
      recordPlaylistDeleted(target.name);
    }
    await renameExistingPlaylist(id, trimmed);
    setPlaylists(await loadPlaylists());
  }, [playlists]);

  const deletePlaylist = useCallback(
    async (id: string) => {
      const target = playlists.find((p) => p.id === id);
      if (target?.name) {
        recordPlaylistDeleted(target.name);
      }
      await deleteExistingPlaylist(id);
      setPlaylists(await loadPlaylists());
      if (selectedPlaylistId === id) setSelectedPlaylistId(null);
      notify('Playlist deleted.');
    },
    [notify, playlists, selectedPlaylistId]
  );

  const addToPlaylist = useCallback(
    async (playlistId: string, track: Track) => {
      const pl = await addTrackToExistingPlaylist(playlistId, track);
      setPlaylists(await loadPlaylists());
      if (pl) notify(`Added "${track.title}" to ${pl.name}.`);
    },
    [notify]
  );

  const removeFromPlaylist = useCallback(async (playlistId: string, trackId: string) => {
    await removeTrackFromExistingPlaylist(playlistId, trackId);
    setPlaylists(await loadPlaylists());
  }, []);

  const clearHistory = useCallback(async () => {
    await clearAllHistory();
    setHistory([]);
    notify('Listening history cleared.');
  }, [notify]);

  // Exact MICA Android raw-deflate Share Codec (MICA:SONG: & MICA:PLAYLIST:)
  const copyShareText = useCallback(
    async (text: string, title: string, shareUrl?: string, shareCaption?: string) => {
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof window !== 'undefined' &&
        window.innerWidth < 768
      ) {
        try {
          await navigator.share({
            title,
            text: shareCaption || text,
            ...(shareUrl ? { url: shareUrl } : {}),
          });
          return true;
        } catch (err) {
          if ((err as { name?: string })?.name === 'AbortError') return false;
        }
      }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // fallback below
      }
    }
    if (typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) return true;
      } catch {
        // ignore
      }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text, ...(shareUrl ? { url: shareUrl } : {}) });
        return true;
      } catch {
        // ignore
      }
    }
    return false;
  }, []);

  const shareTrack = useCallback(
    async (track: Track) => {
      try {
        const cached = precomputedSongShareRef.current;
        let fullShareText = '';
        let shareCaption = '';
        let shareUrl: string | undefined;
        if (cached && cached.id === track.id) {
          fullShareText = cached.text;
          shareCaption = cached.caption;
          shareUrl = cached.url;
        } else {
          const encoded = await encodeMicaSongShareClient(track);
          fullShareText = encoded.fullShareText;
          shareCaption = encoded.caption;
          const linkMatch = /https:\/\/awt-sriram\.github\.io\/MICA\/s\/#[A-Za-z0-9_-]+/.exec(
            fullShareText
          );
          shareUrl = linkMatch ? linkMatch[0] : undefined;
        }
        const copied = await copyShareText(fullShareText, track.title, shareUrl, shareCaption);
        notify(
          copied ? `Shared "${track.title}" (link copied).` : `Share link ready for "${track.title}".`,
          'accent'
        );
        if (!copied && typeof window !== 'undefined') {
          window.prompt('Copy MICA song share link:', shareUrl || fullShareText);
        }
      } catch {
        notify('Unable to copy song share code.', 'error');
      }
    },
    [copyShareText, notify]
  );

  const sharePlaylist = useCallback(
    async (playlist: Playlist) => {
      try {
        const encoded = await encodeMicaPlaylistShareClient(playlist);
        const fullShareText = encoded.fullShareText;
        const copied = await copyShareText(fullShareText, playlist.name);
        if (!copied && typeof window !== 'undefined') {
          window.prompt('Copy MICA playlist share code:', fullShareText);
        }
        notify(`Copied MICA playlist code for "${playlist.name}".`, 'accent');
      } catch {
        notify('Unable to copy playlist share code.', 'error');
      }
    },
    [copyShareText, notify]
  );

  const decodeAndApplyShare = useCallback(
    async (rawCode: string): Promise<MicaShareDecodeResult | null> => {
      try {
        let data: (MicaShareDecodeResult & { error?: string }) | null = null;
        try {
          const res = await fetch('/api/share/decode', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'MICA',
            },
            body: JSON.stringify({ code: rawCode }),
          });
          if (res.ok) {
            data = (await res.json()) as MicaShareDecodeResult & { error?: string };
          }
        } catch {
          // fallback to client codec
        }
        if (!data) {
          data = await decodeMicaShareClient(rawCode);
        }
        if (!data) {
          notify('Invalid MICA share code.', 'error');
          return null;
        }
        if (data.kind === 'song' && data.song) {
          playTrack(data.song, [data.song]);
          notify(`Playing shared song "${data.song.title}".`, 'accent');
          return data;
        }
        if (data.kind === 'playlist' && data.tracks.length > 0) {
          const pl = await importPlaylistWithTracks(
            data.name || 'Shared MICA Playlist',
            data.tracks,
            'Imported from MICA share code'
          );
          setSelectedPlaylistId(pl.id);
          setActiveView('library');
          return data;
        }
        notify('No playable tracks could be matched from that share code.', 'error');
        return null;
      } catch {
        notify('Unable to decode MICA share code.', 'error');
        return null;
      }
    },
    [importPlaylistWithTracks, notify, playTrack, setActiveView]
  );

  // Pre-warm Kodai FM HLS manifest & precompute currentTrack share payload for instant 1-tap Share
  useEffect(() => {
    if (!currentTrack) {
      precomputedSongShareRef.current = null;
      return;
    }
    let active = true;
    void encodeMicaSongShareClient(currentTrack)
      .then((encoded) => {
        if (!active) return;
        const linkMatch = /https:\/\/awt-sriram\.github\.io\/MICA\/s\/#[A-Za-z0-9_-]+/.exec(
          encoded.fullShareText
        );
        precomputedSongShareRef.current = {
          id: currentTrack.id,
          text: encoded.fullShareText,
          caption: encoded.caption,
          url: linkMatch ? linkMatch[0] : 'https://awt-sriram.github.io/MICA/',
          title: currentTrack.title,
        };
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentTrack]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetch(KODAI_FM_TRACK.streamUrl, { priority: 'low' } as RequestInit).catch(() => {});
    }, 600);
    return () => window.clearTimeout(timer);
  }, []);

  // Auto-resolve deep-linked MICA share hash (#s=... / #p=...), /jam, or direct Kodai 100.5 FM route
  useEffect(() => {
    if (didHandleBootDeepLinkRef.current) return;
    didHandleBootDeepLinkRef.current = true;
    const hash = window.location.hash.toLowerCase();
    const search = window.location.search.toLowerCase();
    const pathname = window.location.pathname.toLowerCase();
    if (pathname.endsWith('/jam') || hash.startsWith('#jam=') || search.includes('jam=')) {
      setLibraryTab('jam');
      setActiveViewRaw('library');
      return;
    }
    if (
      hash.includes('kodai') ||
      hash.includes('100.5') ||
      search.includes('kodai') ||
      search.includes('100.5') ||
      pathname.endsWith('/kodai') ||
      pathname.endsWith('/radio/kodai') ||
      pathname.endsWith('/100.5')
    ) {
      setActiveViewRaw('radio');
      playKodaiFm();
      return;
    }
    if (!hash) return;
    if (hash.startsWith('#s=') || hash.startsWith('#p=')) {
      const fullHref = window.location.href;
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      void decodeAndApplyShare(fullHref);
    }
  }, [decodeAndApplyShare, playKodaiFm]);

  // WebSocket Jam Sync connection with auto-reconnect & sub-250ms drift reconciliation
  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | null = null;
    let pingInterval: number | null = null;

    const applyRemoteRoomState = (
      roomState: JamRoomState,
      serverTimeMs: number,
      myId: string | null
    ) => {
      setJamRoom(roomState);
      if (myId && roomState.hostId === myId) {
        setJamDriftMs(0);
        return;
      }

      isRemoteSyncRef.current = true;
      try {
        if (roomState.queue && roomState.queue.length > 0) setQueue(roomState.queue);

        const estimatedServerNow = Date.now() + clockOffsetMsRef.current;
        const elapsedSinceAnchor = roomState.isPlaying
          ? Math.max(0, (estimatedServerNow - roomState.anchorServerTimeMs) / 1000)
          : 0;
        const targetPos = roomState.anchorPositionSec + elapsedSinceAnchor;

        if (roomState.currentTrack) {
          const sameTrack = currentTrackRef.current?.id === roomState.currentTrack.id;
          if (!sameTrack) {
            setCurrentTrack(roomState.currentTrack);
            setDuration(roomState.currentTrack.durationSec || 0);
            void engineRef.current?.loadTrack(
              roomState.currentTrack,
              roomState.isPlaying,
              targetPos
            );
            setJamDriftMs(0);
          } else {
            const localPos = engineRef.current?.getCurrentTime() || 0;
            const driftMs = Math.round((localPos - targetPos) * 1000);
            setJamDriftMs(Math.abs(driftMs));
            if (Math.abs(driftMs) > 220) {
              engineRef.current?.seek(targetPos);
            }
            if (roomState.isPlaying) {
              void engineRef.current?.play();
            } else {
              engineRef.current?.pause();
            }
          }
        } else {
          engineRef.current?.pause();
        }
        void serverTimeMs;
      } finally {
        window.setTimeout(() => {
          isRemoteSyncRef.current = false;
        }, 120);
      }
    };

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/jam`);
      wsRef.current = ws;

      ws.onopen = () => {
        setJamConnected(true);
        ws.send(JSON.stringify({ type: 'clock:ping', clientTimeMs: Date.now() }));
        pingInterval = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'clock:ping', clientTimeMs: Date.now() }));
          }
        }, 10000);

        if (pendingRoomRejoinRef.current) {
          ws.send(
            JSON.stringify({
              type: 'room:join',
              roomCode: pendingRoomRejoinRef.current.code,
              name: pendingRoomRejoinRef.current.name,
            })
          );
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as Record<string, unknown>;
          if (msg.type === 'connected' && typeof msg.clientId === 'string') {
            setJamClientId(msg.clientId);
            jamClientIdRef.current = msg.clientId;
          } else if (
            msg.type === 'clock:pong' &&
            typeof msg.clientTimeMs === 'number' &&
            typeof msg.serverTimeMs === 'number'
          ) {
            const now = Date.now();
            const rtt = now - msg.clientTimeMs;
            clockOffsetMsRef.current = msg.serverTimeMs + rtt / 2 - now;
          } else if (msg.type === 'room:state' && msg.state) {
            const state = msg.state as JamRoomState;
            applyRemoteRoomState(
              state,
              typeof msg.serverTimeMs === 'number' ? msg.serverTimeMs : Date.now(),
              jamClientIdRef.current
            );
          } else if (msg.type === 'sync:tick' && typeof msg.expectedPositionSec === 'number') {
            const room = jamRoomRef.current;
            if (!room || room.hostId === jamClientIdRef.current) return;
            if (!msg.isPlaying) {
              engineRef.current?.pause();
              return;
            }
            const localPos = engineRef.current?.getCurrentTime() || 0;
            const driftMs = Math.round((localPos - msg.expectedPositionSec) * 1000);
            setJamDriftMs(Math.abs(driftMs));
            if (Math.abs(driftMs) > 220) {
              isRemoteSyncRef.current = true;
              engineRef.current?.seek(msg.expectedPositionSec);
              window.setTimeout(() => {
                isRemoteSyncRef.current = false;
              }, 100);
            }
          } else if (msg.type === 'room:left') {
            setJamRoom(null);
            pendingRoomRejoinRef.current = null;
          } else if (msg.type === 'error' && typeof msg.message === 'string') {
            notify(msg.message, 'error');
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        setJamConnected(false);
        if (pingInterval) {
          window.clearInterval(pingInterval);
          pingInterval = null;
        }
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingInterval) window.clearInterval(pingInterval);
      wsRef.current?.close();
    };
  }, [notify]);

  const createJamRoom = useCallback(
    (displayName: string, bridgeMode: JamBridgeMode = 'ws') => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        notify('Connecting to Jam Sync server… try again in a moment.', 'error');
        return;
      }
      ws.send(
        JSON.stringify({
          type: 'room:create',
          name: displayName || 'Host',
          bridgeMode,
          currentTrack: currentTrackRef.current,
          queue: queueRef.current,
          isPlaying,
          positionSec: engineRef.current?.getCurrentTime() || 0,
        })
      );
      notify(
        bridgeMode === 'android-ntfy'
          ? 'Created MICA Android JAM-XXXX Bridge room.'
          : 'Created Jam Sync room.',
        'accent'
      );
    },
    [isPlaying, notify]
  );

  const joinJamRoom = useCallback(
    (roomCode: string, displayName: string) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        notify('Connecting to Jam Sync server…', 'error');
        return;
      }
      const cleanCode = roomCode.trim().toUpperCase();
      pendingRoomRejoinRef.current = { code: cleanCode, name: displayName || 'Listener' };
      ws.send(
        JSON.stringify({
          type: 'room:join',
          roomCode: cleanCode,
          name: displayName || 'Listener',
        })
      );
    },
    [notify]
  );

  const leaveJamRoom = useCallback(() => {
    pendingRoomRejoinRef.current = null;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'room:leave' }));
    }
    setJamRoom(null);
    setJamDriftMs(0);
    notify('Left Jam Sync room.');
  }, [notify]);

  const toggleDrawer = useCallback((drawer: Exclude<ActiveDrawer, 'none'>) => {
    setActiveDrawer((prev) => (prev === drawer ? 'none' : drawer));
  }, []);

  const closeDrawer = useCallback(() => setActiveDrawer('none'), []);

  const isJamHost = Boolean(jamRoom && jamClientId && jamRoom.hostId === jamClientId);

  const exportLibraryBackup = useCallback((): string => {
    return JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        favorites,
        playlists,
        theme,
      },
      null,
      2
    );
  }, [favorites, playlists, theme]);

  const importLibraryBackup = useCallback(
    async (rawJson: string): Promise<boolean> => {
      try {
        const parsed = JSON.parse(rawJson) as {
          favorites?: Track[];
          playlists?: Playlist[];
        };
        if (Array.isArray(parsed.favorites)) {
          for (const t of parsed.favorites) {
            if (t?.id && !favoriteIds.has(t.id)) {
              await toggleFavoriteTrack(t);
            }
          }
          setFavorites(await loadFavorites());
        }
        if (Array.isArray(parsed.playlists)) {
          for (const pl of parsed.playlists) {
            if (pl?.name && Array.isArray(pl.tracks)) {
              await createPlaylistWithTracks(pl.name, pl.tracks, pl.description, {
                sourceKey: pl.sourceKey,
                coverUrl: pl.coverUrl,
              });
            }
          }
          setPlaylists(await loadPlaylists());
        }
        notify('Library backup restored.', 'accent');
        return true;
      } catch {
        notify('Invalid backup file.', 'error');
        return false;
      }
    },
    [favoriteIds, notify]
  );

  const [syncUsername, setSyncUsername] = useState<string>(() => getStoredSyncUsername());
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncStatusText, setSyncStatusText] = useState<string>(() =>
    getStoredSyncUsername() ? `Linked as @${getStoredSyncUsername()}` : 'Not linked'
  );
  const syncEtagRef = useRef<string | null>(null);
  const applyingCloudRef = useRef(false);
  const skipNextAutoMergeRef = useRef(false);
  const retriedStreamIdRef = useRef<string | null>(null);
  const attemptedArtworkIdsRef = useRef<Set<string>>(new Set());
  const attemptedEmptyPlIdsRef = useRef<Set<string>>(new Set());
  const syncDataRef = useRef({ favorites, playlists, history, syncUsername });
  syncDataRef.current = { favorites, playlists, history, syncUsername };

  const applyCloudLockRef = useRef<Promise<void>>(Promise.resolve());
  const skipNextMountSyncRef = useRef(false);

  const applyCloudSnapshot = useCallback(
    (snap: UsernameSyncSnapshot): Promise<void> => {
      const run = async () => {
        applyingCloudRef.current = true;
        try {
          const curFavs = await loadFavorites();
          const favIds = new Set(curFavs.map((t) => t.id));
          const favByNormTitle = new Map<string, Track>();
          for (const t of curFavs) {
            const norm = stripBaseTitle(t.title);
            if (!norm) continue;
            const prev = favByNormTitle.get(norm);
            if (!prev) {
              favByNormTitle.set(norm, t);
            } else {
              const tRich = t.artist && t.artist !== 'MICA' && t.artist !== 'Opened files';
              const pRich = prev.artist && prev.artist !== 'MICA' && prev.artist !== 'Opened files';
              if (tRich && !pRich) {
                await deleteFavoriteTrack(prev.id);
                favIds.delete(prev.id);
                favByNormTitle.set(norm, t);
              } else {
                await deleteFavoriteTrack(t.id);
                favIds.delete(t.id);
              }
            }
          }
          const localMeta = getLikedSyncMeta();
          const localMetaByNorm = new Map<string, { active: boolean; updatedAt: number }>();
          for (const m of Object.values(localMeta)) {
            if (!m?.track?.title) continue;
            const n = stripBaseTitle(m.track.title);
            if (!n) continue;
            const prevM = localMetaByNorm.get(n);
            if (!prevM || m.updatedAt > prevM.updatedAt) {
              localMetaByNorm.set(n, { active: m.active, updatedAt: m.updatedAt });
            }
          }
          for (const entry of Object.values(snap.liked || {})) {
            if (!entry?.track?.id) continue;
            const t = entry.track;
            const norm = stripBaseTitle(t.title);
            const serverTs = entry.updatedAt || 0;
            const localExact = localMeta[canonicalTrackKey(t)];
            const localNorm = norm ? localMetaByNorm.get(norm) : undefined;
            const newerLocal =
              (localExact && localExact.updatedAt > serverTs ? localExact : null) ||
              (localNorm && localNorm.updatedAt > serverTs ? localNorm : null);
            if (newerLocal && newerLocal.active !== entry.active) {
              continue;
            }
            const existing = norm ? favByNormTitle.get(norm) : undefined;
            if (entry.active) {
              recordLikedState(t, true, entry.updatedAt || Date.now());
              if (!favIds.has(t.id) && !existing) {
                await putFavoriteTrack(t);
                favIds.add(t.id);
                if (norm) favByNormTitle.set(norm, t);
              } else if (existing && !existing.artworkUrl && t.artworkUrl) {
                const merged = {
                  ...existing,
                  artworkUrl: t.artworkUrl,
                  artist: existing.artist === 'MICA' && t.artist && t.artist !== 'MICA' ? t.artist : existing.artist,
                };
                await updateFavoriteTrack(merged);
                if (norm) favByNormTitle.set(norm, merged);
              }
            } else {
              recordLikedState(t, false, entry.updatedAt || Date.now());
              if (favIds.has(t.id)) {
                await deleteFavoriteTrack(t.id);
                favIds.delete(t.id);
                if (norm) favByNormTitle.delete(norm);
              } else if (existing) {
                await deleteFavoriteTrack(existing.id);
                favIds.delete(existing.id);
                if (norm) favByNormTitle.delete(norm);
              }
            }
          }
          const curPls = await loadPlaylists();
          const byName = new Map(curPls.map((p) => [p.name.trim().toLowerCase(), p]));
          for (const cpl of Object.values(snap.playlists || {})) {
            if (!cpl?.name) continue;
            const existing = byName.get(cpl.name.trim().toLowerCase());
            if (cpl.deletedAt) {
              if (existing && (existing.updatedAt || existing.createdAt || 0) <= cpl.deletedAt) {
                await deleteExistingPlaylist(existing.id);
                byName.delete(cpl.name.trim().toLowerCase());
              }
              continue;
            }
            if (!existing) {
              await createPlaylistWithTracks(cpl.name, cpl.tracks || [], cpl.description || '', {
                coverUrl: cpl.coverUrl,
              });
            } else {
              await bulkAddTracksToPlaylist(existing.id, cpl.tracks || []);
            }
          }
        const curHist = await loadHistory();
        const histIds = new Set(curHist.map((h) => h.track.id));
        const incomingHist = Object.values(snap.history || {})
          .filter((h) => h?.track?.id && !histIds.has(h.track.id))
          .sort((a, b) => (a.playedAt || 0) - (b.playedAt || 0));
        if (incomingHist.length > 0) {
          await bulkAppendHistoryTracks(incomingHist);
        }
        const [nextFavs, nextPls, nextHist] = await Promise.all([
          loadFavorites(),
          loadPlaylists(),
          loadHistory(),
        ]);
        skipNextAutoMergeRef.current = true;
        setFavorites(nextFavs);
        setPlaylists(nextPls);
        setHistory(nextHist);
        setSyncStatusText(`Synced as @${snap.username || syncDataRef.current.syncUsername}`);
        // Backfill missing artworkUrl for synced favorites & old playlist tracks
        const fetchArtworkUpdate = async (t: Track): Promise<Track | null> => {
          attemptedArtworkIdsRef.current.add(t.id);
          try {
            const bulletSplit = t.title.split(/[•·|]/).map((s) => s.trim()).filter(Boolean);
            const rawPrimary = bulletSplit[0] || t.title;
            const noQuotes = rawPrimary.replace(/['"`]/g, ' ').replace(/\s+/g, ' ').trim();
            const cleanTitle = noQuotes.replace(/\s*\(From\s+[^)]+\)/gi, '').replace(/\s*\[[^\]]*\]/g, '').trim() || noQuotes;
            const bulletArtist = bulletSplit[1] ? bulletSplit[1].split(/[,&]/)[0].trim() : '';
            const artistHint = (t.artist && t.artist !== 'MICA' && t.artist !== 'Opened files' ? t.artist.split(/[,&]/)[0].trim() : '') || bulletArtist;
            const queries = Array.from(
              new Set(
                [
                  cleanTitle,
                  artistHint ? `${cleanTitle} ${artistHint}` : '',
                  rawPrimary !== cleanTitle ? rawPrimary : '',
                ].filter(Boolean)
              )
            );
            for (const q of queries) {
              const r = await fetch(
                resolveGatewayUrl(`/api/music/search?q=${encodeURIComponent(q)}&limit=5`)
              );
              if (!r.ok) continue;
              const d = (await r.json()) as { tracks?: Track[] };
              const candidates = Array.isArray(d?.tracks) ? d.tracks : [];
              if (candidates.length === 0) continue;
              const targetBase = stripBaseTitle(cleanTitle);
              const targetArtist = artistHint.toLowerCase();
              let best: Track | null = null;
              let bestScore = -1;
              for (const c of candidates) {
                if (!c?.artworkUrl) continue;
                const cBase = stripBaseTitle(c.title || '');
                let score = 0;
                if (cBase === targetBase) score += 10;
                else if (cBase.includes(targetBase) || targetBase.includes(cBase)) score += 5;
                if (targetArtist && (c.artist || '').toLowerCase().includes(targetArtist)) score += 4;
                if (score > bestScore) {
                  bestScore = score;
                  best = c;
                }
              }
              const hit = best || candidates.find((c) => Boolean(c?.artworkUrl)) || candidates[0];
              if (hit && ((hit.artworkUrl && !t.artworkUrl?.trim()) || ((hit.durationSec || 0) > 0 && (!t.durationSec || t.durationSec <= 0)))) {
                return {
                  ...t,
                  artworkUrl: t.artworkUrl?.trim() ? t.artworkUrl : hit.artworkUrl || '',
                  artist: t.artist === 'MICA' && hit.artist ? hit.artist : t.artist,
                  durationSec: t.durationSec && t.durationSec > 0 ? t.durationSec : hit.durationSec || 0,
                  album: t.album || hit.album,
                };
              }
            }
            return null;
          } catch {
            return null;
          }
        };

        const missingArt = nextFavs.filter(
          (t) => (!t.artworkUrl?.trim() || !t.durationSec || t.durationSec <= 0) && String(t.provider) !== 'local' && !attemptedArtworkIdsRef.current.has(t.id)
        );
        if (missingArt.length > 0) {
          void Promise.all(
            missingArt.map(async (t) => {
              const updated = await fetchArtworkUpdate(t);
              if (updated) await updateFavoriteTrack(updated);
              return updated;
            })
          ).then((updates) => {
            const byId = new Map(updates.filter((u): u is NonNullable<typeof u> => Boolean(u)).map((u) => [u.id, u]));
            if (byId.size > 0) {
              setFavorites((prev) => prev.map((f) => byId.get(f.id) || f));
            }
          });
        }

        const emptyPls = nextPls.filter(
          (pl) => (pl.tracks?.length || 0) === 0 && pl.name?.trim() && !attemptedEmptyPlIdsRef.current.has(pl.id)
        );
        if (emptyPls.length > 0) {
          void (async () => {
            for (const pl of emptyPls) {
              attemptedEmptyPlIdsRef.current.add(pl.id);
              try {
                const sr = await fetch(
                  resolveGatewayUrl(`/api/music/playlists?q=${encodeURIComponent(pl.name.trim())}`)
                );
                if (!sr.ok) continue;
                const sd = (await sr.json()) as { playlists?: OnlinePlaylist[] };
                const list = Array.isArray(sd.playlists) ? sd.playlists : [];
                const normName = pl.name.trim().toLowerCase();
                const match =
                  list.find((item) => item.title.trim().toLowerCase() === normName) ||
                  list.find((item) => item.title.trim().toLowerCase().includes(normName) || normName.includes(item.title.trim().toLowerCase()));
                if (!match) continue;
                const params = new URLSearchParams({
                  id: match.id,
                  title: match.title,
                  q: match.searchQuery || match.title,
                  limit: '50',
                });
                const trRes = await fetch(resolveGatewayUrl(`/api/music/playlist?${params.toString()}`));
                let hydrated: Track[] = [];
                if (trRes.ok) {
                  const trData = (await trRes.json()) as { tracks?: Track[] };
                  hydrated = Array.isArray(trData.tracks) ? trData.tracks : [];
                }
                if (hydrated.length === 0) {
                  const cleanQ = pl.name.replace(/[-–—]/g, ' ').replace(/\s+/g, ' ').trim();
                  const fallbackQueries = Array.from(
                    new Set(
                      [
                        cleanQ,
                        /pop/i.test(cleanQ) && /tamil/i.test(cleanQ) ? 'Tamil Pop' : '',
                        /tamil/i.test(cleanQ) ? 'Trending Tamil' : '',
                      ].filter(Boolean)
                    )
                  );
                  for (const fq of fallbackQueries) {
                    const fbRes = await fetch(
                      resolveGatewayUrl(`/api/music/search?q=${encodeURIComponent(fq)}&limit=30`)
                    );
                    if (!fbRes.ok) continue;
                    const fbData = (await fbRes.json()) as { tracks?: Track[] };
                    if (Array.isArray(fbData.tracks) && fbData.tracks.length > 0) {
                      hydrated = fbData.tracks;
                      break;
                    }
                  }
                }
                if (hydrated.length === 0) continue;
                await bulkAddTracksToPlaylist(pl.id, hydrated);
                setPlaylists((prev) =>
                  prev.map((item) =>
                    item.id === pl.id && item.tracks.length === 0
                      ? {
                          ...item,
                          coverUrl: item.coverUrl || match.coverUrl || hydrated[0]?.artworkUrl,
                          tracks: hydrated,
                        }
                      : item
                  )
                );
              } catch {
                // ignore hydration errors
              }
            }
          })();
        }

        const missingPlTracks: Track[] = [];
        const seenPlTrackIds = new Set<string>();
        for (const pl of nextPls) {
          for (const tr of pl.tracks || []) {
            if (
              !tr?.id ||
              (tr.artworkUrl?.trim() && tr.durationSec && tr.durationSec > 0) ||
              String(tr.provider) === 'local' ||
              seenPlTrackIds.has(tr.id) ||
              attemptedArtworkIdsRef.current.has(tr.id)
            ) {
              continue;
            }
            seenPlTrackIds.add(tr.id);
            missingPlTracks.push(tr);
          }
        }
        if (missingPlTracks.length > 0) {
          void (async () => {
            for (let i = 0; i < missingPlTracks.length; i += 10) {
              const batch = missingPlTracks.slice(i, i + 10);
              const updates = await Promise.all(batch.map(fetchArtworkUpdate));
              const byId = new Map(
                updates.filter((u): u is NonNullable<typeof u> => Boolean(u)).map((u) => [u.id, u])
              );
              if (byId.size === 0) continue;
              await Promise.all(nextPls.map((pl) => updatePlaylistTracksMeta(pl.id, byId)));
              setPlaylists((prev) =>
                prev.map((pl) => {
                  let changed = false;
                  const tracks = pl.tracks.map((tr) => {
                    const u = byId.get(tr.id);
                    if (!u) return tr;
                    changed = true;
                    return u;
                  });
                  if (!changed) return pl;
                  return {
                    ...pl,
                    coverUrl: pl.coverUrl || tracks.find((t) => t.artworkUrl)?.artworkUrl,
                    tracks,
                  };
                })
              );
            }
          })();
        }
        } finally {
          applyingCloudRef.current = false;
        }
      };
      const chained = applyCloudLockRef.current.then(run, run);
      applyCloudLockRef.current = chained;
      return chained;
    },
    [syncDataRef]
  );

  const syncLibraryNow = useCallback(async () => {
    const user = normalizeSyncUsername(syncDataRef.current.syncUsername);
    if (!user) return;
    setSyncBusy(true);
    try {
      syncEtagRef.current = null;
      const [freshFavs, freshPls, freshHist] = await Promise.all([
        loadFavorites(),
        loadPlaylists(),
        loadHistory(),
      ]);
      const payload = buildSyncPayload(freshFavs, freshPls, freshHist);
      const { snapshot, etag } = await mergeCloudSync(user, payload);
      syncEtagRef.current = etag;
      await applyCloudSnapshot(snapshot);
    } catch {
      setSyncStatusText(`Offline — queued for @${user}`);
    } finally {
      setSyncBusy(false);
    }
  }, [applyCloudSnapshot]);

  const syncLibraryNowRef = useRef(syncLibraryNow);
  syncLibraryNowRef.current = syncLibraryNow;

  const linkSyncUsername = useCallback(
    async (raw: string): Promise<boolean> => {
      const clean = normalizeSyncUsername(raw);
      if (!clean) {
        notify('Username must be 3-32 characters (a-z, A-Z, 0-9, ., _, -).', 'error');
        return false;
      }
      const previousUser = normalizeSyncUsername(syncDataRef.current.syncUsername);
      const isSwitchingUser = Boolean(
        previousUser && previousUser.toLowerCase() !== clean.toLowerCase()
      );
      skipNextMountSyncRef.current = true;
      setSyncBusy(true);
      try {
        if (isSwitchingUser) {
          // Isolate accounts: never merge previousUser's local online library into clean's cloud account.
          syncEtagRef.current = null;
          try {
            localStorage.removeItem('mica:sync-liked-meta');
            localStorage.removeItem('mica:sync-deleted-playlists');
          } catch {
            // ignore
          }
          const [curFavs, curPls] = await Promise.all([loadFavorites(), loadPlaylists()]);
          for (const fav of curFavs) {
            if (isSyncableOnlineTrack(fav)) {
              await deleteFavoriteTrack(fav.id);
            }
          }
          for (const pl of curPls) {
            const hasOnlySyncable = (pl.tracks || []).length === 0 || (pl.tracks || []).every((t) => isSyncableOnlineTrack(t));
            if (hasOnlySyncable) {
              await deleteExistingPlaylist(pl.id);
            }
          }
          setStoredSyncUsername(clean);
          setSyncUsername(clean);
          const pulled = await fetchCloudSync(clean);
          if (pulled.snapshot) {
            syncEtagRef.current = pulled.etag;
            await applyCloudSnapshot(pulled.snapshot);
          } else {
            const [nextFavs, nextPls] = await Promise.all([loadFavorites(), loadPlaylists()]);
            skipNextAutoMergeRef.current = true;
            setFavorites(nextFavs);
            setPlaylists(nextPls);
            setSyncStatusText(`Synced as @${clean}`);
          }
          notify(`Switched library to @${clean}`, 'accent');
          return true;
        }
        setStoredSyncUsername(clean);
        setSyncUsername(clean);
        const [freshFavs, freshPls, freshHist] = await Promise.all([
          loadFavorites(),
          loadPlaylists(),
          loadHistory(),
        ]);
        if (freshFavs.length === 0 && freshPls.length === 0) {
          const pulled = await fetchCloudSync(clean);
          if (pulled.snapshot) {
            syncEtagRef.current = pulled.etag;
            await applyCloudSnapshot(pulled.snapshot);
            notify(`Linked & synced library as @${clean}`, 'accent');
            return true;
          }
        }
        const payload = buildSyncPayload(freshFavs, freshPls, freshHist);
        const { snapshot, etag } = await mergeCloudSync(clean, payload);
        syncEtagRef.current = etag;
        await applyCloudSnapshot(snapshot);
        notify(`Linked & synced library as @${clean}`, 'accent');
        return true;
      } catch {
        setSyncStatusText(`Linked @${clean} (offline — will sync automatically)`);
        notify(`Linked @${clean} (will sync when online)`, 'accent');
        return true;
      } finally {
        setSyncBusy(false);
      }
    },
    [applyCloudSnapshot, notify]
  );

  const unlinkSyncUsername = useCallback(() => {
    setStoredSyncUsername(null);
    setSyncUsername('');
    syncEtagRef.current = null;
    try {
      localStorage.removeItem('mica:sync-liked-meta');
      localStorage.removeItem('mica:sync-deleted-playlists');
    } catch {
      // ignore
    }
    setSyncStatusText('Not linked');
    notify('Library sync unlinked');
  }, [notify]);

  useEffect(() => {
    const user = normalizeSyncUsername(syncUsername);
    if (!libraryReady || !user || applyingCloudRef.current) return;
    if (skipNextAutoMergeRef.current) {
      skipNextAutoMergeRef.current = false;
      return;
    }
    const t = window.setTimeout(() => {
      void mergeCloudSync(user, buildSyncPayload(favorites, playlists, history))
        .then(({ snapshot: _snapshot, etag }) => {
          syncEtagRef.current = etag;
          setSyncStatusText(`Synced as @${user}`);
        })
        .catch(() => {});
    }, 150);
    return () => window.clearTimeout(t);
  }, [favorites, history, libraryReady, playlists, syncUsername]);

  useEffect(() => {
    const user = normalizeSyncUsername(syncUsername);
    if (!libraryReady || !user) return;
    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const pullIfChanged = async () => {
      try {
        const { snapshot, etag, notModified } = await fetchCloudSync(user, syncEtagRef.current);
        if (!disposed && !notModified && snapshot) {
          syncEtagRef.current = etag;
          await applyCloudSnapshot(snapshot);
        }
      } catch {
        // ignore background poll errors
      }
    };

    const connectWs = () => {
      if (disposed || typeof WebSocket === 'undefined') return;
      try {
        ws = new WebSocket(`wss://mica-gateway.tgbsri2006.workers.dev/sync/${encodeURIComponent(user)}/ws`);
        ws.onmessage = () => {
          void pullIfChanged();
        };
        ws.onclose = () => {
          if (!disposed) {
            reconnectTimer = window.setTimeout(connectWs, 3000);
          }
        };
      } catch {
        // ignore ws errors; fallback poll remains active
      }
    };

    if (skipNextMountSyncRef.current) {
      skipNextMountSyncRef.current = false;
    } else {
      void syncLibraryNowRef.current();
    }
    connectWs();
    const id = window.setInterval(() => void pullIfChanged(), 4_000);
    const onFocus = () => void pullIfChanged();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void pullIfChanged();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [applyCloudSnapshot, libraryReady, syncUsername]);

  const value: MicaContextValue = {
    activeView,
    setActiveView,
    activeHomePill,
    setActiveHomePill,
    openHomeChip,
    canGoBack,
    goBack,
    selectedPlaylistId,
    setSelectedPlaylistId,
    libraryTab,
    setLibraryTab,
    nowPlayingOpen,
    setNowPlayingOpen,
    isVideoFullscreen,
    setIsVideoFullscreen,
    rightPanelOpen,
    setRightPanelOpen,
    pendingLocalMediaPath,
    setPendingLocalMediaPath,
    clearPendingLocalMediaPath,
    registerVideoStopper,
    acquireVideoFocus,
    releaseVideoFocus,
    autoplayBlocked,
    clearAutoplayBlocked,
    autoplayMuted,
    unmuteAutoplay,
    activeDrawer,
    toggleDrawer,
    closeDrawer,
    pendingShieldUrl,
    clearPendingShieldUrl,
    openInShield,
    theme,
    setTheme,
    currentTrack,
    queue,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    volume,
    muted,
    playbackRate,
    shuffle,
    repeat,
    normalizationMode,
    setNormalizationMode,
    audioSourceMode,
    setAudioSourceMode,
    crossfadeSeconds,
    setCrossfadeSeconds,
    activeStreamInfo,
    activeEngine,
    activeYtVideoId,
    attachYouTubeContainer,
    sleepTimerSec,
    playTrack,
    playKodaiFm,
    playRandomTamilSong,
    pauseAudio,
    stopPlayback,
    togglePlay,
    playNext,
    playPrev,
    seekTo,
    setVolume,
    toggleMute,
    setPlaybackRate,
    toggleShuffle,
    cycleRepeat,
    setSleepTimerMinutes,
    enqueueTrack,
    removeFromQueue,
    clearQueue,
    lyrics,
    lyricsLoading,
    favorites,
    favoriteIds,
    offlineTracks,
    offlineTrackIds,
    toggleOfflineTrack,
    playlists,
    history,
    searchHistory,
    topArtists,
    addSearchHistory,
    removeSearchHistory,
    clearSearchHistory,
    toggleFavorite,
    createPlaylist,
    importPlaylistWithTracks,
    likedOnlinePlaylistKeys,
    savingOnlinePlaylistKeys,
    toggleLikeOnlinePlaylist,
    renamePlaylist,
    deletePlaylist,
    addToPlaylist,
    removeFromPlaylist,
    clearHistory,
    shareTrack,
    sharePlaylist,
    decodeAndApplyShare,
    jamConnected,
    jamClientId,
    jamRoom,
    jamDriftMs,
    isJamHost,
    createJamRoom,
    joinJamRoom,
    leaveJamRoom,
    exportLibraryBackup,
    importLibraryBackup,
    syncUsername,
    syncBusy,
    syncStatusText,
    linkSyncUsername,
    unlinkSyncUsername,
    syncLibraryNow,
    toast,
    notify,
  };

  return <MicaContext.Provider value={value}>{children}</MicaContext.Provider>;
};

export function useMica(): MicaContextValue {
  const ctx = useContext(MicaContext);
  if (!ctx) throw new Error('useMica must be used within MicaProvider');
  return ctx;
}
