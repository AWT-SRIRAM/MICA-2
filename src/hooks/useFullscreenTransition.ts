import { useCallback, useEffect, useRef, useState } from 'react';
import { platformAdapter } from '../platform/adapter';

const ENTER_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const EXIT_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';

/**
 * GPU-only FLIP + spring fullscreen transition hook for MICA-2 (Web & Tauri v2 PC).
 * Captures the video layer rect before toggling fullscreen, then inverts & springs
 * via translate3d + scale + borderRadius without animating layout width/height.
 */
export function useFullscreenTransition(
  playerRootRef: React.RefObject<HTMLDivElement | null>,
  videoLayerRef: React.RefObject<HTMLDivElement | null>
) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const preFullscreenRectRef = useRef<DOMRect | null>(null);
  const controlledExitRef = useRef(false);

  const playEnterFlip = useCallback(() => {
    const videoEl = videoLayerRef.current;
    const prevRect = preFullscreenRectRef.current;
    if (!videoEl || !prevRect) return;

    const nextRect = videoEl.getBoundingClientRect();
    const scaleX = prevRect.width / Math.max(nextRect.width, 1);
    const scaleY = prevRect.height / Math.max(nextRect.height, 1);
    const dx = prevRect.left + prevRect.width / 2 - (nextRect.left + nextRect.width / 2);
    const dy = prevRect.top + prevRect.height / 2 - (nextRect.top + nextRect.height / 2);

    videoEl.animate(
      [
        {
          transform: `translate3d(${dx}px, ${dy}px, 0) scale(${scaleX}, ${scaleY})`,
          borderRadius: '16px',
          opacity: 0.92,
        },
        {
          transform: 'translate3d(0, 0, 0) scale(1, 1)',
          borderRadius: '0px',
          opacity: 1,
        },
      ],
      { duration: 360, easing: ENTER_EASING, fill: 'none' }
    );
  }, [videoLayerRef]);

  const playExitSettle = useCallback(() => {
    const videoEl = videoLayerRef.current;
    if (!videoEl) return;

    videoEl.animate(
      [
        { transform: 'scale(1.035)', borderRadius: '0px', opacity: 0.94 },
        { transform: 'scale(1)', borderRadius: '14px', opacity: 1 },
      ],
      { duration: 280, easing: ENTER_EASING, fill: 'none' }
    );
  }, [videoLayerRef]);

  const runPreCollapse = useCallback(async () => {
    const videoEl = videoLayerRef.current;
    if (!videoEl) return;
    const preAnim = videoEl.animate(
      [
        { transform: 'scale(1)', borderRadius: '0px', opacity: 1 },
        { transform: 'scale(0.96)', borderRadius: '16px', opacity: 0.88 },
      ],
      { duration: 140, easing: EXIT_EASING, fill: 'forwards' }
    );
    await preAnim.finished.catch(() => {});
  }, [videoLayerRef]);

  const enterFullscreen = useCallback(async () => {
    const root = playerRootRef.current;
    const videoEl = videoLayerRef.current;
    if (!root || !videoEl || isFullscreen) return;

    setIsTransitioning(true);
    preFullscreenRectRef.current = videoEl.getBoundingClientRect();

    try {
      if (platformAdapter.isDesktop) {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        await getCurrentWindow().setFullscreen(true);
        setIsFullscreen(true);
        requestAnimationFrame(() => playEnterFlip());
      } else if (!document.fullscreenElement) {
        await root.requestFullscreen();
      }
    } finally {
      setIsTransitioning(false);
    }
  }, [playerRootRef, videoLayerRef, isFullscreen, playEnterFlip]);

  const exitFullscreen = useCallback(async () => {
    const videoEl = videoLayerRef.current;
    if (!isFullscreen && !document.fullscreenElement) return;

    controlledExitRef.current = true;
    setIsTransitioning(true);
    await runPreCollapse();

    try {
      if (platformAdapter.isDesktop) {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        await getCurrentWindow().setFullscreen(false);
        setIsFullscreen(false);
        videoEl?.getAnimations().forEach((a) => a.cancel());
        requestAnimationFrame(() => {
          playExitSettle();
          controlledExitRef.current = false;
        });
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } finally {
      videoEl?.getAnimations().forEach((a) => a.cancel());
      setIsTransitioning(false);
    }
  }, [videoLayerRef, isFullscreen, runPreCollapse, playExitSettle]);

  const toggleFullscreen = useCallback(() => {
    if (isFullscreen || document.fullscreenElement) {
      void exitFullscreen();
    } else {
      void enterFullscreen();
    }
  }, [isFullscreen, enterFullscreen, exitFullscreen]);

  useEffect(() => {
    if (platformAdapter.isDesktop) return;
    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      requestAnimationFrame(() => {
        if (active) {
          playEnterFlip();
        } else {
          playExitSettle();
          controlledExitRef.current = false;
        }
      });
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, [playEnterFlip, playExitSettle]);

  return { isFullscreen, isTransitioning, toggleFullscreen, enterFullscreen, exitFullscreen };
}
