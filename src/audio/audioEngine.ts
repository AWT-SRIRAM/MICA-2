import Hls from 'hls.js';
import type { NormalizationMode, Track } from '../shared/types';
import { platformAdapter, resolveGatewayUrl } from '../platform/adapter';

export interface AudioEngineCallbacks {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onPlayStateChange: (playing: boolean) => void;
  onBufferingChange: (buffering: boolean) => void;
  onEnded: () => void;
  /** Called immediately when the standby deck takes over seamlessly (gapless or crossfade). */
  onDeckTransition?: (nextTrack: Track) => void;
  onError: (message: string) => void;
  onAutoplayBlocked?: () => void;
  onAutoplayMutedChange?: (mutedForAutoplay: boolean) => void;
  onMediaSessionNext: () => void;
  onMediaSessionPrev: () => void;
}

/**
 * Attenuation-first gain calculation.
 * Never boosts above unity (1.0) when peak metadata is unknown so streams cannot clip.
 * When peak metadata is known, clamps against 0.98/peak and +3.5 dB (1.5x).
 */
export function computeSafeGain(deltaDb: number, trackPeak?: number): number {
  if (!Number.isFinite(deltaDb)) return 1.0;
  const raw = Math.pow(10, deltaDb / 20);
  if (typeof trackPeak === 'number' && Number.isFinite(trackPeak) && trackPeak > 0) {
    return Math.min(raw, 0.98 / trackPeak, 1.5);
  }
  return Math.min(raw, 1.0);
}

/**
 * Computes static per-track normalization multiplier (zero compressor, zero EQ).
 * Supports YouTube Music loudnessDb (-14 LUFS ref), ReplayGain (-18 LUFS ref),
 * Opus/Ogg R128 Q7.8 (-23 LUFS ref), and safe -1.5 dB fallback trim for untagged streams.
 */
export function computeTrackNormalizationGain(
  track: Track | null,
  mode: NormalizationMode,
  prevTrack?: Track | null
): number {
  if (!track || mode === 'off') return 1.0;
  const targetOffset = mode === 'quiet' ? -4.0 : 0.0; // Normal: -14 LUFS, Quiet: -18 LUFS

  const isConsecutiveAlbumTrack = Boolean(
    prevTrack &&
      track.albumId &&
      prevTrack.albumId === track.albumId &&
      typeof track.trackNumber === 'number' &&
      typeof prevTrack.trackNumber === 'number' &&
      track.trackNumber === prevTrack.trackNumber + 1
  );

  if (typeof track.loudnessDb === 'number' && Number.isFinite(track.loudnessDb)) {
    return computeSafeGain(-track.loudnessDb + targetOffset);
  }

  if (
    isConsecutiveAlbumTrack &&
    typeof track.albumGainDb === 'number' &&
    Number.isFinite(track.albumGainDb)
  ) {
    return computeSafeGain(track.albumGainDb + 4.0 + targetOffset, track.albumPeak);
  }

  if (typeof track.replayGainDb === 'number' && Number.isFinite(track.replayGainDb)) {
    return computeSafeGain(track.replayGainDb + 4.0 + targetOffset, track.replayGainPeak);
  }

  if (typeof track.r128TrackGain === 'number' && Number.isFinite(track.r128TrackGain)) {
    return computeSafeGain(track.r128TrackGain / 256.0 + 9.0 + targetOffset);
  }

  // Safe fallback trim for untagged commercial streams (e.g., JioSaavn)
  return computeSafeGain(-1.5 + targetOffset);
}

interface DeckState {
  id: 'A' | 'B';
  element: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  gainNode: GainNode | null;
  hls: Hls | null;
  track: Track | null;
  trackId: string | null;
  resolvedAtMs: number;
  gainSafe: number;
}

const PRELOAD_WINDOW_SEC = 15;
const PRELOAD_SEEK_WINDOW_SEC = 20;
const PRELOAD_MAX_AGE_MS = 15 * 60_000;
const LOOKAHEAD_ARM_SEC = 1.5;
const LOOKAHEAD_FIRE_SEC = 0.06;
const GAPLESS_MICRO_FADE_SEC = 0.02;
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function isCorsSafeUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/') || url.startsWith('blob:') || url.startsWith('data:')) return true;
  if (url.includes('mica-gateway.tgbsri2006.workers.dev')) return true;
  if (typeof window !== 'undefined' && url.startsWith(window.location.origin)) return true;
  return false;
}

/**
 * Dual-Deck Clean Audio Engine (Zero EQ, Zero Compressor).
 * - deckA & deckB are permanently bound ONLY to CORS-clean / gateway URLs:
 *     Source -> deckGainNode -> masterGainNode -> destination (native sample rate).
 * - fallbackAudio is NEVER bound to WebAudio (safe for non-CORS third-party hosts).
 * - Foreground uses requestAnimationFrame lookahead (<= 0.06s) for gapless handoff;
 *   background/locked mobile tabs fall back to the native `ended` listener.
 */
