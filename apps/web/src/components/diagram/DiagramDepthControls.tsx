import { useTranslation } from 'react-i18next';
import { canHideUnder, depthEnds } from '../../diagram/annotate/annotationModel';
import { chosenValue, sharedNumber, sharedValue } from '../../diagram/annotate/sharedValue';
import { useMarkDepth } from '../../diagram/annotate/useMarkDepth';
import type { DiagramStep, KnownDiagramAnnotation } from '../../diagram/document/diagramDocument';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { NumberRow, SegmentedRow } from '../ui/fieldRows';

/**
 * The selected marks' place in the folds, its own section of the Layers
 * inspector: how many flaps an arrow goes under at its tail and at its tip, or
 * a line or a circle all along, from 0, in front of them all; and, on a fold,
 * white or solid arrow that goes under one, whether it is dotted there or left
 * out. An end with nothing over it says so in its row, and its Depth cannot be
 * raised. Only a flat fold knows its flaps: on any other picture the section is
 * the one line that says so, in place of controls that would refuse, and a mark
 * keeps its Depths, drawn in front. Marks with a Depth at each end and marks
 * with one for all of them share none.
 */
export function DiagramDepthControls(props: DepthControlsProps) {
  const ends = sharedDepthEnds(props.marks);
  // How deep a mark goes is worked out from its picture's flaps: only for marks whose Depth is shown.
  return ends.length === 0 ? null : <DepthRows {...props} ends={ends} />;
}

interface DepthControlsProps {
  step: DiagramStep;
  marks: readonly KnownDiagramAnnotation[];
  editable: boolean;
}

function DepthRows({
  step,
  marks,
  editable,
  ends,
}: DepthControlsProps & { ends: readonly ('from' | 'to')[] }) {
  const { t } = useTranslation();
  const depth = useMarkDepth(step, marks);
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
            {...sharedNumber(
              marks,
              (mark) => depth.at(mark, end),
              (depthOf) => depth.setDepth(end, depthOf),
              (deep, mark) => depth.held(deep, mark, end)
            )}
            min={0}
            max={most}
            disabled={!editable || most === 0}
            note={
              !depth.nothingOver[end]
                ? undefined
                : marks.length > 1
                  ? t('panels:diagram.annotations.nothingOverMarks', 'Nothing lies over them here')
                  : t('panels:diagram.annotations.nothingOver', 'Nothing lies over it here')
            }
            normalize={(deep) => Math.min(most, Math.max(0, Math.round(deep)))}
          />
        );
      })}
      {depth.under && marks.every(({ kind }) => canHideUnder(kind)) && (
        <SegmentedRow
          label={t('panels:diagram.annotations.behindLook', 'Behind')}
          help={t(
            'panels:diagram.annotations.behindLookHelp',
            'How the arrow is drawn where it goes under the paper: dotted, or left out, with its head tucked under the edge.'
          )}
          value={chosenValue(
            sharedValue(marks, (mark) => (depth.hidden(mark) ? 'hidden' : 'dotted'))
          )}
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

/** The ends every one of `marks` has a Depth at: a tail and a tip, or one for all of it; none where they are not alike. */
function sharedDepthEnds(marks: readonly KnownDiagramAnnotation[]): readonly ('from' | 'to')[] {
  const [first = [], ...rest] = marks.map(({ kind }) => depthEnds(kind));
  return rest.every((ends) => ends.length === first.length) ? first : [];
}
