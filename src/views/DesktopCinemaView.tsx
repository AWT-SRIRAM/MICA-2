import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MICA_SPRINGS } from '../theme/micaMotion';
import {
  Film,
  FolderPlus,
  HardDrive,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import {
  MicaArrowBackIcon,
  MicaAspectRatioIcon,
  MicaBrightnessIcon,
  MicaCastIcon,
  MicaEqualizerIcon,
  MicaForward10Icon,
  MicaFullscreenExitIcon,
  MicaFullscreenIcon,
  MicaHdIcon,
  MicaInfoIcon,
  MicaLockIcon,
  MicaLockOpenIcon,
  MicaLoopExchangeIcon,
  MicaLoopIcon,
  MicaMonoLogo,
  MicaMoreHorizIcon,
  MicaMusicNoteIcon,
  MicaNextIcon,
  MicaPauseIcon,
  MicaPipIcon,
  MicaPlayIcon,
  MicaPrevIcon,
  MicaReplay10Icon,
  MicaShuffleIcon,
  MicaSleepMoonIcon,
  MicaSpeedIcon,
  MicaSubtitlesIcon,
  MicaSyncIcon,
  MicaTranslateIcon,
  MicaVolumeMuteIcon,
  MicaVolumeUpIcon,
} from '../components/MicaIcons';
import { convertFileSrc } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useMica } from '../context/MicaContext';
import { MicaSeekBar } from '../components/MicaSeekBar';
import { platformAdapter } from '../platform/adapter';
import { mpvClient } from '../platform/mpvClient';
import {
  loadCloudSubtitleConfig,
  saveCloudSubtitleConfig,
  transcribeAudioViaCloud,
} from '../utils/cloudSubtitles';
import {
  DEFAULT_SUBTITLE_STYLE,
  findActiveSubtitleText,
  parseSubtitleText,
  serializeCuesToSrt,
  SUBTITLE_PRESETS,
  type LocalSubtitleCue,
  type SubtitleStyleConfig,
} from '../utils/localSubtitles';

interface LocalVideoItem {
  id: number;
  path: string;
  title: string;
  folder: string;
  size_bytes: number;
  resume_sec: number;
  thumb_path?: string | null;
  duration_sec?: number;
}

interface LocalSubtitleItem {
  path: string;
  name: string;
  format: string;
}

interface VlcTrack {
  id: number;
  name: string;
  kind: 'audio' | 'subtitle';
}

interface VlcStateSnapshot {
  available: boolean;
  active: boolean;
  playing: boolean;
  ended?: boolean;
  time_ms: number;
  duration_ms: number;
  rate: number;
  volume: number;
  muted: boolean;
  audio_track: number;
  spu_track: number;
  version?: string;
  hwdec?: string;
  tracks: VlcTrack[];
}

interface OnlineSubResult {
  id: string;
  title: string;
  language: string;
  format: string;
  downloadUrl: string;
}

type AspectMode = 'fit' | 'fill' | '16:9' | '4:3';

const SPEED_STOPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4];
const SUBTITLE_STYLE_KEY = 'mica:desktop-subtitle-style';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const AUTO_HWDEC = 'd3d11va,dxva2-copy,vulkan,auto-safe';

