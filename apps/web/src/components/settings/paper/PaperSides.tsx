import { memo, useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight } from 'lucide-react';
import type { PaperPartRowState } from './PaperPartRow';
import { paperPartLabel } from './paperPartLabels';
import { PAPER_SIDE_PARTS, type PaperSidePart } from './paperParts';
import type { LivePaperStyles } from './paperStyleHistory';
import { usePaperStyleOnScreen } from './usePaperStyleOnScreen';
import styles from './PaperSides.module.css';

/** The two sides of the paper, their colours, and a button between them that swaps them. */
export const PaperSides = memo(function PaperSides({
  live,
  open,
  quiet,
  phone,
  onToggle,
  onPoint,
  onSwap,
  children,
}: Omit<PaperPartRowState, 'open'> & {
  live: LivePaperStyles;
  /** The side that is open, or null. */
  open: PaperSidePart | null;
  onSwap: () => void;
}) {
  const { t } = useTranslation();
  const paper = usePaperStyleOnScreen(live, (style) => style.paper);
  const editorId = useId();
  const root = useRef<HTMLDivElement>(null);
  const isOpen = open !== null;
  // One a press on a picture opened can be out of sight.
  useEffect(() => {
    if (isOpen) root.current?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen]);
  const swapLabel = t('dialogs:settings.paper.swap', 'Swap front and back');
  return (
    <div ref={root} className={styles.sides}>
      <div className={styles.wells}>
        {PAPER_SIDE_PARTS.map((side) => (
          <button
            key={side}
            type="button"
            className={styles.well}
            data-paper-part={side}
            data-quiet={(quiet && open !== side) || undefined}
            aria-expanded={phone ? undefined : open === side}
            aria-controls={open === side ? editorId : undefined}
            onClick={() => onToggle(side)}
            onPointerEnter={(event) => {
              if (event.pointerType !== 'touch') onPoint(side, 'row');
            }}
            onPointerLeave={(event) => {
              if (event.pointerType !== 'touch') onPoint(null, 'row');
            }}
          >
            <span className={styles.color} style={{ background: paper[side] }} />
            <span className={styles.label}>
              {paperPartLabel(t, side)}
              <span className={styles.hex}>{paper[side].toUpperCase()}</span>
            </span>
          </button>
        ))}
        <button
          type="button"
          className={styles.swap}
          data-quiet={quiet || undefined}
          aria-label={swapLabel}
          title={swapLabel}
          onClick={onSwap}
        >
          <ArrowLeftRight size={14} aria-hidden="true" />
        </button>
      </div>
      {isOpen && (
        <div
          className={styles.editor}
          id={editorId}
          role="group"
          aria-label={paperPartLabel(t, open)}
        >
          {children}
        </div>
      )}
    </div>
  );
});
