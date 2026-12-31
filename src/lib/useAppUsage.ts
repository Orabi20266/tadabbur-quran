import { useEffect } from 'react';
import { addUsageMs } from './store';

/**
 * Count only time the app is actually in the foreground. Accumulate in memory
 * and flush periodically / on hide so storage writes stay infrequent.
 */
export function useAppUsage(flushEveryMs = 30000) {
  useEffect(() => {
    let activeSince = document.visibilityState === 'visible' ? Date.now() : null;

    const flush = () => {
      if (activeSince === null) return;
      const elapsed = Date.now() - activeSince;
      activeSince = document.visibilityState === 'visible' ? Date.now() : null;
      if (elapsed > 0) addUsageMs(elapsed);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') activeSince = Date.now();
      else flush();
    };
    const onPageHide = () => flush();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    const timer = window.setInterval(flush, flushEveryMs);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      flush();
    };
  }, [flushEveryMs]);
}
