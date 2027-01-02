/**
 * Sequences folded by the real engine, for tests of what the Diagram makes of
 * them. They are skipped where the bridge has not been built; CI builds it
 * first.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { initialFoldReaderState } from '../../fold/document/foldReaderState';
import type { FoldSequenceDocument } from '../../fold/document/foldSequenceDocument';
import { readFoldSequences } from '../../fold/document/foldSequenceFile';
import { foldStepTree, pathTo } from '../../fold/document/foldStepTree';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../../fold/engine/foldEngineCompoundCalls';
import { createFoldEngineMotionCalls } from '../../fold/engine/foldEngineMotionCalls';
import { createFoldEngineRecogniseCalls } from '../../fold/engine/foldEngineRecogniseCalls';
import { flatSceneOf } from '../../fold/engine/foldEngineWire';
import { foldCursorReady } from '../../fold/io/foldSessionWaits';
import { createFoldSession, type FoldSession } from '../../fold/session/foldSession';
import {
  inProcessFoldRuntime,
  memoryFoldDocument,
  type InProcessFoldRuntime,
} from '../../fold/session/foldSession.fixtures';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import type { FoldedState } from './foldedStates.fixtures';

const WASM = resolve('src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');

export const hasFoldEngine = existsSync(WASM);

/** One of the files in `tests/fixtures/fold-examples`. */
export function foldExample(name: string): FoldSequenceDocument {
  const text = readFileSync(resolve('../../tests/fixtures/fold-examples', name), 'utf8');
  return readFoldSequences(parseNativeProjectFile(text).workspace.foldSequences)[0]!.document;
}

export interface FoldedByEngine {
  session: FoldSession;
  runtime: InProcessFoldRuntime;
}

/** All of a sequence folded. Its session is the caller's to dispose of. */
export async function foldedByEngine(sequence: FoldSequenceDocument): Promise<FoldedByEngine> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const runtime = inProcessFoldRuntime(() => {
    const engine = new wasm.FoldEngine();
    const calls = createFoldEngineCalls(engine);
    return {
      ...calls,
      ...createFoldEngineCompoundCalls(engine),
      ...createFoldEngineMotionCalls(engine, calls.foldsMade),
      ...createFoldEngineRecogniseCalls(engine),
    };
  }, wasm.fold_engine_version());
  const document = memoryFoldDocument({
    held: { document: sequence, readOnlyRaw: null },
    reader: initialFoldReaderState(sequence.id),
  });
  const session = createFoldSession({ document, runtime });
  session.retain();
  for (const { id } of sequence.steps) await foldCursorReady(session, id, 'read');
  return { session, runtime };
}

/** A state of a sequence, by the step that folds to it. */
export interface NamedState extends FoldedState {
  id: string | null;
}

/** The sheet and what each fold on the way to a sequence's last one leaves, all of it flat. */
export async function flatStatesOf(
  folded: FoldSession,
  { steps }: FoldSequenceDocument
): Promise<NamedState[]> {
  const states: NamedState[] = [];
  const way = pathTo(foldStepTree(steps), steps.at(-1)!.id)!;
  for (const id of [null, ...way.map((step) => step.id)]) {
    const read = await folded.withNode(id, (engine, state) =>
      Promise.all([engine.scene(state), engine.summary(state)])
    );
    if (read.status !== 'answered') throw new Error(`no scene for ${id}`);
    const [shown, summary] = read.value;
    states.push({ id, scene: flatSceneOf(shown)!, summary });
  }
  return states;
}
