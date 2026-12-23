import { randomId } from '../lib/documentFile/ids';
import { isDesktopRuntime } from '../platform/runtime';
import { liveRouter, navigateTo } from './appRouter';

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
    stop = router.subscribe(({ historyAction }) => {
      if (historyAction === 'POP' && !isOnTop()) onBack();
    });
  });
  return () => {
    if (closed) return;
    closed = true;
    stop();
    settled = settled.then(async () => {
      await idle(router);
      // A move that waited for this window goes on now, from this entry.
      const waiting = [...router.state.blockers.values()].some(
        ({ state }) => state !== 'unblocked'
      );
      if (isOnTop() && !waiting) await router.navigate(-1);
    });
  };
}
