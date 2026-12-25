import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DIAGRAM_ACTION_ICONS,
  hasDiagramActionIcon,
} from '../../diagram/actions/diagramActionIcons';
import { diagramStepCommand, type DiagramStepCommand } from '../../diagram/actions/diagramActions';
import { useDiagramBatchActions } from '../../diagram/useDiagramBatchActions';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { ActionList, type ActionListItem } from '../ui/ActionList';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { FieldRow } from '../ui/fieldRows';
import { DiagramCopyViewSection } from './DiagramCopyViewFromRow';
import { DiagramPaneHeader, DiagramStepPosition } from './DiagramStepHeader';
import styles from './DiagramBatchStepPane.module.css';

/** A verb as a pane row draws it, or nothing where it is not offered. */
function row(command: DiagramStepCommand | null): ActionListItem[] {
  if (!command || !hasDiagramActionIcon(command.id)) return [];
  return [
    {
      id: command.id,
      label: command.label,
      icon: DIAGRAM_ACTION_ICONS[command.id],
      disabled: command.disabled,
      waiting: command.waiting,
      hint: command.hint,
      ...(command.danger ? { tone: 'danger' as const } : {}),
      run: command.run,
    },
  ];
}

/**
 * The Step pane with several steps and turns selected
 * (`implementation-plans/diagram-batch-step-actions.md`): what is selected,
 * "Steps 6–8, 10", and the verbs that act on them all, from the batch catalog
 * (`useDiagramBatchActions`) the batch menu and the keys read too. Its header
 * names the selection. Selection lists Duplicate and Delete as rows named for
 * what they take, first, so nothing above them comes or goes with a click: as
 * the header's icons they were missed (QA, 2026-12-15). Order moves the
 * selection so its first step is the number typed, a split selection gathered
 * there; Pose gives them one step's view, where the one-step pane does
 * (`implementation-plans/diagram-batch-copy-view.md`); Annotations has the
 * app draw their fold lines or takes them away; On the Page takes back their
 * hand placement; Picture refreshes the selected steps that are behind, or
 * stops the refresh going. A verb that cannot act is not offered (D2), and a
 * section with none is left out.
 */
export function DiagramBatchStepPane() {
  const { t } = useTranslation();
  const batch = useDiagramBatchActions();
  const stepIds = useWorkspaceStore((state) => state.diagramSelectedStepIds);
  const positionId = useId();
  if (!batch) return null;
  const command = (id: Parameters<typeof diagramStepCommand>[1]) =>
    diagramStepCommand(batch.actions, id);
  const duplicate = command('duplicate');
  const remove = command('delete');
  // While a run goes, its Stop is the row; else Refresh, when anything is behind.
  const picture = command('stop-refreshing') ?? command('refresh-picture');
  const foldLines = [...row(command('add-fold-lines')), ...row(command('remove-fold-lines'))];
  const resetLayout = command('reset-layout');
  const { position } = batch;

  return (
    <>
      <DiagramPaneHeader
        title={
          <span className={styles.title} title={batch.title}>
            {batch.title}
          </span>
        }
      />
      <div className="panel-body">
        {batch.lockedNote !== null && <p className={styles.note}>{batch.lockedNote}</p>}
        {(duplicate || remove) && (
          <CollapsibleSection title={t('panels:diagram.batch.selection', 'Selection')}>
            <ActionList
              aria-label={t('panels:diagram.batch.selectionActions', 'Selection actions')}
              groups={[row(duplicate), row(remove)]}
            />
          </CollapsibleSection>
        )}
        {position && (
          <CollapsibleSection title={t('panels:diagram.batch.order', 'Order')}>
            <FieldRow
              label={t('panels:diagram.batch.position', 'Position')}
              htmlFor={positionId}
              kind="input"
              disabled={position.disabled}
              title={position.hint}
              divider={false}
            >
              <DiagramStepPosition
                id={positionId}
                number={position.number}
                count={position.count}
                disabled={position.disabled}
                onMoveTo={position.moveTo}
              />
            </FieldRow>
          </CollapsibleSection>
        )}
        {batch.takesView && <DiagramCopyViewSection stepIds={stepIds} />}
        {foldLines.length > 0 && (
          <CollapsibleSection title={t('panels:diagram.stepPane.annotations', 'Annotations')}>
            <ActionList
              aria-label={t('panels:diagram.batch.annotationActions', 'Annotation actions')}
              groups={[foldLines]}
            />
          </CollapsibleSection>
        )}
        {resetLayout && (
          <CollapsibleSection title={t('panels:diagram.actions.groups.page', 'On the Page')}>
            <ActionList
              aria-label={t('panels:diagram.batch.pageActions', 'Page actions')}
              groups={[row(resetLayout)]}
            />
          </CollapsibleSection>
        )}
        {/*
          Last, as the one section that comes and goes on its own: a run — this
          one or the header's — ends, and takes its Stop with it. Above, its
          going would slide Reset Layout under a click meant for Stop.
        */}
        {picture && (
          <CollapsibleSection title={t('panels:diagram.stepPane.picture', 'Picture')}>
            <ActionList
              aria-label={t('panels:diagram.picture.verbs', 'Picture actions')}
              groups={[row(picture)]}
            />
          </CollapsibleSection>
        )}
      </div>
    </>
  );
}
