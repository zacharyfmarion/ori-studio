import { useCallback, useId, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { LABEL_MAX_LENGTH } from '../../diagram/annotate/annotationModel';
import type { KnownDiagramAnnotation } from '../../diagram/document/diagramDocument';
import type { LinkedText } from '../../diagram/stepLinks/stepLinkText';
import { useStepLinkField } from '../../diagram/stepLinks/useStepLinkField';
import { StackedRow } from '../ui/fieldRows';
import { DiagramStepLinkButton, DiagramStepLinkField } from './DiagramStepLinkField';

/**
 * The Layers pane's Text row for a label or a callout: one line, wrapped where
 * it does not fit, whose step numbers follow their steps
 * (`implementation-plans/diagram-linked-step-numbers.md`).
 */
export function DiagramMarkTextRow({
  mark,
  stepId,
  editable,
  fieldRef,
  onEscape,
  onCommit,
}: {
  mark: KnownDiagramAnnotation;
  /** The step the mark is on. */
  stepId: string;
  editable: boolean;
  fieldRef?: Ref<HTMLTextAreaElement>;
  /** Called after Escape leaves the field. */
  onEscape?: () => void;
  onCommit: (id: string, linked: LinkedText, session: number) => void;
}) {
  const { t } = useTranslation();
  const fieldId = useId();
  const { id } = mark;
  const link = useStepLinkField({
    textId: id,
    text: mark.text ?? '',
    stepId,
    place: mark.kind === 'callout' ? 'callout' : 'label',
    onCommit: useCallback(
      (linked: LinkedText, session: number) => onCommit(id, linked, session),
      [id, onCommit]
    ),
  });
  return (
    <StackedRow
      label={t('panels:diagram.annotations.text', 'Text')}
      labelFor={fieldId}
      disabled={!editable}
      action={<DiagramStepLinkButton link={link} disabled={!editable} />}
    >
      <DiagramStepLinkField
        id={fieldId}
        link={link}
        lines="wrap"
        maxLength={LABEL_MAX_LENGTH}
        disabled={!editable}
        fieldRef={fieldRef}
        onEscape={onEscape}
      />
    </StackedRow>
  );
}
