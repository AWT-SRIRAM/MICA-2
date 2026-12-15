import type { MicaShareDecodeResult, Playlist, Track } from '../shared/types';

function cleanTabField(val: string): string {
  return val.replace(/[\t\r\n]+/g, ' ').trim();
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deflateRawBase64Url(text: string): Promise<string> {
  const input = new TextEncoder().encode(text);
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const bufPromise = new Response(cs.readable).arrayBuffer();
      const writer = cs.writable.getWriter();
      void writer.write(input).then(() => writer.close());
      const buf = await Promise.race([
        bufPromise,
        new Promise<ArrayBuffer>((_, rej) => setTimeout(() => rej(new Error('timeout')), 1500)),
      ]);
      return bytesToBase64Url(new Uint8Array(buf));
    } catch {
      // fallback to uncompressed base64url
    }
  }
  return bytesToBase64Url(input);
}

async function inflateRawText(b64url: string): Promise<string> {
  const bytes = base64UrlToBytes(b64url);
  if (typeof DecompressionStream !== 'undefined') {
    for (const fmt of ['deflate-raw', 'deflate'] as const) {
      try {
        const ds = new DecompressionStream(fmt);
        const bufPromise = new Response(ds.readable).arrayBuffer();
        const writer = ds.writable.getWriter();
        void writer.write(bytes as unknown as BufferSource).then(() => writer.close());
        const buf = await Promise.race([
          bufPromise,
          new Promise<ArrayBuffer>((_, rej) => setTimeout(() => rej(new Error('timeout')), 1500)),
        ]);
        return new TextDecoder().decode(buf);
      } catch {
        // try next format
      }
    }
  }
  return new TextDecoder().decode(bytes);
}

export async function encodeMicaSongShareClient(track: {
  title: string;
  artist: string;
  artworkUrl?: string;
  id?: string;
}): Promise<{ code: string; caption: string; fullShareText: string }> {
  const title = cleanTabField(track.title || 'Untitled');
  const artist = cleanTabField(track.artist || 'Unknown Artist');
  let thumb = cleanTabField(track.artworkUrl || '');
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
  const payload = `${title}\t${artist}\t${thumb}\t${videoId}`;
  const token = await deflateRawBase64Url(payload);
  const code = `MICA:SONG:${token}`;
  const origin =
    typeof window !== 'undefined' && window.location?.origin?.startsWith('http')
      ? window.location.origin
      : 'https://mica-gateway.tgbsri2006.workers.dev';
  const shareUrl = `${origin}/#s=${token}`;
  const caption = `Now playing: ${title} - ${artist}`;
  return { code, caption, fullShareText: `${caption}\n${shareUrl}\n${code}` };
}

export async function encodeMicaPlaylistShareClient(playlist: {
  name: string;
  tracks: Array<{ id?: string; title: string; artist: string }>;
}): Promise<{ code: string; caption: string; fullShareText: string }> {
  const name = cleanTabField(playlist.name || 'MICA Playlist');
  const lines: string[] = [name];
  for (const t of playlist.tracks.slice(0, 100)) {
    const title = cleanTabField(t.title || '');
    const artist = cleanTabField(t.artist || '');
    if (!title) continue;
    if (t.id && t.id.startsWith('jiosaavn:')) {
      lines.push(`s\t${cleanTabField(t.id.slice('jiosaavn:'.length))}\t${title}\t${artist}`);
    } else {
      lines.push(`q\t${title}\t${artist}`);
    }
  }
  const code = `MICA:PLAYLIST:${await deflateRawBase64Url(lines.join('\n'))}`;
  const caption = `MICA Playlist: ${name} (${lines.length - 1} tracks)`;
  return { code, caption, fullShareText: `${caption}\n${code}` };
}

function extractShareToken(rawInput: string): { kind: 'song' | 'playlist'; payload: string } | null {
  const text = rawInput.trim();
  if (!text) return null;
  const songDirect = /MICA:SONG:([A-Za-z0-9_-]+)/i.exec(text);
  if (songDirect) return { kind: 'song', payload: songDirect[1] };
  const plDirect = /MICA:PLAYLIST:([A-Za-z0-9_-]+)/i.exec(text);
  if (plDirect) return { kind: 'playlist', payload: plDirect[1] };
  const songLink = /(?:\/s\/#([A-Za-z0-9_-]+)|mica:\/\/song\/([A-Za-z0-9_-]+)|#s=([A-Za-z0-9_-]+))/i.exec(text);
  if (songLink) return { kind: 'song', payload: songLink[1] || songLink[2] || songLink[3] };
  const plLink = /(?:\/p\/#([A-Za-z0-9_-]+)|mica:\/\/playlist\/([A-Za-z0-9_-]+)|#p=([A-Za-z0-9_-]+))/i.exec(text);
  if (plLink) return { kind: 'playlist', payload: plLink[1] || plLink[2] || plLink[3] };
  return null;
}

async function resolveTrackByQuery(query: string): Promise<Track | null> {
  try {
    const res = await fetch(`/api/music/search?q=${encodeURIComponent(query)}&limit=5`);
    if (!res.ok) return null;
    const data = (await res.json()) as { tracks?: Track[] };
    return Array.isArray(data.tracks) && data.tracks.length > 0 ? data.tracks[0] : null;
  } catch {
    return null;
  }
}

export async function decodeMicaShareClient(rawCode: string): Promise<MicaShareDecodeResult | null> {
  const token = extractShareToken(rawCode);
  if (!token) return null;
  const decoded = await inflateRawText(token.payload);

  if (token.kind === 'song') {
    const [title = '', artist = ''] = decoded.split('\t');
    const q = `${title} ${artist}`.trim();
    const song = q ? await resolveTrackByQuery(q) : null;
    if (!song) return null;
    return {
      kind: 'song',
      song,
      tracks: [song],
      rawCount: 1,
    };
  }

  const lines = decoded.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return null;
  const name = lines[0].trim() || 'Shared MICA Playlist';
  const queries = lines.slice(1, 26).map((line) => {
    const cols = line.split('\t');
    return cols[0] === 's' ? `${cols[2] || ''} ${cols[3] || ''}`.trim() : `${cols[1] || ''} ${cols[2] || ''}`.trim();
  });
  const resolved = (await Promise.all(queries.filter(Boolean).map(resolveTrackByQuery))).filter(
    (t): t is Track => Boolean(t)
  );
  return {
    kind: 'playlist',
    name,
    tracks: resolved,
    rawCount: lines.length - 1,
  };
}
