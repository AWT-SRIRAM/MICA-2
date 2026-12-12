import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Compass,
  HardDrive,
  ListMusic,
  Plus,
  Radio,
} from 'lucide-react';
import { MicaProvider, useMica, type ActiveView } from './context/MicaContext';
import { platformAdapter } from './platform/adapter';
import {
  MicaHomeIcon,
  MicaJamIcon,
  MicaLibraryIcon,
  MicaPlaylistsIcon,
  MicaSearchIcon,
  MicaSettingsIcon,
  MicaYouTubeIcon,
} from './components/MicaIcons';
import { IntroTourModal } from './components/IntroTourModal';
import { NowPlayingModal } from './components/NowPlayingModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PlayerDock } from './components/PlayerDock';
import { PlayerDrawers } from './components/PlayerDrawers';
import { HomeView } from './views/HomeView';
import { SearchView } from './views/SearchView';
import { ShieldStreamView } from './views/ShieldStreamView';
import { DesktopCinemaView } from './views/DesktopCinemaView';
import { LibraryView } from './views/LibraryView';
import { JamSyncView } from './views/JamSyncView';
import { SettingsView } from './views/SettingsView';

type NavActionId = ActiveView | 'playlists';

const SIDEBAR_NAV_ITEMS: Array<{
  id: NavActionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', icon: MicaHomeIcon },
  { id: 'search', label: 'Search', icon: MicaSearchIcon },
  { id: 'playlists', label: 'Playlists', icon: MicaPlaylistsIcon },
  { id: 'shield', label: 'YouTube', icon: MicaYouTubeIcon },
  ...(platformAdapter.isDesktop
    ? [{ id: 'local-cinema' as NavActionId, label: 'Local PC', icon: HardDrive }]
    : []),
  { id: 'library', label: 'Library', icon: MicaLibraryIcon },
  { id: 'jam', label: 'Jam Sync', icon: MicaJamIcon },
  { id: 'settings', label: 'Settings', icon: MicaSettingsIcon },
];

const TOP_NAV_ITEMS = SIDEBAR_NAV_ITEMS.filter(
  (item) => item.id !== 'settings' && item.id !== 'jam'
);

