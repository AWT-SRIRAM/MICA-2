import React, { useState } from 'react';
import { ArrowRight, Check, Headphones, Radio, Shield, Sparkles, X } from 'lucide-react';

interface IntroTourModalProps {
  open: boolean;
  onClose: () => void;
}

const SLIDES = [
  {
    badge: 'Music Hub',
    title: 'One App. Every Experience.',
    subtitle: 'The Universe of Entertainment — crafted in fluid Liquid Glass.',
    icon: Headphones,
    accent: 'from-rose-500/30 via-fuchsia-500/20 to-sky-500/20',
    points: [
      '320 kbps streaming with automatic duplicate cleanup',
      'Tap the heart on any playlist to save it to Your Playlists',
      '10-band studio equalizer, sleep timer & synced lyrics',
    ],
  },
  {
    badge: 'Shield Cinema & PiP',
    title: 'Ad-Free Watching & Floating PiP',
    subtitle: 'Watch YouTube, network streams, and subtitles without clutter.',
    icon: Shield,
    accent: 'from-sky-500/30 via-cyan-500/20 to-indigo-500/20',
    points: [
      'Instant edge-to-edge Picture-in-Picture & background audio',
      'Search online subtitles, translate with AI, or load .srt/.vtt',
      'Customizable subtitle scale, outline, and keyboard shortcuts',
    ],
  },
  {
    badge: 'MICA JAM',
    title: 'Listen Together Anywhere',
    subtitle: 'Real-time social listening across Web, PC, and Android.',
    icon: Radio,
    accent: 'from-violet-500/30 via-pink-500/20 to-amber-500/20',
    points: [
      'Create a room or join Android JAM-XXXX rooms in one tap',
      'Sub-second phase sync keeps every listener on the exact beat',
      'Live participant list and automatic host handoff',
    ],
  },
  {
    badge: 'Ready',
    title: 'Your Library, Everywhere',
    subtitle: 'Offline-ready playlists, short share links, and 4 glass themes.',
    icon: Sparkles,
    accent: 'from-emerald-500/30 via-teal-500/20 to-sky-500/20',
    points: [
      'Save tracks for offline playback right inside your browser or PC',
      'Share songs & playlists with compact MICA links',
      'Switch anytime between Dark, White, and AMOLED themes',
    ],
  },
];

export const IntroTourModal: React.FC<IntroTourModalProps> = ({ open, onClose }) => {
  const [step, setStep] = useState(0);
  if (!open) return null;

  const slide = SLIDES[step];
  const Icon = slide.icon;
  const isLast = step === SLIDES.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="MICA Feature Tour"
    >
      <div className="relative w-full max-w-lg rounded-3xl mica-surface border border-[var(--mica-border-strong)] p-6 sm:p-7 shadow-2xl overflow-hidden">
        {/* Rose Glow Ambient Backdrop */}
        <div
          className={`pointer-events-none absolute -top-20 -right-20 w-64 h-64 rounded-full bg-gradient-to-br ${slide.accent} blur-3xl opacity-80`}
        />

        <div className="relative flex items-center justify-between mb-5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-pink-500/15 border border-pink-400/30 text-[11px] font-semibold text-pink-300">
            <Sparkles className="w-3 h-3" />
            {slide.badge}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feature tour"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[var(--mica-accent-soft)] border border-[var(--mica-border-strong)] flex items-center justify-center text-[var(--mica-accent)]">
            <Icon className="w-6 h-6" />
          </div>

          <div>
            <h2 className="font-display text-2xl font-bold text-[var(--mica-text)]">
              {slide.title}
            </h2>
            <p className="text-sm text-[var(--mica-text-secondary)] mt-1">{slide.subtitle}</p>
          </div>

          <ul className="space-y-2 pt-1">
            {slide.points.map((pt) => (
              <li
                key={pt}
                className="flex items-start gap-2.5 text-xs sm:text-sm text-[var(--mica-text)]"
              >
                <Check className="w-4 h-4 text-[var(--mica-accent)] shrink-0 mt-0.5" />
                <span>{pt}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative mt-7 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            {SLIDES.map((s, idx) => (
              <button
                key={s.badge}
                type="button"
                onClick={() => setStep(idx)}
                aria-label={`Slide ${idx + 1}`}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === step
                    ? 'w-6 bg-[var(--mica-accent)]'
                    : 'w-2 bg-[var(--mica-border-strong)] hover:bg-[var(--mica-text-muted)]'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            {step > 0 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="px-3.5 py-2 rounded-xl text-xs font-medium text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
              >
                Back
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  onClose();
                } else {
                  setStep((s) => s + 1);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] cursor-pointer"
            >
              {isLast ? 'Start Listening' : 'Next'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
