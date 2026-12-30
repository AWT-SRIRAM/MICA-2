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

const ARTIST_PORTRAIT_FRAGMENTS = [
  '/artists/',
  'yt3.ggpht.com',
  'yt3.googleusercontent.com',
];

const COMPILATION_ARTWORK_PATTERN =
  /(best[-_ ]?of|patriotic|kollywood[-_ ]?patriotic|on[-_ ]?repeat|repeat[-_ ]?20|think[-_ ]?indie|indie[-_ ]?isai|love[-_ ]?notes|love[-_ ]?anthem|[-_ ]anthems[-_ ]|certified[-_ ]?bangers|[-_ ]bangers|this[-_ ]?is[-_ ]|tamil[-_ ]?classic|[-_ ]classics|romantic[-_ ]?songs|[-_ ]for[-_ ](you|u)|always[-_ ]?with[-_ ]|relax[-_ ]?is[-_ ]?here|[-_ ]is[-_ ]?here|kollywood[-_ ]|tollywood[-_ ]|bollywood[-_ ]|mollywood[-_ ]|sandalwood[-_ ]|[-_ ](songs|hits)[-_ ]202\d|super[-_ ]?hits|jukebox|non[-_ ]?stop|mashup|playlist|collection)/i;

// Synced 1:1 with Android ArtworkSanitizer.kt (including rules 5b & 5c)
const STRICT_COMPILATION_REGEXES = [
  // 1. Bidirectional year + compilation nouns
  /\b20(1\d|2\d)\b.*(hits|songs|repeat|dance|party|mix|special|melod|classic|rewind|best)/i,
  /(hits|songs|repeat|dance|party|mix|special|melod|classic|rewind|best).*\b20(1\d|2\d)\b/i,
  // 2. Decade & Retro
  /\b(70|80|90|2000)-?s\b|retro|evergreen|throwback|flashback|nostalgia|old-is-gold/i,
  // 3. Artist Anthologies
  /best[-_ ]?of|hits[-_ ]?of|top[-_ ]?\d+|essentials|greatest[-_ ]?hits|anthology|collection|love[-_ ]?notes|indie[-_ ]?isai|magic[-_ ]?of|voice[-_ ]?of/i,
  // 4. Seasonal, weather & festival collages
  /beat[-_ ]?the[-_ ]?heat|dance[-_ ]?hits|party[-_ ]?hits|summer[-_ ]?hits|monsoon[-_ ]?hits|winter[-_ ]?hits|romantic[-_ ]?melod|romantic[-_ ]?hits|blockbuster[-_ ]?(hits?|pongal)|world[-_ ]?music[-_ ]?day|mu(l)?tilingual|(violin|flute|piano|guitar|instrumental)[-_ ]?cover/i,
  /(namma|happy|special)[-_ ]?(pongal|diwali|deepavali|onam|vishu|ugadi|sankranti|navratri|holi|christmas|new[-_ ]?year)/i,
  /\b(pongal|diwali|deepavali|onam|sankranti|ugadi|holi)\b.*(hits|songs|special|mix|beats)/i,
  // 5. Regional hubs, charts, social media & format collages
  /(kollywood|tollywood|mollywood|bollywood|sandalwood)[-_ ]|on[-_ ]?repeat|repeat[-_ ]?20|chartbusters|superhits|year[-_ ]?ender|patriotic|geethangal|jukebox|non[-_ ]?stop|megamix|various[-_ ]?artists|compilation|\bvol(ume)?[-_ ]?\d+\b|hits[-_ ]?songs/i,
  // 5b. Social media / Reels / Status / Shorts / Love Vibes / Feelings / Pop Remix
  /social[-_ ]?media|instagram|insta[-_ ]?reels?|reels?[-_ ]?(hits|songs|trending|viral|special|mix|audio|bgm)?|whatsapp[-_ ]?status|status[-_ ]?(songs|video|hits|mix)|tik[-_ ]?tok|yt[-_ ]?shorts|youtube[-_ ]?shorts|shorts[-_ ]?(songs|hits|bgm|viral|mix)|snapchat|facebook[-_ ]?reels?|viral[-_ ]?(hits|songs|reels?|audio)|feelings[-_ ]?pop([-_ ]?songs)?|tamil[-_ ]?love[-_ ]?vibes|love[-_ ]?vibes|pop[-_ ]?remix/i,
  // 5c. Explicit Dance Hits, Beat The Heat, Tamil On Repeat, Top Tamil Hits & compilation-bound 2026
  /dance[-_ ]?hits|beat[-_ ]?the[-_ ]?heat|tamil[-_ ]?on[-_ ]?repeat|top[-_ ]?tamil[-_ ]?hits|(?:hits|top|best|party|remix|mashup|trending|playlist)[-_ ]?(?:of[-_ ]?)?2026|2026[-_ ]?(?:hits|top|best|party|remix|mashup|special)/i,
  // 5d. Additional compilation/editorial slugs spotted in live Home audit
  /[-_ ]?love[-_ ]?anthems?[-_ ]?|[-_ ]?love[-_ ]?notes[-_ ]?|[-_ ]?star[-_ ]?hits[-_ ]?|[-_ ]?hits[-_ ]?of[-_ ]?|[-_ ]?super[-_ ]?hits|[-_ ]?melody[-_ ]?hits[-_ ]?|[-_ ]?party[-_ ]?time[-_ ]?hits[-_ ]?|[-_ ]?tamil[-_ ]?hits[-_ ]?|manirathnam[-_ ]?hits|dhanush[-_ ]?hits|[-_ ]?lofi[-_ ]?|\bpov[-_ ]/i,
  // 6. Year-slug catch-all
  /[-_ ](songs|hits|special|classics|melody|melodies|mix)[-_ ]202\d|202\d[-_ ](tamil|hindi|telugu|malayalam|kannada)[-_ ]/i,
];

