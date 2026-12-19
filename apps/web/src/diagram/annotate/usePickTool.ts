import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { trackDiagramAnnotationAdded } from '../../analytics';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  randomDiagramId,
  type DiagramAsset,
  type DiagramStep,
  type DiagramStyle,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import {
  bisectorPick,
  bisectorPreview,
  bisectorStep,
  bisectorUnpick,
  NO_PICKS,
  type Bisected,
  type BisectorPicks,
  type BisectorPress,
  type PickedLine,
} from './angleBisector';
import { stepReach } from '../zoom/zoomModel';
import { ANGLE_BISECTOR, isPickTool, LINE_TOOL, type AnnotateTool } from './annotateTools';
import { placeOnGuide, placePoint, snapOutcome, type SnapContext } from './annotateSnap';
import { annotationEventDetail } from './annotationEventKind';
import {
  angleMarkAt,
  cleanAnnotation,
  isDegenerate,
  MIN_ANNOTATION_LENGTH,
  withColor,
  withShadeCorners,
  type PicturePoint,
} from './annotationModel';
import {
  axiomGuide,
  axiomPick,
  axiomStep,
  axiomUnpick,
  axiomWants,
  axiomWould,
  isAxiomLineMode,
  NO_AXIOM_PICKS,
  withFirstEnd,
  type AxiomInput,
  type AxiomLineMode,
  type AxiomPicks,
  type PlacedEnd,
} from './axiomLine';
import { foldedPaperOf } from './foldedPaper';
import type { DiagramLineMode } from './lineMode';
import { lineKindOf, type DiagramLineType } from './lineTypes';
import { setPickProgress, type AngleMarkStep, type PickProgress } from './pickProgress';
import { nearestLine } from './nearestLine';
import { guideAcross, type DrawnGuide, type GuideLine } from './pictureGeometry';
import type { SnapTarget } from './pictureSnap';
import { closesShade, shadePress, shadePreview, shadeStep, shadeUnpick } from './shadePicks';

/**
 * What the next pick takes: a point; a line; either, the point first (the
 * first pick, which decides the way); or either, the line first (where the
 * bisector ends).
 */
type PickWants = 'point' | 'line' | 'point-first' | 'line-first';

function pickWants(tool: AnnotateTool, picks: BisectorPicks): PickWants {
  if (tool !== ANGLE_BISECTOR) return 'point';
  switch (picks.kind) {
    case 'points':
      return picks.points.length === 0
        ? 'point-first'
        : picks.points.length < 3
          ? 'point'
          : 'line-first';
    case 'lines':
      return picks.lines.length < 2 ? 'line' : 'line-first';
    case 'parallel':
      return 'line-first';
  }
}

function sameLine(a: PickedLine | null, b: PickedLine | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.a[0] === b.a[0] && a.a[1] === b.a[1] && a.b[0] === b.b[0] && a.b[1] === b.b[1];
}

function sameGuide(a: GuideLine | null, b: GuideLine | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.at[0] === b.at[0] &&
    a.at[1] === b.at[1] &&
    a.along[0] === b.along[0] &&
    a.along[1] === b.along[1]
  );
}

/** The line an axiom's picks located, as the picture draws it, the axiom, and the line's first end once a click has put one down. */
export interface StandingGuide {
  guide: DrawnGuide;
  mode: AxiomLineMode;
  end: PlacedEnd | null;
}

/** What the canvas shows of a sequence in progress, over the marks. */
export interface PickPreview {
  /** The points picked so far. */
  points: readonly PicturePoint[];
  /** The lines picked, and the one under the pointer that a press would pick. */
  lines: readonly PickedLine[];
  hovered: PickedLine | null;
  /**
   * A press takes the hovered line outright — Equal Divisions divides it —
   * rather than picking it toward more: shown firmly, as what a click does.
   */
  hoverTakes?: boolean;
  /**
   * The line the ends are aimed along, as the picture draws it, out to the
   * step's reach: the midline between two parallel lines, or the line an
   * axiom's picks locate on the folded paper — the one a press would make,
   * while the pointer looks for the last of them.
   */
  guide: DrawnGuide | null;
  /**
   * A shade's edges: through the corners laid and on to where a press would
   * lay the next, or round them, closed, where it would close the shade.
   */
  outline?: { points: readonly PicturePoint[]; closed: boolean } | null;
}

const NO_PREVIEW: PickPreview = { points: [], lines: [], hovered: null, guide: null };