export const DesktopCinemaView: React.FC = () => {
  const {
    notify,
    acquireVideoFocus,
    registerVideoStopper,
    pendingLocalMediaPath,
    clearPendingLocalMediaPath,
    isVideoFullscreen,
    setIsVideoFullscreen,
  } = useMica();
  const [folderInput, setFolderInput] = useState('');
  const [videos, setVideos] = useState<LocalVideoItem[]>([]);
  const [authorizedFolders, setAuthorizedFolders] = useState<string[]>([]);
  const [defaultVideosDir, setDefaultVideosDir] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);

  const [activeVideo, setActiveVideo] = useState<LocalVideoItem | null>(null);
  const [activeStreamUrl, setActiveStreamUrl] = useState<string | null>(null);
  const [useNativeMpv, setUseNativeMpv] = useState(false);
  const [isPipWindow, setIsPipWindow] = useState(false);
  const [useNativeVlc, setUseNativeVlc] = useState(false);
  const [vlcVersion, setVlcVersion] = useState<string>('');
  const [vlcTracks, setVlcTracks] = useState<VlcTrack[]>([]);
  const [vlcAudioTrack, setVlcAudioTrack] = useState(-1);
  const [vlcSpuTrack, setVlcSpuTrack] = useState(-1);
  const [onlineSubs, setOnlineSubs] = useState<OnlineSubResult[]>([]);
  const [onlineSubLoading, setOnlineSubLoading] = useState(false);
  const [translatedSubLine, setTranslatedSubLine] = useState<string>('');
  const [asrProvider, setAsrProvider] = useState<'groq' | 'deepgram'>(() => {
    try {
      return localStorage.getItem('mica:asr-provider') === 'deepgram' ? 'deepgram' : 'groq';
    } catch {
      return 'groq';
    }
  });
  const [asrApiKey, setAsrApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem('mica:asr-key') || '';
    } catch {
      return '';
    }
  });
  const [transcribing, setTranscribing] = useState(false);
  const [transcribeProgress, setTranscribeProgress] = useState(0);
  const [transcribeStage, setTranscribeStage] = useState('Ready');
  const [transcribeError, setTranscribeError] = useState('');
  const [cloudHfToken, setCloudHfToken] = useState(() => loadCloudSubtitleConfig().hfToken);
  const [cloudApiToken, setCloudApiToken] = useState(() => loadCloudSubtitleConfig().apiToken);
  const [showCloudTokens, setShowCloudTokens] = useState(() => {
    const cfg = loadCloudSubtitleConfig();
    return !cfg.hfToken || !cfg.apiToken;
  });

  // Cinema playback state
  const containerRef = useRef<HTMLDivElement | null>(null);
  const vlcBoxRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const subInputRef = useRef<HTMLInputElement | null>(null);
  const secondarySubInputRef = useRef<HTMLInputElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [videoMeta, setVideoMeta] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [playbackRate, setPlaybackRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [aspectMode, setAspectMode] = useState<AspectMode>('fit');
  const [zoomPct, setZoomPct] = useState(100);
  const [locked, setLocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);

  // Panels & Floating Popovers inside Cinema (Windows 11 Media Player spec)
  const [openPanel, setOpenPanel] = useState<'none' | 'subtitles' | 'speed' | 'display' | 'info'>('none');
  const [activePopover, setActivePopover] = useState<'none' | 'subtitles-audio' | 'volume' | 'more'>('none');
  const [subPopoverView, setSubPopoverView] = useState<'main' | 'styles' | 'sync' | 'transcribe' | 'online' | 'translate'>('main');
  const [onlineSubDropdownOpen, setOnlineSubDropdownOpen] = useState(false);
  const [aiUnlocked, setAiUnlocked] = useState(false);
  const [subTargetLang, setSubTargetLang] = useState('ta');
  const [morePopoverView, setMorePopoverView] = useState<'main' | 'speed' | 'display' | 'info' | 'eq' | 'sleep'>('main');
  const [shuffleVideos, setShuffleVideos] = useState(false);
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('off');
  const [eqPreset, setEqPreset] = useState<'Flat' | 'Cinema' | 'Vocal' | 'Bass'>('Flat');
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
  const [abLoop, setAbLoop] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [resumePromptSec, setResumePromptSec] = useState<number | null>(null);

  // Subtitles state
  const [sidecarSubs, setSidecarSubs] = useState<LocalSubtitleItem[]>([]);
  const [activeSubName, setActiveSubName] = useState<string>('Off');
  const [primaryCues, setPrimaryCues] = useState<LocalSubtitleCue[]>([]);
  const [secondarySubName, setSecondarySubName] = useState<string>('Off');
  const [secondaryCues, setSecondaryCues] = useState<LocalSubtitleCue[]>([]);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [subtitleOffsetSec, setSubtitleOffsetSec] = useState(0);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyleConfig>(() => {
    try {
      const saved = localStorage.getItem(SUBTITLE_STYLE_KEY);
      if (saved) return { ...DEFAULT_SUBTITLE_STYLE, ...JSON.parse(saved) };
    } catch {
      // ignore storage errors
    }
    return DEFAULT_SUBTITLE_STYLE;
  });

  const hideTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastSavedResumeRef = useRef(0);
  const activeVideoRef = useRef<LocalVideoItem | null>(null);
  const currentTimeRef = useRef(0);
  const useNativeMpvRef = useRef(false);
  const useNativeVlcRef = useRef(false);
  const isPipWindowRef = useRef(false);
  const isVideoFullscreenRef = useRef(false);
  const lockedRef = useRef(false);

  activeVideoRef.current = activeVideo;
  currentTimeRef.current = currentTime;
  useNativeMpvRef.current = useNativeMpv;
  useNativeVlcRef.current = useNativeVlc;
  isPipWindowRef.current = isPipWindow;
  isVideoFullscreenRef.current = isVideoFullscreen;
  lockedRef.current = locked;

  useEffect(() => {
    try {
      localStorage.setItem(SUBTITLE_STYLE_KEY, JSON.stringify(subtitleStyle));
    } catch {
      // ignore
    }
  }, [subtitleStyle]);

  const showFeedback = useCallback((msg: string) => {
    setFeedbackToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setFeedbackToast(null), 1300);
  }, []);

  const openPanelRef = useRef(openPanel);
  const endedHandledForIdRef = useRef<number | null>(null);
  openPanelRef.current = openPanel;

  const bumpControlsVisibility = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (openPanelRef.current === 'none' && activePopoverRef.current === 'none') {
        setControlsVisible(false);
      }
    }, 2500);
  }, []);

  const refreshVideos = useCallback(async () => {
    if (!platformAdapter.isDesktop) return;
    setLoading(true);
    try {
      const [rows, perm] = await Promise.all([
        platformAdapter.invokeDesktop<LocalVideoItem[]>('library_list_videos'),
        platformAdapter
          .invokeDesktop<{ default_videos_dir: string | null; authorized_folders: string[] }>(
            'library_get_permission_state'
          )
          .catch(() => null),
      ]);
      const list = Array.isArray(rows) ? rows : [];
      setVideos(list);
      if (perm) {
        setDefaultVideosDir(perm.default_videos_dir);
        setAuthorizedFolders(Array.isArray(perm.authorized_folders) ? perm.authorized_folders : []);
      }

      // Extract native Windows frame thumbnails in background for any uncached videos
      const missing = list.filter((v) => !v.thumb_path).slice(0, 24);
      for (const item of missing) {
        void platformAdapter
          .invokeDesktop<string | null>('library_get_video_thumbnail', {
            videoId: item.id,
            videoPath: item.path,
          })
          .then((tp) => {
            if (!tp) return;
            setVideos((prev) =>
              prev.map((v) => (v.id === item.id ? { ...v, thumb_path: tp } : v))
            );
          })
          .catch(() => {});
      }
    } catch {
      notify('Unable to list local desktop videos.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void refreshVideos();
  }, [refreshVideos]);

  const handleGrantDefaultVideos = async () => {
    if (scanning) return;
    setScanning(true);
    try {
      const res = await platformAdapter.invokeDesktop<{ folder_path: string; count: number }>(
        'library_grant_default_videos_folder'
      );
      notify(`Allowed Videos folder (${res.count} videos).`, 'accent');
      await refreshVideos();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to access Videos folder.', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleBrowseFolder = async () => {
    try {
      const selected = await platformAdapter.invokeDesktop<string | null>('plugin:dialog|open', {
        options: { directory: true, multiple: false, title: 'Select Video Folder' },
      });
      if (typeof selected === 'string' && selected.trim()) {
        setScanning(true);
        const count = await platformAdapter.invokeDesktop<number>('library_scan_folder', {
          folderPath: selected,
        });
        notify(`Indexed ${count} local videos.`, 'accent');
        await refreshVideos();
      }
    } catch {
      notify('Unable to open folder picker.', 'error');
    } finally {
      setScanning(false);
    }
  };

  const saveResumePosition = useCallback(
    async (videoId: number, sec: number) => {
      if (!platformAdapter.isDesktop || !Number.isFinite(sec) || sec < 2) return;
      try {
        await platformAdapter.invokeDesktop('library_save_resume', {
          videoId,
          resumeSec: sec,
        });
        setVideos((prev) =>
          prev.map((v) => (v.id === videoId ? { ...v, resume_sec: sec } : v))
        );
      } catch {
        // ignore background resume save error
      }
    },
    []
  );

  const loadSubtitleFromPath = useCallback(
    async (sub: LocalSubtitleItem, secondary = false) => {
      try {
        const text = await platformAdapter.invokeDesktop<string>('library_read_subtitle', {
          subtitlePath: sub.path,
        });
        const cues = parseSubtitleText(text, true);
        if (secondary) {
          setSecondaryCues(cues);
          setSecondarySubName(sub.name);
        } else {
          setPrimaryCues(cues);
          setActiveSubName(sub.name);
          setSubtitlesEnabled(true);
          if (cues.length > 0 && (useNativeVlcRef.current || useNativeMpvRef.current)) {
            const tempPath = await platformAdapter.invokeDesktop<string>(
              'library_write_temp_subtitle',
              { content: serializeCuesToSrt(cues) }
            );
            if (useNativeVlcRef.current) {
              await platformAdapter.invokeDesktop('vlc_command', {
                cmd: 'add_subtitle',
                argStr: tempPath,
              });
            } else if (useNativeMpvRef.current) {
              await mpvClient.addSubtitle(tempPath);
            }
          }
        }
        showFeedback(`Subtitle: ${sub.name} (${cues.length} cues)`);
      } catch {
        notify(`Unable to read subtitle "${sub.name}".`, 'error');
      }
    },
    [notify, showFeedback]
  );

  const handleSubtitleFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    secondary = false
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const cues = parseSubtitleText(String(reader.result || ''), true);
      if (secondary) {
        setSecondaryCues(cues);
        setSecondarySubName(file.name);
      } else {
        setPrimaryCues(cues);
        setActiveSubName(file.name);
        setSubtitlesEnabled(true);
        if (cues.length > 0 && (useNativeVlcRef.current || useNativeMpvRef.current)) {
          void platformAdapter
            .invokeDesktop<string>('library_write_temp_subtitle', {
              content: serializeCuesToSrt(cues),
            })
            .then((tempPath) => {
              if (useNativeVlcRef.current) {
                return platformAdapter.invokeDesktop('vlc_command', {
                  cmd: 'add_subtitle',
                  argStr: tempPath,
                });
              }
              return mpvClient.addSubtitle(tempPath);
            })
            .catch(() => {});
        }
      }
      showFeedback(`Loaded ${file.name} (${cues.length} cues)`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleScanFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = folderInput.trim();
    if (!target || scanning) return;
    setScanning(true);
    try {
      const res = await platformAdapter.invokeDesktop<{
        kind: 'video' | 'audio' | 'folder';
        video?: LocalVideoItem;
        path?: string;
        title?: string;
        folder_path?: string;
        count?: number;
      }>('resolve_local_path', { rawPath: target });
      setFolderInput('');
      if (res.kind === 'video' && res.video) {
        await refreshVideos();
        await handleOpenVideo(res.video);
      } else if (res.kind === 'audio' && res.path) {
        acquireVideoFocus();
        const ok = await mpvClient.ensureInit('audio');
        if (ok) {
          await mpvClient.loadFile(res.path, 0);
          notify(`Playing "${res.title || 'Local Audio'}"`, 'accent');
        }
      } else if (res.kind === 'folder') {
        notify(`Indexed ${res.count ?? 0} local videos.`, 'accent');
        await refreshVideos();
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Path not found on this PC.', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleOpenVideo = async (video: LocalVideoItem) => {
    try {
      acquireVideoFocus();
      // 1. Primary: bundled VideoLAN libVLC (stable Win32 HWND + full codec & subtitle support)
      if (useNativeMpvRef.current) {
        await mpvClient.stop().catch(() => {});
      }
      let nativeOpened = false;
      try {
        const vlcRes = await platformAdapter.invokeDesktop<VlcStateSnapshot>('vlc_open', {
          pathOrUrl: video.path,
          hwdec: AUTO_HWDEC,
          resumeSec: video.resume_sec > 5 ? video.resume_sec : 0,
        });
        if (vlcRes?.available) {
          nativeOpened = true;
          useNativeVlcRef.current = true;
          useNativeMpvRef.current = false;
          setUseNativeVlc(true);
          setUseNativeMpv(false);
          setVlcVersion(vlcRes.version || '3.0.21');
          setVlcTracks(Array.isArray(vlcRes.tracks) ? vlcRes.tracks : []);
          setVlcAudioTrack(vlcRes.audio_track ?? -1);
          setVlcSpuTrack(vlcRes.spu_track ?? -1);
        }
      } catch {
        nativeOpened = false;
      }

      // 2. Fallback: transparent libmpv (only if libVLC is unavailable)
      let mpvOpened = false;
      if (!nativeOpened) {
        useNativeVlcRef.current = false;
        setUseNativeVlc(false);
        try {
          const ok = await mpvClient.ensureInit('video');
          if (ok) {
            await mpvClient.loadFile(video.path, video.resume_sec > 5 ? video.resume_sec : 0);
            mpvOpened = true;
            useNativeMpvRef.current = true;
            setUseNativeMpv(true);
            window.setTimeout(() => {
              void mpvClient.getTrackList().then((tracks) => {
                if (tracks.length > 0) {
                  setVlcTracks(
                    tracks
                      .filter((t) => t.type === 'audio' || t.type === 'sub')
                      .map((t) => ({
                        id: t.id,
                        name: t.title || t.lang || `${t.type.toUpperCase()} #${t.id}`,
                        kind: t.type === 'audio' ? 'audio' : 'subtitle',
                      }))
                  );
                }
              });
            }, 900);
          }
        } catch {
          mpvOpened = false;
        }
      }

      // 3. Fallback: local HTTP Range <video> stream
      let streamUrl: string | null = null;
      if (!nativeOpened && !mpvOpened) {
        useNativeMpvRef.current = false;
        setUseNativeMpv(false);
        const res = await platformAdapter
          .invokeDesktop<{ stream_url?: string }>('mpv_open_media', {
            filePath: video.path,
            config: {
              hwdec: AUTO_HWDEC,
              vo: 'gpu',
              hdr_compute_peak: true,
              sub_ass: true,
              audio_track_id: null,
              subtitle_track_id: null,
            },
          })
          .catch(() => null);
        streamUrl = res?.stream_url || null;
      }
      setActiveVideo(video);
      setActiveStreamUrl(nativeOpened || mpvOpened ? null : streamUrl);
      setCurrentTime(0);
      setDuration(0);
      setPlaybackRate(1);
      setOpenPanel('none');
      setActivePopover('none');
      setSubPopoverView('main');
      setMorePopoverView('main');
      setAbLoop({ a: null, b: null });
      endedHandledForIdRef.current = null;
      setLocked(false);
      setPrimaryCues([]);
      setActiveSubName('Off');
      setSecondaryCues([]);
      setSecondarySubName('Off');
      setSubtitleOffsetSec(0);
      setOnlineSubs([]);
      setTranslatedSubLine('');
      setResumePromptSec(!mpvOpened && !nativeOpened && video.resume_sec > 5 ? video.resume_sec : null);
      lastSavedResumeRef.current = 0;

      // Auto-discover sidecar subtitles (.srt / .vtt / .ass) and normalize into active engine
      try {
        const subs = await platformAdapter.invokeDesktop<LocalSubtitleItem[]>('library_find_subtitles', {
          videoPath: video.path,
        });
        const list = Array.isArray(subs) ? subs : [];
        setSidecarSubs(list);
        if (list.length > 0) {
          void loadSubtitleFromPath(list[0], false);
        }
      } catch {
        setSidecarSubs([]);
      }
    } catch {
      notify(`Unable to open "${video.title}".`, 'error');
    }
  };

  // Observe libmpv properties (decoupled from fullscreen/PiP layout churn)
  useEffect(() => {
    if (!useNativeMpv || !activeVideo) return;
    let unlisten: (() => void) | null = null;
    const videoId = activeVideo.id;
    let lastTimeUiMs = 0;

    void mpvClient
      .observe((name, data) => {
        if (name === 'pause') setIsPlaying(!data);
        else if (name === 'time-pos' && typeof data === 'number') {
          // Throttle React state updates to ~4 Hz so high-frequency IPC never chokes animations/popovers
          const nowMs = performance.now();
          if (nowMs - lastTimeUiMs >= 250) {
            lastTimeUiMs = nowMs;
            setCurrentTime(data);
          }
          if (Math.abs(data - lastSavedResumeRef.current) >= 5) {
            lastSavedResumeRef.current = data;
            void saveResumePosition(videoId, data);
          }
        } else if (name === 'duration' && typeof data === 'number') {
          setDuration(data);
        } else if (name === 'width' && typeof data === 'number' && data > 0) {
          setVideoMeta((prev) => ({ ...prev, width: data }));
        } else if (name === 'height' && typeof data === 'number' && data > 0) {
          setVideoMeta((prev) => ({ ...prev, height: data }));
        }
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      if (unlisten) unlisten();
    };
  }, [activeVideo?.id, saveResumePosition, useNativeMpv]);

  // Check AI Access Code unlock status when cinema mounts or subtitles popover opens
  useEffect(() => {
    let active = true;
    fetch('/api/ai/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { unlocked?: boolean } | null) => {
        if (active && data && typeof data.unlocked === 'boolean') {
          setAiUnlocked(data.unlocked);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activePopover]);

  // Toggle transparent html.cinema-active ONLY for libmpv (libVLC uses solid bg-black + HWND_TOP)
  useEffect(() => {
    if (!useNativeMpv || !activeVideo) {
      document.documentElement.classList.remove('cinema-active');
      return;
    }
    document.documentElement.classList.add('cinema-active');

    const syncMpvMargins = () => {
      if (isVideoFullscreen || isPipWindow) {
        void mpvClient.setVideoMargins({ top: 0, bottom: 0, left: 0, right: 0 });
        return;
      }
      const el = vlcBoxRef.current;
      if (!el || window.innerWidth <= 0 || window.innerHeight <= 0) return;
      const r = el.getBoundingClientRect();
      void mpvClient.setVideoMargins({
        top: Math.max(0, r.top / window.innerHeight),
        bottom: Math.max(0, (window.innerHeight - r.bottom) / window.innerHeight),
        left: Math.max(0, r.left / window.innerWidth),
        right: Math.max(0, (window.innerWidth - r.right) / window.innerWidth),
      });
    };

    syncMpvMargins();
    const ro = new ResizeObserver(syncMpvMargins);
    if (vlcBoxRef.current) ro.observe(vlcBoxRef.current);
    window.addEventListener('resize', syncMpvMargins);

    return () => {
      document.documentElement.classList.remove('cinema-active');
      ro.disconnect();
      window.removeEventListener('resize', syncMpvMargins);
    };
  }, [activeVideo, isPipWindow, isVideoFullscreen, useNativeMpv]);

  // Poll native libVLC state & forward Win32 child HWND pointer/keyboard events
  useEffect(() => {
    if (!useNativeVlc || !activeVideo) {
      if (platformAdapter.isDesktop) {
        void platformAdapter.invokeDesktop('vlc_hide_viewport').catch(() => {});
      }
      return;
    }
    const videoId = activeVideo.id;
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    if (platformAdapter.isDesktop) {
      void Promise.all([
        listen('vlc:pointer-move', () => bumpControlsVisibility()),
        listen('vlc:click', () => {
          if (!lockedRef.current) togglePlayPauseRef.current();
          bumpControlsVisibility();
        }),
        listen('vlc:dblclick', () => {
          if (!lockedRef.current) void toggleFullscreenRef.current();
        }),
        listen('vlc:escape', () => {
          if (activePopoverRef.current !== 'none') {
            setActivePopover('none');
            return;
          }
          if (isVideoFullscreenRef.current) void toggleFullscreenRef.current();
        }),
        listen('vlc:toggle-play', () => {
          if (!lockedRef.current) togglePlayPauseRef.current();
          bumpControlsVisibility();
        }),
        listen<number>('vlc:seek', (ev) => {
          if (!lockedRef.current && typeof ev.payload === 'number') {
            seekByRef.current(ev.payload);
            bumpControlsVisibility();
          }
        }),
        listen<number>('vlc:wheel', (ev) => {
          if (!lockedRef.current && typeof ev.payload === 'number') {
            adjustVolumeRef.current(ev.payload > 0 ? 0.05 : -0.05);
          }
        }),
        listen('vlc:fullscreen', () => {
          if (!lockedRef.current) void toggleFullscreenRef.current();
        }),
      ]).then((fns) => {
        if (disposed) {
          fns.forEach((fn) => fn());
        } else {
          unlisteners.push(...fns);
        }
      });
    }

    const timer = window.setInterval(async () => {
      try {
        const st = await platformAdapter.invokeDesktop<VlcStateSnapshot>('vlc_get_state');
        if (!st?.active) return;
        setIsPlaying(st.playing);
        const t = st.time_ms / 1000;
        setCurrentTime(t);
        setDuration(st.duration_ms / 1000);
        setVlcTracks(Array.isArray(st.tracks) ? st.tracks : []);
        setVlcAudioTrack(st.audio_track ?? -1);
        setVlcSpuTrack(st.spu_track ?? -1);
        if (Math.abs(t - lastSavedResumeRef.current) >= 5) {
          lastSavedResumeRef.current = t;
          void saveResumePosition(videoId, t);
        }
        if (st.ended && endedHandledForIdRef.current !== videoId) {
          endedHandledForIdRef.current = videoId;
          if (repeatMode === 'one') {
            void platformAdapter.invokeDesktop('vlc_command', { cmd: 'seek_ms', argNum: 0 });
            void platformAdapter.invokeDesktop('vlc_command', { cmd: 'play' });
            endedHandledForIdRef.current = null;
          } else if (repeatMode === 'all' || shuffleVideos) {
            playAdjacentVideoRef.current(1);
          }
        }
      } catch {
        // ignore poll error
      }
    }, 400);

    return () => {
      disposed = true;
      unlisteners.forEach((fn) => fn());
      window.clearInterval(timer);
      void platformAdapter.invokeDesktop('vlc_hide_viewport').catch(() => {});
    };
  }, [activeVideo?.id, repeatMode, saveResumePosition, shuffleVideos, useNativeVlc]);

  // Sync native libVLC Win32 child HWND bounds with SetWindowRgn cutouts (full-bleed video, zero shrinking, zero popover clipping)
  useEffect(() => {
    if (!useNativeVlc || !activeVideo) return;
    let rafId = 0;

    const collectCutouts = (vx: number, vy: number, dpr: number) => {
      const root = containerRef.current;
      if (!root) return [];
      const els = root.querySelectorAll<HTMLElement>('[data-mica-overlay="true"], [data-mica-popover="true"]');
      const cutouts: Array<{ x: number; y: number; w: number; h: number; r: number }> = [];
      els.forEach((node) => {
        const style = window.getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') return;
        const isPopover = node.getAttribute('data-mica-popover') === 'true';
        if (!isPopover && style.opacity === '0') return;
        const r = node.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) return;
        const cssRadius = parseFloat(style.borderTopLeftRadius) || 0;
        const br = Math.round(Math.min(cssRadius, Math.min(r.width, r.height) / 2) * dpr);
        cutouts.push({
          x: Math.round(r.left * dpr) - vx,
          y: Math.round(r.top * dpr) - vy,
          w: Math.round(r.width * dpr),
          h: Math.round(r.height * dpr),
          r: br,
        });
      });
      return cutouts;
    };

    const syncBounds = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        const dpr = window.devicePixelRatio || 1;
        const maxW = Math.max(32, Math.round(window.innerWidth * dpr));
        const maxH = Math.max(32, Math.round(window.innerHeight * dpr));
        if (isVideoFullscreen || isFullscreen) {
          const cutouts = collectCutouts(0, 0, dpr);
          void platformAdapter
            .invokeDesktop('vlc_set_viewport', { x: 0, y: 0, w: maxW, h: maxH, cornerRadius: 0, cutouts })
            .catch(() => {});
          return;
        }
        const el = vlcBoxRef.current;
        if (!el) {
          void platformAdapter.invokeDesktop('vlc_hide_viewport').catch(() => {});
          return;
        }
        const rect = el.getBoundingClientRect();
        const x = Math.max(0, Math.round(rect.left * dpr));
        const y = Math.max(0, Math.round(rect.top * dpr));
        const w = Math.min(Math.round(rect.width * dpr), Math.max(32, maxW - x));
        const h = Math.min(Math.round(rect.height * dpr), Math.max(32, maxH - y));
        if (w < 32 || h < 32) return;
        const cornerRadius = Math.round(16 * dpr);
        const cutouts = collectCutouts(x, y, dpr);
        void platformAdapter
          .invokeDesktop('vlc_set_viewport', { x, y, w, h, cornerRadius, cutouts })
          .catch(() => {});
      });
    };

    // Drive SetWindowRgn cutouts per-frame during popover/controls enter & exit animations (~380ms)
    // so the native Win32 libVLC window never snaps or clips the spring animation mid-flight.
    let animRaf = 0;
    const animStart = performance.now();
    const animDurationMs = 380;
    const stepAnim = () => {
      syncBounds();
      if (performance.now() - animStart < animDurationMs) {
        animRaf = window.requestAnimationFrame(stepAnim);
      }
    };
    animRaf = window.requestAnimationFrame(stepAnim);

    const ro = new ResizeObserver(syncBounds);
    if (vlcBoxRef.current) ro.observe(vlcBoxRef.current);
    window.addEventListener('resize', syncBounds);
    window.addEventListener('scroll', syncBounds, true);

    return () => {
      if (animRaf) window.cancelAnimationFrame(animRaf);
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', syncBounds);
      window.removeEventListener('scroll', syncBounds, true);
    };
  }, [activePopover, activeVideo, controlsVisible, isFullscreen, isVideoFullscreen, locked, subPopoverView, onlineSubDropdownOpen, morePopoverView, useNativeVlc]);

  const togglePlayPause = useCallback(() => {
    if (useNativeMpv) {
      const nextPaused = isPlaying;
      void mpvClient.setPaused(nextPaused);
      setIsPlaying(!nextPaused);
      return;
    }
    if (useNativeVlc) {
      void platformAdapter.invokeDesktop('vlc_command', { cmd: 'toggle' }).catch(() => {});
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
    } else {
      v.pause();
    }
  }, [isPlaying, useNativeMpv, useNativeVlc]);

  const seekBy = useCallback(
    (delta: number) => {
      if (useNativeMpv) {
        const target = Math.max(0, Math.min(duration || Infinity, currentTime + delta));
        void mpvClient.seekAbsolute(target);
        setCurrentTime(target);
        showFeedback(`${delta > 0 ? '+' : ''}${delta}s (${formatTime(target)})`);
        return;
      }
      if (useNativeVlc) {
        const target = Math.max(0, Math.min(duration || Infinity, currentTime + delta));
        void platformAdapter
          .invokeDesktop('vlc_command', { cmd: 'seek_ms', argNum: target * 1000 })
          .catch(() => {});
        setCurrentTime(target);
        showFeedback(`${delta > 0 ? '+' : ''}${delta}s (${formatTime(target)})`);
        return;
      }
      const v = videoRef.current;
      if (!v) return;
      const target = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + delta));
      v.currentTime = target;
      setCurrentTime(target);
      showFeedback(`${delta > 0 ? '+' : ''}${delta}s (${formatTime(target)})`);
    },
    [currentTime, duration, showFeedback, useNativeMpv, useNativeVlc]
  );

  const toggleFullscreen = useCallback(async () => {
    const next = !isVideoFullscreen;
    const videoEl = vlcBoxRef.current;
    const enterEasing = 'cubic-bezier(0.22, 1, 0.36, 1)';
    const exitEasing = 'cubic-bezier(0.32, 0.72, 0, 1)';
    const prevRect = next && videoEl ? videoEl.getBoundingClientRect() : null;

    if (!next && videoEl) {
      const preAnim = videoEl.animate(
        [
          { transform: 'scale(1)', opacity: 1 },
          { transform: 'scale(0.96)', opacity: 0.88 },
        ],
        { duration: 120, easing: exitEasing, fill: 'forwards' }
      );
      await preAnim.finished.catch(() => {});
    }

    try {
      await platformAdapter.invokeDesktop('window_set_video_fullscreen', { fullscreen: next });
      setIsVideoFullscreen(next);
      setIsFullscreen(next);
    } catch {
      const el = containerRef.current;
      if (!el) {
        videoEl?.getAnimations().forEach((a) => a.cancel());
        return;
      }
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await el.requestFullscreen();
      } catch {
        // ignore
      }
    } finally {
      videoEl?.getAnimations().forEach((a) => a.cancel());
    }

    if (videoEl) {
      requestAnimationFrame(() => {
        if (next && prevRect) {
          const nextRect = videoEl.getBoundingClientRect();
          const sx = prevRect.width / Math.max(nextRect.width, 1);
          const sy = prevRect.height / Math.max(nextRect.height, 1);
          const dx = prevRect.left + prevRect.width / 2 - (nextRect.left + nextRect.width / 2);
          const dy = prevRect.top + prevRect.height / 2 - (nextRect.top + nextRect.height / 2);
          videoEl.animate(
            [
              {
                transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`,
                opacity: 0.92,
              },
              {
                transform: 'translate3d(0, 0, 0) scale(1, 1)',
                opacity: 1,
              },
            ],
            { duration: 320, easing: enterEasing, fill: 'none' }
          );
        } else if (!next) {
          videoEl.animate(
            [
              { transform: 'scale(1.035)', opacity: 0.94 },
              { transform: 'scale(1)', opacity: 1 },
            ],
            { duration: 240, easing: enterEasing, fill: 'none' }
          );
        }
      });
    }
  }, [isVideoFullscreen, setIsVideoFullscreen]);

  const togglePlayPauseRef = useRef(togglePlayPause);
  const toggleFullscreenRef = useRef(toggleFullscreen);
  const seekByRef = useRef(seekBy);
  const activePopoverRef = useRef(activePopover);
  togglePlayPauseRef.current = togglePlayPause;
  toggleFullscreenRef.current = toggleFullscreen;
  seekByRef.current = seekBy;
  activePopoverRef.current = activePopover;

  const adjustVolume = useCallback(
    (delta: number) => {
      const maxVol = useNativeMpv || useNativeVlc ? 2 : 1;
      const baseVol = muted && delta > 0 ? 0 : volume;
      const next = Math.max(0, Math.min(maxVol, Math.round((baseVol + delta) * 100) / 100));
      setMuted(next === 0);
      setVolume(next);
      if (useNativeMpv) {
        if (delta > 0 && muted) void mpvClient.setMute(false);
        void mpvClient.setVolume(Math.round(next * 100));
      } else if (useNativeVlc) {
        if (delta > 0 && muted) {
          void platformAdapter.invokeDesktop('vlc_command', { cmd: 'set_mute', argNum: 0 });
        }
        void platformAdapter.invokeDesktop('vlc_command', {
          cmd: 'set_volume',
          argNum: Math.round(next * 100),
        });
      } else if (videoRef.current) {
        videoRef.current.muted = next === 0;
        videoRef.current.volume = Math.min(1, next);
      }
      showFeedback(`Volume ${Math.round(next * 100)}%`);
    },
    [muted, showFeedback, useNativeMpv, useNativeVlc, volume]
  );

  const adjustVolumeRef = useRef(adjustVolume);
  adjustVolumeRef.current = adjustVolume;

  const playAdjacentVideo = useCallback(
    (dir: -1 | 1) => {
      if (!activeVideo || videos.length === 0) return;
      if (videos.length === 1) {
        seekBy(dir > 0 ? 10 : -10);
        return;
      }
      const curIdx = videos.findIndex((v) => v.id === activeVideo.id);
      let nextIdx = curIdx;
      if (shuffleVideos) {
        do {
          nextIdx = Math.floor(Math.random() * videos.length);
        } while (nextIdx === curIdx && videos.length > 1);
      } else {
        nextIdx = (curIdx + dir + videos.length) % videos.length;
      }
      const target = videos[nextIdx];
      if (target) void handleOpenVideo(target);
    },
    [activeVideo, seekBy, shuffleVideos, videos]
  );
  const playAdjacentVideoRef = useRef(playAdjacentVideo);
  playAdjacentVideoRef.current = playAdjacentVideo;

  // Active Sleep Timer countdown
  useEffect(() => {
    if (!activeVideo || sleepMinutes === null || sleepMinutes <= 0) return;
    const id = window.setInterval(() => {
      setSleepMinutes((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          if (useNativeVlcRef.current) {
            void platformAdapter.invokeDesktop('vlc_command', { cmd: 'pause' });
          } else if (useNativeMpvRef.current) {
            void mpvClient.setPaused(true);
          } else if (videoRef.current) {
            videoRef.current.pause();
          }
          setIsPlaying(false);
          showFeedback('Sleep Timer Paused');
          return null;
        }
        return prev - 1;
      });
    }, 60_000);
    return () => window.clearInterval(id);
  }, [activeVideo, showFeedback, sleepMinutes]);

  // Active A-B Loop watcher
  useEffect(() => {
    if (!activeVideo || abLoop.a === null || abLoop.b === null || abLoop.b <= abLoop.a) return;
    if (currentTime >= abLoop.b) {
      const target = abLoop.a;
      if (useNativeVlc) {
        void platformAdapter.invokeDesktop('vlc_command', { cmd: 'seek_ms', argNum: target * 1000 });
      } else if (useNativeMpv) {
        void mpvClient.seekAbsolute(target);
      } else if (videoRef.current) {
        videoRef.current.currentTime = target;
      }
      setCurrentTime(target);
    }
  }, [abLoop, activeVideo, currentTime, useNativeMpv, useNativeVlc]);

  const stopCinemaVideo = useCallback(() => {
    const video = activeVideoRef.current;
    if (!video) return;
    const t = currentTimeRef.current;
    if (useNativeMpvRef.current) {
      void saveResumePosition(video.id, t);
      void mpvClient.stop();
    } else if (useNativeVlcRef.current) {
      void saveResumePosition(video.id, t);
      void platformAdapter.invokeDesktop('vlc_command', { cmd: 'stop' }).catch(() => {});
      void platformAdapter.invokeDesktop('vlc_hide_viewport').catch(() => {});
    } else if (videoRef.current) {
      void saveResumePosition(video.id, videoRef.current.currentTime);
    }
    if (isPipWindowRef.current) {
      void platformAdapter.invokeDesktop('window_set_pip', { enabled: false }).catch(() => {});
      setIsPipWindow(false);
    }
    if (isVideoFullscreenRef.current) {
      void platformAdapter.invokeDesktop('window_set_video_fullscreen', { fullscreen: false }).catch(() => {});
      setIsVideoFullscreen(false);
      setIsFullscreen(false);
    }
    document.documentElement.classList.remove('cinema-active');
    useNativeMpvRef.current = false;
    useNativeVlcRef.current = false;
    setUseNativeMpv(false);
    setUseNativeVlc(false);
    setActiveVideo(null);
    setActiveStreamUrl(null);
  }, [saveResumePosition, setIsVideoFullscreen]);

  const togglePiP = useCallback(async () => {
    if (platformAdapter.isDesktop) {
      const nextPip = !isPipWindow;
      try {
        await platformAdapter.invokeDesktop('window_set_pip', { enabled: nextPip });
        setIsPipWindow(nextPip);
      } catch {
        notify('Unable to toggle PiP window.', 'error');
      }
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await v.requestPictureInPicture();
      }
    } catch {
      notify('Picture-in-Picture unavailable for this video.', 'error');
    }
  }, [isPipWindow, notify, showFeedback, useNativeMpv]);

  useEffect(() => {
    if (activeVideo && (isVideoFullscreen || isPipWindow)) {
      document.documentElement.classList.add('mica-cinema-transparent');
    } else {
      document.documentElement.classList.remove('mica-cinema-transparent');
    }
    return () => {
      document.documentElement.classList.remove('mica-cinema-transparent');
    };
  }, [activeVideo, isPipWindow, isVideoFullscreen]);

  useEffect(() => {
    registerVideoStopper(stopCinemaVideo);
    return () => registerVideoStopper(null);
  }, [registerVideoStopper, stopCinemaVideo]);

  useEffect(() => {
    if (!pendingLocalMediaPath || !platformAdapter.isDesktop) return;
    const incoming = pendingLocalMediaPath;
    clearPendingLocalMediaPath();
    void (async () => {
      try {
        const res = await platformAdapter.invokeDesktop<{
          kind: 'video' | 'audio' | 'folder';
          video?: LocalVideoItem;
          path?: string;
          title?: string;
        }>('resolve_local_path', { rawPath: incoming });
        if (res.kind === 'video' && res.video) {
          await refreshVideos();
          await handleOpenVideo(res.video);
        } else if (res.kind === 'audio' && res.path) {
          acquireVideoFocus();
          const ok = await mpvClient.ensureInit('audio');
          if (ok) {
            await mpvClient.loadFile(res.path, 0);
            notify(`Playing "${res.title || 'Local Audio'}"`, 'accent');
          }
        }
      } catch {
        notify('Unable to open local file.', 'error');
      }
    })();
  }, [acquireVideoFocus, clearPendingLocalMediaPath, notify, pendingLocalMediaPath, refreshVideos]);

  useEffect(() => {
    if (platformAdapter.isDesktop) return;
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Sync video element properties
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = playbackRate;
    v.volume = volume;
    v.muted = muted;
  }, [playbackRate, volume, muted, activeStreamUrl]);

  // Keyboard shortcuts when a video is active
  useEffect(() => {
    if (!activeVideo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (locked && e.key.toLowerCase() !== 'l') return;

      switch (e.key.toLowerCase()) {
        case ' ':
        case 'k':
          e.preventDefault();
          e.stopPropagation();
          togglePlayPause();
          break;
        case 'j':
        case 'arrowleft':
          e.preventDefault();
          seekBy(-10);
          break;
        case 'l':
        case 'arrowright':
          e.preventDefault();
          seekBy(10);
          break;
        case 'f':
          e.preventDefault();
          void toggleFullscreen();
          break;
        case 'p':
          e.preventDefault();
          void togglePiP();
          break;
        case 'c':
          e.preventDefault();
          setSubtitlesEnabled((s) => {
            showFeedback(!s ? 'Subtitles ON' : 'Subtitles OFF');
            return !s;
          });
          break;
        case 'm':
          e.preventDefault();
          {
            const nextMute = !muted;
            setMuted(nextMute);
            if (useNativeVlc) {
              void platformAdapter.invokeDesktop('vlc_command', {
                cmd: 'set_mute',
                argNum: nextMute ? 1 : 0,
              });
            } else if (useNativeMpv) {
              void mpvClient.setMute(nextMute);
            } else if (videoRef.current) {
              videoRef.current.muted = nextMute;
            }
            showFeedback(nextMute ? 'Muted' : 'Unmuted');
          }
          break;
        case 'i':
          e.preventDefault();
          setActivePopover((p) => (p === 'more' ? 'none' : 'more'));
          setMorePopoverView('info');
          break;
        case 'escape':
          if (activePopover !== 'none') {
            e.preventDefault();
            setActivePopover('none');
            break;
          }
          if (isVideoFullscreen) {
            e.preventDefault();
            void toggleFullscreen();
          }
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePopover, activeVideo, isVideoFullscreen, locked, muted, seekBy, showFeedback, toggleFullscreen, togglePiP, togglePlayPause, useNativeMpv, useNativeVlc]);

  const activeSubtitleText = useMemo(() => {
    if (!subtitlesEnabled) return '';
    return findActiveSubtitleText(primaryCues, currentTime, subtitleOffsetSec);
  }, [currentTime, primaryCues, subtitleOffsetSec, subtitlesEnabled]);

  const activeSecondaryText = useMemo(() => {
    if (!subtitlesEnabled) return '';
    return findActiveSubtitleText(secondaryCues, currentTime, subtitleOffsetSec);
  }, [currentTime, secondaryCues, subtitleOffsetSec, subtitlesEnabled]);

  if (!platformAdapter.isDesktop) {
    return null;
  }

  const videoFitStyle: React.CSSProperties = {
    filter: `brightness(${brightness}%)`,
    transform: `scale(${zoomPct / 100})`,
    objectFit: aspectMode === 'fill' ? 'cover' : aspectMode === 'fit' ? 'contain' : 'fill',
    aspectRatio: aspectMode === '16:9' ? '16 / 9' : aspectMode === '4:3' ? '4 / 3' : undefined,
  };

  return (
    <div className={activeVideo ? 'h-full flex flex-col' : 'h-full overflow-y-auto pr-1 space-y-6 pb-10'}>
      {!activeVideo ? (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h1 className="font-display text-2xl font-bold text-[var(--mica-text)]">
              Local Videos ({videos.length})
            </h1>

            <div className="flex items-center gap-2">
              {defaultVideosDir && !authorizedFolders.includes(defaultVideosDir) ? (
                <button
                  type="button"
                  onClick={() => void handleGrantDefaultVideos()}
                  disabled={scanning}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  Allow Videos Folder
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void handleBrowseFolder()}
                disabled={scanning}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl mica-surface border border-[var(--mica-border)] text-xs font-semibold text-[var(--mica-text)] hover:border-[var(--mica-accent)] cursor-pointer disabled:opacity-50"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Add Folder
              </button>
              <button
                type="button"
                onClick={() => void refreshVideos()}
                className="w-9 h-9 rounded-xl border border-[var(--mica-border)] flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
                title="Refresh Library"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <form
            onSubmit={handleScanFolder}
            className="rounded-2xl mica-surface p-3.5 flex flex-col sm:flex-row gap-3"
          >
            <div className="relative flex-1">
              <HardDrive className="w-4 h-4 text-[var(--mica-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={folderInput}
                onChange={(e) => setFolderInput(e.target.value)}
                placeholder="Paste video file or folder path…"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-xs text-[var(--mica-text)] focus:outline-none focus:border-[var(--mica-accent)]"
              />
            </div>
            <button
              type="submit"
              disabled={scanning || !folderInput.trim()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {scanning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FolderPlus className="w-3.5 h-3.5" />
              )}
              {scanning ? 'Opening…' : 'Open / Scan'}
            </button>
          </form>
        </>
      ) : null}

      {/* Hidden subtitle file inputs */}
      <input
        ref={subInputRef}
        type="file"
        accept=".srt,.vtt,.ass,.ssa"
        onChange={(e) => handleSubtitleFileUpload(e, false)}
        className="hidden"
      />
      <input
        ref={secondarySubInputRef}
        type="file"
        accept=".srt,.vtt,.ass,.ssa"
        onChange={(e) => handleSubtitleFileUpload(e, true)}
        className="hidden"
      />

      {activeVideo ? (
        <div
          ref={containerRef}
          onMouseMove={bumpControlsVisibility}
          onWheel={(e) => {
            if (locked) return;
            if ((e.target as HTMLElement)?.closest('[data-mica-popover="true"]')) return;
            if (Math.abs(e.deltaY) < 1) return;
            adjustVolume(e.deltaY < 0 ? 0.05 : -0.05);
            bumpControlsVisibility();
          }}
          style={
            useNativeMpv && !(isVideoFullscreen || isFullscreen || isPipWindow)
              ? { boxShadow: '0 0 0 100vmax var(--mica-canvas)' }
              : undefined
          }
          className={`relative isolate flex-1 min-h-0 flex flex-col ${
            useNativeMpv ? 'bg-transparent' : 'bg-black'
          } select-none ${
            (isVideoFullscreen || isFullscreen) && !controlsVisible ? 'cursor-none' : ''
          } ${
            isVideoFullscreen || isFullscreen || isPipWindow
              ? 'fixed inset-0 z-50 w-full h-full rounded-none border-0 overflow-hidden'
              : 'rounded-2xl border border-white/10'
          }`}
        >
          {/* Non-blocking Top-Center Liquid Glass Feedback Pill */}
          <AnimatePresence>
            {feedbackToast ? (
              <motion.div
                key={feedbackToast}
                data-mica-overlay="true"
                initial={{ opacity: 0, y: -10, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.94 }}
                transition={MICA_SPRINGS.popover}
                style={{ contain: 'paint layout', willChange: 'transform, opacity' }}
                className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-full overflow-hidden isolate bg-[rgba(14,16,24,0.86)] border border-white/20 text-xs font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_8px_20px_rgba(0,0,0,0.42)]"
              >
                {feedbackToast}
              </motion.div>
            ) : null}
          </AnimatePresence>

          {/* Band 1: Floating Ultra-Minimal Windows 11 Media Player Top Scrim (← Back · MICA Logo) */}
          {!locked ? (
            <div
              data-mica-overlay={controlsVisible || activePopover !== 'none' ? 'true' : undefined}
              className={`absolute top-3 left-3 z-30 h-10 px-3 rounded-full overflow-hidden isolate border border-white/20 flex items-center gap-2 transition-[opacity,transform] duration-250 ease-out shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_6px_18px_rgba(0,0,0,0.45)] ${
                !controlsVisible && isPlaying && activePopover === 'none'
                  ? 'opacity-0 -translate-y-2 pointer-events-none'
                  : 'opacity-100 translate-y-0'
              }`}
              style={{
                background: 'rgba(14, 16, 24, 0.84)',
                contain: 'paint layout',
                clipPath: 'inset(0 round 9999px)',
              }}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    stopCinemaVideo();
                  }}
                  title="Back to Local Videos"
                  className="mica-no-touch-mark w-7 h-7 rounded-full flex items-center justify-center text-white/95 hover:bg-white/15 cursor-pointer"
                >
                  <MicaArrowBackIcon size={16} />
                </button>
                <div className="flex items-center text-white/95 pr-1">
                  <span className="text-xs font-semibold tracking-wide">MICA</span>
                </div>
              </div>
            </div>
          ) : null}

          {/* Band 2: Full-Bleed Video Canvas */}
          <div
            className={`flex-1 min-h-0 flex relative overflow-hidden ${
              isVideoFullscreen || isFullscreen || isPipWindow ? 'rounded-none' : 'rounded-2xl'
            } ${useNativeMpv ? 'bg-transparent' : 'bg-black'}`}
          >
            <div
              ref={vlcBoxRef}
              className={`flex-1 min-w-0 h-full relative flex items-center justify-center overflow-hidden ${
                useNativeMpv ? 'bg-transparent' : 'bg-black'
              }`}
              onDoubleClick={() => {
                if (locked) return;
                void toggleFullscreen();
              }}
              onClick={() => {
                if (activePopover !== 'none') {
                  setActivePopover('none');
                  bumpControlsVisibility();
                  return;
                }
                if (!locked) togglePlayPause();
                bumpControlsVisibility();
              }}
            >
              {activeStreamUrl ? (
                <video
                  ref={videoRef}
                  key={activeStreamUrl}
                  src={activeStreamUrl}
                  autoPlay
                  playsInline
                  style={videoFitStyle}
                  className="relative z-0 w-full h-full transition-transform duration-150"
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => {
                    setIsPlaying(false);
                    if (videoRef.current) {
                      void saveResumePosition(activeVideo.id, videoRef.current.currentTime);
                    }
                  }}
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    setDuration(v.duration || 0);
                    setVideoMeta({ width: v.videoWidth || 0, height: v.videoHeight || 0 });
                  }}
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime || 0;
                    setCurrentTime(t);
                    if (Math.abs(t - lastSavedResumeRef.current) >= 5) {
                      lastSavedResumeRef.current = t;
                      void saveResumePosition(activeVideo.id, t);
                    }
                  }}
                  onError={() => notify(`Unable to decode "${activeVideo.title}" in WebView2.`, 'error')}
                />
              ) : null}

              {activeSecondaryText ? (
                <div
                  className="absolute left-6 right-6 text-center pointer-events-none z-20"
                  style={{ top: subtitleStyle.secondaryTop ? '8%' : '14%' }}
                >
                  <span
                    className="inline-block whitespace-pre-line px-3 py-1 rounded-lg bg-black/65 text-sky-200 font-semibold"
                    style={{ fontSize: `${Math.max(13, Math.round(subtitleStyle.fontSize * 0.85))}px` }}
                  >
                    {activeSecondaryText}
                  </span>
                </div>
              ) : null}

              {activeSubtitleText ? (
                <div
                  className="absolute left-6 right-6 text-center pointer-events-none z-20 transition-all duration-200"
                  style={{
                    bottom: `${
                      controlsVisible && !locked
                        ? Math.max(subtitleStyle.bottomMarginPct, 17)
                        : subtitleStyle.bottomMarginPct
                    }%`,
                  }}
                >
                  <span
                    className={`inline-block whitespace-pre-line px-3.5 py-1.5 rounded-lg leading-snug ${
                      subtitleStyle.bold ? 'font-bold' : 'font-normal'
                    }`}
                    style={{
                      fontSize: `${subtitleStyle.fontSize}px`,
                      color: subtitleStyle.color,
                      backgroundColor: subtitleStyle.background ? 'rgba(0,0,0,0.75)' : 'transparent',
                      textShadow: subtitleStyle.background
                        ? 'none'
                        : '0 2px 6px rgba(0,0,0,0.95), 0 0 3px rgba(0,0,0,0.95)',
                    }}
                  >
                    {activeSubtitleText}
                  </span>
                </div>
              ) : null}

              {resumePromptSec ? (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute bottom-4 left-4 z-30 flex items-center gap-2 px-3.5 py-2 rounded-xl bg-black/85 border border-[var(--mica-accent)]/50 text-xs text-white backdrop-blur-md"
                >
                  <span>Resume from {formatTime(resumePromptSec)}?</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (videoRef.current) videoRef.current.currentTime = resumePromptSec;
                      setResumePromptSec(null);
                      showFeedback(`Resumed at ${formatTime(resumePromptSec)}`);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] font-semibold cursor-pointer"
                  >
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={() => setResumePromptSec(null)}
                    className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                  >
                    Start Over
                  </button>
                </div>
              ) : null}

              {locked ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLocked(false);
                    showFeedback('Controls Unlocked');
                  }}
                  className="absolute bottom-4 left-4 z-40 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-black/80 border border-white/20 text-xs font-semibold text-white cursor-pointer"
                >
                  <MicaLockOpenIcon size={14} className="text-white/90" />
                  Unlock
                </button>
              ) : null}
            </div>
          </div>

          {/* Band 3: Floating Liquid Glass Bottom Dock + Popovers */}
          {!locked ? (
            <div
              data-mica-overlay={controlsVisible || activePopover !== 'none' ? 'true' : undefined}
              onClick={(e) => e.stopPropagation()}
              style={{
                background:
                  'linear-gradient(180deg, rgba(26,29,40,0.84) 0%, rgba(14,16,24,0.90) 100%)',
                contain: 'layout style',
              }}
              className={`absolute bottom-3 inset-x-3 z-30 overflow-visible px-4 py-2.5 rounded-2xl border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),inset_0_-1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.50)] space-y-2 transition-[opacity,transform] duration-250 ease-out ${
                !controlsVisible && isPlaying && activePopover === 'none'
                  ? 'opacity-0 translate-y-2.5 pointer-events-none'
                  : 'opacity-100 translate-y-0'
              }`}
            >
              {/* Floating Popover 1: Unified Subtitles & Audio (Liquid Glass) */}
              <AnimatePresence>
              {activePopover === 'subtitles-audio' ? (
                <motion.div
                  key="popover-subtitles-audio"
                  data-mica-popover="true"
                  initial={{ opacity: 0, scale: 0.80, y: 18, rotate: -1 }}
                  animate={{ opacity: 1, scale: 1, y: 0, rotate: 0 }}
                  exit={{ opacity: 0, scale: 0.88, y: 12, transition: { duration: 0.14, ease: [0.32, 0.72, 0, 1] } }}
                  transition={MICA_SPRINGS.popover}
                  style={{
                    transformOrigin: '80% 100%',
                    contain: 'paint layout',
                    background:
                      'linear-gradient(180deg, rgba(28,31,42,0.94) 0%, rgba(15,17,24,0.96) 100%)',
                  }}
                  className="mica-popover-items absolute bottom-[calc(100%+10px)] right-16 z-40 w-72 max-h-[62vh] overflow-y-auto isolate rounded-2xl border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_16px_36px_rgba(0,0,0,0.62)] p-2 text-xs text-white"
                >
                  {subPopoverView === 'main' ? (
                    <div className="space-y-1">
                      {/* 1st: Audio */}
                      <div className="px-2.5 py-1 text-[11px] font-semibold text-white/60 flex items-center gap-1.5">
                        <MicaMusicNoteIcon size={12} className="text-white/70" />
                        <span>Audio</span>
                      </div>
                      {useNativeVlc && vlcTracks.some((t) => t.kind === 'audio' && t.id >= 0) ? (
                        vlcTracks
                          .filter((t) => t.kind === 'audio' && t.id >= 0)
                          .map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={(e) => {
                                e.currentTarget.blur();
                                setVlcAudioTrack(t.id);
                                void platformAdapter.invokeDesktop('vlc_command', {
                                  cmd: 'set_audio_track',
                                  argNum: t.id,
                                });
                              }}
                              className={`mica-no-touch-mark relative w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer truncate ${
                                vlcAudioTrack === t.id ? 'bg-white/15 font-semibold text-white' : 'text-white/85'
                              }`}
                            >
                              {vlcAudioTrack === t.id ? (
                                <span className="absolute left-0.5 top-1.5 bottom-1.5 w-[3px] rounded-full bg-white" />
                              ) : null}
                              {t.name || `Track ${t.id}`}
                            </button>
                          ))
                      ) : (
                        <div className="px-3 py-1.5 text-white/55">Default Audio Track</div>
                      )}

                      <div className="my-1.5 h-px bg-white/10" />

                      {/* 2nd: Subtitles */}
                      <div className="px-2.5 py-1 text-[11px] font-semibold text-white/60 flex items-center gap-1.5">
                        <MicaSubtitlesIcon size={12} className="text-white/70" />
                        <span>Subtitles</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          setSubtitlesEnabled(false);
                          setActiveSubName('Off');
                          setPrimaryCues([]);
                          if (useNativeVlc) {
                            void platformAdapter.invokeDesktop('vlc_command', { cmd: 'set_spu_track', argNum: -1 });
                          } else if (useNativeMpv) {
                            void mpvClient.setSubTrack('no');
                          }
                        }}
                        className={`mica-no-touch-mark relative w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer flex items-center justify-between ${
                          !subtitlesEnabled || activeSubName === 'Off' ? 'bg-white/15 font-semibold text-white' : 'text-white/85'
                        }`}
                      >
                        {!subtitlesEnabled || activeSubName === 'Off' ? (
                          <span className="absolute left-0.5 top-1.5 bottom-1.5 w-[3px] rounded-full bg-white" />
                        ) : null}
                        <span>Off</span>
                      </button>

                      {useNativeVlc && vlcTracks.some((t) => t.kind === 'subtitle' && t.id >= 0)
                        ? vlcTracks
                            .filter((t) => t.kind === 'subtitle' && t.id >= 0)
                            .map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={(e) => {
                                  e.currentTarget.blur();
                                  setSubtitlesEnabled(true);
                                  setVlcSpuTrack(t.id);
                                  setActiveSubName(t.name);
                                  void platformAdapter.invokeDesktop('vlc_command', {
                                    cmd: 'set_spu_track',
                                    argNum: t.id,
                                  });
                                }}
                                className={`mica-no-touch-mark relative w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer truncate ${
                                  subtitlesEnabled && vlcSpuTrack === t.id ? 'bg-white/15 font-semibold text-white' : 'text-white/85'
                                }`}
                              >
                                {subtitlesEnabled && vlcSpuTrack === t.id ? (
                                  <span className="absolute left-0.5 top-1.5 bottom-1.5 w-[3px] rounded-full bg-white" />
                                ) : null}
                                {t.name || `Track ${t.id}`}
                              </button>
                            ))
                        : null}

                      {sidecarSubs.map((s) => (
                        <button
                          key={s.path}
                          type="button"
                          onClick={(e) => {
                            e.currentTarget.blur();
                            void loadSubtitleFromPath(s, false);
                          }}
                          className={`mica-no-touch-mark relative w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer truncate ${
                            subtitlesEnabled && activeSubName === s.name ? 'bg-white/15 font-semibold text-white' : 'text-white/85'
                          }`}
                        >
                          {subtitlesEnabled && activeSubName === s.name ? (
                            <span className="absolute left-0.5 top-1.5 bottom-1.5 w-[3px] rounded-full bg-white" />
                          ) : null}
                          {s.name}
                        </button>
                      ))}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          subInputRef.current?.click();
                        }}
                        className="mica-no-touch-mark w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer flex items-center gap-2 text-white/90"
                      >
                        <Upload className="w-3.5 h-3.5 text-white/75" />
                        <span>Choose subtitle file</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          setSubPopoverView('styles');
                        }}
                        className="mica-no-touch-mark w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer flex items-center justify-between text-white/90"
                      >
                        <span>Subtitles styles</span>
                        <span className="text-white/50">›</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          setSubPopoverView('sync');
                        }}
                        className="mica-no-touch-mark w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer flex items-center justify-between text-white/90"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <MicaSyncIcon size={13} className="text-white/75" />
                          Sync Subtitles
                        </span>
                        <span className="text-white/50">›</span>
                      </button>

                      <div className="my-1.5 h-px bg-white/10" />

                      {/* 3rd: Online Subtitles Dropdown (3 items: Online Subtitles, Translate Subtitles, SRM Auto-Transcribe) */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          setOnlineSubDropdownOpen((o) => !o);
                        }}
                        className="mica-no-touch-mark w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer flex items-center justify-between text-[11px] font-semibold text-white/80"
                      >
                        <span>Online Subtitles</span>
                        <span className={`text-white/60 transition-transform duration-150 ${onlineSubDropdownOpen ? 'rotate-180' : ''}`}>
                          ▾
                        </span>
                      </button>

                      {onlineSubDropdownOpen ? (
                        <div className="space-y-0.5 pl-1.5 border-l border-white/10 ml-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.currentTarget.blur();
                              setSubPopoverView('online');
                            }}
                            className="mica-no-touch-mark w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer flex items-center justify-between text-white/90"
                          >
                            <span>Online Subtitles</span>
                            <span className="text-white/50">›</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.currentTarget.blur();
                              setSubPopoverView('translate');
                            }}
                            className="mica-no-touch-mark w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer flex items-center justify-between text-white/90"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <MicaTranslateIcon size={13} className="text-white/75" />
                              <span>Translate Subtitles</span>
                            </span>
                            <span className="text-white/50">{aiUnlocked ? '›' : 'Locked'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.currentTarget.blur();
                              setSubPopoverView('transcribe');
                            }}
                            className="mica-no-touch-mark w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer flex items-center justify-between text-white/90"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <MicaTranslateIcon size={13} className="text-white/75" />
                              <span>SRM Auto-Transcribe</span>
                            </span>
                            <span className="text-white/50">{aiUnlocked ? '›' : 'Locked'}</span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : subPopoverView === 'styles' ? (
                    <div className="space-y-2.5 p-1">
                      <button
                        type="button"
                        onClick={() => setSubPopoverView('main')}
                        className="mica-no-touch-mark flex items-center gap-1.5 text-white/75 hover:text-white cursor-pointer"
                      >
                        <span>‹</span>
                        <span className="font-semibold">Subtitles styles</span>
                      </button>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(Object.keys(SUBTITLE_PRESETS) as Array<SubtitleStyleConfig['preset']>).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() =>
                              setSubtitleStyle((prev) => ({
                                ...prev,
                                preset,
                                ...SUBTITLE_PRESETS[preset],
                              }))
                            }
                            className={`mica-no-touch-mark px-2 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer ${
                              subtitleStyle.preset === preset
                                ? 'bg-[var(--mica-accent)] text-black'
                                : 'bg-white/10 hover:bg-white/15'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <div className="space-y-1">
                        <div className="flex justify-between text-white/70">
                          <span>Size</span>
                          <span>{subtitleStyle.fontSize}px</span>
                        </div>
                        <input
                          type="range"
                          min={16}
                          max={42}
                          value={subtitleStyle.fontSize}
                          onChange={(e) =>
                            setSubtitleStyle((p) => ({ ...p, fontSize: Number(e.target.value) }))
                          }
                          className="w-full accent-[var(--mica-accent)]"
                        />
                      </div>
                    </div>
                  ) : subPopoverView === 'sync' ? (
                    <div className="space-y-2.5 p-1">
                      <button
                        type="button"
                        onClick={() => setSubPopoverView('main')}
                        className="mica-no-touch-mark flex items-center gap-1.5 text-white/75 hover:text-white cursor-pointer"
                      >
                        <span>‹</span>
                        <span className="font-semibold">Sync Subtitles</span>
                      </button>
                      <div className="flex justify-between text-white/70">
                        <span>Offset</span>
                        <span>{subtitleOffsetSec >= 0 ? `+${subtitleOffsetSec}s` : `${subtitleOffsetSec}s`}</span>
                      </div>
                      <input
                        type="range"
                        min={-5}
                        max={5}
                        step={0.25}
                        value={subtitleOffsetSec}
                        onChange={(e) => {
                          const sec = Number(e.target.value);
                          setSubtitleOffsetSec(sec);
                          if (useNativeVlc) {
                            void platformAdapter.invokeDesktop('vlc_command', {
                              cmd: 'set_spu_delay_ms',
                              argNum: Math.round(sec * 1000),
                            });
                          }
                        }}
                        className="w-full accent-[var(--mica-accent)]"
                      />
                    </div>
                  ) : subPopoverView === 'online' ? (
                    <div className="space-y-2.5 p-1">
                      <button
                        type="button"
                        onClick={() => setSubPopoverView('main')}
                        className="mica-no-touch-mark flex items-center gap-1.5 text-white/75 hover:text-white cursor-pointer"
                      >
                        <span>‹</span>
                        <span className="font-semibold">Online Subtitles</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!activeVideo) return;
                          try {
                            const res = await fetch(
                              `https://mica-gateway.tgbsri2006.workers.dev/api/subtitles/search?q=${encodeURIComponent(activeVideo.title)}`
                            );
                            const data = (await res.json()) as { results?: OnlineSubResult[] };
                            setOnlineSubs(Array.isArray(data?.results) ? data.results.slice(0, 6) : []);
                          } catch {
                            showFeedback('Subtitle search unavailable');
                          }
                        }}
                        className="mica-no-touch-mark w-full py-1.5 rounded-lg bg-white/10 hover:bg-white/15 font-semibold cursor-pointer"
                      >
                        Search Subtitles
                      </button>
                      {onlineSubs.map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={async () => {
                            try {
                              const r = await fetch(sub.downloadUrl);
                              const txt = await r.text();
                              const cues = parseSubtitleText(txt);
                              setPrimaryCues(cues);
                              setActiveSubName(sub.title);
                              setSubtitlesEnabled(true);
                              showFeedback(`Loaded ${sub.language}`);
                            } catch {
                              showFeedback('Failed to load subtitle');
                            }
                          }}
                          className="mica-no-touch-mark w-full text-left px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 truncate cursor-pointer"
                        >
                          {sub.title} ({sub.language})
                        </button>
                      ))}
                    </div>
                  ) : subPopoverView === 'translate' ? (
                    <div className="space-y-2.5 p-1">
                      <button
                        type="button"
                        onClick={() => setSubPopoverView('main')}
                        className="mica-no-touch-mark flex items-center gap-1.5 text-white/75 hover:text-white cursor-pointer"
                      >
                        <span>‹</span>
                        <span className="font-semibold">Translate Subtitles</span>
                      </button>
                      {!aiUnlocked ? (
                        <div className="px-2.5 py-2 rounded-lg bg-white/5 border border-white/15 text-[11px] text-white/75 leading-relaxed">
                          AI Access Code required. Unlock AI Access in Settings to translate subtitles.
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-1.5">
                          {['ta', 'hi', 'en', 'es'].map((lang) => (
                            <button
                              key={lang}
                              type="button"
                              onClick={() => {
                                setSubTargetLang(lang);
                                showFeedback(`Translate → ${lang.toUpperCase()}`);
                              }}
                              className={`mica-no-touch-mark py-1.5 rounded-lg font-semibold uppercase cursor-pointer ${
                                subTargetLang === lang ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/15 text-white'
                              }`}
                            >
                              {lang}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5 p-1">
                      <button
                        type="button"
                        onClick={() => setSubPopoverView('main')}
                        className="mica-no-touch-mark flex items-center gap-1.5 text-white/75 hover:text-white cursor-pointer"
                      >
                        <span>‹</span>
                        <span className="font-semibold">SRM Auto-Transcribe</span>
                      </button>
                      {!aiUnlocked ? (
                        <div className="px-2.5 py-2 rounded-lg bg-white/5 border border-white/15 text-[11px] text-white/75 leading-relaxed">
                          AI Access Code required. Unlock AI Access in Settings to use SRM Auto-Transcribe.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={() => setShowCloudTokens((v) => !v)}
                            className="mica-no-touch-mark text-[10px] font-medium cursor-pointer text-left w-full"
                            style={{ color: cloudHfToken.trim() && cloudApiToken.trim() ? '#7CE8A6' : '#FFB74D' }}
                          >
                            {showCloudTokens
                              ? 'SRM Cloud v1.0 Tokens (Hide)'
                              : cloudHfToken.trim() && cloudApiToken.trim()
                                ? 'SRM Cloud v1.0 Tokens: Configured (Edit)'
                                : 'SRM Cloud v1.0 Tokens: Missing (Click to set)'}
                          </button>
                          {showCloudTokens && (
                            <div className="space-y-1.5 p-2 rounded-lg bg-white/5 border border-white/10">
                              <input
                                type="password"
                                placeholder="HF Token (hf_...)"
                                value={cloudHfToken}
                                onChange={(e) => setCloudHfToken(e.target.value)}
                                className="w-full px-2 py-1 rounded bg-black/40 border border-white/15 text-[11px] text-white outline-none"
                              />
                              <input
                                type="password"
                                placeholder="MICA API Key (X-Mica-Key)"
                                value={cloudApiToken}
                                onChange={(e) => setCloudApiToken(e.target.value)}
                                className="w-full px-2 py-1 rounded bg-black/40 border border-white/15 text-[11px] text-white outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  saveCloudSubtitleConfig({
                                    hfToken: cloudHfToken,
                                    apiToken: cloudApiToken,
                                  });
                                  setShowCloudTokens(false);
                                  setTranscribeError('');
                                  showFeedback('SRM Cloud tokens saved');
                                }}
                                className="mica-no-touch-mark w-full py-1 rounded bg-sky-500/80 hover:bg-sky-500 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Save Tokens
                              </button>
                            </div>
                          )}
                          <button
                            type="button"
                            disabled={transcribing}
                            onClick={async () => {
                              if (!activeVideo || !aiUnlocked) return;
                              const cfg = loadCloudSubtitleConfig();
                              const hfTok = (cloudHfToken || cfg.hfToken).trim();
                              const apiTok = (cloudApiToken || cfg.apiToken).trim();
                              if (!hfTok || !apiTok) {
                                const msg = 'Set both HF Token and MICA API Key to use SRM Cloud v1.0.';
                                setTranscribeError(msg);
                                setShowCloudTokens(true);
                                showFeedback(msg);
                                return;
                              }
                              setTranscribeError('');
                              setTranscribing(true);
                              setTranscribeProgress(5);
                              setTranscribeStage('Extracting local FLAC audio…');
                              let ceiling = 36;
                              const ticker = window.setInterval(() => {
                                setTranscribeProgress((prev) => (prev < ceiling ? prev + 1 : prev));
                              }, 240);
                              try {
                                const [audioBytes, shotCuts] = await Promise.all([
                                  platformAdapter.invokeDesktop<number[]>(
                                    'extract_audio_bytes_for_mica',
                                    { videoPath: activeVideo.path }
                                  ),
                                  platformAdapter
                                    .invokeDesktop<number[]>('detect_shot_cuts_local', {
                                      videoPath: activeVideo.path,
                                    })
                                    .catch(() => [] as number[]),
                                ]);
                                if (!audioBytes || !audioBytes.length) {
                                  throw new Error('Failed to extract local FLAC audio from video.');
                                }
                                const u8 = new Uint8Array(audioBytes);
                                const hashBuf = await crypto.subtle.digest('SHA-256', u8);
                                const audioSha256 = Array.from(new Uint8Array(hashBuf))
                                  .map((b) => b.toString(16).padStart(2, '0'))
                                  .join('');
                                const audioBlob = new Blob([u8], { type: 'audio/flac' });

                                const assText = await transcribeAudioViaCloud(
                                  audioBlob,
                                  activeVideo.title,
                                  {
                                    baseUrl: cfg.baseUrl,
                                    hfToken: hfTok,
                                    apiToken: apiTok,
                                    audioSha256,
                                    shotCuts,
                                    outputFormat: 'ass',
                                    onStatus: (st) => {
                                      if (st === 'checking-cache') {
                                        ceiling = 48;
                                        setTranscribeProgress((p) => Math.max(p, 38));
                                        setTranscribeStage('Checking SRM Cloud cache…');
                                      } else if (st === 'uploading') {
                                        ceiling = 68;
                                        setTranscribeProgress((p) => Math.max(p, 50));
                                        setTranscribeStage('Uploading audio to SRM Cloud…');
                                      } else if (st === 'processing') {
                                        ceiling = 95;
                                        setTranscribeProgress((p) => Math.max(p, 70));
                                        setTranscribeStage('Transcribing (Deepgram + Gemini + QC)…');
                                      } else if (st === 'done') {
                                        ceiling = 100;
                                        setTranscribeProgress(98);
                                        setTranscribeStage('Loading verified subtitles…');
                                      }
                                    },
                                  }
                                );

                                const cues = parseSubtitleText(assText);
                                if (!cues.length) {
                                  throw new Error('SRM Cloud returned no readable subtitle cues.');
                                }
                                setTranscribeProgress(100);
                                setTranscribeStage('Complete');
                                setPrimaryCues(cues);
                                setActiveSubName('SRM Cloud v1.0 (.ass)');
                                setSubtitlesEnabled(true);
                                if (useNativeVlc) {
                                  const tmpPath = await platformAdapter.invokeDesktop<string>(
                                    'library_write_temp_subtitle',
                                    { content: assText }
                                  );
                                  if (tmpPath) {
                                    void platformAdapter.invokeDesktop('vlc_command', {
                                      cmd: 'add_subtitle',
                                      argStr: tmpPath,
                                    });
                                  }
                                }
                                showFeedback(`SRM Cloud ready (${cues.length} cues)`);
                              } catch (err) {
                                const msg = err instanceof Error ? err.message : String(err);
                                setTranscribeError(msg);
                                setTranscribeStage('Failed');
                                showFeedback(`SRM Cloud error: ${msg}`);
                              } finally {
                                window.clearInterval(ticker);
                                setTranscribing(false);
                              }
                            }}
                            className="mica-no-touch-mark w-full py-2 rounded-lg bg-white text-black font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {transcribing ? `Transcribing ${transcribeProgress}%` : 'Transcribe Video'}
                          </button>
                          {transcribeError && !transcribing && (
                            <div className="px-2 py-1.5 rounded bg-red-500/15 border border-red-400/30 text-[10px] text-red-200 break-words">
                              {transcribeError}
                            </div>
                          )}
                          {transcribing ? (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[10px] text-white/70">
                                <span className="truncate">{transcribeStage}</span>
                                <span className="font-tabular">{transcribeProgress}%</span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-sky-400 transition-all duration-200"
                                  style={{ width: `${transcribeProgress}%` }}
                                />
                              </div>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              ) : null}
              </AnimatePresence>

              {/* Floating Popover 2: Interactive Colorful Volume Pill */}
              <AnimatePresence>
              {activePopover === 'volume' ? (() => {
                const maxVol = useNativeMpv || useNativeVlc ? 2 : 1;
                const currentVol = muted ? 0 : volume;
                const pct = Math.max(0, Math.min(100, (currentVol / maxVol) * 100));
                const applyVolFromPointer = (clientX: number, rect: DOMRect) => {
                  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
                  const v = Math.round(ratio * maxVol * 100) / 100;
                  setMuted(v === 0);
                  setVolume(v);
                  if (useNativeMpv) {
                    void mpvClient.setMute(v === 0);
                    void mpvClient.setVolume(Math.round(v * 100));
                  } else if (useNativeVlc) {
                    void platformAdapter.invokeDesktop('vlc_command', {
                      cmd: 'set_mute',
                      argNum: v === 0 ? 1 : 0,
                    });
                    void platformAdapter.invokeDesktop('vlc_command', {
                      cmd: 'set_volume',
                      argNum: Math.round(v * 100),
                    });
                  } else if (videoRef.current) {
                    videoRef.current.muted = v === 0;
                    videoRef.current.volume = Math.min(1, v);
                  }
                };
                return (
                  <motion.div
                    key="popover-volume"
                    data-mica-popover="true"
                    initial={{ opacity: 0, scaleX: 0.68, scaleY: 0.84, y: 14 }}
                    animate={{ opacity: 1, scaleX: 1, scaleY: 1, y: 0 }}
                    exit={{ opacity: 0, scaleX: 0.78, scaleY: 0.9, y: 10, transition: { duration: 0.13, ease: [0.32, 0.72, 0, 1] } }}
                    transition={MICA_SPRINGS.popover}
                    style={{
                      transformOrigin: 'bottom center',
                      contain: 'paint layout',
                      background:
                        'linear-gradient(180deg, rgba(28,31,42,0.94) 0%, rgba(15,17,24,0.96) 100%)',
                    }}
                    className="absolute bottom-[calc(100%+10px)] right-10 z-40 flex items-center gap-3 px-3.5 py-2.5 rounded-2xl isolate border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_16px_36px_rgba(0,0,0,0.62)] text-xs text-white"
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        const nextMute = !muted;
                        setMuted(nextMute);
                        if (useNativeMpv) void mpvClient.setMute(nextMute);
                        else if (useNativeVlc) {
                          void platformAdapter.invokeDesktop('vlc_command', {
                            cmd: 'set_mute',
                            argNum: nextMute ? 1 : 0,
                          });
                        } else if (videoRef.current) {
                          videoRef.current.muted = nextMute;
                        }
                      }}
                      className="mica-no-touch-mark w-7 h-7 rounded-lg flex items-center justify-center text-white/90 hover:bg-white/10 cursor-pointer"
                    >
                      {muted || volume === 0 ? <MicaVolumeMuteIcon size={16} /> : <MicaVolumeUpIcon size={16} />}
                    </button>
                    <div
                      role="slider"
                      aria-label="Volume"
                      aria-valuemin={0}
                      aria-valuemax={Math.round(maxVol * 100)}
                      aria-valuenow={Math.round(currentVol * 100)}
                      tabIndex={0}
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        applyVolFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
                      }}
                      onPointerMove={(e) => {
                        if (e.buttons !== 1) return;
                        applyVolFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
                      }}
                      className="relative w-36 h-6 flex items-center cursor-pointer touch-none group"
                    >
                      <div className="w-full h-2 rounded-full bg-white/15 overflow-hidden relative">
                        <div
                          className="h-full rounded-full transition-[width] duration-75"
                          style={{
                            width: `${pct}%`,
                            background:
                              'linear-gradient(90deg, #10b981 0%, #38bdf8 45%, #a855f7 78%, #f43f5e 100%)',
                          }}
                        />
                      </div>
                      <div
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white shadow-[0_0_10px_rgba(56,189,248,0.85)] ring-2 ring-white/40 transition-transform group-hover:scale-125"
                        style={{ left: `${pct}%` }}
                      />
                    </div>
                    <span className="w-10 text-right font-semibold tabular-nums text-[11px] text-white/90">
                      {Math.round(currentVol * 100)}%
                    </span>
                  </motion.div>
                );
              })() : null}
              </AnimatePresence>

              {/* Floating Popover 3: More Menu (Liquid Glass) */}
              <AnimatePresence>
              {activePopover === 'more' ? (
                <motion.div
                  key="popover-more"
                  data-mica-popover="true"
                  initial={{ opacity: 0, scale: 0.78, y: 16, rotate: 1 }}
                  animate={{ opacity: 1, scale: 1, y: 0, rotate: 0 }}
                  exit={{ opacity: 0, scale: 0.86, y: 10, transition: { duration: 0.14, ease: [0.32, 0.72, 0, 1] } }}
                  transition={MICA_SPRINGS.popover}
                  style={{
                    transformOrigin: '92% 100%',
                    contain: 'paint layout',
                    background:
                      'linear-gradient(180deg, rgba(28,31,42,0.94) 0%, rgba(15,17,24,0.96) 100%)',
                  }}
                  className="mica-popover-items absolute bottom-[calc(100%+10px)] right-2 z-40 w-64 max-h-[62vh] overflow-y-auto isolate rounded-2xl border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_16px_36px_rgba(0,0,0,0.62)] p-2 text-xs text-white"
                >
                  {morePopoverView === 'main' ? (
                    <div className="space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setLocked(true);
                          setActivePopover('none');
                          showFeedback('Controls Locked');
                        }}
                        className="mica-no-touch-mark w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-2.5 cursor-pointer"
                      >
                        <MicaLockOpenIcon size={15} />
                        <span>Lock Controls</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMorePopoverView('speed')}
                        className="mica-no-touch-mark w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center justify-between cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <MicaSpeedIcon size={15} />
                          <span>Speed ({playbackRate}×)</span>
                        </span>
                        <span className="text-white/50">›</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMorePopoverView('display')}
                        className="mica-no-touch-mark w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center justify-between cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <MicaAspectRatioIcon size={15} />
                          <span>Aspect &amp; Brightness</span>
                        </span>
                        <span className="text-white/50">›</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMorePopoverView('eq')}
                        className="mica-no-touch-mark w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center justify-between cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <MicaEqualizerIcon size={15} />
                          <span>Equalizer ({eqPreset})</span>
                        </span>
                        <span className="text-white/50">›</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMorePopoverView('sleep')}
                        className="mica-no-touch-mark w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center justify-between cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <MicaSleepMoonIcon size={15} />
                          <span>Sleep Timer {sleepMinutes ? `(${sleepMinutes}m)` : ''}</span>
                        </span>
                        <span className="text-white/50">›</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAbLoop((prev) => {
                            if (prev.a === null) {
                              showFeedback(`Loop A: ${formatTime(currentTime)}`);
                              return { a: currentTime, b: null };
                            }
                            if (prev.b === null) {
                              showFeedback(`Loop A-B Active`);
                              return { ...prev, b: currentTime };
                            }
                            showFeedback('A-B Loop Cleared');
                            return { a: null, b: null };
                          });
                        }}
                        className="mica-no-touch-mark w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center justify-between cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <MicaLoopExchangeIcon size={15} />
                          <span>A-B Loop</span>
                        </span>
                        <span className="text-[10px] text-white/70">
                          {abLoop.a !== null && abLoop.b !== null ? 'ON' : abLoop.a !== null ? 'Set B' : 'Off'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMorePopoverView('info')}
                        className="mica-no-touch-mark w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center justify-between cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <MicaInfoIcon size={15} />
                          <span>Media Info</span>
                        </span>
                        <MicaHdIcon size={14} className="text-white/75" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          showFeedback('Cast ready on local network');
                          setActivePopover('none');
                        }}
                        className="mica-no-touch-mark w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-2.5 cursor-pointer"
                      >
                        <MicaCastIcon size={15} />
                        <span>Cast</span>
                      </button>
                    </div>
                  ) : morePopoverView === 'speed' ? (
                    <div className="space-y-2.5 p-1">
                      <button
                        type="button"
                        onClick={() => setMorePopoverView('main')}
                        className="mica-no-touch-mark flex items-center gap-1.5 text-white/75 hover:text-white cursor-pointer"
                      >
                        <span>‹</span>
                        <span className="font-semibold">Playback Speed</span>
                      </button>
                      <div className="grid grid-cols-4 gap-1">
                        {[0.5, 1, 1.5, 2].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => {
                              setPlaybackRate(r);
                              if (useNativeMpv) void mpvClient.setSpeed(r);
                              else if (useNativeVlc) {
                                void platformAdapter.invokeDesktop('vlc_command', { cmd: 'set_rate', argNum: r });
                              } else if (videoRef.current) {
                                videoRef.current.playbackRate = r;
                              }
                            }}
                            className={`mica-no-touch-mark py-1.5 rounded-lg font-semibold cursor-pointer ${
                              playbackRate === r ? 'bg-[var(--mica-accent)] text-black' : 'bg-white/10 hover:bg-white/15'
                            }`}
                          >
                            {r}×
                          </button>
                        ))}
                      </div>
                      <input
                        type="range"
                        min={0.25}
                        max={4}
                        step={0.05}
                        value={playbackRate}
                        onChange={(e) => {
                          const r = Number(e.target.value);
                          setPlaybackRate(r);
                          if (useNativeMpv) void mpvClient.setSpeed(r);
                          else if (useNativeVlc) {
                            void platformAdapter.invokeDesktop('vlc_command', { cmd: 'set_rate', argNum: r });
                          } else if (videoRef.current) {
                            videoRef.current.playbackRate = r;
                          }
                        }}
                        className="w-full accent-[var(--mica-accent)]"
                      />
                    </div>
                  ) : morePopoverView === 'display' ? (
                    <div className="space-y-2.5 p-1">
                      <button
                        type="button"
                        onClick={() => setMorePopoverView('main')}
                        className="mica-no-touch-mark flex items-center gap-1.5 text-white/75 hover:text-white cursor-pointer"
                      >
                        <span>‹</span>
                        <span className="font-semibold">Aspect &amp; Brightness</span>
                      </button>
                      <div className="grid grid-cols-4 gap-1">
                        {(['fit', 'fill', '16:9', '4:3'] as AspectMode[]).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => {
                              setAspectMode(mode);
                              if (useNativeMpv) {
                                void mpvClient.setAspectRatio(mode);
                              } else if (useNativeVlc) {
                                void platformAdapter.invokeDesktop('vlc_command', {
                                  cmd: 'set_aspect',
                                  argStr: mode,
                                });
                              }
                            }}
                            className={`mica-no-touch-mark py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                              aspectMode === mode ? 'bg-[var(--mica-accent)] text-black' : 'bg-white/10 hover:bg-white/15'
                            }`}
                          >
                            {mode}
                          </button>
                        ))}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-white/70">
                          <span className="inline-flex items-center gap-1">
                            <MicaBrightnessIcon size={13} />
                            Brightness
                          </span>
                          <span>{brightness}%</span>
                        </div>
                        <input
                          type="range"
                          min={30}
                          max={140}
                          value={brightness}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setBrightness(val);
                            if (useNativeVlc) {
                              void platformAdapter.invokeDesktop('vlc_command', {
                                cmd: 'set_brightness',
                                argNum: val,
                              });
                            }
                          }}
                          className="w-full accent-[var(--mica-accent)]"
                        />
                      </div>
                    </div>
                  ) : morePopoverView === 'eq' ? (
                    <div className="space-y-2 p-1">
                      <button
                        type="button"
                        onClick={() => setMorePopoverView('main')}
                        className="mica-no-touch-mark flex items-center gap-1.5 text-white/75 hover:text-white cursor-pointer"
                      >
                        <span>‹</span>
                        <span className="font-semibold">Equalizer Presets</span>
                      </button>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['Flat', 'Cinema', 'Vocal', 'Bass'] as const).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setEqPreset(preset);
                              if (useNativeVlc) {
                                const presetMap: Record<typeof preset, number> = {
                                  Flat: 0,
                                  Cinema: 1,
                                  Vocal: 2,
                                  Bass: 3,
                                };
                                void platformAdapter.invokeDesktop('vlc_command', {
                                  cmd: 'set_equalizer',
                                  argNum: presetMap[preset],
                                });
                              }
                              showFeedback(`EQ: ${preset}`);
                            }}
                            className={`mica-no-touch-mark py-1.5 rounded-lg font-semibold cursor-pointer ${
                              eqPreset === preset ? 'bg-[var(--mica-accent)] text-black' : 'bg-white/10 hover:bg-white/15'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : morePopoverView === 'sleep' ? (
                    <div className="space-y-2 p-1">
                      <button
                        type="button"
                        onClick={() => setMorePopoverView('main')}
                        className="mica-no-touch-mark flex items-center gap-1.5 text-white/75 hover:text-white cursor-pointer"
                      >
                        <span>‹</span>
                        <span className="font-semibold">Sleep Timer</span>
                      </button>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[null, 15, 30, 45, 60].map((mins) => (
                          <button
                            key={String(mins)}
                            type="button"
                            onClick={() => {
                              setSleepMinutes(mins);
                              showFeedback(mins ? `Sleep in ${mins}m` : 'Sleep Timer Off');
                            }}
                            className={`mica-no-touch-mark py-1.5 rounded-lg font-semibold cursor-pointer ${
                              sleepMinutes === mins
                                ? 'bg-[var(--mica-accent)] text-black'
                                : 'bg-white/10 hover:bg-white/15'
                            }`}
                          >
                            {mins ? `${mins}m` : 'Off'}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 p-1 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setMorePopoverView('main')}
                        className="mica-no-touch-mark flex items-center gap-1.5 text-white/75 hover:text-white cursor-pointer text-xs"
                      >
                        <span>‹</span>
                        <span className="font-semibold">Media Info</span>
                      </button>
                      <div className="flex justify-between">
                        <span className="text-white/60">Resolution</span>
                        <span>
                          {videoMeta.width} × {videoMeta.height}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-white/60">File Size</span>
                        <span>{formatBytes(activeVideo.size_bytes)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-white/60">Engine</span>
                        <span>{useNativeMpv ? 'libmpv' : useNativeVlc ? 'libVLC' : 'Inline'}</span>
                      </div>
                    </div>
                  )}
                </motion.div>
              ) : null}
              </AnimatePresence>

              {/* Full-Width Inline Scrubber Row (HH:MM:SS tabular-nums) */}
              <MicaSeekBar
                currentTime={currentTime}
                duration={duration}
                isLive={false}
                formatMode="hhmmss"
                showRemaining
                cinemaAccent
                inline
                abLoop={abLoop}
                onSeek={(next) => {
                  if (useNativeMpv) {
                    void mpvClient.seekAbsolute(next);
                  } else if (useNativeVlc) {
                    void platformAdapter
                      .invokeDesktop('vlc_command', { cmd: 'seek_ms', argNum: next * 1000 })
                      .catch(() => {});
                  } else if (videoRef.current) {
                    videoRef.current.currentTime = next;
                  }
                  setCurrentTime(next);
                }}
              />

              {/* Exact 3-Zone Bottom Control Row (Prevent center play/pause clipping) */}
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                {/* Far Left: Single-Line Truncated Media Title */}
                <div className="min-w-0 pr-2">
                  <div className="text-xs font-semibold text-white/95 truncate">{activeVideo.title}</div>
                </div>

                {/* Center (5 Controls): Liquid Glass Pill */}
                <div className="flex items-center justify-center gap-1 px-2 py-1 rounded-full overflow-hidden isolate bg-[rgba(22,24,34,0.72)] border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_6px_18px_rgba(0,0,0,0.42)] shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      playAdjacentVideo(-1);
                    }}
                    title="Previous Video"
                    className="mica-no-touch-mark w-8 h-8 rounded-full flex items-center justify-center text-white/90 hover:bg-white/15 cursor-pointer transition-colors"
                  >
                    <MicaPrevIcon size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      seekBy(-10);
                    }}
                    title="Rewind 10s (Left Arrow)"
                    className="mica-no-touch-mark w-8 h-8 rounded-full flex items-center justify-center text-white/90 hover:bg-white/15 cursor-pointer transition-colors"
                  >
                    <MicaReplay10Icon size={17} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      togglePlayPause();
                    }}
                    title="Play / Pause (Space)"
                    className="mica-no-touch-mark w-10 h-10 rounded-full overflow-hidden bg-white/[0.20] hover:bg-white/[0.30] border border-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_4px_12px_rgba(0,0,0,0.32)] text-white flex items-center justify-center cursor-pointer transition-[background-color,transform] active:scale-95"
                  >
                    {isPlaying ? <MicaPauseIcon size={18} /> : <MicaPlayIcon size={18} className="ml-0.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      seekBy(10);
                    }}
                    title="Forward 10s (Right Arrow)"
                    className="mica-no-touch-mark w-8 h-8 rounded-full flex items-center justify-center text-white/90 hover:bg-white/15 cursor-pointer transition-colors"
                  >
                    <MicaForward10Icon size={17} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      playAdjacentVideo(1);
                    }}
                    title="Next Video"
                    className="mica-no-touch-mark w-8 h-8 rounded-full flex items-center justify-center text-white/90 hover:bg-white/15 cursor-pointer transition-colors"
                  >
                    <MicaNextIcon size={16} />
                  </button>
                </div>

                {/* Far Right (5 Icons): Subtitles & Audio · Volume · Fullscreen · Mini View / PiP · More */}
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setSubPopoverView('main');
                      setActivePopover((p) => (p === 'subtitles-audio' ? 'none' : 'subtitles-audio'));
                    }}
                    title="Subtitles & Audio"
                    className={`mica-no-touch-mark mica-press w-8 h-8 rounded-xl border shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] flex items-center justify-center cursor-pointer transition-colors ${
                      activePopover === 'subtitles-audio'
                        ? 'bg-white/25 border-white/45 text-white'
                        : 'bg-white/[0.12] border-white/20 text-white/90 hover:bg-white/20'
                    }`}
                  >
                    <MicaSubtitlesIcon size={17} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setActivePopover((p) => (p === 'volume' ? 'none' : 'volume'));
                    }}
                    title="Volume (Scroll Up/Down)"
                    className={`mica-no-touch-mark mica-press w-8 h-8 rounded-xl border shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] flex items-center justify-center cursor-pointer transition-colors ${
                      activePopover === 'volume'
                        ? 'bg-white/25 border-white/45 text-white'
                        : 'bg-white/[0.12] border-white/20 text-white/90 hover:bg-white/20'
                    }`}
                  >
                    {muted || volume === 0 ? <MicaVolumeMuteIcon size={17} /> : <MicaVolumeUpIcon size={17} />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      void toggleFullscreen();
                    }}
                    title="Fullscreen (F)"
                    className="mica-no-touch-mark mica-press w-8 h-8 rounded-xl bg-white/[0.12] border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] flex items-center justify-center text-white/90 hover:bg-white/20 cursor-pointer transition-colors"
                  >
                    {isFullscreen ? <MicaFullscreenExitIcon size={17} /> : <MicaFullscreenIcon size={17} />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      void togglePiP();
                    }}
                    title="Mini View / PiP (P)"
                    className="mica-no-touch-mark mica-press w-8 h-8 rounded-xl bg-white/[0.12] border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] flex items-center justify-center text-white/90 hover:bg-white/20 cursor-pointer transition-colors"
                  >
                    <MicaPipIcon size={17} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setMorePopoverView('main');
                      setActivePopover((p) => (p === 'more' ? 'none' : 'more'));
                    }}
                    title="More"
                    className={`mica-no-touch-mark mica-press w-8 h-8 rounded-xl border shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] flex items-center justify-center cursor-pointer transition-colors ${
                      activePopover === 'more'
                        ? 'bg-white/25 border-white/45 text-white'
                        : 'bg-white/[0.12] border-white/20 text-white/90 hover:bg-white/20'
                    }`}
                  >
                    <MicaMoreHorizIcon size={17} />
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {!activeVideo ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {videos.map((v) => {
            const thumbUrl = v.thumb_path ? convertFileSrc(v.thumb_path) : '';
            const resumePct =
              v.duration_sec && v.duration_sec > 0 && v.resume_sec > 5
                ? Math.min(100, (v.resume_sec / v.duration_sec) * 100)
                : v.resume_sec > 5
                  ? 35
                  : 0;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => void handleOpenVideo(v)}
                className="group rounded-2xl mica-surface overflow-hidden text-left hover:border-[var(--mica-accent)]/60 transition-colors flex flex-col cursor-pointer"
              >
                <div className="relative aspect-video w-full bg-black/60 overflow-hidden">
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt={v.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#1B0E15] to-[#0C0609]">
                      <Film className="w-8 h-8 text-[var(--mica-accent)]/60" />
                    </div>
                  )}
                  <span className="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] flex items-center justify-center shadow-lg opacity-90 group-hover:scale-105 transition-transform">
                    <MicaPlayIcon size={16} className="ml-0.5" />
                  </span>
                  {resumePct > 0 ? (
                    <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20">
                      <div
                        className="h-full bg-[var(--mica-accent)]"
                        style={{ width: `${resumePct}%` }}
                      />
                    </div>
                  ) : null}
                </div>
                <div className="p-3.5 min-w-0">
                  <div className="text-sm font-semibold text-[var(--mica-text)] truncate">{v.title}</div>
                  <div className="text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
                    {formatBytes(v.size_bytes)}
                    {v.resume_sec > 5 ? ` · Resume ${formatTime(v.resume_sec)}` : ''}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
};
