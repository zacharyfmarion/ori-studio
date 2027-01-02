/** Writes a diagram's web page, off the main thread. One page per worker (`diagram/webPage/writeWebPage.ts`). */
import { expose } from 'comlink';
import {
  fileHead,
  pageBody,
  type ScriptInFile,
  type WebPage,
} from '../diagram/webPage/webPageFile';
import type { WrittenPage } from '../diagram/webPage/writeWebPage';

const api = {
  write(page: WebPage, script: ScriptInFile): WrittenPage {
    const body = pageBody(page);
    return { file: new Blob([fileHead(page, script), body], { type: 'text/html' }), body };
  },
};

export type WebPageWorkerApi = typeof api;

expose(api);
