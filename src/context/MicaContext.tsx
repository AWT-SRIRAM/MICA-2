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
import {
  EQ_BANDS,
  EQ_PRESETS,
  type AiAccessStatus,
  type EqPresetId,
  type HistoryEntry,
  type JamRoomState,
  type LyricsPayload,
  type MicaThemeId,
  type Playlist,
  type Track,
} from '../shared/types';
import {
  addTrackToExistingPlaylist,
  appendHistoryTrack,
  clearAllHistory,
  createNewPlaylist,
  deleteExistingPlaylist,
  loadFavorites,
  loadHistory,
  loadPlaylists,
  loadResumeState,
  removeTrackFromExistingPlaylist,
  renameExistingPlaylist,
  saveResumeState,
  toggleFavoriteTrack,
} from '../storage/libraryDb';

export type ActiveView = 'home' | 'search' | 'library' | 'jam' | 'settings';
export type ActiveDrawer = 'none' | 'eq' | 'lyrics' | 'queue';

interface ToastMessage {
  id: string;
  text: string;
  tone?: 'neutral' | 'accent' | 'error';
}

interface MicaContextValue {
  // Navigation & Drawers
  activeView: ActiveView;
  setActiveView: (v: ActiveView) => void;
  selectedPlaylistId: string | null;
  setSelectedPlaylistId: (id: string | null) => void;
  activeDrawer: ActiveDrawer;
  toggleDrawer: (drawer: Exclude<ActiveDrawer, 'none'>) => void;
  closeDrawer: () => void;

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
  bassBoostDb: number;
  eqPreset: EqPresetId;
  eqGains: number[];
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  sleepTimerSec: number | null;
  playTrack: (track: Track, newQueue?: Track[]) => void;
  togglePlay: () => void;
  playNext: () => void;
  playPrev: () => void;
  seekTo: (sec: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: number) => void;
  setBassBoostDb: (db: number) => void;
  applyEqPreset: (preset: Exclude<EqPresetId, 'custom'>) => void;
  setEqBandGain: (bandIndex: number, db: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setSleepTimerMinutes: (minutes: number | null) => void;
  enqueueTrack: (track: Track) => void;
  removeFromQueue: (trackId: string) => void;
  clearQueue: () => void;

  // Synced Lyrics
  lyrics: LyricsPayload | null;
  lyricsLoading: boolean;

  // IndexedDB Library
  favorites: Track[];
  favoriteIds: Set<string>;
  playlists: Playlist[];
  history: HistoryEntry[];
  toggleFavorite: (track: Track) => Promise<void>;
  createPlaylist: (name: string, description?: string) => Promise<Playlist>;
  renamePlaylist: (id: string, name: string) => Promise<void>;
  deletePlaylist: (id: string) => Promise<void>;
  addToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  removeFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  clearHistory: () => Promise<void>;

  // Jam Sync Rooms
  jamConnected: boolean;
  jamClientId: string | null;
  jamRoom: JamRoomState | null;
  jamDriftMs: number;
  isJamHost: boolean;
  createJamRoom: (displayName: string) => void;
  joinJamRoom: (roomCode: string, displayName: string) => void;
  leaveJamRoom: () => void;

  // AI Access TOTP Gate
  aiStatus: AiAccessStatus;
  refreshAiStatus: () => Promise<void>;
  unlockAi: (code: string) => Promise<{ ok: boolean; error?: string }>;
  lockAi: () => Promise<void>;

  // Toast
  toast: ToastMessage | null;
  notify: (text: string, tone?: ToastMessage['tone']) => void;
}

const THEME_META_COLOR: Record<MicaThemeId, string> = {
  'dark-liquid-glass': '#03060C',
  dark: '#070A0F',
  'white-liquid-glass': '#F4F8FF',
  light: '#F3F6FA',
};

const MicaContext = createContext<MicaContextValue | null>(null);

export const MicaProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeView, setActiveView] = useState<ActiveView>('home');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>('none');

  // 4 Signature MICA Themes (default: dark-liquid-glass)
  const [theme, setThemeState] = useState<MicaThemeId>(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('mica:theme') : null;
    if (
      saved === 'dark-liquid-glass' ||
      saved === 'dark' ||
      saved === 'white-liquid-glass' ||
      saved === 'light'
    ) {
      return saved;
    }
    return 'dark-liquid-glass';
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
  const [bassBoostDb, setBassBoostDbState] = useState(0);
  const [eqPreset, setEqPreset] = useState<EqPresetId>('flat');
  const [eqGains, setEqGains] = useState<number[]>(EQ_BANDS.map(() => 0));
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<'off' | 'all' | 'one'>('off');
  const [sleepTimerSec, setSleepTimerSec] = useState<number | null>(null);

  // Synced Lyrics
  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  // Offline-first IndexedDB Library
  const [favorites, setFavorites] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  // Jam Sync
  const [jamConnected, setJamConnected] = useState(false);
  const [jamClientId, setJamClientId] = useState<string | null>(null);
  const [jamRoom, setJamRoom] = useState<JamRoomState | null>(null);
  const [jamDriftMs, setJamDriftMs] = useState(0);

  // AI Access
  const [aiStatus, setAiStatus] = useState<AiAccessStatus>({
    unlocked: false,
    configuredViaEnv: false,
    needsSetup: false,
  });

  // Toast
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Mutable refs for audio engine callbacks & Jam Sync reconciliation
  const engineRef = useRef<MicaAudioEngine | null>(null);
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

  const setTheme = useCallback((next: MicaThemeId) => {
    setThemeState(next);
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
      },
      onBufferingChange: (buf) => {
        setIsBuffering(buf);
      },
      onEnded: () => {
        if (repeatRef.current === 'one' && currentTrackRef.current) {
          engine.seek(0);
          void engine.play();
          broadcastJamPlayback({ isPlaying: true, positionSec: 0 });
          return;
        }
        playNextInternalRef.current();
      },
      onError: (msg) => {
        notify(msg, 'error');
      },
      onMediaSessionNext: () => playNextInternalRef.current(),
      onMediaSessionPrev: () => playPrevInternalRef.current(),
    });
    engineRef.current = engine;
    return () => {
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
          setBassBoostDbState(resume.bassBoostDb ?? 0);
          setEqPreset(resume.eqPreset ?? 'flat');
          setEqGains(resume.eqGains?.length === EQ_BANDS.length ? resume.eqGains : EQ_BANDS.map(() => 0));
          setShuffle(Boolean(resume.shuffle));
          setRepeat(resume.repeat ?? 'off');
          if (resume.queue?.length) setQueue(resume.queue);
          if (resume.currentTrack) {
            setCurrentTrack(resume.currentTrack);
            setDuration(resume.currentTrack.durationSec || 0);
            setCurrentTime(resume.positionSec || 0);
            void engineRef.current?.loadTrack(resume.currentTrack, false, resume.positionSec || 0);
          }
          engineRef.current?.setVolume(resume.volume ?? 0.85);
          engineRef.current?.setPlaybackRate(resume.playbackRate ?? 1);
          engineRef.current?.setBassBoost(resume.bassBoostDb ?? 0);
          if (resume.eqGains?.length === EQ_BANDS.length) {
            engineRef.current?.setEqGains(resume.eqGains);
          }
        }
      } catch {
        // IndexedDB unavailable in private sandbox; continue with memory state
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
        bassBoostDb,
        eqPreset,
        eqGains,
        shuffle,
        repeat,
        updatedAt: Date.now(),
      }).catch(() => {});
    }, 5000);
    return () => window.clearInterval(timer);
  }, [volume, playbackRate, bassBoostDb, eqPreset, eqGains, shuffle, repeat]);

  // Preload next track in queue for gapless feel
  useEffect(() => {
    if (!currentTrack || queue.length < 2) return;
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const next = idx >= 0 ? queue[idx + 1] : queue[0];
    if (next) {
      engineRef.current?.preloadNextTrack(next);
    }
  }, [currentTrack, queue]);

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

  // AI Access status check
  const refreshAiStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/status', { credentials: 'include' });
      if (res.ok) {
        const data = (await res.json()) as AiAccessStatus;
        setAiStatus(data);
      }
    } catch {
      // Offline
    }
  }, []);

  useEffect(() => {
    void refreshAiStatus();
  }, [refreshAiStatus]);

  const unlockAi = useCallback(
    async (code: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/ai/unlock', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'MICA',
          },
          body: JSON.stringify({ code }),
        });
        const data = (await res.json()) as AiAccessStatus & { error?: string };
        if (!res.ok) {
          return { ok: false, error: data.error || 'Verification failed.' };
        }
        setAiStatus({
          unlocked: Boolean(data.unlocked),
          configuredViaEnv: Boolean(data.configuredViaEnv),
          needsSetup: Boolean(data.needsSetup),
          expiresAt: data.expiresAt,
        });
        notify('AI Access unlocked for this session.', 'accent');
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error contacting server.' };
      }
    },
    [notify]
  );

  const lockAi = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/lock', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'MICA' },
      });
      if (res.ok) {
        const data = (await res.json()) as AiAccessStatus;
        setAiStatus(data);
        notify('AI Access locked.');
      }
    } catch {
      notify('Unable to lock AI session while offline.', 'error');
    }
  }, [notify]);

  // Core playback actions
  const playTrack = useCallback(
    (track: Track, newQueue?: Track[]) => {
      const nextQueue = newQueue && newQueue.length > 0 ? newQueue : queueRef.current;
      const ensuredQueue = nextQueue.some((t) => t.id === track.id)
        ? nextQueue
        : [track, ...nextQueue];
      setQueue(ensuredQueue);
      setCurrentTrack(track);
      setDuration(track.durationSec || 0);
      setCurrentTime(0);
      void engineRef.current?.loadTrack(track, true, 0);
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
    [broadcastJamPlayback]
  );

  const playNext = useCallback(() => {
    const list = queueRef.current;
    const active = currentTrackRef.current;
    if (list.length === 0) return;
    if (shuffleRef.current && list.length > 1) {
      const candidates = list.filter((t) => t.id !== active?.id);
      const randomTrack = candidates[Math.floor(Math.random() * candidates.length)];
      if (randomTrack) playTrack(randomTrack, list);
      return;
    }
    const idx = active ? list.findIndex((t) => t.id === active.id) : -1;
    const nextIdx = idx + 1;
    if (nextIdx < list.length) {
      playTrack(list[nextIdx], list);
    } else if (repeatRef.current === 'all') {
      playTrack(list[0], list);
    }
  }, [playTrack]);

  const playPrev = useCallback(() => {
    const pos = engineRef.current?.getCurrentTime() || 0;
    if (pos > 3) {
      engineRef.current?.seek(0);
      broadcastJamPlayback({ positionSec: 0 });
      return;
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
    if (!currentTrackRef.current) return;
    if (isPlaying) {
      engineRef.current?.pause();
      broadcastJamPlayback({ isPlaying: false });
    } else {
      void engineRef.current?.play();
      broadcastJamPlayback({ isPlaying: true });
    }
  }, [broadcastJamPlayback, isPlaying]);

  const seekTo = useCallback(
    (sec: number) => {
      engineRef.current?.seek(sec);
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
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      engineRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    setPlaybackRateState(rate);
    engineRef.current?.setPlaybackRate(rate);
  }, []);

  const setBassBoostDb = useCallback((db: number) => {
    setBassBoostDbState(db);
    engineRef.current?.setBassBoost(db);
  }, []);

  const applyEqPreset = useCallback((preset: Exclude<EqPresetId, 'custom'>) => {
    const gains = [...EQ_PRESETS[preset].gains];
    setEqPreset(preset);
    setEqGains(gains);
    engineRef.current?.setEqGains(gains);
  }, []);

  const setEqBandGain = useCallback((bandIndex: number, db: number) => {
    setEqPreset('custom');
    setEqGains((prev) => {
      const next = [...prev];
      next[bandIndex] = db;
      engineRef.current?.setEqGains(next);
      return next;
    });
  }, []);

  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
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
      setQueue((prev) => {
        const next = prev.filter((t) => t.id !== trackId);
        broadcastJamPlayback({ queue: next });
        return next;
      });
    },
    [broadcastJamPlayback]
  );

  const clearQueue = useCallback(() => {
    const active = currentTrackRef.current;
    const next = active ? [active] : [];
    setQueue(next);
    broadcastJamPlayback({ queue: next });
  }, [broadcastJamPlayback]);

  // WebSocket Jam Sync connection with auto-reconnect & sub-250ms drift reconciliation
  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | null = null;
    let pingInterval: number | null = null;

    const applyRemoteRoomState = (roomState: JamRoomState, serverTimeMs: number, myId: string | null) => {
      setJamRoom(roomState);
      // Listeners synchronize strictly to server-authoritative clock
      if (myId && roomState.hostId === myId) {
        setJamDriftMs(0);
        return;
      }

      isRemoteSyncRef.current = true;
      try {
        if (roomState.queue) setQueue(roomState.queue);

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
        // Keep serverTimeMs referenced cleanly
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
            if (!msg.isPlaying) return;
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
    (displayName: string) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        notify('Connecting to Jam Sync server… try again in a moment.', 'error');
        return;
      }
      ws.send(
        JSON.stringify({
          type: 'room:create',
          name: displayName || 'Host',
          currentTrack: currentTrackRef.current,
          queue: queueRef.current,
          isPlaying,
          positionSec: engineRef.current?.getCurrentTime() || 0,
        })
      );
      notify('Created Jam Sync room.', 'accent');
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

  // IndexedDB Library Actions
  const favoriteIds = useMemo(() => new Set(favorites.map((t) => t.id)), [favorites]);

  const toggleFavorite = useCallback(
    async (track: Track) => {
      const nowFav = await toggleFavoriteTrack(track);
      const updated = await loadFavorites();
      setFavorites(updated);
      notify(nowFav ? `Saved "${track.title}" to Favorites.` : `Removed "${track.title}" from Favorites.`);
    },
    [notify]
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

  const renamePlaylist = useCallback(async (id: string, name: string) => {
    await renameExistingPlaylist(id, name);
    setPlaylists(await loadPlaylists());
  }, []);

  const deletePlaylist = useCallback(
    async (id: string) => {
      await deleteExistingPlaylist(id);
      setPlaylists(await loadPlaylists());
      if (selectedPlaylistId === id) setSelectedPlaylistId(null);
      notify('Playlist deleted.');
    },
    [notify, selectedPlaylistId]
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

  const toggleDrawer = useCallback((drawer: Exclude<ActiveDrawer, 'none'>) => {
    setActiveDrawer((prev) => (prev === drawer ? 'none' : drawer));
  }, []);

  const closeDrawer = useCallback(() => setActiveDrawer('none'), []);

  const isJamHost = Boolean(jamRoom && jamClientId && jamRoom.hostId === jamClientId);

  const value: MicaContextValue = {
    activeView,
    setActiveView,
    selectedPlaylistId,
    setSelectedPlaylistId,
    activeDrawer,
    toggleDrawer,
    closeDrawer,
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
    bassBoostDb,
    eqPreset,
    eqGains,
    shuffle,
    repeat,
    sleepTimerSec,
    playTrack,
    togglePlay,
    playNext,
    playPrev,
    seekTo,
    setVolume,
    toggleMute,
    setPlaybackRate,
    setBassBoostDb,
    applyEqPreset,
    setEqBandGain,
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
    playlists,
    history,
    toggleFavorite,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    addToPlaylist,
    removeFromPlaylist,
    clearHistory,
    jamConnected,
    jamClientId,
    jamRoom,
    jamDriftMs,
    isJamHost,
    createJamRoom,
    joinJamRoom,
    leaveJamRoom,
    aiStatus,
    refreshAiStatus,
    unlockAi,
    lockAi,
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
