// Native (desktop) CP engine client. Implements the same OristudioCpWorkerApi
// interface as the browser wasm worker, but dispatches to native Rust Tauri
// commands via `invoke`. Both backends share one Rust CpSession, so behavior is
// identical; the compile-time `OristudioCpWorkerApi` return type keeps this
// client in lockstep with the worker (add a method to one, the other fails
// typecheck). See implementation-plans/desktop-native-cp-engine-migration.md.

import { invoke, type InvokeArgs, type InvokeOptions } from '@tauri-apps/api/core';

import type {
  OristudioCpCommandPayload,
  OristudioCpCommandPreview,
  OristudioCpCommandResult,
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentSummary,
  OristudioCpEstimationOrder,
  OristudioCpFold3dFoldResult,
  OristudioCpFold3dGivenOrder,
  OristudioCpFold3dStepResult,
  OristudioCpFolded3dAuxLines,
  OristudioCpFoldedFigureBatchResult,
  OristudioCpFoldedFigureModel,
  OristudioCpFoldedFigureRenderOptions,
  OristudioCpFoldedFigureResult,
  OristudioCpFoldedFigureSnapshot,
  OristudioCpFoldedPaperScene,
  OristudioCpFoldedRenderSnapshot,
  OristudioCpFoldSource,
  OristudioCpFoldWithOrderResult,
  OristudioCpHeldFace,
  OristudioCpHeldSource,
  OristudioCpLineSegment,
  OristudioCpOperationDescriptor,
  OristudioCpSelectedLines,
  OristudioCpSelectionCommandResult,
} from './oristudioCpTypes';
import type { Point } from '../lib/geometry';
import type { CpGeometryTransport } from './oristudioCpGeometry';
import { decodeSheetIndexBytes, type CpSheetIndexTransport } from './oristudioCpSheetIndex';
import type { WasmErrorEnvelope } from './types';
import type { OristudioCpOperationId } from '../lib/oristudioCpCommands';
import type { OristudioCpWorkerApi } from '../workers/oristudioCpWorker';
import type { SendToEditCircle } from '../designKinds/types';
import type { FlatText } from '../cp-workspace/annotations/annotation';

function normalizeError(error: unknown): WasmErrorEnvelope {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    'message' in error &&
    typeof (error as { code: unknown }).code === 'string'
  ) {
    return error as WasmErrorEnvelope;
  }
  return {
    code: 'oristudio_cp_native_error',
    message: error instanceof Error ? error.message : String(error),
  };
}

async function call<T>(command: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  try {
    return await invoke<T>(command, args, options);
  } catch (error) {
    throw normalizeError(error);
  }
}

// The native geometry command returns/accepts plain number arrays (JSON); the
// rest of the app works with typed arrays, so convert at this boundary.
type PlainCompactGeometry = {
  segEndpoints: number[];
  segAttr: number[];
  segCustomColor: number[];
  /** Required by the Rust struct (no serde default), though usually empty. */
  segFoldMagnitude: number[];
  auxEndpoints: number[];
  auxAttr: number[];
  auxCustomColor: number[];
  pointCoords: number[];
  circleData: number[];
  circleAttr: number[];
  circleCustomColor: number[];
  tail: CpGeometryTransport['tail'];
};

// Binary compact-geometry decode — the counterpart to Rust `CompactGeometry::to_bytes`
// (crates/oristudio-cp/src/geometry_transport.rs). The native `cp_document_geometry`
// returns one ArrayBuffer; slicing it into typed arrays avoids the JSON
// serialize/parse that made large-doc selection laggy. Layout (little-endian):
// magic | 11 element-counts (field order) | tail_byte_len | tail JSON | array data.
//
// Keep the magic, the count, and the field order in step with the Rust encoder:
// it rejects an unrecognised magic outright, so a decoder left on the previous
// version fails every payload rather than misparsing one.
const COMPACT_GEOMETRY_MAGIC = 0x4f_43_47_33; // "OCG3" — widens seg_attr with the fold-direction hint
const COMPACT_GEOMETRY_COUNTS = 11;
const COMPACT_GEOMETRY_HEADER_U32S = COMPACT_GEOMETRY_COUNTS + 2; // magic + counts + tail_byte_len

