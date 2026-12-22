import { useEffect } from 'react';

/** Keep the screen on while this is open. A browser that cannot do it simply does not. */
export function useAwake(on: boolean): void {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    // The browser takes the lock away when the page is hidden, and some refuse it
    // before the first tap or while the battery is low: ask again.
    const ask = () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      navigator.wakeLock.request('screen').then(
        (l) => (over ? void l.release() : (lock = l)),
        () => undefined,
      );
    };
    ask();
    const timer = window.setInterval(ask, 60_000);
    document.addEventListener('visibilitychange', ask);
    window.addEventListener('pointerup', ask);
    window.addEventListener('keydown', ask);
    return () => {
      over = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
      window.removeEventListener('pointerup', ask);
      window.removeEventListener('keydown', ask);
      void lock?.release();
    };
  }, [on]);
}
