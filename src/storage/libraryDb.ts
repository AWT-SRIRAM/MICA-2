import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  HistoryEntry,
  PlaybackResumeState,
  Playlist,
  Track,
} from '../shared/types';
import { stripBaseTitle } from './cloudSyncAdapter';

interface MicaDbSchema extends DBSchema {
  favorites: {
    key: string;
    value: Track & { favoritedAt: number };
    indexes: { 'by-date': number };
  };
  playlists: {
    key: string;
    value: Playlist;
    indexes: { 'by-updated': number };
  };
  history: {
    key: string;
    value: HistoryEntry;
    indexes: { 'by-played': number };
  };
  meta: {
    key: string;
    value: unknown;
  };
}

let dbPromise: Promise<IDBPDatabase<MicaDbSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<MicaDbSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<MicaDbSchema>('mica-library-v1', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('favorites')) {
          const favStore = db.createObjectStore('favorites', { keyPath: 'id' });
          favStore.createIndex('by-date', 'favoritedAt');
        }
        if (!db.objectStoreNames.contains('playlists')) {
          const plStore = db.createObjectStore('playlists', { keyPath: 'id' });
          plStore.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('history')) {
          const histStore = db.createObjectStore('history', { keyPath: 'id' });
          histStore.createIndex('by-played', 'playedAt');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
      },
    });
  }
  return dbPromise;
}

export async function loadFavorites(): Promise<Track[]> {
  const db = await getDb();
  const rows = await db.getAllFromIndex('favorites', 'by-date');
  return rows.reverse().map(({ favoritedAt: _f, ...track }) => track);
}

export async function toggleFavoriteTrack(track: Track): Promise<boolean> {
  const db = await getDb();
  const existing = await db.get('favorites', track.id);
  if (existing) {
    await db.delete('favorites', track.id);
    return false;
  }
  await db.put('favorites', { ...track, favoritedAt: Date.now() });
  return true;
}

export async function putFavoriteTrack(track: Track): Promise<void> {
  const db = await getDb();
  const existing = await db.get('favorites', track.id);
  await db.put('favorites', {
    ...track,
    favoritedAt: existing?.favoritedAt || Date.now(),
  });
}

export async function deleteFavoriteTrack(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('favorites', id);
}

export async function updateFavoriteTrack(track: Track): Promise<void> {
  const db = await getDb();
  const existing = await db.get('favorites', track.id);
  if (!existing) return;
  await db.put('favorites', {
    ...existing,
    ...track,
    favoritedAt: existing.favoritedAt || Date.now(),
  });
}

export async function loadPlaylists(): Promise<Playlist[]> {
  const db = await getDb();
  const rows = await db.getAllFromIndex('playlists', 'by-updated');
  return rows.reverse();
}

export async function createNewPlaylist(name: string, description?: string): Promise<Playlist> {
  const db = await getDb();
  const now = Date.now();
  const playlist: Playlist = {
    id: `pl_${crypto.randomUUID()}`,
    name: name.trim().slice(0, 60) || 'Untitled Playlist',
    description: description?.trim().slice(0, 140),
    createdAt: now,
    updatedAt: now,
    tracks: [],
  };
  await db.put('playlists', playlist);
  return playlist;
}

export async function createPlaylistWithTracks(
  name: string,
  tracks: Track[],
  description?: string,
  meta?: { sourceKey?: string; coverUrl?: string }
): Promise<Playlist> {
  const db = await getDb();
  const now = Date.now();
  const seen = new Set<string>();
  const seenTitles = new Set<string>();
  const uniqueTracks: Track[] = [];
  for (const t of tracks) {
    if (!t?.id || seen.has(t.id)) continue;
    const base = stripBaseTitle(t.title || '');
    if (base && seenTitles.has(base)) continue;
    seen.add(t.id);
    if (base) seenTitles.add(base);
    uniqueTracks.push(t);
  }
  const playlist: Playlist = {
    id: `pl_${crypto.randomUUID()}`,
    name: name.trim().slice(0, 60) || 'Imported Playlist',
    description: description?.trim().slice(0, 140),
    sourceKey: meta?.sourceKey,
    coverUrl: meta?.coverUrl,
    createdAt: now,
    updatedAt: now,
    tracks: uniqueTracks,
  };
  await db.put('playlists', playlist);
  return playlist;
}

export async function renameExistingPlaylist(id: string, name: string): Promise<Playlist | null> {
  const db = await getDb();
  const pl = await db.get('playlists', id);
  if (!pl) return null;
  const updated: Playlist = {
    ...pl,
    name: name.trim().slice(0, 60) || pl.name,
    updatedAt: Date.now(),
  };
  await db.put('playlists', updated);
  return updated;
}

export async function deleteExistingPlaylist(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('playlists', id);
}

