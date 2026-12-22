import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import { MicaLyricsIcon, MicaQueueIcon } from './MicaIcons';
import { PlayingAudioWaveBars } from './PlayingAudioWaveBars';
import { TrackArtwork } from './TrackArtwork';
import { formatDuration } from './TrackRow';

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
  } = useMica();

  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const swipeStartYRef = useRef(0);
  const swipeStartXRef = useRef(0);
  const swipeStartTimeRef = useRef(0);
  const [drawerDragY, setDrawerDragY] = useState(0);
  const [isDrawerDragging, setIsDrawerDragging] = useState(false);
  const [swipingItemId, setSwipingItemId] = useState<string | null>(null);
  const [itemSwipeX, setItemSwipeX] = useState(0);
  const itemStartXRef = useRef<number | null>(null);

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

  if (activeDrawer === 'none' || activeDrawer === 'eq') return null;

  const beginDrawerDrag = (x: number, y: number, target: HTMLElement | null) => {
    if (target?.closest('input, textarea, select')) return;
    const atTop = (bodyScrollRef.current?.scrollTop ?? 0) <= 2;
    if (!atTop && target?.closest('[data-queue-scroll]')) return;
    swipeStartXRef.current = x;
    swipeStartYRef.current = y;
    swipeStartTimeRef.current = Date.now();
    setIsDrawerDragging(true);
  };

  const moveDrawerDrag = (x: number, y: number) => {
    if (!isDrawerDragging) return;
    const dy = y - swipeStartYRef.current;
    const dx = x - swipeStartXRef.current;
    if (dy > 8 && dy > Math.abs(dx) * 1.1) {
      setDrawerDragY(dy);
    } else if (dy <= 0) {
      setDrawerDragY(0);
    }
  };

  const endDrawerDrag = () => {
    if (!isDrawerDragging) return;
    const elapsed = Math.max(1, Date.now() - swipeStartTimeRef.current);
    const velocity = drawerDragY / elapsed;
    setIsDrawerDragging(false);
    if (drawerDragY > 70 || velocity > 0.35) {
      setDrawerDragY(0);
      closeDrawer();
    } else {
      setDrawerDragY(0);
    }
  };

  return (
    <>
      {/* Dimmed scrim behind bottom sheet on mobile; tapping closes only the sheet */}
      <div
        aria-hidden="true"
        onClick={(e) => {
          e.stopPropagation();
          closeDrawer();
        }}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="sm:hidden fixed inset-0 z-[104] bg-black/55 backdrop-blur-sm"
      />
      <aside
        aria-label="Audio utility drawer"
        onTouchStart={(e) => {
          e.stopPropagation();
          if (e.touches[0]) {
            beginDrawerDrag(e.touches[0].clientX, e.touches[0].clientY, e.target as HTMLElement | null);
          }
        }}
        onTouchMove={(e) => {
          e.stopPropagation();
          if (e.touches[0]) moveDrawerDrag(e.touches[0].clientX, e.touches[0].clientY);
        }}
        onTouchEnd={(e) => {
          e.stopPropagation();
          endDrawerDrag();
        }}
        onTouchCancel={(e) => {
          e.stopPropagation();
          endDrawerDrag();
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (e.pointerType === 'touch') return;
          beginDrawerDrag(e.clientX, e.clientY, e.target as HTMLElement | null);
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          if (e.pointerType === 'touch') return;
          moveDrawerDrag(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          endDrawerDrag();
        }}
        onPointerCancel={(e) => {
          e.stopPropagation();
          endDrawerDrag();
        }}
        style={{
          transform: drawerDragY > 0 ? `translateY(${drawerDragY}px)` : undefined,
          opacity: drawerDragY > 200 ? Math.max(0.55, 1 - (drawerDragY - 200) / 500) : 1,
          transition: isDrawerDragging
            ? 'none'
            : 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
        }}
        className="fixed inset-x-0 bottom-0 h-[76vh] max-h-[76vh] rounded-t-[28px] border-t sm:inset-x-auto sm:right-0 sm:top-0 sm:bottom-20 sm:h-auto sm:max-h-none sm:w-[400px] sm:rounded-none sm:border-t-0 sm:border-l z-[105] mica-surface-elevated border-[var(--mica-border)] shadow-2xl flex flex-col select-none overflow-hidden"
      >
      {/* Mobile Swipe-Down Pill Handle + Header (touch-none for buttery-smooth swipe) */}
      <div className="touch-none shrink-0">
        <div className="sm:hidden pt-2.5 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-white/30" />
        </div>

        <div className="h-14 sm:h-16 px-5 border-b border-[var(--mica-border)] flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          {activeDrawer === 'lyrics' && <MicaLyricsIcon className="w-4 h-4 text-[var(--mica-accent)]" />}
          {activeDrawer === 'queue' && <MicaQueueIcon className="w-4 h-4 text-[var(--mica-accent)]" />}
          <h2 className="font-display text-sm font-semibold text-[var(--mica-text)]">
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
      </div>

      {/* Body */}
      <div
        ref={bodyScrollRef}
        data-queue-scroll
        className={`flex-1 p-5 overscroll-contain ${
          drawerDragY > 12 ? 'overflow-hidden touch-none' : 'overflow-y-auto'
        }`}
      >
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
                {queue.map((track, idx) => {
                  const active = currentTrack?.id === track.id;
                  const isSwiping = swipingItemId === track.id;
                  return (
                    <div
                      key={`${track.id}-${idx}`}
                      onTouchStart={(e) => {
                        if (active) return;
                        itemStartXRef.current = e.touches[0]?.clientX ?? null;
                        setSwipingItemId(track.id);
                        setItemSwipeX(0);
                      }}
                      onTouchMove={(e) => {
                        if (active || itemStartXRef.current === null || !isSwiping) return;
                        const dx = (e.touches[0]?.clientX ?? itemStartXRef.current) - itemStartXRef.current;
                        if (dx < 0) setItemSwipeX(Math.max(-120, dx));
                      }}
                      onTouchEnd={() => {
                        if (isSwiping && itemSwipeX < -72 && !active) {
                          removeFromQueue(track.id);
                        }
                        itemStartXRef.current = null;
                        setSwipingItemId(null);
                        setItemSwipeX(0);
                      }}
                      style={{
                        transform: isSwiping && itemSwipeX < 0 ? `translateX(${itemSwipeX}px)` : undefined,
                        opacity: isSwiping && itemSwipeX < 0 ? Math.max(0.35, 1 + itemSwipeX / 140) : 1,
                        transition: isSwiping ? 'none' : 'transform 220ms ease, opacity 220ms ease',
                      }}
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
    </>
  );
};
