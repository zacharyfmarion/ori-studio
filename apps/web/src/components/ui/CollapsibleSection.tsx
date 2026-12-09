import { useId, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import styles from './CollapsibleSection.module.css';

/**
 * A titled group of rows in an options pane, optionally folded behind its
 * title.
 *
 * One disclosure for the panes: the Edit workspace's view pane and the Simulate
 * workspace's options pane each had their own (`GridSettingsSection`,
 * `Section`) with the same chevron, the same `data-open` hook and the same
 * component-local state, and the Properties pane would have been a third. The
 * state is local rather than a persisted preference on purpose — a section is
 * closed because most sessions never touch it, not because the user closed it.
 *
 * `action` is a small control in the header (a reset, say:
 * `CollapsibleSectionAction`) and is shown only while the section is open: an
 * action against controls you cannot see is a trap.
 *
 * Tests and probes find its parts by data attribute — the section, its title,
 * its toggle, its body and its hint — never by its module's classes.
 */
export function CollapsibleSection({
  title,
  description,
  action,
  collapsible = false,
  defaultOpen = false,
  open: openProp,
  onOpenChange,
  bodyLabel,
  className,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  /**
   * Open or closed from outside, for a surface that opens a section itself:
   * the crease export dialog opens Folded figure as its switch turns on.
   * Left out, the section keeps its own state, starting at `defaultOpen`.
   */
  open?: boolean;
  /** Each click on the title, with the state it asks for. */
  onOpenChange?: (open: boolean) => void;
  /** Accessible name for the body group, when the title alone would not do. */
  bodyLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const open = openProp ?? ownOpen;
  const bodyId = useId();
  const shown = !collapsible || open;
  const classes = [styles.section, className].filter(Boolean).join(' ');
  const body = (
    <div id={bodyId} data-section-body="" role="group" aria-label={bodyLabel ?? title}>
      {description && <CollapsibleSectionHint>{description}</CollapsibleSectionHint>}
      {children}
    </div>
  );

  return (
    <div className={classes} data-collapsible-section="" data-open={shown || undefined}>
      <div className={styles.header}>
        {collapsible ? (
          <button
            type="button"
            className={styles.toggle}
            data-section-toggle=""
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => {
              if (openProp === undefined) setOwnOpen(!open);
              onOpenChange?.(!open);
            }}
          >
            <ChevronRight size={13} className={styles.chevron} aria-hidden="true" />
            <span className={styles.title} data-section-title="">
              {title}
            </span>
          </button>
        ) : (
          <span className={styles.title} data-section-title="">
            {title}
          </span>
        )}
        {shown && action}
      </div>
      {shown && body}
    </div>
  );
}

/**
 * A section's hint line, for a body laid out as a section's without a header:
 * the property sheet's untitled section.
 */
export function CollapsibleSectionHint({ children }: { children: ReactNode }) {
  return (
    <p className={styles.hint} data-section-hint="">
      {children}
    </p>
  );
}

/** The header's small control: an icon button, named by `label` for its tooltip and for a screen reader. */
export function CollapsibleSectionAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={styles.action}
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
