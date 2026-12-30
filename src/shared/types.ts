export type MusicProvider = 'jiosaavn' | 'ytmusic' | 'invidious' | 'audius' | 'itunes';

export type MicaThemeId =
  | 'rose'
  | 'dark-liquid-glass'
  | 'dark'
  | 'white-liquid-glass'
  | 'light';

export type NormalizationMode = 'off' | 'normal' | 'quiet';

export type AudioSourceMode = 'yt-iframe' | 'jiosaavn';

export interface AudioStreamInfo {
  source: string;
  codec: string;
  bitrateKbps: number | null;
  path: 'native' | 'webaudio' | 'fallback' | 'iframe';
  urlPath: string;
  label: string;
}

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
  isLive?: boolean;
  bitrate?: string;
  /** Optional loudness metadata for attenuation-first normalization (-14 LUFS target). */
  loudnessDb?: number;
  replayGainDb?: number;
  replayGainPeak?: number;
  albumGainDb?: number;
  albumPeak?: number;
  r128TrackGain?: number;
  albumId?: string;
  trackNumber?: number;
  /** Non-empty when requested source (e.g. YouTube Opus) fell back to another source. */
  fallbackReason?: string;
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

export interface PlaybackResumeState {
  currentTrack: Track | null;
  queue: Track[];
  positionSec: number;
  volume: number;
  playbackRate: number;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  updatedAt: number;
}
