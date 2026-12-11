export type MusicProvider = 'jiosaavn' | 'ytmusic' | 'itunes';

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

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
  tracks: Track[];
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

export interface JamRoomState {
  roomCode: string;
  hostId: string;
  participants: JamParticipant[];
  currentTrack: Track | null;
  queue: Track[];
  isPlaying: boolean;
  anchorPositionSec: number;
  anchorServerTimeMs: number;
  version: number;
}

export const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export type EqPresetId =
  | 'flat'
  | 'bass-boost'
  | 'vocal'
  | 'acoustic'
  | 'electronic'
  | 'late-night'
  | 'custom';

export const EQ_PRESETS: Record<Exclude<EqPresetId, 'custom'>, { label: string; gains: number[] }> = {
  flat: { label: 'Flat', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  'bass-boost': { label: 'Bass Boost', gains: [6, 5.5, 4, 2, 0, 0, 1, 2, 2.5, 2] },
  vocal: { label: 'Vocal Clarity', gains: [-2, -1, 0, 2, 4, 4.5, 3, 1.5, 0, -1] },
  acoustic: { label: 'Acoustic', gains: [2.5, 2, 1, 1.5, 2, 1.5, 2.5, 3, 2, 1.5] },
  electronic: { label: 'Electronic', gains: [4.5, 4, 1.5, 0, -1.5, 1, 2.5, 4, 4.5, 5] },
  'late-night': { label: 'Late Night', gains: [-3, -2, 0, 1.5, 2, 1.5, 0.5, -1, -2.5, -3.5] },
};

export interface PlaybackResumeState {
  currentTrack: Track | null;
  queue: Track[];
  positionSec: number;
  volume: number;
  playbackRate: number;
  bassBoostDb: number;
  eqPreset: EqPresetId;
  eqGains: number[];
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  updatedAt: number;
}
