import { useTranslation } from 'react-i18next';
import { canHideUnder, depthEnds } from '../../diagram/annotate/annotationModel';
import { useMarkDepth } from '../../diagram/annotate/useMarkDepth';
import type { DiagramStep, KnownDiagramAnnotation } from '../../diagram/document/diagramDocument';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { NumberRow, SegmentedRow } from '../ui/fieldRows';

/**
 * A selected mark's place in the folds, its own section of the Layers
 * inspector: how many flaps an arrow goes under at its tail and at its tip, or
 * a line or a circle all along, from 0, in front of them all; and, on a fold
 * arrow that goes under one, whether it is dotted there or left out. An end with
 * nothing over it says so in its row, and its Depth cannot be raised. Only a flat
 * fold knows its flaps: on any other picture the section is the one line that
 * says so, in place of controls that would refuse, and a mark keeps its Depths,
 * drawn in front.
 */
export function DiagramDepthControls({
  step,
  annotation,
  editable,
}: {
  step: DiagramStep;
  annotation: KnownDiagramAnnotation;
  editable: boolean;
}) {
  const { t } = useTranslation();
  const depth = useMarkDepth(step, annotation);
  const ends = depthEnds(annotation.kind);
  if (ends.length === 0) return null;
  const title = t('panels:diagram.annotations.inTheFolds', 'In the folds');
  if (!depth.knowsFlaps)
    return (
      <CollapsibleSection
        title={title}
        description={t(
          'panels:diagram.annotations.behindNeedsFold',
          'Only a folded picture knows its flaps.'
        )}
      >
        {null}
      </CollapsibleSection>
    );
  const rows =
    ends.length === 1
      ? {
          from: {
            label: t('panels:diagram.annotations.markDepth', 'Depth'),
            help: t(
              'panels:diagram.annotations.markDepthHelp',
              'How many flaps lie over it. 0 is in front.'
            ),
          },
        }
      : {
          from: {
            label: t('panels:diagram.annotations.tailDepth', 'Tail Depth'),
            help: t(
              'panels:diagram.annotations.tailDepthHelp',
              "How many of the flaps at its tail the arrow starts under. It comes out at the flap's edge, or at the fold line if it never leaves the flap. 0 is in front."
            ),
          },
          to: {
            label: t('panels:diagram.annotations.tipDepth', 'Tip Depth'),
            help: t(
              'panels:diagram.annotations.tipDepthHelp',
              'How many flaps the arrow goes under at its tip and on the way there. 0 is in front.'
            ),
          },
        };
  return (
    <CollapsibleSection title={title}>
      {ends.map((end) => {
        const most = depth.most[end];
        return (
          <NumberRow
            key={end}
            {...rows[end]!}
            value={depth.at[end]}
            min={0}
            max={most}
            disabled={!editable || most === 0}
            note={
              depth.nothingOver[end]
                ? t('panels:diagram.annotations.nothingOver', 'Nothing lies over it here')
                : undefined
            }
            normalize={(deep) => Math.min(most, Math.max(0, Math.round(deep)))}
            onCommit={(deep) => depth.setDepth(end, deep)}
          />
        );
      })}
      {(depth.at.from > 0 || depth.at.to > 0) && canHideUnder(annotation.kind) && (
        <SegmentedRow
          label={t('panels:diagram.annotations.behindLook', 'Behind')}
          help={t(
            'panels:diagram.annotations.behindLookHelp',
            'How the arrow is drawn where it goes under the paper: dotted, or left out, with its head tucked under the edge.'
          )}
          value={depth.hidden ? 'hidden' : 'dotted'}
          disabled={!editable}
          options={[
            { id: 'dotted', label: t('panels:diagram.annotations.behindDotted', 'Dotted') },
            { id: 'hidden', label: t('panels:diagram.annotations.behindHidden', 'Hidden') },
          ]}
          onChange={(look) => depth.setHidden(look === 'hidden')}
        />
      )}
    </CollapsibleSection>
  );
}
