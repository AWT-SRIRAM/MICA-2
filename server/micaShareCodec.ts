import zlib from 'node:zlib';
import type { MicaShareDecodeResult, Track } from '../src/shared/types.js';
import { unifiedMusicSearch } from './musicGateway.js';

const MAX_DECOMPRESSED_BYTES = 256 * 1024; // 256 KB decompression bomb cap

function cleanTabField(val: string): string {
  return val.replace(/[\t\r\n]+/g, ' ').trim();
}

function inflateRawBounded(buffer: Buffer): Buffer {
  return zlib.inflateRawSync(buffer, { maxOutputLength: MAX_DECOMPRESSED_BYTES });
}

function deflateRawBase64Url(text: string): string {
  const compressed = zlib.deflateRawSync(Buffer.from(text, 'utf8'), { level: 9 });
  return compressed.toString('base64url');
}

/**
 * Mirrors MICA Android YourLibraryScreen.kt encodeMicaSongPayload:
 * Raw deflate (nowrap=true) + unpadded Base64URL on "title\tartist\tthumbUrl\tvideoId"
 */
export function encodeMicaSongShare(track: {
  title: string;
  artist: string;
  artworkUrl?: string;
  id?: string;
}): { code: string; caption: string; fullShareText: string } {
  const title = cleanTabField(track.title || 'Untitled');
  const artist = cleanTabField(track.artist || 'Unknown Artist');
  let thumb = cleanTabField(track.artworkUrl || '');
  // Avoid leaking internal proxy paths when sharing with Android
  if (thumb.startsWith('/api/music/artwork?url=')) {
    try {
      thumb = decodeURIComponent(thumb.slice('/api/music/artwork?url='.length));
    } catch {
      thumb = '';
    }
  }
  const videoId =
    track.id?.startsWith('ytmusic:') || track.id?.startsWith('invidious:')
      ? cleanTabField(track.id.split(':')[1] || '')
      : '';

  const rawPayload = `${title}\t${artist}\t${thumb}\t${videoId}`;
  const code = `MICA:SONG:${deflateRawBase64Url(rawPayload)}`;
  const caption = `Now playing: ${title} - ${artist}`;
  return {
    code,
    caption,
    fullShareText: `${caption}\n${code}`,
  };
}

/**
 * Mirrors MICA Android YourLibraryScreen.kt encodeMicaPlaylistPayload:
 * Line 0: playlist name
 * Lines 1..N: "q\ttitle\tartist" (or "s\tid\ttitle\tartist" for JioSaavn IDs)
 */
export function encodeMicaPlaylistShare(playlist: {
  name: string;
  tracks: Array<{ id?: string; title: string; artist: string }>;
}): { code: string; caption: string; fullShareText: string } {
  const name = cleanTabField(playlist.name || 'MICA Playlist');
  const lines: string[] = [name];
  for (const t of playlist.tracks.slice(0, 100)) {
    const title = cleanTabField(t.title || '');
    const artist = cleanTabField(t.artist || '');
    if (!title) continue;
    if (t.id && t.id.startsWith('jiosaavn:')) {
      const saavnId = cleanTabField(t.id.slice('jiosaavn:'.length));
      lines.push(`s\t${saavnId}\t${title}\t${artist}`);
    } else {
      lines.push(`q\t${title}\t${artist}`);
    }
  }
  const code = `MICA:PLAYLIST:${deflateRawBase64Url(lines.join('\n'))}`;
  const caption = `MICA Playlist: ${name} (${lines.length - 1} tracks)`;
  return {
    code,
    caption,
    fullShareText: `${caption}\n${code}`,
  };
}

export interface ExtractedShareToken {
  kind: 'song' | 'playlist';
  payload: string;
}

/**
 * Extracts MICA:SONG:<b64>, MICA:PLAYLIST:<b64>, mica://, or
 * https://awt-sriram.github.io/MICA/s/#... /p/#... deep links from pasted share text.
 */