export async function addTrackToExistingPlaylist(
  playlistId: string,
  track: Track
): Promise<Playlist | null> {
  const db = await getDb();
  const pl = await db.get('playlists', playlistId);
  if (!pl) return null;
  if (pl.tracks.some((t) => t.id === track.id)) return pl;
  const updated: Playlist = {
    ...pl,
    tracks: [...pl.tracks, track],
    updatedAt: Date.now(),
  };
  await db.put('playlists', updated);
  return updated;
}

export async function bulkAddTracksToPlaylist(
  playlistId: string,
  tracks: Track[]
): Promise<Playlist | null> {
  const db = await getDb();
  const pl = await db.get('playlists', playlistId);
  if (!pl) return null;
  const seen = new Set<string>();
  const seenTitles = new Set<string>();
  const dedupedExisting: Track[] = [];
  for (const t of pl.tracks) {
    if (!t?.id || seen.has(t.id)) continue;
    const base = stripBaseTitle(t.title || '');
    if (base && seenTitles.has(base)) continue;
    seen.add(t.id);
    if (base) seenTitles.add(base);
    dedupedExisting.push(t);
  }
  const toAdd: Track[] = [];
  for (const t of tracks) {
    if (!t?.id || seen.has(t.id)) continue;
    const base = stripBaseTitle(t.title || '');
    if (base && seenTitles.has(base)) continue;
    seen.add(t.id);
    if (base) seenTitles.add(base);
    toAdd.push(t);
  }
  if (toAdd.length === 0 && dedupedExisting.length === pl.tracks.length) return pl;
  const updated: Playlist = {
    ...pl,
    tracks: [...dedupedExisting, ...toAdd],
    updatedAt: Date.now(),
  };
  await db.put('playlists', updated);
  return updated;
}

export async function removeTrackFromExistingPlaylist(
  playlistId: string,
  trackId: string
): Promise<Playlist | null> {
  const db = await getDb();
  const pl = await db.get('playlists', playlistId);
  if (!pl) return null;
  const updated: Playlist = {
    ...pl,
    tracks: pl.tracks.filter((t) => t.id !== trackId),
    updatedAt: Date.now(),
  };
  await db.put('playlists', updated);
  return updated;
}

export async function updatePlaylistTracksMeta(
  playlistId: string,
  updatedById: Map<string, Track>
): Promise<Playlist | null> {
  if (updatedById.size === 0) return null;
  const db = await getDb();
  const pl = await db.get('playlists', playlistId);
  if (!pl) return null;
  let changed = false;
  const nextTracks = pl.tracks.map((tr) => {
    const u = updatedById.get(tr.id);
    if (!u) return tr;
    changed = true;
    return u;
  });
  if (!changed) return pl;
  const firstArt = nextTracks.find((t) => t.artworkUrl)?.artworkUrl;
  const updated: Playlist = {
    ...pl,
    coverUrl: pl.coverUrl || firstArt,
    tracks: nextTracks,
    updatedAt: Date.now(),
  };
  await db.put('playlists', updated);
  return updated;
}

export async function loadHistory(limit = 40): Promise<HistoryEntry[]> {
  const db = await getDb();
  const rows = await db.getAllFromIndex('history', 'by-played');
  return rows.reverse().slice(0, limit);
}

export async function appendHistoryTrack(track: Track): Promise<void> {
  const db = await getDb();
  const entry: HistoryEntry = {
    id: `${track.id}`,
    track,
    playedAt: Date.now(),
  };
  await db.put('history', entry);
  // Trim history beyond 80 unique tracks
  const all = await db.getAllFromIndex('history', 'by-played');
  if (all.length > 80) {
    const excess = all.slice(0, all.length - 80);
    const tx = db.transaction('history', 'readwrite');
    for (const item of excess) {
      await tx.store.delete(item.id);
    }
    await tx.done;
  }
}

export async function bulkAppendHistoryTracks(
  items: Array<{ track: Track; playedAt?: number }>
): Promise<void> {
  if (items.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('history', 'readwrite');
  for (const { track, playedAt } of items.slice(-80)) {
    if (!track?.id) continue;
    await tx.store.put({
      id: `${track.id}`,
      track,
      playedAt: playedAt || Date.now(),
    });
  }
  await tx.done;
  const all = await db.getAllFromIndex('history', 'by-played');
  if (all.length > 80) {
    const excess = all.slice(0, all.length - 80);
    const delTx = db.transaction('history', 'readwrite');
    for (const item of excess) {
      await delTx.store.delete(item.id);
    }
    await delTx.done;
  }
}

export async function clearAllHistory(): Promise<void> {
  const db = await getDb();
  await db.clear('history');
}

export async function saveResumeState(state: PlaybackResumeState): Promise<void> {
  const db = await getDb();
  await db.put('meta', state, 'resume_state');
}

export async function loadResumeState(): Promise<PlaybackResumeState | null> {
  const db = await getDb();
  const stored = await db.get('meta', 'resume_state');
  return (stored as PlaybackResumeState | undefined) ?? null;
}
