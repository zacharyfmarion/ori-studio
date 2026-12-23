import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fetchDocumentAndGeometry } from '../../cp-editor/cpDocumentBinding';
import type { CpEditorDraft } from '../../cp-editor/cpEditorGateway';
import {
  inProcessClient,
  startCpKernel,
  wasmAvailable as cpAvailable,
} from '../../cp-editor/inProcessCpKernel.testSupport';
import { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import type { CpClient } from '../../engines/cpTaskSession';
import {
  SQUARE_PAPER,
  type FoldOp,
  type FoldPaper,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import { createFoldEngineCalls, type FoldEngineCalls } from '../engine/foldEngineCalls';
import {
  createFoldEngineCompoundCalls,
  type FoldEngineCompoundCalls,
} from '../engine/foldEngineCompoundCalls';
import { createFoldEngineIoCalls, type FoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import type { FoldEngineOutcome } from '../engine/foldEngineWire';
import { drawnChanges, type DrawnChanges } from './drawnChanges';
import { readStepPattern } from './stepPattern';

/**
 * Drawing on a step's pattern with the real engines: the pattern read as the
 * modal reads it, lines drawn, cut and coloured by the crease pattern kernel as
 * the modal's tools do it, and what changed folded by Fold's engine.
 */
const FOLD_WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
export const enginesAvailable = cpAvailable && existsSync(FOLD_WASM);

export type At = readonly [x: number, y: number];
type Color = 'Red1' | 'Blue2' | 'Cyan3' | 'Black0' | 'None';

export function landed<T>(outcome: FoldEngineOutcome<T>): T {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome.refusal)}`);
  return outcome;
}

type FoldCalls = FoldEngineCalls & FoldEngineCompoundCalls & FoldEngineIoCalls;

/** Makes a Fold engine, as often as it is asked to. */
export async function startFoldEngine(): Promise<{ make: () => FoldCalls; version: number }> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(FOLD_WASM) });
  const make = () => {
    const engine = new wasm.FoldEngine();
    return {
      ...createFoldEngineCalls(engine),
      ...createFoldEngineCompoundCalls(engine),
      ...createFoldEngineIoCalls(engine),
    };
  };
  return { make, version: wasm.fold_engine_version() };
}

export const startCpClient = async (): Promise<CpClient> =>
  inProcessClient(await startCpKernel()) as unknown as CpClient;

export async function startEngines() {
  const fold = (await startFoldEngine()).make();
  const client = await startCpClient();

  /** The flat sheet. */
  const sheet = (paper: FoldPaper = SQUARE_PAPER) => landed(fold.sheet(paper)).state;
  const apply = (state: number, op: FoldOp) => landed(fold.apply(state, op)).state;

  /** The Collapse `changes` makes of a state, in its first layer order. */
  const collapse = (state: number, changes: DrawnChanges): number => {
    const opened = landed(fold.collapseOpen(state, changes));
    const choice = opened.components.map(() => 0);
    const { op } = landed(fold.collapseOp(opened.import, choice));
    fold.releaseImports([opened.import]);
    return apply(state, op);
  };

  const open = async (state: number): Promise<Drawing> => {
    const { document } = await readStepPattern(client, fold.sendToEdit(state).text);
    return drawOn(client, document, fold.summary(state).sheet);
  };

  return { fold, client, sheet, apply, collapse, open };
}

/** A pattern being drawn on, in sheet coordinates: the sheet's lower left corner is (0, 0), y up. */
export interface Drawing {
  readonly opened: OristudioCpDocumentSnapshot;
  /** Draw a line, as the Line tool does: it is cut where it meets others, and cuts them. */
  line(color: Color, a: At, b: At, degrees?: number): Promise<void>;
  /** Colour the lines whose middles are at these points, or take them away. */
  recolor(color: Color, ...at: At[]): Promise<void>;
  setAngle(degrees: number, ...at: At[]): Promise<void>;
  erase(...at: At[]): Promise<void>;
  /** Put lines in as they are, cutting nothing: what a paste of a pattern leaves. */
  paste(...lines: [Color, At, At][]): Promise<void>;
  changes(): Promise<DrawnChanges>;
  document(): Promise<OristudioCpDocumentSnapshot>;
  /** The drawing as the modal hands it over. */
  draft(from?: CpEditorDraft['from']): Promise<CpEditorDraft>;
}

/** Draw on `opened`, the pattern of the sheet with this `outline`. */
export async function drawOn(
  client: CpClient,
  opened: OristudioCpDocumentSnapshot,
  outline: readonly SheetPoint[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
): Promise<Drawing> {
  const handle = await client.loadDocument(opened);
  const edges = opened.crease_pattern.line_segments
    .filter(({ color }) => color === 'Black0')
    .flatMap(({ a, b }) => [a, b]);
  const height = Math.max(...outline.map(([, y]) => y)) - Math.min(...outline.map(([, y]) => y));
  const bottom = Math.max(...edges.map(({ y }) => y));
  const left = Math.min(...edges.map(({ x }) => x));
  const scale = (bottom - Math.min(...edges.map(({ y }) => y))) / height;
  const point = ([x, y]: At) => ({ x: left + x * scale, y: bottom - y * scale });

  const document = async () => (await fetchDocumentAndGeometry(client, handle)).document;
  const sheetIndex = async () => new CpSheetIndex(await client.sheetIndex(handle));
  const lines = async () => (await document()).crease_pattern.line_segments;
  const idsAt = async (at: readonly At[]) => {
    const middles = (await lines()).map(({ a, b }) => [(a.x + b.x) / 2, (a.y + b.y) / 2]);
    return at.map((wanted) => {
      const { x, y } = point(wanted);
      const index = middles.findIndex(([mx, my]) => Math.hypot(mx! - x, my! - y) < 1e-6);
      if (index < 0) throw new Error(`No line has its middle at ${wanted.join()}`);
      return index + 1;
    });
  };
  const run = async (operation: Parameters<CpClient['executeCommand']>[1], payload: object) => {
    await client.executeCommand(handle, operation, payload);
  };
  return {
    opened,
    line: (color, a, b, degrees) =>
      run('DrawCreaseFree', {
        points: [point(a), point(b)],
        line_color: color,
        ...(degrees === undefined ? {} : { active_fold_magnitude_degrees: degrees }),
      }),
    recolor: async (color, ...at) =>
      run('CreaseSetLineColor', { line_ids: await idsAt(at), line_color: color }),
    setAngle: async (degrees, ...at) =>
      run('CreaseSetFoldAngle', { line_ids: await idsAt(at), fold_magnitude_degrees: degrees }),
    erase: async (...at) => run('LineSegmentDelete', { line_ids: await idsAt(at) }),
    paste: async (...added) => {
      const like = (await lines())[0]!;
      await client.insertLineSegments(
        handle,
        added.map(([color, a, b]): OristudioCpLineSegment => ({
          ...like,
          color,
          a: point(a),
          b: point(b),
        }))
      );
    },
    changes: async () => {
      const sheets = await sheetIndex();
      return drawnChanges(
        opened,
        await document(),
        outline,
        (index) => sheets.sheetOfLine(index + 1) >= 0
      );
    },
    document,
    draft: async (from = 'start') => ({
      document: await document(),
      sheets: await sheetIndex(),
      from,
      changed: true,
      withKernel: (work) => work(client),
    }),
  };
}
