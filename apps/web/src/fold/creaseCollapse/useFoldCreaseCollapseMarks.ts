import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildCpDiagnosticMarkers,
  buildCpDiagnosticWedges,
  type CpDiagnosticMarkerTone,
} from '../../cp-workspace/diagnostics/geometry';
import type { MarkerGeometry, Rgba, WedgeGeometry } from '../../cp-workspace/renderer/types';
import type { Point } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  foldHoverLitStrokes,
  foldPickedDot,
  type FoldOverlayDot,
  type FoldOverlayMarks,
  type FoldOverlayRegions,
  type FoldOverlayStroke,
} from '../canvas/foldPaneOverlays';
import type { FoldPendingCreases } from '../canvas/foldPaneScenes';
import { sheetToScene, type FoldHit, type FoldPaneId } from '../canvas/foldPicking';
import type { FoldInstructionLine } from '../canvas/foldCreasePatternLines';
import type { FoldPlacedRegionTint } from '../canvas/placed/foldPlacedOverlays';
import type { FoldCanvasInks } from '../canvas/useFoldCanvasInks';
import {
  FOLD_INSTRUCTION_WIDTH_MUL,
  foldFoldedInstructionWidthMul,
} from '../canvas/useFoldCreasePatternStrokes';
import type { FoldCollapseTo, SheetPoint } from '../document/foldSequenceDocument';
import type { FoldCollapseFinding } from '../engine/foldEngineIoWire';
import type { FoldLetter, FoldScene } from '../engine/foldEngineWire';
import { toPoint } from '../canvas/foldCanvasGeometry';
import type { FoldCollapseMode, FoldCollapseStart } from './creaseCollapseHistory';
import { collapseEndOf, collapseLineFrom, collapseLitOn } from './creaseCollapseInput';
import type { FoldCollapseDrawn } from './creaseCollapseNewCrease';
import { collapseStretchImages } from './creaseCollapseNewCrease';
import type { FoldCollapsePieceIndex } from './creaseCollapsePieces';
import { piecesOfPick } from './creaseCollapsePicks';
import { collapseLitPlaced } from './creaseCollapsePlaced';
import { FOLD_COLLAPSE_FLAT, SAME, type FoldCollapseNewLine } from './creaseCollapseStretches';
import { useFoldCreaseCollapseHold } from './useFoldCreaseCollapseHold';
import type { FoldCreaseCollapseTool } from './useFoldCreaseCollapseTool';

const OTHER: Readonly<Record<FoldLetter, FoldLetter>> = { mountain: 'valley', valley: 'mountain' };

/** No line drawn: one array, so the marks drawn from it stay the same between renders. */
const NO_LINES: readonly FoldCollapseNewLine[] = [];

/**
 * Collapse in hand with nothing set yet: no lines, but Collapse's all the
 * same, so the crease pattern draws the step's own creases as what they are
 * rather than as an instruction that reads as creases set
 * (`useFoldCanvasPaint`). One object, so the panes keep their pictures.
 */
const NOTHING_SET: FoldPendingCreases = { folded: [], creasePattern: [], overLanded: true };

/** CSS px: the dot on a point a refusal names that no vertex marks. */
const MARKED_RADIUS = 6;

/** A crease set behind paper the viewer sees: its ink this much as strong, and this much as wide. */
const HIDDEN_ALPHA = 0.4;
const HIDDEN_WIDTH = 0.6;

/**
 * Where the pointer is, as Collapse's marks read it: where a new line's end
 * would go, on the pane its start is on; or, with Crease through all layers
 * on, the piece a click would set and the pieces lying on it.
 */
export type FoldCollapseAim =
  | { kind: 'end'; pane: FoldPaneId; at: Point }
  | {
      kind: 'piece';
      pane: FoldPaneId;
      piece: number;
      lying: readonly { piece: number; flip: boolean }[];
    };

