/**
 * The shaper, loaded once for the first Arabic text: HarfBuzz's own wasm from
 * harfbuzzjs, served from the bundle beside its subsetter's.
 */
import shapeWasmUrl from 'harfbuzzjs/dist/harfbuzz.wasm?url';
import { createFontShaper } from './fontShaper';
import { wasmOnce } from './wasmOnce';

export const browserFontShaper = wasmOnce(shapeWasmUrl, createFontShaper);
