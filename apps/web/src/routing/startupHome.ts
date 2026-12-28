import { readBoolean, storageKey, STORAGE_KEYS } from '../lib/storage';
import { LANDING_PAGE, sitePageForPath } from '../site/sitePages';
import { EDIT_PATH, HOME_PATH } from './paths';

/**
 * The configured startup home for a bare `/` or an unknown path. The "Show
 * welcome on startup" preference is a synchronously-readable routing choice — the
 * start screen (the default) or straight into Edit.
 *
 * The start screen's address is `/` itself, not `/welcome`. `/` is the canonical URL
 * of the landing page, and whatever the address bar shows is what people copy into a
 * post or a bookmark. `/welcome` is a second address for the same page, and on the
 * deploy it 308s to `/welcome/` (the prerender writes a directory index for it), which
 * then names `/` as its canonical. Moving every visitor there sent each shared link
 * through a redirect and a canonical before it reached the page, and Search Console
 * listed `/welcome` under "Page with redirect". The localized landings never moved:
 * `/zh-CN/` renders the start screen at `/zh-CN/`. See
 * `implementation-plans/search-console-indexing.md`.
 *
 * Every device answers it the same way. A phone used to be forced to `/welcome`
 * whatever the preference said, because the workspaces were closed to it; they
 * are not any more.
 *
 * A leaf module, apart from the router, because the discard guard asks it too: whether
 * a navigation to `/` will show the start screen depends on this preference.
 */
export function startupHomePath(): string {
  const showWelcome = readBoolean(storageKey(STORAGE_KEYS.showWelcomeOnStartup), true);
  return showWelcome ? HOME_PATH : EDIT_PATH;
}

/**
 * Whether arriving at `pathname` renders {@link WelcomeRoute}, and so clears the dirty
 * flag. That covers `/welcome` (with or without the slash the deploy adds) and each
 * localized landing (`/zh-CN/`). It covers `/` only while the startup preference shows
 * the start screen there. Otherwise its loader goes straight to Edit and nothing is
 * cleared.
 */
export function rendersStartScreen(pathname: string): boolean {
  const match = sitePageForPath(pathname);
  if (match === null || match.page !== LANDING_PAGE) return false;
  // `/` is the one landing whose loader may send the visitor to Edit instead.
  const isRoot = pathname.replace(/\/+$/, '') === '';
  return !isRoot || startupHomePath() !== EDIT_PATH;
}