/** Edit's foldability markers on one pane, in its frame, for its renderer's diagnostic channels. */
export interface FoldCollapseDiagnosticMarks {
  markers: MarkerGeometry;
  /** Big-little-big wedges under them: the crease pattern's alone (plan D3). */
  wedges: WedgeGeometry | null;
}

export interface FoldCreaseCollapseMarks {
  /**
   * The creases set and new lines drawn on the crease pattern, as its
   * instruction in Edit's colours: none yet, but not null, the whole time
   * Collapse is in hand.
   */
  pending: FoldPendingCreases | null;
  /**
   * On each pane: the creases set and lines drawn, in Edit's colours (the
   * crease pattern draws them as its instruction); where they do not fold;
   * a new line's start, the line being drawn from it, and on the other pane
   * what it will crease; what a click through all layers sets; and the face
   * held still, once it lands (`useFoldCreaseCollapseHold`).
   */
  folded: FoldOverlayMarks | null;
  creasePattern: FoldOverlayMarks | null;
  /**
   * While the Hold still pin is pressed, the paper a click holds still, piece
   * by piece, on each pane; on a 3D preview the crease pattern's alone.
   */
  regions: Readonly<Partial<Record<FoldPaneId, FoldOverlayRegions>>> | null;
  /** The same on a 3D preview's model, for the 3D pane's tool fills (`useFoldPlacedOverlays`); null on flat paper. */
  placedRegions: FoldPlacedRegionTint | null;
  /** The vertices a refusal marks, as Edit's foldability check draws them, on each pane; null for none. */
  diagnostics: Readonly<Record<FoldPaneId, FoldCollapseDiagnosticMarks>> | null;
  /** The pointer on each pane (null: off it), for what the other pane previews. */
  onFoldedHover: (hit: FoldHit | null) => void;
  onCreaseHover: (hit: FoldHit | null) => void;
}

const faint = ([r, g, b, a]: Rgba): Rgba => [r, g, b, a * HIDDEN_ALPHA];

/** The letter a line has folded, or remembers flat. */
const letterOf = (to: FoldCollapseTo, letter: FoldLetter): FoldLetter =>
  to === 'open' ? letter : to;

/** Where the pointer is, as the marks read it, for the tool as it stands (see {@link FoldCollapseAim}). */
export function collapseAimOf(
  hit: FoldHit | null,
  tool: {
    mode: FoldCollapseMode;
    start: FoldCollapseStart | null;
    throughAll: boolean;
  }
): FoldCollapseAim | null {
  if (!hit) return null;
  if (tool.mode === 'new') {
    const at = tool.start?.pane === hit.pane ? collapseEndOf(hit) : null;
    return at ? { kind: 'end', pane: hit.pane, at } : null;
  }
  if (!tool.throughAll || !hit.collapse) return null;
  return {
    kind: 'piece',
    pane: hit.pane,
    piece: hit.collapse.piece,
    lying: hit.collapse.lying ?? [],
  };
}

function sameAim(p: FoldCollapseAim | null, q: FoldCollapseAim | null): boolean {
  if (p === q) return true;
  if (!p || !q || p.kind !== q.kind || p.pane !== q.pane) return false;
  if (p.kind === 'end' && q.kind === 'end') return p.at.x === q.at.x && p.at.y === q.at.y;
  if (p.kind === 'piece' && q.kind === 'piece')
    return (
      p.piece === q.piece &&
      p.lying.length === q.lying.length &&
      p.lying.every((one, k) => one.piece === q.lying[k]?.piece && one.flip === q.lying[k]?.flip)
    );
  return false;
}

/** Strokes on the folded pane, each with its place in the drawing order. */
type Ranked = { stroke: FoldOverlayStroke; rank: number }[];

/**
 * A line on the sheet drawn through one face of the folded pane, as Edit
 * draws a crease: by the letter the viewer sees there, behind paper faint
 * and narrower; behind paper first, then flat lines under the folds, a
 * mountain over a valley where they cross.
 */
