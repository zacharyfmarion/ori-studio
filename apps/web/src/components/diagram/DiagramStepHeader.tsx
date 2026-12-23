import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  DIAGRAM_ACTION_ICONS,
  hasDiagramActionIcon,
} from '../../diagram/actions/diagramActionIcons';
import {
  diagramStepCommand,
  type DiagramStepAction,
  type DiagramStepActionId,
  type DiagramStepCommand,
} from '../../diagram/actions/diagramActions';
import { registerPendingEditFlush } from '../../lib/pendingEdits';
import { IconButton } from '../ui/IconButton';
import { isComposingKey } from '../ui/fieldRows/isComposingKey';
import styles from './DiagramStepHeader.module.css';

/** The verbs the Step pane's header shows, in this order; the rest are in the card's menu. */
const HEADER_VERBS: readonly DiagramStepActionId[] = ['duplicate', 'delete'];

/**
 * The Step pane's first row: what the pane is about, in the header's type —
 * "Step [N] of M", or several selected steps' "Steps 6–8, 10" — and its verbs,
 * if it has any, at the end. The one-step header and the batch pane's
 * (`DiagramBatchStepPane`), which lists its verbs in its body, are both this,
 * so they are one height and one type.
 */
export function DiagramPaneHeader({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className={styles.header}>
      <div className={styles.title}>{title}</div>
      {children && <div className={styles.verbs}>{children}</div>}
    </div>
  );
}

/**
 * A verb as the header draws it: its icon, named by its label, its reason as
 * the tooltip while it cannot run.
 */
export function DiagramHeaderVerb({ command }: { command: DiagramStepCommand }) {
  if (!hasDiagramActionIcon(command.id)) return null;
  const Icon = DIAGRAM_ACTION_ICONS[command.id];
  return (
    <IconButton
      size="sm"
      title={command.disabled && command.hint ? command.hint : command.label}
      aria-label={command.label}
      disabled={command.disabled}
      onClick={command.run}
    >
      <Icon size={15} />
    </IconButton>
  );
}

/**
 * A step's number as a field, "[N] of M", in the header's type: typing a
 * number moves the step — or a selection, its first step — there. It commits
 * on blur or Enter, and Escape (or anything that is not a number from 1 to M,
 * or is N) puts the number back. The one-step header's position, and the
 * batch pane's Position.
 */
export function DiagramStepPosition({
  number,
  count,
  disabled,
  id,
  label,
  onMoveTo,
}: {
  /** 1-based. */
  number: number;
  count: number;
  disabled: boolean;
  /** For a `<label htmlFor>` that names the field. */
  id?: string;
  /** The field's name, where no label names it. */
  label?: string;
  /** Move to a 1-based position. */
  onMoveTo: (position: number) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(String(number));
  /**
   * What was typed and is neither committed nor discarded yet, or null. Every
   * way out of the field reads this, not a render's `draft`: Escape blurs the
   * field, and a blur handler from before Escape still holds the typed text.
   */
  const typed = useRef<string | null>(null);
  const latest = useRef({ number, count, onMoveTo });
  useEffect(() => {
    latest.current = { number, count, onMoveTo };
  });
  useEffect(() => {
    typed.current = null;
    setDraft(String(number));
  }, [number]);
  const commit = useCallback(() => {
    const value = typed.current;
    typed.current = null;
    if (value === null) return;
    const { number: current, count: total, onMoveTo: move } = latest.current;
    const position = Number(value.trim());
    if (Number.isInteger(position) && position >= 1 && position <= total && position !== current) {
      move(position);
    } else {
      setDraft(String(current));
    }
  }, []);
  // A typed position is a move not yet made: a save makes it first.
  useEffect(() => registerPendingEditFlush(commit), [commit]);

  return (
    <span className={styles.position}>
      <input
        id={id}
        className={styles.field}
        type="text"
        inputMode="numeric"
        value={draft}
        disabled={disabled}
        aria-label={label}
        size={Math.max(2, String(count).length + 1)}
        onChange={(event) => {
          typed.current = event.target.value;
          setDraft(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (isComposingKey(event)) return;
          if (event.key === 'Enter') {
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            typed.current = null;
            setDraft(String(number));
            event.currentTarget.blur();
          }
        }}
      />
      <span>{t('panels:diagram.stepPane.ofTotal', 'of {{total}}', { total: count })}</span>
    </span>
  );
}

/**
 * "Step [N] of M", the way to the step before and after, and the step's
 * verbs, at the top of the Step pane.
 *
 * ‹ and › go to the step before and after, as the detail's own do: beside a
 * position they read as that, so they are that. Moving the step is N, which
 * is a field ({@link DiagramStepPosition}): typing a position moves the step
 * there. Move Earlier and Later are the card's menu's, and Alt+← / →.
 */
export function DiagramStepHeader({
  number,
  count,
  movable,
  hasNext,
  actions,
  onMoveTo,
  onStep,
}: {
  /** 1-based. */
  number: number;
  count: number;
  /** Another number moves it: not on a diagram that cannot change, nor the extra step, which is not in it. */
  movable: boolean;
  /** There is a step after it to go to: after the last, the extra step, while there is one. */
  hasNext: boolean;
  actions: readonly DiagramStepAction[];
  /** Move the step to a 1-based position. */
  onMoveTo: (position: number) => void;
  /** Select the step before (-1) or after (1) this one. */
  onStep: (direction: -1 | 1) => void;
}) {
  const { t } = useTranslation();
  return (
    <DiagramPaneHeader
      title={
        <>
          <span>{t('panels:diagram.stepPane.step', 'Step')}</span>
          <DiagramStepPosition
            number={number}
            count={count}
            disabled={!movable || count < 2}
            label={t('panels:diagram.stepPane.positionLabel', 'Step position')}
            onMoveTo={onMoveTo}
          />
        </>
      }
    >
      <IconButton
        size="sm"
        title={t('panels:diagram.detail.previous', 'Previous Step')}
        disabled={number <= 1}
        onClick={() => onStep(-1)}
      >
        <ChevronLeft size={15} />
      </IconButton>
      <IconButton
        size="sm"
        title={t('panels:diagram.detail.next', 'Next Step')}
        disabled={!hasNext}
        onClick={() => onStep(1)}
      >
        <ChevronRight size={15} />
      </IconButton>
      {HEADER_VERBS.map((id) => {
        const command = diagramStepCommand(actions, id);
        return command ? <DiagramHeaderVerb key={id} command={command} /> : null;
      })}
    </DiagramPaneHeader>
  );
}
