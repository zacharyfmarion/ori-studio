/**
 * A video's studio, in a worker of its own (`workers/foldVideoWorker.ts`):
 * started for one window and ended with it.
 */
import { proxy, transfer, wrap } from 'comlink';
import { attachWorkerDiagnostics } from '../../lib/workerDiagnostics';
import { foldMovingPaperBuffers } from '../engine/foldEngineMotionWire';
import type { FoldVideoStudio, FoldVideoStudioClient } from './foldVideo';

export function startFoldVideoStudio(): FoldVideoStudioClient {
  const worker = new Worker(new URL('../../workers/foldVideoWorker.ts', import.meta.url), {
    type: 'module',
  });
  const remote = wrap<FoldVideoStudio>(worker);

  /** How each call under way is told that no answer will come: a worker that is gone says nothing. */
  const waiting = new Set<(reason: Error) => void>();
  let over: Error | null = null;
  const finish = (reason: Error) => {
    if (over) return;
    over = reason;
    detach();
    worker.terminate();
    for (const reject of [...waiting]) reject(reason);
  };
  const detach = attachWorkerDiagnostics(worker, 'fold-video', (failure) => {
    finish(new Error(failure.message));
    // The window says so itself.
    return 'handled';
  });
  // Unheard here, it would reach the page, whose own message would say it a second time.
  worker.addEventListener('error', (event) => event.preventDefault());
  const ask = <T>(call: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      if (over) {
        reject(over);
        return;
      }
      waiting.add(reject);
      const answered = () => waiting.delete(reject);
      call().then(resolve, reject).finally(answered);
    });

  return {
    studio: {
      open: (script) => ask(() => remote.open(script)),
      addStep: (step, read) => {
        const papers = [read.opening ?? null, ...read.legs].flatMap((one) =>
          one?.paper ? foldMovingPaperBuffers(one.paper) : []
        );
        return ask(() => remote.addStep(step, transfer(read, papers)));
      },
      spans: () => ask(() => remote.spans()),
      addDrawing: (step, drawing) => {
        const pictures = [drawing.paper, drawing.marks].flatMap((picture) => picture ?? []);
        return ask(() => remote.addDrawing(step, transfer(drawing, pictures)));
      },
      draw: (picture) => ask(() => remote.draw(picture)),
      canRecord: (size) => ask(() => remote.canRecord(size)),
      record: (recording, onProgress) => ask(() => remote.record(recording, proxy(onProgress))),
      stop: () => ask(() => remote.stop()),
    },
    end: () => finish(new DOMException('The video was closed.', 'AbortError')),
  };
}
