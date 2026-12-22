/**
 * What a crease-pattern command does to an editor's selection, grid and undo
 * stack, whichever editor runs it. No state and no kernel.
 */
import { SEG_ATTR_STRIDE } from '../engine/oristudioCpGeometry';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
  OristudioCpGridMetadata,
  OristudioCpSelectedLines,
} from '../engine/oristudioCpTypes';
import {
  clampOrieditaGridAngle,
  emptyOristudioCpSelection,
  isValidOrieditaGridScale,
  normalizeOrieditaGridSize,
  normalizeOrieditaIntervalGridSize,
  ORIEDITA_GRID_SCALE_DEFAULTS,
  type OristudioCpSelection,
} from '../lib/creasePatternViewport';
import type { OristudioCpOperationId } from '../lib/oristudioCpCommands';

/** Cap on the CP undo stack (matches historySlice's MAX_HISTORY). */
export const MAX_CP_HISTORY = 100;

/**
 * The commands that change which lines are selected and nothing else: the
 * kernel's `SELECTION_OPERATIONS`, which refuses to answer for any other.
 * They come back from the kernel as selected lines, not as a new document.
 */
export const SELECTION_ONLY_CP_OPERATIONS: ReadonlySet<OristudioCpOperationId> =
  new Set<OristudioCpOperationId>([
    'CreaseSelect',
    'CreaseUnselect',
    'SelectPolygon',
    'UnselectPolygon',
    'SelectLineIntersecting',
    'UnselectLineIntersecting',
    'SelectLasso',
    'UnselectLasso',
  ]);

/** The store's crease selection for the kernel's selected lines: all of them, by id. */
export function lineSelectionOf(lines: OristudioCpSelectedLines): OristudioCpSelection {
  return { ...emptyOristudioCpSelection(), lines: Array.from(lines.ids) };
}

/** `selected` is the third of a segment's attribute slots in the geometry transport. */
const SELECTED_SLOT = 2;

/**
 * Write a change in the kernel's selected lines, from `replaced` to `current`,
 * into the snapshot and geometry the store holds. In place, on purpose.
 *
 * Both mirror the kernel, `selected` flags included, and two things read the
 * flags back: an `.osf` save writes the snapshot as the document, and an
 * edit's undo entry keeps the snapshot it replaced and puts it back into the
 * kernel on undo. A selection changes the flags without the document being
 * fetched again, so the change is written here, into the same objects, and
 * everything keyed on their identity (the canvas's memos, the fingerprint and
 * sheet caches) carries on. Nothing needs telling: the canvas draws
 * `oristudioCpSelection`, not these flags, and no fingerprint reads them.
 *
 * Only the store's own state may be passed, and only while it is current
 * (`isCurrentOristudioCpDocumentState`), which is what keeps this away from
 * every snapshot an undo entry puts back into the kernel. An edit takes the
 * store's snapshot for its undo entry, and an undo takes it for the redo entry,
 * as they are asked for, and each counts as a change to the document from that
 * moment, so the snapshot stops being current before either is stored. An
 * entry that keeps sharing the store's snapshot (an overlay or selection entry)
 * never puts its document back.
 */
export function mirrorSelectedLines(
  state: OristudioCpDocumentState,
  replaced: OristudioCpSelectedLines,
  current: OristudioCpSelectedLines
): void {
  const lines = state.document.crease_pattern.line_segments;
  const attr = state.geometry?.segAttr ?? null;
  const write = (id: number, value: number) => {
    const line = lines[id - 1];
    if (line) line.selected = value;
    const at = (id - 1) * SEG_ATTR_STRIDE + SELECTED_SLOT;
    if (attr && at < attr.length) attr[at] = value;
  };
  for (const id of replaced.ids) write(id, 0);
  current.ids.forEach((id, index) => write(id, current.values[index] ?? 0));
}

const CLEAR_CP_SELECTION_AFTER_OPERATIONS = new Set<OristudioCpOperationId>([
  'LineSegmentDelete',
  'CreaseMakeAux',
  'CreaseMove',
  'CreaseCopy',
  'CreaseMove4p',
  'CreaseCopy4p',
  'CreaseDeleteOverlapping',
  'CreaseDeleteIntersecting',
  'DeletePoint',
  'FixInaccurate',
  'ReplaceLineTypeSelect',
  'DeleteLineTypeSelect',
  'VertexDeleteOnCrease',
  // A vertex drag re-inserts the creases it touched through the splitter, so
  // every line id above the removed ones shifts. A preserved selection would
  // name creases the user never picked.
  'VertexMove',
]);