export class MicaAudioEngine {
  private deckA: DeckState;
  private deckB: DeckState;
  private activeDeck: DeckState;
  private standbyDeck: DeckState;
  /** Permanently unbound plain <audio> element used strictly for non-CORS URLs. */
  private fallbackAudio: HTMLAudioElement;
  private usingFallback = false;

  private callbacks: AudioEngineCallbacks;
  private audioCtx: AudioContext | null = null;
  private masterGainNode: GainNode | null = null;

  private currentVolume = 0.85;
  private isMuted = false;
  private playbackRate = 1.0;
  private normalizationMode: NormalizationMode = 'normal';
  private crossfadeSeconds = 0;
  private repeatMode: 'off' | 'all' | 'one' = 'off';

  private userGestureUnlocked = false;
  private autoplayMuted = false;
  private shouldBePlaying = false;
  private loadGen = 0;
  private activeTrack: Track | null = null;

  private preloadCandidate: Track | null = null;
  private preloadingTrackId: string | null = null;
  private preloadRequested = false;

  private isTransitioning = false;
  private transitionTimer: number | null = null;
  private rafId: number | null = null;
  private unmuteCleanup: (() => void) | null = null;
  private visibilityCleanup: (() => void) | null = null;

  private static readonly FADE_OUT_CURVE: Float32Array = (() => {
    const n = 64;
    const arr = new Float32Array(n);
    for (let i = 0; i < n; i++) arr[i] = Math.cos((i / (n - 1)) * (Math.PI / 2));
    return arr;
  })();
  private static readonly FADE_IN_CURVE: Float32Array = (() => {
    const n = 64;
    const arr = new Float32Array(n);
    for (let i = 0; i < n; i++) arr[i] = Math.sin((i / (n - 1)) * (Math.PI / 2));
    return arr;
  })();

  constructor(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
    this.deckA = this.createDeck('A');
    this.deckB = this.createDeck('B');
    this.activeDeck = this.deckA;
    this.standbyDeck = this.deckB;

    this.fallbackAudio = new Audio();
    this.fallbackAudio.setAttribute('playsinline', '');
    this.fallbackAudio.preload = 'metadata';

    this.bindDeckEvents(this.deckA);
    this.bindDeckEvents(this.deckB);
    this.bindFallbackEvents();
    this.bindVisibilityListener();
    this.bindMediaSessionHandlers();
  }

  private createDeck(id: 'A' | 'B'): DeckState {
    const el = new Audio();
    el.setAttribute('playsinline', '');
    el.crossOrigin = 'anonymous';
    el.preload = 'metadata';
    return {
      id,
      element: el,
      source: null,
      gainNode: null,
      hls: null,
      track: null,
      trackId: null,
      resolvedAtMs: 0,
      gainSafe: 1.0,
    };
  }

  private get activeElement(): HTMLAudioElement {
    return this.usingFallback ? this.fallbackAudio : this.activeDeck.element;
  }

  private bindDeckEvents(deck: DeckState): void {
    const el = deck.element;

    el.addEventListener('timeupdate', () => {
      if (this.usingFallback || this.activeDeck !== deck) return;
      this.handleActiveTimeUpdate(el);
    });

    el.addEventListener('seeked', () => {
      if (this.usingFallback || this.activeDeck !== deck) return;
      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      const remaining = dur - (el.currentTime || 0);
      if (dur > 10 && remaining <= PRELOAD_SEEK_WINDOW_SEC) {
        this.maybePreloadStandby(remaining);
      }
      this.updatePositionState();
    });

    el.addEventListener('loadedmetadata', () => {
      if (this.usingFallback || this.activeDeck !== deck) return;
      if (this.activeTrack) this.updateMediaSessionMetadata(this.activeTrack);
      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      this.callbacks.onTimeUpdate(el.currentTime || 0, dur);
      this.updatePositionState();
    });

    el.addEventListener('playing', () => {
      if (this.usingFallback || this.activeDeck !== deck) return;
      if (this.activeTrack) this.updateMediaSessionMetadata(this.activeTrack);
      this.callbacks.onBufferingChange(false);
      this.callbacks.onPlayStateChange(true);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
      this.updatePositionState();
    });

    el.addEventListener('pause', () => {
      if (this.usingFallback || this.activeDeck !== deck || this.isTransitioning) return;
      this.stopLookaheadLoop();
      this.callbacks.onPlayStateChange(false);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'paused';
      }
    });

    el.addEventListener('waiting', () => {
      if (this.usingFallback || this.activeDeck !== deck) return;
      this.callbacks.onBufferingChange(true);
    });

