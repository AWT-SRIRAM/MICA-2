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

export const SYNC_WORKER_BASE = 'https://mica-gateway.tgbsri2006.workers.dev';
const SYNC_USER_KEY = 'mica:sync-username';
const SYNC_LIKED_META_KEY = 'mica:sync-liked-meta';
const SYNC_DELETED_PLAYLISTS_KEY = 'mica:sync-deleted-playlists';

export function stripBaseTitle(title: string): string {
  const raw = (title || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!raw) return '';
  const stripped = raw
    .replace(/\s*\([^)]*from\s+[^)]*\)/gi, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/\s+-\s+(?:from|ost|tamil|single|theme|version).*$/i, '')
    .trim();
  return stripped.length >= 3 ? stripped : raw;
}

export function getDeletedPlaylistsMeta(): Record<string, { name: string; deletedAt: number }> {
  try {
    const raw = localStorage.getItem(SYNC_DELETED_PLAYLISTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, { name: string; deletedAt: number }>) : {};
  } catch {
    return {};
  }
}

export function recordPlaylistDeleted(name: string, deletedAt = Date.now()): void {
  const slug = playlistSlug(name);
  if (!slug) return;
  try {
    const meta = getDeletedPlaylistsMeta();
    meta[slug] = { name, deletedAt };
    localStorage.setItem(SYNC_DELETED_PLAYLISTS_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

export function clearPlaylistDeleted(name: string): void {
  const slug = playlistSlug(name);
  if (!slug) return;
  try {
    const meta = getDeletedPlaylistsMeta();
    if (meta[slug]) {
      delete meta[slug];
      localStorage.setItem(SYNC_DELETED_PLAYLISTS_KEY, JSON.stringify(meta));
    }
  } catch {
    // ignore storage errors
  }
}

interface LikedMetaEntry {
  track: Track;
  active: boolean;
  updatedAt: number;
}

export function getLikedSyncMeta(): Record<string, LikedMetaEntry> {
  try {
    const raw = localStorage.getItem(SYNC_LIKED_META_KEY);
    return raw ? (JSON.parse(raw) as Record<string, LikedMetaEntry>) : {};
  } catch {
    return {};
  }
}

export function recordLikedState(track: Track, active: boolean, updatedAt = Date.now()): void {
  if (!isSyncableOnlineTrack(track)) return;
  try {
    const meta = getLikedSyncMeta();
    meta[canonicalTrackKey(track)] = { track, active, updatedAt };
    localStorage.setItem(SYNC_LIKED_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

export interface CanonicalSyncLikedItem {
  track: Track;
  active: boolean;
  updatedAt: number;
}

export interface CanonicalSyncPlaylist {
  name: string;
  description?: string;
  coverUrl?: string;
  tracks: Track[];
  updatedAt: number;
  deletedAt?: number | null;
}

export interface CanonicalSyncHistoryItem {
  track: Track;
  playedAt: number;
}

export interface UsernameSyncSnapshot {
  username?: string;
  liked: Record<string, CanonicalSyncLikedItem>;
  playlists: Record<string, CanonicalSyncPlaylist>;
  history: Record<string, CanonicalSyncHistoryItem>;
  updatedAt: number;
}

export function normalizeSyncUsername(raw: string): string | null {
  const clean = String(raw || '').trim().replace(/^@+/, '');
  return /^[a-zA-Z0-9._-]{3,32}$/.test(clean) ? clean : null;
}

export function getStoredSyncUsername(): string {
  try {
    return localStorage.getItem(SYNC_USER_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredSyncUsername(username: string | null): void {
  try {
    if (!username) localStorage.removeItem(SYNC_USER_KEY);
    else localStorage.setItem(SYNC_USER_KEY, username);
  } catch {
    // ignore storage errors
  }
}

export function isSyncableOnlineTrack(t: Track | null | undefined): t is Track {
  if (!t || !t.title) return false;
  if (String(t.provider) === 'local' || t.artist === 'Opened files') return false;
  const u = (t.streamUrl || t.id || '').toLowerCase();
  if (
    !u ||
    u.startsWith('file://') ||
    u.startsWith('content://') ||
    u.startsWith('blob:') ||
    u.startsWith('/storage/') ||
    u.startsWith('/data/') ||
    /^[a-z]:\\/i.test(u)
  ) {
    return false;
  }
  return true;
}

export function canonicalTrackKey(t: Track): string {
  const rawId = (t.id || '').trim();
  if (rawId && !rawId.startsWith('http') && !rawId.includes('/') && !rawId.includes('\\')) {
    return rawId.includes(':') ? rawId.toLowerCase() : `${t.provider || 'yt'}:${rawId}`.toLowerCase();
  }
  return `meta:${(t.title || '').trim().toLowerCase()}::${(t.artist || '').trim().toLowerCase()}`;
}

export function playlistSlug(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'playlist';
}

export function buildSyncPayload(
  favorites: Track[],
  playlists: Playlist[],
  history: HistoryEntry[],
): Omit<UsernameSyncSnapshot, 'username' | 'updatedAt'> {
  const now = Date.now();
  const meta = getLikedSyncMeta();
  const liked: Record<string, CanonicalSyncLikedItem> = {};
  const activeKeys = new Set<string>();
  for (const t of favorites) {
    if (!isSyncableOnlineTrack(t)) continue;
    const key = canonicalTrackKey(t);
    activeKeys.add(key);
    const ts = meta[key]?.active ? meta[key].updatedAt : now;
    liked[key] = { track: t, active: true, updatedAt: ts };
  }
  for (const [key, entry] of Object.entries(meta)) {
    if (!activeKeys.has(key) && entry && !entry.active && entry.track) {
      liked[key] = { track: entry.track, active: false, updatedAt: entry.updatedAt || now };
    }
  }
  const plMap: Record<string, CanonicalSyncPlaylist> = {};
  for (const pl of playlists) {
    const cleanTracks = (pl.tracks || []).filter(isSyncableOnlineTrack);
    plMap[playlistSlug(pl.name)] = {
      name: pl.name,
      description: pl.description,
      coverUrl: pl.coverUrl,
      tracks: cleanTracks,
      updatedAt: pl.updatedAt || pl.createdAt || now,
    };
  }
  const deletedPls = getDeletedPlaylistsMeta();
  for (const [slug, del] of Object.entries(deletedPls)) {
    if (!plMap[slug] && del?.name) {
      plMap[slug] = {
        name: del.name,
        tracks: [],
        updatedAt: del.deletedAt || now,
        deletedAt: del.deletedAt || now,
      };
    }
  }
  const histMap: Record<string, CanonicalSyncHistoryItem> = {};
  for (const h of history.slice(0, 200)) {
    if (!isSyncableOnlineTrack(h.track)) continue;
    histMap[canonicalTrackKey(h.track)] = { track: h.track, playedAt: h.playedAt || now };
  }
  return { liked, playlists: plMap, history: histMap };
}

export async function mergeCloudSync(
  username: string,
  payload: Omit<UsernameSyncSnapshot, 'username' | 'updatedAt'>,
): Promise<{ snapshot: UsernameSyncSnapshot; etag: string | null }> {
  const res = await fetch(`${SYNC_WORKER_BASE}/sync/${encodeURIComponent(username)}/merge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Sync merge failed (${res.status})`);
  const snapshot = (await res.json()) as UsernameSyncSnapshot;
  return { snapshot, etag: res.headers.get('ETag') };
}

export async function fetchCloudSync(
  username: string,
  etag?: string | null,
): Promise<{ snapshot: UsernameSyncSnapshot | null; etag: string | null; notModified: boolean }> {
  const headers: Record<string, string> = {};
  if (etag) headers['If-None-Match'] = etag;
  const res = await fetch(`${SYNC_WORKER_BASE}/sync/${encodeURIComponent(username)}`, { headers });
  if (res.status === 304) return { snapshot: null, etag: etag ?? null, notModified: true };
  if (!res.ok) throw new Error(`Sync fetch failed (${res.status})`);
  const snapshot = (await res.json()) as UsernameSyncSnapshot;
  return { snapshot, etag: res.headers.get('ETag'), notModified: false };
}
