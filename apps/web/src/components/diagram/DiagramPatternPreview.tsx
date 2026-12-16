import {
  useCallback,
  useLayoutEffect,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  shift,
  useDismiss,
  useFloating,
  useHover,
  useInteractions,
} from '@floating-ui/react';
import { Eye } from 'lucide-react';
import { trackDiagramPatternPreviewed } from '../../analytics';
import type { SheetThumbnail } from '../../cp-workspace/sheets/sheetThumbnail';
import { FloatingPanel, FloatingPanelHeader } from '../ui/FloatingPanel';
import { PatternThumbnail } from '../ui/PatternThumbnail';
import styles from './DiagramPatternPreview.module.css';

/**
 * An eye in a pattern picker's option that shows the pattern large while the
 * pointer rests on it: a crease pattern's later sheets look alike at the
 * picker's size, and a link is made the moment an option is pressed.
 *
 * The eye sits inside the option, which is a button, so it is no button of its
 * own: a press on it is kept from the option, so looking never links. A finger
 * has no hover, so a tap toggles the preview instead, and a tap elsewhere puts
 * it away. Decorative to a screen reader, like the thumbnail it enlarges: the
 * option already says which pattern it is.
 *
 * The preview opens level with the eye, beside `alongside` (the picker's
 * list), so it never covers the patterns it is to be told from. Where the eye
 * sits in the option is the picker's, through `className`.
 */
export function DiagramPatternPreview({
  thumbnail,
  title,
  alongside,
  className,
}: {
  thumbnail: SheetThumbnail;
  /** The pattern's name, as the option says it: the preview's title. */
  title: string;
  /** What the preview opens beside: the list the option is in. The eye, without one. */
  alongside?: RefObject<HTMLElement | null>;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [eye, setEye] = useState<HTMLSpanElement | null>(null);
  const change = (next: boolean) => {
    if (next && !open) trackDiagramPatternPreviewed();
    setOpen(next);
  };
  const {
    refs: { setReference, setFloating, setPositionReference },
    floatingStyles,
    context,
  } = useFloating({
    open,
    onOpenChange: change,
    // Out of the Step pane, over the steps beside it.
    placement: 'left-start',
    strategy: 'fixed',
    middleware: [offset(12), flip(), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  });
  const eyeRef = useCallback(
    (node: HTMLSpanElement | null) => {
      setReference(node);
      setEye(node);
    },
    [setReference]
  );
  // Placed against the list's edge at the eye's height: the eye stays what is hovered.
  useLayoutEffect(() => {
    if (!eye) return;
    setPositionReference({
      contextElement: eye,
      getBoundingClientRect: () => {
        const at = eye.getBoundingClientRect();
        const edge = alongside?.current?.getBoundingClientRect().left ?? at.left;
        return {
          x: edge,
          y: at.top,
          left: edge,
          right: edge,
          top: at.top,
          bottom: at.bottom,
          width: 0,
          height: at.height,
        };
      },
    });
  }, [eye, alongside, setPositionReference]);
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
        ref={eyeRef}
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
        <Eye size={11} strokeWidth={2.25} />
      </span>
      {open && (
        <FloatingPortal>
          <FloatingPanel
            ref={setFloating}
            aria-hidden="true"
            data-pattern-preview-panel=""
            className={styles.preview}
            style={floatingStyles}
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
