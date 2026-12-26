/**
 * Import CP (with its Layer order dialog opening, row H10), Start from Edit's
 * folded figure, Send to Edit and the FOLD export, over the same wasm
 * `FoldEngine` as `foldEngineCalls.ts`: what
 * `workers/foldSequenceWorker.ts` exposes beside the step calls, kept apart
 * from the worker so the wasm test drives exactly these calls in-process.
 *
 * Every argument is checked here, at the boundary, as `foldEngineCalls.ts`
 * checks its own: handles are whole numbers, a choice is a list of indices,
 * a file is bytes. Shapes inside a target, limits or a scene are serde's to
 * check, in Rust. A caller's mistake throws a `{ code, message }` envelope;
 * a refusal is a value (`foldEngineIoWire.ts`).
 *
 * A landed import carries its state's `fs1` fingerprint, taken here like a
 * step's, so a commit needs nothing more from the worker.
 *
 * Pure: no React, no store, no wasm import (the engine is handed in).
 */

import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import { foldStateFingerprint } from '../document/foldDigest';
import type {
  FoldCollapseNamed,
  FoldPaperSide,
  SheetPoint,
} from '../document/foldSequenceDocument';
import { invalidInput, requireHandle, requireObject } from './foldEngineCalls';
import type {
  FoldAdjustOrderFingerprinted,
  FoldAdjustOrderLanded,
  FoldAdjustOrderOpening,
  FoldCollapseOpened,
  FoldCollapseStep,
  FoldExported,
  FoldImportFingerprinted,
  FoldImportHeldMove,
  FoldImportLanded,
  FoldImportLayerOpening,
  FoldImportLimits,
  FoldImportOpened,
  FoldImportSource,
  FoldImportTarget,
  FoldSentToEdit,
  FoldSheetFound,
} from './foldEngineIoWire';
import type { FoldEngineOutcome } from './foldEngineWire';

/** The wasm class's io surface, as the generated `FoldEngine` has it. */
export interface FoldWasmIoEngine {
  import_cp(file: unknown, bytes: Uint8Array, target: unknown, limits: unknown): unknown;
  import_sheet(file: unknown, bytes: Uint8Array): unknown;
  import_search(importHandle: number, choice: Uint32Array, limits: unknown): unknown;
  import_pick(importHandle: number, choice: Uint32Array): unknown;
  import_layer_opening(importHandle: number, choice: Uint32Array): unknown;
  import_pick_layer_order(
    importHandle: number,
    digest: string,
    relations: Uint32Array,
    held: unknown
  ): unknown;
  import_turn(importHandle: number, turnDeg: number, side: unknown): unknown;
  adjust_order_opening(state: number): unknown;
  adjust_order_pick(state: number, digest: string, relations: Uint32Array): unknown;
  collapse_open(
    state: number,
    named: unknown,
    limits: unknown,
    held: unknown,
    keepOrder?: boolean
  ): unknown;
  collapse_op(importHandle: number, choice: Uint32Array): unknown;
  collapse_layer_opening(importHandle: number, choice: Uint32Array): unknown;
  collapse_pick_layer_order(
    importHandle: number,
    choice: Uint32Array,
    digest: string,
    relations: Uint32Array
  ): unknown;
  import_edit_folded_figure(scene: unknown, target: unknown, limits: unknown): unknown;
  release_imports(imports: Uint32Array): number;
  live_imports(): number;
  send_to_edit(state: number, title?: string | null): unknown;
  export_fold(states: Uint32Array, title?: string | null): unknown;
  canonical_keys(state: number): string[];
}

/** The largest index a choice can carry: a `u32`. */
const MAX_INDEX = 0xffff_ffff;

function requireBytes(source: FoldImportSource): Uint8Array {
  if ('bytes' in source) {
    // By tag rather than `instanceof`: a file read in another realm (a
    // `TextEncoder`'s, a test's) is a `Uint8Array` all the same.
    if (Object.prototype.toString.call(source.bytes) !== '[object Uint8Array]') {
      throw invalidInput('bytes must be a Uint8Array');
    }
    return source.bytes;
  }
  if (typeof source.text !== 'string') throw invalidInput('a source needs its bytes or its text');
  return new TextEncoder().encode(source.text);
}

