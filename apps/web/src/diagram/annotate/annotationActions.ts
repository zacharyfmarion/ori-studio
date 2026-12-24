import type { TFunction } from 'i18next';
import type { DiagramArrowShapeGesture, DiagramMarksAction } from '../../analytics/events';
import type { ShortcutActionId } from '../../keyboard/shortcuts';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  canBeShaped,
  flipAnnotationArc,
  flipChangesArc,
  flipChangesMark,
  flipsArc,
  flipsOver,
  isCornerKind,
  isShapedArrow,
  turnRightAngle,
  type FlipAxis,
  type PictureFrame,
  type PicturePoint,
} from './annotationModel';
import {
  canDeletePathNode,
  canResetPath,
  canSplitPathSegment,
  deletePathNode,
  hasNodeType,
  movePathNode,
  pathNodesOf,
  resetPath,
  setPathNodeType,
  splitPathSegment,
} from './annotationPath';
import { flipAnnotations, flipChangesAnnotations } from './annotationSet';

/**
 * The verbs the selected annotations offer, for every surface that offers
 * them: the Layers pane's buttons, and Annotate's keys — F, Delete through
 * `edit.delete`, and the arrows that nudge a node. Flip Horizontal and Flip
 * Vertical turn any mark with a side to it over in place (Zach, 2026-10-05),
 * from the pane alone, as Edit's flips have no keys.
 *
 * They take the marks as a list, one mark a list of one. Several offer what
 * can be done to them together (`implementation-plans/diagram-annotate-multi-select.md`,
 * D2): the two flips, which turn them over as one picture; Flip Arc and Reset
 * Shape where every one of them could; and Delete. What is said of one mark
 * holds for each of them.
 *
 * `foldedFigureActions.ts`'s shape: React-free and store-free, taking the
 * annotation and a bound edit and returning plain data. A verb's gate and its
 * edit are here once, so the pane and the keys cannot drift, and each surface
 * owns only its rendering.
 *
 * With Edit Path in hand on a fold or white arrow (decision 3) the node verbs join
 * them: step from node to node, make one smooth or a corner, add one, take
 * one out. Every edit takes the arrow as it is when it lands, arc or path, so
 * the first one shapes an arc.
 */
export type AnnotationActionId =
  | 'previous-node'
  | 'next-node'
  | 'smooth-node'
  | 'corner-node'
  | 'add-node'
  | 'delete-node'
  | 'flip-horizontal'
  | 'flip-vertical'
  | 'flip-arc'
  | 'reset-path'
  | 'turn-right-angle'
  | 'delete';

/**
 * Where a surface puts a verb: with the selected node, with the annotation as
 * a whole, or with the two flips, which turn the whole over.
 */
export type AnnotationActionGroup = 'node' | 'annotation' | 'flip';

/** The verbs in the order a surface shows them: the node's, then the annotation's own, then Delete. */
const ANNOTATION_ACTION_ORDER: readonly AnnotationActionId[] = [
  'previous-node',
  'next-node',
  'smooth-node',
  'corner-node',
  'add-node',
  'delete-node',
  'flip-horizontal',
  'flip-vertical',
  'flip-arc',
  'reset-path',
  'turn-right-angle',
  'delete',
];

const NODE_ACTIONS: ReadonlySet<AnnotationActionId> = new Set([
  'previous-node',
  'next-node',
  'smooth-node',
  'corner-node',
  'add-node',
  'delete-node',
]);

/** The verbs that change a node of one arrow; the two steppers only select. */
type NodeEditId = 'smooth-node' | 'corner-node' | 'add-node' | 'delete-node';

/** The verbs that change marks whole, one or several. */
type MarkEditId = Exclude<AnnotationActionId, NodeEditId | 'previous-node' | 'next-node'>;

/**
 * The key that runs a verb, where one does. Delete is one key for two verbs:
 * the selected node's while there is one, else the annotation's — named on
 * whichever it would run, as `deleteKeyEdit` decides. F is Flip Arc's, and on
 * an eye its Flip row's Horizontal ({@link flipKeyAction}).
 */