/** Decode a native compact-geometry ArrayBuffer into typed arrays. Throws (loudly)
 * on a bad magic or a length that disagrees with the header. Exported for tests. */
export function decodeCompactGeometryBytes(buffer: ArrayBuffer): CpGeometryTransport {
  const fail = (message: string): never => {
    throw { code: 'geometry_decode', message };
  };
  if (buffer.byteLength < COMPACT_GEOMETRY_HEADER_U32S * 4) {
    fail('compact geometry buffer too small for header');
  }
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== COMPACT_GEOMETRY_MAGIC) {
    fail('compact geometry: bad magic/version');
  }
  const counts: number[] = [];
  for (let i = 0; i < COMPACT_GEOMETRY_COUNTS; i += 1) counts.push(view.getUint32(4 + i * 4, true));
  const tailLen = view.getUint32(4 + COMPACT_GEOMETRY_COUNTS * 4, true);
  const [segE, segA, segC, segFold, auxE, auxA, auxC, pt, circD, circA, circC] = counts;

  const expected =
    COMPACT_GEOMETRY_HEADER_U32S * 4 +
    tailLen +
    (segE + auxE + pt + circD) * 8 +
    (segA + auxA + circA + segFold) * 4 +
    segC +
    auxC +
    circC;
  if (buffer.byteLength !== expected) {
    fail(`compact geometry: length mismatch (expected ${expected}, got ${buffer.byteLength})`);
  }

  let offset = COMPACT_GEOMETRY_HEADER_U32S * 4;
  const tail = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, offset, tailLen))
  ) as CpGeometryTransport['tail'];
  offset += tailLen;

  // `slice` returns a fresh, 0-aligned ArrayBuffer so the typed-array views are valid.
  const f64 = (count: number): Float64Array => {
    const array = new Float64Array(buffer.slice(offset, offset + count * 8));
    offset += count * 8;
    return array;
  };
  const i32 = (count: number): Int32Array => {
    const array = new Int32Array(buffer.slice(offset, offset + count * 4));
    offset += count * 4;
    return array;
  };
  const u8 = (count: number): Uint8Array => {
    const array = new Uint8Array(buffer.slice(offset, offset + count));
    offset += count;
    return array;
  };
  const u32 = (count: number): Uint32Array => {
    const array = new Uint32Array(buffer.slice(offset, offset + count * 4));
    offset += count * 4;
    return array;
  };

  // Property order is the read order: each helper advances the shared offset, so
  // these must stay in the encoder's field order.
  return {
    segEndpoints: f64(segE),
    segAttr: i32(segA),
    segCustomColor: u8(segC),
    segFoldMagnitude: u32(segFold),
    auxEndpoints: f64(auxE),
    auxAttr: i32(auxA),
    auxCustomColor: u8(auxC),
    pointCoords: f64(pt),
    circleData: f64(circD),
    circleAttr: i32(circA),
    circleCustomColor: u8(circC),
    tail,
  };
}

function toPlainGeometry(geometry: CpGeometryTransport): PlainCompactGeometry {
  return {
    segEndpoints: Array.from(geometry.segEndpoints),
    segAttr: Array.from(geometry.segAttr),
    // Empty means "every segment is classic", which is the common case — not
    // all-zero. Absent entirely would fail the Rust struct's deserialization.
    segFoldMagnitude: Array.from(geometry.segFoldMagnitude ?? []),
    segCustomColor: Array.from(geometry.segCustomColor),
    auxEndpoints: Array.from(geometry.auxEndpoints),
    auxAttr: Array.from(geometry.auxAttr),
    auxCustomColor: Array.from(geometry.auxCustomColor),
    pointCoords: Array.from(geometry.pointCoords),
    circleData: Array.from(geometry.circleData),
    circleAttr: Array.from(geometry.circleAttr),
    circleCustomColor: Array.from(geometry.circleCustomColor),
    tail: geometry.tail,
  };
}

/**
 * Encode compact geometry in the layout {@link decodeCompactGeometryBytes}
 * reads, which is Rust's `CompactGeometry::from_bytes`. How undo and redo send
 * a crease pattern to the native engine: on a canvas of half a million creases,
 * one copy of the arrays into a buffer, where JSON arrays of every coordinate
 * cost a stringify on this thread and a parse on the other. Exported for tests.
 *
 * The arrays are copied in platform byte order, as the decoder reads them out:
 * little-endian, on every platform the desktop app ships for.
 */
