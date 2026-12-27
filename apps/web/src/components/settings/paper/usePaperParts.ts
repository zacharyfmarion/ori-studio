import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { ANALYTICS_EVENTS, track, type PaperStylePartSource } from '../../../analytics';
import { useEventCallback } from '../../../hooks/useEventCallback';
import type { PaperPart } from './paperParts';
import {
  PAPER_PICTURE_IDS,
  PAPER_PICTURES,
  pictureShows,
  type PaperPictureId,
} from './paperPictures';
import type { LivePaperStyles } from './paperStyleHistory';

/**
 * How long the mouse rests on a part before it is pointed out. A row is, at once; in a picture the
 * mouse crosses one part after another on its way.
 */
const REST_MS: Record<PaperStylePartSource, number> = { row: 0, picture: 40 };
/** How long a part stays pointed out once the mouse leaves it: the gap between two rows is no blink. */
const LEFT_MS = 80;
/** How long a part stays pointed out once it opens: then everything is seen as it will be drawn. */
const OPENED_MS = 1100;

/** Which part of the style is open, which is pointed out, and which pictures are on show. */
export interface PaperPartsOnShow {
  open: PaperPart | null;
  /**
   * The part that is pointed out, or null. Not state of the section's own: only a picture that has
   * the part draws again as the mouse goes from one to the next.
   */
  pointed: StoreApi<PaperPart | null>;
  /** The picture a phone has on show. */
  view: PaperPictureId;
  setView: (id: PaperPictureId) => void;
  /** The picture a computer has alone, or null for the four. */
  enlarged: PaperPictureId | null;
  setEnlarged: (id: PaperPictureId | null) => void;
  /** Opens a part to change it, with a picture on show that it changes. `from` when it was asked for. */
  show: (part: PaperPart, from?: PaperStylePartSource) => void;
  close: () => void;
  /** The mouse is on a part, or on none: on its row, or on it in a picture. */
  point: (part: PaperPart | null, on: PaperStylePartSource) => void;
}

export function usePaperParts(live: LivePaperStyles): PaperPartsOnShow {
  const [open, setOpen] = useState<PaperPart | null>(null);
  const [pointed] = useState(() => createStore<PaperPart | null>(() => null));
  const [view, setView] = useState<PaperPictureId>(PAPER_PICTURE_IDS[0]);
  const [enlarged, setEnlarged] = useState<PaperPictureId | null>(null);

  /** The one change of what is pointed out that is on its way. */
  const next = useRef<number | undefined>(undefined);
  const opening = useRef(false);
  const pointOut = useCallback(
    (part: PaperPart | null, afterMs: number) => {
      window.clearTimeout(next.current);
      const now = () => {
        opening.current = false;
        pointed.setState(part);
      };
      if (afterMs === 0) now();
      else next.current = window.setTimeout(now, afterMs);
    },
    [pointed]
  );
  useEffect(() => () => window.clearTimeout(next.current), []);

  const point = useCallback(
    (part: PaperPart | null, on: PaperStylePartSource) => {
      // The mouse going elsewhere does not cut short what a part that opens shows of itself.
      if (part === null && opening.current) return;
      opening.current = false;
      pointOut(part, part === null ? LEFT_MS : REST_MS[on]);
    },
    [pointOut]
  );

  const show = useEventCallback((part: PaperPart, from?: PaperStylePartSource) => {
    const style = live.styles().paperStyle.display;
    const sees = (id: PaperPictureId) => pictureShows(PAPER_PICTURES[id], style, part);
    setOpen(part);
    setView((id) => (sees(id) ? id : (PAPER_PICTURE_IDS.find(sees) ?? id)));
    setEnlarged((id) => (id && sees(id) ? id : null));
    pointOut(part, 0);
    pointOut(null, OPENED_MS);
    opening.current = true;
    if (from) track(ANALYTICS_EVENTS.paperStylePartOpened, { part, from });
  });

  const close = useCallback(() => {
    setOpen(null);
    pointOut(null, 0);
  }, [pointOut]);

  return useMemo(
    () => ({ open, pointed, view, setView, enlarged, setEnlarged, show, close, point }),
    [close, enlarged, open, point, pointed, show, view]
  );
}
