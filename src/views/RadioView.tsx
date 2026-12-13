import React, { useEffect, useState } from 'react';
import { Loader2, Play, Radio, Search } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import type { Track } from '../shared/types';
import { TrackRow } from '../components/TrackRow';
import { TrackArtwork } from '../components/TrackArtwork';
import { CreatorCrest } from '../components/CreatorCrest';

const RADIO_TAGS = [
  { label: 'Tamil', tag: 'tamil' },
  { label: 'Hindi', tag: 'hindi' },
  { label: 'Lo-Fi', tag: 'lofi' },
  { label: 'Chill', tag: 'chillout' },
  { label: 'Pop', tag: 'pop' },
  { label: 'Instrumental', tag: 'instrumental' },
];

export const RadioView: React.FC = () => {
  const { playTrack, notify } = useMica();
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState('tamil');
  const [loading, setLoading] = useState(true);
  const [curated, setCurated] = useState<Track[]>([]);
  const [stations, setStations] = useState<Track[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set('q', query.trim());
        else if (activeTag) params.set('tag', activeTag);
        const res = await fetch(`/api/music/radio?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Radio load failed');
        const data = (await res.json()) as { curated?: Track[]; stations?: Track[] };
        setCurated(Array.isArray(data.curated) ? data.curated : []);
        setStations(Array.isArray(data.stations) ? data.stations : []);
      } catch (err) {
        if ((err as { name?: string }).name !== 'AbortError') {
          notify('Unable to reach live radio directory.', 'error');
        }
      } finally {
        setLoading(false);
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, activeTag, notify]);

  return (
    <div className="space-y-7 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--mica-text)]">
            Live Radio
          </h1>
          <p className="text-xs text-[var(--mica-text-secondary)] mt-0.5">
            24/7 ad-free focus streams &amp; global stations
          </p>
        </div>
      </div>

      {/* Curated Focus Stations (Code Radio & Nightwave Plaza) */}
      {curated.length > 0 ? (
        <section className="space-y-3">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-[var(--mica-text-muted)]">
            Focus &amp; Ambient 24/7
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {curated.map((st) => {
              const isKodai = st.id === 'radio:kodai-fm-100-5';
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => playTrack(st, curated)}
                  className="rounded-2xl mica-surface p-4 flex flex-col gap-3 text-left hover:border-[var(--mica-border-strong)] transition-all cursor-pointer group"
                >
                  <div className="w-full flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-14 h-14 rounded-xl overflow-hidden border border-white/15 bg-[var(--mica-accent-soft)] text-[var(--mica-accent)] flex items-center justify-center shrink-0">
                        {st.artworkUrl ? (
                          <TrackArtwork
                            src={st.artworkUrl}
                            trackId={st.id}
                            alt={st.title}
                            className="w-full h-full"
                          />
                        ) : (
                          <Radio className="w-5 h-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-display text-sm font-semibold text-[var(--mica-text)] truncate">
                          {st.title}
                        </div>
                        <div className="text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
                          {st.artist}
                        </div>
                      </div>
                    </div>
                    <span className="w-10 h-10 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </span>
                  </div>
                  {isKodai ? <CreatorCrest variant="about" /> : null}
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Search & Genre Chips */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--mica-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search 40,000+ live radio stations…"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl mica-surface text-xs sm:text-sm text-[var(--mica-text)] placeholder:text-[var(--mica-text-muted)] focus:outline-none focus:border-[var(--mica-accent)]"
            />
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {RADIO_TAGS.map(({ label, tag }) => (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  setQuery('');
                  setActiveTag(tag);
                }}
                className={`px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  !query.trim() && activeTag === tag
                    ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] font-semibold'
                    : 'mica-surface text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl mica-surface p-3">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[var(--mica-text-secondary)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--mica-accent)]" />
              Loading live stations…
            </div>
          ) : stations.length > 0 ? (
            <div className="space-y-0.5">
              {stations.map((st, idx) => (
                <TrackRow key={st.id} track={st} index={idx} contextQueue={stations} />
              ))}
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-[var(--mica-text-muted)]">
              No live stations matched. Try another genre or station name.
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
