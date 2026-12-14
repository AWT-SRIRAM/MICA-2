declare const __MICA_TARGET__: 'web' | 'desktop';

export interface PlatformCapabilities {
  localVideoCinema: boolean;
  sqliteLocalLibrary: boolean;
  windowsSmtc: boolean;
  shieldWebViewPip: boolean;
  nativeAutoUpdater: boolean;
}

export interface PlatformAdapter {
  readonly isDesktop: boolean;
  readonly target: 'web' | 'desktop';
  readonly capabilities: PlatformCapabilities;
  invokeDesktop<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T>;
}

function detectDesktopRuntime(): boolean {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    return true;
  }
  if (typeof __MICA_TARGET__ !== 'undefined' && __MICA_TARGET__ === 'desktop') {
    return true;
  }
  return false;
}

const isDesktop = detectDesktopRuntime();

/**
 * Platform Adapter boundary.
 * On Web PWA builds, `isDesktop` is compile-time `false`, guaranteeing that all
 * local video cinema UI and native Rust/libmpv IPC modules remain excluded.
 */
export const MICA_GATEWAY_ORIGIN = 'https://mica-gateway.tgbsri2006.workers.dev';

export function resolveGatewayUrl(url: string): string {
  if (!url) return url;
  const runtimeDesktop =
    isDesktop || (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window);
  if (runtimeDesktop && url.startsWith('/api/')) {
    return `${MICA_GATEWAY_ORIGIN}${url}`;
  }
  return url;
}

export const platformAdapter: PlatformAdapter = {
  isDesktop,
  target: isDesktop ? 'desktop' : 'web',
  capabilities: {
    localVideoCinema: isDesktop,
    sqliteLocalLibrary: isDesktop,
    windowsSmtc: isDesktop,
    shieldWebViewPip: isDesktop,
    nativeAutoUpdater: isDesktop,
  },
  async invokeDesktop<T = unknown>(
    command: string,
    args?: Record<string, unknown>
  ): Promise<T> {
    if (!isDesktop) {
      throw new Error(`Desktop command "${command}" is unavailable in the Web PWA build.`);
    }
    const tauri = (
      window as unknown as {
        __TAURI_INTERNALS__?: {
          invoke: <R>(cmd: string, payload?: Record<string, unknown>) => Promise<R>;
        };
      }
    ).__TAURI_INTERNALS__;
    if (!tauri?.invoke) {
      throw new Error('Tauri IPC runtime is not initialized.');
    }
    return tauri.invoke<T>(command, args);
  },
};
