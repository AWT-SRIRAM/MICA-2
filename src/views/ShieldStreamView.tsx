import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Clock,
  Headphones,
  Languages,
  Loader2,
  Maximize2,
  PictureInPicture2,
  Play,
  Repeat,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { useMica } from '../context/MicaContext';
import { platformAdapter } from '../platform/adapter';
import type {
  ResolvedStreamPayload,
  SubtitleCue,
  YouTubeVideoResult,
} from '../shared/types';
import {
  MicaCastIcon,
  MicaCcIcon,
  MicaDownloadIcon,
  MicaHdIcon,
  MicaShareIcon,
} from '../components/MicaIcons';
import { formatDuration } from '../components/TrackRow';
import { computeAbLoopTarget, parseSubtitleCues } from '../utils/moodColor';

interface RecentStreamItem {
  url: string;
  title: string;
  providerLabel: string;
  addedAt: number;
}

const RECENT_STREAMS_KEY = 'mica:recent-network-streams';

const YOUTUBE_FEED_TABS = [
  { id: 'tamil-4k', label: 'Tamil 4K', query: 'Anirudh AR Rahman Tamil official 4K video song' },
  { id: 'trending', label: 'Trending Music', query: 'Trending official music videos 2025' },
  { id: 'concerts', label: 'Live Concerts', query: 'AR Rahman Anirudh live concert 4K' },
];

type AspectMode = 'fit' | 'fill' | '16:9' | '4:3';

function loadRecentStreams(): RecentStreamItem[] {
  try {
    const raw = localStorage.getItem(RECENT_STREAMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 10) : [];
  } catch {
    return [];
  }
}