function throughFace(
  into: Ranked,
  inks: FoldCanvasInks,
  width: number,
  image: { scene: readonly [Point, Point]; visible: boolean; frontUp: boolean },
  to: FoldCollapseTo,
  letter: FoldLetter
): void {
  const open = to === 'open';
  const seen = image.frontUp ? letter : OTHER[letter];
  const ink = open ? inks.creases.open : inks.creases[seen];
  into.push({
    stroke: {
      a: image.scene[0],
      b: image.scene[1],
      color: image.visible ? ink : faint(ink),
      widthMul: image.visible ? width : width * HIDDEN_WIDTH,
    },
    rank: (image.visible ? 3 : 0) + (open ? 0 : seen === 'valley' ? 1 : 2),
  });
}

/** Every image of a piece on the folded pane, by `to` and `letter` from the sheet's front. */
function pieceThroughFaces(
  into: Ranked,
  index: FoldCollapsePieceIndex,
  inks: FoldCanvasInks,
  width: number,
  piece: number,
  to: FoldCollapseTo,
  letter: FoldLetter
): void {
  for (const n of index.imagesOf[piece] ?? []) {
    const image = index.images[n];
    if (image) throughFace(into, inks, width, image, to, letter);
  }
}

const ranked = (strokes: Ranked): FoldOverlayStroke[] =>
  strokes.sort((p, q) => p.rank - q.rank).map(({ stroke }) => stroke);

/**
 * Edit's foldability markers for the vertices a refusal marks
 * (`implementation-plans/fold-collapse-foldability-markers.md`): on the
 * crease pattern in sheet coordinates, as Edit's canvas draws them, wedges
 * and all; on the folded pane the same markers where the paper shown has
 * each vertex, without the wedges, which point along creases that lie on one
 * another once folded (D3). A big-little-big vertex there is drawn as Edit
 * draws one it has no sectors for, its pentagon.
 */
function collapseDiagnostics(
  findings: readonly FoldCollapseFinding[],
  shown: FoldScene | null,
  tones: Record<CpDiagnosticMarkerTone, Rgba>
): Record<FoldPaneId, FoldCollapseDiagnosticMarks> {
  const onFolded = shown
    ? findings.flatMap((finding): FoldCollapseFinding[] => {
        const at = finding.point ? sheetToScene(shown, [finding.point.x, finding.point.y]) : null;
        return at
          ? [{ ...finding, point: at, segments: undefined, big_little_big: undefined }]
          : [];
      })
    : [];
  const wedges = buildCpDiagnosticWedges(findings, tones);
  return {
    'crease-pattern': {
      markers: buildCpDiagnosticMarkers(findings, tones),
      wedges: wedges.count > 0 ? wedges : null,
    },
    folded: { markers: buildCpDiagnosticMarkers(onFolded, tones), wedges: null },
  };
}

/** What a line being drawn will crease, on the pane its start is not on (see the module docs). */
function drawnOnOtherPane(
  index: FoldCollapsePieceIndex,
  drawn: FoldCollapseDrawn,
  start: FoldCollapseStart,
  inks: FoldCanvasInks,
  width: number
): FoldOverlayStroke[] {
  const lines = [...drawn.adds, ...drawn.reletters];
  if (start.pane === 'folded') {
    // On the crease pattern, at the instruction's width, by each stretch's letter from the front.
    const sheetStroke = (a: SheetPoint, b: SheetPoint, to: FoldCollapseTo, letter: FoldLetter) => ({
      a: toPoint(a),
      b: toPoint(b),
      color: to === 'open' ? inks.creases.open : inks.creases[letterOf(to, letter)],
      widthMul: FOLD_INSTRUCTION_WIDTH_MUL,
    });
    return [
      ...drawn.sets.flatMap(({ piece, to }) => {
        const set = index.pieces[piece];
        return set ? [sheetStroke(set.sheet[0], set.sheet[1], to, set.letter)] : [];
      }),
      ...lines.map((line) => sheetStroke(line.a, line.b, line.to, line.letter)),
    ];
  }
  // On the folded pane, through every face of the paper shown each stretch lies on.
  const strokes: Ranked = [];
  for (const { piece, to } of drawn.sets) {
    const set = index.pieces[piece];
    if (set) pieceThroughFaces(strokes, index, inks, width, piece, to, letterOf(to, set.letter));
  }
  for (const line of lines)
    for (const image of collapseStretchImages(index, line.a, line.b))
      throughFace(strokes, inks, width, image, line.to, letterOf(line.to, line.letter));
  return ranked(strokes);
}

