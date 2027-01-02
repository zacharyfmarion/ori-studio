import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { COVER } from '../../../diagram/webPage/page/pageData';
import { previewShown, type PagePreview } from '../../../diagram/webPage/page/pagePreview';
import type { MadeWebPage } from '../../../diagram/webPage/useWebPage';
import { interceptExternalLinkClick } from '../../../platform/externalUrl';

/** A page in a frame of its own, which stays the same element for as long as it is there. */
export interface FramedPage {
  id: number;
  page: MadeWebPage;
  html: string;
  /** It has loaded, and can be seen. */
  isThere: boolean;
}

/**
 * The page on show, and the next one behind it until that has loaded: it opens
 * where the one before it was left, so that another choice changes only what it
 * is a choice of.
 */
export function useFramedPages(page: MadeWebPage | null): {
  frames: readonly FramedPage[];
  onLoad: (page: FramedPage, frame: HTMLIFrameElement) => void;
} {
  const [frames, setFrames] = useState<readonly FramedPage[]>([]);
  const shown = useRef<{ page: MadeWebPage; frame: HTMLIFrameElement } | null>(null);
  const count = useRef(0);

  useLayoutEffect(() => {
    if (!page) return;
    const html = page.preview(openingOf(page, shown.current));
    const next = { id: count.current++, page, html, isThere: false };
    setFrames((last) => [...last.filter(({ isThere }) => isThere), next]);
  }, [page]);

  const onLoad = useCallback((framed: FramedPage, frame: HTMLIFrameElement) => {
    shown.current = { page: framed.page, frame };
    passEscape(frame);
    passLinks(frame);
    setFrames([{ ...framed, isThere: true }]);
  }, []);
  return { frames, onLoad };
}

/** At the step that shows, if the next page has it; with crease patterns that were not to be had before. */
function openingOf(
  next: MadeWebPage,
  shown: { page: MadeWebPage; frame: HTMLIFrameElement } | null
): PagePreview {
  const at = shown?.frame.contentDocument && previewShown(shown.frame.contentDocument);
  if (!shown || !at) return { place: COVER, hasPattern: false };
  const step = shown.page.steps[at.place];
  return {
    place: step === undefined ? COVER : next.steps.indexOf(step),
    hasPattern: next.patterns === 'on' && (at.hasPattern || shown.page.patterns !== 'on'),
  };
}

/** Escape closes the window from inside its page too, unless the page had something of its own to close. */
function passEscape(frame: HTMLIFrameElement): void {
  frame.contentDocument?.addEventListener('keydown', ({ key, defaultPrevented }) => {
    if (key !== 'Escape' || defaultPrevented) return;
    frame.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

/** Its links open as the app's own do: on the desktop, whose window has no tabs, in the browser. */
function passLinks(frame: HTMLIFrameElement): void {
  const pass = (event: MouseEvent) =>
    interceptExternalLinkClick(event, (event.target as Element).closest('a')?.href);
  frame.contentDocument?.addEventListener('click', pass);
  frame.contentDocument?.addEventListener('auxclick', pass);
}