function annotationActionShortcut(
  id: AnnotationActionId,
  node: number | null,
  annotations: readonly KnownDiagramAnnotation[]
): ShortcutActionId | undefined {
  switch (id) {
    case 'flip-arc':
      return 'diagram.flipArc';
    case 'flip-horizontal':
      return flipKeyAction(annotations) === id ? 'diagram.flipArc' : undefined;
    case 'delete-node':
      return node !== null ? 'edit.delete' : undefined;
    case 'delete':
      return node === null ? 'edit.delete' : undefined;
    default:
      return undefined;
  }
}

/** A change to a step's readable annotations, made as one undo step called `label`. */
export interface AnnotationEdit {
  label: string;
  edit: (annotations: readonly KnownDiagramAnnotation[]) => readonly KnownDiagramAnnotation[];
  /** The annotation selected after it; absent, the selection stays. */
  select?: string | null;
  /** The node of the selected arrow selected after it; absent, the node selection stays while it still means a node. */
  selectPathNode?: number | null;
  /**
   * The arrow an edit may shape for the first time, and the gesture that
   * would: what the binding counts once, when an arc becomes a path.
   */
  shapes?: { annotationId: string; gesture: DiagramArrowShapeGesture };
  /** The mark a flip turns over, and which way: what the binding counts. */
  flips?: { annotationId: string; axis: FlipAxis };
  /** What it does to several marks at once, and to how many: what the binding counts for them, in place of the above. */
  several?: { action: DiagramMarksAction; count: number };
}

export interface AnnotationAction {
  id: AnnotationActionId;
  group: AnnotationActionGroup;
  label: string;
  disabled: boolean;
  /** Smooth or Corner: the type the selected node has. */
  active?: boolean;
  /**
   * The key that runs the same verb, for a surface that shows chords. Its own
   * path: the key goes through the shortcut runtime, which applies the same
   * edit ({@link annotationActionEdit}, {@link nodeActionEdit}).
   */
  shortcutId?: ShortcutActionId;
  run: () => void;
}

/** What the verbs are offered against. */
export interface AnnotationActionState {
  /** The step can change: every edit is off on one that cannot. */
  editable: boolean;
  /** Edit Path is in hand: a fold arrow's node verbs are offered. */
  editingPath?: boolean;
  /** The selected node of the arrow, when one is (`selectedDiagramPathNode`). */
  node?: number | null;
  /** The picture's frame, which Reset bends toward when a path lies on neither side of its chord. */
  frame?: PictureFrame;
}

export interface AnnotationActionDeps {
  t: TFunction;
  /** Make the edit on the step the annotations are drawn on. */
  apply: (edit: AnnotationEdit) => void;
  /** Select a node of the selected arrow, or none: view state, not an edit. */
  selectNode?: (node: number | null) => void;
}

/** What an edit that names a node or a picture needs to know. */
export interface AnnotationEditContext {
  node?: number | null;
  /** How many nodes the arrow has: where Add Node's new node lands when the tip is selected. */
  nodes?: number;
  frame?: PictureFrame;
}

const SQUARE: PictureFrame = { width: 1, height: 1 };

/**
 * Whether `annotations` offer a verb at all: the node verbs a fold or white
 * arrow with Edit Path in hand; Flip arc an arc to flip, on every one of
 * them; Reset an arrow shaped (`isShapedArrow`), or any arrow in Edit Path
 * (where it waits for the first edit), and several arrows of which one is;
 * Turn 90° a right angle; the two flips a mark with a side to it
 * (`flipsOver`), and any several, which lie to a side of each other; Delete,
 * always.
 */
