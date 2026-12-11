import React, { useState } from 'react';
import { Cloud, HardDrive, Heart, History, ListMusic, Play, Plus, Trash2 } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import { getCloudSyncAdapter } from '../storage/cloudSyncAdapter';
import { TrackRow } from '../components/TrackRow';

type LibraryTab = 'favorites' | 'playlists' | 'history';

export const LibraryView: React.FC = () => {
  const {
    favorites,
    playlists,
    history,
    selectedPlaylistId,
    setSelectedPlaylistId,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    removeFromPlaylist,
    clearHistory,
    playTrack,
    setActiveView,
  } = useMica();

  const [tab, setTab] = useState<LibraryTab>(selectedPlaylistId ? 'playlists' : 'favorites');
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const syncAdapter = getCloudSyncAdapter();
  const activePlaylist = playlists.find((p) => p.id === selectedPlaylistId) || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const pl = await createPlaylist(newName.trim());
    setNewName('');
    setSelectedPlaylistId(pl.id);
    setTab('playlists');
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-[var(--mica-text)]">Your Library</h1>
          <p className="text-xs text-[var(--mica-text-secondary)]">
            Offline-first IndexedDB storage · {favorites.length} favorites · {playlists.length}{' '}
            playlists · {history.length} recent plays
          </p>
        </div>

        {/* Segmented tabs */}
        <div className="inline-flex items-center gap-1 p-1 rounded-xl mica-surface self-start">
          {(
            [
              ['favorites', 'Favorites', Heart],
              ['playlists', 'Playlists', ListMusic],
              ['history', 'History', History],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                if (id !== 'playlists') setSelectedPlaylistId(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === id
                  ? 'bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)]'
                  : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Favorites Tab */}
      {tab === 'favorites' && (
        <div className="rounded-2xl mica-surface p-3">
          {favorites.length > 0 ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--mica-border)]">
                <span className="text-xs text-[var(--mica-text-secondary)]">
                  Saved Favorites · <span className="font-tabular">{favorites.length}</span> tracks
                </span>
                <button
                  type="button"
                  onClick={() => playTrack(favorites[0], favorites)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Play All
                </button>
              </div>
              <div className="space-y-0.5">
                {favorites.map((track, idx) => (
                  <TrackRow key={track.id} track={track} index={idx} contextQueue={favorites} />
                ))}
              </div>
            </div>
          ) : (
            <div className="py-16 text-center space-y-3">
              <p className="text-sm font-medium text-[var(--mica-text)]">No favorite tracks yet</p>
              <p className="text-xs text-[var(--mica-text-muted)]">
                Tap the heart icon on any track to keep it in your offline library.
              </p>
              <button
                type="button"
                onClick={() => setActiveView('search')}
                className="px-4 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold cursor-pointer"
              >
                Explore Music
              </button>
            </div>
          )}
        </div>
      )}

      {/* Playlists Tab */}
      {tab === 'playlists' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Playlist list + creator */}
          <div className="lg:col-span-4 space-y-4">
            <form onSubmit={handleCreate} className="rounded-2xl mica-surface p-4 space-y-3">
              <div className="text-xs font-medium text-[var(--mica-text-secondary)]">
                Create Custom Playlist
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Midnight Tamil Acoustics…"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-xs text-[var(--mica-text)] focus:outline-none focus:border-[var(--mica-accent)]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </div>
            </form>

            <div className="rounded-2xl mica-surface p-2 space-y-1">
              {playlists.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--mica-text-muted)]">
                  Create your first playlist above.
                </div>
              ) : (
                playlists.map((pl) => {
                  const selected = pl.id === selectedPlaylistId;
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => setSelectedPlaylistId(pl.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)]'
                          : 'text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{pl.name}</div>
                        <div className="text-xs text-[var(--mica-text-muted)] font-tabular">
                          {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Selected playlist tracks */}
          <div className="lg:col-span-8 rounded-2xl mica-surface p-4">
            {activePlaylist ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--mica-border)]">
                  {renamingId === activePlaylist.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (renameDraft.trim()) {
                          void renamePlaylist(activePlaylist.id, renameDraft.trim());
                        }
                        setRenamingId(null);
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        autoFocus
                        className="px-3 py-1.5 rounded-lg bg-[var(--mica-canvas)] border border-[var(--mica-accent)] text-sm text-[var(--mica-text)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                    </form>
                  ) : (
                    <div>
                      <h2 className="font-display text-lg font-semibold text-[var(--mica-text)]">
                        {activePlaylist.name}
                      </h2>
                      <p className="text-xs text-[var(--mica-text-muted)] font-tabular">
                        {activePlaylist.tracks.length} tracks
                      </p>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    {activePlaylist.tracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => playTrack(activePlaylist.tracks[0], activePlaylist.tracks)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        Play All
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(activePlaylist.id);
                        setRenameDraft(activePlaylist.name);
                      }}
                      className="px-3 py-2 rounded-xl border border-[var(--mica-border-strong)] text-xs text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => void deletePlaylist(activePlaylist.id)}
                      aria-label="Delete playlist"
                      className="p-2 rounded-xl border border-[var(--mica-border)] text-[var(--mica-text-muted)] hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {activePlaylist.tracks.length > 0 ? (
                  <div className="space-y-0.5">
                    {activePlaylist.tracks.map((track, idx) => (
                      <TrackRow
                        key={track.id}
                        track={track}
                        index={idx}
                        contextQueue={activePlaylist.tracks}
                        onRemove={() => void removeFromPlaylist(activePlaylist.id, track.id)}
                        removeLabel="Remove from playlist"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="py-12 text-center space-y-2">
                    <p className="text-sm text-[var(--mica-text-secondary)]">
                      This playlist is empty.
                    </p>
                    <p className="text-xs text-[var(--mica-text-muted)]">
                      Use the + button on any track in Home or Search to add songs here.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-16 text-center text-sm text-[var(--mica-text-muted)]">
                Select a playlist to view or edit its tracks.
              </div>
            )}
          </div>
        </div>
      )}

      {/* History Tab */}
      {tab === 'history' && (
        <div className="rounded-2xl mica-surface p-3">
          {history.length > 0 ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--mica-border)]">
                <span className="text-xs text-[var(--mica-text-secondary)]">
                  Recently Streamed · <span className="font-tabular">{history.length}</span> items
                </span>
                <button
                  type="button"
                  onClick={() => void clearHistory()}
                  className="text-xs text-[var(--mica-text-secondary)] hover:text-rose-400 cursor-pointer"
                >
                  Clear history
                </button>
              </div>
              <div className="space-y-0.5">
                {history.map((entry, idx) => (
                  <TrackRow
                    key={entry.id}
                    track={entry.track}
                    index={idx}
                    contextQueue={history.map((h) => h.track)}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="py-16 text-center text-sm text-[var(--mica-text-muted)]">
              Tracks you stream will appear here for one-tap resume.
            </div>
          )}
        </div>
      )}

      {/* Offline-First & Optional Firebase Sync Architecture Card */}
      <div className="rounded-2xl mica-surface p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <HardDrive className="w-5 h-5 text-[var(--mica-accent)] mt-0.5 shrink-0" />
          <div className="space-y-1">
            <div className="text-sm font-medium text-[var(--mica-text)]">
              Offline-First IndexedDB Storage
            </div>
            <p className="text-xs text-[var(--mica-text-secondary)]">
              Favorites, playlists, history, EQ curves, and resume timestamps persist locally in
              IndexedDB. Optional Firebase Auth + Firestore cloud sync hooks are ready via{' '}
              <span className="font-mono">{syncAdapter.providerName}</span>.
            </p>
          </div>
        </div>
        <div className="inline-flex items-center gap-2 text-xs text-[var(--mica-text-muted)] shrink-0">
          <Cloud className="w-4 h-4" />
          <span>{syncAdapter.isConfigured ? 'Cloud Sync Active' : 'Local Mode'}</span>
        </div>
      </div>
    </div>
  );
};
