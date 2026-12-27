import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ANALYTICS_EVENTS, track, type PaperStylePartSource } from '../../../analytics';
import type { PaperStyle } from '../../../lib/paper/paperStyle';
import type { PaperPart } from './paperParts';
import {
  PAPER_PICTURE_IDS,
  PAPER_PICTURES,
  pictureShows,
  type PaperPictureId,
} from './paperPictures';

/** How long the mouse rests on a part, or off one, before the pictures follow it. */
const POINT_MS = 80;
/** How long a part stays pointed out once it opens: then it is seen as it will be drawn. */
const OPENED_MS = 1100;

/** Which part of the style is open, which is pointed out, and which pictures are on show. */
export interface PaperPartsOnShow {
  open: PaperPart | null;
  lit: PaperPart | null;
  /** The picture a phone has on show. */
  view: PaperPictureId;
  setView: (id: PaperPictureId) => void;
  /** The picture a computer has alone, or null for the four. */
  enlarged: PaperPictureId | null;
  setEnlarged: (id: PaperPictureId | null) => void;
  /** Opens a part to change it, with a picture on show that it changes. `from` when it was asked for. */
  show: (part: PaperPart, from?: PaperStylePartSource) => void;
  close: () => void;
  point: (part: PaperPart | null) => void;
}

export function usePaperParts(style: PaperStyle): PaperPartsOnShow {
  const [open, setOpen] = useState<PaperPart | null>(null);
  const [lit, setLit] = useState<PaperPart | null>(null);
  const [view, setView] = useState<PaperPictureId>(PAPER_PICTURE_IDS[0]);
  const [enlarged, setEnlarged] = useState<PaperPictureId | null>(null);

  /** The one change of what is pointed out that is on its way. */
  const next = useRef<number | undefined>(undefined);
  const opening = useRef(false);
  const lightAfter = useCallback((part: PaperPart | null, ms: number) => {
    window.clearTimeout(next.current);
    next.current = window.setTimeout(() => {
      opening.current = false;
      setLit(part);
    }, ms);
  }, []);
  useEffect(() => () => window.clearTimeout(next.current), []);

  const point = useCallback(
    (part: PaperPart | null) => {
      // The mouse going elsewhere does not cut short what a part that opens shows of itself.
      if (part === null && opening.current) return;
      opening.current = false;
      lightAfter(part, POINT_MS);
    },
    [lightAfter]
  );

  const show = useCallback(
    (part: PaperPart, from?: PaperStylePartSource) => {
      const sees = (id: PaperPictureId) => pictureShows(PAPER_PICTURES[id], style, part);
      setOpen(part);
      setView((id) => (sees(id) ? id : (PAPER_PICTURE_IDS.find(sees) ?? id)));
      setEnlarged((id) => (id && sees(id) ? id : null));
      setLit(part);
      lightAfter(null, OPENED_MS);
      opening.current = true;
      if (from) track(ANALYTICS_EVENTS.paperStylePartOpened, { part, from });
    },
    [lightAfter, style]
  );

  const close = useCallback(() => {
    window.clearTimeout(next.current);
    opening.current = false;
    setOpen(null);
    setLit(null);
  }, []);

  return useMemo(
    () => ({ open, lit, view, setView, enlarged, setEnlarged, show, close, point }),
    [close, enlarged, lit, open, point, show, view]
  );
}
