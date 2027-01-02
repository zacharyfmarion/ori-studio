import { useLayoutEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { stepById } from '../../diagram/document/diagramDocument';
import { UNLINK, type StepLinkList } from '../../diagram/stepLinks/useStepLinkField';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { DiagramStepThumbnail } from './DiagramStepThumbnail';
import styles from './DiagramStepLinkList.module.css';

/** The id of a step's row in the list `listId`, or of Unlink, for the field's keys to be at. */
export const stepLinkOptionId = (listId: string, stepId: string) => `${listId}-${stepId}`;

const rowOf = (listId: string, stepId: string | null) =>
  stepId === null ? null : document.getElementById(stepLinkOptionId(listId, stepId));

/**
 * The steps a number in a text can follow, over the field it is in
 * (`useStepLinkField`): each with its picture, its number and its instruction.
 * One click takes a step and a second makes it a range, so the line under the
 * list says which click is next, with Unlink beside it on a number already
 * linked.
 *
 * The focus stays in the field, whose keys move through the list.
 */
export function DiagramStepLinkList({ id, list }: { id: string; list: StepLinkList }) {
  const { t } = useTranslation();
  const diagram = useWorkspaceStore((state) => state.diagram);
  const steps = useRef<HTMLDivElement | null>(null);
  const { choices, numbers, range, over, near, half } = list;

  // Opened with the step it is at a little way down, so the one before it shows there is more above.
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (opened.current || !steps.current) return;
    opened.current = true;
    const at = rowOf(id, near);
    if (at) steps.current.scrollTop = at.offsetTop - at.offsetHeight / 2;
  });
  // An arrow key can go past what is in view; the pointer is on a row it can see.
  const pointed = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (over !== pointed.current) rowOf(id, over)?.scrollIntoView?.({ block: 'nearest' });
  }, [id, over]);
  const point = (stepId: string | null) => {
    pointed.current = stepId;
    list.hover(stepId);
  };

  const instructions = useMemo(
    () =>
      new Map(
        diagram ? choices.map((each) => [each, stepById(diagram, each)?.text.trim() ?? '']) : []
      ),
    [diagram, choices]
  );
  return (
    <>
      <div
        ref={steps}
        id={id}
        className={styles.steps}
        role="listbox"
        aria-label={t('panels:diagram.stepLink.list', 'Link to a step')}
        aria-multiselectable="true"
        onMouseLeave={() => point(null)}
      >
        {choices.map((stepId) => {
          const number = numbers.get(stepId)!;
          const instruction = instructions.get(stepId);
          const named = range !== null && number >= range[0] && number <= range[1];
          return (
            <div
              key={stepId}
              id={stepLinkOptionId(id, stepId)}
              className={styles.step}
              role="option"
              aria-selected={named}
              data-step-link={stepId}
              data-over={over === stepId || undefined}
              onMouseMove={() => point(stepId)}
              onClick={() => list.choose(stepId)}
            >
              <span className={styles.picture}>
                <DiagramStepThumbnail stepId={stepId} />
              </span>
              <span className={styles.words}>
                <span className={styles.number}>
                  {t('panels:diagram.card.number', 'Step {{number}}', { number })}
                </span>
                <span className={styles.instruction} dir="auto">
                  {instruction || t('panels:diagram.card.noInstruction', 'No instruction')}
                </span>
              </span>
            </div>
          );
        })}
      </div>
      <div className={styles.foot}>
        <span aria-live="polite">
          {half
            ? t('panels:diagram.stepLink.last', 'Click the last step of a range')
            : t('panels:diagram.stepLink.first', 'Click a step')}
        </span>
        {list.unlink && (
          <button
            type="button"
            id={stepLinkOptionId(id, UNLINK)}
            className={styles.unlink}
            data-over={over === UNLINK || undefined}
            onClick={list.unlink}
          >
            {t('panels:diagram.stepLink.unlink', 'Unlink')}
          </button>
        )}
      </div>
    </>
  );
}
