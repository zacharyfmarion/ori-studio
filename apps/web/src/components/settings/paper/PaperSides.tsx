import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight } from 'lucide-react';
import type { PaperStyle } from '../../../lib/paper/paperStyle';
import { paperPartLabel } from './paperPartLabels';
import { PAPER_SIDE_PARTS, type PaperPart } from './paperParts';
import styles from './PaperSides.module.css';

/** The two sides of the paper, their colours, and a button between them that swaps them. */
export function PaperSides({
  style,
  open,
  phone,
  onToggle,
  onPoint,
  onSwap,
  children,
}: {
  style: PaperStyle;
  /** The part that is open, a side or not. */
  open: PaperPart | null;
  phone: boolean;
  onToggle: (part: PaperPart) => void;
  onPoint: (part: PaperPart | null) => void;
  onSwap: () => void;
  /** The open side's controls. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const editorId = useId();
  const root = useRef<HTMLDivElement>(null);
  const isOpen = open === 'front' || open === 'back';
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
            data-quiet={(open !== null && open !== side) || undefined}
            aria-expanded={phone ? undefined : open === side}
            aria-controls={open === side ? editorId : undefined}
            onClick={() => onToggle(side)}
            onPointerEnter={(event) => {
              if (event.pointerType !== 'touch') onPoint(side);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType !== 'touch') onPoint(null);
            }}
          >
            <span className={styles.color} style={{ background: style.paper[side] }} />
            <span className={styles.label}>
              {paperPartLabel(t, side)}
              <span className={styles.hex}>{style.paper[side].toUpperCase()}</span>
            </span>
          </button>
        ))}
        <button
          type="button"
          className={styles.swap}
          data-quiet={open !== null || undefined}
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
}