export function encodeCompactGeometryBytes(geometry: CpGeometryTransport): Uint8Array {
  const tail = new TextEncoder().encode(JSON.stringify(geometry.tail));
  // The encoder's field order, which is also the order of the counts.
  const sections: (Float64Array | Int32Array | Uint32Array | Uint8Array)[] = [
    geometry.segEndpoints,
    geometry.segAttr,
    geometry.segCustomColor,
    geometry.segFoldMagnitude ?? new Uint32Array(0),
    geometry.auxEndpoints,
    geometry.auxAttr,
    geometry.auxCustomColor,
    geometry.pointCoords,
    geometry.circleData,
    geometry.circleAttr,
    geometry.circleCustomColor,
  ];
  let length = COMPACT_GEOMETRY_HEADER_U32S * 4 + tail.byteLength;
  for (const section of sections) length += section.byteLength;
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, COMPACT_GEOMETRY_MAGIC, true);
  sections.forEach((section, index) => view.setUint32(4 + index * 4, section.length, true));
  view.setUint32(4 + COMPACT_GEOMETRY_COUNTS * 4, tail.byteLength, true);
  let offset = COMPACT_GEOMETRY_HEADER_U32S * 4;
  bytes.set(tail, offset);
  offset += tail.byteLength;
  for (const section of sections) {
    bytes.set(new Uint8Array(section.buffer, section.byteOffset, section.byteLength), offset);
    offset += section.byteLength;
  }
  return bytes;
}

/** The kernel's `SelectedLines` as the native commands carry it: JSON arrays. */
interface PlainSelectedLines {
  ids: number[];
  values: number[];
}

function selectedLinesFromPlain(lines: PlainSelectedLines): OristudioCpSelectedLines {
  return { ids: Uint32Array.from(lines.ids), values: Int32Array.from(lines.values) };
}

