import Hls from 'hls.js';
import type { Track } from '../shared/types';
import { platformAdapter, resolveGatewayUrl } from '../platform/adapter';

export interface AudioEngineCallbacks {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onPlayStateChange: (playing: boolean) => void;
  onBufferingChange: (buffering: boolean) => void;
  onEnded: () => void;
  onError: (message: string) => void;
  onAutoplayBlocked?: () => void;
  onAutoplayMutedChange?: (mutedForAutoplay: boolean) => void;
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
  private userGestureUnlocked = false;
  private autoplayMuted = false;
  private shouldBePlaying = false;
  private loadGen = 0;
  private activeTrack: Track | null = null;
  private unmuteCleanup: (() => void) | null = null;
  private visibilityCleanup: (() => void) | null = null;
  private audioCtx: AudioContext | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private preampNode: GainNode | null = null;
  private lowShelfNode: BiquadFilterNode | null = null;
  private mudCutNode: BiquadFilterNode | null = null;
  private highShelfNode: BiquadFilterNode | null = null;
  private limiterNode: DynamicsCompressorNode | null = null;
  private currentLoudnessDb: number | null = null;
  private crossfadeTimer: number | null = null;
  private deckBGainNode: GainNode | null = null;
  private deckBSource: MediaElementAudioSourceNode | null = null;
  private isCrossfading = false;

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
      if (this.activeTrack) this.updateMediaSessionMetadata(this.activeTrack);
      const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
      this.callbacks.onTimeUpdate(this.audio.currentTime || 0, duration);
      this.updatePositionState();
    });

    this.audio.addEventListener('playing', () => {
      if (this.activeTrack) this.updateMediaSessionMetadata(this.activeTrack);
      this.callbacks.onBufferingChange(false);
      this.callbacks.onPlayStateChange(true);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
      this.updatePositionState();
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

    this.audio.addEventListener('stalled', () => {
      if (this.shouldBePlaying && this.hls) {
        this.hls.startLoad();
      }
    });

    if (typeof document !== 'undefined') {
      const onVisibilityChange = () => {
        if (document.visibilityState === 'visible' && this.shouldBePlaying && this.audio.paused) {
          const p = this.audio.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', onVisibilityChange);
      this.visibilityCleanup = () => {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      };
    }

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
      navigator.mediaSession.setActionHandler('stop', () => {
        this.pause();
        this.seek(0);
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => this.callbacks.onMediaSessionPrev());
      navigator.mediaSession.setActionHandler('nexttrack', () => this.callbacks.onMediaSessionNext());
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        const offset = details.seekOffset ?? 10;
        this.seek(Math.max(0, (this.audio.currentTime || 0) - offset));
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        const offset = details.seekOffset ?? 10;
        this.seek((this.audio.currentTime || 0) + offset);
      });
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
        ? new URL(resolveGatewayUrl(track.artworkUrl), window.location.origin).toString()
        : undefined;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album || 'MICA',
        artwork: absoluteArt
          ? [
              { src: absoluteArt, sizes: '96x96' },
              { src: absoluteArt, sizes: '192x192' },
              { src: absoluteArt, sizes: '256x256' },
              { src: absoluteArt, sizes: '512x512' },
            ]
          : [],
      });
    } catch {
      // Ignore MediaMetadata errors
    }
    if (platformAdapter.isDesktop) {
      void platformAdapter
        .invokeDesktop('smtc_update_metadata', {
          title: track.title,
          artist: track.artist,
          album: track.album || 'MICA',
          isPlaying: this.shouldBePlaying,
        })
        .catch(() => {});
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

  public primeForDirectPlay(): void {
    this.userGestureUnlocked = true;
    this.clearAutoplayMute();
    if (this.audio.paused && this.audio.src) {
      const p = this.audio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  private clearAutoplayMute(): void {
    if (this.unmuteCleanup) {
      this.unmuteCleanup();
      this.unmuteCleanup = null;
    }
    this.autoplayMuted = false;
    this.audio.muted = this.isMuted;
    this.callbacks.onAutoplayMutedChange?.(false);
  }

  private attachOneShotUnmute(): void {
    if (typeof window === 'undefined') return;
    if (this.unmuteCleanup) {
      this.unmuteCleanup();
    }
    const handleUnmute = () => {
      this.userGestureUnlocked = true;
      this.clearAutoplayMute();
    };
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'touchstart', 'keydown'];
    events.forEach((evt) => window.addEventListener(evt, handleUnmute, { once: true, capture: true }));
    this.unmuteCleanup = () => {
      events.forEach((evt) => window.removeEventListener(evt, handleUnmute, { capture: true }));
    };
  }

  private async startPlaybackWithAutoplayFallback(): Promise<void> {
    try {
      this.ensureHeadroomLimiter();
      this.audio.muted = this.isMuted;
      await this.audio.play();
      if (this.autoplayMuted) {
        this.clearAutoplayMute();
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'NotAllowedError') {
        try {
          this.audio.muted = true;
          await this.audio.play();
          this.autoplayMuted = true;
          this.callbacks.onAutoplayMutedChange?.(true);
          this.attachOneShotUnmute();
          return;
        } catch {
          this.callbacks.onBufferingChange(false);
          this.callbacks.onPlayStateChange(false);
          this.callbacks.onAutoplayBlocked?.();
          return;
        }
      }
      this.callbacks.onBufferingChange(false);
      this.callbacks.onPlayStateChange(false);
    }
  }

  public async loadTrack(track: Track, autoPlay = true, startSec = 0): Promise<void> {
    const gen = ++this.loadGen;
    this.activeTrack = track;
    this.shouldBePlaying = autoPlay;
    const maybeLoudness = (track as Track & { loudnessDb?: number | null }).loudnessDb;
    this.setTrackLoudnessDb(typeof maybeLoudness === 'number' ? maybeLoudness : 0);
    this.callbacks.onBufferingChange(true);
    this.updateMediaSessionMetadata(track);

    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }

    const rawSrc = resolveGatewayUrl(track.streamUrl);
    const isGatewayOrLocal =
      rawSrc.startsWith('/') ||
      rawSrc.startsWith('blob:') ||
      rawSrc.includes('mica-gateway.tgbsri2006.workers.dev') ||
      (typeof window !== 'undefined' && rawSrc.startsWith(window.location.origin));
    const src =
      !isGatewayOrLocal && this.audioCtx && rawSrc.startsWith('https://')
        ? resolveGatewayUrl(`/api/music/stream?url=${encodeURIComponent(rawSrc)}`)
        : rawSrc;
    const canUseCors =
      src.startsWith('/') ||
      src.startsWith('blob:') ||
      src.includes('mica-gateway.tgbsri2006.workers.dev') ||
      (typeof window !== 'undefined' && src.startsWith(window.location.origin));
    this.audio.crossOrigin = canUseCors ? 'anonymous' : null;
    const isHlsStream = Boolean(track.isHls || src.includes('.m3u8'));

    if (isHlsStream && Hls.isSupported()) {
      let triedProxyFallback = false;

      const attachHls = (hlsSrc: string) => {
        if (gen !== this.loadGen) return;
        if (this.hls) this.hls.destroy();
        this.hls = new Hls({
          enableWorker: true,
          lowLatencyMode: true,
          startFragPrefetch: true,
          maxBufferLength: 24,
          maxMaxBufferLength: 45,
          backBufferLength: 20,
          liveSyncDurationCount: 1,
          liveMaxLatencyDurationCount: 6,
          fragLoadingMaxRetry: 6,
          manifestLoadingMaxRetry: 4,
          levelLoadingMaxRetry: 4,
        });
        this.hls.once(Hls.Events.MANIFEST_PARSED, () => {
          if (gen !== this.loadGen || !this.shouldBePlaying) return;
          if (startSec > 0) {
            this.audio.currentTime = startSec;
          }
          if (autoPlay) {
            void this.startPlaybackWithAutoplayFallback();
          } else {
            this.callbacks.onBufferingChange(false);
          }
        });
        this.hls.on(Hls.Events.FRAG_BUFFERED, () => {
          if (gen !== this.loadGen) return;
          this.callbacks.onBufferingChange(false);
        });
        this.hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (!data.fatal || gen !== this.loadGen) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !triedProxyFallback && hlsSrc.startsWith('https://')) {
            triedProxyFallback = true;
            attachHls(resolveGatewayUrl(`/api/music/stream?url=${encodeURIComponent(hlsSrc)}`));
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
      return;
    }

    this.audio.src = src;
    this.audio.load();

    if (startSec > 0) {
      this.audio.currentTime = startSec;
    }

    if (autoPlay && gen === this.loadGen) {
      await this.startPlaybackWithAutoplayFallback();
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

  private computeTargetPreampGain(loudnessDb: number | null): number {
    // Base headroom: 0.794 (-2.0 dB) so +2.0 dB low-shelf boost never slams the limiter
    const baseHeadroom = 0.794;
    if (loudnessDb === null || !Number.isFinite(loudnessDb)) {
      return baseHeadroom;
    }
    const clampedDb = Math.max(-12, Math.min(6, -loudnessDb));
    return baseHeadroom * Math.pow(10, clampedDb / 20);
  }

  public setTrackLoudnessDb(loudnessDb?: number | null): void {
    this.currentLoudnessDb =
      typeof loudnessDb === 'number' && Number.isFinite(loudnessDb) ? loudnessDb : null;
    if (this.audioCtx && this.preampNode) {
      const target = this.computeTargetPreampGain(this.currentLoudnessDb);
      this.preampNode.gain.setTargetAtTime(target, this.audioCtx.currentTime, 0.02);
    }
  }

  private ensureHeadroomLimiter(): void {
    if (typeof window === 'undefined' || this.audio.crossOrigin !== 'anonymous') return;
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    try {
      if (!this.audioCtx) {
        let ctx: AudioContext;
        try {
          ctx = new Ctx({ sampleRate: 48000, latencyHint: 'playback' });
        } catch {
          ctx = new Ctx({ latencyHint: 'playback' });
        }
        const source = ctx.createMediaElementSource(this.audio);

        // -2.0 dB base headroom (0.794) * -14 LUFS normalization linear gain
        const preamp = ctx.createGain();
        preamp.gain.value = this.computeTargetPreampGain(this.currentLoudnessDb);

        // 3-band mastering EQ (between GainNode and Limiter)
        const lowShelf = ctx.createBiquadFilter();
        lowShelf.type = 'lowshelf';
        lowShelf.frequency.value = 80;
        lowShelf.gain.value = 2.0;

        const mudCut = ctx.createBiquadFilter();
        mudCut.type = 'peaking';
        mudCut.frequency.value = 300;
        mudCut.Q.value = 1.2;
        mudCut.gain.value = -1.2;

        const highShelf = ctx.createBiquadFilter();
        highShelf.type = 'highshelf';
        highShelf.frequency.value = 10500;
        highShelf.gain.value = 1.5;

        // Soft-knee brickwall limiter preventing ISPs and sub-bass pumping
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -1.5;
        limiter.knee.value = 2.0;
        limiter.ratio.value = 20.0;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.15;

        // Signal chain: MediaElementSource -> GainNode -> LowShelf -> MudCut -> HighShelf -> Limiter -> destination
        source.connect(preamp);
        preamp.connect(lowShelf);
        lowShelf.connect(mudCut);
        mudCut.connect(highShelf);
        highShelf.connect(limiter);
        limiter.connect(ctx.destination);

        this.audioCtx = ctx;
        this.mediaSource = source;
        this.preampNode = preamp;
        this.lowShelfNode = lowShelf;
        this.mudCutNode = mudCut;
        this.highShelfNode = highShelf;
        this.limiterNode = limiter;
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
    } catch {
      // Fall back to direct HTMLAudioElement output if WebAudio is unavailable
    }
  }

  public async play(): Promise<void> {
    this.shouldBePlaying = true;
    this.ensureHeadroomLimiter();
    if (this.autoplayMuted) {
      this.clearAutoplayMute();
    }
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
    this.shouldBePlaying = false;
    this.audio.pause();
  }

  public stop(): void {
    this.loadGen++;
    this.shouldBePlaying = false;
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.callbacks.onBufferingChange(false);
    this.callbacks.onPlayStateChange(false);
  }

  public seek(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds < 0) return;
    const max = Number.isFinite(this.audio.duration) ? this.audio.duration : seconds;
    this.audio.currentTime = Math.min(seconds, max);
  }

  public getCurrentTime(): number {
    return this.audio.currentTime || 0;
  }

  public getReadyState(): number {
    return this.audio.readyState || 0;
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
    // Bypass time-stretch processing at normal 1.0x playback for cleaner vocals/transients
    const isNormal = Math.abs(clamped - 1.0) < 0.01;
    if ('preservesPitch' in this.audio) {
      this.audio.preservesPitch = !isNormal;
    }
    this.updatePositionState();
  }

  /**
   * Phase 6B-2: Dual-deck equal-power crossfade (cos/sin curve) with per-deck
   * -14 LUFS gain compensation feeding the shared 48 kHz mastering bus.
   */
  public async crossfadeToNext(
    nextStreamUrl: string,
    nextLoudnessDb = 0,
    durationMs = 3000
  ): Promise<void> {
    if (!nextStreamUrl || this.isCrossfading) return;
    this.cancelCrossfade();
    this.isCrossfading = true;

    const fadeSec = Math.max(0.4, Math.min(8, durationMs / 1000));
    const resolvedUrl = nextStreamUrl.startsWith('/api/')
      ? resolveGatewayUrl(nextStreamUrl)
      : nextStreamUrl;

    this.ensureHeadroomLimiter();
    this.preloadAudio.crossOrigin = 'anonymous';
    this.preloadAudio.src = resolvedUrl;
    this.preloadAudio.currentTime = 0;

    // Equal-power normalization gain for Deck B matching Phase 3A headroom (-2.0 dB)
    const deckBTargetGain = 0.794 * Math.pow(10, -(nextLoudnessDb || 0) / 20);
    const deckATargetGain = 0.794 * Math.pow(10, -(this.currentLoudnessDb || 0) / 20);

    try {
      if (this.audioCtx && this.lowShelfNode) {
        if (!this.deckBSource) {
          this.deckBSource = this.audioCtx.createMediaElementSource(this.preloadAudio);
        }
        if (!this.deckBGainNode) {
          this.deckBGainNode = this.audioCtx.createGain();
          this.deckBSource.connect(this.deckBGainNode);
          this.deckBGainNode.connect(this.lowShelfNode);
        }
        this.deckBGainNode.gain.setValueAtTime(0, this.audioCtx.currentTime);
      } else {
        this.preloadAudio.volume = 0;
      }

      await this.preloadAudio.play();

      const steps = Math.max(12, Math.round(fadeSec * 20));
      const stepMs = (fadeSec * 1000) / steps;
      let step = 0;

      await new Promise<void>((resolve) => {
        this.crossfadeTimer = window.setInterval(() => {
          step++;
          const t = Math.min(1, step / steps);
          const fadeOut = Math.cos(t * (Math.PI / 2));
          const fadeIn = Math.sin(t * (Math.PI / 2));

          if (this.audioCtx && this.preampNode && this.deckBGainNode) {
            const now = this.audioCtx.currentTime;
            this.preampNode.gain.setTargetAtTime(deckATargetGain * fadeOut, now, 0.02);
            this.deckBGainNode.gain.setTargetAtTime(deckBTargetGain * fadeIn, now, 0.02);
          } else {
            const baseVol = this.isMuted ? 0 : this.currentVolume;
            this.audio.volume = baseVol * fadeOut;
            this.preloadAudio.volume = baseVol * fadeIn;
          }

          if (t >= 1) {
            this.cancelCrossfade();
            resolve();
          }
        }, stepMs);
      });

      // Swap Deck B into primary Deck A slot seamlessly
      const prevA = this.audio;
      const newA = this.preloadAudio;
      this.audio = newA;
      this.preloadAudio = prevA;
      prevA.pause();
      prevA.removeAttribute('src');
      this.currentLoudnessDb = nextLoudnessDb;

      if (this.audioCtx && this.preampNode && this.deckBGainNode) {
        const now = this.audioCtx.currentTime;
        this.preampNode.gain.setTargetAtTime(deckBTargetGain, now, 0.02);
        this.deckBGainNode.gain.setTargetAtTime(0, now, 0.02);
      } else {
        this.audio.volume = this.isMuted ? 0 : this.currentVolume;
      }
      this.bindAudioEvents();
    } catch {
      this.cancelCrossfade();
    } finally {
      this.isCrossfading = false;
    }
  }

  private cancelCrossfade(): void {
    if (this.crossfadeTimer !== null) {
      window.clearInterval(this.crossfadeTimer);
      this.crossfadeTimer = null;
    }
  }

  public destroy(): void {
    this.shouldBePlaying = false;
    this.cancelCrossfade();
    if (this.unmuteCleanup) {
      this.unmuteCleanup();
      this.unmuteCleanup = null;
    }
    if (this.visibilityCleanup) {
      this.visibilityCleanup();
      this.visibilityCleanup = null;
    }
    this.audio.pause();
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    try {
      this.mediaSource?.disconnect();
      this.deckBSource?.disconnect();
      this.deckBGainNode?.disconnect();
      this.preampNode?.disconnect();
      this.lowShelfNode?.disconnect();
      this.mudCutNode?.disconnect();
      this.highShelfNode?.disconnect();
      this.limiterNode?.disconnect();
      void this.audioCtx?.close();
    } catch {
      // ignore cleanup errors
    }
    this.mediaSource = null;
    this.deckBSource = null;
    this.deckBGainNode = null;
    this.preampNode = null;
    this.lowShelfNode = null;
    this.mudCutNode = null;
    this.highShelfNode = null;
    this.limiterNode = null;
    this.audioCtx = null;
  }
}
