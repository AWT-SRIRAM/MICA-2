import {
  command as mpvCommand,
  destroy as mpvDestroy,
  getProperty as mpvGetProperty,
  init as mpvInit,
  observeProperties as mpvObserveProperties,
  setProperty as mpvSetProperty,
  setVideoMarginRatio as mpvSetVideoMarginRatio,
  type MpvObservableProperty,
} from 'tauri-plugin-libmpv-api';

export interface MpvTrackItem {
  id: number;
  type: 'video' | 'audio' | 'sub';
  title?: string;
  lang?: string;
  codec?: string;
  selected?: boolean;
}

const OBSERVED_PROPS = [
  ['pause', 'flag'],
  ['time-pos', 'double', 'none'],
  ['duration', 'double', 'none'],
  ['speed', 'double'],
  ['volume', 'double'],
  ['mute', 'flag'],
  ['aid', 'int64', 'none'],
  ['sid', 'int64', 'none'],
  ['secondary-sid', 'int64', 'none'],
  ['eof-reached', 'flag'],
  ['width', 'int64', 'none'],
  ['height', 'int64', 'none'],
] as const satisfies MpvObservableProperty[];

class MpvClientManager {
  private initialized = false;

  public async ensureInit(mode: 'video' | 'audio' = 'video'): Promise<boolean> {
    if (this.initialized) {
      await mpvSetProperty('vid', mode === 'audio' ? 'no' : 'auto').catch(() => {});
      return true;
    }
    try {
      await mpvInit({
        initialOptions: {
          vo: 'gpu',
          'gpu-api': 'd3d11',
          'd3d11-flip': 'yes',
          hwdec: 'd3d11va,dxva2-copy,auto-safe',
          'keep-open': 'yes',
          idle: 'yes',
          'audio-pitch-correction': 'yes',
          speed: 1.0,
          'sub-auto': 'fuzzy',
          'sub-font': 'Montserrat',
          'sub-italic': 'yes',
          'sub-font-size': 36,
          'sub-border-size': 2.0,
          ytdl: 'yes',
          cache: 'yes',
          'demuxer-max-bytes': '150MiB',
          'gapless-audio': 'yes',
          replaygain: 'track',
          vid: mode === 'audio' ? 'no' : 'auto',
        },
        observedProperties: OBSERVED_PROPS,
      });
      this.initialized = true;
      return true;
    } catch {
      return false;
    }
  }

  public async loadFile(pathOrUrl: string, startSec = 0): Promise<void> {
    if (startSec > 2) {
      await mpvSetProperty('start', `+${Math.floor(startSec)}`).catch(() => {});
    } else {
      await mpvSetProperty('start', 'none').catch(() => {});
    }
    await mpvCommand('loadfile', [pathOrUrl, 'replace']);
    await mpvSetProperty('pause', false);
  }

  public async setPaused(paused: boolean): Promise<void> {
    await mpvSetProperty('pause', paused);
  }

  public async stop(): Promise<void> {
    if (!this.initialized) return;
    await mpvCommand('stop').catch(() => {});
  }

  public async seekAbsolute(sec: number): Promise<void> {
    await mpvCommand('seek', [Math.max(0, sec), 'absolute']);
  }

  public async setSpeed(rate: number): Promise<void> {
    await mpvSetProperty('speed', Math.max(0.25, Math.min(4.0, rate)));
  }

  public async setVolume(pct: number): Promise<void> {
    await mpvSetProperty('volume', Math.max(0, Math.min(200, Math.round(pct))));
  }

  public async setMute(muted: boolean): Promise<void> {
    await mpvSetProperty('mute', muted);
  }

  public async setAudioTrack(id: number): Promise<void> {
    await mpvSetProperty('aid', id);
  }

  public async setSubTrack(id: number | 'no'): Promise<void> {
    await mpvSetProperty('sid', id);
  }

  public async setSecondarySubTrack(id: number | 'no'): Promise<void> {
    await mpvSetProperty('secondary-sid', id);
  }

  public async setSubDelay(sec: number): Promise<void> {
    await mpvSetProperty('sub-delay', sec);
  }

  public async addSubtitle(pathOrUrl: string): Promise<void> {
    await mpvCommand('sub-add', [pathOrUrl, 'select']);
  }

  public async setAspectRatio(ratio: string): Promise<void> {
    if (ratio === 'fill') {
      await mpvSetProperty('video-aspect-override', -1).catch(() => {});
      await mpvSetProperty('panscan', 1.0).catch(() => {});
    } else if (ratio === 'fit') {
      await mpvSetProperty('panscan', 0.0).catch(() => {});
      await mpvSetProperty('video-aspect-override', -1).catch(() => {});
    } else {
      await mpvSetProperty('panscan', 0.0).catch(() => {});
      await mpvSetProperty('video-aspect-override', ratio).catch(() => {});
    }
  }

  public async setZoom(zoomFactor: number): Promise<void> {
    // mpv video-zoom is log2 scale: 0 = 100%, 0.58 = ~150%
    const logZoom = zoomFactor <= 1 ? 0 : Math.log2(zoomFactor);
    await mpvSetProperty('video-zoom', logZoom);
  }

  public async setBrightness(pct: number): Promise<void> {
    // mpv brightness is -100..100 (0 = 100% normal)
    await mpvSetProperty('brightness', Math.max(-50, Math.min(50, pct - 100)));
  }

  public async setVideoMargins(margins: {
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
  }): Promise<void> {
    await mpvSetVideoMarginRatio(margins).catch(() => {});
  }

  public async getTrackList(): Promise<MpvTrackItem[]> {
    try {
      const raw = await Promise.race([
        mpvGetProperty<MpvTrackItem[]>('track-list', 'node'),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
      ]);
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  public async observe(
    cb: (name: string, data: unknown) => void
  ): Promise<() => void> {
    return mpvObserveProperties(OBSERVED_PROPS, ({ name, data }) => cb(name, data));
  }

  public async destroy(): Promise<void> {
    if (!this.initialized) return;
    this.initialized = false;
    await mpvDestroy().catch(() => {});
  }
}

export const mpvClient = new MpvClientManager();
