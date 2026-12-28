import { angleRadiusWithin } from './angleMarkStyle';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  trackDiagramAnnotationRecolored,
  trackDiagramMarkStyled,
  trackDiagramTextStyled,
} from '../../analytics';
import type { ListPress } from '../../lib/listSelection';
import { useSettingsStore } from '../../store/settingsStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  isDiagramAnnotating,
  selectedDiagramPathNode,
} from '../../store/workspaceStore/diagramState';
import {
  annotationsOutOfStep,
  isKnownAnnotation,
  isLockedStep,
  stepById,
  type DiagramTicks,
  type DiagramAsset,
  type DiagramRotation,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import type { PushArrowLook } from '../../lib/stepDiagram/stepDiagramGeometry';
import { EDIT_PATH } from './annotateTools';
import {
  annotationActionEdit,
  buildAnnotationActions,
  editTogether,
  onSeveral,
  type AnnotationEdit,
} from './annotationActions';
import {
  annotationEventColor,
  annotationEventKind,
  repeatsBucket,
  starFillName,
  textSizeName,
  textToggleName,
} from './annotationEventKind';
import {
  foldArrowShapeOf,
  hasTicks,
  pleatKinks,
  repeatCount,
  withCloseUpScale,
  withColor,
  withConstantHead,
  withHook,
  withLineKind,
  withPushLook,
  withRepeats,
  withDivisionsOffset,
  withNumbered,
  withParts,
  withShortDividers,
  withStarFill,
  withTextStyle,
  withWhiteArrowLook,
  type WhiteArrowLook,
} from './annotationModel';
import { pathNodesOf } from './annotationPath';
import { applyAnnotationEdit } from './applyAnnotationEdit';
import { countMarksSelected } from './countMarksSelected';
import type { DiagramFoldArrowShape } from './foldArrowShape';
import { isLineKind, lineKindOf, type DiagramLineType } from './lineTypes';
import type { NumberOfMark } from './sharedValue';
import type { DiagramStarFill } from './starFill';
import { boxedMarkOf } from './transformGrips';
import { useSelectedMarkIds, useSelectedMarks } from './useSelectedMarks';
import type { LinkedText } from '../stepLinks/stepLinkText';
import { viewFrame, viewOfStep } from '../zoom/stepView';
import { makeStepMarksEditable } from '../references/makeMarksEditable';
import { editableCardMarks } from '../references/referencesCardMarks';

const NO_ANNOTATIONS: readonly KnownDiagramAnnotation[] = [];

/** One of a label's options, as the Layers pane sets it (17b): Bold or a halo on or off, or its size in pt — null for With the picture. */
export type TextStyleOption =
  { option: 'bold' | 'halo'; value: boolean } | { option: 'size'; value: number | null };

/** The colour pick last counted (17a): every move of one pick is one recolouring. Picks are numbered app-wide (`DiagramColorSelect`). */
let countedPick: number | null = null;
const NO_ASSETS: Readonly<Record<string, DiagramAsset>> = {};

/**
 * A step's annotations (D13), for the Step pane (the Snap switch, the notice
 * that the picture changed, the notice that a References step's card's marks
 * are part of its picture, with Make Editable) and the Layers pane (the list and the selected
 * ones' controls): what the selected step carries, which
 * are selected, and the verbs on them — a label's
 * text, a turn, an axis, a white arrow's look, a line's type, and the catalog's (`annotationActions.ts`: Flip
 * arc, Reset, Delete, and with Edit Path in hand the node verbs on the node
 * it has selected) — each one undo step through the store, however many marks
 * it is made on — and the Snap switch, a preference rather than an edit.
 */
export function useStepAnnotations(step: DiagramStep | null) {
  const { t } = useTranslation();
  const annotating = useWorkspaceStore(isDiagramAnnotating);
  const tool = useWorkspaceStore((state) => state.diagramAnnotateTool);
  const selectedIds = useSelectedMarkIds();
  const selected = useSelectedMarks(step, selectedIds);
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const loadId = useWorkspaceStore((state) => state.diagramLoadId);
  const node = useWorkspaceStore(selectedDiagramPathNode);
  const assets = useWorkspaceStore((state) => state.diagram?.assets ?? NO_ASSETS);
  const style = useWorkspaceStore((state) => state.diagram?.style);
  const snap = useSettingsStore((state) => state.diagramAnnotateSnap);
  const known = useMemo(
    () => (step ? step.annotations.filter(isKnownAnnotation) : NO_ANNOTATIONS),
    [step]
  );
  const stepId = step?.id ?? null;
  const editable = step !== null && !readOnly && !isLockedStep(step) && step.picture !== null;

  const verbs = useMemo(() => {
    const store = () => useWorkspaceStore.getState();
    /** The annotation as the store has it now. */
    const current = (id: string) => {
      const diagram = store().diagram;
      const found =
        diagram && stepId !== null
          ? stepById(diagram, stepId)?.annotations.find((annotation) => annotation.id === id)
          : undefined;
      return found && isKnownAnnotation(found) ? found : null;
    };
    /** A verb of the catalog's, made on this step as one undo step. */
    const apply = (edit: AnnotationEdit) => {
      if (stepId !== null) applyAnnotationEdit(store(), stepId, edit, { loadId, via: 'pane' });
    };
    /**
     * The marks `ids` names changed, each by `edit`, as one undo step called
     * `label`; `session` makes a sitting at a field one. Counted when it
     * changes them: one mark by its own event (`event`, told what it is and
     * was), several once as restyled together — unless `counted` is false,
     * for a move of a pick counted already. Whether anything changed.
     */
    const restyle = (
      ids: readonly string[],
      label: string,
      edit: (annotation: KnownDiagramAnnotation) => KnownDiagramAnnotation,
      {
        session,
        links,
        counted = true,
        event,
      }: {
        session?: number;
        /** The marks' words with the step numbers linked in them, by id, as the edit leaves them. */
        links?: Readonly<Record<string, LinkedText>>;
        counted?: boolean;
        event?: (after: KnownDiagramAnnotation, before: KnownDiagramAnnotation) => void;
      } = {}
    ): boolean => {
      if (stepId === null) return false;
      const [first] = ids;
      const before = ids.length === 1 && first !== undefined ? current(first) : null;
      const changed = applyAnnotationEdit(
        store(),
        stepId,
        {
          label,
          edit: editTogether(ids, (annotations) => annotations.map(edit)),
          ...(counted ? onSeveral('style', ids) : {}),
        },
        { loadId, session, links, via: 'pane' }
      );
      const after = before && counted ? current(before.id) : null;
      if (before && after) event?.(after, before);
      return changed;
    };
    return {
      apply,
      selectNode: (next: number | null) => store().selectDiagramPathNode(next),
      /**
       * A row of the list, pressed: its annotation selected alone, or with
       * Cmd or Shift held added to the rest — with Select in hand to move what
       * is selected, or Edit Path kept, to shape the one arrow.
       */
      press: (id: string, press: ListPress) => {
        countMarksSelected('list', () => store().pressDiagramLayer(id, press));
        const { diagramSelectedAnnotationId: selected, diagramAnnotateTool: held } = store();
        if (selected !== null && held !== EDIT_PATH) store().setDiagramAnnotateTool(null);
      },
      /**
       * A row's own Delete (Zach, 2026-10-18): the catalog's Delete, made on
       * any mark — the selection left alone unless it holds the mark deleted.
       */
      remove: (id: string) => {
        const { select: _select, ...edit } = annotationActionEdit('delete', [id]);
        apply(edit);
      },
      annotate: () => {
        if (stepId !== null) store().openDiagramStep(stepId, 'annotate');
      },
      keep: () => {
        if (stepId !== null) store().keepDiagramAnnotations(stepId);
      },
      /** Annotate's notice's Make Editable (17e), in the Step pane or the Layers pane: the card's marks lifted out of the picture. */
      makeMarksEditable: (via: 'annotate_notice' | 'layers_notice') => {
        if (stepId !== null) makeStepMarksEditable(stepId, via);
      },
      finishText: () => store().setDiagramAnnotateTool(null),
      /** One label's or callout's words, with the step numbers linked in them: never several marks'. */
      setText: (id: string, linked: LinkedText, session: number) =>
        restyle([id], 'Edit label', (annotation) => ({ ...annotation, text: linked.text }), {
          session,
          links: { [id]: linked },
        }),
      /** Rotate marks' turn changed, each from its own: a new Amount keeps the way each turns. */
      setRotation: (ids: readonly string[], change: (rotate: DiagramRotation) => DiagramRotation) =>
        restyle(ids, 'Change rotation', (annotation) =>
          annotation.rotate ? { ...annotation, rotate: change(annotation.rotate) } : annotation
        ),
      setAxis: (ids: readonly string[], axis: 'vertical' | 'horizontal') =>
        restyle(ids, 'Change turn-over', (annotation) => ({ ...annotation, axis })),
      /** A white arrow's width, tail or fill, or any of them together, as one undo step. */
      setWhiteArrowLook: (ids: readonly string[], look: WhiteArrowLook) =>
        restyle(ids, 'Change white arrow', (annotation) => withWhiteArrowLook(annotation, look)),
      setAngleVisible: (ids: readonly string[], visible: boolean) =>
        restyle(
          ids,
          'Show equal angles',
          (annotation) => {
            if (annotation.kind !== 'angle-mark') return annotation;
            const { hidden: _hidden, ...rest } = annotation;
            return visible ? rest : { ...rest, hidden: true };
          },
          {
            event: (after, before) => {
              if (before.hidden !== after.hidden)
                trackDiagramMarkStyled('angle_mark', 'visibility', visible ? 'on' : 'off');
            },
          }
        ),
      setAngleRadius: (ids: readonly string[], radiusOf: NumberOfMark) =>
        restyle(
          ids,
          'Resize equal angles',
          (annotation) =>
            annotation.kind === 'angle-mark'
              ? { ...annotation, radiusMm: angleRadiusWithin(radiusOf(annotation)) }
              : annotation,
          {
            event: (after, before) => {
              if (before.radiusMm !== after.radiusMm)
                trackDiagramMarkStyled('angle_mark', 'radius', 'field');
            },
          }
        ),
      /** An angle mark's ticks across each half (15b), or equal divisions' on each part (ED7), as one undo step. */
      setTicks: (ids: readonly string[], ticks: DiagramTicks) =>
        restyle(
          ids,
          ids.every((id) => current(id)?.kind === 'divisions')
            ? 'Change equal divisions'
            : 'Change angle mark',
          (annotation) => (hasTicks(annotation.kind) ? { ...annotation, ticks } : annotation)
        ),
      /** How many parts equal divisions cut their line into (ED5), held to two to thirty-two, as one undo step. */
      setParts: (ids: readonly string[], partsOf: NumberOfMark) =>
        restyle(ids, 'Change equal divisions', (annotation) =>
          annotation.kind === 'divisions' ? withParts(annotation, partsOf(annotation)) : annotation
        ),
      /** How far equal divisions' line stands off the line they measure, in mm (ED3), as one undo step. */
      setDivisionsOffset: (ids: readonly string[], offsetOf: NumberOfMark) =>
        restyle(ids, 'Change equal divisions', (annotation) =>
          annotation.kind === 'divisions'
            ? withDivisionsOffset(annotation, offsetOf(annotation))
            : annotation
        ),
      /** Whether equal divisions print their count (ED6), as one undo step. */
      setNumbered: (ids: readonly string[], numbered: boolean) =>
        restyle(ids, 'Change equal divisions', (annotation) =>
          annotation.kind === 'divisions' ? withNumbered(annotation, numbered) : annotation
        ),
      /**
       * Whether equal divisions' dividers between their ends are short
       * strokes across their line (Revision 3, R3-1 A), as one undo step,
       * counted when it changes them.
       */
      setShortDividers: (ids: readonly string[], short: boolean) =>
        restyle(
          ids,
          'Change equal divisions',
          (annotation) =>
            annotation.kind === 'divisions' ? withShortDividers(annotation, short) : annotation,
          {
            event: (after, before) => {
              if (before.shortDividers !== after.shortDividers)
                trackDiagramMarkStyled(
                  annotationEventKind(after),
                  'short_dividers',
                  after.shortDividers ? 'on' : 'off'
                );
            },
          }
        ),
      /** A star filled or an outline (Revision 3, R3-4 C), as one undo step, counted when it changes it. */
      setStarFill: (ids: readonly string[], fill: DiagramStarFill) =>
        restyle(
          ids,
          'Change star',
          (annotation) =>
            annotation.kind === 'star' ? withStarFill(annotation, fill) : annotation,
          {
            event: (after, before) => {
              if (before.fill !== after.fill)
                trackDiagramMarkStyled(annotationEventKind(after), 'fill', starFillName(after));
            },
          }
        ),
      /**
       * A boxed mark's turn typed in its Rotation row (Revision 3, R3-33 A),
       * in degrees clockwise, written as its kind writes a turn
       * (`boxedMarkOf`), as one undo step — the transform box's own label —
       * counted when it turns it.
       */
      setMarkAngle: (ids: readonly string[], degreesOf: NumberOfMark) =>
        restyle(
          ids,
          ids.length > 1 ? 'Rotate annotations' : 'Rotate annotation',
          (annotation) => boxedMarkOf(annotation)?.turned(degreesOf(annotation)) ?? annotation,
          {
            event: (after, before) => {
              if (before.angle !== after.angle)
                trackDiagramMarkStyled(annotationEventKind(after), 'rotation', 'field');
            },
          }
        ),
      /**
       * Whether a fold or pleat arrow's head keeps its size however short the
       * arrow is, or shrinks with it as an arrow saved before the choice does,
       * as one undo step, counted when it changes it.
       */
      setConstantHead: (ids: readonly string[], constant: boolean) =>
        restyle(ids, 'Change arrowhead', (annotation) => withConstantHead(annotation, constant), {
          event: (after, before) => {
            if (before.constantHead !== after.constantHead)
              trackDiagramMarkStyled(
                annotationEventKind(after),
                'constant_head',
                after.constantHead ? 'on' : 'off'
              );
          },
        }),
      /**
       * How a push arrow is drawn: Lang's fishtail, or for null the straight
       * arrow every push was before the choice — given a look, laid its length
       * behind the point it pushes the way it pointed — as one undo step,
       * counted when it changes it.
       */
      setPushLook: (ids: readonly string[], look: PushArrowLook | null) =>
        restyle(ids, 'Change push arrow', (annotation) => withPushLook(annotation, look), {
          event: (after, before) => {
            if (before.look !== after.look)
              trackDiagramMarkStyled(annotationEventKind(after), 'shape', after.look ?? 'straight');
          },
        }),
      /**
       * Whether a valley, mountain or fold-and-unfold arrow is drawn hooked, or
       * as an arc — either leaving any path it was shaped along, a hook keeping
       * the side it bulged to — as one undo step, counted when it changes it.
       * Of several hooked, one whose ends are too close together stays an arc.
       */
      setFoldArrowShape: (ids: readonly string[], shape: DiagramFoldArrowShape) =>
        restyle(ids, 'Change fold arrow', (annotation) => withHook(annotation, shape === 'hook'), {
          event: (after, before) => {
            if (before.hook !== after.hook)
              trackDiagramMarkStyled(annotationEventKind(after), 'shape', foldArrowShapeOf(after));
          },
        }),
      /** A pleat arrow's Zs (15c), as one undo step. */
      setKinks: (ids: readonly string[], kinksOf: NumberOfMark) =>
        restyle(ids, 'Change pleat arrow', (annotation) => ({
          ...annotation,
          kinks: pleatKinks(kinksOf(annotation)),
        })),
      /**
       * How many times a repeat arrow says its step is repeated, held to its
       * range, as one undo step, counted when it changes it.
       */
      setRepeats: (ids: readonly string[], repeatsOf: NumberOfMark) =>
        restyle(
          ids,
          'Change repeat arrow',
          (annotation) =>
            annotation.kind === 'repeat-arrow'
              ? withRepeats(annotation, repeatsOf(annotation))
              : annotation,
          {
            event: (after, before) => {
              const count = repeatCount(after.repeats);
              if (repeatCount(before.repeats) !== count)
                trackDiagramMarkStyled(annotationEventKind(after), 'repeats', repeatsBucket(count));
            },
          }
        ),
      /** How many times larger a close-up draws its area (15f), held to its range, as one undo step. */
      setCloseUpScale: (ids: readonly string[], scaleOf: NumberOfMark) =>
        restyle(ids, 'Change close-up', (annotation) =>
          withCloseUpScale(annotation, scaleOf(annotation))
        ),
      /**
       * A line made another type (15a): the same line, its ends and id kept,
       * as one undo step. A solid line made another type loses its colour (17a).
       */
      setLineType: (ids: readonly string[], type: DiagramLineType) =>
        restyle(ids, 'Change line type', (annotation) =>
          isLineKind(annotation.kind) ? withLineKind(annotation, lineKindOf(type)) : annotation
        ),
      /**
       * A solid line's colour (17a), a label's or a shade's, null for its own
       * Ink or Auto, as one undo step — every move of one pick in the colour
       * picker (`pick`) the same step — and counted once per pick.
       */
      setColor: (ids: readonly string[], color: string | null, pick?: number) => {
        const changed = restyle(ids, 'Change color', (annotation) => withColor(annotation, color), {
          session: pick,
          counted: pick === undefined || countedPick !== pick,
          event: (after, before) => {
            const name = before.color !== after.color ? annotationEventColor(after) : null;
            if (name) trackDiagramAnnotationRecolored(annotationEventKind(after), name);
          },
        });
        if (changed) countedPick = pick ?? null;
      },
      /**
       * A label's Bold, halo or size (17b), as one undo step, counted when it
       * changes what the label is: `size` in pt, or null for With the picture.
       */
      setTextStyle: (ids: readonly string[], option: TextStyleOption) => {
        const label =
          option.option === 'size'
            ? 'Change text size'
            : option.option === 'bold'
              ? 'Change bold'
              : 'Change halo';
        const style =
          option.option === 'size' ? { sizePt: option.value } : { [option.option]: option.value };
        restyle(ids, label, (annotation) => withTextStyle(annotation, style), {
          event: (after, before) => {
            // Counted once it changed what the label is, not for a choice it already had.
            if (before === after) return;
            if (option.option === 'size')
              trackDiagramTextStyled('size', textSizeName(after.sizePt));
            else trackDiagramTextStyled(option.option, textToggleName(after[option.option]));
          },
        });
      },
      setSnap: (value: boolean) => useSettingsStore.getState().setDiagramAnnotateSnap(value),
    };
  }, [stepId, loadId]);

  // A References step whose card's marks are part of its picture (17e, RM8): Annotate says so, and offers to lift them.
  const cardMarks = useMemo(
    () => (step && style ? editableCardMarks(step, style) : null),
    [step, style]
  );

  const editingPath = tool === EDIT_PATH;
  // The frame the marks are measured in: an enlarged step's window (Revision 2).
  const frame = useMemo(
    () => (step ? viewFrame(viewOfStep(step), assets) : null) ?? undefined,
    [step, assets]
  );
  const { apply, selectNode } = verbs;
  /** The selected annotations' verbs from the catalog, in the pane's order. */
  const actions = useMemo(
    () =>
      selected.length > 0
        ? buildAnnotationActions(
            selected,
            { editable, editingPath, node, frame },
            { t, apply, selectNode }
          )
        : [],
    [selected, editable, editingPath, node, frame, t, apply, selectNode]
  );

  return {
    annotating,
    known,
    /** Annotations a newer build made, which this one keeps but cannot show. */
    unknownCount: step ? step.annotations.length - known.length : 0,
    /** They were drawn on another picture (D8): Annotate says so until they are touched. */
    outOfStep: step !== null && step.picture !== null && annotationsOutOfStep(step),
    /**
     * What Make Editable would lift from a References step's card whose marks
     * are part of its picture (17e), and whether they fit; null for any other step.
     */
    cardMarks,
    /** What is selected, by id: marks, or an enlarged step's frame alone (`useSelectedMarkIds`). */
    selectedIds,
    /** The selected annotations, in the list's order: none, one or several. */
    selected,
    editable,
    actions,
    /** In Edit Path, the node selected on the selected fold arrow, and how many it shows. */
    node,
    nodeCount: selected.length === 1 ? (pathNodesOf(selected[0]!)?.length ?? 0) : 0,
    /** Whether circles, right angles, callouts' points and lines' ends snap to the picture (decision 9): Annotate's switch. */
    snap,
    ...verbs,
  };
}