function requireChoice(choice: unknown): Uint32Array {
  if (!Array.isArray(choice)) throw invalidInput('choice must be an array of indices');
  return Uint32Array.from(choice, (index: unknown, k) => {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index > MAX_INDEX) {
      throw invalidInput(
        `choice[${k}] must be an index (a whole number from 0), got ${String(index)}`
      );
    }
    return index;
  });
}

function requireTitle(title: unknown): string | undefined {
  if (title !== undefined && typeof title !== 'string')
    throw invalidInput('title must be a string');
  return title;
}

function requireList<T>(name: string, list: readonly T[]): readonly T[] {
  if (!Array.isArray(list)) throw invalidInput(`${name} must be a list`);
  return list;
}

function requireHandles(name: string, handles: unknown): Uint32Array {
  if (!Array.isArray(handles)) throw invalidInput(`${name} must be an array of handles`);
  return Uint32Array.from(handles, (handle: unknown, k) => requireHandle(`${name}[${k}]`, handle));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** A side of the paper as the engine takes one, or none: `'front'`, `'back'` or undefined. */
function requireSide(name: string, side: unknown): FoldPaperSide | undefined {
  if (side === undefined || side === 'front' || side === 'back') return side;
  throw invalidInput(`${name} must be 'front' or 'back', got ${String(side)}`);
}

/** A sheet point as the engine takes one, or none: two finite numbers, or undefined for null and undefined alike. */
function requirePoint(name: string, point: unknown): SheetPoint | undefined {
  if (point === undefined || point === null) return undefined;
  if (!Array.isArray(point) || point.length !== 2 || !point.every(isFiniteNumber)) {
    throw invalidInput(`${name} must be two numbers`);
  }
  return [point[0], point[1]];
}

/** A moved Hold still pin as the engine takes it: a spot and a turn that are numbers, a face from 1, and a side or none. */
function requireHeldMove(held: FoldImportHeldMove): FoldImportHeldMove {
  requireObject('held', held);
  const { spot, turnDeg, startingFaceId } = held;
  if (!Array.isArray(spot) || spot.length !== 2 || !spot.every(isFiniteNumber)) {
    throw invalidInput('held.spot must be two numbers');
  }
  if (!isFiniteNumber(turnDeg)) throw invalidInput('held.turnDeg must be a number');
  if (!Number.isInteger(startingFaceId) || startingFaceId < 1 || startingFaceId > MAX_INDEX) {
    throw invalidInput(
      `held.startingFaceId must be a face (a whole number from 1), got ${String(startingFaceId)}`
    );
  }
  const side = requireSide('held.side', held.side);
  return { spot: [spot[0], spot[1]], turnDeg, startingFaceId, ...(side ? { side } : {}) };
}

export interface FoldEngineIoCalls {
  /**
   * Import CP: read the file with the CP kernel's loader, import it against
   * `target` and complete its order within `limits`. The import is held
   * until it is released.
   */
  importCp(
    source: FoldImportSource,
    target: FoldImportTarget,
    limits?: FoldImportLimits
  ): FoldEngineOutcome<FoldImportOpened>;
  /**
   * Import starting sheet: the sheet the pattern's border outlines, read with
   * the same loader, the creases left alone. Nothing is held.
   */
  importSheet(source: FoldImportSource): FoldEngineOutcome<FoldSheetFound>;
  importSearch(
    importHandle: number,
    choice: readonly number[],
    limits?: FoldImportLimits
  ): FoldEngineOutcome<{ opened: FoldImportOpened; choice: number[] }>;
  /** Land one listed order per component as a step: its state, fingerprint and op. */
  importPick(
    importHandle: number,
    choice: readonly number[]
  ): FoldEngineOutcome<FoldImportFingerprinted>;
  /**
   * Open an import onto the Layer order dialog (row H10): the fold the dialog
   * analyses, the order `choice` picks drawn over its faces, and how Fold
   * shows the state. Refused as `import_layer_unavailable` when the dialog
   * cannot work on this import; its own chooser still can.
   */
  importLayerOpening(
    importHandle: number,
    choice: readonly number[]
  ): FoldEngineOutcome<FoldImportLayerOpening>;
  /**
   * Land the order the Layer order dialog's Apply chose: `relations`, flat
   * `[upper, lower, …]` over the faces of the opening whose source has
   * `digest`, as a step: its state, fingerprint and op. With `held`, the
   * dialog's Hold still pin moved: the import lands holding the face it
   * picked, turned to its turn and from its side, in this one call (no
   * `importTurn` first), and the step keeps the spot (`FoldCpJumpOp.heldAt`).
   */
  importPickLayerOrder(
    importHandle: number,
    digest: string,
    relations: Uint32Array,
    held?: FoldImportHeldMove
  ): FoldEngineOutcome<FoldImportFingerprinted>;
  /**
   * Show an import opened onto the Layer order dialog as the dialog's folded
   * pane showed it at Apply: turned `turnDeg`, clockwise on screen, from the
   * picture of the side its opening's `look` gave (the dialog's Rotate, in
   * those terms), and from `side` (the dialog's Side; undefined for that
   * side), the other side turning it over. Every step it lands after stores
   * both (`FoldCpJumpOp.turnedOver`, `FoldCpJumpOp.turnDeg`), so no Turn over
   * or rotate step need follow it. Answers its look now.
   */
  importTurn(
    importHandle: number,
    turnDeg: number,
    side?: FoldPaperSide
  ): FoldImportLayerOpening['look'];
  /**
   * Adjust order (`implementation-plans/fold-adjust-order.md`): open the
   * Layer order dialog on a held state's own paper — the fold the dialog
   * analyses, the state's order drawn over its faces, and how Fold shows
   * it. Refused as `import_layer_unavailable` when the dialog cannot work on
   * it. Nothing is held.
   */
  adjustOrderOpening(state: number): FoldEngineOutcome<FoldAdjustOrderOpening>;
  /**
   * Adjust order: land the order the dialog's Apply chose for the held
   * state, `relations` `[upper, lower, …]` over the faces of the opening
   * whose source has `digest`, as a step after it: its state, fingerprint
   * and `adjust-order` op.
   */
  adjustOrderPick(
    state: number,
    digest: string,
    relations: Uint32Array
  ): FoldEngineOutcome<FoldAdjustOrderFingerprinted>;
  /**
   * Collapse (`implementation-plans/fold-collapse-existing-creases.md`,
   * `implementation-plans/fold-collapse-new-creases.md`): the held state's
   * own crease pattern with `named.creases` changed and its new folds and
   * flat lines added, imported after it and its orders completed, held under
   * an import handle (`releaseImports` lets it go). Refused with the
   * Collapse's own codes or an import's.
   *
   * The paper under `held`, a sheet point, stays where the state has it
   * (`implementation-plans/fold-collapse-hold-still.md`); with none, the
   * paper that leaves the most of the sheet where it was. The answer says
   * which, and the paper that moves as one (`FoldCollapseOpened.held`).
   *
   * With `keepOrder`, its orders are those that leave the state's layers as
   * they are in the paper that moves as one, or every order when none does,
   * and the answer says when it left any out (`FoldCollapseOpened.others`).
   */
  collapseOpen(
    state: number,
    named: FoldCollapseNamed,
    limits?: FoldImportLimits,
    held?: SheetPoint | null,
    keepOrder?: boolean
  ): FoldEngineOutcome<FoldCollapseOpened>;
  /** Collapse: the `collapse` op one listed order per component of a held Collapse lands, as its step stores it. Nothing lands. */
  collapseOp(importHandle: number, choice: readonly number[]): FoldEngineOutcome<FoldCollapseStep>;
  /**
   * Edit layer order… (`implementation-plans/fold-order-constraints.md`):
   * open the Layer order dialog on the order `choice` picks of a held flat
   * Collapse, as Adjust order opens a state (`adjustOrderOpening`): the
   * paper collapsed, that order drawn over Edit's faces of its creases.
   * Refused as `import_layer_unavailable` when the dialog cannot work on it.
   * Nothing is held.
   */
  collapseLayerOpening(
    importHandle: number,
    choice: readonly number[]
  ): FoldEngineOutcome<FoldAdjustOrderOpening>;
  /**
   * Edit layer order…: the `collapse` op of the order the dialog's Apply
   * chose for that Collapse, opened on the order `choice` picks —
   * `relations` `[upper, lower, …]` over the faces of the opening whose
   * source has `digest` — as `collapseOp` answers one. Nothing lands.
   */
  collapsePickLayerOrder(
    importHandle: number,
    choice: readonly number[],
    digest: string,
    relations: Uint32Array
  ): FoldEngineOutcome<FoldCollapseStep>;
  /** Start from Edit's folded figure: the kernel's paper scene of it. */
  importEditFoldedFigure(
    scene: OristudioCpFoldedPaperScene,
    target: FoldImportTarget,
    limits?: FoldImportLimits
  ): FoldEngineOutcome<FoldImportFingerprinted>;
  /** Let imports go; how many were held. */
  releaseImports(imports: readonly number[]): number;
  /** How many imports are held. */
  liveImports(): number;
  /**
   * Send to Edit: the state's crease pattern as the FOLD text Edit's import
   * takes; a 3D state's with its layer order, for Edit's 3D figure.
   */
  sendToEdit(state: number, title?: string): FoldSentToEdit;
  /** The FOLD file of a path of states, the first step shown to the last. */
  exportFold(states: readonly number[], title?: string): FoldEngineOutcome<FoldExported>;
}

export function createFoldEngineIoCalls(engine: FoldWasmIoEngine): FoldEngineIoCalls {
  const fingerprinted = (
    landed: FoldEngineOutcome<FoldImportLanded>
  ): FoldEngineOutcome<FoldImportFingerprinted> =>
    landed.status === 'ok'
      ? {
          ...landed,
          fingerprint: foldStateFingerprint({ keys: engine.canonical_keys(landed.state) }),
        }
      : landed;
  const target = (value: FoldImportTarget) => requireObject('target', value);
  const limits = (value: FoldImportLimits | undefined) =>
    value === undefined ? undefined : requireObject('limits', value);

  return {
    importCp(source, to, within) {
      requireObject('source', source);
      if (source.orders !== undefined && !Array.isArray(source.orders))
        throw invalidInput('orders must be a list');
      // The orders the source carries ride on the file object (`CarriedOrders`); none, no key.
      const file = {
        format: source.format,
        sample: source.sample === true,
        ...(source.orders && source.orders.length > 0 ? { orders: source.orders } : {}),
      };
      return engine.import_cp(
        file,
        requireBytes(source),
        target(to),
        limits(within)
      ) as FoldEngineOutcome<FoldImportOpened>;
    },

    importSheet(source) {
      requireObject('source', source);
      return engine.import_sheet(
        { format: source.format },
        requireBytes(source)
      ) as FoldEngineOutcome<FoldSheetFound>;
    },

    importSearch(importHandle, choice, within) {
      return engine.import_search(
        requireHandle('import', importHandle),
        requireChoice(choice),
        limits(within)
      ) as FoldEngineOutcome<{ opened: FoldImportOpened; choice: number[] }>;
    },

    importPick(importHandle, choice) {
      const landed = engine.import_pick(
        requireHandle('import', importHandle),
        requireChoice(choice)
      );
      return fingerprinted(landed as FoldEngineOutcome<FoldImportLanded>);
    },

    importLayerOpening(importHandle, choice) {
      return engine.import_layer_opening(
        requireHandle('import', importHandle),
        requireChoice(choice)
      ) as FoldEngineOutcome<FoldImportLayerOpening>;
    },

    importPickLayerOrder(importHandle, digest, relations, held) {
      if (typeof digest !== 'string') throw invalidInput('digest must be a string');
      if (Object.prototype.toString.call(relations) !== '[object Uint32Array]') {
        throw invalidInput('relations must be a Uint32Array');
      }
      const moved = held === undefined ? undefined : requireHeldMove(held);
      const landed = engine.import_pick_layer_order(
        requireHandle('import', importHandle),
        digest,
        relations,
        moved
      );
      return fingerprinted(landed as FoldEngineOutcome<FoldImportLanded>);
    },

    importTurn(importHandle, turnDeg, side) {
      if (typeof turnDeg !== 'number' || !Number.isFinite(turnDeg))
        throw invalidInput('turnDeg must be a number');
      return engine.import_turn(
        requireHandle('import', importHandle),
        turnDeg,
        requireSide('side', side)
      ) as FoldImportLayerOpening['look'];
    },

    adjustOrderOpening(state) {
      return engine.adjust_order_opening(
        requireHandle('state', state)
      ) as FoldEngineOutcome<FoldAdjustOrderOpening>;
    },

    adjustOrderPick(state, digest, relations) {
      if (typeof digest !== 'string') throw invalidInput('digest must be a string');
      if (Object.prototype.toString.call(relations) !== '[object Uint32Array]') {
        throw invalidInput('relations must be a Uint32Array');
      }
      const landed = engine.adjust_order_pick(
        requireHandle('state', state),
        digest,
        relations
      ) as FoldEngineOutcome<FoldAdjustOrderLanded>;
      return landed.status === 'ok'
        ? {
            ...landed,
            fingerprint: foldStateFingerprint({ keys: engine.canonical_keys(landed.state) }),
          }
        : landed;
    },

    collapseOpen(state, named, within, held, keepOrder) {
      requireObject('named', named);
      const hold = requirePoint('held', held);
      // Field by field, so nothing the engine would refuse as unknown rides along; a fold's
      // angle only when it has one, which the engine checks (`invalid_input`).
      const asked = {
        creases: requireList('creases', named.creases).map(({ a, b, to, angle }) => ({
          a: [a[0], a[1]],
          b: [b[0], b[1]],
          to,
          ...(angle !== undefined ? { angle } : {}),
        })),
        newCreases: requireList('newCreases', named.newCreases).map(({ a, b, to, angle }) => ({
          a: [a[0], a[1]],
          b: [b[0], b[1]],
          to,
          ...(angle !== undefined ? { angle } : {}),
        })),
        newMarks: requireList('newMarks', named.newMarks).map(({ a, b, letter }) => ({
          a: [a[0], a[1]],
          b: [b[0], b[1]],
          letter,
        })),
      };
      return engine.collapse_open(
        requireHandle('state', state),
        asked,
        limits(within),
        hold,
        keepOrder
      ) as FoldEngineOutcome<FoldCollapseOpened>;
    },

    collapseOp(importHandle, choice) {
      return engine.collapse_op(
        requireHandle('import', importHandle),
        requireChoice(choice)
      ) as FoldEngineOutcome<FoldCollapseStep>;
    },

    collapseLayerOpening(importHandle, choice) {
      return engine.collapse_layer_opening(
        requireHandle('import', importHandle),
        requireChoice(choice)
      ) as FoldEngineOutcome<FoldAdjustOrderOpening>;
    },

    collapsePickLayerOrder(importHandle, choice, digest, relations) {
      if (typeof digest !== 'string') throw invalidInput('digest must be a string');
      if (Object.prototype.toString.call(relations) !== '[object Uint32Array]') {
        throw invalidInput('relations must be a Uint32Array');
      }
      return engine.collapse_pick_layer_order(
        requireHandle('import', importHandle),
        requireChoice(choice),
        digest,
        relations
      ) as FoldEngineOutcome<FoldCollapseStep>;
    },

    importEditFoldedFigure(scene, to, within) {
      requireObject('scene', scene);
      const landed = engine.import_edit_folded_figure(scene, target(to), limits(within));
      return fingerprinted(landed as FoldEngineOutcome<FoldImportLanded>);
    },

    releaseImports(imports) {
      const handles = requireHandles('imports', imports);
      return handles.length === 0 ? 0 : engine.release_imports(handles);
    },

    liveImports() {
      return engine.live_imports();
    },

    sendToEdit(state, title) {
      return engine.send_to_edit(
        requireHandle('state', state),
        requireTitle(title)
      ) as FoldSentToEdit;
    },

    exportFold(states, title) {
      return engine.export_fold(
        requireHandles('states', states),
        requireTitle(title)
      ) as FoldEngineOutcome<FoldExported>;
    },
  };
}
