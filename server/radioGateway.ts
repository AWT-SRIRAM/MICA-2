import type { Track } from '../src/shared/types.js';

export interface RadioStation {
  id: string;
  name: string;
  genre: string;
  country: string;
  streamUrl: string;
  artworkUrl: string;
  bitrate?: string;
}

const CURATED_FOCUS_STATIONS: RadioStation[] = [
  {
    id: 'radio:kodai-fm-100-5',
    name: 'Kodai FM 100.5',
    genre: 'Tamil Nadu • Akashvani 100.5 FM',
    country: 'India',
    streamUrl: 'https://air.pc.cdn.bitgravity.com/air/live/pbaudio051/chunklist.m3u8',
    artworkUrl: '',
    bitrate: 'Live HLS',
  },
  {
    id: 'radio:fcc-coderadio',
    name: 'freeCodeCamp Code Radio',
    genre: 'Focus • Instrumental Beats',
    country: 'Global 24/7',
    streamUrl: 'https://coderadio-admin-v2.freecodecamp.org/listen/coderadio/radio.mp3',
    artworkUrl: '',
    bitrate: '128kbps MP3',
  },
  {
    id: 'radio:nightwave-plaza',
    name: 'Nightwave Plaza',
    genre: 'Synthwave • Vaporwave',
    country: 'Global 24/7',
    streamUrl: 'https://radio.plaza.one/mp3',
    artworkUrl: '',
    bitrate: '128kbps MP3',
  },
];

export function stationToTrack(station: RadioStation): Track {
  return {
    id: station.id,
    provider: 'audius',
    title: station.name,
    artist: `${station.genre} · ${station.country}`,
    album: 'Live Radio',
    language: station.country,
    durationSec: 0,
    artworkUrl: station.artworkUrl,
    streamUrl: station.streamUrl,
    isHls: station.streamUrl.includes('.m3u8'),
    bitrate: station.bitrate || 'Live',
  };
}

export async function searchRadioStations(
  query = '',
  tag = ''
): Promise<{ curated: RadioStation[]; stations: RadioStation[] }> {
  const params = new URLSearchParams({
    limit: '24',
    hidebroken: 'true',
    order: 'clickcount',
    reverse: 'true',
  });
  if (query.trim()) params.set('name', query.trim());
  if (tag.trim()) params.set('tag', tag.trim());

  let stations: RadioStation[] = [];
  const hosts = [
    'https://de1.api.radio-browser.info',
    'https://nl1.api.radio-browser.info',
  ];

  for (const host of hosts) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(`${host}/json/stations/search?${params.toString()}`, {
        signal: controller.signal,
        headers: { 'User-Agent': 'MICA/1.1' },
      });
      clearTimeout(timer);
      if (!res.ok) continue;
      const rows = (await res.json()) as Array<{
        stationuuid?: string;
        name?: string;
        tags?: string;
        country?: string;
        url_resolved?: string;
        favicon?: string;
        bitrate?: number;
      }>;
      if (!Array.isArray(rows)) continue;
      stations = rows
        .filter((r) => Boolean(r.url_resolved && r.url_resolved.startsWith('https://')))
        .map((r) => ({
          id: `radio:${r.stationuuid || r.name || Math.random()}`,
          name: (r.name || 'Live Station').trim(),
          genre: (r.tags || 'Radio').split(',').slice(0, 2).join(' · ') || 'Live Radio',
          country: r.country || 'Global',
          streamUrl: r.url_resolved || '',
          artworkUrl:
            r.favicon && r.favicon.startsWith('https://')
              ? `/api/music/artwork?url=${encodeURIComponent(r.favicon)}`
              : '',
          bitrate: r.bitrate ? `${r.bitrate}kbps` : 'Live',
        }))
        .slice(0, 24);
      if (stations.length > 0) break;
    } catch {
      // try next Radio Browser mirror
    }
  }

  return {
    curated: CURATED_FOCUS_STATIONS,
    stations,
  };
}
