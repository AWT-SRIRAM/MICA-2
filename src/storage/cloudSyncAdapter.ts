import type { HistoryEntry, PlaybackResumeState, Playlist, Track } from '../shared/types';

export interface CloudLibrarySnapshot {
  favorites: Track[];
  playlists: Playlist[];
  history: HistoryEntry[];
  resumeState: PlaybackResumeState | null;
  syncedAt: number;
}

export interface CloudUser {
  uid: string;
  email: string | null;
  displayName: string | null;
}

/**
 * Clean, decoupled Cloud Sync contract for optional Firebase Auth + Firestore sync.
 * MICA defaults to offline-first IndexedDB storage and activates cloud sync automatically
 * whenever a Firebase sync provider is registered.
 */
export interface CloudSyncAdapter {
  readonly providerName: string;
  readonly isConfigured: boolean;
  getCurrentUser(): CloudUser | null;
  signIn(): Promise<CloudUser>;
  signOut(): Promise<void>;
  pushSnapshot(snapshot: CloudLibrarySnapshot): Promise<void>;
  pullSnapshot(): Promise<CloudLibrarySnapshot | null>;
}

class LocalOfflineSyncAdapter implements CloudSyncAdapter {
  readonly providerName = 'Offline-First IndexedDB';
  readonly isConfigured = false;

  getCurrentUser(): CloudUser | null {
    return null;
  }

  async signIn(): Promise<CloudUser> {
    throw new Error(
      'Optional Firebase Auth + Firestore sync is not attached yet. Your library remains safely persisted offline in IndexedDB.'
    );
  }

  async signOut(): Promise<void> {
    // No-op in offline-first mode
  }

  async pushSnapshot(_snapshot: CloudLibrarySnapshot): Promise<void> {
    // No-op until a FirebaseSyncAdapter is registered
  }

  async pullSnapshot(): Promise<CloudLibrarySnapshot | null> {
    return null;
  }
}

let activeSyncAdapter: CloudSyncAdapter = new LocalOfflineSyncAdapter();

export function getCloudSyncAdapter(): CloudSyncAdapter {
  return activeSyncAdapter;
}

export function registerCloudSyncAdapter(adapter: CloudSyncAdapter): void {
  activeSyncAdapter = adapter;
}
