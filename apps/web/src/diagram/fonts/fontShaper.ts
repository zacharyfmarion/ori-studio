/**
 * How wide a run of joined letters is (implementation-plans/diagram-arabic-text.md).
 *
 * An Arabic letter's shape, and so its advance, depends on its neighbours. The
 * font's GSUB says which it takes, so a run is shaped as every renderer shapes
 * it: by HarfBuzz (harfbuzzjs's
 * `harfbuzz.wasm`, MIT, from the package the subsetter comes from), called
 * through its C API. The font keeps only the features that join letters and
 * place their marks (`scripts/diagram-fonts/build_arabic.py`), so nothing is
 * kerned here or in a page.
 *
 * Only widths are read. A page writes the letters, and its renderer shapes
 * them again, from a subset with the same rules.
 *
 * The wasm is handed in, so the browser fetches it from the bundle and a test
 * reads it from disk.
 */

/** The wasm module's exports this uses. */
interface HbShapeExports {
  memory: WebAssembly.Memory;
  _initialize?: () => void;
  malloc: (size: number) => number;
  free: (pointer: number) => void;
  hb_blob_create: (
    data: number,
    length: number,
    mode: number,
    user: number,
    destroy: number
  ) => number;
  hb_blob_destroy: (blob: number) => void;
  hb_face_create: (blob: number, index: number) => number;
  hb_face_destroy: (face: number) => void;
  hb_font_create: (face: number) => number;
  hb_buffer_create: () => number;
  hb_buffer_destroy: (buffer: number) => void;
  hb_buffer_add_utf16: (
    buffer: number,
    text: number,
    textLength: number,
    itemOffset: number,
    itemLength: number
  ) => void;
  hb_buffer_set_direction: (buffer: number, direction: number) => void;
  hb_buffer_set_script: (buffer: number, script: number) => void;
  hb_buffer_get_length: (buffer: number) => number;
  hb_buffer_get_glyph_infos: (buffer: number, length: number) => number;
  hb_buffer_get_glyph_positions: (buffer: number, length: number) => number;
  hb_shape: (font: number, buffer: number, features: number, featureCount: number) => void;
}

const HB_MEMORY_MODE_WRITABLE = 2;
const HB_DIRECTION_RTL = 5;
/** `Arab`, as HarfBuzz's tags are written: four letters in a number. */
const HB_SCRIPT_ARABIC = 0x41726162;
/** `hb_glyph_info_t` and `hb_glyph_position_t`: five 32-bit fields each. */
const FIELDS = 5;
const CLUSTER_FIELD = 2;
const X_ADVANCE_FIELD = 0;
const PAGE_BYTES = 0x10000;

export class FontShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FontShapeError';
  }
}

export interface FontShaper {
  /**
   * What each UTF-16 unit of `text` adds to its width in the font held under
   * `fontId` (loading `bytes` the first time), in font units, its letters
   * joined: a letter's advance in the shape its neighbours give it, and nothing
   * for the marks on it. Their sum is the run's width, whatever order a renderer
   * puts the run in.
   */
  advances: (fontId: string, bytes: Uint8Array, text: string) => number[];
}

/** A shaper over the wasm's bytes. */
export async function createFontShaper(wasm: ArrayBuffer | Uint8Array): Promise<FontShaper> {
  let memory: WebAssembly.Memory | null = null;
  const stop = () => {
    throw new FontShapeError('HarfBuzz stopped');
  };
  // Built with Emscripten, which asks its host for these: only growing the memory is ever needed here.
  const module = await WebAssembly.instantiate(wasm as BufferSource, {
    env: {
      _abort_js: stop,
      _emscripten_runtime_keepalive_clear: () => {},
      _setitimer_js: () => 0,
      emscripten_resize_heap: (bytes: number) => {
        const asked = bytes >>> 0;
        try {
          memory!.grow(Math.ceil((asked - memory!.buffer.byteLength) / PAGE_BYTES));
          return 1;
        } catch {
          return 0;
        }
      },
    },
    wasi_snapshot_preview1: { proc_exit: stop },
  });
  const hb = module.instance.exports as unknown as HbShapeExports;
  memory = hb.memory;
  hb._initialize?.();
  const fonts = new Map<string, number>();

  const fontOf = (fontId: string, bytes: Uint8Array) => {
    let font = fonts.get(fontId);
    if (font === undefined) {
      const pointer = hb.malloc(bytes.length);
      if (!pointer) throw new FontShapeError('Out of memory for a font');
      new Uint8Array(hb.memory.buffer).set(bytes, pointer);
      // The blob is the face's to keep, and the face the font's: the memory is never freed while the font lives.
      const blob = hb.hb_blob_create(pointer, bytes.length, HB_MEMORY_MODE_WRITABLE, 0, 0);
      const face = hb.hb_face_create(blob, 0);
      hb.hb_blob_destroy(blob);
      font = hb.hb_font_create(face);
      hb.hb_face_destroy(face);
      fonts.set(fontId, font);
    }
    return font;
  };

  return {
    advances(fontId, bytes, text) {
      const advances = new Array<number>(text.length).fill(0);
      if (text === '') return advances;
      const font = fontOf(fontId, bytes);
      const units = hb.malloc(text.length * 2);
      if (!units) throw new FontShapeError('Out of memory for a text');
      const buffer = hb.hb_buffer_create();
      try {
        const written = new Uint16Array(hb.memory.buffer, units, text.length);
        for (let at = 0; at < text.length; at += 1) written[at] = text.charCodeAt(at);
        hb.hb_buffer_add_utf16(buffer, units, text.length, 0, text.length);
        // Said, not guessed from the first letter: a run may start with a digit or a Latin one, which are as wide either way.
        hb.hb_buffer_set_direction(buffer, HB_DIRECTION_RTL);
        hb.hb_buffer_set_script(buffer, HB_SCRIPT_ARABIC);
        hb.hb_shape(font, buffer, 0, 0);
        const count = hb.hb_buffer_get_length(buffer);
        const fields = (pointer: number) =>
          new Int32Array(hb.memory.buffer, pointer, count * FIELDS);
        const infos = fields(hb.hb_buffer_get_glyph_infos(buffer, 0));
        const positions = fields(hb.hb_buffer_get_glyph_positions(buffer, 0));
        for (let glyph = 0; glyph < count; glyph += 1) {
          const cluster = infos[glyph * FIELDS + CLUSTER_FIELD]!;
          advances[cluster] = advances[cluster]! + positions[glyph * FIELDS + X_ADVANCE_FIELD]!;
        }
        return advances;
      } finally {
        hb.hb_buffer_destroy(buffer);
        hb.free(units);
      }
    },
  };
}
