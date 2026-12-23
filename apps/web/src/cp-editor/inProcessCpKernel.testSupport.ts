import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CpGeometryTransport } from '../engine/oristudioCpGeometry';
import type {
  OristudioCpCommandPayload,
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
  OristudioCpSelectedLines,
} from '../engine/oristudioCpTypes';
import type { OristudioCpOperationId } from '../lib/oristudioCpCommands';

/**
 * The real crease-pattern kernel in Node, standing in for the worker as an
 * in-process client over the same wasm calls. A test that uses it is skipped
 * when the bridge has not been built; CI builds it first.
 */
const WASM = resolve(process.cwd(), 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');
export const wasmAvailable = existsSync(WASM);
export type CpWasm = typeof import('../generated/oristudio-cp-wasm/oristudio_cp_wasm');

/** The kernel, started. After `vi.resetModules()` this is another one, with handles of its own. */
export async function startCpKernel(): Promise<CpWasm> {
  const wasm = await import('../generated/oristudio-cp-wasm/oristudio_cp_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return wasm;
}

/** Calls the in-process kernel has run and not yet answered. */
export let unanswered = 0;

/**
 * As the worker does: a call reaches the kernel the moment it is made, so calls
 * run in the order they are made, and its answer arrives in a later task. That
 * is what lets one call land while another is still in flight.
 */
function answerLater<T>(call: () => T): Promise<T> {
  let outcome: { value: T } | { error: unknown };
  try {
    outcome = { value: call() };
  } catch (error) {
    outcome = { error };
  }
  unanswered += 1;
  return new Promise((resolve, reject) =>
    setTimeout(() => {
      unanswered -= 1;
      if ('error' in outcome) reject(outcome.error);
      else resolve(outcome.value);
    }, 0)
  );
}

/**
 * `geometry` as the worker receives it: a copy, which is what posting it
 * without `transfer` makes. Copied array by array rather than with
 * `structuredClone`, whose arrays come from another realm under jsdom and fail
 * the bridge's `instanceof` checks.
 */
function posted(geometry: CpGeometryTransport): CpGeometryTransport {
  return {
    ...geometry,
    segEndpoints: geometry.segEndpoints.slice(),
    segAttr: geometry.segAttr.slice(),
    segCustomColor: geometry.segCustomColor.slice(),
    segFoldMagnitude: geometry.segFoldMagnitude?.slice(),
    auxEndpoints: geometry.auxEndpoints.slice(),
    auxAttr: geometry.auxAttr.slice(),
    auxCustomColor: geometry.auxCustomColor.slice(),
    pointCoords: geometry.pointCoords.slice(),
    circleData: geometry.circleData.slice(),
    circleAttr: geometry.circleAttr.slice(),
    circleCustomColor: geometry.circleCustomColor.slice(),
    tail: structuredClone(geometry.tail),
  };
}

/** The worker's API, the parts an editor reaches, over the wasm calls the worker makes. */
export function inProcessClient(wasm: CpWasm) {
  return {
    operationDescriptors: () => answerLater(() => wasm.cp_operation_descriptors()),
    loadCp: (text: string, title = '') => answerLater(() => wasm.load_cp(text, title)),
    loadFoldFile: (text: string) => answerLater(() => wasm.load_fold_file(text)),
    loadOri: (text: string, acceptUnknownVersion = false) =>
      answerLater(() => wasm.load_ori(text, acceptUnknownVersion)),
    loadOrh: (text: string) => answerLater(() => wasm.load_orh(text)),
    loadDocument: (document: OristudioCpDocumentSnapshot) =>
      answerLater(() => wasm.load_document(document)),
    documentGeometry: (handle: number) => answerLater(() => wasm.document_geometry(handle)),
    summary: (handle: number) => answerLater(() => wasm.document_summary(handle)),
    sheetIndex: (handle: number) => answerLater(() => wasm.sheet_index(handle)),
    exportCp: (handle: number) => answerLater(() => wasm.export_cp(handle)),
    exportFoldLines: (handle: number, lineIds: readonly number[]) =>
      answerLater(() => wasm.export_fold_lines(handle, [...lineIds])),
    executeCommand: (
      handle: number,
      operationId: OristudioCpOperationId,
      payload: OristudioCpCommandPayload = {}
    ) => answerLater(() => wasm.execute_cp_command(handle, operationId, payload)),
    previewCommand: (
      handle: number,
      operationId: OristudioCpOperationId,
      payload: OristudioCpCommandPayload = {}
    ) => answerLater(() => wasm.preview_cp_command(handle, operationId, payload)),
    executeSelectionCommand: (
      handle: number,
      operationId: OristudioCpOperationId,
      payload: OristudioCpCommandPayload = {}
    ) => answerLater(() => wasm.execute_cp_selection_command(handle, operationId, payload)),
    setSelectedLines: (handle: number, lines: OristudioCpSelectedLines) =>
      answerLater(() => wasm.set_selected_lines(handle, lines.ids, lines.values)),
    insertLineSegments: (handle: number, segments: OristudioCpLineSegment[]) =>
      answerLater(() => wasm.insert_line_segments(handle, segments)),
    replaceLineSegments: (handle: number, lineIds: number[], segments: OristudioCpLineSegment[]) =>
      answerLater(() => wasm.replace_line_segments(handle, lineIds, segments)),
    restoreDocument: (handle: number, document: OristudioCpDocumentSnapshot) =>
      answerLater(() => wasm.restore_document(handle, document)),
    restoreFromCompact: (handle: number, geometry: CpGeometryTransport) =>
      answerLater(() => wasm.restore_from_compact(handle, posted(geometry))),
    appendDisjoint: (handle: number, parts: CpGeometryTransport[], replaceStarter: boolean) =>
      answerLater(() => wasm.append_disjoint(handle, parts, replaceStarter) as [number, number][]),
    freeDocument: (handle: number) => answerLater(() => wasm.free_document(handle)),
  };
}
