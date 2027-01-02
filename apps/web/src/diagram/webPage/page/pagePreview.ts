/**
 * A page as its author sees it before it is a file: in a frame, where it opens
 * where the last one was left. The app writes that into the page's root, and
 * reads from the page where it is.
 */
import { COVER } from './pageData';

export interface PagePreview {
  /** A step, by its place, or the cover. */
  place: number;
  hasPattern: boolean;
}

/** As the root of the page has it; null in a file that was exported. */
export function previewAsked(page: Document): PagePreview | null {
  const { preview } = page.documentElement.dataset;
  return preview ? (JSON.parse(preview) as PagePreview) : null;
}

/** Where the page is now; null before it is there. */
export function previewShown(page: Document): PagePreview | null {
  const shown = page.querySelector<HTMLElement>('[data-place]')?.dataset;
  if (!shown) return null;
  return {
    place: shown.place === 'cover' ? COVER : Number(shown.place),
    hasPattern: 'pattern' in shown,
  };
}