const CONTEXTUAL_COMPILATION_WORDS = [
  'romantic', 'melody', 'melodies', 'heartbreak', 'workout', 'vibes',
  'soothing', 'monsoon', 'late-night', 'lofi', 'lo-fi', 'paattu',
  'kadhal', 'classic', 'party', 'chill', 'valentine', 'tribute',
];

function unwrapArtworkProxy(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    if (url.includes('/api/music/artwork?')) {
      const qIdx = url.indexOf('?');
      const params = new URLSearchParams(url.slice(qIdx + 1));
      const inner = params.get('url');
      if (inner && /^https?:\/\//i.test(inner)) return inner;
    }
  } catch {
    // ignore malformed URL
  }
  return undefined;
}

/** Always inspect the decoded raw CDN URL (never the %2F/%2D encoded proxy URL). */
function rawInspectionUrl(url?: string): string {
  if (!url) return '';
  return (unwrapArtworkProxy(url) || url).toLowerCase();
}

function isCompilationSlug(urlSlug: string, trackTitle = ''): boolean {
  const slug = urlSlug.toLowerCase();
  const title = trackTitle.toLowerCase();
  if (STRICT_COMPILATION_REGEXES.some((re) => re.test(slug))) return true;
  return CONTEXTUAL_COMPILATION_WORDS.some(
    (word) => slug.includes(word) && (!title || !title.includes(word.replace(/-/g, ' ')))
  );
}

function extractMovieName(title: string): string {
  const m = title.match(/\(\s*from\s+["'“”‘’]*([^"'“”‘’)\]]+)["'“”‘’]*\s*\)/i);
  return m?.[1]?.trim().toLowerCase() || '';
}

function isCompilationArtworkUrl(url?: string, expectedTitle = ''): boolean {
  const raw = rawInspectionUrl(url);
  if (!raw) return false;
  if (COMPILATION_ARTWORK_PATTERN.test(raw) || isCompilationSlug(raw, expectedTitle)) return true;
  const isYtCdnUrl =
    raw.includes('googleusercontent.com') ||
    raw.includes('i.ytimg.com') ||
    raw.includes('ggpht.com');
  if (expectedTitle && !isYtCdnUrl) {
    const movie = extractMovieName(expectedTitle);
    if (movie.length >= 3) {
      const movieSlug = movie.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (movieSlug.length >= 3 && !raw.includes(movieSlug)) return true;
    }
  }
  return false;
}

function extractReleaseYear(url?: string): number | null {
  const raw = rawInspectionUrl(url);
  if (!raw) return null;
  const m = raw.match(/-(19\d{2}|20\d{2})-/);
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
  const raw = rawInspectionUrl(url);
  if (!raw) return -100;
  const albumLower = candidateAlbum.trim().toLowerCase();
  let score = 0;
  if (isArtistPortraitUrl(raw)) return -200;
  if (raw.includes('saavncdn.com') && raw.includes('500x500')) score += 35;
  else if (raw.includes('saavncdn.com')) score += 20;
  if (raw.includes('original-motion-picture') || raw.includes('soundtrack') || raw.includes('-from-')) score += 25;
  if (COMPILATION_ARTWORK_PATTERN.test(raw) || isCompilationSlug(raw, expectedTitle)) score -= 85;
  if (expectedTitle) {
    const movie = extractMovieName(expectedTitle);
    if (movie.length >= 3) {
      const movieSlug = movie.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const matchesMovie = albumLower.includes(movie) || (movieSlug.length >= 3 && raw.includes(movieSlug));
      score += matchesMovie ? 120 : -60;
    }
    const base = cleanBaseTitle(expectedTitle);
    const baseSlug = base.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (
      base.length >= 4 &&
      (albumLower === base || albumLower.startsWith(base) || (baseSlug.length >= 4 && raw.includes(`/${baseSlug}-`)))
    ) {
      score += 80;
    }
  }
  const year = extractReleaseYear(raw);
  if (year && year >= 1950 && year <= 2030) {
    score += Math.min(40, Math.max(0, 2030 - year)) * 2;
  }
  return score;
}

function isArtistPortraitUrl(url: string): boolean {
  const raw = rawInspectionUrl(url);
  return ARTIST_PORTRAIT_FRAGMENTS.some((frag) => raw.includes(frag));
}

