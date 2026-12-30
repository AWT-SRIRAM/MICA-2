export interface YouTubeIframeCallbacks {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onPlayStateChange: (playing: boolean) => void;
  onBufferingChange: (buffering: boolean) => void;
  onEnded: () => void;
  onError: (code: number, message: string) => void;
}

interface YTPlayerInstance {
  loadVideoById: (args: { videoId: string; startSeconds?: number } | string, startSeconds?: number) => void;
  cueVideoById: (args: { videoId: string; startSeconds?: number } | string, startSeconds?: number) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume0to100: number) => void;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy: () => void;
}

interface YTGlobal {
  Player: new (
    element: HTMLElement,
    options: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (event: { data: number }) => void;
        onError?: (event: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YT_IFRAME_API_SRC = 'https://www.youtube.com/iframe_api';

let ytApiPromise: Promise<YTGlobal> | null = null;

function loadYouTubeIframeApi(): Promise<YTGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API requires a browser environment.'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTGlobal>((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('YouTube IFrame API loaded without YT.Player.'));
    };

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${YT_IFRAME_API_SRC}"]`);
    if (!existing) {
      const script = document.createElement('script');
      script.src = YT_IFRAME_API_SRC;
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API.'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

function ytErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return 'Invalid YouTube video ID';
    case 5:
      return 'YouTube HTML5 player error';
    case 100:
      return 'YouTube video unavailable';
    case 101:
    case 150:
      return 'Embedding disabled by video owner';
    default:
      return `YouTube player error (${code})`;
  }
}

/**
 * Official YouTube IFrame Player API controller (no bot-check workarounds).
 * Always mounted visibly inside the Now Playing artwork container (>= 200x200px)
 * per YouTube API Terms of Service.
 */
export class YouTubeIframeEngine {
  private callbacks: YouTubeIframeCallbacks;
  private player: YTPlayerInstance | null = null;
  private container: HTMLElement | null = null;
  private ready = false;
  private pendingLoad: { videoId: string; autoPlay: boolean; startSec: number } | null = null;
  private pollTimer: number | null = null;
  private volume0to1 = 0.85;
  private muted = false;
  private playbackRate = 1.0;

  constructor(callbacks: YouTubeIframeCallbacks) {
    this.callbacks = callbacks;
  }

  public attach(container: HTMLElement | null): void {
    if (this.container === container) return;
    this.stopPolling();
    if (this.player) {
      try {
        this.player.destroy();
      } catch {
        // ignore
      }
      this.player = null;
      this.ready = false;
    }
    this.container = container;
    if (!container) return;

    const mountTarget = document.createElement('div');
    mountTarget.style.width = '100%';
    mountTarget.style.height = '100%';
    mountTarget.style.minWidth = '200px';
    mountTarget.style.minHeight = '200px';
    container.innerHTML = '';
    container.appendChild(mountTarget);

    void loadYouTubeIframeApi()
      .then((YT) => {
        if (this.container !== container) return;
        this.player = new YT.Player(mountTarget, {
          width: '100%',
          height: '100%',
          videoId: this.pendingLoad?.videoId,
          playerVars: {
            autoplay: this.pendingLoad?.autoPlay ? 1 : 0,
            controls: 1,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            origin: typeof window !== 'undefined' ? window.location.origin : '',
          },
          events: {
            onReady: () => {
              this.ready = true;
              this.applyVolumeState();
              try {
                this.player?.setPlaybackRate(this.playbackRate);
              } catch {
                // ignore unsupported rate
              }
              if (this.pendingLoad) {
                const { videoId, autoPlay, startSec } = this.pendingLoad;
                this.pendingLoad = null;
                this.loadVideoById(videoId, autoPlay, startSec);
              }
            },
            onStateChange: (event) => {
              const s = event.data;
              if (s === YT.PlayerState.PLAYING) {
                this.callbacks.onBufferingChange(false);
                this.callbacks.onPlayStateChange(true);
                this.startPolling();
              } else if (s === YT.PlayerState.PAUSED) {
                this.callbacks.onBufferingChange(false);
                this.callbacks.onPlayStateChange(false);
                this.stopPolling();
              } else if (s === YT.PlayerState.BUFFERING) {
                this.callbacks.onBufferingChange(true);
              } else if (s === YT.PlayerState.ENDED) {
                this.stopPolling();
                this.callbacks.onPlayStateChange(false);
                this.callbacks.onEnded();
              }
            },
            onError: (event) => {
              this.stopPolling();
              this.callbacks.onBufferingChange(false);
              this.callbacks.onPlayStateChange(false);
              this.callbacks.onError(event.data, ytErrorMessage(event.data));
            },
          },
        });
      })
      .catch((err) => {
        this.callbacks.onError(-1, err instanceof Error ? err.message : 'Failed to load YouTube player');
      });
  }

