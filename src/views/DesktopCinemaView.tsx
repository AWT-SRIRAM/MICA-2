import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Film,
  FolderPlus,
  Gauge,
  HardDrive,
  Info,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Square,
  Sun,
  Unlock,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { convertFileSrc } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useMica } from '../context/MicaContext';
import { MicaSeekBar } from '../components/MicaSeekBar';
import { platformAdapter } from '../platform/adapter';
import { mpvClient } from '../platform/mpvClient';
import {
  createBalancedBlocks,
  DEFAULT_SUBTITLE_STYLE,
  findActiveSubtitleText,
  parseSubtitleText,
  serializeCuesToSrt,
  SUBTITLE_PRESETS,
  type LocalSubtitleCue,
  type SegmentItem,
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

  // Panels inside Cinema
  const [openPanel, setOpenPanel] = useState<'none' | 'subtitles' | 'speed' | 'display' | 'info'>('none');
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

  const bumpControlsVisibility = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (openPanel === 'none') setControlsVisible(false);
    }, 2500);
  }, [openPanel]);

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
      // 1. Primary: bundled VideoLAN libVLC (reliable Win32 HWND + full codec & subtitle support)
      await mpvClient.stop().catch(() => {});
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

      // 2. Fallback: transparent libmpv (GPU D3D11)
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

      notify(
        `Playing "${video.title}"`,
        'accent'
      );
    } catch {
      notify(`Unable to open "${video.title}".`, 'error');
    }
  };

  // Observe libmpv properties (decoupled from fullscreen/PiP layout churn)
  useEffect(() => {
    if (!useNativeMpv || !activeVideo) return;
    let unlisten: (() => void) | null = null;
    const videoId = activeVideo.id;

    void mpvClient
      .observe((name, data) => {
        if (name === 'pause') setIsPlaying(!data);
        else if (name === 'time-pos' && typeof data === 'number') {
          setCurrentTime(data);
          if (Math.abs(data - lastSavedResumeRef.current) >= 5) {
            lastSavedResumeRef.current = data;
            void saveResumePosition(videoId, data);
          }
        } else if (name === 'duration' && typeof data === 'number') {
          setDuration(data);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      if (unlisten) unlisten();
    };
  }, [activeVideo?.id, saveResumePosition, useNativeMpv]);

  // Toggle transparent html.cinema-active & sync libmpv margins on layout changes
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
          if (isVideoFullscreenRef.current) void toggleFullscreenRef.current();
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
  }, [activeVideo?.id, bumpControlsVisibility, saveResumePosition, useNativeVlc]);

  // Sync native libVLC Win32 child HWND bounds (full-bleed idle fullscreen vs framed HUD)
  useEffect(() => {
    if (!useNativeVlc || !activeVideo) return;
    let rafId = 0;

    const syncBounds = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        const dpr = window.devicePixelRatio || 1;
        if (isVideoFullscreen && !controlsVisible && openPanel === 'none') {
          void platformAdapter
            .invokeDesktop('vlc_set_viewport', {
              x: 0,
              y: 0,
              w: Math.max(32, Math.round(window.innerWidth * dpr)),
              h: Math.max(32, Math.round(window.innerHeight * dpr)),
            })
            .catch(() => {});
          return;
        }
        const el = vlcBoxRef.current;
        if (!el) {
          void platformAdapter.invokeDesktop('vlc_hide_viewport').catch(() => {});
          return;
        }
        const rect = el.getBoundingClientRect();
        const w = Math.round(rect.width * dpr);
        const h = Math.round(rect.height * dpr);
        if (w < 32 || h < 32) return;
        void platformAdapter
          .invokeDesktop('vlc_set_viewport', {
            x: Math.max(0, Math.round(rect.left * dpr)),
            y: Math.max(0, Math.round(rect.top * dpr)),
            w,
            h,
          })
          .catch(() => {});
      });
    };

    syncBounds();
    const ro = new ResizeObserver(syncBounds);
    if (vlcBoxRef.current) ro.observe(vlcBoxRef.current);
    window.addEventListener('resize', syncBounds);
    window.addEventListener('scroll', syncBounds, true);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', syncBounds);
      window.removeEventListener('scroll', syncBounds, true);
    };
  }, [activeVideo, controlsVisible, isVideoFullscreen, openPanel, useNativeVlc]);

  const togglePlayPause = useCallback(() => {
    if (useNativeMpv) {
      const nextPaused = isPlaying;
      void mpvClient.setPaused(nextPaused);
      setIsPlaying(!nextPaused);
      showFeedback(nextPaused ? 'Pause' : 'Play');
      return;
    }
    if (useNativeVlc) {
      void platformAdapter.invokeDesktop('vlc_command', { cmd: 'toggle' }).catch(() => {});
      showFeedback(isPlaying ? 'Pause' : 'Play');
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
      showFeedback('Play');
    } else {
      v.pause();
      showFeedback('Pause');
    }
  }, [isPlaying, showFeedback, useNativeMpv, useNativeVlc]);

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
    try {
      await platformAdapter.invokeDesktop('window_set_video_fullscreen', { fullscreen: next });
      setIsVideoFullscreen(next);
      setIsFullscreen(next);
    } catch {
      const el = containerRef.current;
      if (!el) return;
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await el.requestFullscreen();
      } catch {
        // ignore
      }
    }
  }, [isVideoFullscreen, setIsVideoFullscreen]);

  const togglePlayPauseRef = useRef(togglePlayPause);
  const toggleFullscreenRef = useRef(toggleFullscreen);
  togglePlayPauseRef.current = togglePlayPause;
  toggleFullscreenRef.current = toggleFullscreen;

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
    if (useNativeMpv) {
      const nextPip = !isPipWindow;
      try {
        await platformAdapter.invokeDesktop('window_set_pip', { enabled: nextPip });
        setIsPipWindow(nextPip);
        showFeedback(nextPip ? 'Floating PiP Mode' : 'Restored Cinema');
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
    if (activeVideo && isVideoFullscreen) {
      document.documentElement.classList.add('mica-cinema-transparent');
    } else {
      document.documentElement.classList.remove('mica-cinema-transparent');
    }
    return () => {
      document.documentElement.classList.remove('mica-cinema-transparent');
    };
  }, [activeVideo, isVideoFullscreen]);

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
          setMuted((m) => {
            showFeedback(!m ? 'Muted' : 'Unmuted');
            return !m;
          });
          break;
        case 'i':
          e.preventDefault();
          setOpenPanel((p) => (p === 'info' ? 'none' : 'info'));
          break;
        case 'escape':
          if (isVideoFullscreen) {
            e.preventDefault();
            void toggleFullscreen();
          }
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeVideo, isVideoFullscreen, locked, seekBy, showFeedback, toggleFullscreen, togglePiP, togglePlayPause]);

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
    <div className={activeVideo ? 'h-full flex flex-col' : 'space-y-6 pb-10'}>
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
          className={`flex-1 min-h-0 flex flex-col overflow-hidden ${
            useNativeMpv ? 'bg-transparent' : 'bg-black'
          } select-none ${
            (isVideoFullscreen || isFullscreen) && !controlsVisible ? 'cursor-none' : ''
          } ${
            isVideoFullscreen || isFullscreen
              ? 'fixed inset-0 z-50 w-screen h-screen rounded-none border-0'
              : 'rounded-2xl border border-white/10'
          }`}
        >
          {/* Band 1: Windows 11 Media Player–Style Auto-Hiding Top Scrim */}
          {!locked ? (
            <div
              className={`h-12 shrink-0 px-4 bg-gradient-to-b from-black/80 to-transparent flex items-center justify-between gap-3 transition-opacity duration-200 ${
                !controlsVisible && isPlaying && openPanel === 'none'
                  ? 'opacity-0 pointer-events-none'
                  : 'opacity-100'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Film className="w-4 h-4 text-[var(--mica-accent)] shrink-0" />
                <span className="text-sm font-semibold text-white truncate">{activeVideo.title}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setOpenPanel((p) => (p === 'info' ? 'none' : 'info'))}
                  title="Media Info (I)"
                  className={`w-8 h-8 rounded-lg flex items-center justify-center text-white/85 hover:bg-white/15 cursor-pointer ${
                    openPanel === 'info' ? 'bg-[var(--mica-accent)] text-black' : ''
                  }`}
                >
                  <Info className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  title="Fullscreen (F)"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-white/85 hover:bg-white/15 cursor-pointer"
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={stopCinemaVideo}
                  title="Close Cinema Player"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-white/85 hover:bg-white/15 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : null}

          {/* Band 2: Middle Video Canvas + Side Drawer (Never Overlaps Top/Bottom Bars) */}
          <div className={`flex-1 min-h-0 flex relative ${useNativeMpv ? 'bg-transparent' : 'bg-black'}`}>
            <div
              ref={vlcBoxRef}
              className={`flex-1 min-w-0 h-full relative flex items-center justify-center overflow-hidden ${
                useNativeMpv ? 'bg-transparent' : 'bg-black'
              }`}
              onDoubleClick={(e) => {
                if (locked) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = (e.clientX - rect.left) / rect.width;
                if (relX < 0.32) seekBy(-10);
                else if (relX > 0.68) seekBy(10);
                else void toggleFullscreen();
              }}
              onClick={() => {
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
                  className="w-full h-full transition-transform duration-150"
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
                  className="absolute left-6 right-6 text-center pointer-events-none z-20"
                  style={{ bottom: `${subtitleStyle.bottomMarginPct}%` }}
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

              {feedbackToast ? (
                <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 px-4 py-1.5 rounded-full bg-black/75 border border-white/15 text-xs font-semibold text-white backdrop-blur-md pointer-events-none">
                  {feedbackToast}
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
                  <Unlock className="w-3.5 h-3.5 text-[var(--mica-accent)]" />
                  Unlock
                </button>
              ) : null}
            </div>

            {/* Side Drawer beside Video Canvas */}
            {!locked && openPanel !== 'none' ? (
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-80 max-w-[42vw] shrink-0 bg-[#10090D] border-l border-white/15 p-4 text-xs text-white overflow-y-auto space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-sm capitalize">{openPanel}</span>
                  <button
                    type="button"
                    onClick={() => setOpenPanel('none')}
                    className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

              {openPanel === 'subtitles' ? (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span>Subtitles Visible (C)</span>
                    <button
                      type="button"
                      onClick={() => setSubtitlesEnabled((s) => !s)}
                      className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                        subtitlesEnabled
                          ? 'bg-[var(--mica-accent)] text-black'
                          : 'bg-white/10 text-white/70'
                      }`}
                    >
                      {subtitlesEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => subInputRef.current?.click()}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 font-medium cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Load .SRT/.VTT/.ASS
                    </button>
                    <button
                      type="button"
                      onClick={() => secondarySubInputRef.current?.click()}
                      className="px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 font-medium cursor-pointer"
                      title="Load Secondary Top Subtitle"
                    >
                      +2nd
                    </button>
                  </div>

                  {sidecarSubs.length > 0 ? (
                    <div className="space-y-1">
                      <div className="text-[11px] text-white/60">Auto-detected in folder</div>
                      {sidecarSubs.map((s) => (
                        <button
                          key={s.path}
                          type="button"
                          onClick={() => void loadSubtitleFromPath(s, false)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg truncate cursor-pointer ${
                            activeSubName === s.name
                              ? 'bg-[var(--mica-accent)]/25 text-[var(--mica-accent)]'
                              : 'bg-white/5 hover:bg-white/10'
                          }`}
                        >
                          {s.name}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <div className="space-y-1">
                    <div className="flex justify-between text-white/70">
                      <span>Sync Offset</span>
                      <span>{subtitleOffsetSec >= 0 ? `+${subtitleOffsetSec}s` : `${subtitleOffsetSec}s`}</span>
                    </div>
                    <input
                      type="range"
                      min={-5}
                      max={5}
                      step={0.25}
                      value={subtitleOffsetSec}
                      onChange={(e) => setSubtitleOffsetSec(Number(e.target.value))}
                      className="w-full accent-[var(--mica-accent)]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] text-white/60">Style Preset</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(Object.keys(SUBTITLE_PRESETS) as Array<SubtitleStyleConfig['preset']>).map(
                        (preset) => (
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
                            className={`px-2 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer ${
                              subtitleStyle.preset === preset
                                ? 'bg-[var(--mica-accent)] text-black'
                                : 'bg-white/10 hover:bg-white/15'
                            }`}
                          >
                            {preset}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-white/70">
                      <span>Font Size</span>
                      <span>{subtitleStyle.fontSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={14}
                      max={44}
                      step={1}
                      value={subtitleStyle.fontSize}
                      onChange={(e) =>
                        setSubtitleStyle((prev) => ({ ...prev, fontSize: Number(e.target.value) }))
                      }
                      className="w-full accent-[var(--mica-accent)]"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-white/70">
                      <span>Bottom Margin</span>
                      <span>{subtitleStyle.bottomMarginPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={3}
                      max={30}
                      step={1}
                      value={subtitleStyle.bottomMarginPct}
                      onChange={(e) =>
                        setSubtitleStyle((prev) => ({
                          ...prev,
                          bottomMarginPct: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-[var(--mica-accent)]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSubtitleStyle((prev) => ({ ...prev, bold: !prev.bold }))
                      }
                      className={`flex-1 py-1.5 rounded-lg font-semibold cursor-pointer ${
                        subtitleStyle.bold ? 'bg-[var(--mica-accent)] text-black' : 'bg-white/10'
                      }`}
                    >
                      Bold
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSubtitleStyle((prev) => ({ ...prev, background: !prev.background }))
                      }
                      className={`flex-1 py-1.5 rounded-lg font-semibold cursor-pointer ${
                        subtitleStyle.background
                          ? 'bg-[var(--mica-accent)] text-black'
                          : 'bg-white/10'
                      }`}
                    >
                      Box BG
                    </button>
                  </div>

                  {secondarySubName !== 'Off' ? (
                    <div className="flex items-center justify-between text-[11px] text-sky-300">
                      <span className="truncate">2nd: {secondarySubName}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSecondaryCues([]);
                          setSecondarySubName('Off');
                        }}
                        className="underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  ) : null}

                  {useNativeVlc && vlcTracks.length > 0 ? (
                    <div className="space-y-2 pt-2 border-t border-white/10">
                      <div className="text-[11px] text-white/60">Embedded Tracks (libVLC)</div>
                      {vlcTracks.some((t) => t.kind === 'audio') ? (
                        <div className="space-y-1">
                          <div className="text-[10px] uppercase tracking-wider text-white/50">Audio</div>
                          {vlcTracks
                            .filter((t) => t.kind === 'audio')
                            .map((t) => (
                              <button
                                key={`a-${t.id}`}
                                type="button"
                                onClick={() => {
                                  setVlcAudioTrack(t.id);
                                  void platformAdapter.invokeDesktop('vlc_command', {
                                    cmd: 'set_audio_track',
                                    argNum: t.id,
                                  });
                                }}
                                className={`w-full text-left px-2.5 py-1 rounded-lg text-[11px] truncate cursor-pointer ${
                                  vlcAudioTrack === t.id
                                    ? 'bg-[var(--mica-accent)]/25 text-[var(--mica-accent)]'
                                    : 'bg-white/5 hover:bg-white/10'
                                }`}
                              >
                                {t.name}
                              </button>
                            ))}
                        </div>
                      ) : null}
                      {vlcTracks.some((t) => t.kind === 'subtitle') ? (
                        <div className="space-y-1">
                          <div className="text-[10px] uppercase tracking-wider text-white/50">Subtitles</div>
                          {vlcTracks
                            .filter((t) => t.kind === 'subtitle')
                            .map((t) => (
                              <button
                                key={`s-${t.id}`}
                                type="button"
                                onClick={() => {
                                  setVlcSpuTrack(t.id);
                                  void platformAdapter.invokeDesktop('vlc_command', {
                                    cmd: 'set_spu_track',
                                    argNum: t.id,
                                  });
                                }}
                                className={`w-full text-left px-2.5 py-1 rounded-lg text-[11px] truncate cursor-pointer ${
                                  vlcSpuTrack === t.id
                                    ? 'bg-[var(--mica-accent)]/25 text-[var(--mica-accent)]'
                                    : 'bg-white/5 hover:bg-white/10'
                                }`}
                              >
                                {t.name}
                              </button>
                            ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="space-y-2 pt-2 border-t border-white/10">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-white/60">Online Subtitles</span>
                      <button
                        type="button"
                        disabled={onlineSubLoading}
                        onClick={async () => {
                          setOnlineSubLoading(true);
                          try {
                            const r = await fetch(
                              `/api/subtitles/search?q=${encodeURIComponent(activeVideo.title)}&lang=eng`
                            );
                            const json = (await r.json()) as { results?: OnlineSubResult[] };
                            setOnlineSubs(Array.isArray(json.results) ? json.results : []);
                          } catch {
                            setOnlineSubs([]);
                          } finally {
                            setOnlineSubLoading(false);
                          }
                        }}
                        className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] cursor-pointer"
                      >
                        {onlineSubLoading ? 'Searching…' : 'Search'}
                      </button>
                    </div>
                    {onlineSubs.slice(0, 5).map((osub) => (
                      <button
                        key={osub.id}
                        type="button"
                        onClick={async () => {
                          try {
                            const r = await fetch(osub.downloadUrl);
                            if (r.ok) {
                              const rawText = await r.text();
                              const cues = parseSubtitleText(rawText, true);
                              if (cues.length > 0) {
                                setPrimaryCues(cues);
                                setActiveSubName(osub.title);
                                setSubtitlesEnabled(true);
                                if (useNativeMpv) {
                                  const tempPath = await platformAdapter.invokeDesktop<string>(
                                    'library_write_temp_subtitle',
                                    { content: serializeCuesToSrt(cues) }
                                  );
                                  await mpvClient.addSubtitle(tempPath);
                                }
                                showFeedback(`Subtitle: ${osub.language} (${cues.length} cues)`);
                                return;
                              }
                            }
                          } catch {
                            // fallback below
                          }
                          if (useNativeVlc) {
                            void platformAdapter.invokeDesktop('vlc_command', {
                              cmd: 'add_subtitle',
                              argStr: osub.downloadUrl,
                            });
                          }
                          setActiveSubName(osub.title);
                          showFeedback(`Subtitle: ${osub.language}`);
                        }}
                        className="w-full text-left px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] truncate cursor-pointer"
                      >
                        {osub.title} · {osub.language}
                      </button>
                    ))}

                    {/* SRM_ONLINE_BOT Auto-Transcribe Video */}
                    <div className="pt-2 border-t border-white/10 space-y-1.5">
                      <div className="text-[11px] text-white/60 font-medium">
                        Auto-Transcribe (SRM Online Bot)
                      </div>
                      <div className="flex gap-1.5">
                        <select
                          aria-label="ASR Provider"
                          value={asrProvider}
                          onChange={(e) => {
                            const p = e.target.value === 'deepgram' ? 'deepgram' : 'groq';
                            setAsrProvider(p);
                            try {
                              localStorage.setItem('mica:asr-provider', p);
                            } catch {
                              // ignore
                            }
                          }}
                          className="px-2 py-1 rounded-lg bg-white/10 text-[11px] text-white"
                        >
                          <option value="groq">Groq Whisper</option>
                          <option value="deepgram">Deepgram</option>
                        </select>
                        <input
                          type="password"
                          value={asrApiKey}
                          onChange={(e) => {
                            const v = e.target.value;
                            setAsrApiKey(v);
                            try {
                              localStorage.setItem('mica:asr-key', v);
                            } catch {
                              // ignore
                            }
                          }}
                          placeholder="API Key"
                          className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white/10 text-[11px] text-white placeholder:text-white/40"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={transcribing || !asrApiKey.trim()}
                        onClick={async () => {
                          if (!activeVideo || transcribing) return;
                          setTranscribing(true);
                          try {
                            const res = await platformAdapter.invokeDesktop<{
                              provider: string;
                              language: string;
                              segments: SegmentItem[];
                            }>('media_transcribe_subtitles', {
                              videoPath: activeVideo.path,
                              provider: asrProvider,
                              apiKey: asrApiKey.trim(),
                              language: 'auto',
                            });
                            const cues = createBalancedBlocks(res.segments || [], 38);
                            if (cues.length === 0) {
                              notify('No speech detected for transcription.', 'error');
                              return;
                            }
                            setPrimaryCues(cues);
                            setActiveSubName(`SRM Bot (${res.language.toUpperCase()})`);
                            setSubtitlesEnabled(true);
                            if (useNativeMpv) {
                              const tempPath = await platformAdapter.invokeDesktop<string>(
                                'library_write_temp_subtitle',
                                { content: serializeCuesToSrt(cues) }
                              );
                              await mpvClient.addSubtitle(tempPath);
                            }
                            showFeedback(`Transcribed ${cues.length} cues`);
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Transcription failed.', 'error');
                          } finally {
                            setTranscribing(false);
                          }
                        }}
                        className="w-full py-1.5 rounded-lg bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-[11px] font-semibold disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        {transcribing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                        {transcribing ? 'Transcribing…' : 'Transcribe Video'}
                      </button>
                    </div>
                    {activeSubtitleText ? (
                      <div className="space-y-1">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const r = await fetch('/api/subtitles/translate', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ text: activeSubtitleText, targetLang: 'ta' }),
                              });
                              const j = (await r.json()) as { translatedText?: string };
                              if (j.translatedText) setTranslatedSubLine(j.translatedText);
                            } catch {
                              // ignore
                            }
                          }}
                          className="w-full py-1.5 rounded-lg bg-[var(--mica-accent)]/20 text-[var(--mica-accent)] text-[11px] font-medium cursor-pointer"
                        >
                          Translate Active Cue → Tamil
                        </button>
                        {translatedSubLine ? (
                          <div className="p-2 rounded-lg bg-white/5 text-[11px] text-amber-200">
                            {translatedSubLine}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {openPanel === 'speed' ? (
                <div className="space-y-3">
                  <div className="text-white/70">Playback Speed Ruler</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {SPEED_STOPS.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => {
                          setPlaybackRate(rate);
                          if (useNativeVlc) {
                            void platformAdapter.invokeDesktop('vlc_command', {
                              cmd: 'set_rate',
                              argNum: rate,
                            });
                          }
                          showFeedback(`Speed ${rate}x`);
                        }}
                        className={`py-2 rounded-xl font-semibold cursor-pointer ${
                          playbackRate === rate
                            ? 'bg-[var(--mica-accent)] text-black'
                            : 'bg-white/10 hover:bg-white/15'
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {openPanel === 'display' ? (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-white/70">
                      <Monitor className="w-3.5 h-3.5" />
                      <span>Aspect Ratio</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['fit', 'fill', '16:9', '4:3'] as AspectMode[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            setAspectMode(mode);
                            if (useNativeVlc) {
                              void platformAdapter.invokeDesktop('vlc_command', {
                                cmd: 'set_aspect',
                                argStr: mode === 'fill' ? '16:9' : mode,
                              });
                            }
                            showFeedback(`Aspect: ${mode.toUpperCase()}`);
                          }}
                          className={`py-1.5 rounded-lg uppercase font-semibold cursor-pointer ${
                            aspectMode === mode
                              ? 'bg-[var(--mica-accent)] text-black'
                              : 'bg-white/10 hover:bg-white/15'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-white/70">
                      <span>Zoom</span>
                      <span>{zoomPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={100}
                      max={150}
                      step={5}
                      value={zoomPct}
                      onChange={(e) => setZoomPct(Number(e.target.value))}
                      className="w-full accent-[var(--mica-accent)]"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-white/70">
                      <span className="inline-flex items-center gap-1">
                        <Sun className="w-3.5 h-3.5" /> Brightness
                      </span>
                      <span>{brightness}%</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={150}
                      step={5}
                      value={brightness}
                      onChange={(e) => setBrightness(Number(e.target.value))}
                      className="w-full accent-[var(--mica-accent)]"
                    />
                  </div>
                </div>
              ) : null}

              {openPanel === 'info' ? (
                <div className="space-y-2 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-white/60">Title</span>
                    <span className="truncate max-w-[170px]">{activeVideo.title}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-white/60">Resolution</span>
                    <span>
                      {videoMeta.width} × {videoMeta.height}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-white/60">Duration</span>
                    <span>{formatTime(duration)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-white/60">File Size</span>
                    <span>{formatBytes(activeVideo.size_bytes)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-white/60">Engine</span>
                    <span>{useNativeMpv ? 'libmpv' : useNativeVlc ? 'libVLC' : 'Inline'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-white/60">Subtitle</span>
                    <span className="truncate max-w-[170px]">{activeSubName}</span>
                  </div>
                  <div className="pt-1 text-white/50 break-all">{activeVideo.path}</div>
                </div>
              ) : null}
              </div>
            ) : null}
          </div>

          {/* Band 3: Windows 11 Media Player–Style Auto-Hiding Bottom Transport Bar */}
          {!locked ? (
            <div
              className={`shrink-0 p-3 bg-[#10090D]/85 backdrop-blur-md border-t border-white/10 space-y-2 transition-opacity duration-200 ${
                !controlsVisible && isPlaying && openPanel === 'none'
                  ? 'opacity-0 pointer-events-none'
                  : 'opacity-100'
              }`}
            >
              <MicaSeekBar
                currentTime={currentTime}
                duration={duration}
                isLive={false}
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

              <div className="grid grid-cols-3 items-center gap-2">
                {/* Left Zone (Windows 11 Media Player): Volume + Subtitles/Audio */}
                <div className="flex items-center justify-start gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      const nextMute = !muted;
                      setMuted(nextMute);
                      if (useNativeMpv) {
                        void mpvClient.setMute(nextMute);
                      } else if (useNativeVlc) {
                        void platformAdapter.invokeDesktop('vlc_command', {
                          cmd: 'set_mute',
                          argNum: nextMute ? 1 : 0,
                        });
                      }
                    }}
                    title="Mute (M)"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-white/85 hover:bg-white/15 cursor-pointer shrink-0"
                  >
                    {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={useNativeMpv || useNativeVlc ? 2 : 1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setMuted(false);
                      setVolume(v);
                      if (useNativeMpv) {
                        void mpvClient.setVolume(Math.round(v * 100));
                      } else if (useNativeVlc) {
                        void platformAdapter.invokeDesktop('vlc_command', {
                          cmd: 'set_volume',
                          argNum: Math.round(v * 100),
                        });
                      }
                    }}
                    className="hidden sm:block w-24 accent-[var(--mica-accent)] cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => setOpenPanel((p) => (p === 'subtitles' ? 'none' : 'subtitles'))}
                    title="Subtitles & Audio"
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer shrink-0 ${
                      openPanel === 'subtitles' || primaryCues.length > 0
                        ? 'bg-[var(--mica-accent)]/25 text-[var(--mica-accent)]'
                        : 'text-white/85 hover:bg-white/15'
                    }`}
                  >
                    <Captions className="w-4 h-4" />
                    <span className="hidden lg:inline">CC</span>
                  </button>
                </div>

                {/* Center Zone (Windows 11 Media Player): -10s · Play/Pause · +10s · Stop */}
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => seekBy(-10)}
                    title="Rewind 10s (J)"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-white hover:bg-white/15 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    title="Play / Pause (Space)"
                    className="w-10 h-10 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] flex items-center justify-center cursor-pointer shadow-md"
                  >
                    {isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => seekBy(10)}
                    title="Forward 10s (L)"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-white hover:bg-white/15 cursor-pointer"
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={stopCinemaVideo}
                    title="Stop Video"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-white/80 hover:text-rose-400 hover:bg-white/15 cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                  </button>
                </div>

                {/* Right Zone (Windows 11 Media Player): Speed · Aspect/More · Lock · PiP · Fullscreen */}
                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const next = playbackRate === 1.5 ? 1.0 : 1.5;
                      setPlaybackRate(next);
                      if (useNativeMpv) void mpvClient.setSpeed(next);
                      else if (useNativeVlc) {
                        void platformAdapter.invokeDesktop('vlc_command', { cmd: 'set_rate', argNum: next });
                      }
                      showFeedback(`Speed ${next}x`);
                    }}
                    title="Quick Toggle 1.0x / 1.5x Speed"
                    className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      playbackRate === 1.5
                        ? 'bg-[var(--mica-accent)] text-black'
                        : 'bg-white/10 text-white/85 hover:bg-white/15'
                    }`}
                  >
                    1.5x
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenPanel((p) => (p === 'speed' ? 'none' : 'speed'))}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      openPanel === 'speed' || playbackRate !== 1
                        ? 'bg-[var(--mica-accent)]/25 text-[var(--mica-accent)]'
                        : 'text-white/85 hover:bg-white/15'
                    }`}
                  >
                    <Gauge className="w-4 h-4" />
                    <span>{playbackRate}x</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenPanel((p) => (p === 'display' ? 'none' : 'display'))}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      openPanel === 'display'
                        ? 'bg-[var(--mica-accent)]/25 text-[var(--mica-accent)]'
                        : 'text-white/85 hover:bg-white/15'
                    }`}
                    title="Aspect Ratio, Zoom & Brightness"
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLocked(true);
                      setOpenPanel('none');
                      showFeedback('Controls Locked');
                    }}
                    title="Lock Controls"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-white/85 hover:bg-white/15 cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                  </button>
                  {useNativeMpv || !useNativeVlc ? (
                    <button
                      type="button"
                      onClick={() => void togglePiP()}
                      title="Picture-in-Picture (P)"
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-white/85 hover:bg-white/15 cursor-pointer"
                    >
                      <PictureInPicture2 className="w-4 h-4" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    title="Fullscreen (F)"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-white/85 hover:bg-white/15 cursor-pointer"
                  >
                    {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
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
                className="group rounded-2xl mica-surface overflow-hidden text-left hover:border-[var(--mica-accent)]/60 transition-all flex flex-col cursor-pointer"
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
                    <Play className="w-4 h-4 fill-current ml-0.5" />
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
