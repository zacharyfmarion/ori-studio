/** The screen stays on while somebody folds, where the browser allows it: their hands are on the paper. */
export function keepAwake(): void {
  const ask = () => {
    if (document.visibilityState !== 'visible') return;
    // Refused on a low battery, and in a frame.
    navigator.wakeLock?.request('screen').catch(() => undefined);
  };
  document.addEventListener('pointerdown', ask, { once: true });
  // It is let go whenever the page is out of sight.
  document.addEventListener('visibilitychange', ask);
}
