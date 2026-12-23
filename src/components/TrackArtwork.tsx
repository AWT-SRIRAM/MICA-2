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

const COMPILATION_ARTWORK_PATTERN =
  /(best[- ]of|patriotic|kollywood[- ]patriotic|on[- ]?repeat|repeat[- ]20|think[- ]?indie|indie[- ]?isai|love[- ]?notes|love[- ]?anthem|-anthems-|certified[- ]bangers|-bangers|this[- ]is[- ]|tamil[- ]classic|-classics|romantic[- ]songs|-for[- ](you|u)|always[- ]with[- ]|relax[- ]is[- ]here|-is[- ]here|kollywood[- ]|tollywood[- ]|bollywood[- ]|mollywood[- ]|sandalwood[- ]|-(songs|hits)-202\d|super[- ]?hits|jukebox|non[- ]?stop|mashup|playlist|collection)/i;

const STRICT_COMPILATION_REGEXES = [
  /\b(70|80|90|2000)-?s\b|retro|evergreen|throwback|flashback|nostalgia|old-is-gold/i,
  /best-of|hits-of|top-\d+|essentials|greatest-hits|anthology|collection|love-notes|indie-isai|magic-of|voice-of/i,
  /(kollywood|tollywood|mollywood|bollywood|sandalwood)-|on[-_ ]?repeat|repeat[-_ ]?20|chartbusters|superhits|year-ender|patriotic|geethangal|beat[-_ ]the[-_ ]heat|dance[-_ ]hits|namma[-_ ]pongal|summer[-_ ]hits|romantic[-_ ]?melod|romantic[-_ ]?hits|blockbuster[-_ ]?(hits?|pongal)|world[-_ ]?music[-_ ]?day|mu(l)?tilingual|\bkollywood\b|(violin|flute|piano|guitar|instrumental)[-_ ]?cover|\b(pongal|diwali|christmas|new[-_ ]year)\b|social[-_ ]?media|instagram|insta[-_ ]?reels?|whatsapp[-_ ]?status|tik[-_ ]?tok|yt[-_ ]?shorts|youtube[-_ ]?shorts|feelings[-_ ]?pop([-_ ]?songs)?|tamil[-_ ]?love[-_ ]?vibes|love[-_ ]?vibes|pop[-_ ]?remix/i,
  /jukebox|non-stop|megamix|various-artists|compilation|\bvol(ume)?-\d+\b|hits[-_ ]songs/i,
  /-(songs|hits|special|classics|melody|melodies|mix)-202\d|202\d[-_ ](tamil|hindi|telugu|malayalam|kannada)[-_ ]/i,
];

const CONTEXTUAL_COMPILATION_WORDS = [
  'romantic', 'melody', 'melodies', 'heartbreak', 'workout', 'vibes',
  'soothing', 'monsoon', 'late-night', 'lofi', 'lo-fi', 'paattu',
  'kadhal', 'classic', 'party', 'chill', 'valentine', 'tribute',
];

function isCompilationSlug(urlSlug: string, trackTitle = ''): boolean {
  const slug = urlSlug.toLowerCase();
  const title = trackTitle.toLowerCase();
  if (STRICT_COMPILATION_REGEXES.some((re) => re.test(slug))) return true;
  return CONTEXTUAL_COMPILATION_WORDS.some(
    (word) => slug.includes(word) && (!title || !title.includes(word.replace(/-/g, ' ')))
  );
}

function isCompilationArtworkUrl(url?: string, expectedTitle = ''): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  if (COMPILATION_ARTWORK_PATTERN.test(lower) || isCompilationSlug(lower, expectedTitle)) return true;
  const isYtCdnUrl =
    lower.includes('googleusercontent.com') ||
    lower.includes('i.ytimg.com') ||
    lower.includes('ggpht.com');
  if (expectedTitle && !isYtCdnUrl) {
    const movie = extractMovieName(expectedTitle);
    if (movie.length >= 3) {
      const movieSlug = movie.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (movieSlug.length >= 3 && !lower.includes(movieSlug)) return true;
    }
  }
  return false;
}

function extractMovieName(title: string): string {
  const m = title.match(/\(\s*from\s+["'“”‘’]*([^"'“”‘’)\]]+)["'“”‘’]*\s*\)/i);
  return m?.[1]?.trim().toLowerCase() || '';
}

function extractReleaseYear(url?: string): number | null {
  if (!url) return null;
  const m = url.match(/-(19\d{2}|20\d{2})-/);
  return m ? Number(m[1]) : null;
}

function cleanBaseTitle(title: string): string {
  return title
    .split(/[•·|]/)[0]
    .replace(/\s*\(\s*from\s+[^)]*\)/gi, '')
    .replace(/\s*\[\s*from\s+[^\]]*\]/gi, '')
    .trim()
    .toLowerCase();
}

