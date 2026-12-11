import React, { useEffect, useState } from 'react';
import { ArrowRight, Compass, Loader2, Lock, Play, Shield, Sparkles } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import type { AiDiscoverySection, Track } from '../shared/types';
import { TrackArtwork } from '../components/TrackArtwork';
import { TrackRow } from '../components/TrackRow';

const HERO_IMAGE = '/src/assets/images/mica_hero_backdrop_1796992071413.jpg';

const MICA_CATEGORIES = [
  { label: 'Top Hits', query: 'Top Tamil English Hindi Hits 2025' },
  { label: 'Kollywood', query: 'Anirudh AR Rahman Kollywood hits' },
  { label: 'Feel Good', query: 'Feel good acoustic chill melody' },
  { label: 'Workout', query: 'High energy workout bass hits' },
  { label: 'Relax', query: 'Late night acoustic slow melody' },
  { label: 'Focus', query: 'Deep focus instrumental piano lofi' },
  { label: 'BGM / OST', query: 'Tamil movie BGM orchestral OST' },
];

const EDITORIAL_COLLECTIONS = [
  {
    id: 'tamil-melody',
    title: 'Tamil Acoustic & Cinema',
    subtitle: 'A.R. Rahman · Anirudh · Ilaiyaraaja',
    query: 'AR Rahman Anirudh Tamil melody',
    image: '/src/assets/images/collection_tamil_melody_1796992072543.jpg',
  },
  {
    id: 'english-chill',
    title: 'Nocturnal Synth & Chill',
    subtitle: 'Ambient · Indie Pop · Midnight Drive',
    query: 'The Weeknd Coldplay acoustic midnight',
    image: '/src/assets/images/collection_english_chill_1796992073710.jpg',
  },
  {
    id: 'hindi-indie',
    title: 'Hindi Monsoon & Indie',
    subtitle: 'Arijit Singh · Prateek Kuhad · Pritam',
    query: 'Arijit Singh Prateek Kuhad Hindi acoustic',
    image: '/src/assets/images/collection_hindi_indie_1796992074702.jpg',
  },
  {
    id: 'deep-focus',
    title: 'Studio Deep Focus',
    subtitle: 'Instrumental · Lo-Fi · Piano',
    query: 'lofi chill instrumental study beats',
    image: '/src/assets/images/collection_lofi_focus_1796992073997.jpg',
  },
];

const AI_LANGUAGES = ['Tamil', 'English', 'Hindi', 'Malayalam', 'Telugu'];
const AI_MOODS = [
  'Late Night Chill',
  'Monsoon Acoustic',
  'Deep Focus',
  'High-Energy Drive',
  'Morning Coffee',
];

interface HomeViewProps {
  onQuickSearch: (query: string) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({ onQuickSearch }) => {
  const { playTrack, history, topArtists, aiStatus, setActiveView, notify } = useMica();

  const [shelves, setShelves] = useState<{
    tamil: Track[];
    english: Track[];
    hindi: Track[];
  }>({ tamil: [], english: [], hindi: [] });
  const [shelvesLoading, setShelvesLoading] = useState(true);
  const [activeShelf, setActiveShelf] = useState<'tamil' | 'english' | 'hindi'>('tamil');

  // AI Discovery state
  const [selectedLang, setSelectedLang] = useState('Tamil');
  const [selectedMood, setSelectedMood] = useState('Late Night Chill');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AiDiscoverySection | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setShelvesLoading(true);
    fetch('/api/music/home')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) {
          setShelves({
            tamil: Array.isArray(data.tamil) ? data.tamil : [],
            english: Array.isArray(data.english) ? data.english : [],
            hindi: Array.isArray(data.hindi) ? data.hindi : [],
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setShelvesLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAiDiscover = async () => {
    if (!aiStatus.unlocked) {
      setActiveView('settings');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/discover', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'MICA',
        },
        body: JSON.stringify({
          language: selectedLang,
          mood: selectedMood,
          recentTracks: history.slice(0, 6).map((h) => ({
            title: h.track.title,
            artist: h.track.artist,
          })),
        }),
      });
      const data = (await res.json()) as AiDiscoverySection & { error?: string };
      if (!res.ok) {
        setAiError(data.error || 'Could not generate AI recommendations.');
        return;
      }
      setAiResult(data);
    } catch {
      setAiError('Network error reaching AI Discovery gateway.');
    } finally {
      setAiLoading(false);
    }
  };