export const ShieldStreamView: React.FC = () => {
  const {
    pendingShieldUrl,
    clearPendingShieldUrl,
    pauseAudio,
    playTrack,
    seekTo,
    isVideoFullscreen,
    notify,
  } = useMica();

  const [backgroundContinuity, setBackgroundContinuity] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mica:shield-bg-play') !== 'false';
    } catch {
      return true;
    }
  });
  const [desktopShieldEmbedded, setDesktopShieldEmbedded] = useState(false);
  const [isCssFullscreen, setIsCssFullscreen] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

  const [input, setInput] = useState('');
  const [activeFeedTab, setActiveFeedTab] = useState(YOUTUBE_FEED_TABS[0].id);
  const [loading, setLoading] = useState(false);
  const [feedLoading, setFeedLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ytResults, setYtResults] = useState<YouTubeVideoResult[]>([]);
  const [resolved, setResolved] = useState<ResolvedStreamPayload | null>(null);
  const [useShieldEmbed, setUseShieldEmbed] = useState(false);
  const [selectedQualityIdx, setSelectedQualityIdx] = useState(0);
  const [recentStreams, setRecentStreams] = useState<RecentStreamItem[]>(() =>
    typeof window !== 'undefined' ? loadRecentStreams() : []
  );

  // Video player advanced controls (MICA Android PlaybackRules parity)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const subtitleFileInputRef = useRef<HTMLInputElement | null>(null);

  const [videoSpeed, setVideoSpeed] = useState(1);
  const [aspectMode, setAspectMode] = useState<AspectMode>('fit');
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [videoTimeSec, setVideoTimeSec] = useState(0);

  // Subtitle overlay (.srt / .vtt), styling, dual subtitles & AI translation
  const [subtitleCues, setSubtitleCues] = useState<SubtitleCue[]>([]);
  const [secondaryCues, setSecondaryCues] = useState<SubtitleCue[]>([]);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [subtitleName, setSubtitleName] = useState('');
  const [rawSubtitleText, setRawSubtitleText] = useState('');
  const [subtitleScale, setSubtitleScale] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('mica:subtitle_scale'));
      return saved >= 50 && saved <= 300 ? saved : 100;
    } catch {
      return 100;
    }
  });
  const [subtitleBgEnabled, setSubtitleBgEnabled] = useState(true);
  const [ccPanelOpen, setCcPanelOpen] = useState(false);
  const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
  const [videoZoom, setVideoZoom] = useState(1);
  const [seekHud, setSeekHud] = useState<string | null>(null);
  const seekHudTimerRef = useRef<number | null>(null);

  const saveRecentStream = useCallback((item: RecentStreamItem) => {
    setRecentStreams((prev) => {
      const next = [item, ...prev.filter((x) => x.url !== item.url)].slice(0, 10);
      try {
        localStorage.setItem(RECENT_STREAMS_KEY, JSON.stringify(next));
      } catch {
        // Ignored
      }
      return next;
    });
  }, []);

  const removeRecentStream = (url: string) => {
    setRecentStreams((prev) => {
      const next = prev.filter((x) => x.url !== url);
      try {
        localStorage.setItem(RECENT_STREAMS_KEY, JSON.stringify(next));
      } catch {
        // Ignored
      }
      return next;
    });
  };

  const resolveAndPlayUrl = useCallback(
    async (rawUrl: string) => {
      const trimmed = rawUrl.trim();
      if (!trimmed) return;
      setLoading(true);
      setError(null);
      setQualityMenuOpen(false);
      setLoopA(null);
      setLoopB(null);
      setSelectedQualityIdx(0);

      try {
        const res = await fetch('/api/stream/resolve', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'MICA',
          },
          body: JSON.stringify({ url: trimmed }),
        });
        const data = (await res.json()) as ResolvedStreamPayload & { error?: string };
        if (!res.ok) {
          setError(data.error || 'Unable to resolve stream URL.');
          return;
        }

        // If resolved strictly to an audio track (Spotify / Apple Music / Amazon / MP3), hand off to Audio Dock!
        if (data.kind === 'audio' && data.audioTrack) {
          playTrack(data.audioTrack, [data.audioTrack]);
          saveRecentStream({
            url: data.originalUrl,
            title: data.title,
            providerLabel: data.providerLabel,
            addedAt: Date.now(),
          });
          notify(`Loaded "${data.title}" into Audio Player.`, 'accent');
          return;
        }

        // Audio/Video mutex: pause background music dock when launching Shield Video
        pauseAudio();
        setResolved(data);
        // Apply Settings Video Quality preference
        let preferredQuality = 'Auto HD';
        try {
          preferredQuality = localStorage.getItem('mica:video-quality') || 'Auto HD';
        } catch {
          // ignore
        }
        if (Array.isArray(data.qualities) && data.qualities.length > 0 && preferredQuality !== 'Auto HD') {
          const targetNum = preferredQuality.replace(/\D/g, '');
          const idx = data.qualities.findIndex((q) => q.label.includes(targetNum));
          if (idx >= 0) setSelectedQualityIdx(idx);
        }
        setUseShieldEmbed(
          data.kind === 'youtube-shield' && !(data.qualities && data.qualities.length > 0)
        );
        saveRecentStream({
          url: data.originalUrl,
          title: data.title,
          providerLabel: data.providerLabel,
          addedAt: Date.now(),
        });
      } catch {
        setError('Network error resolving media stream.');
      } finally {
        setLoading(false);
      }
    },
    [notify, pauseAudio, playTrack, saveRecentStream]
  );

  const searchYouTube = useCallback(async (q: string, isInitialFeed = false) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    if (isInitialFeed) setFeedLoading(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/stream/yt-search?q=${encodeURIComponent(trimmed)}&limit=12`
      );
      const data = (await res.json()) as { results?: YouTubeVideoResult[]; error?: string };
      if (!res.ok) {
        setError(data.error || 'YouTube search failed.');
        setYtResults([]);
      } else {
        const list = Array.isArray(data.results) ? data.results : [];
        if (list.length > 0) {
          setYtResults(list);
        } else {
          const fallbackVideos: YouTubeVideoResult[] = q.toLowerCase().includes('short')
            ? [
                {
                  videoId: 'I8s-3vY3n5w',
                  title: 'Anirudh Ravichander Live Concert #Shorts',
                  author: 'YouTube Shorts',
                  durationSec: 45,
                  thumbnailUrl: '/api/music/artwork?url=' + encodeURIComponent('https://i.ytimg.com/vi/I8s-3vY3n5w/hqdefault.jpg'),
                  watchUrl: 'https://www.youtube.com/shorts/I8s-3vY3n5w',
                },
                {
                  videoId: 'dQw4w9WgXcQ',
                  title: 'Trending Music Short #Shorts',
                  author: 'YouTube Shorts',
                  durationSec: 35,
                  thumbnailUrl: '/api/music/artwork?url=' + encodeURIComponent('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'),
                  watchUrl: 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
                },
              ]
            : [
                {
                  videoId: '3NycM9lYdRI',
                  title: 'A.R. Rahman — Evergreen Tamil Hits 4K',
                  author: 'MICA Shield Feed',
                  durationSec: 240,
                  thumbnailUrl: '/api/music/artwork?url=' + encodeURIComponent('https://i.ytimg.com/vi/3NycM9lYdRI/hqdefault.jpg'),
                  watchUrl: 'https://www.youtube.com/watch?v=3NycM9lYdRI',
                },
              ];
          setYtResults(fallbackVideos);
          if (!isInitialFeed) {
            setError('Search mirrors unavailable on this network — paste any YouTube link directly above.');
          }
        }
      }
    } catch {
      setError('Unable to reach YouTube search gateway.');
    } finally {
      if (isInitialFeed) setFeedLoading(false);
      else setLoading(false);
    }
  }, []);

  // Auto-resolve URL or run YouTube search when navigated here from Search/Home
  useEffect(() => {
    if (pendingShieldUrl) {
      const target = pendingShieldUrl.trim();
      setInput(target);
      const looksLikeUrl =
        /https?:\/\//i.test(target) ||
        /(?:youtube\.com|youtu\.be|spotify\.com|music\.apple\.com|\.m3u8|\.mp4|\.webm)/i.test(
          target
        );
      if (looksLikeUrl) {
        void resolveAndPlayUrl(target);
      } else {
        void searchYouTube(target);
      }
      clearPendingShieldUrl();
    }
  }, [pendingShieldUrl, clearPendingShieldUrl, resolveAndPlayUrl, searchYouTube]);

  // Auto-load live YouTube feed on first open (mirrors MICA Android Shield Browser)
  const initialFeedLoadedRef = useRef(false);
  useEffect(() => {
    if (initialFeedLoadedRef.current || pendingShieldUrl) return;
    initialFeedLoadedRef.current = true;
    void searchYouTube(YOUTUBE_FEED_TABS[0].query, true);
  }, [pendingShieldUrl, searchYouTube]);

  // Sync Desktop Embedded Shield WebView bounds & hide cleanly on unmount/fullscreen
  useEffect(() => {
    if (!platformAdapter.isDesktop) return;
    if (!desktopShieldEmbedded || isVideoFullscreen || !stageRef.current) {
      void platformAdapter.invokeDesktop('shield_embed_hide').catch(() => {});
      return;
    }
    const syncBounds = () => {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      void platformAdapter
        .invokeDesktop('shield_embed_set_bounds', {
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          visible: rect.width > 40 && rect.height > 40,
        })
        .catch(() => {});
    };
    syncBounds();
    const ro = new ResizeObserver(syncBounds);
    ro.observe(stageRef.current);
    window.addEventListener('resize', syncBounds);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', syncBounds);
      void platformAdapter.invokeDesktop('shield_embed_hide').catch(() => {});
    };
  }, [desktopShieldEmbedded, isVideoFullscreen]);

  // Mobile/Web Background Play ON by default: hand off audio when tab is hidden during iframe embed
  useEffect(() => {
    if (typeof document === 'undefined' || !backgroundContinuity) return;
    const onVis = () => {
      if (document.hidden && useShieldEmbed && resolved?.audioTrack) {
        playTrack(resolved.audioTrack, [resolved.audioTrack]);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [backgroundContinuity, playTrack, resolved, useShieldEmbed]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    const looksLikeUrl =
      /https?:\/\//i.test(trimmed) ||
      /(?:youtube\.com|youtu\.be|spotify\.com|music\.apple\.com|\.m3u8|\.mp4|\.webm)/i.test(
        trimmed
      );
    if (looksLikeUrl) {
      void resolveAndPlayUrl(trimmed);
    } else {
      void searchYouTube(trimmed);
    }
  };

  // Active direct video URL (quality selector or HLS)
  const activeVideoSrc = useMemo(() => {
    if (!resolved || useShieldEmbed) return '';
    if (resolved.qualities && resolved.qualities.length > 0) {
      return resolved.qualities[selectedQualityIdx]?.url || resolved.streamUrl;
    }
    return resolved.streamUrl;
  }, [resolved, useShieldEmbed, selectedQualityIdx]);

  // Attach HLS.js or native <video> source cleanly
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !resolved || useShieldEmbed || !activeVideoSrc) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const isHls =
      resolved.kind === 'hls' ||
      activeVideoSrc.toLowerCase().includes('.m3u8');

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(activeVideoSrc);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.playbackRate = videoSpeed;
        void video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_evt, errData) => {
        if (errData.fatal) {
          if (resolved.embedUrl) {
            setUseShieldEmbed(true);
            notify('Switched to Privacy Shield Player for uninterrupted playback.', 'accent');
          } else {
            setError('HLS stream encountered a playback error.');
          }
        }
      });
    } else {
      video.src = activeVideoSrc;
      video.playbackRate = videoSpeed;
      void video.play().catch(() => {});
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [activeVideoSrc, resolved, useShieldEmbed, videoSpeed, notify]);

  // Keep playback speed synced to <video>
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = videoSpeed;
    }
  }, [videoSpeed]);

  // Active subtitle cue computation (primary + optional dual secondary track)
  const activeCueText = useMemo(() => {
    if (!subtitlesEnabled || subtitleCues.length === 0) return '';
    const cue = subtitleCues.find(
      (c) => videoTimeSec >= c.startSec && videoTimeSec <= c.endSec
    );
    return cue?.text || '';
  }, [subtitlesEnabled, subtitleCues, videoTimeSec]);

  const activeSecondaryCueText = useMemo(() => {
    if (!subtitlesEnabled || secondaryCues.length === 0) return '';
    const cue = secondaryCues.find(
      (c) => videoTimeSec >= c.startSec && videoTimeSec <= c.endSec
    );
    return cue?.text || '';
  }, [subtitlesEnabled, secondaryCues, videoTimeSec]);

  const handleVideoTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    const t = v.currentTime;
    setVideoTimeSec(t);
    const loopTarget = computeAbLoopTarget(t, loopA, loopB);
    if (loopTarget !== null) {
      v.currentTime = loopTarget;
    }
  };

  const handleVideoError = () => {
    if (resolved?.embedUrl && !useShieldEmbed) {
      setUseShieldEmbed(true);
      notify('Direct stream blocked by CDN — switched automatically to Privacy Shield.', 'accent');
    } else if (!useShieldEmbed) {
      setError('Video stream could not be decoded by this browser.');
    }
  };

  const handlePictureInPicture = async () => {
    const v = videoRef.current;
    if (!v || useShieldEmbed) {
      notify('Picture-in-Picture works in Direct Stream mode (HLS / MP4).');
      return;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled && v.requestPictureInPicture) {
        await v.requestPictureInPicture();
      } else {
        notify('Picture-in-Picture is not supported in this browser tab.');
      }
    } catch {
      notify('Start playing the video first to enter Picture-in-Picture.');
    }
  };

  const handleRemoteCast = async () => {
    const v = videoRef.current as (HTMLVideoElement & {
      remote?: { prompt?: () => Promise<void> };
    }) | null;
    if (v?.remote?.prompt && !useShieldEmbed) {
      try {
        await v.remote.prompt();
        return;
      } catch {
        // User cancelled or no cast device
      }
    }
    notify('Use Chrome / Brave Cast (menu -> Cast) to mirror Shield playback to TV.');
  };

  const handleSubtitleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseSubtitleCues(text);
      if (parsed.length === 0) {
        notify('No valid SRT/VTT subtitle cues found in file.', 'error');
        return;
      }
      setRawSubtitleText(text);
      setSubtitleCues(parsed);
      setSecondaryCues([]);
      setSubtitleName(file.name);
      setSubtitlesEnabled(true);
      notify(`Loaded ${parsed.length} subtitle cues from ${file.name}.`, 'accent');
    } catch {
      notify('Could not read subtitle file.', 'error');
    }
  };

  const handleStageDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const v = videoRef.current;
    if (!v || useShieldEmbed) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const isLeft = e.clientX - rect.left < rect.width / 2;
    const delta = isLeft ? -10 : 10;
    v.currentTime = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + delta));
    setSeekHud(isLeft ? '<< 10s' : '10s >>');
    if (seekHudTimerRef.current) window.clearTimeout(seekHudTimerRef.current);
    seekHudTimerRef.current = window.setTimeout(() => setSeekHud(null), 900);
  };

  useEffect(() => {
    if (!resolved || useShieldEmbed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const v = videoRef.current;
      if (!v) return;
      if (e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (v.paused) void v.play();
        else v.pause();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        v.currentTime = Math.min(v.duration || Infinity, v.currentTime + 10);
        setSeekHud('+10s');
        if (seekHudTimerRef.current) window.clearTimeout(seekHudTimerRef.current);
        seekHudTimerRef.current = window.setTimeout(() => setSeekHud(null), 900);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        v.currentTime = Math.max(0, v.currentTime - 10);
        setSeekHud('-10s');
        if (seekHudTimerRef.current) window.clearTimeout(seekHudTimerRef.current);
        seekHudTimerRef.current = window.setTimeout(() => setSeekHud(null), 900);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [resolved, useShieldEmbed]);

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const v = videoRef.current;
    if (!v || useShieldEmbed || Math.abs(e.deltaY) < 1) return;
    const next = Math.max(0, Math.min(1, Math.round((v.volume + (e.deltaY < 0 ? 0.05 : -0.05)) * 100) / 100));
    v.muted = next === 0;
    v.volume = next;
    setSeekHud(`Volume ${Math.round(next * 100)}%`);
    if (seekHudTimerRef.current) window.clearTimeout(seekHudTimerRef.current);
    seekHudTimerRef.current = window.setTimeout(() => setSeekHud(null), 900);
  };

  const lockMobileLandscape = useCallback(async (lock: boolean) => {
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (type: string) => Promise<void>;
        unlock?: () => void;
      };
      if (lock && typeof window !== 'undefined' && window.innerWidth < 1024) {
        await orientation?.lock?.('landscape');
      } else if (!lock) {
        orientation?.unlock?.();
      }
    } catch {
      // Orientation lock unsupported in desktop or non-fullscreen context
    }
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const active = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      setIsNativeFullscreen(active);
      void lockMobileLandscape(active);
      if (!active) setIsCssFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, [lockMobileLandscape]);

  const handleToggleFullscreen = async () => {
    const el = stageRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
    const vid = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!el) return;
    if (isCssFullscreen) {
      setIsCssFullscreen(false);
      void lockMobileLandscape(false);
      return;
    }
    try {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitExitFullscreen?: () => Promise<void>;
      };
      if (document.fullscreenElement || doc.webkitFullscreenElement) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else await doc.webkitExitFullscreen?.();
        void lockMobileLandscape(false);
      } else if (!useShieldEmbed && vid && typeof vid.webkitEnterFullscreen === 'function' && typeof el.requestFullscreen !== 'function') {
        vid.webkitEnterFullscreen();
      } else if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
        void lockMobileLandscape(true);
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
        void lockMobileLandscape(true);
      } else {
        setIsCssFullscreen(true);
        void lockMobileLandscape(true);
      }
    } catch {
      setIsCssFullscreen(true);
      void lockMobileLandscape(true);
    }
  };

  const handleShareStream = async () => {
    if (!resolved) return;
    try {
      await navigator.clipboard.writeText(`${resolved.title}\n${resolved.originalUrl}`);
      notify('Copied stream link to clipboard.', 'accent');
    } catch {
      notify('Unable to copy stream link.', 'error');
    }
  };

  const videoObjectClass =
    aspectMode === 'fill'
      ? 'w-full h-full object-cover'
      : aspectMode === '16:9'
        ? 'w-full aspect-video object-fill'
        : aspectMode === '4:3'
          ? 'h-full aspect-[4/3] mx-auto object-fill'
          : 'w-full h-full object-contain';

  // Automatic background audio continuity when switching apps or locking screen
  useEffect(() => {
    if (typeof document === 'undefined' || !backgroundContinuity) return;
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'hidden' || !resolved?.audioTrack) return;
      const vid = videoRef.current;
      const wasPlayingVideo = vid && !vid.paused && !vid.ended;
      if (wasPlayingVideo || useShieldEmbed) {
        const resumeSec = vid ? Math.floor(vid.currentTime || 0) : 0;
        if (vid && !vid.paused) vid.pause();
        playTrack(resolved.audioTrack, [resolved.audioTrack]);
        if (resumeSec > 1) {
          window.setTimeout(() => seekTo(resumeSec), 350);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [backgroundContinuity, playTrack, resolved, seekTo, useShieldEmbed]);

  return (
    <div className="space-y-6 pb-10">
      {/* Header + Built-in MICA Shield Browser Chrome */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-[var(--mica-accent)]" />
          <h1 className="font-display text-2xl font-bold text-[var(--mica-text)]">
            MICA Shield HD Browser
          </h1>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setActiveFeedTab('trending');
              setInput('');
              void searchYouTube('Trending Tamil 4K video songs', true);
            }}
            className="px-3 py-1.5 rounded-lg mica-surface text-xs font-medium text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
          >
            Home Feed
          </button>
          <button
            type="button"
            onClick={() => {
              if (resolved?.streamUrl) void resolveAndPlayUrl(resolved.streamUrl);
              else void searchYouTube('Trending Tamil 4K video songs', true);
            }}
            className="px-3 py-1.5 rounded-lg mica-surface text-xs font-medium text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
          >
            Reload
          </button>
        </div>
      </div>

      {/* Universal YouTube Search / Direct Stream URL Bar */}
      <form
        onSubmit={(e) => {
          const active = document.activeElement as HTMLElement | null;
          if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) active.blur();
          void handleSubmit(e);
        }}
        className="flex flex-col sm:flex-row gap-2.5"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--mica-text-muted)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            enterKeyHint="go"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Search Tamil videos or paste YouTube / Shorts / .m3u8 URL…"
            aria-label="YouTube search or stream URL"
            className="w-full pl-11 pr-10 py-3 rounded-xl mica-surface text-sm text-[var(--mica-text)] placeholder:text-[var(--mica-text-muted)] focus:outline-none focus:border-[var(--mica-accent)]"
          />
          {input ? (
            <button
              type="button"
              onClick={() => setInput('')}
              aria-label="Clear input"
              className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-lg text-[var(--mica-text-muted)] hover:text-[var(--mica-text)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : null}
        </div>
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-sm font-semibold hover:bg-[var(--mica-accent-hover)] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
          Search / Play
        </button>
        {platformAdapter.isDesktop ? (
          <button
            type="button"
            onClick={() => {
              const target =
                input.trim().startsWith('https://')
                  ? input.trim()
                  : resolved?.originalUrl?.startsWith('https://')
                    ? resolved.originalUrl
                    : 'https://www.youtube.com';
              if (stageRef.current) {
                const rect = stageRef.current.getBoundingClientRect();
                setDesktopShieldEmbedded(true);
                void platformAdapter
                  .invokeDesktop('shield_embed_open', {
                    targetUrl: target,
                    x: Math.round(rect.left),
                    y: Math.round(rect.top),
                    width: Math.round(rect.width),
                    height: Math.round(rect.height),
                  })
                  .then(() => notify('YouTube running inside MICA Shield.', 'accent'))
                  .catch(() =>
                    platformAdapter.invokeDesktop('shield_open_browser', { targetUrl: target })
                  );
              } else {
                void platformAdapter
                  .invokeDesktop('shield_open_browser', { targetUrl: target })
                  .then(() => notify('Opened Brave adblock-rust Shield Browser.', 'accent'))
                  .catch(() => notify('Unable to open Shield Browser.', 'error'));
              }
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl mica-surface border border-[var(--mica-accent)]/40 text-xs font-semibold text-[var(--mica-accent)] hover:bg-[var(--mica-accent-soft)] whitespace-nowrap shrink-0 cursor-pointer"
            title="Open inside MICA Shield (Brave adblock-rust)"
          >
            <Shield className="w-4 h-4" />
            Brave Shield
          </button>
        ) : null}
      </form>

      {/* Live YouTube Feed Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {YOUTUBE_FEED_TABS.map((tab) => {
          const active = activeFeedTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveFeedTab(tab.id);
                setInput('');
                void searchYouTube(tab.query, true);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'mica-selected-glass text-[var(--mica-accent)] font-semibold'
                  : 'mica-surface text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      ) : null}

      {/* Active MICA Liquid Glass Video Stage */}
      {resolved ? (
        <section className={isCssFullscreen || isNativeFullscreen ? '' : 'rounded-2xl mica-surface'}>
          <div
            ref={stageRef}
            onDoubleClick={handleStageDoubleClick}
            onWheel={handleStageWheel}
            style={
              isCssFullscreen && typeof window !== 'undefined' && window.innerHeight > window.innerWidth
                ? {
                    position: 'fixed',
                    top: '50%',
                    left: '50%',
                    width: '100dvh',
                    height: '100vw',
                    transform: 'translate(-50%, -50%) rotate(90deg)',
                    zIndex: 9999,
                  }
                : undefined
            }
            className={
              isCssFullscreen || isNativeFullscreen
                ? 'fixed inset-0 z-[9999] w-screen h-[100dvh] bg-black flex items-center justify-center overflow-hidden'
                : 'relative -mx-4 sm:mx-0 w-[calc(100%+2rem)] sm:w-full aspect-video min-h-[210px] bg-black overflow-hidden rounded-none sm:rounded-t-2xl flex items-center justify-center'
            }
          >
            {isCssFullscreen ? (
              <button
                type="button"
                onClick={() => void handleToggleFullscreen()}
                aria-label="Exit fullscreen"
                className="absolute top-4 right-4 z-50 px-3 py-1.5 rounded-full bg-black/75 border border-white/25 text-xs font-semibold text-white cursor-pointer"
              >
                Exit Fullscreen
              </button>
            ) : null}
            {useShieldEmbed && resolved.embedUrl ? (
              <iframe
                src={resolved.embedUrl}
                title={resolved.title}
                sandbox="allow-scripts allow-same-origin allow-presentation"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                className="absolute inset-0 w-full h-full border-0"
              />
            ) : (
              <>
                <video
                  ref={videoRef}
                  controls
                  playsInline
                  crossOrigin="anonymous"
                  onTimeUpdate={handleVideoTimeUpdate}
                  onError={handleVideoError}
                  style={{ transform: videoZoom > 1 ? `scale(${videoZoom})` : undefined }}
                  className={`${videoObjectClass} transition-transform duration-150`}
                />
                {seekHud ? (
                  <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 px-4 py-2 rounded-full bg-black/75 border border-white/20 text-white text-sm font-bold shadow-lg">
                    {seekHud}
                  </div>
                ) : null}
                {(activeCueText || activeSecondaryCueText) ? (
                  <div
                    style={{
                      fontSize: `${Math.round((15 * subtitleScale) / 100)}px`,
                      textShadow: '0 1px 3px rgba(0,0,0,0.95), 0 0 6px rgba(0,0,0,0.85)',
                    }}
                    className={`pointer-events-none absolute bottom-14 left-1/2 -translate-x-1/2 max-w-[88%] px-3.5 py-1.5 rounded-lg text-white font-semibold text-center leading-snug whitespace-pre-line ${
                      subtitleBgEnabled ? 'bg-black/75 shadow-lg' : 'bg-transparent'
                    }`}
                  >
                    {activeCueText ? <div>{activeCueText}</div> : null}
                    {activeSecondaryCueText ? (
                      <div className="text-[var(--mica-accent)] mt-0.5">{activeSecondaryCueText}</div>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>

          {/* Inline HD Quality Pills + MICA Video Control Strip */}
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['Auto HD', '2160p', '1080p', '720p'] as const).map((qLabel) => {
                const matchIdx = resolved.qualities?.findIndex((q) =>
                  qLabel === 'Auto HD' ? true : q.label.includes(qLabel.replace('p', ''))
                );
                const hasMatch = typeof matchIdx === 'number' && matchIdx >= 0;
                const active = !useShieldEmbed && hasMatch && selectedQualityIdx === matchIdx;
                return (
                  <button
                    key={qLabel}
                    type="button"
                    onClick={() => {
                      if (hasMatch) {
                        setUseShieldEmbed(false);
                        setSelectedQualityIdx(matchIdx);
                      } else if (resolved.embedUrl) {
                        setUseShieldEmbed(true);
                      }
                    }}
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                      active || (qLabel === 'Auto HD' && useShieldEmbed)
                        ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                        : 'bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                    }`}
                  >
                    {qLabel}
                  </button>
                );
              })}
              {resolved.audioTrack ? (
                <button
                  type="button"
                  onClick={() => {
                    if (videoRef.current) videoRef.current.pause();
                    if (resolved.audioTrack) {
                      playTrack(resolved.audioTrack, [resolved.audioTrack]);
                      notify('Playing in MICA Audio Dock.', 'accent');
                    }
                  }}
                  className="px-3 py-1 rounded-full text-[11px] font-semibold bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
                >
                  Audio Only
                </button>
              ) : null}
              {!useShieldEmbed ? (
                <button
                  type="button"
                  onClick={() => {
                    const vid = videoRef.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null;
                    if (vid && typeof vid.requestPictureInPicture === 'function') {
                      void vid.requestPictureInPicture().catch(() => {});
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-semibold bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
                >
                  <PictureInPicture2 className="w-3 h-3" />
                  PiP
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setBackgroundContinuity((v) => {
                    const next = !v;
                    try {
                      localStorage.setItem('mica:shield-bg-play', String(next));
                    } catch {
                      // ignore
                    }
                    return next;
                  });
                }}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                  backgroundContinuity
                    ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)] border border-[var(--mica-accent)]/40'
                    : 'bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-[var(--mica-text-muted)]'
                }`}
              >
                Background Play {backgroundContinuity ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => void handleToggleFullscreen()}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-semibold bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-[var(--mica-text)] hover:border-[var(--mica-accent)] cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" />
                Fullscreen
              </button>
            </div>
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="min-w-0 space-y-0.5">
                <h2 className="font-display text-base sm:text-lg font-semibold text-[var(--mica-text)] truncate">
                  {resolved.title}
                </h2>
                <div className="text-xs text-[var(--mica-text-secondary)] truncate">
                  {resolved.author} · {useShieldEmbed ? 'MICA Shield HD' : resolved.providerLabel}
                  {subtitleName && subtitlesEnabled ? ` · CC: ${subtitleName}` : ''}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {/* Background Audio handoff */}
                {resolved.audioTrack ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (videoRef.current) videoRef.current.pause();
                      if (resolved.audioTrack) {
                        playTrack(resolved.audioTrack, [resolved.audioTrack]);
                        notify('Playing in Background Audio Dock.', 'accent');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] whitespace-nowrap cursor-pointer"
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    Listen in MICA Audio
                  </button>
                ) : null}

                {/* HD Quality / Shield Engine Toggle (MicaHdIcon) */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setQualityMenuOpen((v) => !v);
                      setCcPanelOpen(false);
                    }}
                    title="Stream Engine & HD Quality"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--mica-border-strong)] text-xs font-medium text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] whitespace-nowrap cursor-pointer"
                  >
                    <MicaHdIcon className="w-4 h-4 text-[var(--mica-accent)]" />
                    {useShieldEmbed
                      ? 'Shield Embed'
                      : resolved.qualities?.[selectedQualityIdx]?.label || 'Direct HD'}
                  </button>
                  {qualityMenuOpen ? (
                    <div className="absolute right-0 mt-1.5 z-50 w-52 rounded-xl mica-surface-elevated p-2 space-y-1 shadow-2xl border border-[var(--mica-border-strong)]">
                      <div className="px-2 py-1 text-[11px] font-medium text-[var(--mica-text-muted)]">
                        Playback Engine
                      </div>
                      {resolved.qualities && resolved.qualities.length > 0
                        ? resolved.qualities.map((q, idx) => (
                            <button
                              key={`${q.label}-${idx}`}
                              type="button"
                              onClick={() => {
                                setUseShieldEmbed(false);
                                setSelectedQualityIdx(idx);
                                setQualityMenuOpen(false);
                              }}
                              className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                                !useShieldEmbed && selectedQualityIdx === idx
                                  ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)] font-semibold'
                                  : 'text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)]'
                              }`}
                            >
                              Direct Stream · {q.label}
                            </button>
                          ))
                        : !useShieldEmbed && (
                            <div className="px-2.5 py-1.5 text-xs text-[var(--mica-accent)]">
                              Direct Stream Active
                            </div>
                          )}
                      {resolved.embedUrl ? (
                        <button
                          type="button"
                          onClick={() => {
                            setUseShieldEmbed(true);
                            setQualityMenuOpen(false);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                            useShieldEmbed
                              ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)] font-semibold'
                              : 'text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)]'
                          }`}
                        >
                          MICA Shield HD (No-Cookie)
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {/* Subtitles / CC (MicaCcIcon) */}
                {!useShieldEmbed ? (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setCcPanelOpen((v) => !v);
                        setQualityMenuOpen(false);
                      }}
                      title="Subtitles (.srt / .vtt)"
                      className={`w-9 h-9 flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                        subtitleCues.length > 0 && subtitlesEnabled
                          ? 'border-[var(--mica-accent)] text-[var(--mica-accent)] bg-[var(--mica-accent-soft)]'
                          : 'border-[var(--mica-border-strong)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                      }`}
                    >
                      <MicaCcIcon className="w-4 h-4" />
                    </button>
                    {ccPanelOpen ? (
                      <div className="absolute right-0 mt-1.5 z-30 w-72 rounded-xl mica-surface-elevated p-3.5 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[var(--mica-text)]">
                            Subtitles &amp; Style
                          </span>
                          {subtitleCues.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => setSubtitlesEnabled((v) => !v)}
                              className="text-[11px] text-[var(--mica-accent)] font-medium cursor-pointer"
                            >
                              {subtitlesEnabled ? 'Hide CC' : 'Show CC'}
                            </button>
                          ) : null}
                        </div>
                        <input
                          ref={subtitleFileInputRef}
                          type="file"
                          accept=".srt,.vtt,text/vtt,text/plain"
                          onChange={(e) => void handleSubtitleFile(e)}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => subtitleFileInputRef.current?.click()}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Load .SRT / .VTT File
                        </button>

                        {/* Scale 50% - 300% + Background toggle */}
                        <div className="space-y-1.5 pt-1 border-t border-[var(--mica-border)]">
                          <div className="flex items-center justify-between text-[11px] text-[var(--mica-text-secondary)]">
                            <span>Subtitle Size</span>
                            <span className="font-tabular font-semibold text-[var(--mica-text)]">
                              {subtitleScale}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={50}
                            max={300}
                            step={10}
                            value={subtitleScale}
                            onChange={(e) => {
                              const next = Number(e.target.value);
                              setSubtitleScale(next);
                              try {
                                localStorage.setItem('mica:subtitle_scale', String(next));
                              } catch {
                                // ignore
                              }
                            }}
                            className="w-full accent-[var(--mica-accent)] cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() => setSubtitleBgEnabled((v) => !v)}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-[var(--mica-border)] text-[11px] text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
                          >
                            <span>Subtitle Backdrop</span>
                            <span className="text-[var(--mica-accent)] font-medium">
                              {subtitleBgEnabled ? 'On' : 'Outline Only'}
                            </span>
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Video Zoom (1x / 1.25x / 1.5x / 2x) */}
                {!useShieldEmbed ? (
                  <button
                    type="button"
                    onClick={() =>
                      setVideoZoom((z) => (z === 1 ? 1.25 : z === 1.25 ? 1.5 : z === 1.5 ? 2 : 1))
                    }
                    title={`Video Zoom (${videoZoom}x)`}
                    className={`w-9 h-9 flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                      videoZoom > 1
                        ? 'border-[var(--mica-accent)] text-[var(--mica-accent)] bg-[var(--mica-accent-soft)]'
                        : 'border-[var(--mica-border-strong)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                    }`}
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                ) : null}

                {/* Desktop Floating Ad-Blocked PiP Window */}
                {platformAdapter.isDesktop && resolved.embedUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      void platformAdapter.invokeDesktop('open_shield_pip_window', {
                        targetUrl: resolved.embedUrl || resolved.originalUrl,
                      })
                    }
                    title="Open Floating Desktop Shield PiP"
                    className="w-9 h-9 flex items-center justify-center rounded-xl border border-[var(--mica-border-strong)] text-[var(--mica-accent)] hover:bg-[var(--mica-accent-soft)] cursor-pointer"
                  >
                    <Shield className="w-4 h-4" />
                  </button>
                ) : null}

                {/* Picture-in-Picture */}
                {!useShieldEmbed ? (
                  <button
                    type="button"
                    onClick={() => void handlePictureInPicture()}
                    title="Picture-in-Picture (Brave / Chromium)"
                    aria-label="Picture in picture"
                    className="w-9 h-9 flex items-center justify-center rounded-xl border border-[var(--mica-border-strong)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>
                ) : null}

                {/* Remote Cast (MicaCastIcon) */}
                <button
                  type="button"
                  onClick={() => void handleRemoteCast()}
                  title="Cast to TV / Remote Playback"
                  aria-label="Cast video"
                  className="w-9 h-9 flex items-center justify-center rounded-xl border border-[var(--mica-border-strong)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
                >
                  <MicaCastIcon className="w-4 h-4" />
                </button>

                {/* Share (MicaShareIcon) */}
                <button
                  type="button"
                  onClick={() => void handleShareStream()}
                  title="Copy stream link"
                  aria-label="Share stream"
                  className="w-9 h-9 flex items-center justify-center rounded-xl border border-[var(--mica-border-strong)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
                >
                  <MicaShareIcon className="w-4 h-4" />
                </button>

                {/* Direct Save (MicaDownloadIcon) for non-HLS direct video */}
                {!useShieldEmbed && resolved.kind === 'direct-video' && activeVideoSrc ? (
                  <a
                    href={activeVideoSrc}
                    download={`${resolved.title}.mp4`}
                    title="Save direct video stream"
                    aria-label="Download stream"
                    className="w-9 h-9 flex items-center justify-center rounded-xl border border-[var(--mica-border-strong)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]"
                  >
                    <MicaDownloadIcon className="w-4 h-4" />
                  </a>
                ) : null}

                {/* Fullscreen */}
                <button
                  type="button"
                  onClick={() => void handleToggleFullscreen()}
                  title="Fullscreen stage"
                  aria-label="Toggle fullscreen"
                  className="w-9 h-9 flex items-center justify-center rounded-xl border border-[var(--mica-border-strong)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Direct Stream Precision Controls: Speed, Aspect Ratio & A-B Loop */}
            {!useShieldEmbed ? (
              <div className="pt-3 border-t border-[var(--mica-border)] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[var(--mica-text-muted)]">Speed</span>
                  <div className="inline-flex items-center gap-1">
                    {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setVideoSpeed(s)}
                        className={`px-2 py-1 rounded-lg font-tabular transition-colors cursor-pointer ${
                          videoSpeed === s
                            ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] font-semibold'
                            : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                        }`}
                      >
                        {s}×
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[var(--mica-text-muted)]">Aspect</span>
                  {(['fit', 'fill', '16:9', '4:3'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setAspectMode(mode)}
                      className={`px-2 py-1 rounded-lg uppercase text-[11px] transition-colors cursor-pointer ${
                        aspectMode === mode
                          ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)] font-semibold'
                          : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <Repeat className="w-3.5 h-3.5 text-[var(--mica-text-muted)]" />
                  <button
                    type="button"
                    onClick={() => {
                      const t = videoRef.current?.currentTime ?? 0;
                      setLoopA(t);
                      notify(`Loop point A set at ${formatDuration(t)}.`);
                    }}
                    className={`px-2 py-1 rounded-lg font-tabular border cursor-pointer ${
                      loopA !== null
                        ? 'border-[var(--mica-accent)] text-[var(--mica-accent)]'
                        : 'border-[var(--mica-border)] text-[var(--mica-text-secondary)]'
                    }`}
                  >
                    A {loopA !== null ? formatDuration(loopA) : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const t = videoRef.current?.currentTime ?? 0;
                      setLoopB(t);
                      notify(`Loop point B set at ${formatDuration(t)}.`);
                    }}
                    className={`px-2 py-1 rounded-lg font-tabular border cursor-pointer ${
                      loopB !== null
                        ? 'border-[var(--mica-accent)] text-[var(--mica-accent)]'
                        : 'border-[var(--mica-border)] text-[var(--mica-text-secondary)]'
                    }`}
                  >
                    B {loopB !== null ? formatDuration(loopB) : ''}
                  </button>
                  {loopA !== null || loopB !== null ? (
                    <button
                      type="button"
                      onClick={() => {
                        setLoopA(null);
                        setLoopB(null);
                      }}
                      className="text-[var(--mica-text-muted)] hover:text-rose-400 px-1.5 cursor-pointer"
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* YouTube Video Feed / Search Results Grid */}
      {feedLoading ? (
        <section className="space-y-3">
          <div className="text-xs text-[var(--mica-text-secondary)] flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--mica-accent)]" />
            Loading YouTube Shield feed…
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div
                key={n}
                className="rounded-2xl mica-surface overflow-hidden animate-pulse"
              >
                <div className="aspect-video bg-[var(--mica-surface-hover)]" />
                <div className="p-3 space-y-2">
                  <div className="h-3.5 rounded bg-[var(--mica-surface-hover)] w-5/6" />
                  <div className="h-3 rounded bg-[var(--mica-surface-hover)] w-1/2" />
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : ytResults.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[var(--mica-text)]">
              YouTube Videos
            </h2>
            <span className="text-xs text-[var(--mica-text-muted)] font-tabular">
              {ytResults.length} videos
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {ytResults.map((vid) => (
              <button
                key={vid.videoId}
                type="button"
                onClick={() => {
                  void resolveAndPlayUrl(vid.watchUrl);
                  stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
                className="group text-left rounded-2xl mica-surface overflow-hidden hover:border-[var(--mica-border-strong)] transition-all cursor-pointer"
              >
                <div className="relative aspect-video bg-black overflow-hidden">
                  <img
                    src={vid.thumbnailUrl}
                    alt={vid.title}
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                  {vid.durationSec > 0 ? (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white font-tabular text-[11px]">
                      {formatDuration(vid.durationSec)}
                    </span>
                  ) : null}
                </div>
                <div className="p-3 space-y-1">
                  <div className="text-sm font-medium text-[var(--mica-text)] line-clamp-2 leading-snug">
                    {vid.title}
                  </div>
                  <div className="text-xs text-[var(--mica-text-secondary)] truncate">
                    {vid.author}
                    {vid.viewsText ? ` · ${vid.viewsText}` : ''}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Recent Network Streams */}
      {recentStreams.length > 0 ? (
        <div className="rounded-2xl mica-surface p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 font-display text-sm font-semibold text-[var(--mica-text)]">
              <Clock className="w-4 h-4 text-[var(--mica-accent)]" />
              Recent Network Streams
            </span>
            <span className="font-tabular text-xs text-[var(--mica-text-muted)]">
              {recentStreams.length}
            </span>
          </div>

          {recentStreams.length === 0 ? (
            <p className="text-xs text-[var(--mica-text-muted)] py-8 text-center">
              No recent streams yet.
            </p>
          ) : (
            <div className="divide-y divide-[var(--mica-border)]">
              {recentStreams.map((item) => (
                <div key={item.url} className="py-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setInput(item.url);
                      void resolveAndPlayUrl(item.url);
                    }}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="text-xs font-medium text-[var(--mica-text)] truncate">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-[var(--mica-text-muted)] truncate">
                      {item.providerLabel} · {item.url}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeRecentStream(item.url)}
                    aria-label={`Remove ${item.title}`}
                    className="w-7 h-7 flex items-center justify-center rounded-lg text-[var(--mica-text-muted)] hover:text-rose-400 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