/** A shade laid on `corners`, in `color` — null for Auto. */
function shadeOn(
  id: string,
  corners: readonly PicturePoint[],
  color: string | null
): KnownDiagramAnnotation {
  const first = corners[0]!;
  return withColor(
    withShadeCorners(
      { id, kind: 'shade', from: [first[0], first[1]], to: [first[0], first[1]] },
      corners
    ),
    color
  );
}

/**
 * Annotate's pick tools (15b): the Angle Bisector — Edit's, on the picture
 * (`angleBisector.ts`) — the equal-angle mark put down on its own, three
 * points: an arm, the vertex, the other arm, and the Shade, a point at each
 * corner of the area it tones (`shadePicks.ts`). Each press is a pick: a
 * point, snapped as a circle's centre is (⌘ puts it down freely), or a line of
 * the picture or one drawn on it under the press. The canvas hands a press
 * here while one of them is in hand; this keeps the picks, shows them and
 * what the next press would draw, takes the last back for Escape, and puts
 * the annotations down — the bisector's line, in the rail's line type, and
 * its mark; the shade, in the tool hint’s Shade Color — as one undo step.
 *
 * It holds the Line tool's axiom picks too (`lineMode`; implementation-plans/
 * annotate-axiom-line-mode.md, annotate-axiom-3-4-line-modes.md): the
 * axiom's points, each snapped as the bisector's points are, and its lines,
 * picked as the bisector's are, and then the line they locate. Its ends are
 * the canvas's to put down, as any line's are, along it ({@link standing});
 * a click there puts the first down here ({@link arm}).
 */
