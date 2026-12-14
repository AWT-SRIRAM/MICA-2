import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
  const GATEWAY_ORIGIN = 'https://mica-gateway.tgbsri2006.workers.dev';
  const origFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === 'string' && input.startsWith('/api/')) {
      return origFetch(`${GATEWAY_ORIGIN}${input}`, init);
    }
    if (input instanceof Request && input.url.startsWith(`${window.location.origin}/api/`)) {
      const rewritten = input.url.replace(window.location.origin, GATEWAY_ORIGIN);
      return origFetch(new Request(rewritten, input), init);
    }
    return origFetch(input, init);
  };
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator && !('__TAURI_INTERNALS__' in window)) {
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      regs.forEach((reg) => {
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        void reg.update();
      });
    })
    .catch(() => {});
}

createRoot(document.getElementById('root')!).render(<App />);