  const handlePlayCollection = async (query: string) => {
    try {
      const res = await fetch(`/api/music/search?q=${encodeURIComponent(query)}&limit=10`);
      const data = (await res.json()) as { tracks?: Track[] };
      if (data.tracks && data.tracks.length > 0) {
        playTrack(data.tracks[0], data.tracks);
        return;
      }
    } catch {
      // Fallback to search view
    }
    onQuickSearch(query);
  };

  const activeShelfTracks = shelves[activeShelf];

  return (
    <div className="space-y-10 pb-10">
      {/* Compact MICA Quick-Launch Banner */}
      <section className="relative rounded-2xl overflow-hidden border border-[var(--mica-border)] min-h-[168px] flex items-end">
        <img
          src={HERO_IMAGE}
          alt="MICA acoustic glass backdrop"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#03060C]/92 via-[#03060C]/55 to-[#03060C]/25" />
        <div className="relative z-10 w-full p-5 sm:p-7 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden bg-[#03060C]/90 border border-white/20 shadow-xl shrink-0">
              <img
                src="/mica-logo.png"
                alt="MICA"
                className="w-full h-full object-cover scale-110"
              />
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white leading-tight">
              MICA
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (activeShelfTracks.length > 0) {
                  playTrack(activeShelfTracks[0], activeShelfTracks);
                } else {
                  setActiveView('search');
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#38BDF8] text-[#03060C] text-sm font-semibold hover:bg-[#7DD3FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Start Listening
            </button>
            <button
              type="button"
              onClick={() => setActiveView('shield')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/15 text-white text-sm font-medium hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shield className="w-4 h-4 text-sky-300" />
              YouTube Shield
            </button>
            <button
              type="button"
              onClick={() => setActiveView('jam')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/15 text-white text-sm font-medium hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Jam Sync
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* MICA Android Category Filter Chips (OnlineMusicScreen.kt) */}
      <section className="flex items-center gap-2 overflow-x-auto pb-1">
        {MICA_CATEGORIES.map((cat) => (
          <button
            key={cat.label}
            type="button"
            onClick={() => void handlePlayCollection(cat.query)}
            className="px-3.5 py-2 rounded-xl mica-surface text-xs font-medium text-[var(--mica-text)] hover:border-[var(--mica-accent)] hover:text-[var(--mica-accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {cat.label}
          </button>
        ))}
      </section>

      {/* Auto-tracked Top Played Artists (OnlineMusicScreen.kt) */}
      {topArtists.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
              Your Top Artists
            </h2>
          </div>
          <div className="flex items-center gap-3 overflow-x-auto pb-1">
            {topArtists.slice(0, 8).map((artist) => (
              <button
                key={artist.name}
                type="button"
                onClick={() => onQuickSearch(artist.name)}
                className="flex items-center gap-3 px-3 py-2 rounded-2xl mica-surface hover:bg-[var(--mica-surface-hover)] transition-colors shrink-0 cursor-pointer"
              >
                <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 border border-[var(--mica-border)]">
                  <TrackArtwork
                    src={artist.artworkUrl || ''}
                    alt={artist.name}
                    className="w-full h-full"
                    size="sm"
                  />
                </div>
                <div className="text-left pr-1">
                  <div className="text-xs font-semibold text-[var(--mica-text)] whitespace-nowrap">
                    {artist.name}
                  </div>
                  <div className="text-[11px] text-[var(--mica-text-muted)] font-tabular">
                    {artist.count} {artist.count === 1 ? 'play' : 'plays'}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Editorial Collections Grid */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4">
          <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
            Curated Sessions
          </h2>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {EDITORIAL_COLLECTIONS.map((col) => (
            <button
              key={col.id}
              type="button"
              onClick={() => void handlePlayCollection(col.query)}
              className="group text-left rounded-2xl mica-surface p-3 hover:border-[var(--mica-border-strong)] transition-all duration-150 cursor-pointer"
            >
              <div className="relative aspect-square rounded-xl overflow-hidden mb-3">
                <img
                  src={col.image}
                  alt={col.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                <span className="absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 shadow-lg">
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                </span>
              </div>
              <div className="font-display text-sm font-semibold text-[var(--mica-text)] truncate">
                {col.title}
              </div>
              <div className="text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
                {col.subtitle}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* AI Discovery (Strictly Gated Behind Settings -> AI Access TOTP) */}
      <section className="rounded-2xl mica-surface p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--mica-accent)]" />
            <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
              AI Discovery
            </h2>
          </div>

          {!aiStatus.unlocked ? (
            <button
              type="button"
              onClick={() => setActiveView('settings')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Unlock in Settings
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleAiDiscover()}
              disabled={aiLoading}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {aiLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Compass className="w-3.5 h-3.5" />
              )}
              {aiLoading ? 'Curating session…' : 'Curate Session'}
            </button>
          )}
        </div>

        {aiStatus.unlocked ? (
          <div className="space-y-4">
            {/* Language & Mood selectors */}
            <div className="flex flex-col sm:flex-row gap-4">
              <div className="space-y-1.5">
                <div className="text-xs text-[var(--mica-text-muted)]">Language</div>
                <div className="flex flex-wrap gap-1.5">
                  {AI_LANGUAGES.map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setSelectedLang(lang)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        selectedLang === lang
                          ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                          : 'bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs text-[var(--mica-text-muted)]">Mood</div>
                <div className="flex flex-wrap gap-1.5">
                  {AI_MOODS.map((mood) => (
                    <button
                      key={mood}
                      type="button"
                      onClick={() => setSelectedMood(mood)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        selectedMood === mood
                          ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                          : 'bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                      }`}
                    >
                      {mood}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {aiError ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
                {aiError}
              </div>
            ) : null}

            {aiResult ? (
              <div className="pt-4 border-t border-[var(--mica-border)] space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[var(--mica-text)]">
                      {aiResult.headline}
                    </h3>
                    <p className="text-xs text-[var(--mica-text-secondary)] mt-0.5">
                      {aiResult.moodSummary}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const playable = aiResult.recommendations
                        .map((r) => r.track)
                        .filter((t): t is Track => Boolean(t));
                      if (playable.length > 0) {
                        playTrack(playable[0], playable);
                      } else {
                        notify('No streamable matches found for this batch.', 'error');
                      }
                    }}
                    className="px-3.5 py-2 rounded-lg border border-[var(--mica-border-strong)] text-xs font-medium text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Play All
                  </button>
                </div>

                <div className="divide-y divide-[var(--mica-border)]">
                  {aiResult.recommendations.map((rec, idx) =>
                    rec.track ? (
                      <div key={`${rec.title}-${idx}`} className="py-1">
                        <TrackRow
                          track={rec.track}
                          index={idx}
                          contextQueue={aiResult.recommendations
                            .map((r) => r.track)
                            .filter((t): t is Track => Boolean(t))}
                        />
                        <p className="pl-14 pr-4 pb-2 text-xs text-[var(--mica-text-muted)]">
                          {rec.reason}
                        </p>
                      </div>
                    ) : (
                      <div
                        key={`${rec.title}-${idx}`}
                        className="py-3 px-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--mica-text)] truncate">
                            {rec.title} · {rec.artist}
                          </div>
                          <div className="text-xs text-[var(--mica-text-muted)] truncate">
                            {rec.reason}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onQuickSearch(`${rec.title} ${rec.artist}`)}
                          className="text-xs text-[var(--mica-accent)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Search
                        </button>
                      </div>
                    )
                  )}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Recently Played (Offline-First IndexedDB Resume) */}
      {history.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
              Jump Back In
            </h2>
            <button
              type="button"
              onClick={() => setActiveView('library')}
              className="text-xs text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
            >
              View history
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {history.slice(0, 6).map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() =>
                  playTrack(
                    entry.track,
                    history.map((h) => h.track)
                  )
                }
                className="flex items-center gap-3 p-2.5 rounded-xl mica-surface hover:bg-[var(--mica-surface-hover)] text-left transition-colors cursor-pointer"
              >
                <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0">
                  <TrackArtwork
                    src={entry.track.artworkUrl}
                    alt={entry.track.title}
                    className="w-full h-full"
                    size="sm"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[var(--mica-text)] truncate">
                    {entry.track.title}
                  </div>
                  <div className="text-xs text-[var(--mica-text-secondary)] truncate">
                    {entry.track.artist}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Multilingual Streaming Shelves */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
            Stream Now
          </h2>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl mica-surface self-start">
            {(
              [
                ['tamil', 'Tamil'],
                ['english', 'English'],
                ['hindi', 'Hindi'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveShelf(key)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeShelf === key
                    ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                    : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl mica-surface p-2">
          {shelvesLoading ? (
            <div className="space-y-2 p-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <div
                  key={n}
                  className="h-14 rounded-xl bg-[var(--mica-surface-hover)] animate-pulse"
                />
              ))}
            </div>
          ) : activeShelfTracks.length > 0 ? (
            <div className="space-y-0.5">
              {activeShelfTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  contextQueue={activeShelfTracks}
                />
              ))}
            </div>
          ) : (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm text-[var(--mica-text-secondary)]">
                Unable to load live tracks right now.
              </p>
              <button
                type="button"
                onClick={() => setActiveView('search')}
                className="text-xs font-medium text-[var(--mica-accent)] hover:underline cursor-pointer"
              >
                Try Unified Search
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
