import { useEffect } from 'react';

/**
 * Polls `refresh` on an interval only while `enabled` is true and the browser tab is visible.
 * Triggers an immediate refresh when the user returns to a hidden tab.
 */
export function useLivePolling(enabled: boolean, refresh: () => void, intervalMs = 30_000): void {
  useEffect(() => {
    if (!enabled) return;

    let timer: number | undefined;

    const start = () => {
      if (timer !== undefined || document.visibilityState === 'hidden') return;
      timer = window.setInterval(() => {
        refresh();
      }, intervalMs);
    };

    const stop = () => {
      if (timer === undefined) return;
      window.clearInterval(timer);
      timer = undefined;
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stop();
      } else {
        refresh();
        start();
      }
    };

    start();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, refresh, intervalMs]);
}
