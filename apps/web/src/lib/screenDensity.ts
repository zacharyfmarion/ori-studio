/** Hears of the screen having more px, or fewer: the window is on another one, or the page is zoomed. */
export function onDensityChange(onChange: () => void): () => void {
  let stop = () => {};
  // A query is of the one density: another is asked for each it comes to.
  const ask = () => {
    const list = window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`);
    const changed = () => {
      stop();
      ask();
      onChange();
    };
    list?.addEventListener('change', changed);
    stop = () => list?.removeEventListener('change', changed);
  };
  ask();
  // Safari tells no query of a zoom, but it is one of the window's size too.
  window.addEventListener('resize', onChange);
  return () => {
    stop();
    window.removeEventListener('resize', onChange);
  };
}