const MicaShell: React.FC = () => {
  const {
    activeView,
    setActiveView,
    canGoBack,
    goBack,
    playlists,
    selectedPlaylistId,
    setSelectedPlaylistId,
    libraryTab,
    setLibraryTab,
    createPlaylist,
    jamRoom,
    toast,
  } = useMica();

  const [quickSearchQuery, setQuickSearchQuery] = useState('');
  const topSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [sidebarPlOpen, setSidebarPlOpen] = useState(false);

  const handleNavSelect = (navId: NavActionId) => {
    if (navId === 'playlists') {
      setLibraryTab('playlists');
      setActiveView('library');
      return;
    }
    if (navId === 'library' && libraryTab === 'playlists' && !selectedPlaylistId) {
      setLibraryTab('favorites');
    }
    setActiveView(navId);
  };

  const isNavActive = (navId: NavActionId): boolean => {
    if (navId === 'playlists') {
      return activeView === 'library' && libraryTab === 'playlists';
    }
    if (navId === 'library') {
      return activeView === 'library' && libraryTab !== 'playlists';
    }
    return activeView === navId;
  };
  const [sidebarPlName, setSidebarPlName] = useState('');
  const [tourOpen, setTourOpen] = useState(() => {
    try {
      return !localStorage.getItem('mica:intro_seen_v1');
    } catch {
      return false;
    }
  });

  const closeTour = () => {
    setTourOpen(false);
    try {
      localStorage.setItem('mica:intro_seen_v1', '1');
    } catch {
      // ignore storage failure
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        goBack();
      } else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
          e.preventDefault();
          topSearchInputRef.current?.focus();
        }
      } else if (e.key === 'Escape' && canGoBack) {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
          goBack();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canGoBack, goBack]);

  const handleQuickSearch = (query: string) => {
    setQuickSearchQuery(query);
    setActiveView('search');
  };

  const handleSidebarPlaylistCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sidebarPlName.trim()) return;
    const pl = await createPlaylist(sidebarPlName.trim());
    setSidebarPlName('');
    setSidebarPlOpen(false);
    setSelectedPlaylistId(pl.id);
    setActiveView('library');
  };

  return (
    <div className="h-screen w-screen overflow-hidden mica-canvas-bg flex flex-col">
      {/* Main Row: 248px Left Sidebar + Workspace */}
      <div className="flex-1 min-h-0 flex">
        {/* 248px Desktop/Laptop Sidebar */}
        <aside className="mica-sidebar hidden md:flex w-[248px] shrink-0 flex-col justify-between p-4 gap-3">
          <div className="space-y-5 flex-1 min-h-0 flex flex-col">
            {/* Brand mark */}
            <button
              type="button"
              onClick={() => setActiveView('home')}
              className="flex items-center gap-3 px-2 py-1 text-left cursor-pointer group shrink-0"
            >
              <div className="w-11 h-11 rounded-xl overflow-hidden bg-[#03060C] border border-[var(--mica-border-strong)] shadow-md shrink-0">
                <img
                  src="/mica-logo.png"
                  alt="MICA"
                  className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
              </div>
              <span className="font-display text-xl font-bold tracking-tight text-[var(--mica-text)] whitespace-nowrap">
                MICA
              </span>
            </button>

            {/* Primary Navigation */}
            <nav aria-label="Sidebar navigation" className="space-y-1 shrink-0">
              {SIDEBAR_NAV_ITEMS.map(({ id, label, icon: Icon }) => {
                const active = isNavActive(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleNavSelect(id)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'mica-selected-glass text-[var(--mica-accent)]'
                        : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4 shrink-0" />
                      {label}
                    </span>
                    {id === 'jam' && jamRoom ? (
                      <span className="font-tabular text-[11px] text-[var(--mica-accent)]">
                        {jamRoom.roomCode}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>

            {/* Custom Playlists */}
            <div className="pt-4 border-t border-[var(--mica-border)] flex-1 min-h-0 flex flex-col">
              <div className="flex items-center justify-between px-3 mb-2">
                <span className="text-xs font-medium text-[var(--mica-text-muted)]">Playlists</span>
                <button
                  type="button"
                  onClick={() => setSidebarPlOpen((v) => !v)}
                  aria-label="Create playlist"
                  className="w-7 h-7 flex items-center justify-center rounded-lg text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {sidebarPlOpen ? (
                <form onSubmit={handleSidebarPlaylistCreate} className="px-2 mb-2 flex gap-1.5">
                  <input
                    type="text"
                    value={sidebarPlName}
                    onChange={(e) => setSidebarPlName(e.target.value)}
                    placeholder="Playlist name…"
                    autoFocus
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-xs text-[var(--mica-text)] focus:outline-none focus:border-[var(--mica-accent)]"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold cursor-pointer"
                  >
                    Add
                  </button>
                </form>
              ) : null}

              <div className="flex-1 overflow-y-auto space-y-0.5 pr-1">
                {playlists.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-[var(--mica-text-muted)]">
                    No playlists yet
                  </p>
                ) : (
                  playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        setSelectedPlaylistId(pl.id);
                        setActiveView('library');
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs transition-colors truncate cursor-pointer ${
                        activeView === 'library' && selectedPlaylistId === pl.id
                          ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)] font-medium'
                          : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)]'
                      }`}
                    >
                      <ListMusic className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{pl.name}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--mica-border)] flex items-center justify-start px-2">
            <PWAInstallButton compact />
          </div>
        </aside>

        {/* Right Workspace Column */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Clean 3-Zone Top Bar */}
          <header className="h-14 lg:h-16 px-4 lg:px-8 border-b border-[var(--mica-border)] flex items-center justify-between gap-8 shrink-0">
            {/* Zone 1: Back Button + Brand Lockup */}
            <div className="flex items-center gap-2 shrink-0">
              {canGoBack ? (
                <button
                  type="button"
                  onClick={goBack}
                  aria-label="Go back"
                  title="Go back (Alt + Left)"
                  className="w-9 h-9 rounded-xl flex items-center justify-center border border-[var(--mica-border)] text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setActiveView('home')}
                className="flex items-center gap-2.5 shrink-0 cursor-pointer group md:hidden"
              >
                <div className="w-9 h-9 rounded-xl overflow-hidden bg-[#03060C] border border-[var(--mica-border-strong)] shadow-sm shrink-0">
                  <img
                    src="/mica-logo.png"
                    alt="MICA"
                    className="w-full h-full object-cover"
                  />
                </div>
                <span className="font-display text-lg font-bold tracking-tight text-[var(--mica-text)] whitespace-nowrap">
                  MICA
                </span>
              </button>
            </div>

            {/* Zone 2: Top Navigation Links (Home, Search, Playlists, YouTube, Library) + Quick Search */}
            <div className="hidden md:flex items-center gap-4 lg:gap-5 flex-1 min-w-0">
              <nav
                aria-label="Primary navigation"
                className="flex items-center gap-3 lg:gap-4 text-xs lg:text-sm font-medium text-[var(--mica-text-secondary)] shrink-0"
              >
                {TOP_NAV_ITEMS.map(({ id, label, icon: Icon }) => {
                  const active = isNavActive(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleNavSelect(id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)] font-semibold'
                          : 'hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {label}
                    </button>
                  );
                })}
              </nav>

              <div className="relative flex-1 max-w-xs hidden xl:block">
                <MicaSearchIcon className="w-3.5 h-3.5 text-[var(--mica-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={topSearchInputRef}
                  type="text"
                  value={quickSearchQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setQuickSearchQuery(val);
                    if (val.trim()) setActiveView('search');
                  }}
                  onFocus={() => {
                    if (quickSearchQuery.trim()) setActiveView('search');
                  }}
                  placeholder="What do you want to play? (/)"
                  className="w-full pl-8 pr-3 py-1.5 rounded-full bg-[var(--mica-surface)] border border-[var(--mica-border)] text-xs text-[var(--mica-text)] placeholder:text-[var(--mica-text-muted)] focus:outline-none focus:border-[var(--mica-accent)]"
                />
              </div>
            </div>

            {/* Zone 3: Settings (mobile) + Jam Sync */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveView('settings')}
                aria-label="Open settings"
                className={`md:hidden w-9 h-9 flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  activeView === 'settings'
                    ? 'bg-[var(--mica-accent-soft)] text-[var(--mica-accent)]'
                    : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                }`}
              >
                <MicaSettingsIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setActiveView(activeView === 'jam' ? 'shield' : 'jam')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold hover:bg-[var(--mica-accent-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {activeView === 'jam' ? (
                  <>
                    <Compass className="w-3.5 h-3.5" />
                    YouTube Shield
                  </>
                ) : (
                  <>
                    <Radio className="w-3.5 h-3.5" />
                    {jamRoom ? `Jam ${jamRoom.roomCode}` : 'Jam Sync'}
                  </>
                )}
              </button>
            </div>
          </header>

          {/* Main Scrollable Viewport */}
          <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 pt-6">
            <div className="max-w-[1180px] mx-auto">
              {activeView === 'home' && <HomeView onQuickSearch={handleQuickSearch} />}
              {activeView === 'search' && <SearchView initialQuery={quickSearchQuery} />}
              {activeView === 'shield' && <ShieldStreamView />}
              {activeView === 'local-cinema' && platformAdapter.isDesktop && <DesktopCinemaView />}
              {activeView === 'library' && <LibraryView />}
              {activeView === 'jam' && <JamSyncView />}
              {activeView === 'settings' && <SettingsView onReplayTour={() => setTourOpen(true)} />}
            </div>
          </main>
        </div>
      </div>

      {/* Rose-Glow Intro Feature Tour & Spotify-Style Now Playing Modal */}
      <IntroTourModal open={tourOpen} onClose={closeTour} />
      <NowPlayingModal />

      {/* Slide-over Drawers (10-Band EQ, Synced Lyrics, Queue) */}
      <PlayerDrawers />

      {/* Persistent 80px Bottom Player Dock */}
      <PlayerDock />

      {/* Mobile Bottom Navigation Bar (< md) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden mica-dock border-t border-[var(--mica-border)] grid grid-cols-5 h-14 shrink-0 z-30"
      >
        {TOP_NAV_ITEMS.slice(0, 5).map(({ id, label, icon: Icon }) => {
          const active = isNavActive(id);
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleNavSelect(id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                active ? 'text-[var(--mica-accent)]' : 'text-[var(--mica-text-muted)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Offline & Toast Notifications */}
      <OfflineIndicator />
      {toast ? (
        <div
          role="status"
          className={`fixed bottom-24 right-5 z-50 px-4 py-2.5 rounded-xl text-xs font-medium shadow-lg border ${
            toast.tone === 'error'
              ? 'bg-rose-950/90 border-rose-500/40 text-rose-100'
              : toast.tone === 'accent'
                ? 'bg-[var(--mica-accent)] border-transparent text-[var(--mica-accent-contrast)]'
                : 'mica-surface-elevated text-[var(--mica-text)]'
          }`}
        >
          {toast.text}
        </div>
      ) : null}
    </div>
  );
};

export default function App() {
  return (
    <MicaProvider>
      <MicaShell />
    </MicaProvider>
  );
}
