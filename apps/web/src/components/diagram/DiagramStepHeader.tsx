import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { DIAGRAM_ACTION_ICONS } from '../../diagram/actions/diagramActionIcons';
import {
  diagramStepCommand,
  type DiagramStepAction,
  type DiagramStepActionId,
} from '../../diagram/actions/diagramActions';
import { registerPendingEditFlush } from '../../lib/pendingEdits';
import { IconButton } from '../ui/IconButton';
import { isComposingKey } from '../ui/fieldRows/isComposingKey';
import styles from './DiagramStepHeader.module.css';

/** The verbs the Step pane's header shows, in this order; the rest are in the card's menu. */
const HEADER_VERBS: readonly DiagramStepActionId[] = ['duplicate', 'delete'];

/**
 * "Step [N] of M", the way to the step before and after, and the step's
 * verbs, at the top of the Step pane.
 *
 * ‹ and › go to the step before and after, as the detail's own do: beside a
 * position they read as that, so they are that. Moving the step is N, which
 * is a field: typing a position moves the step there. It commits on blur or
 * Enter, and Escape (or anything that is not a position) puts the number
 * back. Move Earlier and Later are the card's menu's, and Alt+← / →.
 *
 * With several steps selected, this is the header of the one the pane shows:
 * N, Duplicate and Delete, which would act on it alone, are not offered.
 */
export function DiagramStepHeader({
  number,
  count,
  readOnly,
  several = false,
  actions,
  onMoveTo,
  onStep,
}: {
  /** 1-based. */
  number: number;
  count: number;
  readOnly: boolean;
  /** Several entries are selected, this step among them. */
  several?: boolean;
  actions: readonly DiagramStepAction[];
  /** Move the step to a 1-based position. */
  onMoveTo: (position: number) => void;
  /** Select the step before (-1) or after (1) this one. */
  onStep: (direction: -1 | 1) => void;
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
    <div className={styles.header}>
      <div className={styles.position}>
        <span>{t('panels:diagram.stepPane.step', 'Step')}</span>
        <input
          className={styles.field}
          type="text"
          inputMode="numeric"
          value={draft}
          disabled={readOnly || count < 2 || several}
          aria-label={t('panels:diagram.stepPane.positionLabel', 'Step position')}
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
      </div>
      <div className={styles.verbs}>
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
          disabled={number >= count}
          onClick={() => onStep(1)}
        >
          <ChevronRight size={15} />
        </IconButton>
        {(several ? [] : HEADER_VERBS).map((id) => {
          const command = diagramStepCommand(actions, id);
          const Icon = DIAGRAM_ACTION_ICONS[id];
          if (!command) return null;
          return (
            <IconButton
              key={id}
              size="sm"
              title={command.disabled && command.hint ? command.hint : command.label}
              aria-label={command.label}
              disabled={command.disabled}
              onClick={command.run}
            >
              <Icon size={15} />
            </IconButton>
          );
        })}
      </div>
    </div>
  );
}
