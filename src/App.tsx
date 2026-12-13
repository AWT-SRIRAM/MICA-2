import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  HardDrive,
  ListMusic,
  PanelRight,
  Plus,
  Radio,
} from 'lucide-react';
import { MicaProvider, useMica, type ActiveView } from './context/MicaContext';
import { platformAdapter } from './platform/adapter';
import {
  MicaHomeIcon,
  MicaLibraryIcon,
  MicaPlaylistsIcon,
  MicaRadioIcon,
  MicaSearchIcon,
  MicaSettingsIcon,
  MicaShortsIcon,
  MicaYouTubeIcon,
} from './components/MicaIcons';
import { CreatorCrest } from './components/CreatorCrest';
import { NowPlayingModal } from './components/NowPlayingModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PlayerDock } from './components/PlayerDock';
import { PlayerDrawers } from './components/PlayerDrawers';
import { RightNowPlayingPanel } from './components/RightNowPlayingPanel';
import { HomeView } from './views/HomeView';
import { SearchView } from './views/SearchView';
import { RadioView } from './views/RadioView';
import { ShieldStreamView } from './views/ShieldStreamView';
import { DesktopCinemaView } from './views/DesktopCinemaView';
import { LibraryView } from './views/LibraryView';
import { SettingsView } from './views/SettingsView';
import { dismissMobileKeypad, useTouchScrollDismissKeypad } from './utils/keypad';

type NavActionId = ActiveView | 'playlists' | 'shorts';

const SIDEBAR_NAV_ITEMS: Array<{
  id: NavActionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', icon: MicaHomeIcon },
  { id: 'search', label: 'Search', icon: MicaSearchIcon },
  { id: 'playlists', label: 'Playlists', icon: MicaPlaylistsIcon },
  { id: 'radio', label: 'Radio', icon: MicaRadioIcon },
  { id: 'shield', label: 'YouTube', icon: MicaYouTubeIcon },
  { id: 'shorts', label: 'Shorts', icon: MicaShortsIcon },
  ...(platformAdapter.isDesktop
    ? [{ id: 'local-cinema' as NavActionId, label: 'Local PC', icon: HardDrive }]
    : []),
  { id: 'library', label: 'Library', icon: MicaLibraryIcon },
  { id: 'settings', label: 'Settings', icon: MicaSettingsIcon },
];