export function createOristudioCpNativeClient(sessionId?: number): OristudioCpWorkerApi {
  const sessionCall = call;
  // All methods, including the temporary text export helpers, share this session.
  const callSession = <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
    sessionCall<T>(command, { ...args, ...(sessionId === undefined ? {} : { sessionId }) });
  async function setTextsNative(handle: number, texts: FlatText[]): Promise<void> {
    const coords = new Array<number>(texts.length * 2);
    for (let i = 0; i < texts.length; i += 1) {
      coords[i * 2] = texts[i].x;
      coords[i * 2 + 1] = texts[i].y;
    }
    return callSession('cp_set_texts', {
      handle,
      coords,
      texts: texts.map((entry) => entry.text),
    });
  }

  /**
   * Native mirror of the worker's `exportWithTexts`: populate the kernel's text
   * elements from the flattened rich-text boxes, export, then clear them again.
   * The kernel `texts` vec is only the Oriedita interchange representation, so it
   * stays empty during a session and is loaded transiently around an export.
   */
  async function exportWithTexts(
    handle: number,
    texts: FlatText[],
    exporter: () => Promise<string>
  ): Promise<string> {
    await setTextsNative(handle, texts);
    try {
      return await exporter();
    } finally {
      await setTextsNative(handle, []);
    }
  }

  return {
    /**
     * No-op: the native transport carries the run id on the fold command itself
     * and stops it through `cp_fold_cancel`, so there is no shared buffer to
     * adopt. Present because `OristudioCpWorkerApi` is the lockstep contract
     * between the two clients — a cancellation surface on one and not the other
     * is exactly the drift that type is there to catch.
     */
    async setCancelBuffer(): Promise<void> {},
    async operationDescriptors(): Promise<OristudioCpOperationDescriptor[]> {
      return callSession('cp_operation_descriptors');
    },
    async loadCp(text: string, title = ''): Promise<number> {
      return callSession('cp_load_cp', { text, title });
    },
    async loadFold(text: string, title = ''): Promise<number> {
      return callSession('cp_load_fold', { text, title });
    },
    async loadFoldFile(text: string): Promise<number> {
      return callSession('cp_load_fold_file', { text });
    },
    async loadOri(text: string, acceptUnknownVersion = false): Promise<number> {
      return callSession('cp_load_ori', { text, acceptUnknownVersion });
    },
    async loadOrh(text: string): Promise<number> {
      return callSession('cp_load_orh', { text });
    },
    async loadDocument(document: OristudioCpDocumentSnapshot): Promise<number> {
      return callSession('cp_load_document', { document });
    },
    async restoreDocument(handle: number, document: OristudioCpDocumentSnapshot): Promise<void> {
      return callSession('cp_restore_document', { handle, document });
    },
    async snapshot(handle: number): Promise<OristudioCpDocumentSnapshot> {
      return callSession('cp_document_snapshot', { handle });
    },
    async documentGeometry(handle: number): Promise<CpGeometryTransport> {
      const buffer = await callSession<ArrayBuffer>('cp_document_geometry', { handle });
      return decodeCompactGeometryBytes(buffer);
    },
    /**
     * Undo and redo: the geometry as the raw request body, and so the handle
     * and session as headers, since a raw body carries no arguments.
     */
    async restoreFromCompact(handle: number, geometry: CpGeometryTransport): Promise<void> {
      return call('cp_restore_from_compact', encodeCompactGeometryBytes(geometry), {
        headers: {
          'x-handle': String(handle),
          ...(sessionId === undefined ? {} : { 'x-session-id': String(sessionId) }),
        },
      });
    },
    async sheetIndex(handle: number): Promise<CpSheetIndexTransport> {
      return decodeSheetIndexBytes(await callSession<ArrayBuffer>('cp_sheet_index', { handle }));
    },
    async summary(handle: number): Promise<OristudioCpDocumentSummary> {
      return callSession('cp_document_summary', { handle });
    },
    async executeCommand(
      handle: number,
      operationId: OristudioCpOperationId,
      payload: OristudioCpCommandPayload = {}
    ): Promise<OristudioCpCommandResult> {
      return callSession('cp_execute_command', { handle, operation: operationId, payload });
    },
    async previewCommand(
      handle: number,
      operationId: OristudioCpOperationId,
      payload: OristudioCpCommandPayload = {}
    ): Promise<OristudioCpCommandPreview> {
      return callSession('cp_preview_command', { handle, operation: operationId, payload });
    },
    async executeSelectionCommand(
      handle: number,
      operationId: OristudioCpOperationId,
      payload: OristudioCpCommandPayload = {}
    ): Promise<OristudioCpSelectionCommandResult> {
      const outcome = await callSession<{
        result: OristudioCpCommandResult;
        before: PlainSelectedLines;
        after: PlainSelectedLines;
      }>('cp_execute_selection_command', { handle, operation: operationId, payload });
      return {
        result: outcome.result,
        before: selectedLinesFromPlain(outcome.before),
        after: selectedLinesFromPlain(outcome.after),
      };
    },
    async setSelectedLines(
      handle: number,
      lines: OristudioCpSelectedLines
    ): Promise<OristudioCpSelectedLines> {
      const replaced = await callSession<PlainSelectedLines>('cp_set_selected_lines', {
        handle,
        lines: { ids: Array.from(lines.ids), values: Array.from(lines.values) },
      });
      return selectedLinesFromPlain(replaced);
    },
    async insertLineSegments(handle: number, segments: OristudioCpLineSegment[]): Promise<number> {
      return callSession('cp_insert_line_segments', { handle, segments });
    },
    async deselectAll(handle: number): Promise<number> {
      return callSession('cp_deselect_all', { handle });
    },
    async appendDisjoint(
      handle: number,
      parts: CpGeometryTransport[],
      replaceStarter: boolean
    ): Promise<[number, number][]> {
      return callSession('cp_append_disjoint', {
        handle,
        parts: parts.map(toPlainGeometry),
        replaceStarter,
      });
    },
    async importAdd(handle: number, importedHandle: number): Promise<number> {
      return callSession('cp_import_add', { handle, importedHandle });
    },
    async replaceLineSegments(
      handle: number,
      lineIds: number[],
      segments: OristudioCpLineSegment[]
    ): Promise<number> {
      return callSession('cp_replace_line_segments', { handle, lineIds, segments });
    },
    /** `runId` names the cancellable run; 0 means "not cancellable". */
    async foldFigure(
      handle: number,
      startingFaceId = 1,
      order: OristudioCpEstimationOrder = 'Order5',
      model?: OristudioCpFoldedFigureModel,
      selectedLineIds: number[] = [],
      runId = 0
    ): Promise<OristudioCpFoldedFigureResult> {
      if (selectedLineIds.length > 0) {
        return callSession('cp_folded_figure_fold_selected', {
          documentHandle: handle,
          selectedLineIds,
          startingFaceId,
          order,
          model: model ?? null,
          runId,
        });
      }
      return callSession('cp_folded_figure_fold', {
        documentHandle: handle,
        startingFaceId,
        order,
        model: model ?? null,
        runId,
      });
    },
    async foldedFigureSnapshot(handle: number): Promise<OristudioCpFoldedFigureSnapshot> {
      return callSession('cp_folded_figure_snapshot', { handle });
    },
    async foldedFigureRenderSnapshot(
      handle: number,
      displayStyle?: OristudioCpFoldedFigureSnapshot['display_style'],
      options?: OristudioCpFoldedFigureRenderOptions
    ): Promise<OristudioCpFoldedRenderSnapshot | null> {
      return callSession('cp_folded_figure_render_snapshot', {
        handle,
        displayStyle: displayStyle ?? null,
        options: options ?? null,
      });
    },
    async foldedFigurePaperScene(
      handle: number,
      documentHandle?: number | null
    ): Promise<OristudioCpFoldedPaperScene | null> {
      return callSession('cp_folded_figure_paper_scene', {
        handle,
        documentHandle: documentHandle ?? null,
      });
    },
    async setFoldedFigureModel(
      handle: number,
      model: OristudioCpFoldedFigureModel
    ): Promise<OristudioCpFoldedFigureSnapshot> {
      return callSession('cp_folded_figure_set_model', { handle, model });
    },
    async duplicateFoldedFigure(handle: number): Promise<OristudioCpFoldedFigureResult> {
      return callSession('cp_folded_figure_duplicate', { handle });
    },
    async foldFigureAnother(handle: number, runId = 0): Promise<OristudioCpFoldedFigureSnapshot> {
      return callSession('cp_folded_figure_fold_another', { handle, runId });
    },
    async foldFigureToCase(
      handle: number,
      objective: number,
      initialOrder: OristudioCpEstimationOrder = 'Order5',
      runId = 0
    ): Promise<OristudioCpFoldedFigureBatchResult> {
      return callSession('cp_folded_figure_fold_to_case', {
        handle,
        objective,
        initialOrder,
        runId,
      });
    },
    async foldedFigureSource(
      handle: number,
      documentHandle?: number | null
    ): Promise<OristudioCpFoldSource> {
      return callSession('cp_folded_figure_source', {
        handle,
        documentHandle: documentHandle ?? null,
      });
    },
    async foldSourceOfSelection(
      handle: number,
      selectedLineIds: number[],
      startingFaceId = 1
    ): Promise<OristudioCpFoldSource> {
      return callSession('cp_fold_source_of_selection', {
        documentHandle: handle,
        selectedLineIds,
        startingFaceId,
      });
    },
    async startingFaceAt(
      handle: number,
      selectedLineIds: number[],
      spot?: Point | null
    ): Promise<OristudioCpHeldFace | null> {
      return callSession('cp_starting_face_at', {
        documentHandle: handle,
        selectedLineIds,
        spot: spot ?? null,
      });
    },
    async foldSourceHeldAt(
      source: OristudioCpFoldSource,
      spot?: Point | null
    ): Promise<OristudioCpHeldSource | null> {
      return callSession('cp_fold_source_held_at', { source, spot: spot ?? null });
    },
    /** `relations` crosses as a number array: the command takes `Vec<u32>`. */
    async foldFigureWithOrder(
      source: OristudioCpFoldSource,
      relations: Uint32Array,
      model?: OristudioCpFoldedFigureModel,
      runId = 0
    ): Promise<OristudioCpFoldWithOrderResult> {
      return callSession('cp_folded_figure_fold_with_order', {
        source,
        relations: Array.from(relations),
        model: model ?? null,
        runId,
      });
    },
    async foldedFigureDigest(handle: number): Promise<string> {
      return callSession('cp_folded_figure_digest', { handle });
    },
    async fold3d(
      handle: number,
      selectedLineIds: number[],
      startingFaceId = 1,
      model?: OristudioCpFoldedFigureModel,
      runId = 0
    ): Promise<OristudioCpFold3dFoldResult> {
      return callSession('cp_folded_figure_fold_3d', {
        documentHandle: handle,
        selectedLineIds,
        startingFaceId,
        model: model ?? null,
        runId,
      });
    },
    async fold3dWithOrder(
      handle: number,
      selectedLineIds: number[],
      startingFaceId: number,
      order: OristudioCpFold3dGivenOrder,
      model?: OristudioCpFoldedFigureModel,
      runId = 0
    ): Promise<OristudioCpFold3dFoldResult> {
      return callSession('cp_folded_figure_fold_3d_with_order', {
        documentHandle: handle,
        selectedLineIds,
        startingFaceId,
        order,
        model: model ?? null,
        runId,
      });
    },
    async fold3dAnother(handle: number, runId = 0): Promise<OristudioCpFold3dStepResult> {
      return callSession('cp_folded_figure_3d_fold_another', { handle, runId });
    },
    async duplicateFolded3dFigure(handle: number): Promise<OristudioCpFold3dFoldResult> {
      return callSession('cp_folded_figure_3d_duplicate', { handle });
    },
    async folded3dAuxLines(
      handle: number,
      documentHandle: number
    ): Promise<OristudioCpFolded3dAuxLines> {
      return callSession('cp_folded_figure_3d_aux_lines', { handle, documentHandle });
    },
    async freeFoldedFigure(handle: number): Promise<void> {
      return callSession('cp_free_folded_figure', { handle });
    },
    async exportCp(handle: number): Promise<string> {
      return callSession('cp_export_cp', { handle });
    },
    async exportFold(handle: number, texts: FlatText[] = []): Promise<string> {
      return exportWithTexts(handle, texts, () => callSession('cp_export_fold', { handle }));
    },
    async exportFoldLines(handle: number, lineIds: readonly number[]): Promise<string> {
      return callSession('cp_export_fold_lines', { handle, lineIds: [...lineIds] });
    },
    /** `foldedHandles` names the 3D figures to write as `foldedForm` frames. */
    async exportFoldFile(
      handle: number,
      texts: FlatText[] = [],
      foldedHandles: number[] = []
    ): Promise<string> {
      return exportWithTexts(handle, texts, () =>
        callSession('cp_export_fold_file', { handle, foldedHandles })
      );
    },
    async exportOri(handle: number, texts: FlatText[] = []): Promise<string> {
      return exportWithTexts(handle, texts, () => callSession('cp_export_ori', { handle }));
    },
    async exportOrh(handle: number, texts: FlatText[] = []): Promise<string> {
      return exportWithTexts(handle, texts, () => callSession('cp_export_orh', { handle }));
    },
    async exportShareLink(handle: number): Promise<string> {
      return callSession('cp_export_share', { handle });
    },
    async loadShareLink(payload: string): Promise<number> {
      return callSession('cp_load_share', { payload });
    },
    async setTexts(handle: number, texts: FlatText[]): Promise<void> {
      return setTextsNative(handle, texts);
    },
    async placeCircles(
      handle: number,
      sourceBounds: readonly [number, number, number, number],
      circles: readonly SendToEditCircle[]
    ): Promise<void> {
      const coords = new Array<number>(circles.length * 2);
      const radii = new Array<number>(circles.length);
      for (let i = 0; i < circles.length; i += 1) {
        coords[i * 2] = circles[i].cx;
        coords[i * 2 + 1] = circles[i].cy;
        radii[i] = circles[i].r;
      }
      return callSession('cp_place_circles', {
        handle,
        sourceBounds: [...sourceBounds],
        coords,
        radii,
      });
    },
    async freeDocument(handle: number): Promise<void> {
      return callSession('cp_free_document', { handle });
    },
  };
}
