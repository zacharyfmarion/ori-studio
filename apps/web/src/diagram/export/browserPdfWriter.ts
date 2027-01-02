/**
 * The PDF writer in the browser and the desktop webview: the wasm bridge in a
 * worker of its own, started for one export and ended after it, so its memory
 * (the pages, the fonts, the document) goes with it. Stopping an export ends
 * the worker where it stands.
 */
import { inWorker, WorkerCrash } from '../../lib/inWorker';
import type { DiagramPdfWorkerApi } from '../../workers/diagramPdfWorker';
import type { PdfWriter } from './diagramPdf';

/** A failure the writer reported, by its bridge's `code`: `text` for text it would not print as set. */
export class DiagramPdfError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'DiagramPdfError';
  }
}

export const browserPdfWriter: PdfWriter = async (pages, fonts, options, signal) => {
  const start = () =>
    new Worker(new URL('../../workers/diagramPdfWorker.ts', import.meta.url), { type: 'module' });
  try {
    return await inWorker<DiagramPdfWorkerApi, Uint8Array>(
      { name: 'diagram-pdf', start, signal },
      (writer) => writer.pagesToPdf(pages, fonts, options)
    );
  } catch (error) {
    if (error instanceof WorkerCrash) throw new DiagramPdfError('crashed', error.message);
    const envelope = error as { code?: unknown; message?: unknown } | null;
    throw typeof envelope?.code === 'string'
      ? new DiagramPdfError(envelope.code, String(envelope.message ?? ''))
      : error;
  }
};
