import React, { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';
import type { Track } from '../shared/types';
import { resolveGatewayUrl } from '../platform/adapter';

interface TrackArtworkProps {
  src?: string;
  alt: string;
  trackId?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

const DIRECT_CDN_HOSTS = [
  'i.ytimg.com/',
  'c.saavncdn.com/',
  'lh3.googleusercontent.com/',
  'mzstatic.com/',
];

const ARTIST_PORTRAIT_FRAGMENTS = ['/artists/'];

function isArtistPortraitUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return ARTIST_PORTRAIT_FRAGMENTS.some((frag) => lower.includes(frag));
}

function isDirectCdn(url: string): boolean {
  const lower = url.toLowerCase();
  return !isArtistPortraitUrl(url) && DIRECT_CDN_HOSTS.some((h) => lower.includes(h));
}

function unwrapArtworkProxy(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    if (url.startsWith('/api/music/artwork?')) {
      const params = new URLSearchParams(url.slice(url.indexOf('?') + 1));
      const inner = params.get('url');
      if (inner && /^https?:\/\//i.test(inner)) return inner;
    }
  } catch {
    // ignore malformed URL
  }
  return undefined;
}

function resolveArtworkCandidate(src?: string, trackId?: string, stage = 0): string {
  const safeSrc = src && !isArtistPortraitUrl(src) ? src : undefined;
  const directInner = unwrapArtworkProxy(safeSrc);
  if (safeSrc) {
    if (stage === 0) {
      if (safeSrc.startsWith('/api/')) {
        return resolveGatewayUrl(safeSrc);
      }
      if (
        safeSrc.startsWith('/') ||
        safeSrc.startsWith('data:') ||
        safeSrc.startsWith('blob:') ||
        isDirectCdn(safeSrc)
      ) {
        return safeSrc;
      }
      if (safeSrc.startsWith('https://') || safeSrc.startsWith('http://')) {
        return resolveGatewayUrl(`/api/music/artwork?url=${encodeURIComponent(safeSrc)}`);
      }
      return safeSrc;
    }

    if (stage === 1) {
      if (directInner && !isArtistPortraitUrl(directInner)) {
        return directInner;
      }
      if (safeSrc.startsWith('https://') || safeSrc.startsWith('http://')) {
        return isDirectCdn(safeSrc)
          ? resolveGatewayUrl(`/api/music/artwork?url=${encodeURIComponent(safeSrc)}`)
          : safeSrc;
      }
    }
  }

  if (stage <= 2 && trackId) {
    const ytMatch = trackId.match(/(?:yt:|ytmusic:)?([a-zA-Z0-9_-]{11})$/);
    if (ytMatch) {
      return `https://i.ytimg.com/vi/${ytMatch[1]}/hqdefault.jpg`;
    }
  }

  return '';
}

const titleArtworkCache = new Map<string, string>();
const titleArtworkInFlight = new Map<string, Promise<string>>();

function lookupArtworkByTitle(title: string): Promise<string> {
  const clean = title.split(/[•·|]/)[0].trim();
  if (clean.length < 2) return Promise.resolve('');
  const key = clean.toLowerCase();
  if (titleArtworkCache.has(key)) return Promise.resolve(titleArtworkCache.get(key) || '');
  const existing = titleArtworkInFlight.get(key);
  if (existing) return existing;

  const task = fetch(resolveGatewayUrl(`/api/music/search?q=${encodeURIComponent(clean)}&limit=1`))
    .then((res) => (res.ok ? res.json() : null))
    .then((data: { tracks?: Array<{ artworkUrl?: string }> } | null) => {
      const found = data?.tracks?.[0]?.artworkUrl || '';
      titleArtworkCache.set(key, found);
      return found;
    })
    .catch(() => '')
    .finally(() => {
      titleArtworkInFlight.delete(key);
    });
  titleArtworkInFlight.set(key, task);
  return task;
}

export const TrackArtwork: React.FC<TrackArtworkProps> = ({
  src,
  alt,
  trackId,
  className = '',
  size = 'md',
}) => {
  const [stage, setStage] = useState(0);
  const [fetchedSrc, setFetchedSrc] = useState<string>('');

  useEffect(() => {
    setStage(0);
    setFetchedSrc('');
  }, [src, trackId, alt]);

  const iconSize = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-8 h-8' : 'w-5 h-5';
  const effectiveSrc = src || fetchedSrc || undefined;
  const candidate = resolveArtworkCandidate(effectiveSrc, trackId, stage);

  // Self-heal history entries synced with empty artworkUrl (e.g. legacy Android CloudLibrarySync)
  useEffect(() => {
    if (candidate || fetchedSrc || !alt || alt.length < 2) return;
    let cancelled = false;
    void lookupArtworkByTitle(alt).then((found) => {
      if (!cancelled && found) {
        setStage(0);
        setFetchedSrc(found);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [candidate, fetchedSrc, alt]);

  if (!candidate) {
    const initial = (alt || 'M').trim().charAt(0).toUpperCase() || 'M';
    return (
      <div
        aria-label={alt}
        className={`flex items-center justify-center bg-gradient-to-br from-[#2B121D] via-[#1B0E15] to-[#0C0609] text-rose-400/90 font-display font-bold select-none ${className}`}
      >
        {size === 'lg' ? (
          <span className="text-3xl tracking-tight">{initial}</span>
        ) : (
          <Disc3 className={iconSize} />
        )}
      </div>
    );
  }

  return (
    <img
      src={candidate}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => {
        if (stage === 0 && src && (src.startsWith('/api/music/artwork?') || src.startsWith('https://') || src.startsWith('http://'))) {
          setStage(1);
        } else if (stage < 2 && trackId && /(?:yt:|ytmusic:)?[a-zA-Z0-9_-]{11}$/.test(trackId)) {
          setStage(2);
        } else {
          setStage(3);
        }
      }}
      className={`object-cover ${className}`}
    />
  );
};

interface PlaylistMosaicArtworkProps {
  tracks: Track[];
  fallbackUrl?: string;
  alt: string;
  className?: string;
}

export const PlaylistMosaicArtwork: React.FC<PlaylistMosaicArtworkProps> = ({
  tracks,
  fallbackUrl,
  alt,
  className = '',
}) => {
  const uniqueTracks: Track[] = [];
  const seenUrls = new Set<string>();

  for (const t of tracks) {
    if (!t.artworkUrl || seenUrls.has(t.artworkUrl)) continue;
    seenUrls.add(t.artworkUrl);
    uniqueTracks.push(t);
    if (uniqueTracks.length >= 4) break;
  }

  if (uniqueTracks.length < 4) {
    return (
      <TrackArtwork
        src={uniqueTracks[0]?.artworkUrl || fallbackUrl}
        trackId={uniqueTracks[0]?.id}
        alt={alt}
        size="lg"
        className={className}
      />
    );
  }

  return (
    <div className={`grid grid-cols-2 grid-rows-2 overflow-hidden ${className}`}>
      {uniqueTracks.map((t) => (
        <TrackArtwork
          key={t.id}
          src={t.artworkUrl}
          trackId={t.id}
          alt={t.title}
          size="sm"
          className="w-full h-full"
        />
      ))}
    </div>
  );
};
