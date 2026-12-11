import React, { useState } from 'react';
import { Check, Copy, Crown, Headphones, LogOut, Radio, Users } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import { TrackArtwork } from '../components/TrackArtwork';

export const JamSyncView: React.FC = () => {
  const {
    jamConnected,
    jamRoom,
    jamDriftMs,
    isJamHost,
    createJamRoom,
    joinJamRoom,
    leaveJamRoom,
    currentTrack,
    setActiveView,
    notify,
  } = useMica();

  const [displayName, setDisplayName] = useState('Sriram');
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  const handleCopyCode = async () => {
    if (!jamRoom) return;
    try {
      await navigator.clipboard.writeText(jamRoom.roomCode);
      setCopied(true);
      notify(`Copied room code ${jamRoom.roomCode}.`, 'accent');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      notify('Copy failed — share the 6-character code directly.');
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-[var(--mica-text)]">
            Real-Time Jam Sync Rooms
          </h1>
          <p className="text-xs text-[var(--mica-text-secondary)]">
            Listen together across phones, laptops, and browsers with sub-250ms server-authoritative
            drift sync
          </p>
        </div>
        <div className="text-xs text-[var(--mica-text-secondary)] font-tabular">
          {jamConnected ? 'WebSocket Connected · /ws/jam' : 'Reconnecting to /ws/jam…'}
        </div>
      </div>

      {!jamRoom ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Host Room */}
          <div className="rounded-2xl mica-surface p-6 space-y-5">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-[var(--mica-accent)]">
                <Radio className="w-4 h-4" />
                <span className="text-xs font-semibold">Host a Session</span>
              </div>
              <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
                Create a 6-character Jam Room
              </h2>
              <p className="text-xs text-[var(--mica-text-secondary)] leading-relaxed">
                Start a live room from your current queue. Play, pause, seek, and switch songs while
                every connected listener stays locked to your playback clock.
              </p>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--mica-text-secondary)]">Your Display Name</span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={28}
                  placeholder="Enter your name"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-sm text-[var(--mica-text)] focus:outline-none focus:border-[var(--mica-accent)]"
                />
              </label>

              <button
                type="button"
                disabled={!jamConnected}
                onClick={() => createJamRoom(displayName)}
                className="w-full py-2.5 px-4 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-sm font-semibold hover:bg-[var(--mica-accent-hover)] disabled:opacity-40 transition-colors cursor-pointer"
              >
                Host New Jam Room
              </button>
            </div>
          </div>

          {/* Join Room */}
          <div className="rounded-2xl mica-surface p-6 space-y-5">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-[var(--mica-accent)]">
                <Headphones className="w-4 h-4" />
                <span className="text-xs font-semibold">Join as Listener</span>
              </div>
              <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
                Enter a Room Code
              </h2>
              <p className="text-xs text-[var(--mica-text-secondary)] leading-relaxed">
                Paste a 6-character room code shared by a host. Your audio player automatically
                aligns track selection and timestamps within 250 milliseconds.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (joinCode.trim().length === 6) {
                  joinJamRoom(joinCode, displayName);
                }
              }}
              className="space-y-3"
            >
              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--mica-text-secondary)]">6-Character Room Code</span>
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) =>
                    setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))
                  }
                  placeholder="e.g. K7M4QX"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] font-tabular text-base tracking-[0.22em] text-[var(--mica-text)] placeholder:tracking-normal focus:outline-none focus:border-[var(--mica-accent)]"
                />
              </label>

              <button
                type="submit"
                disabled={!jamConnected || joinCode.trim().length !== 6}
                className="w-full py-2.5 px-4 rounded-xl border border-[var(--mica-border-strong)] text-sm font-semibold text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] disabled:opacity-40 transition-colors cursor-pointer"
              >
                Join Room
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* Active Jam Room Workspace */
        <div className="space-y-5">
          <div className="rounded-2xl mica-surface p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="text-xs text-[var(--mica-text-secondary)]">
                Active Jam Room · {isJamHost ? 'You are the Host' : 'Synced Listener'}
              </div>
              <div className="flex items-center gap-3">
                <span className="font-tabular text-3xl sm:text-4xl font-bold tracking-[0.18em] text-[var(--mica-accent)]">
                  {jamRoom.roomCode}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--mica-border-strong)] text-xs font-medium text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy Code'}
                </button>
              </div>
              <div className="text-xs text-[var(--mica-text-muted)] font-tabular">
                {jamRoom.participants.length}{' '}
                {jamRoom.participants.length === 1 ? 'listener' : 'listeners'} connected · Sync
                drift {isJamHost ? '0 ms (Authority)' : `${jamDriftMs} ms`}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {isJamHost && (
                <button
                  type="button"
                  onClick={() => setActiveView('search')}
                  className="px-4 py-2.5 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  Pick Songs
                </button>
              )}
              <button
                type="button"
                onClick={leaveJamRoom}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[var(--mica-border-strong)] text-xs font-medium text-[var(--mica-text)] hover:text-rose-400 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Leave Room
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Synced Now Playing */}
            <div className="lg:col-span-7 rounded-2xl mica-surface p-5 space-y-4">
              <div className="text-xs font-medium text-[var(--mica-text-secondary)]">
                Synchronized Deck
              </div>
              {currentTrack ? (
                <div className="flex items-center gap-4">
                  <div className="w-20 h-20 rounded-xl overflow-hidden shrink-0 border border-[var(--mica-border)]">
                    <TrackArtwork
                      src={currentTrack.artworkUrl}
                      alt={currentTrack.title}
                      className="w-full h-full"
                      size="lg"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="font-display text-lg font-semibold text-[var(--mica-text)] truncate">
                      {currentTrack.title}
                    </div>
                    <div className="text-sm text-[var(--mica-text-secondary)] truncate">
                      {currentTrack.artist} · {currentTrack.album}
                    </div>
                    <div className="text-xs text-[var(--mica-text-muted)]">
                      {isJamHost
                        ? 'Your play, pause, and scrub events broadcast live to listeners.'
                        : 'Playback follows the host clock automatically (auto-corrects above 220 ms).'}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-[var(--mica-text-muted)] py-6">
                  {isJamHost
                    ? 'Start playing any song from Home or Search to broadcast to the room.'
                    : 'Waiting for the host to start playback…'}
                </p>
              )}
            </div>

            {/* Live Participants */}
            <div className="lg:col-span-5 rounded-2xl mica-surface p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--mica-text-secondary)]">
                  <Users className="w-3.5 h-3.5" />
                  Live Listeners
                </span>
                <span className="font-tabular text-xs text-[var(--mica-text-muted)]">
                  {jamRoom.participants.length}
                </span>
              </div>

              <div className="divide-y divide-[var(--mica-border)]">
                {jamRoom.participants.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {p.role === 'host' ? (
                        <Crown className="w-4 h-4 text-[var(--mica-accent)] shrink-0" />
                      ) : (
                        <Headphones className="w-4 h-4 text-[var(--mica-text-muted)] shrink-0" />
                      )}
                      <span className="text-sm text-[var(--mica-text)] truncate">{p.name}</span>
                    </div>
                    <span className="text-xs text-[var(--mica-text-muted)] capitalize">
                      {p.role}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
