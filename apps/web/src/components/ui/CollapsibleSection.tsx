import { useId, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { FieldRowHelp } from './fieldRows/FieldRow';
import { Toggle } from './Toggle';
import styles from './CollapsibleSection.module.css';

/** A switch for the whole section, in its header (`CollapsibleSection.toggle`). */
export interface CollapsibleSectionToggle {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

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
 * `toggle` is a switch for the whole section, in its header and named by its
 * title: the Page pane's Path and Title block. Off, the section is its header,
 * and its hint when it has one — why it cannot be switched on, say, which
 * describes the switch. The header keeps one height either way, so the switch
 * never moves under the pointer. It takes the place of `action`, and a section
 * with one does not fold: one control in the header says what shows.
 *
 * `help` is a help mark beside the title, as a field row has beside its label,
 * for a section that does not fold: a folding section's title is its button,
 * which a mark cannot sit inside.
 *
 * Tests and probes find its parts by data attribute — the section, its title,
 * its toggle, its body and its hint — never by its module's classes.
 */
export function CollapsibleSection({
  title,
  description,
  help,
  toggle,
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
  /** What the section is, behind a help mark beside its title (not on a section that folds). */
  help?: string;
  /** A switch for the whole section, in its header in place of `action` (not on a section that folds). */
  toggle?: CollapsibleSectionToggle;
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
  const hintId = useId();
  const shown = !collapsible || open;
  const off = toggle !== undefined && !toggle.checked;
  const classes = [styles.section, className].filter(Boolean).join(' ');
  const hint = description ? (
    <CollapsibleSectionHint id={hintId}>{description}</CollapsibleSectionHint>
  ) : null;
  const body = (
    <div id={bodyId} data-section-body="" role="group" aria-label={bodyLabel ?? title}>
      {hint}
      {children}
    </div>
  );
  const heading = (
    <span className={styles.title} data-section-title="">
      {title}
    </span>
  );

  return (
    <div
      className={classes}
      data-collapsible-section=""
      data-open={shown || undefined}
      data-switched={toggle ? '' : undefined}
    >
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
            {heading}
          </button>
        ) : help ? (
          <span className={styles.heading}>
            {heading}
            <FieldRowHelp help={help} />
          </span>
        ) : (
          heading
        )}
        {toggle ? (
          <Toggle
            aria-label={title}
            aria-describedby={hint ? hintId : undefined}
            checked={toggle.checked}
            disabled={toggle.disabled}
            onChange={toggle.onChange}
          />
        ) : (
          shown && action
        )}
      </div>
      {shown && (off ? hint : body)}
    </div>
  );
}

/**
 * A section's hint line, for a body laid out as a section's without a header:
 * the property sheet's untitled section.
 */
export function CollapsibleSectionHint({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className={styles.hint} data-section-hint="">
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