/**
 * What Collapse draws while it is in hand (`implementation-plans/fold-collapse-existing-creases.md`,
 * `implementation-plans/fold-collapse-new-creases.md`):
 *
 * - **each crease set and each new line drawn** as Edit draws a crease, on
 *   both panes alike: in Edit's crease colour for its letter, an auxiliary
 *   one in Edit's auxiliary colour, as wide as the crease pattern's
 *   instruction. On the crease pattern by its letter from the front; on the
 *   folded pane through every face of the paper shown it lies on — the step,
 *   or the Collapse it previews — by the letter the viewer sees (the other
 *   where the face shows its back), behind paper faint and narrower;
 * - **a new line being drawn**: its start, a dot, and the line from it to
 *   where a click would end it, in the ink of the letter in hand, on the
 *   pane it is drawn on; on the other pane, live, exactly what it will
 *   crease, drawn as it will be once drawn — nothing when it would be
 *   refused;
 * - **through all layers**, the pieces a click would set, lit on the other
 *   pane too, where the paper they lie under hides them;
 * - **where the creases set do not fold**: every vertex Edit's foldability
 *   check marks, in its shapes and tones, on both panes — the folded pane's
 *   without big-little-big wedges (`collapseDiagnostics`); and a dot in the
 *   refusal ink on both panes at a point a refusal names that no vertex
 *   marks;
 * - **the paper held still** (`useFoldCreaseCollapseHold`): its pieces lit
 *   while the Hold still pin is pressed, and once it lands, the face held
 *   dotted on both panes.
 *
 * A crease set or line drawn short of flat carries its angle on the crease
 * pattern (`degrees`), which the pane badges as Edit badges a 3D state's
 * open folds (`FoldCreaseAngleBadges`). While the Collapse previewed lands in
 * 3D (`FoldCreaseCollapseTool.placed`;
 * `implementation-plans/fold-collapse-fold-angles.md`, D8), the model itself
 * shows the creases set, and the folded pane draws only what follows the
 * pointer, where the eye sees it on the picture (`creaseCollapsePlaced.ts`):
 * what a click through all layers on the crease pattern sets, and the paper
 * the pin lights, on the model (`placedRegions`), with the face held's dot.
 */