function artworkScore(url?: string, expectedTitle = '', candidateAlbum = ''): number {
  if (!url) return -100;
  const lower = url.toLowerCase();
  const albumLower = candidateAlbum.trim().toLowerCase();
  let score = 0;
  if (lower.includes('saavncdn.com') && lower.includes('500x500')) score += 35;
  else if (lower.includes('saavncdn.com')) score += 20;
  if (lower.includes('original-motion-picture') || lower.includes('soundtrack') || lower.includes('-from-')) score += 25;
  if (COMPILATION_ARTWORK_PATTERN.test(lower)) score -= 45;
  if (expectedTitle) {
    const movie = extractMovieName(expectedTitle);
    if (movie.length >= 3) {
      const movieSlug = movie.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const matchesMovie = albumLower.includes(movie) || (movieSlug.length >= 3 && lower.includes(movieSlug));
      score += matchesMovie ? 120 : -60;
    }
    const base = cleanBaseTitle(expectedTitle);
    const baseSlug = base.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (base.length >= 4 && (albumLower === base || albumLower.startsWith(base) || (baseSlug.length >= 4 && lower.includes(`/${baseSlug}-`)))) {
      score += 80;
    }
  }
  const year = extractReleaseYear(url);
  if (year && year >= 1950 && year <= 2030) {
    score += Math.min(40, Math.max(0, 2030 - year)) * 2;
  }
  return score;
}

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
let activeArtworkLookups = 0;
const MAX_ARTWORK_LOOKUPS = 3;
const artworkLookupWaiters: Array<() => void> = [];

function acquireLookupSlot(): Promise<void> {
  if (activeArtworkLookups < MAX_ARTWORK_LOOKUPS) {
    activeArtworkLookups++;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    artworkLookupWaiters.push(() => {
      activeArtworkLookups++;
      resolve();
    });
  });
}

function releaseLookupSlot(): void {
  activeArtworkLookups = Math.max(0, activeArtworkLookups - 1);
  const next = artworkLookupWaiters.shift();
  if (next) next();
}

function lookupArtworkByTitle(title: string, currentUrl?: string): Promise<string> {
  const clean = title.split(/[•·|]/)[0].trim();
  if (clean.length < 2) return Promise.resolve('');
  const key = clean.toLowerCase();
  if (titleArtworkCache.has(key)) return Promise.resolve(titleArtworkCache.get(key) || '');
  const existing = titleArtworkInFlight.get(key);
  if (existing) return existing;

  const task = acquireLookupSlot()
    .then(() => fetch(resolveGatewayUrl(`/api/music/search?q=${encodeURIComponent(clean)}&limit=6`)))
    .then((res) => (res.ok ? res.json() : null))
    .then((data: { tracks?: Array<{ artworkUrl?: string; title?: string; album?: string }> } | null) => {
      const tracks = (data?.tracks || []).filter((t) => t.artworkUrl && !isArtistPortraitUrl(t.artworkUrl));
      const best = tracks.sort(
        (a, b) =>
          artworkScore(b.artworkUrl, title, b.album || '') -
          artworkScore(a.artworkUrl, title, a.album || '')
      )[0];
      const candidate = best?.artworkUrl || '';
      const base = cleanBaseTitle(title);
      const alb = (best?.album || '').trim().toLowerCase();
      const isSingleMatch = base.length >= 4 && (alb === base || alb.startsWith(base));
      const valid =
        candidate &&
        (!isCompilationArtworkUrl(candidate) || isSingleMatch) &&
        artworkScore(candidate, title, best?.album || '') > artworkScore(currentUrl, title, '')
          ? candidate
          : '';
      // Cache both positive and negative results to prevent repeat fetches on scroll
      titleArtworkCache.set(key, valid);
      return valid;
    })
    .catch(() => {
      titleArtworkCache.set(key, '');
      return '';
    })
    .finally(() => {
      releaseLookupSlot();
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
  const effectiveSrc = fetchedSrc || src || undefined;
  const candidate = resolveArtworkCandidate(effectiveSrc, trackId, stage);

  // Self-heal missing OR compilation-collage artwork (e.g. Tamil on Repeat, Indie Isai, Love Notes, Patriotic)
  useEffect(() => {
    const needsUpgrade = !candidate || isCompilationArtworkUrl(src, alt);
    if (!needsUpgrade || fetchedSrc || !alt || alt.length < 2) return;
    let cancelled = false;
    void lookupArtworkByTitle(alt, src).then((found) => {
      if (!cancelled && found) {
        setStage(0);
        setFetchedSrc(found);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [candidate, fetchedSrc, alt, src]);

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
