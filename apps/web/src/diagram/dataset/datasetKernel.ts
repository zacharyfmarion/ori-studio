/**
 * The CP kernel in-process, for the diagram corpus. Test-only.
 *
 * The app reaches the kernel through its worker; here the worker's own API
 * object is called directly (`oristudioCpWorkerApi`), after `initSync` of the
 * same generated wasm, so a capture takes exactly the app's path but the
 * transport. Captures bind to a document handle as the app's own do
 * (`loadedCpDocument.ts`).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { initSync } from '../../generated/oristudio-cp-wasm/oristudio_cp_wasm';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import {
  oristudioCpWorkerApi,
  type OristudioCpWorkerApi,
} from '../../workers/oristudioCpWorkerApi';
import { bindCpDocument, loadCpDocument, type LoadedCpDocument } from '../capture/loadedCpDocument';
import { isCpDocumentAsset, type DiagramDocument } from '../document/diagramDocument';

let ready = false;

/** The kernel's API, its wasm loaded from this checkout's build. */
export function cpKernel(): OristudioCpWorkerApi {
  if (!ready) {
    // Vitest runs from apps/web.
    initSync({
      module: readFileSync(
        resolve(process.cwd(), 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm')
      ),
    });
    ready = true;
  }
  return oristudioCpWorkerApi;
}

/** A crease pattern loaded into the kernel, as a capture sees it. */
export type LoadedPattern = LoadedCpDocument;

/** Loads a project's crease-pattern document, as the app's CP runtime does when a file opens. */
export async function loadPattern(document: unknown): Promise<LoadedPattern> {
  return loadCpDocument(cpKernel(), document as OristudioCpDocumentSnapshot);
}

/** Read by its path, since a checkout from before a step could own its pattern lacks the module. */
const cpDocumentAsset = import.meta.glob<typeof import('../document/cpDocumentAsset')>(
  '../document/cpDocumentAsset.ts'
);

/** A step's own pattern loaded from the diagram's assets; null when it is not there or does not read. */
export async function loadOwnPattern(
  diagram: DiagramDocument,
  pattern: string
): Promise<LoadedPattern | null> {
  const asset = diagram.assets[pattern];
  const read = Object.values(cpDocumentAsset)[0];
  if (!read || !isCpDocumentAsset(asset)) return null;
  const document = (await read()).cpDocumentOf(asset);
  return document && loadPattern(document);
}

/** The same document after an edit: its snapshot and sheet index made again. */
export async function reread(pattern: LoadedPattern): Promise<LoadedPattern> {
  return bindCpDocument(cpKernel(), pattern.handle);
}

export async function freePattern(pattern: LoadedPattern): Promise<void> {
  await cpKernel().freeDocument(pattern.handle);
}
