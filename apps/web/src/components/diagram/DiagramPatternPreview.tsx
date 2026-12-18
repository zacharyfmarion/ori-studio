import { useLayoutEffect, useState, type MouseEvent, type PointerEvent } from 'react';
import {
  FloatingPortal,
  useDismiss,
  useFloating,
  useHover,
  useInteractions,
} from '@floating-ui/react';
import { Eye } from 'lucide-react';
import { trackDiagramPatternPreviewed } from '../../analytics';
import type { SheetThumbnail } from '../../cp-workspace/sheets/sheetThumbnail';
import { diagramStepsView } from '../../diagram/stepsView';
import { FloatingPanel, FloatingPanelHeader } from '../ui/FloatingPanel';
import { PatternThumbnail } from '../ui/PatternThumbnail';
import styles from './DiagramPatternPreview.module.css';

/** The room kept clear between the preview and the edges of the area it is centred in. */
const MARGIN = 24;
/** The preview's title bar, which sits above the square drawing. */
const HEADER = 31;
/** Never smaller than this, however tight the area: a preview no bigger than the option is no preview. */
const MIN_SIDE = 240;

interface Placement {
  left: number;
  top: number;
  /** The drawing's side: the preview is this wide, and this plus its title bar tall. */
  side: number;
}

/**
 * Where the preview goes: as large a square as fits, centred over the
 * Diagram's steps view — the widest stretch of the window while a step is
 * being linked — or over the window when the Diagram shows none.
 */
function placement(): Placement {
  const view = diagramStepsView()?.getBoundingClientRect();
  const area = view ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  const fit = Math.min(area.width - 2 * MARGIN, area.height - 2 * MARGIN - HEADER);
  const room = Math.min(window.innerWidth, window.innerHeight - HEADER) - 2 * MARGIN;
  const side = Math.floor(Math.max(Math.min(MIN_SIDE, room), fit));
  const left = Math.round(area.left + (area.width - side) / 2);
  const top = Math.round(area.top + (area.height - side - HEADER) / 2);
  // Kept on screen when the area is too tight for even the minimum.
  return {
    side,
    left: Math.min(Math.max(left, MARGIN), window.innerWidth - side - MARGIN),
    top: Math.min(Math.max(top, MARGIN), window.innerHeight - side - HEADER - MARGIN),
  };
}

/** The preview's placement while it is open, kept up as the window or the steps view resizes. */
function usePlacement(open: boolean): Placement | null {
  const [placed, setPlaced] = useState<Placement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => setPlaced(placement());
    place();
    const view = diagramStepsView();
    const observer = view ? new ResizeObserver(place) : null;
    if (view) observer?.observe(view);
    window.addEventListener('resize', place);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [open]);
  return open ? placed : null;
}

/**
 * An eye in a pattern picker's option that shows the pattern large while the
 * pointer rests on it: a crease pattern's later sheets can differ by a crease
 * or two, which the picker's size cannot show, and a link is made the moment
 * an option is pressed.
 *
 * The preview takes all the room it reasonably can: centred over the
 * Diagram's steps view, away from the picker, so it never covers the patterns
 * it is to be told from.
 *
 * The eye sits inside the option, which is a button, so it is no button of its
 * own: a press on it is kept from the option, so looking never links. A finger
 * has no hover, so a tap toggles the preview instead, and a tap elsewhere puts
 * it away. Decorative to a screen reader, like the thumbnail it enlarges: the
 * option already says which pattern it is.
 *
 * Where the eye sits in the option is the picker's, through `className`.
 */
export function DiagramPatternPreview({
  thumbnail,
  title,
  className,
}: {
  thumbnail: SheetThumbnail;
  /** The pattern's name, as the option says it: the preview's title. */
  title: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const change = (next: boolean) => {
    if (next && !open) trackDiagramPatternPreviewed();
    setOpen(next);
  };
  const {
    refs: { setReference, setFloating },
    context,
  } = useFloating({ open, onOpenChange: change });
  const hover = useHover(context, { mouseOnly: true, delay: { open: 60 } });
  const dismiss = useDismiss(context);
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, dismiss]);
  const placed = usePlacement(open);

  const keepFromOption = (event: MouseEvent | PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      <span
        ref={setReference}
        aria-hidden="true"
        data-pattern-preview=""
        data-open={open || undefined}
        className={className ? `${styles.eye} ${className}` : styles.eye}
        {...getReferenceProps({
          onClick: keepFromOption,
          onPointerDown: (event: PointerEvent) => {
            // Keeps the option from taking the focus, and its press with it.
            keepFromOption(event);
            if (event.pointerType !== 'mouse') change(!open);
          },
        })}
      >
        <Eye size={20} strokeWidth={2} />
      </span>
      {placed && (
        <FloatingPortal>
          <FloatingPanel
            ref={setFloating}
            aria-hidden="true"
            data-pattern-preview-panel=""
            className={styles.preview}
            style={{ left: placed.left, top: placed.top, width: placed.side }}
            {...getFloatingProps()}
          >
            <FloatingPanelHeader title={title} />
            <div className={styles.well}>
              <PatternThumbnail thumbnail={thumbnail} />
            </div>
          </FloatingPanel>
        </FloatingPortal>
      )}
    </>
  );
}
