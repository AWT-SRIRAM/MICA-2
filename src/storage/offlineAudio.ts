import type { Track } from '../shared/types';

const OFFLINE_CACHE_NAME = 'mica-offline-audio-v1';
const OFFLINE_META_KEY = 'mica:offline_tracks_v1';

export function loadOfflineTracks(): Track[] {
  try {
    const raw = localStorage.getItem(OFFLINE_META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Track[];
    return Array.isArray(parsed) ? parsed.filter((t) => Boolean(t?.id && t?.streamUrl)) : [];
  } catch {
    return [];
  }
}

function saveOfflineTracksList(list: Track[]): void {
  try {
    localStorage.setItem(OFFLINE_META_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

export async function saveTrackOffline(track: Track): Promise<Track[]> {
  if (typeof caches !== 'undefined' && track.streamUrl) {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const res = await fetch(track.streamUrl);
    if (!res.ok) throw new Error('Unable to download audio stream');
    await cache.put(track.streamUrl, res);
    if (track.artworkUrl) {
      try {
        const artRes = await fetch(track.artworkUrl);
        if (artRes.ok) await cache.put(track.artworkUrl, artRes);
      } catch {
        // artwork cache is best-effort
      }
    }
  }
  const existing = loadOfflineTracks().filter((t) => t.id !== track.id);
  const next = [track, ...existing];
  saveOfflineTracksList(next);
  return next;
}

export async function removeOfflineTrack(track: Track): Promise<Track[]> {
  if (typeof caches !== 'undefined' && track.streamUrl) {
    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      await cache.delete(track.streamUrl);
    } catch {
      // ignore
    }
  }
  const next = loadOfflineTracks().filter((t) => t.id !== track.id);
  saveOfflineTracksList(next);
  return next;
}