export function useFoldCreaseCollapseMarks(
  collapse: FoldCreaseCollapseTool | null | undefined,
  shown: FoldScene | null,
  inks: FoldCanvasInks | null
): FoldCreaseCollapseMarks {
  const inHand = collapse != null;
  const picks = collapse?.picks ?? null;
  const lines = collapse?.lines ?? NO_LINES;
  const index = collapse?.index ?? null;
  // The folded pane draws the flat paper the pieces are read on, or a 3D preview, which its map places marks on.
  const placedMap = collapse?.placed?.map ?? null;
  const onFolded = !collapse?.placed;
  const foldedScene = onFolded ? shown : null;
  const findings = collapse?.findings ?? null;
  const marked = collapse?.marked ?? null;
  const mode = collapse?.mode ?? 'existing';
  const to = collapse?.to ?? 'valley';
  const angle = collapse?.angle ?? FOLD_COLLAPSE_FLAT;
  const throughAll = collapse?.throughAll ?? false;
  const start = collapse?.start ?? null;
  const lineWidth = useWorkspaceStore((state) => state.oristudioCpViewport.lineWidth ?? 1);

  // --- The pointer, kept only while it previews anything: a move that changes nothing renders nothing.
  const [aim, setAim] = useState<FoldCollapseAim | null>(null);
  const tool = useRef({ mode, start, throughAll });
  useEffect(() => {
    tool.current = { mode, start, throughAll };
  });
  const hoverOn = useCallback(
    (pane: FoldPaneId) => (hit: FoldHit | null) =>
      setAim((was) => {
        // Off this pane: what it aimed at goes, and the other pane's stays.
        if (!hit) return was?.pane === pane ? null : was;
        const next = collapseAimOf(hit, tool.current);
        return sameAim(was, next) ? was : next;
      }),
    []
  );
  const aimOnFolded = useMemo(() => hoverOn('folded'), [hoverOn]);
  const onCreaseHover = useMemo(() => hoverOn('crease-pattern'), [hoverOn]);
  // A start let go, another mode or the toggle: what the pointer previewed was the last one's.
  useEffect(() => setAim(null), [start, mode, throughAll]);

  // --- What is held: kept apart from the pointer, so the crease pattern's instruction is not drawn again on every move.
  const held = useMemo(() => {
    if (!picks || !index) return null;
    const creasePattern: FoldInstructionLine[] = [];
    const strokes: Ranked = [];
    const width = foldFoldedInstructionWidthMul(lineWidth);
    for (const pick of picks) {
      // A pick covers the pieces it was set on; once neighbours merge, several.
      const covered = piecesOfPick(index.pieces, pick);
      if (covered.length === 0) continue;
      const open = pick.to === 'open';
      const letter = letterOf(pick.to, pick.letter);
      creasePattern.push({
        a: toPoint(pick.a),
        b: toPoint(pick.b),
        letter,
        ...(open ? { open: true as const } : {}),
        ...(pick.angle !== undefined ? { degrees: pick.angle } : {}),
      });
      if (inks && onFolded)
        for (const piece of covered)
          pieceThroughFaces(strokes, index, inks, width, piece, pick.to, letter);
    }
    for (const line of lines) {
      creasePattern.push({
        a: toPoint(line.a),
        b: toPoint(line.b),
        letter: letterOf(line.to, line.letter),
        ...(line.to === 'open' ? { open: true as const } : {}),
        ...(line.angle !== undefined ? { degrees: line.angle } : {}),
      });
    }
    if (inks && onFolded)
      index.pieces.forEach((piece, k) => {
        if (piece.line !== undefined)
          pieceThroughFaces(strokes, index, inks, width, k, piece.now, piece.letter);
      });
    const dots = (place: (p: SheetPoint) => Point | null): FoldOverlayDot[] =>
      !inks || !marked
        ? []
        : marked.flatMap((p) => {
            const at = place(p);
            return at
              ? [{ at, radius: MARKED_RADIUS, fill: inks.danger, stroke: inks.overlay.outline }]
              : [];
          });
    const pending: FoldPendingCreases | null =
      picks.length > 0 || lines.length > 0
        ? { folded: [], creasePattern, overLanded: true as const }
        : null;
    return {
      pending,
      folded: {
        dots: dots((p) => (foldedScene ? sheetToScene(foldedScene, p) : null)),
        strokes: ranked(strokes),
      },
      creasePattern: { dots: dots((p) => toPoint(p)), strokes: [] as FoldOverlayStroke[] },
    };
  }, [picks, lines, index, marked, foldedScene, onFolded, inks, lineWidth]);

  // --- What follows the pointer: a line being drawn and what it creases, or what a click through all layers sets.
  const live = useMemo(() => {
    const folded: { dots: FoldOverlayDot[]; strokes: FoldOverlayStroke[] } = {
      dots: [],
      strokes: [],
    };
    const creasePattern: { dots: FoldOverlayDot[]; strokes: FoldOverlayStroke[] } = {
      dots: [],
      strokes: [],
    };
    if (!index || !inks) return { folded, creasePattern };
    const on = (pane: FoldPaneId) => (pane === 'folded' ? folded : creasePattern);
    const width = foldFoldedInstructionWidthMul(lineWidth);
    if (mode === 'new' && start) {
      on(start.pane).dots.push(foldPickedDot(start.at, inks.overlay));
      // On the start itself the click lets go of it: there is no line to draw.
      if (
        aim?.kind === 'end' &&
        aim.pane === start.pane &&
        Math.hypot(aim.at.x - start.at.x, aim.at.y - start.at.y) > SAME
      ) {
        // The line as drawn, in the ink of the letter in hand: as seen on the folded pane, from the front on the crease pattern.
        on(start.pane).strokes.push({
          a: start.at,
          b: aim.at,
          color: to === 'open' ? inks.creases.open : inks.creases[to],
          widthMul: start.pane === 'folded' ? width : FOLD_INSTRUCTION_WIDTH_MUL,
        });
        const drawn = collapseLineFrom(index, start, aim.at, to, throughAll, angle);
        if (!drawn.refused && (start.pane === 'folded' || onFolded)) {
          const other = start.pane === 'folded' ? creasePattern : folded;
          other.strokes.push(...drawnOnOtherPane(index, drawn, start, inks, width));
        }
      }
    }
    if (mode === 'existing' && throughAll && aim?.kind === 'piece') {
      const other: FoldPaneId = aim.pane === 'folded' ? 'crease-pattern' : 'folded';
      // On a 3D preview's model, where the eye sees each piece; on flat paper, where the index has it.
      const lit =
        other === 'crease-pattern' || onFolded
          ? collapseLitOn(index, other, aim.piece, aim.lying)
          : placedMap
            ? collapseLitPlaced(placedMap, index, aim.piece, aim.lying)
            : [];
      on(other).strokes.push(...foldHoverLitStrokes(lit, inks.overlay));
    }
    return { folded, creasePattern };
  }, [index, inks, lineWidth, mode, start, aim, to, angle, throughAll, onFolded, placedMap]);

  // --- The vertices a refusal marks, apart from the pointer: a move draws them again on neither pane.
  const diagnostics = useMemo(
    () =>
      inks && findings && findings.length > 0
        ? collapseDiagnostics(findings, foldedScene, inks.diagnostics)
        : null,
    [findings, foldedScene, inks]
  );

  // --- The paper held still: lit while the pin picks it, then dotted.
  const hold = useFoldCreaseCollapseHold(collapse, inks);
  const { onFoldedHover: holdOnFolded } = hold;
  const onFoldedHover = useCallback(
    (hit: FoldHit | null) => {
      aimOnFolded(hit);
      holdOnFolded(hit);
    },
    [aimOnFolded, holdOnFolded]
  );

  // One object while nothing changes: the 3D pane keeps the folded pane's picture by its marks' identity.
  return useMemo(() => {
    const join = (
      kept: FoldOverlayMarks | undefined,
      now: { dots: FoldOverlayDot[]; strokes: FoldOverlayStroke[] },
      heldDot: FoldOverlayDot | undefined
    ): FoldOverlayMarks | null => {
      // The face held under the rest: a crease's or a line's mark is what a click takes.
      const dots = [...(heldDot ? [heldDot] : []), ...(kept?.dots ?? []), ...now.dots];
      const strokes = [...(kept?.strokes ?? []), ...now.strokes];
      return dots.length > 0 || strokes.length > 0 ? { dots, strokes } : null;
    };
    return {
      pending: held?.pending ?? (inHand ? NOTHING_SET : null),
      folded: join(held?.folded, live.folded, hold.dots?.folded),
      creasePattern: join(held?.creasePattern, live.creasePattern, hold.dots?.['crease-pattern']),
      regions: hold.regions,
      placedRegions: hold.placedRegions,
      diagnostics,
      onFoldedHover,
      onCreaseHover,
    };
  }, [inHand, held, live, hold, diagnostics, onFoldedHover, onCreaseHover]);
}