export function extractMicaShareToken(rawInput: string): ExtractedShareToken | null {
  const text = rawInput.trim();
  if (!text) return null;

  const songDirect = /MICA:SONG:([A-Za-z0-9_-]+)/i.exec(text);
  if (songDirect) return { kind: 'song', payload: songDirect[1] };

  const playlistDirect = /MICA:PLAYLIST:([A-Za-z0-9_-]+)/i.exec(text);
  if (playlistDirect) return { kind: 'playlist', payload: playlistDirect[1] };

  // Android / Web deep link formats:
  // https://awt-sriram.github.io/MICA/s/#<payload>
  // https://awt-sriram.github.io/MICA/p/#<payload>
  // mica://song/<payload> or mica://playlist/<payload> or #s=<payload> / #p=<payload>
  const songLink =
    /(?:\/s\/#([A-Za-z0-9_-]+)|mica:\/\/song\/([A-Za-z0-9_-]+)|#s=([A-Za-z0-9_-]+))/i.exec(text);
  if (songLink) {
    return { kind: 'song', payload: songLink[1] || songLink[2] || songLink[3] };
  }

  const playlistLink =
    /(?:\/p\/#([A-Za-z0-9_-]+)|mica:\/\/playlist\/([A-Za-z0-9_-]+)|#p=([A-Za-z0-9_-]+))/i.exec(
      text
    );
  if (playlistLink) {
    return { kind: 'playlist', payload: playlistLink[1] || playlistLink[2] || playlistLink[3] };
  }

  return null;
}

function decodeBase64UrlToBuffer(b64url: string): Buffer {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

function decodePayloadText(b64url: string): string {
  const bytes = decodeBase64UrlToBuffer(b64url);
  // Primary: MICA Android raw deflate (nowrap=true)
  try {
    return inflateRawBounded(bytes).toString('utf8');
  } catch {
    // Fallback 1: standard zlib inflate
    try {
      return zlib.inflateSync(bytes, { maxOutputLength: MAX_DECOMPRESSED_BYTES }).toString('utf8');
    } catch {
      // Fallback 2: uncompressed UTF-8 JSON (backwards compatible with legacy MICA Web codes)
      return bytes.toString('utf8');
    }
  }
}

export async function decodeAndResolveMicaShare(
  rawInput: string
): Promise<MicaShareDecodeResult> {
  const token = extractMicaShareToken(rawInput);
  if (!token) {
    throw new Error(
      'Unrecognized MICA share code. Paste a MICA:SONG:..., MICA:PLAYLIST:..., or MICA deep link.'
    );
  }

  const decodedText = decodePayloadText(token.payload);

  if (token.kind === 'song') {
    // Support JSON legacy or Android TSV: "title\tartist\tthumbUrl\tvideoId"
    let title = '';
    let artist = '';
    let videoId = '';

    if (decodedText.trim().startsWith('{')) {
      const parsed = JSON.parse(decodedText) as { title?: string; artist?: string; videoId?: string };
      title = parsed.title || '';
      artist = parsed.artist || '';
      videoId = parsed.videoId || '';
    } else {
      const parts = decodedText.split('\t');
      title = (parts[0] || '').trim();
      artist = (parts[1] || '').trim();
      videoId = (parts[3] || '').trim();
    }

    const query = `${title} ${artist}`.trim();
    if (!query && !videoId) {
      throw new Error('Shared song code contained no track details.');
    }

    let resolved: Track | null = null;
    if (query) {
      const found = await unifiedMusicSearch(query, 'all', 3);
      resolved = found.tracks[0] || null;
    }
    if (!resolved && videoId && /^[a-zA-Z0-9_-]{8,16}$/.test(videoId)) {
      resolved = {
        id: `ytmusic:${videoId}`,
        provider: 'ytmusic',
        title: title || 'Shared Track',
        artist: artist || 'MICA Share',
        album: 'Shared Song',
        language: 'Global',
        durationSec: 0,
        artworkUrl: `/api/music/artwork?url=${encodeURIComponent(
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
        )}`,
        streamUrl: `/api/music/yt-stream/${encodeURIComponent(videoId)}`,
        bitrate: 'Opus / M4A',
      };
    }

    return {
      kind: 'song',
      name: resolved?.title || title,
      song: resolved,
      tracks: resolved ? [resolved] : [],
      rawCount: 1,
    };
  }

  // Playlist decode: legacy JSON or Android raw-deflate TSV
  const trimmed = decodedText.trim();
  if (trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as {
      name?: string;
      tracks?: Array<Track & { title?: string; artist?: string }>;
    };
    const name = (parsed.name || 'Imported Playlist').slice(0, 60);
    const items = Array.isArray(parsed.tracks) ? parsed.tracks.slice(0, 30) : [];
    const resolvedTracks: Track[] = [];
    for (const item of items) {
      if (item.streamUrl && item.title) {
        resolvedTracks.push(item as Track);
      } else if (item.title) {
        const res = await unifiedMusicSearch(`${item.title} ${item.artist || ''}`.trim(), 'all', 1);
        if (res.tracks[0]) resolvedTracks.push(res.tracks[0]);
      }
    }
    return {
      kind: 'playlist',
      name,
      tracks: resolvedTracks,
      rawCount: items.length,
    };
  }

  const lines = decodedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    throw new Error('Shared playlist code is empty.');
  }

  const playlistName = lines[0].slice(0, 64) || 'Shared MICA Playlist';
  const entryLines = lines.slice(1, 101); // Resolve up to 100 tracks cleanly in batches

  const resolvedList: Array<Track | null> = [];
  for (let i = 0; i < entryLines.length; i += 10) {
    const batch = entryLines.slice(i, i + 10);
    const batchRes = await Promise.all(
      batch.map(async (line) => {
        const cols = line.split('\t');
        const kind = cols[0];
        let query = '';
        if (kind === 'q') {
          query = `${cols[1] || ''} ${cols[2] || ''}`.trim();
        } else if (kind === 's') {
          // s\tsaavnId\ttitle\tartist
          query = `${cols[2] || ''} ${cols[3] || ''}`.trim() || cols[1] || '';
        } else if (kind.startsWith('http')) {
          query = cols[1] || '';
        } else {
          query = cols.join(' ').trim();
        }
        if (!query) return null;
        try {
          const found = await unifiedMusicSearch(query, 'all', 1);
          return found.tracks[0] || null;
        } catch {
          return null;
        }
      })
    );
    resolvedList.push(...batchRes);
  }

  const tracks = resolvedList.filter((t): t is Track => Boolean(t));
  return {
    kind: 'playlist',
    name: playlistName,
    tracks,
    rawCount: entryLines.length,
  };
}
