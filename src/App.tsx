import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  PanelRight,
  Shield,
} from 'lucide-react';
import { MICA_SPRINGS } from './theme/micaMotion';
import { MicaProvider, useMica, type ActiveView } from './context/MicaContext';
import { platformAdapter } from './platform/adapter';
import {
  MicaDiceShuffleIcon,
  MicaLibraryDockIcon,
  MicaMusicDockIcon,
  MicaRadioIcon,
  MicaSearchDockIcon,
  MicaSearchIcon,
  MicaSettingsIcon,
  MicaVideoDockIcon,
} from './components/MicaIcons';
import { CreatorCrest } from './components/CreatorCrest';
import { NowPlayingModal } from './components/NowPlayingModal';
import { OfflineIndicator } from './components/PWAInstallButton';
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

type DockTabId = 'video' | 'music' | 'search' | 'library';

const DOCK_TABS: Array<{
  id: DockTabId;
  label: string;
  target: ActiveView;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'music', label: 'Music', target: 'home', icon: MicaMusicDockIcon },
  { id: 'search', label: 'Search', target: 'search', icon: MicaSearchDockIcon },
  {
    id: 'video',
    label: 'Video',
    target: platformAdapter.isDesktop ? 'local-cinema' : 'shield',
    icon: MicaVideoDockIcon,
  },
  { id: 'library', label: 'Library', target: 'library', icon: MicaLibraryDockIcon },
];

function getActiveViewTitle(view: ActiveView): string {
  switch (view) {
    case 'local-cinema':
      return 'Video Cinema';
    case 'home':
      return 'Music';
    case 'search':
      return 'Search';
    case 'library':
    case 'jam':
      return 'Library';
    case 'radio':
      return 'Radio';
    case 'shield':
      return 'Shield Browser';
    case 'settings':
      return 'Settings';
  }
}

