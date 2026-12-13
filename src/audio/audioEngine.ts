import Hls from 'hls.js';
import type { Track } from '../shared/types';

export interface AudioEngineCallbacks {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onPlayStateChange: (playing: boolean) => void;
  onBufferingChange: (buffering: boolean) => void;
  onEnded: () => void;
  onError: (message: string) => void;
  onAutoplayBlocked?: () => void;
  onMediaSessionNext: () => void;
  onMediaSessionPrev: () => void;
}

/**
 * Pure Native HTML5 <audio> + hls.js Engine (Zero WebAudio EQ graph)
 * Engineered for background lockscreen playback across Chrome, Brave,
 * Samsung Internet, Firefox, Edge, Safari, and desktop browsers.
 */
export class MicaAudioEngine {
  private audio: HTMLAudioElement;
  private preloadAudio: HTMLAudioElement;
  private hls: Hls | null = null;
  private callbacks: AudioEngineCallbacks;
  private currentVolume = 0.85;
  private isMuted = false;

  constructor(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
    this.audio = new Audio();
    this.audio.setAttribute('playsinline', '');
    this.audio.preload = 'metadata';

    this.preloadAudio = new Audio();
    this.preloadAudio.preload = 'metadata';

    this.bindAudioEvents();
    this.bindMediaSessionHandlers();
  }

  private bindAudioEvents(): void {
    this.audio.addEventListener('timeupdate', () => {
      this.callbacks.onBufferingChange(false);
      const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
      this.callbacks.onTimeUpdate(this.audio.currentTime || 0, duration);
      this.updatePositionState();
    });

    this.audio.addEventListener('loadedmetadata', () => {
      const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
      this.callbacks.onTimeUpdate(this.audio.currentTime || 0, duration);
      this.updatePositionState();
    });

    this.audio.addEventListener('playing', () => {
      this.callbacks.onBufferingChange(false);
      this.callbacks.onPlayStateChange(true);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
    });

    this.audio.addEventListener('pause', () => {
      this.callbacks.onPlayStateChange(false);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'paused';
      }
    });

    this.audio.addEventListener('waiting', () => {
      this.callbacks.onBufferingChange(true);
    });

    this.audio.addEventListener('canplay', () => {
      this.callbacks.onBufferingChange(false);
    });

    this.audio.addEventListener('ended', () => {
      this.callbacks.onEnded();
    });

    this.audio.addEventListener('error', () => {
      this.callbacks.onBufferingChange(false);
      this.callbacks.onPlayStateChange(false);
      this.callbacks.onError('Stream could not be decoded. Try another station or track.');
    });
  }

  private bindMediaSessionHandlers(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', () => void this.play());
      navigator.mediaSession.setActionHandler('pause', () => this.pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => this.callbacks.onMediaSessionPrev());
      navigator.mediaSession.setActionHandler('nexttrack', () => this.callbacks.onMediaSessionNext());
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') this.seek(details.seekTime);
      });
    } catch {
      // Unsupported browser action
    }
  }

  public updateMediaSessionMetadata(track: Track): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      const absoluteArt = track.artworkUrl
        ? new URL(track.artworkUrl, window.location.origin).toString()
        : undefined;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album,
        artwork: absoluteArt
          ? [
              { src: absoluteArt, sizes: '256x256', type: 'image/jpeg' },
              { src: absoluteArt, sizes: '512x512', type: 'image/jpeg' },
            ]
          : [],
      });
    } catch {
      // Ignore MediaMetadata errors
    }
  }

  private updatePositionState(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!('setPositionState' in navigator.mediaSession)) return;
    const duration = this.audio.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: this.audio.playbackRate || 1,
        position: Math.min(this.audio.currentTime || 0, duration),
      });
    } catch {
      // Ignore transient mismatch
    }
  }

  public async loadTrack(track: Track, autoPlay = true, startSec = 0): Promise<void> {
    this.callbacks.onBufferingChange(true);
    this.updateMediaSessionMetadata(track);

    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }

    const src = track.streamUrl;
    const isHlsStream = Boolean(track.isHls || src.includes('.m3u8'));

    if (isHlsStream && Hls.isSupported()) {
      let triedProxyFallback = false;
      let resolved = false;
      let resolveManifest: () => void = () => {};
      const manifestReady = new Promise<void>((resolve) => {
        resolveManifest = () => {
          if (!resolved) {
            resolved = true;
            resolve();
          }
        };
        setTimeout(resolveManifest, 2500);
      });

      const attachHls = (hlsSrc: string) => {
        if (this.hls) this.hls.destroy();
        this.hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          backBufferLength: 30,
          liveSyncDurationCount: 2,
          liveMaxLatencyDurationCount: 5,
        });
        this.hls.once(Hls.Events.MANIFEST_PARSED, () => {
          resolveManifest();
        });
        this.hls.on(Hls.Events.FRAG_BUFFERED, () => {
          this.callbacks.onBufferingChange(false);
        });
        this.hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !triedProxyFallback && hlsSrc.startsWith('https://')) {
            triedProxyFallback = true;
            attachHls(`/api/music/stream?url=${encodeURIComponent(hlsSrc)}`);
            return;
          }
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            this.hls?.startLoad();
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            this.hls?.recoverMediaError();
          }
        });
        this.hls.loadSource(hlsSrc);
        this.hls.attachMedia(this.audio);
      };

      attachHls(src);
      await manifestReady;
    } else {
      this.audio.src = src;
      this.audio.load();
    }

    if (startSec > 0) {
      this.audio.currentTime = startSec;
    }

    if (autoPlay) {
      await this.play();
    } else {
      this.callbacks.onBufferingChange(false);
    }
  }

  public preloadNextTrack(track: Track | null): void {
    if (!track || !track.streamUrl || track.isHls || track.isLive) return;
    try {
      const abs = new URL(track.streamUrl, window.location.origin).toString();
      if (this.preloadAudio.src !== abs) {
        this.preloadAudio.src = track.streamUrl;
      }
    } catch {
      // ignore invalid URL
    }
  }

  public async play(): Promise<void> {
    try {
      await this.audio.play();
    } catch (err) {
      this.callbacks.onBufferingChange(false);
      this.callbacks.onPlayStateChange(false);
      if ((err as { name?: string })?.name === 'NotAllowedError') {
        this.callbacks.onAutoplayBlocked?.();
      }
    }
  }

  public pause(): void {
    this.audio.pause();
  }

  public seek(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds < 0) return;
    const max = Number.isFinite(this.audio.duration) ? this.audio.duration : seconds;
    this.audio.currentTime = Math.min(seconds, max);
  }

  public getCurrentTime(): number {
    return this.audio.currentTime || 0;
  }

  public setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    this.currentVolume = clamped;
    this.audio.volume = this.isMuted ? 0 : clamped;
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    this.setVolume(this.currentVolume);
  }

  public setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.5, Math.min(2.0, rate));
    this.audio.playbackRate = clamped;
    this.updatePositionState();
  }

  public destroy(): void {
    this.audio.pause();
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
  }
}
