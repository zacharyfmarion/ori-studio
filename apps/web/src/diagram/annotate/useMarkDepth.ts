import { useMemo } from 'react';
import { trackDiagramAnnotationBehind, trackDiagramMarkStyled } from '../../analytics';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  isKnownAnnotation,
  type DiagramAsset,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { markGeometry } from '../zoom/stepView';
import { annotationEventKind, depthBucket } from './annotationEventKind';
import { depthEnds, withUnder } from './annotationModel';
import { CANVAS_SIZES, depthsShown, markDepths } from './markUnder';

const NO_ASSETS: Readonly<Record<string, DiagramAsset>> = {};

/**
 * How deep in the folds a mark goes, for its rows in the Layers pane, bound to
 * the store. Each change is one undo step, and gives a mark saved with its ends
 * behind a flap the Depths it shows, and a line saved with its dots in the
 * edges' pen its own.
 */
export function useMarkDepth(step: DiagramStep, mark: KnownDiagramAnnotation) {
  const assets = useWorkspaceStore((state) => state.diagram?.assets ?? NO_ASSETS);
  const style = useWorkspaceStore((state) => state.diagram?.style);
  const loadId = useWorkspaceStore((state) => state.diagramLoadId);
  const layers = useMemo(() => markGeometry(step, assets, style).layers, [step, assets, style]);
  const depth = useMemo(() => {
    const on = layers && { layers, marks: step.annotations, ...CANVAS_SIZES };
    const depths = on && markDepths(mark, on);
    return depths && { most: depths.most, at: depthsShown(mark, depths, on) };
  }, [layers, step.annotations, mark]);
  const at = depth?.at ?? { from: 0, to: 0 };
  const most = depth?.most ?? { from: 0, to: 0 };
  // A Depth set deeper than its end goes here is kept until it is changed itself.
  const { from = 0, to = 0 } = mark.under ?? at;
  const hidden = mark.under?.hidden === true;

  const write = (next: { from: number; to: number; hidden: boolean }) =>
    useWorkspaceStore
      .getState()
      .editDiagramAnnotations(
        step.id,
        'Change depth',
        (list) =>
          list.map((each) =>
            each.id === mark.id && isKnownAnnotation(each)
              ? withUnder(each, { ...next, ownPen: true })
              : each
          ),
        { loadId }
      );

  return {
    /** Whether the picture knows its flaps: only a flat fold does. */
    knowsFlaps: layers !== null,
    /** The deepest each end can go: 0 where it has nothing to go under and is in front. */
    most: { from: Math.max(most.from, at.from), to: Math.max(most.to, at.to) },
    /** Whether nothing lies over each end, however deep it is set: no change of Depth changes it. */
    nothingOver: { from: most.from === 0, to: most.to === 0 },
    at,
    hidden,
    setDepth: (end: 'from' | 'to', deep: number) => {
      const first = at.from === 0 && at.to === 0;
      if (!write({ from, to, hidden, [end]: deep }) || !first || deep === 0) return;
      const ends = depthEnds(mark.kind).length === 1 ? 'whole' : end === 'from' ? 'tail' : 'tip';
      trackDiagramAnnotationBehind(annotationEventKind(mark), ends, depthBucket(deep));
    },
    /** An arrow left out where it is under the paper, or dotted there. */
    setHidden: (next: boolean) => {
      if (next === hidden || !write({ from, to, hidden: next })) return;
      trackDiagramMarkStyled(annotationEventKind(mark), 'behind_look', next ? 'hidden' : 'dotted');
    },
  };
}
