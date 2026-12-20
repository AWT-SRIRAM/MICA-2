import React, { useRef, useState } from 'react';
import {
  Check,
  Download,
  Flame,
  Heart,
  History,
  ListMusic,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { useMica } from '../context/MicaContext';
import { PlaylistMosaicArtwork, TrackArtwork } from '../components/TrackArtwork';
import { CreatorCrest } from '../components/CreatorCrest';
import { MicaJamIcon, MicaShareIcon } from '../components/MicaIcons';
import { TrackRow } from '../components/TrackRow';
import { JamSyncView } from './JamSyncView';
import { dismissMobileKeypad } from '../utils/keypad';

type LibraryTab = 'favorites' | 'playlists' | 'downloaded' | 'history';

export const LibraryView: React.FC = () => {
  const {
    favorites,
    offlineTracks,
    toggleOfflineTrack,
    playlists,
    history,
    selectedPlaylistId,
    setSelectedPlaylistId,
    libraryTab: tab,
    setLibraryTab: setTab,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    removeFromPlaylist,
    clearHistory,
    playTrack,
    setActiveView,
    sharePlaylist,
    decodeAndApplyShare,
    importPlaylistWithTracks,
    exportLibraryBackup,
    importLibraryBackup,
    syncUsername,
    syncBusy,
    syncLibraryNow,
    notify,
  } = useMica();

  const [newName, setNewName] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importCode, setImportCode] = useState('');
  const [importing, setImporting] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const contentSectionRef = useRef<HTMLDivElement | null>(null);

  const scrollToContent = () => {
    window.setTimeout(() => {
      contentSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const activePlaylist = playlists.find((p) => p.id === selectedPlaylistId) || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    dismissMobileKeypad();
    if (!newName.trim()) return;
    const pl = await createPlaylist(newName.trim());
    setNewName('');
    setSelectedPlaylistId(pl.id);
    setTab('playlists');
  };

  const handleImportCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = importCode.trim();
    if (!raw || importing) return;
    setImporting(true);
    try {
      if (/youtube\.com\/playlist\?list=|youtu\.be\/.*\blist=/i.test(raw)) {
        const res = await fetch('/api/music/import-youtube', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: raw }),
        });
        const data = (await res.json()) as { name?: string; tracks?: any[]; error?: string };
        if (!res.ok || !Array.isArray(data.tracks) || data.tracks.length === 0) {
          notify(data.error || 'Could not import YouTube playlist.', 'error');
          return;
        }
        const pl = await importPlaylistWithTracks(data.name || 'YouTube Playlist', data.tracks);
        setSelectedPlaylistId(pl.id);
        setImportCode('');
        setImportOpen(false);
        setTab('playlists');
        notify(`Imported "${pl.name}" (${data.tracks.length} tracks)`, 'accent');
        return;
      }

      const result = await decodeAndApplyShare(raw);
      if (result) {
        setImportCode('');
        setImportOpen(false);
        if (result.kind === 'playlist') {
          setTab('playlists');
        }
      }
    } finally {
      setImporting(false);
    }
  };

  const handleExportBackup = () => {
    const json = exportLibraryBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mica-library-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Library backup exported.', 'accent');
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const raw = await file.text();
    const ok = await importLibraryBackup(raw);
    notify(ok ? 'Library backup restored.' : 'Invalid MICA backup JSON.', ok ? 'accent' : 'error');
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Clean Modern Header */}
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--mica-text)]">
              Your Library
            </h1>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
            <button
              type="button"
              onClick={() => {
                if (syncUsername) {
                  void syncLibraryNow();
                } else {
                  setActiveView('settings');
                }
              }}
              disabled={syncBusy}
              title={syncUsername ? `Sync library as @${syncUsername}` : 'Link cross-device sync username in Settings'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full mica-surface text-xs font-medium text-[var(--mica-accent)] hover:brightness-110 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
            <button
              type="button"
              onClick={() => {
                dismissMobileKeypad();
                setTab('history');
                setSelectedPlaylistId(null);
              }}
              title="Recent History"
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full mica-surface text-xs font-medium cursor-pointer ${
                tab === 'history'
                  ? 'text-[var(--mica-accent)] border-[var(--mica-accent)]'
                  : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Recent</span>
            </button>
            <button
              type="button"
              onClick={handleExportBackup}
              title="Export Library Backup (JSON)"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full mica-surface text-xs font-medium text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Backup</span>
            </button>
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              title="Restore Library Backup (JSON)"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full mica-surface text-xs font-medium text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Restore</span>
            </button>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleImportBackupFile(e)}
              className="hidden"
            />
          </div>
        </div>

        {/* 2x2 Collection Cards + MICA Jam & Recent (matching S:\mica\samples) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => {
              dismissMobileKeypad();
              setTab('favorites');
              setSelectedPlaylistId(null);
              scrollToContent();
            }}
            className="relative h-24 rounded-2xl bg-gradient-to-br from-violet-600 to-purple-700 p-4 text-left overflow-hidden shadow-md hover:brightness-110 transition-all cursor-pointer"
          >
            <div className="font-display text-sm sm:text-base font-bold text-white">Liked Songs</div>
            <div className="text-xs text-white/80 mt-1 font-tabular">{favorites.length} tracks</div>
            <Heart className="w-10 h-10 text-white/25 fill-current absolute right-3 bottom-2.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              dismissMobileKeypad();
              setTab('downloaded');
              setSelectedPlaylistId(null);
              scrollToContent();
            }}
            className="relative h-24 rounded-2xl bg-gradient-to-br from-slate-700 to-slate-800 p-4 text-left overflow-hidden shadow-md hover:brightness-110 transition-all cursor-pointer"
          >
            <div className="font-display text-sm sm:text-base font-bold text-white">Downloaded</div>
            <div className="text-xs text-white/80 mt-1 font-tabular">{offlineTracks.length} tracks</div>
            <Check className="w-10 h-10 text-white/25 absolute right-3 bottom-2.5" />
          </button>

          <button
            type="button"
            onClick={() => setActiveView('home')}
            className="relative h-24 rounded-2xl bg-gradient-to-br from-orange-500 to-red-600 p-4 text-left overflow-hidden shadow-md hover:brightness-110 transition-all cursor-pointer"
          >
            <div className="font-display text-sm sm:text-base font-bold text-white">Trending Hits</div>
            <div className="text-xs text-white/80 mt-1">Tamil charts</div>
            <Flame className="w-10 h-10 text-white/25 absolute right-3 bottom-2.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              dismissMobileKeypad();
              setTab('history');
              setSelectedPlaylistId(null);
              scrollToContent();
            }}
            className="relative h-24 rounded-2xl bg-gradient-to-br from-teal-600 to-emerald-700 p-4 text-left overflow-hidden shadow-md hover:brightness-110 transition-all cursor-pointer"
          >
            <div className="font-display text-sm sm:text-base font-bold text-white">My Top 50</div>
            <div className="text-xs text-white/80 mt-1">Most played</div>
            <TrendingUp className="w-10 h-10 text-white/25 absolute right-3 bottom-2.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              dismissMobileKeypad();
              setTab('jam');
              setSelectedPlaylistId(null);
              scrollToContent();
            }}
            className={`rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 p-4 text-left shadow-md hover:brightness-110 transition-all cursor-pointer ${
              tab === 'jam' ? 'ring-2 ring-white/50' : ''
            }`}
          >
            <MicaJamIcon className="w-5 h-5 text-white mb-2" />
            <div className="font-display text-sm sm:text-base font-bold text-white">MICA Jam</div>
            <div className="text-xs text-white/80 mt-0.5">Listen together worldwide</div>
          </button>

          <button
            type="button"
            onClick={() => {
              dismissMobileKeypad();
              setTab('playlists');
              scrollToContent();
            }}
            className={`rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 p-4 text-left shadow-md hover:brightness-110 transition-all cursor-pointer ${
              tab === 'playlists' ? 'ring-2 ring-white/50' : ''
            }`}
          >
            <ListMusic className="w-5 h-5 text-white mb-2" />
            <div className="font-display text-sm sm:text-base font-bold text-white">Your Playlists</div>
            <div className="text-xs text-white/80 mt-0.5 font-tabular">{playlists.length} saved</div>
          </button>
        </div>
      </div>

      {/* Favorites Tab */}
      <div ref={contentSectionRef} className="scroll-mt-4">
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
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--mica-text-secondary)]">
                  Create Custom Playlist
                </span>
                <button
                  type="button"
                  onClick={() => setImportOpen((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--mica-accent)] hover:underline cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  {importOpen ? 'Close Import' : 'Import Code'}
                </button>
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

            {importOpen ? (
              <form
                onSubmit={handleImportCode}
                className="rounded-2xl mica-surface p-4 space-y-2.5"
              >
                <div className="text-xs font-medium text-[var(--mica-text-secondary)]">
                  Import MICA Share Code or YouTube Playlist URL
                </div>
                <textarea
                  rows={3}
                  value={importCode}
                  onChange={(e) => setImportCode(e.target.value)}
                  placeholder="Paste MICA:PLAYLIST:..., deep link, or youtube.com/playlist?list=..."
                  className="w-full px-3 py-2 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] font-mono text-[11px] text-[var(--mica-text)] focus:outline-none focus:border-[var(--mica-accent)] resize-none"
                />
                <button
                  type="submit"
                  disabled={importing || !importCode.trim()}
                  className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  {importing ? 'Decoding & Matching…' : 'Decode & Import'}
                </button>
              </form>
            ) : null}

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
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PlaylistMosaicArtwork
                          tracks={pl.tracks}
                          fallbackUrl={pl.coverUrl}
                          alt={pl.name}
                          className="w-9 h-9 rounded-lg shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{pl.name}</div>
                          <div className="text-xs text-[var(--mica-text-muted)] font-tabular">
                            {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                          </div>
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
                    <div className="flex items-center gap-3 min-w-0">
                      {activePlaylist.coverUrl || activePlaylist.tracks[0]?.artworkUrl ? (
                        <TrackArtwork
                          src={activePlaylist.coverUrl || activePlaylist.tracks[0]?.artworkUrl}
                          alt={activePlaylist.name}
                          className="w-12 h-12 rounded-xl shrink-0"
                        />
                      ) : null}
                      <div className="min-w-0">
                        <h2 className="font-display text-lg font-bold text-[var(--mica-text)] truncate">
                          {activePlaylist.name}
                        </h2>
                        <p className="text-xs text-[var(--mica-text-muted)] font-tabular">
                          {activePlaylist.tracks.length} tracks
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    {activePlaylist.tracks.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => playTrack(activePlaylist.tracks[0], activePlaylist.tracks)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold whitespace-nowrap cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          Play All
                        </button>
                        <button
                          type="button"
                          onClick={() => void sharePlaylist(activePlaylist)}
                          title="Copy MICA Android raw-deflate playlist share code"
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-[var(--mica-border-strong)] text-xs text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] whitespace-nowrap cursor-pointer"
                        >
                          <MicaShareIcon className="w-3.5 h-3.5" />
                          Share
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(activePlaylist.id);
                        setRenameDraft(activePlaylist.name);
                      }}
                      className="px-3 py-2 rounded-xl border border-[var(--mica-border-strong)] text-xs text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] whitespace-nowrap cursor-pointer"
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

      {/* Jam Sync Tab (Inside Library ONLY) */}
      {tab === 'jam' && <JamSyncView embedded />}

      {/* Downloaded Tab */}
      {tab === 'downloaded' && (
        <div className="rounded-2xl mica-surface p-3">
          {offlineTracks.length > 0 ? (
            <div className="space-y-0.5">
              {offlineTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  contextQueue={offlineTracks}
                  onRemove={() => void toggleOfflineTrack(track)}
                  removeLabel="Remove offline copy"
                />
              ))}
            </div>
          ) : (
            <div className="py-16 text-center text-sm text-[var(--mica-text-muted)]">
              Save any playing track offline from the player dock to listen without internet.
            </div>
          )}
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
      </div>

      {/* Mobile Library Footer Crest */}
      <div className="md:hidden pt-2">
        <CreatorCrest variant="footer" />
      </div>
    </div>
  );
};
