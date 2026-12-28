import { randomId } from '../lib/documentFile/ids';
import { isDesktopRuntime } from '../platform/runtime';
import { liveRouter, navigateTo } from './appRouter';
import { hearMovesFirst } from './movesFirst';

type Router = NonNullable<ReturnType<typeof liveRouter>>;

/** A push goes in once the last window's entry is out: the browser takes one back in its own time. */
let settled: Promise<void> = Promise.resolve();

/** Resolves once `router` is not on its way anywhere. */
function idle(router: Router): Promise<void> {
  if (router.state.navigation.state === 'idle') return Promise.resolve();
  return new Promise((resolve) => {
    const stop = router.subscribe(({ navigation }) => {
      if (navigation.state !== 'idle') return;
      stop();
      resolve();
    });
  });
}

/** Something a move has to settle first (`useWelcomeDiscardGuard`) is not settled yet. */
const isWaiting = (router: Router): boolean =>
  [...router.state.blockers.values()].some(({ state }) => state !== 'unblocked');

/** Which entry of the router's the browser is on. */
const browserIndex = (): number | undefined => window.history.state?.idx;

/**
 * Keep the browser on the entry it is on now while the router holds a Back up.
 * The router turns one Back round and takes the next move for that: a second
 * Back, made while the page was too busy for the first, would leave the browser
 * entries behind the window. It is turned round here, before the router hears it.
 */
function turnBacksRound(router: Router): () => void {
  const at = browserIndex();
  if (at === undefined) return () => undefined;
  let returning = false;
  const stop = router.subscribe(() => {
    if (isWaiting(router) && browserIndex() !== at) returning = true;
  });
  const stopHearing = hearMovesFirst((event) => {
    const index = browserIndex();
    if (returning && index !== undefined && index !== at) {
      event.stopImmediatePropagation();
      window.history.go(at - index);
    } else {
      returning = false;
    }
  });
  return () => {
    stop();
    stopHearing();
  };
}

/**
 * Give a window a history entry of its own, on the page it is open over, so
 * that the browser's Back leaves the window and not the page: `onBack`. The
 * answer takes the entry back, for a window that closes in any other way.
 *
 * A Forward onto it, or a reload over it, does nothing. The desktop app has no
 * Back, and gets no entry.
 */
export function pushWindowEntry(onBack: () => void): () => void {
  const router = liveRouter();
  if (!router || isDesktopRuntime()) return () => undefined;
  const mark = randomId('window');
  const isOnTop = () =>
    (router.state.location.state as { window?: string } | null)?.window === mark;
  let closed = false;
  let stop = () => {};
  settled = settled.then(async () => {
    if (closed) return;
    const { pathname, search, hash } = router.state.location;
    await navigateTo(`${pathname}${search}${hash}`, { state: { window: mark } });
    if (closed) return;
    const stopTurning = turnBacksRound(router);
    const stopWatching = router.subscribe(({ historyAction }) => {
      if (historyAction === 'POP' && !isOnTop()) onBack();
    });
    stop = () => {
      stopTurning();
      stopWatching();
    };
  });
  return () => {
    if (closed) return;
    closed = true;
    stop();
    settled = settled.then(async () => {
      await idle(router);
      // A move that waited for this window goes on now, from this entry.
      if (isOnTop() && !isWaiting(router)) await router.navigate(-1);
    });
  };
}