export function offersAnnotationAction(
  id: AnnotationActionId,
  annotations: readonly KnownDiagramAnnotation[],
  state: Pick<AnnotationActionState, 'editingPath'> = {}
): boolean {
  const only = onlyOne(annotations);
  const editingPath = state.editingPath === true && only !== null && canBeShaped(only.kind);
  switch (id) {
    case 'previous-node':
    case 'next-node':
    case 'smooth-node':
    case 'corner-node':
    case 'add-node':
    case 'delete-node':
      return editingPath;
    case 'flip-horizontal':
    case 'flip-vertical':
      return only === null || flipsOver(only.kind);
    case 'flip-arc':
      return annotations.every(({ kind }) => flipsArc(kind));
    case 'reset-path':
      return (
        editingPath ||
        (annotations.every(({ kind }) => canBeShaped(kind)) && annotations.some(isShapedArrow))
      );
    case 'turn-right-angle':
      return only !== null && isCornerKind(only.kind);
    case 'delete':
      return true;
  }
}

/** The one mark a list of one holds; null for several. */
function onlyOne(annotations: readonly KnownDiagramAnnotation[]): KnownDiagramAnnotation | null {
  return annotations.length === 1 ? annotations[0]! : null;
}

/** One annotation edited, as the edit of its step's list: the rest as they were. */
export function editAnnotation(
  annotationId: string,
  change: (annotation: KnownDiagramAnnotation) => KnownDiagramAnnotation | null
): AnnotationEdit['edit'] {
  return (annotations) =>
    annotations.flatMap((annotation) => {
      if (annotation.id !== annotationId) return [annotation];
      const changed = change(annotation);
      return changed ? [changed] : [];
    });
}

/**
 * The annotations `ids` names edited together, as the edit of their step's
 * list: each swapped for what `change` makes of it, the rest as they were.
 */
export function editTogether(
  ids: readonly string[],
  change: (annotations: readonly KnownDiagramAnnotation[]) => readonly KnownDiagramAnnotation[]
): AnnotationEdit['edit'] {
  const chosen = new Set(ids);
  return (annotations) => {
    const changed = new Map(
      change(annotations.filter(({ id }) => chosen.has(id))).map((each) => [each.id, each])
    );
    return annotations.map((annotation) => changed.get(annotation.id) ?? annotation);
  };
}

/** What a verb on several marks is counted as; nothing for one, which has events of its own. */
export function onSeveral(
  action: DiagramMarksAction,
  ids: readonly string[]
): Pick<AnnotationEdit, 'several'> {
  return ids.length > 1 ? { several: { action, count: ids.length } } : {};
}

/**
 * What a node verb does to the arrow `annotationId` names, as an edit of its
 * step's list. Applied to the list as it is when it lands, so an edit made in
 * between is kept. It names its node (`context.node`), and does nothing
 * without one. The two node steppers are not edits, and are left as they are.
 */
export function nodeActionEdit(
  id: NodeEditId,
  annotationId: string,
  context: AnnotationEditContext = {}
): AnnotationEdit {
  const node = context.node ?? null;
  const onNode = (
    change: (annotation: KnownDiagramAnnotation, node: number) => KnownDiagramAnnotation | null
  ) =>
    editAnnotation(annotationId, (annotation) =>
      node === null ? annotation : change(annotation, node)
    );
  const shapes = (gesture: DiagramArrowShapeGesture) => ({ shapes: { annotationId, gesture } });
  switch (id) {
    case 'smooth-node':
    case 'corner-node':
      return {
        label: id === 'smooth-node' ? 'Make node smooth' : 'Make node corner',
        edit: onNode((annotation, at) =>
          setPathNodeType(annotation, at, id === 'smooth-node' ? 'smooth' : 'corner')
        ),
        ...shapes('node_type'),
      };
    case 'add-node': {
      // After the selected node, halfway along: before it for the tip, which has nothing after.
      return {
        label: 'Add node',
        edit: onNode((annotation, at) =>
          splitPathSegment(annotation, addNodeSegment(annotation, at), 0.5)
        ),
        // The node it adds: after the selected one, or before the tip — which then moves on one.
        ...(node !== null
          ? {
              selectPathNode:
                (context.nodes !== undefined ? Math.min(node, context.nodes - 2) : node) + 1,
            }
          : {}),
        ...shapes('add_node'),
      };
    }
    case 'delete-node':
      return {
        label: 'Delete node',
        // A two-node arrow's last node is the arrow (decision 5): it goes too.
        edit: onNode((annotation, at) => deletePathNode(annotation, at)),
        // The node before it, so Delete again goes on along the arrow.
        ...(node !== null ? { selectPathNode: Math.max(0, node - 1) } : {}),
        ...shapes('delete_node'),
      };
  }
}

