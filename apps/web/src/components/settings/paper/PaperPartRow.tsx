import { useEffect, useId, useRef, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { PaperPart } from './paperParts';
import type { PaperPartsOnShow } from './usePaperParts';
import styles from './PaperPartRow.module.css';

/** What a row needs besides the part it is of. All the same from one move of a drag to the next. */
export interface PaperPartRowState {
  open: boolean;
  /** Another part is open: it steps back, until the pointer or the keyboard is on it. */
  quiet: boolean;
  phone: boolean;
  onToggle: (part: PaperPart) => void;
  onPoint: PaperPartsOnShow['point'];
  /** Its controls, while they are open under it. */
  children?: ReactNode;
}

/**
 * A part of the style as a row: a sample of it, its name and what it is set to. Its controls open
 * under it, or on a phone on a screen of their own.
 */
export function PaperPartRow({
  part,
  name,
  value,
  sample,
  open,
  quiet,
  phone,
  onToggle,
  onPoint,
  children,
}: PaperPartRowState & { part: PaperPart; name: string; value: string; sample: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const editorId = useId();
  // One a press on a picture opened can be out of sight.
  useEffect(() => {
    if (open) row.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open]);
  return (
    <div
      ref={row}
      className={styles.row}
      data-open={open || undefined}
      data-quiet={quiet || undefined}
    >
      <button
        type="button"
        className={styles.head}
        data-paper-part={part}
        aria-expanded={phone ? undefined : open}
        aria-controls={open ? editorId : undefined}
        onClick={() => onToggle(part)}
        onPointerEnter={(event) => {
          if (event.pointerType !== 'touch') onPoint(part, 'row');
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch') onPoint(null, 'row');
        }}
      >
        <span className={styles.sample}>{sample}</span>
        <span className={styles.name}>{name}</span>
        <span className={styles.value}>{value}</span>
        {phone ? (
          <ChevronRight className={styles.chevron} size={16} aria-hidden="true" />
        ) : (
          <ChevronDown className={styles.chevron} size={14} aria-hidden="true" />
        )}
      </button>
      {open && (
        <div className={styles.editor} id={editorId} role="group" aria-label={name}>
          {children}
        </div>
      )}
    </div>
  );
}
