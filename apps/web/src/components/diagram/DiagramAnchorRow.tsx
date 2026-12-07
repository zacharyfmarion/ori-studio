import { useTranslation } from 'react-i18next';
import { FieldRow } from '../ui/fieldRows';
import { DiagramZoomVerb, type DiagramRowVerb } from './DiagramZoomVerb';
import styles from './DiagramAnchorRow.module.css';

/**
 * A Picked/Auto row: the Anchor row in the Layers pane (Revision 2, Z9) — an
 * enlargement's, an enlarge area's or an enlarged step's frame's, and an
 * x-ray's (Revision 3) — and a linked step's Held face row in the Step pane
 * (`implementation-plans/hold-still-face.md`, P6). The rule it follows,
 * Picked or Auto, and its verbs, Pick and, while picked, Reset. One line in
 * both states, so picking or resetting moves no row below it: the rule's
 * words are its tooltip, each target's own (`autoHint`, `pickedHint`), as its
 * name is (`label`): an enlargement is anchored to a face, an x-ray's peeling
 * started at a point, a step holds a face still.
 */
export function DiagramAnchorRow({
  label,
  picked,
  actions,
  editable,
  autoHint,
  pickedHint,
}: {
  /** The row's name: Enlarge's "Anchor", a face; an x-ray's "Point" (18f); a step's "Held face". */
  label: string;
  picked: boolean;
  /** Pick, and Reset while picked (`buildAnchorActions`, `buildDiagramStepHeldFaceRow`). */
  actions: readonly DiagramRowVerb[];
  editable: boolean;
  /** What Auto follows: an enlargement's backmost face outside its frame, an x-ray's window's centre, Edit's face. */
  autoHint: string;
  /** What Picked follows. */
  pickedHint: string;
}) {
  const { t } = useTranslation();
  return (
    <FieldRow label={label} kind="text" disabled={!editable}>
      <span className={styles.anchor}>
        <span className={styles.anchorRule} title={picked ? pickedHint : autoHint}>
          {picked
            ? t('panels:diagram.annotations.anchorPicked', 'Picked')
            : t('panels:diagram.annotations.anchorAuto', 'Auto')}
        </span>
        {actions.map((action) => (
          <DiagramZoomVerb key={action.id} action={action} />
        ))}
      </span>
    </FieldRow>
  );
}