const MicaShell: React.FC = () => {
  const {
    activeView,
    setActiveView,
    canGoBack,
    goBack,
    selectedPlaylistId,
    libraryTab,
    setLibraryTab,
    rightPanelOpen,
    setRightPanelOpen,
    currentTrack,
    currentTime,
    seekTo,
    togglePlay,
    stopPlayback,
    playRandomTamilSong,
    nowPlayingOpen,
    setNowPlayingOpen,
    isVideoFullscreen,
    setPendingLocalMediaPath,
    autoplayMuted,
    unmuteAutoplay,
    toast,
  } = useMica();

  const [quickSearchQuery, setQuickSearchQuery] = useState('');
  const mainScrollRef = useRef<HTMLElement | null>(null);

  useTouchScrollDismissKeypad(mainScrollRef);

  // Reset scroll position to the top whenever switching tabs/views
  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeView]);

  // Cold + Warm "Open With MICA" single-instance file routing
  useEffect(() => {
    if (!platformAdapter.isDesktop) return;
    let unlisten: (() => void) | undefined;

    const routeIncomingFile = (filePath: string) => {
      const clean = (filePath || '').trim();
      if (!clean) return;
      setPendingLocalMediaPath(clean);
      setActiveView('local-cinema');
    };

    void platformAdapter
      .invokeDesktop<string | null>('take_launch_file')
      .then((path) => {
        if (path) routeIncomingFile(path);
      })
      .catch(() => {});

    void import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<string>('desktop:open-file', (ev) => {
          if (ev.payload) routeIncomingFile(ev.payload);
        })
      )
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      unlisten?.();
    };
  }, [setActiveView, setPendingLocalMediaPath]);

  const handleDockSelect = (tab: (typeof DOCK_TABS)[number]) => {
    dismissMobileKeypad();
    if (tab.id === 'library' && libraryTab === 'playlists' && !selectedPlaylistId) {
      setLibraryTab('favorites');
    }
    setActiveView(tab.target);
  };

  const isDockActive = (tab: (typeof DOCK_TABS)[number]): boolean => {
    if (tab.id === 'video') {
      return activeView === 'local-cinema' || (!platformAdapter.isDesktop && activeView === 'shield');
    }
    if (tab.id === 'music') {
      return activeView === 'home' || activeView === 'radio';
    }
    if (tab.id === 'search') {
      return activeView === 'search';
    }
    return activeView === 'library' || activeView === 'jam';
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        goBack();
      } else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing) {
        e.preventDefault();
        setActiveView('search');
      } else if (e.key === ' ' && !typing && currentTrack && activeView !== 'local-cinema') {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === 's' && !typing && currentTrack && activeView !== 'local-cinema') {
        e.preventDefault();
        stopPlayback();
      } else if (
        e.key === 'ArrowLeft' &&
        !typing &&
        !e.altKey &&
        currentTrack &&
        !currentTrack.isLive &&
        activeView !== 'local-cinema'
      ) {
        e.preventDefault();
        seekTo(Math.max(0, currentTime - 5));
      } else if (
        e.key === 'ArrowRight' &&
        !typing &&
        !e.altKey &&
        currentTrack &&
        !currentTrack.isLive &&
        activeView !== 'local-cinema'
      ) {
        e.preventDefault();
        seekTo(currentTime + 5);
      } else if (e.key === 'Escape' && !typing) {
        if (activeView === 'local-cinema' || isVideoFullscreen) return;
        if (nowPlayingOpen) {
          setNowPlayingOpen(false);
        } else if (canGoBack) {
          goBack();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeView,
    canGoBack,
    currentTime,
    currentTrack,
    goBack,
    nowPlayingOpen,
    seekTo,
    setNowPlayingOpen,
    stopPlayback,
    togglePlay,
  ]);

  const handleQuickSearch = (query: string) => {
    setQuickSearchQuery(query);
    setActiveView('search');
  };

  const isCinemaView = activeView === 'local-cinema' && platformAdapter.isDesktop;

  return (
    <div className="h-[100dvh] w-screen overflow-hidden mica-canvas-bg flex flex-col">
      {/* Mobile-Only Header (Desktop uses Sidebar alone so there is only 1 logo & 56px more vertical space) */}
      {!isVideoFullscreen ? (
        <header className="md:hidden h-14 shrink-0 px-4 border-b border-[var(--mica-border)] flex items-center justify-between gap-3 z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            {canGoBack ? (
              <button
                type="button"
                onClick={goBack}
                aria-label="Go back"
                title="Go back (Alt + Left)"
                className="w-8 h-8 rounded-full flex items-center justify-center mica-surface text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setActiveView('home')}
              className="flex items-center gap-2.5 text-left cursor-pointer shrink-0 group"
            >
              <div className="w-8 h-8 rounded-xl p-[1.4px] bg-gradient-to-br from-[#7DD3FC] via-[#818CF8] to-[#F43F5E] shadow-[0_0_12px_rgba(56,189,248,0.28)] shrink-0">
                <div className="w-full h-full rounded-[10.5px] overflow-hidden bg-black">
                  <img src="/mica-logo.png" alt="MICA" className="w-full h-full object-cover" />
                </div>
              </div>
              <span className="font-display text-base sm:text-lg font-bold tracking-tight text-[var(--mica-text)]">
                MICA
              </span>
            </button>
            <span className="text-[var(--mica-text-muted)] text-xs hidden sm:inline">·</span>
            <span className="font-display text-sm font-semibold text-[var(--mica-text-secondary)] truncate hidden sm:inline">
              {getActiveViewTitle(activeView)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveView('settings')}
              aria-label="Open Settings"
              title="Settings & App Updates"
              className={`w-9 h-9 flex items-center justify-center rounded-full mica-surface mica-press cursor-pointer transition-colors ${
                activeView === 'settings'
                  ? 'text-[var(--mica-accent)] border-[var(--mica-accent)]'
                  : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
              }`}
            >
              <MicaSettingsIcon
                className={`w-4 h-4 transition-transform duration-300 ${
                  activeView === 'settings' ? 'rotate-90' : 'rotate-0'
                }`}
              />
            </button>
          </div>
        </header>
      ) : null}

      {/* Main 3-Column Spotify Web/PC Workspace */}
      <div className="flex-1 min-h-0 flex">
        {/* Left Navigation Sidebar (Desktop >= md) */}
        {!isVideoFullscreen ? (
          <aside
            aria-label="Primary MICA navigation"
            className="hidden md:flex w-[184px] shrink-0 mica-sidebar border-r border-[var(--mica-border)] flex-col justify-between p-2.5 z-20"
          >
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setActiveView('home')}
                title="MICA"
                className="flex items-center gap-2 px-1.5 py-1 text-left cursor-pointer group w-full"
              >
                <div className="w-8 h-8 rounded-xl p-[1.4px] bg-gradient-to-br from-[#7DD3FC] via-[#818CF8] to-[#F43F5E] shadow-[0_0_12px_rgba(56,189,248,0.28)] shrink-0">
                  <div className="w-full h-full rounded-[10.5px] overflow-hidden bg-black">
                    <img src="/mica-logo.png" alt="MICA" className="w-full h-full object-cover" />
                  </div>
                </div>
                <div className="flex items-center gap-1 min-w-0">
                  <span className="font-display text-sm font-bold tracking-tight text-[var(--mica-text)]">
                    MICA
                  </span>
                  <span className="text-[var(--mica-text-muted)] text-xs">·</span>
                  <span className="text-xs font-semibold text-[var(--mica-text-secondary)] truncate">
                    Music
                  </span>
                </div>
              </button>

              <nav className="space-y-1">
                {(
                  [
                    ...(platformAdapter.isDesktop
                      ? [{ id: 'local-cinema' as ActiveView, label: 'Local Videos', icon: MicaVideoDockIcon }]
                      : []),
                    { id: 'home', label: 'Music', icon: MicaMusicDockIcon },
                    { id: 'radio', label: 'Radio', icon: MicaRadioIcon },
                    { id: 'search', label: 'Search', icon: MicaSearchDockIcon },
                    { id: 'shield', label: 'Shield Browser', icon: Shield },
                    { id: 'library', label: 'Library', icon: MicaLibraryDockIcon },
                    { id: 'settings', label: 'Settings', icon: MicaSettingsIcon },
                  ] as Array<{ id: ActiveView; label: string; icon: React.ComponentType<{ className?: string }> }>
                ).map((item) => {
                  const Icon = item.icon;
                  const active =
                    item.id === 'library'
                      ? activeView === 'library' || activeView === 'jam'
                      : activeView === item.id;
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      data-active={active}
                      whileTap={{ scale: 0.94 }}
                      transition={MICA_SPRINGS.press}
                      onClick={() => {
                        dismissMobileKeypad();
                        if (item.id === 'library' && libraryTab === 'playlists' && !selectedPlaylistId) {
                          setLibraryTab('favorites');
                        }
                        setActiveView(item.id);
                      }}
                      className={`relative mica-nav-item w-full flex items-center gap-2.5 pl-3.5 pr-2.5 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
                        active
                          ? 'text-[var(--mica-accent)]'
                          : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)]'
                      }`}
                    >
                      {active ? (
                        <motion.span
                          layoutId="mica-sidebar-pill"
                          transition={MICA_SPRINGS.liquidPill}
                          className="absolute inset-0 -z-10 rounded-xl mica-selected-glass shadow-sm"
                        />
                      ) : null}
                      <Icon className="w-4 h-4 shrink-0 transition-transform duration-200" />
                      <span className="truncate">{item.label}</span>
                    </motion.button>
                  );
                })}
              </nav>
            </div>

            <div className="space-y-2">
              {currentTrack ? (
                <button
                  type="button"
                  data-active={rightPanelOpen}
                  onClick={() => setRightPanelOpen(!rightPanelOpen)}
                  className={`mica-nav-item w-full flex items-center gap-2.5 pl-3.5 pr-2.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                    rightPanelOpen
                      ? 'mica-selected-glass text-[var(--mica-accent)]'
                      : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] hover:bg-[var(--mica-surface-hover)]'
                  }`}
                >
                  <PanelRight className="w-4 h-4 shrink-0" />
                  <span className="truncate">Now Playing</span>
                </button>
              ) : null}
              <div className="pt-2 border-t border-[var(--mica-border)]">
                <CreatorCrest variant="sidebar" />
              </div>
            </div>
          </aside>
        ) : null}

        <main
          ref={mainScrollRef}
          className={`flex-1 min-w-0 ${
            isCinemaView
              ? isVideoFullscreen
                ? 'overflow-hidden p-0'
                : 'overflow-hidden px-4 sm:px-6 pt-3 pb-2'
              : 'overflow-y-auto mica-scroll-pane px-4 sm:px-6 lg:px-8 pt-4'
          }`}
        >
          {autoplayMuted && !isVideoFullscreen ? (
            <button
              type="button"
              onClick={unmuteAutoplay}
              className="max-w-[1220px] mx-auto mb-3 w-full px-4 py-2 rounded-full bg-rose-500/20 border border-rose-500/40 text-xs font-semibold text-rose-200 flex items-center justify-center gap-2 cursor-pointer hover:bg-rose-500/30 transition-colors"
            >
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              {currentTrack?.isLive ? `${currentTrack.title} is live — tap anywhere to unmute` : 'Playing muted by browser — tap anywhere to unmute'}
            </button>
          ) : null}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={isCinemaView ? 'cinema' : activeView}
              initial={isCinemaView ? false : { opacity: 0, y: 8, scale: 0.992 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={isCinemaView ? undefined : { opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.7 }}
              className={isCinemaView ? 'h-full w-full' : 'max-w-[1220px] mx-auto space-y-5'}
            >
              {activeView === 'home' && <HomeView onQuickSearch={handleQuickSearch} />}
              {activeView === 'search' && <SearchView initialQuery={quickSearchQuery} />}
              {activeView === 'radio' && <RadioView />}
              {activeView === 'shield' && <ShieldStreamView />}
              {isCinemaView && <DesktopCinemaView />}
              {(activeView === 'library' || activeView === 'jam') && <LibraryView />}
              {activeView === 'settings' && <SettingsView />}
              {!isCinemaView && activeView !== 'library' && activeView !== 'settings' ? (
                <div className="pt-2 pb-20 md:pb-6">
                  <CreatorCrest variant="footer" />
                </div>
              ) : null}
            </motion.div>
          </AnimatePresence>
        </main>

        {!isVideoFullscreen ? <RightNowPlayingPanel /> : null}
      </div>

      {/* Full-Screen Music Modal & Drawers */}
      <NowPlayingModal />
      <PlayerDrawers />

      {/* Persistent Music Mini-Player + Seek + Stop (Hidden in True Video Fullscreen & Local Videos) */}
      {!isVideoFullscreen && !isCinemaView ? <PlayerDock /> : null}

      {/* Mobile-Only 4-Tab Floating Liquid Glass Pill Dock (Video · Music · Search · Library) */}
      {!isVideoFullscreen ? (
        <div className="md:hidden shrink-0 px-3 pb-2.5 pt-1.5 z-30 flex justify-center">
          <nav
            aria-label="Primary MICA navigation"
            className="relative w-full max-w-lg h-14 rounded-[24px] mica-dock mica-liquid-dock border border-[var(--mica-border-strong)] shadow-xl grid grid-cols-4 items-center px-1.5 overflow-hidden"
          >
            {/* Fluid Gliding Liquid Glass Pill — rounded rectangle matching Android, stays inside bar */}
            <div
              aria-hidden="true"
              style={{
                width: 'calc((100% - 12px) / 4)',
                transform: `translateX(${Math.max(0, DOCK_TABS.findIndex((t) => isDockActive(t))) * 100}%)`,
                transition: 'transform 420ms cubic-bezier(0.22, 1.18, 0.36, 1)',
              }}
              className="mica-liquid-pill pointer-events-none absolute left-1.5 top-1.5 bottom-1.5 rounded-[18px] will-change-transform"
            />
            {DOCK_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = isDockActive(tab);
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleDockSelect(tab)}
                  className={`mica-no-touch-mark relative z-10 h-11 rounded-[18px] flex items-center justify-center gap-2 text-xs font-semibold transition-all duration-200 active:scale-95 cursor-pointer focus:outline-none ${
                    active
                      ? 'text-[var(--mica-accent)]'
                      : 'text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
                      active ? 'scale-110' : 'scale-100'
                    }`}
                  />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      ) : null}

      {/* Floating Monochrome Dice FAB — anchored to viewport shell outside scrolling motion.div */}
      {activeView === 'home' && !isVideoFullscreen && !nowPlayingOpen && !(rightPanelOpen && currentTrack) ? (
        <button
          type="button"
          onClick={() => void playRandomTamilSong()}
          aria-label="Play random Tamil song"
          title="Random Tamil Song"
          className={`fixed right-5 z-20 w-12 h-12 rounded-full mica-surface-elevated border border-[var(--mica-border-strong)] flex items-center justify-center text-[var(--mica-accent)] shadow-xl hover:scale-105 active:scale-95 transition-transform duration-200 cursor-pointer ${
            currentTrack ? 'bottom-[140px] md:bottom-[72px]' : 'bottom-[84px] md:bottom-6'
          }`}
        >
          <MicaDiceShuffleIcon className="w-5 h-5" />
        </button>
      ) : null}

      <OfflineIndicator />
      {toast ? (
        <div
          role="status"
          className={`fixed bottom-24 right-5 z-[120] px-4 py-2.5 rounded-xl text-xs font-medium shadow-lg border ${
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
