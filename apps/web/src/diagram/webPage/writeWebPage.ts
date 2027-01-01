/** Writes a page as a file, where the app's window does not wait for it: a long diagram's takes seconds. */
import { inWorker } from '../../lib/inWorker';
import type { WebPageWorkerApi } from '../../workers/webPageWorker';
import type { ScriptInFile, WebPage } from './webPageFile';

export interface WrittenPage {
  file: Blob;
  /** What comes after its head, for a preview to have as well. */
  body: string;
}

export type WriteWebPage = (
  page: WebPage,
  script: ScriptInFile,
  signal: AbortSignal
) => Promise<WrittenPage>;

export const writeWebPage: WriteWebPage = (page, script, signal) =>
  inWorker<WebPageWorkerApi, WrittenPage>(
    {
      name: 'diagram-web-page',
      start: () =>
        new Worker(new URL('../../workers/webPageWorker.ts', import.meta.url), { type: 'module' }),
      signal,
    },
    (writer) => writer.write(page, script)
  );
