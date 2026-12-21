import { useState, type MouseEvent, type PointerEvent } from 'react';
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
import { diagramStepsOverlay } from '../../diagram/stepsView';
import { PatternThumbnail } from '../ui/PatternThumbnail';
import styles from './DiagramPatternPreview.module.css';

/**
 * An eye in a pattern picker's option that shows the pattern large while the
 * pointer rests on it: a crease pattern's later sheets can differ by a crease
 * or two, which the picker's size cannot show, and a link is made the moment
 * an option is pressed.
 *
 * The preview renders into the overlay over the Diagram's steps view
 * (`diagram/stepsView.ts`), where CSS centres it and makes it as large a square
 * as fits; with no Diagram panel mounted, over the window.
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
  /** The pattern's name, as the option says it: shown in the preview's corner. */
  title: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  // Where the preview renders: found as it opens, not while rendering.
  const [host, setHost] = useState<HTMLElement | null>(null);
  const change = (next: boolean) => {
    if (next && !open) trackDiagramPatternPreviewed();
    setHost(next ? diagramStepsOverlay() : null);
    setOpen(next);
  };
  const {
    refs: { setReference, setFloating },
    context,
  } = useFloating({ open, onOpenChange: change });
  const hover = useHover(context, { mouseOnly: true, delay: { open: 60 } });
  const dismiss = useDismiss(context);
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, dismiss]);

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
      {open && (
        <FloatingPortal root={host ?? undefined}>
          <div className={styles.stage} data-window={host ? undefined : ''}>
            <div
              ref={setFloating}
              aria-hidden="true"
              data-pattern-preview-panel=""
              className={styles.preview}
              {...getFloatingProps()}
            >
              <PatternThumbnail thumbnail={thumbnail} />
              <span className={styles.title}>{title}</span>
            </div>
          </div>
        </FloatingPortal>
      )}
    </>
  );
}