/**
 * What a verb does to the annotations `ids` names, as an edit of their step's
 * list, applied as {@link nodeActionEdit}'s is. Reset takes the picture's
 * frame.
 */
export function annotationActionEdit(
  id: MarkEditId,
  ids: readonly string[],
  context: Pick<AnnotationEditContext, 'frame'> = {}
): AnnotationEdit {
  switch (id) {
    case 'flip-horizontal':
    case 'flip-vertical': {
      const axis = flipAxis(id);
      const [first] = ids;
      return {
        label: axis === 'horizontal' ? 'Flip horizontal' : 'Flip vertical',
        edit: editTogether(ids, (annotations) => flipAnnotations(annotations, axis)),
        ...(ids.length === 1 && first !== undefined
          ? { flips: { annotationId: first, axis } }
          : onSeveral('flip', ids)),
      };
    }
    case 'flip-arc':
      return {
        label: 'Flip arc',
        edit: editTogether(ids, (annotations) => annotations.map(flipAnnotationArc)),
        ...onSeveral('flip_arc', ids),
      };
    case 'reset-path':
      return {
        label: 'Reset shape',
        edit: editTogether(ids, (annotations) =>
          annotations.map((annotation) => resetPath(annotation, context.frame ?? SQUARE))
        ),
        selectPathNode: null,
        ...onSeveral('reset_shape', ids),
      };
    case 'turn-right-angle':
      // Into the next quadrant clockwise, about its corner: where a click found the wrong one.
      return {
        label: 'Turn right angle',
        edit: editTogether(ids, (annotations) => annotations.map(turnRightAngle)),
      };
    case 'delete': {
      const gone = new Set(ids);
      return {
        label: ids.length > 1 ? 'Delete annotations' : 'Delete annotation',
        edit: (annotations) => annotations.filter((annotation) => !gone.has(annotation.id)),
        select: null,
        ...onSeveral('delete', ids),
      };
    }
  }
}

/** Where a surface shows a verb ({@link AnnotationActionGroup}). */
function actionGroup(id: AnnotationActionId): AnnotationActionGroup {
  if (NODE_ACTIONS.has(id)) return 'node';
  return id === 'flip-horizontal' || id === 'flip-vertical' ? 'flip' : 'annotation';
}

/** The way a flip verb turns a mark over. */
function flipAxis(id: 'flip-horizontal' | 'flip-vertical'): FlipAxis {
  return id === 'flip-horizontal' ? 'horizontal' : 'vertical';
}

/**
 * What Delete (`edit.delete`) does in Annotate: the selected node, while
 * Edit Path has one; otherwise the selected annotations.
 */
export function deleteKeyEdit(ids: readonly string[], node: number | null): AnnotationEdit {
  const [arrow] = ids;
  return node === null || arrow === undefined
    ? annotationActionEdit('delete', ids)
    : nodeActionEdit('delete-node', arrow, { node });
}

/**
 * The verb F (`diagram.flipArc`) runs on `annotations`: Flip Arc on marks
 * whose arcs flip (`flipsArc`); on eyes, their Flip row's Horizontal — an
 * eye mirrored across, so it looks the other way and stays as upright as it
 * was (R3-9b A, as Zach's F was settled after 18c, 2026-10-08), rather than a
 * half turn, which would stand a level eye on its head; none on the rest, nor
 * on a selection of both.
 */
export function flipKeyAction(
  annotations: readonly KnownDiagramAnnotation[]
): 'flip-arc' | 'flip-horizontal' | null {
  if (annotations.length === 0) return null;
  if (annotations.every(({ kind }) => flipsArc(kind))) return 'flip-arc';
  return annotations.every(({ kind }) => kind === 'eye') ? 'flip-horizontal' : null;
}

