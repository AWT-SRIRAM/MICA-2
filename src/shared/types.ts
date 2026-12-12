export type MusicProvider = 'jiosaavn' | 'ytmusic' | 'invidious' | 'audius' | 'itunes';

export type MicaThemeId =
  | 'dark-liquid-glass'
  | 'dark'
  | 'white-liquid-glass'
  | 'light';

export interface Track {
  id: string;
  provider: MusicProvider;
  title: string;
  artist: string;
  album: string;
  language: string;
  durationSec: number;
  artworkUrl: string;
  streamUrl: string;
  releaseYear?: string;
  isHls?: boolean;
  bitrate?: string;
}

export interface SpotifyImportResult {
  title: string;
  author: string;
  artworkUrl: string;
  totalCount: number;
  tracks: Track[];
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  sourceKey?: string;
  coverUrl?: string;
  createdAt: number;
  updatedAt: number;
  tracks: Track[];
}

export interface OnlinePlaylist {
  id: string;
  key: string;
  title: string;
  subtitle: string;
  coverUrl: string;
  searchQuery: string;
  songCount: number;
}

export interface HistoryEntry {
  id: string;
  track: Track;
  playedAt: number;
}

export interface LyricLine {
  timeSec: number;
  text: string;
}

export interface LyricsPayload {
  synced: boolean;
  lines: LyricLine[];
  plainLyrics?: string;
  source: string;
}

export interface AiAccessStatus {
  unlocked: boolean;
  configuredViaEnv: boolean;
  needsSetup: boolean;
  expiresAt?: number;
}

export interface AiSetupPayload {
  secret: string;
  otpauthUrl: string;
  qrDataUrl: string;
}

export interface AiDiscoverySection {
  headline: string;
  moodSummary: string;
  language: string;
  mood: string;
  recommendations: Array<{
    title: string;
    artist: string;
    reason: string;
    track: Track | null;
  }>;
}

export interface JamParticipant {
  id: string;
  name: string;
  role: 'host' | 'listener';
  joinedAt: number;
}

export type JamBridgeMode = 'ws' | 'android-ntfy';

export interface JamRoomState {
  roomCode: string;
  hostId: string;
  bridgeMode?: JamBridgeMode;
  participants: JamParticipant[];
  currentTrack: Track | null;
  queue: Track[];
  isPlaying: boolean;
  anchorPositionSec: number;
  anchorServerTimeMs: number;
  version: number;
}

export interface StreamQualityOption {
  label: string;
  url: string;
  mimeType?: string;
}

export interface ResolvedStreamPayload {
  kind: 'direct-video' | 'hls' | 'youtube-shield' | 'audio';
  originalUrl: string;
  streamUrl: string;
  embedUrl?: string;
  videoId?: string;
  title: string;
  author: string;
  artworkUrl: string;
  durationSec: number;
  qualities?: StreamQualityOption[];
  audioTrack?: Track | null;
  providerLabel: string;
}

export interface YouTubeVideoResult {
  videoId: string;
  title: string;
  author: string;
  durationSec: number;
  thumbnailUrl: string;
  viewsText?: string;
  watchUrl: string;
}

export interface SubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
}

export interface MicaShareDecodeResult {
  kind: 'song' | 'playlist';
  name?: string;
  song?: Track | null;
  tracks: Track[];
  rawCount: number;
}

export const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const FIVE_BAND_LABELS = ['60 Hz', '230 Hz', '910 Hz', '3.6 kHz', '14 kHz'] as const;

/**
 * Exact 14 acoustic presets mirrored from MICA Android AudioEffects.kt
 */
export type EqPresetId =
  | 'original'
  | 'clear-voice'
  | 'clarity'
  | 'bass-boost'
  | 'treble-boost'
  | 'movie'
  | 'music'
  | 'classical'
  | 'dance'
  | 'rock'
  | 'headphones'
  | 'deep-bass'
  | 'cinematic-spatial'
  | 'night-mode'
  | 'custom';

export const EQ_PRESETS: Record<Exclude<EqPresetId, 'custom'>, { label: string; gains: number[] }> = {
  original: { label: 'Original', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  'clear-voice': {
    label: 'Clear Voice',
    gains: [-3, -2.5, -1, 0.5, 2.5, 4.5, 5.5, 4.5, 2.5, 0.5],
  },
  clarity: { label: 'Clarity', gains: [-2, -1, 0, 1, 2, 3.5, 4.5, 4.5, 3, 1.5] },
  'bass-boost': { label: 'Bass Boost', gains: [5, 4, 3, 1, 0, -1, -1, 0, 0, 0] },
  'treble-boost': { label: 'Treble Boost', gains: [0, 0, -1, -1, 0, 1, 2, 3, 4, 4] },
  movie: { label: 'Movie', gains: [1, 0.5, -0.5, 0.5, 2, 4, 3.5, 2.5, 2, 1.5] },
  music: { label: 'Music', gains: [3, 2, 0, -1, -1, 0, 1, 2, 3, 2] },
  classical: { label: 'Classical', gains: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4] },
  dance: { label: 'Dance', gains: [5, 4, 1, 0, 0, -2, 2, 3, 4, 3] },
  rock: { label: 'Rock', gains: [4, 3, 2, 1, -1, -1, 1, 3, 4, 4] },
  headphones: {
    label: 'Headphones',
    gains: [4.8, 11.2, 5.6, -3.2, -2.4, 1.6, 4.8, 9.6, 12, 12],
  },
  'deep-bass': { label: 'Deep Bass', gains: [6, 5, 3.5, 1.5, 0, -1, 0, 1, 1, 1] },
  'cinematic-spatial': {
    label: 'Cinematic Spatial',
    gains: [2, 1, 0, -1, 0, 1.5, 2, 3, 4.5, 4.5],
  },
  'night-mode': { label: 'Night Mode', gains: [-3, -2, 0, 2.5, 4, 4.5, 3, 1, -1, -3] },
};

/**
 * Computes effective 10-band gains with proportional Bass Boost (0..100%)
 * and automatic anti-clipping preamp attenuation, matching MICA Android AudioEffects.kt.
 */
export function computeEffectiveEq(baseGains: number[], bassBoostPercent: number): {
  effectiveGains: number[];
  preampDb: number;
} {
  const boost = Math.max(0, Math.min(100, bassBoostPercent));
  const extra = 6 * (boost / 100);
  const effectiveGains = EQ_BANDS.map((_, idx) => {
    const base = Math.max(-12, Math.min(12, baseGains[idx] ?? 0));
    const add = idx === 0 ? extra : idx === 1 ? extra * 0.65 : idx === 2 ? extra * 0.3 : 0;
    return Math.max(-12, Math.min(12, base + add));
  });
  const peak = Math.max(0, ...effectiveGains);
  return {
    effectiveGains,
    preampDb: Number((-peak).toFixed(1)),
  };
}

export interface PlaybackResumeState {
  currentTrack: Track | null;
  queue: Track[];
  positionSec: number;
  volume: number;
  playbackRate: number;
  bassBoostPercent: number;
  tenBandMode: boolean;
  eqPreset: EqPresetId;
  eqGains: number[];
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  updatedAt: number;
}
