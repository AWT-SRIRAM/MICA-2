import Hls from 'hls.js';
import { computeEffectiveEq, EQ_BANDS, type Track } from '../shared/types';

export interface AudioEngineCallbacks {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onPlayStateChange: (playing: boolean) => void;
  onBufferingChange: (buffering: boolean) => void;
  onEnded: () => void;
  onError: (message: string) => void;
  onMediaSessionNext: () => void;
  onMediaSessionPrev: () => void;
}

export class MicaAudioEngine {
  private audio: HTMLAudioElement;
  private preloadAudio: HTMLAudioElement;
  private hls: Hls | null = null;
  private ctx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private preampGain: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private masterGain: GainNode | null = null;
  private callbacks: AudioEngineCallbacks;
  private currentBaseEqGains: number[] = EQ_BANDS.map(() => 0);
  private currentBassBoostPercent = 0;
  private currentVolume = 0.85;
  private isMuted = false;

  constructor(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
    this.audio = new Audio();
    this.audio.crossOrigin = 'anonymous';
    this.audio.preload = 'auto';

    // Secondary audio element used for gapless next-track pre-buffering
    this.preloadAudio = new Audio();
    this.preloadAudio.crossOrigin = 'anonymous';
    this.preloadAudio.preload = 'metadata';

    this.bindAudioEvents();
    this.bindMediaSessionHandlers();
  }

  private bindAudioEvents(): void {
    this.audio.addEventListener('timeupdate', () => {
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
      this.callbacks.onError('Stream could not be decoded. Try another source or search result.');
    });
  }

  private bindMediaSessionHandlers(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', () => {
        void this.play();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        this.pause();
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        this.callbacks.onMediaSessionPrev();
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        this.callbacks.onMediaSessionNext();
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          this.seek(details.seekTime);
        }
      });
    } catch {
      // Some browsers restrict specific MediaSession actions
    }
  }

  private ensureWebAudioGraph(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.sourceNode = this.ctx.createMediaElementSource(this.audio);

      const { effectiveGains, preampDb } = computeEffectiveEq(
        this.currentBaseEqGains,
        this.currentBassBoostPercent
      );

      // Automatic anti-clipping preamp attenuation (matches MICA Android AudioEffects.kt)
      this.preampGain = this.ctx.createGain();
      this.preampGain.gain.value = Math.pow(10, preampDb / 20);

      // 10-Band Graphic Equalizer (32Hz -> 16kHz)
      this.eqFilters = EQ_BANDS.map((freq, index) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.type =
          index === 0 ? 'lowshelf' : index === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.4;
        filter.gain.value = effectiveGains[index] ?? 0;
        return filter;
      });

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.isMuted ? 0 : this.currentVolume;

      // Wire signal chain: source -> preampGain -> 10 EQ bands -> masterGain -> destination
      let prevNode: AudioNode = this.sourceNode;
      prevNode.connect(this.preampGain);
      prevNode = this.preampGain;
      for (const band of this.eqFilters) {
        prevNode.connect(band);
        prevNode = band;
      }
      prevNode.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    } catch {
      // Fallback to direct HTML5 element audio if Web Audio init fails
      this.ctx = null;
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
      // Ignore MediaMetadata errors on unsupported browsers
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
      // Ignore transient position mismatch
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
      this.hls = new Hls({ enableWorker: true });
      this.hls.loadSource(src);
      this.hls.attachMedia(this.audio);
      await new Promise<void>((resolve) => {
        this.hls?.once(Hls.Events.MANIFEST_PARSED, () => resolve());
        setTimeout(resolve, 1500);
      });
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
    if (!track || !track.streamUrl || track.isHls) return;
    if (this.preloadAudio.src !== new URL(track.streamUrl, window.location.origin).toString()) {
      this.preloadAudio.src = track.streamUrl;
    }
  }

  public async play(): Promise<void> {
    this.ensureWebAudioGraph();
    try {
      await this.audio.play();
    } catch {
      this.callbacks.onBufferingChange(false);
      this.callbacks.onPlayStateChange(false);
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
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.isMuted ? 0 : clamped, this.ctx.currentTime, 0.015);
      this.audio.volume = 1;
    } else {
      this.audio.volume = this.isMuted ? 0 : clamped;
    }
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

  public applyEqSettings(baseGains: number[], bassBoostPercent: number): void {
    this.currentBaseEqGains = baseGains.slice(0, EQ_BANDS.length);
    this.currentBassBoostPercent = Math.max(0, Math.min(100, bassBoostPercent));
    if (!this.ctx || this.eqFilters.length === 0) return;

    const { effectiveGains, preampDb } = computeEffectiveEq(
      this.currentBaseEqGains,
      this.currentBassBoostPercent
    );

    if (this.preampGain) {
      const linearPreamp = Math.pow(10, preampDb / 20);
      this.preampGain.gain.setTargetAtTime(linearPreamp, this.ctx.currentTime, 0.02);
    }

    this.eqFilters.forEach((filter, idx) => {
      filter.gain.setTargetAtTime(effectiveGains[idx] ?? 0, this.ctx!.currentTime, 0.02);
    });
  }

  public destroy(): void {
    this.audio.pause();
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