/** Whether a flip of `annotations` changes what they draw: several, where they lie together (D7). */
function flipChanges(annotations: readonly KnownDiagramAnnotation[], axis: FlipAxis): boolean {
  const only = onlyOne(annotations);
  return only ? flipChangesMark(only, axis) : flipChangesAnnotations(annotations, axis);
}

/**
 * What F does to the selected `annotations`, as one undo step: their verb's
 * own edit ({@link flipKeyAction}), counted as that verb is; null where they
 * have none or it would change nothing — a straight arrow's, or an eye
 * looking straight up or down — so the key falls through.
 */
export function flipKeyEdit(annotations: readonly KnownDiagramAnnotation[]): AnnotationEdit | null {
  const action = flipKeyAction(annotations);
  if (action === null) return null;
  const changes =
    action === 'flip-arc'
      ? annotations.some(flipChangesArc)
      : flipChanges(annotations, flipAxis(action));
  return changes
    ? annotationActionEdit(
        action,
        annotations.map(({ id }) => id)
      )
    : null;
}

/** How far an arrow key nudges a node, in picture units: a thousandth of the frame, or a hundredth with Shift. */
export const NUDGE_STEP = { small: 0.001, large: 0.01 } as const;

/** A node moved by `delta` (an arrow key, decision 6), as one undo step. */
export function nudgePathNodeEdit(
  annotationId: string,
  node: number,
  delta: PicturePoint
): AnnotationEdit {
  return {
    label: 'Nudge node',
    edit: editAnnotation(annotationId, (annotation) => {
      const at = pathNodesOf(annotation)?.[node]?.at;
      return at ? movePathNode(annotation, node, [at[0] + delta[0], at[1] + delta[1]]) : annotation;
    }),
    shapes: { annotationId, gesture: 'nudge' },
  };
}

/** The segment Add Node cuts with `node` selected: the one after it, or before the tip — which has none after. */
function addNodeSegment(annotation: KnownDiagramAnnotation, node: number): number {
  return Math.min(node, (pathNodesOf(annotation)?.length ?? 0) - 2);
}

/**
 * The node a stepper lands on: the next or the one before, stopping at the
 * ends; from none, the first going on and the last going back.
 */
export function steppedNode(node: number | null, count: number, direction: -1 | 1): number | null {
  if (count <= 0) return null;
  if (node === null) return direction > 0 ? 0 : count - 1;
  return Math.min(count - 1, Math.max(0, node + direction));
}

/**
 * A verb's name on `annotations`: Flip arc, on a pleat arrow or equal
 * divisions, only flips — neither has an arc — and Delete, on several, says
 * how many it takes.
 */
function annotationActionLabel(
  t: TFunction,
  id: AnnotationActionId,
  annotations: readonly KnownDiagramAnnotation[]
): string {
  switch (id) {
    case 'previous-node':
      return t('panels:diagram.annotations.previousNode', 'Previous Node');
    case 'next-node':
      return t('panels:diagram.annotations.nextNode', 'Next Node');
    case 'smooth-node':
      return t('panels:diagram.annotations.smooth', 'Smooth');
    case 'corner-node':
      return t('panels:diagram.annotations.corner', 'Corner');
    case 'add-node':
      return t('panels:diagram.annotations.addNode', 'Add Node');
    case 'delete-node':
      return t('panels:diagram.annotations.deleteNode', 'Delete Node');
    case 'flip-horizontal':
      return t('panels:diagram.annotations.flipHorizontal', 'Flip Horizontal');
    case 'flip-vertical':
      return t('panels:diagram.annotations.flipVertical', 'Flip Vertical');
    case 'flip-arc':
      return annotations.some(({ kind }) => kind === 'pleat-arrow' || kind === 'divisions')
        ? t('panels:diagram.annotations.flip', 'Flip')
        : t('tools:diagram.flipArc', 'Flip Arc');
    case 'reset-path':
      return t('panels:diagram.annotations.resetShape', 'Reset Shape');
    case 'turn-right-angle':
      return t('panels:diagram.annotations.turnRightAngle', 'Turn 90°');
    case 'delete':
      return annotations.length > 1
        ? t('panels:diagram.layers.deleteMarks', {
            count: annotations.length,
            defaultValue_one: 'Delete {{count}} Mark',
            defaultValue_other: 'Delete {{count}} Marks',
          })
        : t('panels:diagram.annotations.delete', 'Delete');
  }
}

