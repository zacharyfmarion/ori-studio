/** What the page's keys do. One that gives false has done nothing, and leaves the key to the browser. */
export interface KeyActions {
  next: (isHeld: boolean) => void;
  previous: () => void;
  togglePlay: () => void | boolean;
  turnOver: () => void | boolean;
  togglePattern: () => void | boolean;
  resetView: () => void | boolean;
  toggleView: () => void | boolean;
  close: () => void | boolean;
}

const KEYS: Readonly<Record<string, keyof KeyActions>> = {
  arrowright: 'next',
  arrowleft: 'previous',
  ' ': 'togglePlay',
  f: 'turnOver',
  c: 'togglePattern',
  r: 'resetView',
  v: 'toggleView',
  escape: 'close',
};

export function listenForKeys(actions: KeyActions): void {
  // What a pointer was on keeps no keys: an arrow is for the steps again once a slider has been dragged.
  document.addEventListener('pointerup', () => {
    const on = document.activeElement;
    if (on instanceof HTMLElement) on.blur();
  });
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const name = KEYS[event.key.toLowerCase()];
    const on = event.target as Element;
    const isOwn =
      (event.key.startsWith('Arrow') && on.matches('input')) ||
      (event.key === ' ' && on.matches('button, a'));
    if (!name || isOwn) return;
    // One that is held goes on and on through the steps, and does nothing else twice.
    const isDone = event.repeat && !event.key.startsWith('Arrow');
    if (isDone || actions[name](event.repeat) !== false) event.preventDefault();
  });
}