    el.addEventListener('stalled', () => {
      if (this.usingFallback || this.activeDeck !== deck) return;
      if (this.shouldBePlaying && deck.hls) {
        deck.hls.startLoad();
      }
    });

    el.addEventListener('canplay', () => {
      if (this.usingFallback || this.activeDeck !== deck) return;
      this.callbacks.onBufferingChange(false);
    });

    el.addEventListener('ended', () => {
      if (this.usingFallback || this.activeDeck !== deck) return;
      this.stopLookaheadLoop();
      if (this.isTransitioning) return;
      // Background / lockscreen safeguard (rAF pauses when document.hidden is true)
      if (this.repeatMode !== 'one' && this.isStandbyReady()) {
        void this.performDeckSwap(GAPLESS_MICRO_FADE_SEC);
        return;
      }
      this.callbacks.onEnded();
    });

    el.addEventListener('error', () => {
      // Ignore silent clears on standby or prime data URIs
      if (!el.getAttribute('src') || el.src.startsWith('data:')) return;
      if (this.activeDeck !== deck || this.usingFallback) {
        if (this.standbyDeck === deck) {
          this.clearStandby();
        }
        return;
      }
      this.callbacks.onBufferingChange(false);
      this.callbacks.onPlayStateChange(false);
      this.callbacks.onError('Stream could not be decoded. Try another station or track.');
    });
  }

  private bindFallbackEvents(): void {
    const el = this.fallbackAudio;
    el.addEventListener('timeupdate', () => {
      if (!this.usingFallback) return;
      this.handleActiveTimeUpdate(el);
    });
    el.addEventListener('loadedmetadata', () => {
      if (!this.usingFallback) return;
      if (this.activeTrack) this.updateMediaSessionMetadata(this.activeTrack);
      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      this.callbacks.onTimeUpdate(el.currentTime || 0, dur);
      this.updatePositionState();
    });
    el.addEventListener('playing', () => {
      if (!this.usingFallback) return;
      this.callbacks.onBufferingChange(false);
      this.callbacks.onPlayStateChange(true);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
      this.updatePositionState();
    });
    el.addEventListener('pause', () => {
      if (!this.usingFallback) return;
      this.callbacks.onPlayStateChange(false);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'paused';
      }
    });
    el.addEventListener('waiting', () => {
      if (!this.usingFallback) return;
      this.callbacks.onBufferingChange(true);
    });
    el.addEventListener('canplay', () => {
      if (!this.usingFallback) return;
      this.callbacks.onBufferingChange(false);
    });
    el.addEventListener('ended', () => {
      if (!this.usingFallback) return;
      this.callbacks.onEnded();
    });
    el.addEventListener('error', () => {
      if (!this.usingFallback || !el.getAttribute('src')) return;
      this.callbacks.onBufferingChange(false);
      this.callbacks.onPlayStateChange(false);
      this.callbacks.onError('Stream could not be decoded. Try another station or track.');
    });
  }

  private bindVisibilityListener(): void {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const el = this.activeElement;
        if (this.shouldBePlaying && el.paused && el.getAttribute('src')) {
          const p = el.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
        // Re-arm foreground lookahead if near end of track
        if (!this.usingFallback && Number.isFinite(el.duration) && el.duration > 10) {
          const remaining = el.duration - (el.currentTime || 0);
          if (remaining <= LOOKAHEAD_ARM_SEC && remaining > 0) {
            this.startLookaheadLoop();
          }
        }
      } else {
        this.stopLookaheadLoop();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    this.visibilityCleanup = () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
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
        this.seek(Math.max(0, (this.activeElement.currentTime || 0) - offset));
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        const offset = details.seekOffset ?? 10;
        this.seek((this.activeElement.currentTime || 0) + offset);
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') this.seek(details.seekTime);
      });
    } catch {
      // Unsupported browser action
    }
  }

  private ensureAudioGraph(): void {
    if (typeof window === 'undefined') return;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    try {
      if (!this.audioCtx) {
        const ctx = new Ctx({ latencyHint: 'playback' });
        const master = ctx.createGain();
        master.gain.value = this.isMuted ? 0 : this.currentVolume;
        master.connect(ctx.destination);

        this.audioCtx = ctx;
        this.masterGainNode = master;
        this.connectDeckToGraph(this.deckA, ctx, master);
        this.connectDeckToGraph(this.deckB, ctx, master);
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
    } catch {
      // WebAudio unavailable; native element volume will still work
    }
  }

  private connectDeckToGraph(deck: DeckState, ctx: AudioContext, master: GainNode): void {
    if (!deck.source) {
      deck.source = ctx.createMediaElementSource(deck.element);
    }
    if (!deck.gainNode) {
      deck.gainNode = ctx.createGain();
      deck.gainNode.gain.value = deck === this.activeDeck ? deck.gainSafe : 0;
      deck.source.connect(deck.gainNode);
      deck.gainNode.connect(master);
    }
  }

  /** Resolves a stream URL to a CORS-safe URL when possible, or marks it as fallback-only. */
  private resolvePlayableSource(rawStreamUrl: string): { src: string; corsSafe: boolean } {
    const rawSrc = resolveGatewayUrl(rawStreamUrl);
    if (isCorsSafeUrl(rawSrc)) {
      return { src: rawSrc, corsSafe: true };
    }
    // Proxy third-party HTTPS streams through the CORS-clean gateway so they stay on deckA/deckB
    if (rawSrc.startsWith('https://')) {
      const proxied = resolveGatewayUrl(`/api/music/stream?url=${encodeURIComponent(rawSrc)}`);
      if (isCorsSafeUrl(proxied)) {
        return { src: proxied, corsSafe: true };
      }
    }
    return { src: rawSrc, corsSafe: false };
  }

  private handleActiveTimeUpdate(el: HTMLAudioElement): void {
    this.callbacks.onBufferingChange(false);
    const cur = el.currentTime || 0;
    const duration = Number.isFinite(el.duration) ? el.duration : 0;
    this.callbacks.onTimeUpdate(cur, duration);
    this.updatePositionState();

    // Strictly gate preload/handoff on finite decoder duration > 10s
    if (!this.usingFallback && Number.isFinite(el.duration) && el.duration > 10) {
      const remaining = el.duration - cur;
      if (remaining <= PRELOAD_WINDOW_SEC) {
        this.maybePreloadStandby(remaining);
      }
      if (this.crossfadeSeconds > 0) {
        if (
          this.repeatMode !== 'one' &&
          !this.isTransitioning &&
          remaining <= this.crossfadeSeconds &&
          this.isStandbyReady()
        ) {
          void this.performDeckSwap(this.crossfadeSeconds);
        }
      } else if (
        this.repeatMode !== 'one' &&
        remaining <= LOOKAHEAD_ARM_SEC &&
        remaining > 0 &&
        typeof document !== 'undefined' &&
        !document.hidden
      ) {
        this.startLookaheadLoop();
      }
    }
  }

  private startLookaheadLoop(): void {
    if (this.rafId !== null || typeof window === 'undefined' || typeof document === 'undefined') return;
    if (document.hidden || this.usingFallback || this.crossfadeSeconds > 0) return;

    const tick = () => {
      this.rafId = null;
      if (document.hidden || !this.shouldBePlaying || this.isTransitioning || this.usingFallback) {
        return;
      }
      const el = this.activeDeck.element;
      if (!Number.isFinite(el.duration) || el.duration <= 10) return;
      const remaining = el.duration - (el.currentTime || 0);
      if (remaining <= LOOKAHEAD_FIRE_SEC && this.repeatMode !== 'one' && this.isStandbyReady()) {
        void this.performDeckSwap(GAPLESS_MICRO_FADE_SEC);
        return;
      }
      if (remaining > 0 && remaining <= LOOKAHEAD_ARM_SEC + 0.5) {
        this.rafId = window.requestAnimationFrame(tick);
      }
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopLookaheadLoop(): void {
    if (this.rafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private isStandbyReady(): boolean {
    const standby = this.standbyDeck;
    if (!standby.track || !standby.trackId || !standby.element.getAttribute('src')) return false;
    if (Date.now() - standby.resolvedAtMs > PRELOAD_MAX_AGE_MS) {
      this.clearStandby();
      return false;
    }
    return standby.element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
  }

  private maybePreloadStandby(_remainingSec: number): void {
    if (this.isTransitioning || this.repeatMode === 'one' || this.usingFallback) return;
    const candidate = this.preloadCandidate;
    if (!candidate || !candidate.streamUrl || candidate.isHls || candidate.isLive) return;
    if (candidate.id === this.activeTrack?.id) return;

    // Already preloaded and still fresh
    if (
      this.standbyDeck.trackId === candidate.id &&
      Date.now() - this.standbyDeck.resolvedAtMs <= PRELOAD_MAX_AGE_MS
    ) {
      return;
    }
    if (this.preloadingTrackId === candidate.id && this.preloadRequested) return;

    const resolved = this.resolvePlayableSource(candidate.streamUrl);
    // Never load a non-CORS URL into a WebAudio-bound deck (would play silently)
    if (!resolved.corsSafe) return;

    this.preloadingTrackId = candidate.id;
    this.preloadRequested = true;

    const standby = this.standbyDeck;
    if (standby.hls) {
      standby.hls.destroy();
      standby.hls = null;
    }
    standby.track = candidate;
    standby.trackId = candidate.id;
    standby.resolvedAtMs = Date.now();
    standby.gainSafe = computeTrackNormalizationGain(
      candidate,
      this.normalizationMode,
      this.activeTrack
    );
    standby.element.crossOrigin = 'anonymous';
    standby.element.preload = 'auto';
    standby.element.src = resolved.src;
    standby.element.load();
    if (standby.gainNode && this.audioCtx) {
      standby.gainNode.gain.setValueAtTime(0, this.audioCtx.currentTime);
    }
  }

  public clearStandby(): void {
    const standby = this.standbyDeck;
    if (standby.hls) {
      standby.hls.destroy();
      standby.hls = null;
    }
    standby.element.pause();
    standby.element.removeAttribute('src');
    standby.element.load();
    standby.track = null;
    standby.trackId = null;
    standby.resolvedAtMs = 0;
    this.preloadingTrackId = null;
    this.preloadRequested = false;
  }

  public setPreloadCandidate(track: Track | null): void {
    if (track?.id === this.preloadCandidate?.id) return;
    this.preloadCandidate = track;
    // Queue mutation: discard stale standby preload immediately
    if (this.standbyDeck.trackId && this.standbyDeck.trackId !== track?.id) {
      this.clearStandby();
    }
    const el = this.activeElement;
    if (
      !this.usingFallback &&
      track &&
      Number.isFinite(el.duration) &&
      el.duration > 10 &&
      el.duration - (el.currentTime || 0) <= PRELOAD_SEEK_WINDOW_SEC
    ) {
      this.maybePreloadStandby(el.duration - (el.currentTime || 0));
    }
  }

  public setNormalizationMode(mode: NormalizationMode): void {
    this.normalizationMode = mode;
    if (this.activeTrack) {
      const nextGain = computeTrackNormalizationGain(this.activeTrack, mode);
      this.activeDeck.gainSafe = nextGain;
      if (this.audioCtx && this.activeDeck.gainNode) {
        this.activeDeck.gainNode.gain.setTargetAtTime(nextGain, this.audioCtx.currentTime, 0.015);
      }
    }
    if (this.standbyDeck.track) {
      this.standbyDeck.gainSafe = computeTrackNormalizationGain(
        this.standbyDeck.track,
        mode,
        this.activeTrack
      );
    }
  }

  public setCrossfadeSeconds(seconds: number): void {
    this.crossfadeSeconds = Math.max(0, Math.min(12, Math.round(seconds)));
  }

  public setRepeatMode(mode: 'off' | 'all' | 'one'): void {
    this.repeatMode = mode;
    if (mode === 'one') {
      this.stopLookaheadLoop();
      this.clearStandby();
    }
  }

  private async performDeckSwap(fadeSec: number): Promise<void> {
    if (this.isTransitioning || !this.standbyDeck.track) return;
    const outgoing = this.activeDeck;
    const incoming = this.standbyDeck;
    const nextTrack = incoming.track;
    if (!nextTrack) return;

    this.stopLookaheadLoop();
    this.isTransitioning = true;

    const clampedFade = Math.max(0.015, Math.min(12, fadeSec));
    const outgoingGain = outgoing.gainSafe;
    const incomingGain = incoming.gainSafe;

    try {
      this.ensureAudioGraph();
      incoming.element.playbackRate = this.playbackRate;
      if ('preservesPitch' in incoming.element) {
        incoming.element.preservesPitch = Math.abs(this.playbackRate - 1.0) >= 0.01;
      }

      if (this.audioCtx && outgoing.gainNode && incoming.gainNode) {
        const now = this.audioCtx.currentTime;
        outgoing.gainNode.gain.cancelScheduledValues(now);
        incoming.gainNode.gain.cancelScheduledValues(now);
        incoming.gainNode.gain.setValueAtTime(0, now);

        await incoming.element.play();

        const startAt = this.audioCtx.currentTime;
        const scaledOut = new Float32Array(64);
        const scaledIn = new Float32Array(64);
        for (let i = 0; i < 64; i++) {
          scaledOut[i] = MicaAudioEngine.FADE_OUT_CURVE[i] * outgoingGain;
          scaledIn[i] = MicaAudioEngine.FADE_IN_CURVE[i] * incomingGain;
        }
        outgoing.gainNode.gain.setValueCurveAtTime(scaledOut, startAt, clampedFade);
        incoming.gainNode.gain.setValueCurveAtTime(scaledIn, startAt, clampedFade);

        await new Promise<void>((resolve) => {
          this.transitionTimer = window.setTimeout(() => {
            this.transitionTimer = null;
            resolve();
          }, Math.round(clampedFade * 1000));
        });
      } else {
        await incoming.element.play();
      }

      if (!this.isTransitioning) return;

      // Swap deck references (listeners stay permanently bound & gated on this.activeDeck!)
      this.activeDeck = incoming;
      this.standbyDeck = outgoing;
      this.activeTrack = nextTrack;
      this.preloadingTrackId = null;
      this.preloadRequested = false;

      // Cleanly park previous deck
      outgoing.element.pause();
      outgoing.element.removeAttribute('src');
      outgoing.track = null;
      outgoing.trackId = null;
      outgoing.resolvedAtMs = 0;
      if (this.audioCtx && outgoing.gainNode && incoming.gainNode) {
        const now = this.audioCtx.currentTime;
        outgoing.gainNode.gain.cancelScheduledValues(now);
        incoming.gainNode.gain.cancelScheduledValues(now);
        outgoing.gainNode.gain.setValueAtTime(0, now);
        incoming.gainNode.gain.setTargetAtTime(incomingGain, now, 0.015);
      }

      this.updateMediaSessionMetadata(nextTrack);
      this.updatePositionState();
      this.callbacks.onPlayStateChange(true);
      this.callbacks.onDeckTransition?.(nextTrack);
    } catch {
      // If autoplay or play failed on standby, let standard ended fallback handle it
      this.cancelTransition();
      this.callbacks.onEnded();
    } finally {
      this.isTransitioning = false;
    }
  }

  private cancelTransition(): void {
    this.stopLookaheadLoop();
    if (this.transitionTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.transitionTimer);
      this.transitionTimer = null;
    }
    this.isTransitioning = false;
    if (this.audioCtx) {
      const now = this.audioCtx.currentTime;
      this.activeDeck.gainNode?.gain.cancelScheduledValues(now);
      this.standbyDeck.gainNode?.gain.cancelScheduledValues(now);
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
    const el = this.activeElement;
    const duration = el.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: el.playbackRate || 1,
        position: Math.min(el.currentTime || 0, duration),
      });
    } catch {
      // Ignore transient mismatch
    }
  }

  /**
   * Unlocks both deckA and deckB on the first user gesture using a muted silent WAV
   * so programmatic standby.play() succeeds on mobile lockscreen / background playback.
   */
  public primeForDirectPlay(): void {
    this.userGestureUnlocked = true;
    this.clearAutoplayMute();
    this.ensureAudioGraph();

    const primeDeck = (deck: DeckState) => {
      if (deck === this.activeDeck && deck.element.getAttribute('src')) {
        if (deck.element.paused) {
          const p = deck.element.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
        return;
      }
      if (!deck.element.getAttribute('src')) {
        deck.element.muted = true;
        deck.element.src = SILENT_WAV_DATA_URI;
        const p = deck.element.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (deck.element.src === SILENT_WAV_DATA_URI) {
              deck.element.pause();
              deck.element.removeAttribute('src');
            }
            deck.element.muted = false;
          }).catch(() => {
            deck.element.muted = false;
          });
        }
      }
    };

    primeDeck(this.deckA);
    primeDeck(this.deckB);
  }

  private clearAutoplayMute(): void {
    if (this.unmuteCleanup) {
      this.unmuteCleanup();
      this.unmuteCleanup = null;
    }
    this.autoplayMuted = false;
    this.activeElement.muted = this.isMuted;
    this.callbacks.onAutoplayMutedChange?.(false);
  }

  private attachOneShotUnmute(): void {
    if (typeof window === 'undefined') return;
    if (this.unmuteCleanup) this.unmuteCleanup();
    const handleUnmute = () => {
      this.userGestureUnlocked = true;
      this.clearAutoplayMute();
    };
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'touchstart', 'keydown'];
    events.forEach((evt) =>
      window.addEventListener(evt, handleUnmute, { once: true, capture: true })
    );
    this.unmuteCleanup = () => {
      events.forEach((evt) => window.removeEventListener(evt, handleUnmute, { capture: true }));
    };
  }

  private async startPlaybackWithAutoplayFallback(el: HTMLAudioElement): Promise<void> {
    try {
      if (!this.usingFallback) this.ensureAudioGraph();
      el.muted = this.isMuted;
      await el.play();
      if (this.autoplayMuted) this.clearAutoplayMute();
    } catch (err) {
      if ((err as { name?: string })?.name === 'NotAllowedError') {
        try {
          el.muted = true;
          await el.play();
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
    const prevTrack = this.activeTrack;
    this.cancelTransition();
    this.activeTrack = track;
    this.shouldBePlaying = autoPlay;
    this.callbacks.onBufferingChange(true);
    this.updateMediaSessionMetadata(track);

    // Pause standby & clear stale HLS on outgoing deck
    if (this.activeDeck.hls) {
      this.activeDeck.hls.destroy();
      this.activeDeck.hls = null;
    }
    this.activeDeck.element.pause();
    this.fallbackAudio.pause();

    const gainSafe = computeTrackNormalizationGain(track, this.normalizationMode, prevTrack);
    const { src, corsSafe } = this.resolvePlayableSource(track.streamUrl);
    const isHlsStream = Boolean(track.isHls || src.includes('.m3u8'));

    // Non-CORS host -> route through permanently unbound fallbackAudio (never enters WebAudio!)
    if (!corsSafe) {
      this.usingFallback = true;
      this.clearStandby();
      this.activeDeck.element.removeAttribute('src');
      this.activeDeck.element.load();
      this.activeDeck.track = null;
      this.activeDeck.trackId = null;
      this.activeDeck.resolvedAtMs = 0;
      if (this.audioCtx && this.activeDeck.gainNode) {
        this.activeDeck.gainNode.gain.setValueAtTime(0, this.audioCtx.currentTime);
      }
      this.fallbackAudio.volume = this.isMuted ? 0 : this.currentVolume * Math.min(gainSafe, 1.0);
      this.fallbackAudio.playbackRate = this.playbackRate;
      this.fallbackAudio.src = src;
      this.fallbackAudio.load();
      if (startSec > 0) this.fallbackAudio.currentTime = startSec;
      if (autoPlay && gen === this.loadGen) {
        await this.startPlaybackWithAutoplayFallback(this.fallbackAudio);
      } else {
        this.callbacks.onBufferingChange(false);
      }
      return;
    }

    // Fast path: user tapped the exact track already preloaded on standbyDeck
    if (
      !isHlsStream &&
      startSec === 0 &&
      this.standbyDeck.trackId === track.id &&
      this.standbyDeck.element.getAttribute('src') &&
      Date.now() - this.standbyDeck.resolvedAtMs <= PRELOAD_MAX_AGE_MS
    ) {
      this.fallbackAudio.removeAttribute('src');
      this.fallbackAudio.load();
      const oldActive = this.activeDeck;
      this.activeDeck = this.standbyDeck;
      this.standbyDeck = oldActive;
      oldActive.element.removeAttribute('src');
      oldActive.track = null;
      oldActive.trackId = null;
      this.usingFallback = false;
      this.activeDeck.gainSafe = gainSafe;
      this.ensureAudioGraph();
      if (this.audioCtx && this.activeDeck.gainNode && this.standbyDeck.gainNode) {
        const now = this.audioCtx.currentTime;
        this.standbyDeck.gainNode.gain.setValueAtTime(0, now);
        this.activeDeck.gainNode.gain.setTargetAtTime(gainSafe, now, 0.015);
      }
      this.activeDeck.element.currentTime = 0;
      this.activeDeck.element.playbackRate = this.playbackRate;
      if (autoPlay && gen === this.loadGen) {
        await this.startPlaybackWithAutoplayFallback(this.activeDeck.element);
      } else {
        this.callbacks.onBufferingChange(false);
      }
      return;
    }

    // Standard load onto activeDeck (CORS-clean)
    this.usingFallback = false;
    this.fallbackAudio.removeAttribute('src');
    this.fallbackAudio.load();
    this.clearStandby();
    const deck = this.activeDeck;
    deck.track = track;
    deck.trackId = track.id;
    deck.resolvedAtMs = Date.now();
    deck.gainSafe = gainSafe;
    deck.element.crossOrigin = 'anonymous';
    deck.element.playbackRate = this.playbackRate;

    this.ensureAudioGraph();
    if (this.audioCtx && deck.gainNode) {
      deck.gainNode.gain.setTargetAtTime(gainSafe, this.audioCtx.currentTime, 0.015);
    }

    if (isHlsStream && Hls.isSupported()) {
      let triedProxyFallback = false;
      const attachHls = (hlsSrc: string) => {
        if (gen !== this.loadGen) return;
        if (deck.hls) deck.hls.destroy();
        const hls = new Hls({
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
        deck.hls = hls;
        hls.once(Hls.Events.MANIFEST_PARSED, () => {
          if (gen !== this.loadGen || !this.shouldBePlaying) return;
          if (startSec > 0) deck.element.currentTime = startSec;
          if (autoPlay) {
            void this.startPlaybackWithAutoplayFallback(deck.element);
          } else {
            this.callbacks.onBufferingChange(false);
          }
        });
        hls.on(Hls.Events.FRAG_BUFFERED, () => {
          if (gen !== this.loadGen) return;
          this.callbacks.onBufferingChange(false);
        });
        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (!data.fatal || gen !== this.loadGen) return;
          if (
            data.type === Hls.ErrorTypes.NETWORK_ERROR &&
            !triedProxyFallback &&
            hlsSrc.startsWith('https://')
          ) {
            triedProxyFallback = true;
            attachHls(resolveGatewayUrl(`/api/music/stream?url=${encodeURIComponent(hlsSrc)}`));
            return;
          }
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad();
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          }
        });
        hls.loadSource(hlsSrc);
        hls.attachMedia(deck.element);
      };
      attachHls(src);
      return;
    }

    deck.element.src = src;
    deck.element.load();
    if (startSec > 0) {
      deck.element.currentTime = startSec;
    }

    if (autoPlay && gen === this.loadGen) {
      await this.startPlaybackWithAutoplayFallback(deck.element);
    } else {
      this.callbacks.onBufferingChange(false);
    }
  }

  /** Backward-compatible alias for MicaContext calls */
  public preloadNextTrack(track: Track | null): void {
    this.setPreloadCandidate(track);
  }

  public setTrackLoudnessDb(loudnessDb?: number | null): void {
    if (!this.activeTrack) return;
    const nextTrack: Track = {
      ...this.activeTrack,
      loudnessDb: typeof loudnessDb === 'number' && Number.isFinite(loudnessDb) ? loudnessDb : undefined,
    };
    this.activeTrack = nextTrack;
    const nextGain = computeTrackNormalizationGain(nextTrack, this.normalizationMode);
    this.activeDeck.gainSafe = nextGain;
    if (this.audioCtx && this.activeDeck.gainNode) {
      this.activeDeck.gainNode.gain.setTargetAtTime(nextGain, this.audioCtx.currentTime, 0.015);
    }
  }

  public async play(): Promise<void> {
    this.shouldBePlaying = true;
    const el = this.activeElement;
    if (!this.usingFallback) this.ensureAudioGraph();
    if (this.autoplayMuted) this.clearAutoplayMute();
    try {
      await el.play();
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
    this.cancelTransition();
    this.activeElement.pause();
    this.standbyDeck.element.pause();
  }

  public stop(): void {
    this.loadGen++;
    this.shouldBePlaying = false;
    this.cancelTransition();
    if (this.deckA.hls) {
      this.deckA.hls.destroy();
      this.deckA.hls = null;
    }
    if (this.deckB.hls) {
      this.deckB.hls.destroy();
      this.deckB.hls = null;
    }
    this.deckA.element.pause();
    this.deckA.element.removeAttribute('src');
    this.deckB.element.pause();
    this.deckB.element.removeAttribute('src');
    this.fallbackAudio.pause();
    this.fallbackAudio.removeAttribute('src');
    this.usingFallback = false;
    this.callbacks.onBufferingChange(false);
    this.callbacks.onPlayStateChange(false);
  }

  public seek(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds < 0) return;
    this.cancelTransition();
    const el = this.activeElement;
    const max = Number.isFinite(el.duration) ? el.duration : seconds;
    el.currentTime = Math.min(seconds, max);
  }

  public getCurrentTime(): number {
    return this.activeElement.currentTime || 0;
  }

  public getReadyState(): number {
    return this.activeElement.readyState || 0;
  }

  public setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    this.currentVolume = clamped;
    const target = this.isMuted ? 0 : clamped;
    if (this.audioCtx && this.masterGainNode) {
      this.masterGainNode.gain.setTargetAtTime(target, this.audioCtx.currentTime, 0.015);
    }
    this.fallbackAudio.volume = target * (this.usingFallback ? Math.min(this.activeDeck.gainSafe, 1.0) : 1.0);
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    this.setVolume(this.currentVolume);
  }

  public setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.5, Math.min(2.0, rate));
    this.playbackRate = clamped;
    const el = this.activeElement;
    el.playbackRate = clamped;
    const isNormal = Math.abs(clamped - 1.0) < 0.01;
    if ('preservesPitch' in el) {
      el.preservesPitch = !isNormal;
    }
    this.updatePositionState();
  }

  public destroy(): void {
    this.shouldBePlaying = false;
    this.cancelTransition();
    if (this.unmuteCleanup) {
      this.unmuteCleanup();
      this.unmuteCleanup = null;
    }
    if (this.visibilityCleanup) {
      this.visibilityCleanup();
      this.visibilityCleanup = null;
    }
    this.stop();
    try {
      this.deckA.source?.disconnect();
      this.deckA.gainNode?.disconnect();
      this.deckB.source?.disconnect();
      this.deckB.gainNode?.disconnect();
      this.masterGainNode?.disconnect();
      void this.audioCtx?.close();
    } catch {
      // ignore cleanup errors
    }
    this.deckA.source = null;
    this.deckA.gainNode = null;
    this.deckB.source = null;
    this.deckB.gainNode = null;
    this.masterGainNode = null;
    this.audioCtx = null;
  }
}