/**
 * The verbs `annotations` offer, in order, each enabled only on a step that
 * can change — the node steppers excepted, which change nothing. A node verb
 * needs a node selected, and Smooth and Corner one with a type to set
 * (`hasNodeType`): not an end, which has one handle, nor a fold-and-unfold
 * arrow's tip. Add Node needs room in its half of the arrow, and Delete Node
 * a node it may take out. Reset needs a path to undo. A verb on several is
 * enabled where it changes one of them.
 */
export function buildAnnotationActions(
  annotations: readonly KnownDiagramAnnotation[],
  state: AnnotationActionState,
  deps: AnnotationActionDeps
): AnnotationAction[] {
  const [annotation] = annotations;
  if (!annotation) return [];
  const ids = annotations.map(({ id }) => id);
  const nodes = pathNodesOf(annotation);
  const count = nodes?.length ?? 0;
  const node = annotations.length === 1 ? (state.node ?? null) : null;
  const typed = node !== null && hasNodeType(annotation, node);
  const context: AnnotationEditContext = { node, nodes: count, frame: state.frame };
  return ANNOTATION_ACTION_ORDER.filter((id) => offersAnnotationAction(id, annotations, state)).map(
    (id) => {
      const shortcutId = annotationActionShortcut(id, node, annotations);
      const base = {
        id,
        group: actionGroup(id),
        label: annotationActionLabel(deps.t, id, annotations),
        ...(shortcutId ? { shortcutId } : {}),
      };
      switch (id) {
        case 'previous-node':
        case 'next-node': {
          const direction = id === 'next-node' ? 1 : -1;
          const target = steppedNode(node, count, direction);
          return {
            ...base,
            disabled: target === null || target === node || !deps.selectNode,
            run: () => deps.selectNode?.(target),
          };
        }
        case 'smooth-node':
        case 'corner-node': {
          const corner = typed && nodes![node!]!.type === 'corner';
          return {
            ...base,
            disabled: !state.editable || !typed,
            active: typed && (id === 'corner-node' ? corner : !corner),
            run: () => deps.apply(nodeActionEdit(id, annotation.id, context)),
          };
        }
        case 'add-node':
        case 'delete-node':
          return {
            ...base,
            // A half holds no more than its most nodes, and a fold-and-unfold arrow keeps its tip and a return.
            disabled:
              !state.editable ||
              node === null ||
              !(id === 'add-node'
                ? canSplitPathSegment(annotation, addNodeSegment(annotation, node))
                : canDeletePathNode(annotation, node)),
            run: () => deps.apply(nodeActionEdit(id, annotation.id, context)),
          };
        case 'reset-path':
          return {
            ...base,
            // A loop whose ends meet has no arc to go back to.
            disabled: !state.editable || !annotations.some(canResetPath),
            run: () => deps.apply(annotationActionEdit(id, ids, context)),
          };
        case 'flip-horizontal':
        case 'flip-vertical':
          return {
            ...base,
            // A line flipped along itself turns over onto itself, and a mirrored pair onto each other: offered, and held.
            disabled: !state.editable || !flipChanges(annotations, flipAxis(id)),
            run: () => deps.apply(annotationActionEdit(id, ids, context)),
          };
        case 'flip-arc':
          return {
            ...base,
            // A straight arrow mirrors onto itself: offered, as on any arrow that flips, and held.
            disabled: !state.editable || !annotations.some(flipChangesArc),
            run: () => deps.apply(annotationActionEdit(id, ids, context)),
          };
        case 'turn-right-angle':
        case 'delete':
          return {
            ...base,
            disabled: !state.editable,
            run: () => deps.apply(annotationActionEdit(id, ids, context)),
          };
      }
    }
  );
}