const MOBILE_NAV_ITEMS = SIDEBAR_NAV_ITEMS.filter((item) =>
  ['home', 'search', 'shield', 'library'].includes(item.id)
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
    openInShield,
    createPlaylist,
    playKodaiFm,
    rightPanelOpen,
    setRightPanelOpen,
    currentTrack,
    jamRoom,
    currentTime,
    seekTo,
    togglePlay,
    nowPlayingOpen,
    setNowPlayingOpen,
    autoplayMuted,
    unmuteAutoplay,
    toast,
  } = useMica();

  const [quickSearchQuery, setQuickSearchQuery] = useState('');
  const topSearchInputRef = useRef<HTMLInputElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const [sidebarPlOpen, setSidebarPlOpen] = useState(false);

  useTouchScrollDismissKeypad(mainScrollRef);

  const handleNavSelect = (navId: NavActionId) => {
    dismissMobileKeypad();
    if (navId === 'playlists') {
      setLibraryTab('playlists');
      setActiveView('library');
      return;
    }
    if (navId === 'jam') {
      setLibraryTab('jam');
      setActiveView('library');
      return;
    }
    if (navId === 'shorts') {
      openInShield('Tamil music trending #shorts');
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
    if (navId === 'shorts') {
      return false;
    }
    if (navId === 'library') {
      return activeView === 'library' && libraryTab !== 'playlists';
    }
    return activeView === navId;
  };
  const [sidebarPlName, setSidebarPlName] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        goBack();
      } else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing) {
        e.preventDefault();
        topSearchInputRef.current?.focus();
      } else if (e.key === ' ' && !typing && currentTrack) {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft' && !typing && !e.altKey && currentTrack && !currentTrack.isLive) {
        e.preventDefault();
        seekTo(Math.max(0, currentTime - 5));
      } else if (e.key === 'ArrowRight' && !typing && !e.altKey && currentTrack && !currentTrack.isLive) {
        e.preventDefault();
        seekTo(currentTime + 5);
      } else if (e.key === 'Escape' && !typing) {
        if (nowPlayingOpen) {
          setNowPlayingOpen(false);
        } else if (canGoBack) {
          goBack();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canGoBack, currentTime, currentTrack, goBack, nowPlayingOpen, seekTo, setNowPlayingOpen, togglePlay]);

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
    <div className="h-[100dvh] w-screen overflow-hidden mica-canvas-bg flex flex-col">
      {/* Main Row: 248px Left Sidebar + Workspace + Right Now Playing Panel */}
      <div className="flex-1 min-h-0 flex">
        {/* 248px Desktop/Laptop Sidebar */}
        <aside className="mica-sidebar hidden md:flex w-[248px] shrink-0 flex-col justify-between p-4 gap-3 overflow-hidden">
          <div className="space-y-4 flex-1 min-h-0 flex flex-col overflow-y-auto pr-0.5">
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

            {/* Pinned Kodai 100.5 FM One-Tap Launcher */}
            <button
              type="button"
              onClick={playKodaiFm}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer border ${
                currentTrack?.id === 'kodai-fm-1005'
                  ? 'bg-[var(--mica-accent-soft)] border-[var(--mica-accent)] text-[var(--mica-accent)]'
                  : 'mica-surface border-[var(--mica-border)] text-[var(--mica-text)] hover:border-[var(--mica-accent)]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Radio className="w-4 h-4 text-[var(--mica-accent)] shrink-0" />
                <span className="truncate">Kodai 100.5 FM</span>
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-[9px] font-bold uppercase tracking-wider shrink-0">
                Live
              </span>
            </button>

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

          <div className="pt-2 flex flex-col gap-2 px-1 shrink-0">
            <PWAInstallButton compact />
            <CreatorCrest variant="sidebar" />
          </div>
        </aside>

        {/* Right Workspace Column (Spotify Web-style full-height canvas, no top bar) */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Main Scrollable Viewport */}
          <main ref={mainScrollRef} className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 pt-5">
            {autoplayMuted ? (
              <button
                type="button"
                onClick={unmuteAutoplay}
                className="max-w-[1220px] mx-auto mb-3 w-full px-4 py-2 rounded-full bg-rose-500/20 border border-rose-500/40 text-xs font-semibold text-rose-200 flex items-center justify-center gap-2 cursor-pointer hover:bg-rose-500/30 transition-colors"
              >
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                Kodai 100.5 FM is live — tap anywhere to unmute
              </button>
            ) : null}
            <div className="max-w-[1220px] mx-auto space-y-5">
              {/* Compact Inline Spotify-Style Action Strip (Back, Quick Search, Jam Pill) */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  {canGoBack ? (
                    <button
                      type="button"
                      onClick={goBack}
                      aria-label="Go back"
                      title="Go back (Alt + Left)"
                      className="w-9 h-9 rounded-full flex items-center justify-center mica-surface text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setActiveView('home')}
                    className="flex items-center gap-2 md:hidden shrink-0 cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-lg overflow-hidden bg-[#03060C] border border-[var(--mica-border-strong)]">
                      <img src="/mica-logo.png" alt="MICA" className="w-full h-full object-cover" />
                    </div>
                    <span className="font-display text-base font-bold text-[var(--mica-text)]">MICA</span>
                  </button>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      dismissMobileKeypad();
                      if (quickSearchQuery.trim()) setActiveView('search');
                    }}
                    className="relative flex-1 max-w-md hidden sm:block"
                  >
                    <MicaSearchIcon className="w-4 h-4 text-[var(--mica-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={topSearchInputRef}
                      type="text"
                      enterKeyHint="search"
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
                      className="w-full pl-10 pr-4 py-2 rounded-full mica-surface text-xs sm:text-sm text-[var(--mica-text)] placeholder:text-[var(--mica-text-muted)] focus:outline-none focus:border-[var(--mica-accent)]"
                    />
                  </form>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveView('radio')}
                    aria-label="Open Live Radio"
                    title="Live Radio (Kodai FM 100.5)"
                    className={`md:hidden w-9 h-9 flex items-center justify-center rounded-full mica-surface cursor-pointer ${
                      activeView === 'radio'
                        ? 'text-[var(--mica-accent)] border-[var(--mica-accent)]'
                        : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                    }`}
                  >
                    <MicaRadioIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView('settings')}
                    aria-label="Open settings"
                    className="md:hidden w-9 h-9 flex items-center justify-center rounded-full mica-surface text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
                  >
                    <MicaSettingsIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPanelOpen(!rightPanelOpen)}
                    aria-label="Toggle Now Playing side panel"
                    title="Toggle Now Playing Panel"
                    className={`hidden lg:flex w-9 h-9 items-center justify-center rounded-full mica-surface cursor-pointer transition-colors ${
                      rightPanelOpen
                        ? 'text-[var(--mica-accent)] border-[var(--mica-accent)]'
                        : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                    }`}
                  >
                    <PanelRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {activeView === 'home' && <HomeView onQuickSearch={handleQuickSearch} />}
              {activeView === 'search' && <SearchView initialQuery={quickSearchQuery} />}
              {activeView === 'radio' && <RadioView />}
              {activeView === 'shield' && <ShieldStreamView />}
              {activeView === 'local-cinema' && platformAdapter.isDesktop && <DesktopCinemaView />}
              {(activeView === 'library' || activeView === 'jam') && <LibraryView />}
              {activeView === 'settings' && <SettingsView />}
            </div>
          </main>
        </div>

        {/* Right Now Playing Panel (Desktop lg+) */}
        <RightNowPlayingPanel />
      </div>

      {/* Spotify-Style Now Playing Modal */}
      <NowPlayingModal />

      {/* Slide-over Drawers (Synced Lyrics, Queue) */}
      <PlayerDrawers />

      {/* Persistent 80px Bottom Player Dock */}
      <PlayerDock />

      {/* Mobile Bottom Navigation Bar (< md) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden mica-dock border-t border-[var(--mica-border)] grid grid-cols-4 min-h-14 pb-[env(safe-area-inset-bottom)] shrink-0 z-30"
      >
        {MOBILE_NAV_ITEMS.map(({ id, label, icon: Icon }) => {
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
