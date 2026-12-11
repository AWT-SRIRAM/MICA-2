import React, { useEffect, useMemo, useRef } from 'react';
import { RotateCcw, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import { EQ_BANDS, EQ_PRESETS, FIVE_BAND_LABELS, type EqPresetId } from '../shared/types';
import { MicaLyricsIcon, MicaQueueIcon, MicaSleepMoonIcon } from './MicaIcons';
import { PlayingAudioWaveBars } from './PlayingAudioWaveBars';
import { TrackArtwork } from './TrackArtwork';
import { formatDuration } from './TrackRow';

function formatFreq(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
}

export const PlayerDrawers: React.FC = () => {
  const {
    activeDrawer,
    closeDrawer,
    currentTrack,
    isPlaying,
    currentTime,
    seekTo,
    queue,
    playTrack,
    removeFromQueue,
    clearQueue,
    lyrics,
    lyricsLoading,
    eqPreset,
    eqGains,
    tenBandMode,
    setTenBandMode,
    preampDb,
    applyEqPreset,
    setEqBandGain,
    setFiveBandGain,
    bassBoostPercent,
    setBassBoostPercent,
    playbackRate,
    setPlaybackRate,
    sleepTimerSec,
    setSleepTimerMinutes,
  } = useMica();

  const activeLyricRef = useRef<HTMLButtonElement | null>(null);

  const activeLyricIndex = useMemo(() => {
    if (!lyrics?.synced || lyrics.lines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (currentTime >= lyrics.lines[i].timeSec - 0.15) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyrics, currentTime]);

  useEffect(() => {
    if (activeDrawer === 'lyrics' && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeDrawer, activeLyricIndex]);

  if (activeDrawer === 'none') return null;

  return (
    <aside
      aria-label="Audio utility drawer"
      className="fixed right-0 top-0 bottom-20 z-40 w-full sm:w-[400px] mica-surface-elevated border-l border-[var(--mica-border)] flex flex-col"
    >
      {/* Header */}
      <div className="h-16 px-5 border-b border-[var(--mica-border)] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5">
          {activeDrawer === 'eq' && <SlidersHorizontal className="w-4 h-4 text-[var(--mica-accent)]" />}
          {activeDrawer === 'lyrics' && <MicaLyricsIcon className="w-4 h-4 text-[var(--mica-accent)]" />}
          {activeDrawer === 'queue' && <MicaQueueIcon className="w-4 h-4 text-[var(--mica-accent)]" />}
          <h2 className="font-display text-sm font-semibold text-[var(--mica-text)]">
            {activeDrawer === 'eq' && `${tenBandMode ? '10-Band' : '5-Band'} Equalizer & DSP`}
            {activeDrawer === 'lyrics' && 'Synced Lyrics'}
            {activeDrawer === 'queue' && `Playback Queue (${queue.length})`}
          </h2>
        </div>
        <button
          type="button"
          onClick={closeDrawer}
          aria-label="Close panel"
          className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-5">
        {activeDrawer === 'eq' && (
          <div className="space-y-6">
            {/* 14 MICA Android Acoustic Presets */}
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-medium text-[var(--mica-text-secondary)]">
                  Acoustic Presets · 14 Profiles
                </span>
                <button
                  type="button"
                  onClick={() => {
                    applyEqPreset('original');
                    setBassBoostPercent(0);
                    setPlaybackRate(1);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {(Object.keys(EQ_PRESETS) as Array<Exclude<EqPresetId, 'custom'>>).map((key) => {
                  const active = eqPreset === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => applyEqPreset(key)}
                      className={`px-2.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                        active
                          ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                          : 'bg-[var(--mica-surface)] border border-[var(--mica-border)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                      }`}
                    >
                      {EQ_PRESETS[key].label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 5-Band / 10-Band Mode + Auto Anti-Clipping Preamp */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--mica-surface)] border border-[var(--mica-border)]">
                  <button
                    type="button"
                    onClick={() => setTenBandMode(false)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      !tenBandMode
                        ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                        : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                    }`}
                  >
                    5-Band
                  </button>
                  <button
                    type="button"
                    onClick={() => setTenBandMode(true)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      tenBandMode
                        ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                        : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                    }`}
                  >
                    10-Band
                  </button>
                </div>
                <span className="font-tabular text-[11px] text-[var(--mica-text-muted)]">
                  Preamp {preampDb.toFixed(1)} dB
                </span>
              </div>

              {tenBandMode ? (
                <div className="space-y-2.5">
                  {EQ_BANDS.map((freq, index) => {
                    const val = eqGains[index] ?? 0;
                    return (
                      <div key={freq} className="flex items-center gap-3">
                        <span className="font-tabular text-xs text-[var(--mica-text-secondary)] w-11 text-right shrink-0">
                          {formatFreq(freq)} Hz
                        </span>
                        <input
                          type="range"
                          aria-label={`${freq} Hz band`}
                          min={-12}
                          max={12}
                          step={0.5}
                          value={val}
                          onChange={(e) => setEqBandGain(index, Number(e.target.value))}
                          className="mica-range flex-1"
                        />
                        <span className="font-tabular text-xs text-[var(--mica-text)] w-14 text-right shrink-0">
                          {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)} dB
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  {FIVE_BAND_LABELS.map((label, fiveIdx) => {
                    const avgVal = Number(
                      (((eqGains[fiveIdx * 2] ?? 0) + (eqGains[fiveIdx * 2 + 1] ?? 0)) / 2).toFixed(1)
                    );
                    return (
                      <div key={label} className="flex items-center gap-3">
                        <span className="font-tabular text-xs text-[var(--mica-text-secondary)] w-12 text-right shrink-0">
                          {label}
                        </span>
                        <input
                          type="range"
                          aria-label={`${label} band`}
                          min={-12}
                          max={12}
                          step={0.5}
                          value={avgVal}
                          onChange={(e) => setFiveBandGain(fiveIdx, Number(e.target.value))}
                          className="mica-range flex-1"
                        />
                        <span className="font-tabular text-xs text-[var(--mica-text)] w-14 text-right shrink-0">
                          {avgVal > 0 ? `+${avgVal.toFixed(1)}` : avgVal.toFixed(1)} dB
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Proportional Bass Boost (0–100%, auto-headroom) */}
            <div className="pt-4 border-t border-[var(--mica-border)]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-[var(--mica-text-secondary)]">
                  Bass Boost (Auto Anti-Clip)
                </span>
                <span className="font-tabular text-xs text-[var(--mica-accent)]">
                  {bassBoostPercent}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Bass Boost percentage"
                min={0}
                max={100}
                step={5}
                value={bassBoostPercent}
                onChange={(e) => setBassBoostPercent(Number(e.target.value))}
                className="mica-range w-full"
              />
            </div>

            {/* Playback Speed */}
            <div className="pt-4 border-t border-[var(--mica-border)]">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-medium text-[var(--mica-text-secondary)]">
                  Playback Speed
                </span>
                <span className="font-tabular text-xs text-[var(--mica-text)]">
                  {playbackRate.toFixed(2)}×
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setPlaybackRate(rate)}
                    className={`py-2 rounded-lg font-tabular text-xs font-medium transition-colors cursor-pointer ${
                      Math.abs(playbackRate - rate) < 0.01
                        ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                        : 'bg-[var(--mica-surface)] border border-[var(--mica-border)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                    }`}
                  >
                    {rate}×
                  </button>
                ))}
              </div>
            </div>

            {/* Sleep Timer */}
            <div className="pt-4 border-t border-[var(--mica-border)]">
              <div className="flex items-center justify-between mb-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--mica-text-secondary)]">
                  <MicaSleepMoonIcon className="w-3.5 h-3.5" />
                  Sleep Timer
                </span>
                <span className="font-tabular text-xs text-[var(--mica-accent)]">
                  {sleepTimerSec !== null ? formatDuration(sleepTimerSec) : 'Off'}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {[null, 15, 30, 45, 60].map((min) => (
                  <button
                    key={String(min)}
                    type="button"
                    onClick={() => setSleepTimerMinutes(min)}
                    className={`py-2 rounded-lg font-tabular text-xs font-medium transition-colors cursor-pointer ${
                      (min === null && sleepTimerSec === null) ||
                      (min !== null && sleepTimerSec !== null && Math.ceil(sleepTimerSec / 60) === min)
                        ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                        : 'bg-[var(--mica-surface)] border border-[var(--mica-border)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                    }`}
                  >
                    {min === null ? 'Off' : `${min}m`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeDrawer === 'lyrics' && (
          <div>
            {!currentTrack ? (
              <div className="py-16 text-center text-sm text-[var(--mica-text-muted)]">
                Play any track to view time-synced lyrics.
              </div>
            ) : lyricsLoading ? (
              <div className="space-y-3 py-6">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div
                    key={n}
                    className="h-5 rounded-md bg-[var(--mica-surface-hover)] animate-pulse"
                    style={{ width: `${62 + (n % 3) * 14}%` }}
                  />
                ))}
              </div>
            ) : lyrics && lyrics.lines.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center gap-3 pb-4 mb-3 border-b border-[var(--mica-border)]">
                  <div className="w-11 h-11 rounded-lg overflow-hidden shrink-0">
                    <TrackArtwork
                      src={currentTrack.artworkUrl}
                      alt={currentTrack.title}
                      className="w-full h-full"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--mica-text)] truncate">
                      {currentTrack.title}
                    </div>
                    <div className="text-xs text-[var(--mica-text-secondary)] truncate">
                      {currentTrack.artist} · {lyrics.synced ? 'Time-synced' : 'Plain text'} · {lyrics.source}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5 pb-8">
                  {lyrics.lines.map((line, idx) => {
                    const isActive = lyrics.synced && idx === activeLyricIndex;
                    return (
                      <button
                        key={`${idx}-${line.timeSec}`}
                        ref={isActive ? activeLyricRef : null}
                        type="button"
                        onClick={() => {
                          if (lyrics.synced) seekTo(line.timeSec);
                        }}
                        className={`block w-full text-left px-3 py-2 rounded-lg transition-all duration-150 cursor-pointer ${
                          isActive
                            ? 'text-base font-semibold text-[var(--mica-accent)] bg-[var(--mica-accent-soft)]'
                            : 'text-sm text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                        }`}
                      >
                        {line.text}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="py-16 text-center space-y-2">
                <p className="text-sm font-medium text-[var(--mica-text)]">
                  No synced lyrics found for this track
                </p>
                <p className="text-xs text-[var(--mica-text-muted)]">
                  {currentTrack.title} · {currentTrack.artist}
                </p>
              </div>
            )}
          </div>
        )}

        {activeDrawer === 'queue' && (
          <div className="space-y-3">
            {queue.length > 1 ? (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={clearQueue}
                  className="text-xs text-[var(--mica-text-secondary)] hover:text-rose-400 transition-colors cursor-pointer"
                >
                  Clear upcoming
                </button>
              </div>
            ) : null}

            {queue.length === 0 ? (
              <div className="py-16 text-center text-sm text-[var(--mica-text-muted)]">
                Your playback queue is empty.
              </div>
            ) : (
              <div className="space-y-1">
                {queue.map((track) => {
                  const active = currentTrack?.id === track.id;
                  return (
                    <div
                      key={track.id}
                      className={`flex items-center gap-3 px-2.5 py-2 rounded-xl transition-colors ${
                        active
                          ? 'mica-selected-glass'
                          : 'hover:bg-[var(--mica-surface-hover)] border border-transparent'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => playTrack(track, queue)}
                        className="w-10 h-10 rounded-lg overflow-hidden shrink-0 cursor-pointer"
                      >
                        <TrackArtwork
                          src={track.artworkUrl}
                          alt={track.title}
                          className="w-full h-full"
                          size="sm"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => playTrack(track, queue)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div
                          className={`text-sm font-medium truncate ${
                            active ? 'text-[var(--mica-accent)]' : 'text-[var(--mica-text)]'
                          }`}
                        >
                          {track.title}
                        </div>
                        <div className="text-xs text-[var(--mica-text-secondary)] truncate">
                          {track.artist} · {formatDuration(track.durationSec)}
                        </div>
                      </button>
                      {active ? (
                        <div className="px-2 shrink-0">
                          <PlayingAudioWaveBars isPlaying={isPlaying} height={14} />
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => removeFromQueue(track.id)}
                          aria-label={`Remove ${track.title} from queue`}
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--mica-text-muted)] hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
