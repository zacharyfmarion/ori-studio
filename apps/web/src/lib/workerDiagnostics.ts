/**
 * Failure reporting for the app's Web Workers.
 *
 * Every engine runs in a worker behind comlink, and comlink's proxy only
 * settles when the worker answers. So a worker that dies — a wasm trap, an OOM,
 * a module that fails to load — leaves every in-flight call pending forever:
 * the surface sits on its spinner and nothing ever says why. None of the six
 * workers listened for `error` or `messageerror` before this.
 *
 * The runtime modules that own the workers deliberately do not import the
 * store, so this uses the same registered-sink indirection as
 * `registerDesignVariantSource` in `layoutStore`: the app registers a sink at
 * startup, and until it does, failures still reach the console.
 */

export type WorkerName =
  | 'treemaker'
  | 'oristudio-cp'
  | 'oristudio-bp'
  | 'oristudio-bp-optimizer'
  | 'simulator'
  | 'cp-detect'
  /** One exact solve, spawned per run and terminated to cancel it. */
  | 'cp-exact-solve'
  /** One ReferenceFinder database per worker; see store/workspaceStore/referenceFinderRuntime.ts. */
  | 'reference-finder'
  /** The precrease planner bridge; see store/workspaceStore/precreaseRuntime.ts. */
  | 'precrease'
  /** The Fold engine's bridge; see store/workspaceStore/foldSequenceRuntime.ts. */
  | 'fold-sequence'
  /** The Fold video window's preview and its file; see fold/video/foldVideoStudioClient.ts. */
  | 'fold-video'
  /** A Layer order engine: the dialog's session and its count, or a host's; see layer-order/engine/layerOrderRuntime.ts. */
  | 'layer-order'
  /** One diagram PDF, spawned per export and terminated after it; see diagram/export/browserPdfWriter.ts. */
  | 'diagram-pdf'
  /** One web page of a diagram, as one PDF is; see diagram/webPage/writeWebPage.ts. */
  | 'diagram-web-page'
  | 'cp-task'
  | 'defox-import';

export interface WorkerFailure {
  worker: WorkerName;
  /** `error` is a dead worker; `messageerror` is a message it could not deserialize. */
  kind: 'error' | 'messageerror';
  message: string;
  /**
   * The worker never ran: its `error` is a plain event, not an `ErrorEvent`.
   * The HTML spec fires one at a worker whose script, or a module it imports,
   * could not be fetched or parsed (offline, a deploy that removed it), and an
   * `ErrorEvent` for an exception thrown while it runs. Always said by
   * {@link attachWorkerDiagnostics}; a failure an owner makes up itself (a
   * build that failed inside a live worker) leaves it out.
   */
  loadFailed?: boolean;
}

/** Stable error code for a worker failure, e.g. `worker_oristudio_cp`. */
export function workerErrorCode(worker: WorkerName): string {
  return `worker_${worker.replace(/-/g, '_')}`;
}

type WorkerFailureSink = (failure: WorkerFailure) => void;

let sink: WorkerFailureSink | null = null;

export function registerWorkerFailureSink(next: WorkerFailureSink | null): void {
  sink = next;
}

function describeWorkerEvent(event: Event): string {
  if (event instanceof ErrorEvent && event.message) return event.message;
  return event.type === 'messageerror'
    ? 'The worker sent a message that could not be deserialized.'
    : 'The worker stopped unexpectedly.';
}

/**
 * Listen for a worker's terminal failures. Returns a disposer; call it when the
 * worker is terminated so a replacement worker's listeners are the only live
 * ones.
 *
 * `observe` is for the module that *owns* the worker, as distinct from the app's
 * single reporting `sink` (registered by `App.tsx` for the error toast). Both
 * run: the sink tells the user, the observer lets the owner drop its dead client
 * so the next call spawns a replacement. Two consumers, one set of listeners —
 * the alternative was a second pair of `error` handlers on every worker.
 *
 * An owner that tells the user itself answers `'handled'`, and the sink is
 * not told: the Layer order engine's worker the browser failed to load
 * (offline) is the dialog's lost state or a host's toast, never "The worker
 * stopped unexpectedly." as well.
 */
export function attachWorkerDiagnostics(
  worker: Worker,
  name: WorkerName,
  observe?: (failure: WorkerFailure) => void | 'handled'
): () => void {
  const report = (kind: WorkerFailure['kind']) => (event: Event) => {
    const failure: WorkerFailure = {
      worker: name,
      kind,
      message: describeWorkerEvent(event),
      loadFailed: kind === 'error' && !(event instanceof ErrorEvent),
    };
    console.error(`[ori-studio] worker "${name}" ${kind}`, event);
    let handled = false;
    try {
      handled = observe?.(failure) === 'handled';
    } catch {
      // An owner that throws while dropping its client must not stop the user
      // from being told the worker died.
    }
    if (handled) return;
    try {
      sink?.(failure);
    } catch {
      // A failing sink must not mask the worker failure it was reporting.
    }
  };

  const onError = report('error');
  const onMessageError = report('messageerror');

  worker.addEventListener('error', onError);
  worker.addEventListener('messageerror', onMessageError);

  return () => {
    worker.removeEventListener('error', onError);
    worker.removeEventListener('messageerror', onMessageError);
  };
}