function isDirectCdn(url: string): boolean {
  const raw = rawInspectionUrl(url);
  return !isArtistPortraitUrl(raw) && DIRECT_CDN_HOSTS.some((h) => raw.includes(h));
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

// Versioned cache (v2) strictly keyed by trackId/videoId (fallback: normalizedTitle)
const CACHE_KEY_PREFIX = 'v2::';
const titleArtworkCache = new Map<string, string>();
const titleArtworkInFlight = new Map<string, Promise<string>>();
let activeArtworkLookups = 0;
const MAX_ARTWORK_LOOKUPS = 6;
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

function buildLookupCacheKey(title: string, trackId?: string): string {
  const cleanId = (trackId || '').trim();
  if (cleanId) return `${CACHE_KEY_PREFIX}id:${cleanId}`;
  const base = cleanBaseTitle(title).replace(/[^a-z0-9]/g, '');
  return `${CACHE_KEY_PREFIX}t:${base}`;
}

const BAD_REPLACEMENT_SLUG_RE =
  /(rap[-_ ]?mix|remix|lofi|lo[-_ ]?fi|mashup|slowed|reverb|karaoke|instrumental|8d[-_ ]?audio)/i;
const OTHER_LANG_SLUG_RE =
  /(?:[-_/]|^)(telugu|hindi|malayalam|kannada|punjabi|bhojpuri|bengali|marathi)(?:[-_/]|$)/i;

function isRejectedReplacement(candidateUrl: string, candidateTitle: string, sourceTitle: string): boolean {
  const raw = rawInspectionUrl(candidateUrl);
  const srcLower = sourceTitle.toLowerCase();
  const candLower = `${raw} ${candidateTitle.toLowerCase()}`;
  if (BAD_REPLACEMENT_SLUG_RE.test(candLower) && !BAD_REPLACEMENT_SLUG_RE.test(srcLower)) {
    return true;
  }
  const mLang = raw.match(OTHER_LANG_SLUG_RE);
  if (mLang && mLang[1] && !srcLower.includes(mLang[1])) {
    return true;
  }
  return false;
}

function lookupArtworkByTitle(title: string, currentUrl?: string, trackId?: string): Promise<string> {
  const clean = cleanBaseTitle(title);
  if (clean.length < 2) return Promise.resolve('');
  const key = buildLookupCacheKey(title, trackId);
  if (titleArtworkCache.has(key)) return Promise.resolve(titleArtworkCache.get(key) || '');
  const existing = titleArtworkInFlight.get(key);
  if (existing) return existing;

  const task = acquireLookupSlot()
    .then(() => fetch(resolveGatewayUrl(`/api/music/search?q=${encodeURIComponent(clean)}&limit=10`)))
    .then((res) => (res.ok ? res.json() : null))
    .then((data: { tracks?: Array<{ artworkUrl?: string; title?: string; album?: string; language?: string }> } | null) => {
      const tracks = (data?.tracks || []).filter((t) => {
        if (!t.artworkUrl || isArtistPortraitUrl(t.artworkUrl)) return false;
        if (isRejectedReplacement(t.artworkUrl, t.title || '', title)) return false;
        const lang = (t.language || '').toLowerCase();
        if (lang && /^(telugu|hindi|malayalam|kannada|punjabi|bhojpuri|bengali|marathi)$/.test(lang) && !title.toLowerCase().includes(lang)) {
          return false;
        }
        const candTitle = cleanBaseTitle(t.title || '');
        if (!candTitle) return false;
        // Require actual song title overlap so unrelated songs never donate covers
        return candTitle === clean || candTitle.includes(clean) || clean.includes(candTitle);
      });
      const best = tracks.sort(
        (a, b) =>
          artworkScore(b.artworkUrl, title, b.album || '') -
          artworkScore(a.artworkUrl, title, a.album || '')
      )[0];
      const candidate = best?.artworkUrl || '';
      const alb = (best?.album || '').trim().toLowerCase();
      const isSingleMatch = clean.length >= 4 && (alb === clean || alb.startsWith(clean));
      const candidateIsComp = isCompilationArtworkUrl(candidate, title);
      const valid =
        candidate &&
        (!candidateIsComp || isSingleMatch) &&
        artworkScore(candidate, title, best?.album || '') > artworkScore(currentUrl, title, '')
          ? candidate
          : '';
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
  const srcIsCompilation = Boolean(src && isCompilationArtworkUrl(src, alt));

  // Self-heal missing OR compilation-collage artwork (unwrapping proxy URL first!)
  useEffect(() => {
    const needsUpgrade = !candidate || srcIsCompilation;
    if (!needsUpgrade || fetchedSrc || !alt || alt.length < 2) return;
    let cancelled = false;
    void lookupArtworkByTitle(alt, src, trackId).then((found) => {
      if (!cancelled && found) {
        setStage(0);
        setFetchedSrc(found);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [candidate, srcIsCompilation, fetchedSrc, alt, src, trackId]);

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
