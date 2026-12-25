import { useMemo } from 'react';
import { trackDiagramAnnotationBehind, trackDiagramMarkStyled } from '../../analytics';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type {
  DiagramAsset,
  DiagramStep,
  KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { markGeometry } from '../zoom/stepView';
import { editTogether, onSeveral } from './annotationActions';
import { annotationEventKind, depthBucket } from './annotationEventKind';
import { depthEnds, withUnder } from './annotationModel';
import { applyAnnotationEdit } from './applyAnnotationEdit';
import { CANVAS_SIZES, depthsShown, markDepths } from './markUnder';
import type { PictureLayers } from './pictureGeometry';
import type { NumberOfMark } from './sharedValue';

const NO_ASSETS: Readonly<Record<string, DiagramAsset>> = {};
const IN_FRONT: Readonly<EndDepths> = { from: 0, to: 0 };

interface EndDepths {
  from: number;
  to: number;
}

/** How deep one mark is and can go, at each end. */
interface MarkDepth {
  /** How deep it is drawn. */
  at: EndDepths;
  /** The deepest its flaps let it go. */
  most: EndDepths;
}

/**
 * How deep each of a step's marks is and can go, worked out once for each, when
 * it is first asked for: a box over many arrows selects a few more at a time.
 */
function depthReader(
  layers: PictureLayers | null,
  marks: DiagramStep['annotations']
): (mark: KnownDiagramAnnotation) => MarkDepth {
  const on = layers && { layers, marks, ...CANVAS_SIZES };
  const read = new Map<string, MarkDepth>();
  return (mark) => {
    const known = read.get(mark.id);
    if (known) return known;
    const found = on && markDepths(mark, on);
    const depth = found
      ? { most: found.most, at: depthsShown(mark, found, on) }
      : { most: IN_FRONT, at: IN_FRONT };
    read.set(mark.id, depth);
    return depth;
  };
}

/**
 * How deep in the folds the selected marks go, for their rows in the Layers
 * pane, bound to the store. Each change is one undo step, and gives a mark
 * saved with its ends behind a flap the Depths it shows, and a line saved with
 * its dots in the edges' pen its own. Several marks lie under flaps of their
 * own, so each is held to what lies over it: 3 set on them all is 3 for one
 * under four flaps and 1 for one under one.
 */
export function useMarkDepth(step: DiagramStep, marks: readonly KnownDiagramAnnotation[]) {
  const assets = useWorkspaceStore((state) => state.diagram?.assets ?? NO_ASSETS);
  const style = useWorkspaceStore((state) => state.diagram?.style);
  const loadId = useWorkspaceStore((state) => state.diagramLoadId);
  const layers = useMemo(() => markGeometry(step, assets, style).layers, [step, assets, style]);
  const depthOf = useMemo(() => depthReader(layers, step.annotations), [layers, step.annotations]);
  const hiddenOf = (mark: KnownDiagramAnnotation) => mark.under?.hidden === true;
  /** The deepest a mark can be set at an end: 0 where it has nothing to go under and is in front. */
  const mostOf = (mark: KnownDiagramAnnotation, end: 'from' | 'to') => {
    const { most, at } = depthOf(mark);
    return Math.max(most[end], at[end]);
  };
  const greatest = (end: 'from' | 'to') => Math.max(...marks.map((mark) => mostOf(mark, end)));

  const ids = marks.map(({ id }) => id);
  const write = (
    change: (mark: KnownDiagramAnnotation) => { from?: number; to?: number; hidden?: boolean }
  ) =>
    applyAnnotationEdit(
      useWorkspaceStore.getState(),
      step.id,
      {
        label: 'Change depth',
        edit: editTogether(ids, (list) =>
          list.map((mark) => {
            // A Depth set deeper than its end goes here is kept until it is changed itself.
            const { from = 0, to = 0 } = mark.under ?? depthOf(mark).at;
            return withUnder(mark, {
              from,
              to,
              hidden: hiddenOf(mark),
              ownPen: true,
              ...change(mark),
            });
          })
        ),
        ...onSeveral('style', ids),
      },
      { loadId, via: 'pane' }
    );
  // The one selected, whose events say which end and how deep; several count once, as restyled.
  const only = marks.length === 1 ? marks[0]! : null;

  return {
    /** Whether the picture knows its flaps: only a flat fold does. */
    knowsFlaps: layers !== null,
    /** The deepest any of them can go at each end. */
    most: { from: greatest('from'), to: greatest('to') },
    /** Whether nothing lies over any of them at each end, however deep it is set: no change of Depth changes it. */
    nothingOver: {
      from: marks.every((mark) => depthOf(mark).most.from === 0),
      to: marks.every((mark) => depthOf(mark).most.to === 0),
    },
    /** How deep a mark is at an end. */
    at: (mark: KnownDiagramAnnotation, end: 'from' | 'to') => depthOf(mark).at[end],
    /** A Depth held to what lies over the mark there. */
    held: (deep: number, mark: KnownDiagramAnnotation, end: 'from' | 'to') =>
      Math.min(mostOf(mark, end), deep),
    /** Whether every one of them goes under a flap: what Behind draws. */
    under: marks.every((mark) => depthOf(mark).at.from > 0 || depthOf(mark).at.to > 0),
    /** Whether a mark is left out where it is under the paper, rather than dotted. */
    hidden: hiddenOf,
    setDepth: (end: 'from' | 'to', depthFor: NumberOfMark) => {
      if (!write((mark) => ({ [end]: depthFor(mark) })) || !only) return;
      const { at } = depthOf(only);
      const deep = depthFor(only);
      if (at.from !== 0 || at.to !== 0 || deep === 0) return;
      const ends = depthEnds(only.kind).length === 1 ? 'whole' : end === 'from' ? 'tail' : 'tip';
      trackDiagramAnnotationBehind(annotationEventKind(only), ends, depthBucket(deep));
    },
    /** An arrow left out where it is under the paper, or dotted there. */
    setHidden: (hidden: boolean) => {
      if (marks.every((mark) => hiddenOf(mark) === hidden) || !write(() => ({ hidden })) || !only)
        return;
      trackDiagramMarkStyled(
        annotationEventKind(only),
        'behind_look',
        hidden ? 'hidden' : 'dotted'
      );
    },
  };
}