// The store's line selection is rebuilt from the kernel's flags after these.
// The selection commands get theirs the same way, but from the selected lines the
// kernel answers with (`applyOristudioCpSelectionCommand`), not from a document.
export const SYNC_CP_LINE_SELECTION_AFTER_OPERATIONS = new Set<OristudioCpOperationId>([
  // Not a selection tool, and here for the reason the sync exists: a split keeps
  // both halves' `selected` flag, but only the first half keeps the *id* the
  // store is holding — the second is appended at a new index the store has never
  // seen. Left to the id filter below, selecting a crease and inserting a vertex
  // on it would silently leave half of it selected, so a following Make Mountain
  // would recolour half a crease.
  'VertexInsertOnCreases',
]);

export const NON_MUTATING_CP_OPERATIONS = new Set<OristudioCpOperationId>([
  'Check1',
  'Check2',
  'Check3',
  'Check4',
  'CheckCamv',
  'FlatFoldableCheck',
]);

export function oristudioCpSelectionAfterCommand(
  operationId: OristudioCpOperationId,
  selection: OristudioCpSelection,
  document: OristudioCpDocumentSnapshot
): OristudioCpSelection {
  if (CLEAR_CP_SELECTION_AFTER_OPERATIONS.has(operationId)) {
    return emptyOristudioCpSelection();
  }

  if (SYNC_CP_LINE_SELECTION_AFTER_OPERATIONS.has(operationId)) {
    return {
      ...emptyOristudioCpSelection(),
      lines: document.crease_pattern.line_segments
        .map((line, index) => (line.selected === 0 ? null : index + 1))
        .filter((id): id is number => id !== null),
    };
  }

  return {
    lines: selection.lines.filter(
      (id) => id >= 1 && id <= document.crease_pattern.line_segments.length
    ),
    points: selection.points.filter((id) => id >= 1 && id <= document.crease_pattern.points.length),
    circles: selection.circles.filter(
      (id) => id >= 1 && id <= document.crease_pattern.circles.length
    ),
    texts: selection.texts.filter((id) => id >= 1 && id <= document.crease_pattern.texts.length),
    faces: selection.faces,
  };
}

// Applies a partial grid-metadata patch with the same validation Oriedita's
// GridMetadata setters enforce: size/interval floors, angle clamp, and the
// axis-scale validity check that resets an axis to `1 + 0*sqrt(1)` when the
// resolved length is degenerate. Grid X and grid Y are each validated as a
// group so an invalid trio resets that axis rather than partially applying.
export function normalizeOristudioCpGridPatch(
  grid: OristudioCpGridMetadata,
  patch: Partial<OristudioCpGridMetadata>
): OristudioCpGridMetadata {
  const merged: OristudioCpGridMetadata = { ...grid, ...patch };

  const next: OristudioCpGridMetadata = {
    ...merged,
    grid_size: normalizeOrieditaGridSize(merged.grid_size),
    interval_grid_size: normalizeOrieditaIntervalGridSize(merged.interval_grid_size),
    grid_angle: clampOrieditaGridAngle(merged.grid_angle),
  };

  if (!isValidOrieditaGridScale(next.grid_xa, next.grid_xb, next.grid_xc)) {
    next.grid_xa = ORIEDITA_GRID_SCALE_DEFAULTS.a;
    next.grid_xb = ORIEDITA_GRID_SCALE_DEFAULTS.b;
    next.grid_xc = ORIEDITA_GRID_SCALE_DEFAULTS.c;
  }
  if (!isValidOrieditaGridScale(next.grid_ya, next.grid_yb, next.grid_yc)) {
    next.grid_ya = ORIEDITA_GRID_SCALE_DEFAULTS.a;
    next.grid_yb = ORIEDITA_GRID_SCALE_DEFAULTS.b;
    next.grid_yc = ORIEDITA_GRID_SCALE_DEFAULTS.c;
  }

  return next;
}

export function oristudioCpGridEquals(
  a: OristudioCpGridMetadata,
  b: OristudioCpGridMetadata
): boolean {
  return (
    a.grid_size === b.grid_size &&
    a.interval_grid_size === b.interval_grid_size &&
    a.grid_xa === b.grid_xa &&
    a.grid_xb === b.grid_xb &&
    a.grid_xc === b.grid_xc &&
    a.grid_ya === b.grid_ya &&
    a.grid_yb === b.grid_yb &&
    a.grid_yc === b.grid_yc &&
    a.grid_angle === b.grid_angle &&
    a.base_state === b.base_state &&
    a.vertical_scale_position === b.vertical_scale_position &&
    a.horizontal_scale_position === b.horizontal_scale_position &&
    a.draw_diagonal_gridlines === b.draw_diagonal_gridlines
  );
}

export function selectedLineSelectionFromDocument(
  document: OristudioCpDocumentSnapshot
): OristudioCpSelection {
  return {
    ...emptyOristudioCpSelection(),
    lines: document.crease_pattern.line_segments
      .map((line, index) => (line.selected === 0 ? null : index + 1))
      .filter((id): id is number => id !== null),
  };
}