export function usePickTool({
  step,
  assets,
  style,
  tool,
  lineMode,
  lineType,
  lineColor,
  shadeColor,
  readOnly,
  snapContext,
  showSnap,
  reach,
}: {
  step: DiagramStep;
  assets: Readonly<Record<string, DiagramAsset>>;
  style: DiagramStyle;
  tool: AnnotateTool;
  /** How the Line tool locates its line: drawn freely, or by an axiom's picks. */
  lineMode: DiagramLineMode;
  lineType: DiagramLineType;
  /** The colour a solid line is drawn in (17a); null for the style's ink. */
  lineColor: string | null;
  /** The colour a shade is laid in; null for Auto. */
  shadeColor: string | null;
  readOnly: boolean;
  snapContext: () => SnapContext;
  showSnap: (targets: readonly (SnapTarget | null)[]) => void;
  /** How near a press must be to a line to pick it, in picture units, at the zoom now. */
  reach: () => number;
}) {
  const picks = useRef<BisectorPicks>(NO_PICKS);
  /** A shade's corners laid so far, in the order they were laid. */
  const corners = useRef<readonly PicturePoint[]>([]);
  /** The Line tool's axiom picks, while it locates its line that way. */
  const located = useRef<AxiomPicks>(NO_AXIOM_PICKS);
  /** Whether the vertex — or the mark's vertex, or any corner of a shade — snapped, for the event that counts it. */
  const snapped = useRef<{ vertex: boolean; free: boolean }>({ vertex: false, free: false });
  /** The line the ends are aimed along as the picks stand, as the picture draws it; null for none. */
  const standingGuide = useRef<DrawnGuide | null>(null);
  /** The line the pointer would make as the last pick, and how it is drawn: worked once per line. */
  const wouldLand = useRef<{ line: GuideLine; drawn: DrawnGuide } | null>(null);
  const [preview, setPreview] = useState<PickPreview>(NO_PREVIEW);
  const [drafts, setDrafts] = useState<readonly KnownDiagramAnnotation[]>([]);
  /** The axiom the Line tool locates its line by; null for a free line, and any other tool. */
  const axiom: AxiomLineMode | null =
    tool === LINE_TOOL && isAxiomLineMode(lineMode) ? lineMode : null;
  const active = isPickTool(tool) || axiom !== null;
  // Read from the step's picture alone, so a mark added mid-pick keeps the picks.
  const { picture, source, zoom } = step;
  /** The folded paper under the step's picture: where an axiom's picks lie, and where its line is drawn. */
  const paper = useMemo(() => foldedPaperOf({ picture, source, zoom }), [picture, source, zoom]);
  /** Where the step's marks may lie: as far as a guide is drawn. */
  const markReach = useMemo(() => stepReach({ zoom, picture }), [zoom, picture]);

  const say = useCallback(
    (refusal: PickProgress['refusal'] = null) => {
      if (axiom) {
        setPickProgress({ step: axiomStep(axiom, located.current), refusal });
        return;
      }
      if (!isPickTool(tool)) {
        setPickProgress(null);
        return;
      }
      if (tool === 'shade') {
        setPickProgress({ step: shadeStep(corners.current), refusal });
        return;
      }
      const current = picks.current;
      const step =
        tool === ANGLE_BISECTOR
          ? bisectorStep(current)
          : ((['arm', 'mark-vertex', 'other-arm'] as const)[
              current.kind === 'points' ? Math.min(current.points.length, 2) : 0
            ] as AngleMarkStep);
      setPickProgress({ step, refusal });
    },
    [tool, axiom]
  );

  /** Show the picks as they are, and nothing under the pointer yet: the line they locate drawn once for them. */
  const showPicks = useCallback(() => {
    if (tool === 'shade') {
      const laid = corners.current;
      standingGuide.current = null;
      setPreview({
        ...NO_PREVIEW,
        points: laid,
        outline: laid.length > 1 ? { points: laid, closed: false } : null,
      });
      setDrafts([]);
      return;
    }
    const current = picks.current;
    const inputs = located.current;
    const line = axiom
      ? axiomGuide(axiom, inputs)
      : current.kind === 'parallel'
        ? current.midline
        : null;
    // An axiom's line is the folded paper's, drawn where the picture draws it; the midline is the picture's own.
    standingGuide.current = !line
      ? null
      : axiom
        ? paper.drawnLine(line, markReach)
        : guideAcross(line, markReach);
    setPreview(
      axiom
        ? {
            // The points and lines where they were picked, and the line's first end once a click has put it down.
            points: [
              ...inputs.inputs.flatMap((input) => (input.kind === 'point' ? [input.at] : [])),
              ...(inputs.end ? [inputs.end.at] : []),
            ],
            lines: inputs.inputs.flatMap((input) => (input.kind === 'line' ? [input.drawn] : [])),
            hovered: null,
            guide: standingGuide.current,
          }
        : {
            points: current.kind === 'points' ? current.points : [],
            lines: current.kind === 'points' ? [] : current.lines,
            hovered: null,
            guide: standingGuide.current,
          }
    );
    setDrafts([]);
  }, [tool, axiom, paper, markReach]);

  const reset = useCallback(() => {
    picks.current = NO_PICKS;
    located.current = NO_AXIOM_PICKS;
    corners.current = [];
    snapped.current = { vertex: false, free: false };
    showPicks();
    say();
  }, [showPicks, say]);

  // Another tool or way of locating a line, another step: the picks are dropped.
  useEffect(() => {
    reset();
    return () => setPickProgress(null);
  }, [reset, step.id]);

  /** The line of the picture, or drawn on it, nearest a press within reach; null for none (`nearestLine`). */
  const lineAt = useCallback(
    (at: PicturePoint): PickedLine | null => nearestLine(step, assets, style, at, reach()),
    [step, assets, style, reach]
  );

  /**
   * What a press at `at` offers an axiom's next pick (`wants`): the line under
   * it — none on no line, which picks nothing — or the point it snaps to (⌘
   * puts it down where it is), each where it lies on the folded paper; and the
   * point's snap target, and the line, to show.
   */
  const axiomInputAt = useCallback(
    (
      wants: 'point' | 'line',
      at: PicturePoint,
      free: boolean
    ): { input: AxiomInput | null; target: SnapTarget | null; line: PickedLine | null } => {
      if (wants === 'line') {
        const line = lineAt(at);
        return {
          input: line && { kind: 'line', drawn: line, paper: paper.paperLine(line, at) },
          target: null,
          line,
        };
      }
      const placed = placePoint(snapContext(), at, { free });
      return {
        input: { kind: 'point', at: placed.at, paper: paper.paperPoint(placed.at) },
        target: placed.target,
        line: null,
      };
    },
    [lineAt, paper, snapContext]
  );

  /**
   * What a press at `at` offers the pick it is for (`wants`): a point — the
   * one it snaps to — a line under it, or either, the point first where both
   * would do (the first pick, as Edit takes it) or the line first (where the
   * bisector ends, as Edit's runs to a line). Held ⌘ (Ctrl), it is a point
   * where it is, snapped to nothing and on no line.
   */
  const pressAt = useCallback(
    (at: PicturePoint, free: boolean): { press: BisectorPress; target: SnapTarget | null } => {
      const wants = pickWants(tool, picks.current);
      if (free) return { press: { point: null, line: null, at }, target: null };
      const line = wants === 'line' || wants === 'line-first' ? lineAt(at) : null;
      if (wants === 'line' || (wants === 'line-first' && line))
        return { press: { point: null, line, at }, target: null };
      const placed = placePoint(snapContext(), at, { free });
      const under = !placed.target && wants === 'point-first' ? lineAt(at) : null;
      return {
        press: { point: placed.target ? placed.at : null, line: under, at: placed.at },
        target: placed.target,
      };
    },
    [tool, snapContext, lineAt]
  );

  /** The annotations a finished sequence puts down: the bisector's line and its mark, or the mark alone. */
  const finish = useCallback(
    (
      drawn: Bisected | null,
      mark: { vertex: PicturePoint; arms: readonly [PicturePoint, PicturePoint] } | null
    ) => {
      const store = useWorkspaceStore.getState();
      const made: KnownDiagramAnnotation[] = [];
      if (drawn) {
        const line = cleanAnnotation(
          withColor(
            { id: randomDiagramId('annotation'), kind: lineKindOf(lineType), ...drawn.line },
            lineColor
          )
        );
        if (!isDegenerate(line, MIN_ANNOTATION_LENGTH)) made.push(line);
      }
      const angle = drawn ? drawn.angle : mark;
      const placed = angle ? angleMarkAt(angle.vertex, angle.arms[0], angle.arms[1]) : null;
      if (placed && (made.length > 0 || !drawn)) {
        made.push(
          cleanAnnotation({ id: randomDiagramId('annotation'), kind: 'angle-mark', ...placed })
        );
      }
      if (made.length === 0) return;
      const added = store.editDiagramAnnotations(
        step.id,
        drawn ? 'Bisect angle' : 'Add annotation',
        (list) => [...list, ...made],
        {
          select: made[0]!.id,
          loadId: store.diagramLoadId,
        }
      );
      if (!added) return;
      const { vertex, free } = snapped.current;
      const snap =
        drawn && picks.current.kind !== 'points'
          ? 'none'
          : snapOutcome('angle-mark', { enabled: snapContext().enabled, free, snapped: vertex });
      trackDiagramAnnotationAdded(drawn ? 'angle_bisector' : 'angle_mark', snap);
    },
    [lineType, lineColor, step.id, snapContext]
  );

  /** A shade laid on `laid`, the corners a sequence closed, as one undo step. */
  const finishShade = useCallback(
    (laid: readonly PicturePoint[]) => {
      const store = useWorkspaceStore.getState();
      const shade = cleanAnnotation(shadeOn(randomDiagramId('annotation'), laid, shadeColor));
      if (isDegenerate(shade, MIN_ANNOTATION_LENGTH)) return;
      const added = store.editDiagramAnnotations(
        step.id,
        'Add annotation',
        (list) => [...list, shade],
        { select: shade.id, loadId: store.diagramLoadId }
      );
      if (!added) return;
      const { vertex, free } = snapped.current;
      trackDiagramAnnotationAdded(
        'shade',
        snapOutcome('shade', { enabled: snapContext().enabled, free, snapped: vertex }),
        annotationEventDetail(shade)
      );
    },
    [shadeColor, step.id, snapContext]
  );

  /**
   * Where a press or the pointer at `at` lays a shade's next corner: on the
   * first corner, as is, where it closes the shade ({@link closesShade}) —
   * a ring round it says so — else where it snaps, or where it is with ⌘.
   */
  const shadeCornerAt = useCallback(
    (at: PicturePoint, free: boolean) => {
      const laid = corners.current;
      if (closesShade(laid, at, reach())) {
        const first = laid[0]!;
        return { at: first, target: { at: first, kind: 'annotation' } as SnapTarget, closes: true };
      }
      return { ...placePoint(snapContext(), at, { free }), closes: false };
    },
    [reach, snapContext]
  );

  /** A press with the Shade in hand: another corner, or the shade laid. `presses`, a double press's second. */
  const pressShade = useCallback(
    (at: PicturePoint, free: boolean, presses: number) => {
      const laid = corners.current;
      const placed = shadeCornerAt(at, free);
      const result = shadePress(laid, placed.at, { closes: placed.closes, double: presses >= 2 });
      if (result.kind === 'done') {
        corners.current = [];
        finishShade(result.corners);
        snapped.current = { vertex: false, free: false };
      } else {
        if (result.corners.length > laid.length) {
          // A corner laid: whether any snapped, or any was put down freely, for the event.
          snapped.current = {
            vertex: snapped.current.vertex || (placed.target !== null && !placed.closes),
            free: snapped.current.free || free,
          };
        }
        corners.current = result.corners;
      }
      showPicks();
      say(result.kind === 'refused' ? result.refusal : null);
      showSnap(result.kind === 'corner' ? [placed.target] : []);
    },
    [shadeCornerAt, finishShade, showPicks, say, showSnap]
  );

  /**
   * A press: the next pick, and — the last — what it draws. Whether it was
   * taken: not once an axiom's picks have located its line, whose ends the
   * canvas puts down along it. `presses`, a double press's second.
   */
  const press = useCallback(
    (at: PicturePoint, free: boolean, presses = 1): boolean => {
      if (readOnly) return false;
      if (axiom) {
        const before = located.current;
        const wants = axiomWants(axiom, before);
        if (wants === 'end') return false;
        const { input, target } = axiomInputAt(wants, at, free);
        // A line wanted and none under the press picks nothing, as the Angle Bisector's second line.
        const result = input ? axiomPick(axiom, before, input) : { picks: before };
        located.current = result.picks;
        showPicks();
        say(result.refused ?? null);
        showSnap(result.refused ? [] : [target]);
        return true;
      }
      if (!isPickTool(tool)) return false;
      if (tool === 'shade') {
        pressShade(at, free, presses);
        return true;
      }
      const { press: offered, target } = pressAt(at, free);
      const before = picks.current;
      // The vertex is the second point picked: its snap is what the event counts.
      if (before.kind === 'points' && before.points.length === 1)
        snapped.current = { vertex: target !== null, free };
      if (tool === 'angle-mark') {
        const points =
          before.kind === 'points'
            ? [...before.points, offered.point ?? offered.at]
            : [offered.point ?? offered.at];
        if (points.length < 3) {
          picks.current = { kind: 'points', points };
        } else {
          picks.current = NO_PICKS;
          const [arm, vertex, other] = points as [PicturePoint, PicturePoint, PicturePoint];
          const placed = angleMarkAt(vertex, arm, other);
          if (placed) finish(null, { vertex, arms: [arm, other] });
          showPicks();
          say(placed ? null : 'no-angle');
          showSnap([]);
          return true;
        }
        showPicks();
        say();
        showSnap([target]);
        return true;
      }
      const result = bisectorPick(before, offered);
      if (result.drawn) {
        // Counted from the picks it was drawn from, before they are dropped.
        finish(result.drawn, null);
      }
      picks.current = result.picks;
      showPicks();
      say(result.refused ?? null);
      showSnap(result.drawn || result.refused ? [] : [target]);
      return true;
    },
    [tool, axiom, readOnly, axiomInputAt, pressAt, pressShade, finish, showPicks, say, showSnap]
  );

  /**
   * The pointer over an axiom's pick: the line a press would pick, or where it
   * would put a point down, and — over the last pick — the line it would
   * locate there; once the line stands, where an end would go on it, and —
   * the first end down — the line from there to it.
   */
  const hoverLocating = useCallback(
    (mode: AxiomLineMode, at: PicturePoint, free: boolean) => {
      const current = located.current;
      const guide = standingGuide.current;
      const wants = axiomWants(mode, current);
      if (wants === 'end') {
        if (!guide) return;
        const placed = placeOnGuide(snapContext(), guide, at, { free });
        showSnap([placed.target]);
        const { end } = current;
        setDrafts(
          end
            ? [
                withColor(
                  {
                    id: 'annotation-pick-line',
                    kind: lineKindOf(lineType),
                    from: end.at,
                    to: placed.at,
                  },
                  lineColor
                ),
              ]
            : []
        );
        return;
      }
      const { input, target, line: under } = axiomInputAt(wants, at, free);
      showSnap([target]);
      const line = input ? axiomWould(mode, current, input) : null;
      if (!line) wouldLand.current = null;
      else if (!sameGuide(wouldLand.current?.line ?? null, line))
        wouldLand.current = { line, drawn: paper.drawnLine(line, markReach) };
      const would = wouldLand.current?.drawn ?? null;
      setPreview((shown) =>
        shown.guide === would && sameLine(shown.hovered, under)
          ? shown
          : { ...shown, guide: would, hovered: under }
      );
    },
    [paper, markReach, axiomInputAt, snapContext, showSnap, lineType, lineColor]
  );

  /** The pointer over the stage: what a press there would pick, and what it would draw. */
  const hover = useCallback(
    (at: PicturePoint | null, free: boolean) => {
      if (tool === 'shade' && !readOnly) {
        // The shade a press would lay, or grow to, in its colour, and its edges to the pointer.
        const laid = corners.current;
        const placed = at === null ? null : shadeCornerAt(at, free);
        showSnap([placed?.target ?? null]);
        const shown = shadePreview(laid, placed?.at ?? null, placed?.closes ?? false);
        setDrafts(shown ? [shadeOn('annotation-pick-shade', shown, shadeColor)] : []);
        const edges = !placed || placed.closes ? laid : [...laid, placed.at];
        setPreview({
          ...NO_PREVIEW,
          points: laid,
          outline: edges.length > 1 ? { points: edges, closed: placed?.closes ?? false } : null,
        });
        return;
      }
      if (!active || readOnly || at === null) {
        const guide = standingGuide.current;
        setPreview((current) =>
          current.hovered || current.guide !== guide
            ? { ...current, hovered: null, guide }
            : current
        );
        setDrafts((current) => (current.length === 0 ? current : []));
        return;
      }
      if (axiom) {
        hoverLocating(axiom, at, free);
        return;
      }
      const { press: offered, target } = pressAt(at, free);
      showSnap([target]);
      setPreview((current) =>
        sameLine(current.hovered, offered.line) ? current : { ...current, hovered: offered.line }
      );
      if (tool !== ANGLE_BISECTOR) return;
      const drawn = bisectorPreview(picks.current, offered);
      if (!drawn) {
        setDrafts((current) => (current.length === 0 ? current : []));
        return;
      }
      const line = withColor(
        { id: 'annotation-pick-line', kind: lineKindOf(lineType), ...drawn.line },
        lineColor
      );
      const placed = drawn.angle
        ? angleMarkAt(drawn.angle.vertex, drawn.angle.arms[0], drawn.angle.arms[1])
        : null;
      setDrafts(
        placed ? [line, { id: 'annotation-pick-mark', kind: 'angle-mark', ...placed }] : [line]
      );
    },
    [
      tool,
      active,
      axiom,
      readOnly,
      hoverLocating,
      pressAt,
      showSnap,
      lineType,
      lineColor,
      shadeColor,
      shadeCornerAt,
    ]
  );

  /** Escape: the last pick taken back — an axiom line's first end among them. Whether there was one. */
  const unpick = useCallback((): boolean => {
    if (axiom) {
      const back = axiomUnpick(located.current);
      if (back === null) return false;
      located.current = back;
    } else if (tool === 'shade') {
      const fewer = shadeUnpick(corners.current);
      if (fewer === null) return false;
      corners.current = fewer;
      if (fewer.length === 0) snapped.current = { vertex: false, free: false };
    } else {
      if (!isPickTool(tool)) return false;
      const back = bisectorUnpick(picks.current);
      if (back === null) return false;
      picks.current = back;
    }
    showPicks();
    say();
    showSnap([]);
    return true;
  }, [tool, axiom, showPicks, say, showSnap]);

  /**
   * The line an axiom's picks located, as the picture draws it, for the
   * canvas to put a line's ends down along, and its first end if a click has
   * put one down; null before every input is picked, and for anything else in
   * hand. Read on the press.
   */
  const standing = useCallback((): StandingGuide | null => {
    if (!axiom || readOnly) return null;
    const guide = axiomGuide(axiom, located.current) ? standingGuide.current : null;
    return guide ? { guide, mode: axiom, end: located.current.end } : null;
  }, [axiom, readOnly]);

  /** A click put the line's first end down along it: the line follows the pointer from there until the other. */
  const arm = useCallback(
    (end: PlacedEnd) => {
      if (!axiom) return;
      located.current = withFirstEnd(axiom, located.current, end);
      showPicks();
      say();
    },
    [axiom, showPicks, say]
  );

  return useMemo(
    () => ({ active, press, hover, unpick, standing, arm, reset, preview, drafts }),
    [active, press, hover, unpick, standing, arm, reset, preview, drafts]
  );
}
