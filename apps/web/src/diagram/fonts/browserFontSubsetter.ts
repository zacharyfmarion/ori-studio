/**
 * The subsetter, loaded once on the first page composed: HarfBuzz's subset
 * wasm from harfbuzzjs, served from the bundle.
 */
import subsetWasmUrl from 'harfbuzzjs/dist/harfbuzz-subset.wasm?url';
import { createFontSubsetter } from './fontSubset';
import { wasmOnce } from './wasmOnce';

export const browserFontSubsetter = wasmOnce(subsetWasmUrl, createFontSubsetter);
