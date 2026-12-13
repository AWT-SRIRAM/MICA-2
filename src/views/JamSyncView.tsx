import React, { useState } from 'react';
import { Check, Copy, Crown, Headphones, LogOut, Smartphone, Users } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import { MicaJamIcon } from '../components/MicaIcons';
import type { JamBridgeMode } from '../shared/types';
import { TrackArtwork } from '../components/TrackArtwork';

export const JamSyncView: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const {
    jamConnected,
    jamRoom,
    isJamHost,
    createJamRoom,
    joinJamRoom,
    leaveJamRoom,
    currentTrack,
    setActiveView,
    notify,
  } = useMica();

  const [displayName, setDisplayName] = useState('Sriram');
  const [hostMode, setHostMode] = useState<JamBridgeMode>('android-ntfy');
  const [joinCode, setJoinCode] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('jam')?.trim().toUpperCase() || '';
    } catch {
      return '';
    }
  });
  const [copied, setCopied] = useState(false);

  const normalizedJoin = joinCode.trim().toUpperCase();
  const canJoin =
    /^[A-Z0-9]{6}$/.test(normalizedJoin) || /^JAM-?[A-Z0-9]{4,8}$/.test(normalizedJoin);

  const handleCopyCode = async () => {
    if (!jamRoom) return;
    try {
      await navigator.clipboard.writeText(jamRoom.roomCode);
      setCopied(true);
      notify(`Copied room code ${jamRoom.roomCode}.`, 'accent');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      notify('Copy failed — share the room code directly.');
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <h1 className="font-display text-2xl font-bold text-[var(--mica-text)]">Jam Sync</h1>

      {!jamRoom ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Host Room */}
          <div className="rounded-2xl mica-surface p-6 space-y-5">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[var(--mica-accent)]">
                <MicaJamIcon className="w-4 h-4" />
                <span className="text-xs font-semibold">Host</span>
              </div>
              <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
                Start a Jam Room
              </h2>
            </div>

            {/* Host Bridge Mode Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1.5 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)]">
              <button
                type="button"
                onClick={() => setHostMode('android-ntfy')}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  hostMode === 'android-ntfy'
                    ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] font-semibold'
                    : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                Android Bridge (JAM)
              </button>
              <button
                type="button"
                onClick={() => setHostMode('ws')}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  hostMode === 'ws'
                    ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] font-semibold'
                    : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                }`}
              >
                <MicaJamIcon className="w-3.5 h-3.5" />
                Web Room (6-Char)
              </button>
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
                onClick={() => createJamRoom(displayName, hostMode)}
                className="w-full py-2.5 px-4 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-sm font-semibold hover:bg-[var(--mica-accent-hover)] disabled:opacity-40 transition-colors cursor-pointer"
              >
                {hostMode === 'android-ntfy'
                  ? 'Host Android JAM-XXXX Room'
                  : 'Host Instant Web Room'}
              </button>
            </div>
          </div>

          {/* Join Room */}
          <div className="rounded-2xl mica-surface p-6 space-y-5">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[var(--mica-accent)]">
                <Headphones className="w-4 h-4" />
                <span className="text-xs font-semibold">Join</span>
              </div>
              <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
                Join a Jam Room
              </h2>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (canJoin) {
                  joinJamRoom(normalizedJoin, displayName);
                }
              }}
              className="space-y-3"
            >
              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--mica-text-secondary)]">
                  Room Code (JAM-XXXX or 6-Char)
                </span>
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) =>
                    setJoinCode(
                      e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z0-9-]/g, '')
                        .slice(0, 12)
                    )
                  }
                  placeholder="e.g. JAM-4A9F or K7M4QX"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] font-tabular text-base tracking-[0.18em] text-[var(--mica-text)] placeholder:tracking-normal focus:outline-none focus:border-[var(--mica-accent)]"
                />
              </label>

              <button
                type="submit"
                disabled={!jamConnected || !canJoin}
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
          <div className="rounded-2xl mica-selected-glass p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="text-xs text-[var(--mica-text-secondary)]">
                {jamRoom.bridgeMode === 'android-ntfy' ? 'Android Bridge' : 'Web Room'} ·{' '}
                {isJamHost ? 'Host' : 'Listener'}
              </div>
              <div className="flex items-center gap-3">
                <span className="font-tabular text-3xl sm:text-4xl font-bold tracking-[0.16em] text-[var(--mica-accent)]">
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
                {jamRoom.participants.length === 1 ? 'listener' : 'listeners'} connected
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
                      {currentTrack.artist}
                      {currentTrack.album ? ` · ${currentTrack.album}` : ''}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-[var(--mica-text-muted)] py-6">
                  {isJamHost ? 'Play any track to start broadcasting.' : 'Waiting for host…'}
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