  public loadVideoById(videoId: string, autoPlay = true, startSec = 0): void {
    if (!videoId) return;
    if (!this.player || !this.ready) {
      this.pendingLoad = { videoId, autoPlay, startSec };
      return;
    }
    this.callbacks.onBufferingChange(true);
    try {
      if (autoPlay) {
        this.player.loadVideoById({ videoId, startSeconds: Math.max(0, startSec) });
      } else {
        this.player.cueVideoById({ videoId, startSeconds: Math.max(0, startSec) });
      }
      this.applyVolumeState();
    } catch {
      this.callbacks.onError(-1, 'Unable to load YouTube video');
    }
  }

  public play(): void {
    if (this.player && this.ready) {
      try {
        this.player.playVideo();
      } catch {
        // ignore
      }
    }
  }

  public pause(): void {
    this.stopPolling();
    if (this.player && this.ready) {
      try {
        this.player.pauseVideo();
      } catch {
        // ignore
      }
    }
  }

  public stop(): void {
    this.stopPolling();
    this.pendingLoad = null;
    if (this.player && this.ready) {
      try {
        this.player.stopVideo();
      } catch {
        // ignore
      }
    }
  }

  public seek(seconds: number): void {
    if (this.player && this.ready && Number.isFinite(seconds)) {
      try {
        this.player.seekTo(Math.max(0, seconds), true);
      } catch {
        // ignore
      }
    }
  }

  public setVolume(vol0to1: number): void {
    this.volume0to1 = Math.max(0, Math.min(1, vol0to1));
    this.applyVolumeState();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyVolumeState();
  }

  public setPlaybackRate(rate: number): void {
    this.playbackRate = Math.max(0.5, Math.min(2.0, rate));
    if (this.player && this.ready) {
      try {
        this.player.setPlaybackRate(this.playbackRate);
      } catch {
        // ignore
      }
    }
  }

  public getCurrentTime(): number {
    if (!this.player || !this.ready) return 0;
    try {
      const t = this.player.getCurrentTime();
      return Number.isFinite(t) ? t : 0;
    } catch {
      return 0;
    }
  }

  public getDuration(): number {
    if (!this.player || !this.ready) return 0;
    try {
      const d = this.player.getDuration();
      return Number.isFinite(d) ? d : 0;
    } catch {
      return 0;
    }
  }

  private applyVolumeState(): void {
    if (!this.player || !this.ready) return;
    try {
      if (this.muted || this.volume0to1 <= 0) {
        this.player.mute();
      } else {
        this.player.unMute();
        this.player.setVolume(Math.round(this.volume0to1 * 100));
      }
    } catch {
      // ignore
    }
  }

  private startPolling(): void {
    if (this.pollTimer !== null || typeof window === 'undefined') return;
    this.pollTimer = window.setInterval(() => {
      const cur = this.getCurrentTime();
      const dur = this.getDuration();
      this.callbacks.onTimeUpdate(cur, dur);
    }, 250);
  }

  private stopPolling(): void {
    if (this.pollTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  public destroy(): void {
    this.stopPolling();
    this.pendingLoad = null;
    if (this.player) {
      try {
        this.player.destroy();
      } catch {
        // ignore
      }
      this.player = null;
      this.ready = false;
    }
    this.container = null;
  }
}
