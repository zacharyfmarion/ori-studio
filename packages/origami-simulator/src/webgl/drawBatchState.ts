/**
 * A draw batch's copy of the fixed-function GL state, so a batch sends only
 * what changes.
 *
 * Why: `MeshRenderer.render` sets every piece of state a draw reads before it
 * draws, and puts the pieces other users rely on back after. That is right for
 * a render on its own, since the context is shared with the solver's passes and
 * with other meshes, and nothing may depend on what the last user left. Inside
 * a batch (`MeshRenderer.withDrawBatch`: a spatial frame's thousands of mask,
 * paint and stroke draws, back to back on one mesh) it is about twenty WebGL
 * calls a draw, nearly all of them setting a value the context already holds.
 * A WebGL call costs far more in WebKit than in Chrome: the plan puts a
 * frame's ~0.1M of them at 30–40 ms there
 * (implementation-plans/3d-view-performance.md, item 8).
 *
 * How it stays exact: inside a batch every state call goes here instead of to
 * the context, and is recorded as what the next draw or clear must see
 * (`want`). Before a draw, `flush` sends each piece whose ask differs from what
 * this copy last sent; a clear sends the pieces a clear reads (framebuffer,
 * scissor, the write masks of the buffers it clears, the stencil clear value)
 * and then clears. The asks are the calls a render outside a batch makes, in
 * the same order, so every draw and every clear runs on exactly the state it
 * would run on there; the calls left out are only those that would set what the
 * context holds already. When a value is sent between two draws cannot matter,
 * because state is read only by draws and clears.
 *
 * Why it cannot go stale: it knows only what it sent itself. It starts knowing
 * nothing, so the batch's first draw sends every piece asked for; a piece never
 * asked for is never sent, and still holds what it held before the batch,
 * which is what a render outside a batch would leave it too. It lives for one
 * synchronous batch, during which nothing but the batch's own calls may run on
 * the context: the solver, other meshes and every other user run in other
 * tasks of the worker, and while a copy is open the users that could reach the
 * context from inside one throw instead ({@link assertNoOpenDrawBatch}). At
 * the end, `end` sends what was asked of the pieces with no rest value and
 * closes the copy, and {@link restoreRestState} puts every other piece back as
 * the batch found it. A closed copy sends nothing again. A context lost during
 * a batch drops calls, so the copy may think it sent what never arrived; the
 * copy goes with the batch, and a restored context starts from GL's initial
 * state with a new session.
 */

/** The state calls a draw batch's copy takes in place of the context's. */
export type DrawStateCall =
  | 'bindFramebuffer'
  | 'viewport'
  | 'scissor'
  | 'colorMask'
  | 'depthMask'
  | 'depthFunc'
  | 'enable'
  | 'disable'
  | 'stencilMask'
  | 'stencilFunc'
  | 'stencilOp'
  | 'clearStencil'
  | 'blendFunc'
  | 'blendFuncSeparate'
  | 'clear';

/** The enums those calls take, read from the context so a call means what it means there. */
const DRAW_STATE_ENUMS = [
  'FRAMEBUFFER',
  'DEPTH_TEST',
  'STENCIL_TEST',
  'SCISSOR_TEST',
  'BLEND',
  'COLOR_BUFFER_BIT',
  'DEPTH_BUFFER_BIT',
  'STENCIL_BUFFER_BIT',
  'NEVER',
  'LESS',
  'EQUAL',
  'LEQUAL',
  'GREATER',
  'NOTEQUAL',
  'GEQUAL',
  'ALWAYS',
  'KEEP',
  'ZERO',
  'REPLACE',
  'INCR',
  'INCR_WRAP',
  'DECR',
  'DECR_WRAP',
  'INVERT',
  'ONE',
  'SRC_ALPHA',
  'ONE_MINUS_SRC_ALPHA',
] as const;

/**
 * Where a draw's fixed-function state goes: the context outside a batch, the
 * batch's copy inside one. What `MeshDrawOptions.configureDrawState` and a
 * batch's callback are handed.
 */
export type DrawStateGl = Pick<
  WebGL2RenderingContext,
  DrawStateCall | (typeof DRAW_STATE_ENUMS)[number]
>;

/** A batch's copy: the state calls, and the flush a draw makes first. */
export interface DrawBatchState extends DrawStateGl {
  /** Send every piece asked for that the context does not hold. Called just before a draw. */
  flush(): void;
  /**
   * Send what was asked of the pieces {@link restoreRestState} does not put
   * back (framebuffer, viewport, scissor box, depth function), so the batch
   * leaves them as the same calls made on the context would have, then close
   * the copy: the context is free for its other users again, and a clear,
   * flush or end on the copy throws. Called at the batch's end, before
   * {@link restoreRestState}.
   */
  end(): void;
}

/**
 * The contexts a draw batch's copy is open on. The copy is the truth about its
 * context only while nothing else changes the context, so a copy opens only on
 * a context with none open, and every user that could otherwise run while one
 * is open asks this first and throws: another mesh's draw, batch or
 * construction (`MeshRenderer`), and every `GlCore` entry point that touches
 * GL (the solver's passes, uploads and readbacks). Left to run, any of them
 * could bind another framebuffer, viewport or mask behind the copy, which
 * would go on believing the one it sent and skip sending it again, so the
 * batch's next draw would land wherever that user left them: a wrong picture,
 * not an error.
 */
const openBatches = new WeakSet<WebGL2RenderingContext>();

/** Throw if a draw batch's copy is open on `gl`: see {@link openBatches}. */
export function assertNoOpenDrawBatch(gl: WebGL2RenderingContext): void {
  if (openBatches.has(gl)) throw new Error('A mesh’s draw batch is open on this context');
}

/**
 * One state call's arguments: the last asked for and the last sent. Up to
 * four, compared by identity, so a NaN always sends and a value asked for in
 * another spelling (1 for true) sends once more than it needs to; neither can
 * leave the context holding something other than the ask.
 */
class Piece {
  private readonly want: unknown[] = [undefined, undefined, undefined, undefined];
  private readonly sent: unknown[] = [undefined, undefined, undefined, undefined];
  /** Asked for in this batch: until then the context holds what it held before. */
  private asked = false;
  /** Sent in this batch: until then what the context holds is not known here. */
  private known = false;

  constructor(private readonly send: (values: readonly unknown[]) => void) {}

  ask(a: unknown, b?: unknown, c?: unknown, d?: unknown): void {
    const want = this.want;
    want[0] = a;
    want[1] = b;
    want[2] = c;
    want[3] = d;
    this.asked = true;
  }

  flush(): void {
    if (!this.asked) return;
    const { want, sent } = this;
    if (
      this.known &&
      want[0] === sent[0] &&
      want[1] === sent[1] &&
      want[2] === sent[2] &&
      want[3] === sent[3]
    ) {
      return;
    }
    this.send(want);
    sent[0] = want[0];
    sent[1] = want[1];
    sent[2] = want[2];
    sent[3] = want[3];
    this.known = true;
  }
}

/**
 * A new batch's copy over `gl`, knowing nothing yet, open until its `end`.
 * Throws if another is open on `gl` ({@link assertNoOpenDrawBatch}).
 */
export function drawBatchState(gl: WebGL2RenderingContext): DrawBatchState {
  assertNoOpenDrawBatch(gl);
  // Closed by `end`. Only a clear, a flush and the end reach the context, so
  // those are what a closed copy refuses. An ask on its own sends nothing, so
  // a late one is lost rather than drawn wrong, and checking the tens of
  // thousands a frame makes would cost every batch.
  let open = true;
  const assertOpen = () => {
    if (!open) throw new Error('This draw batch has ended');
  };
  const capability = (cap: GLenum) =>
    new Piece((v) => {
      if (v[0]) gl.enable(cap);
      else gl.disable(cap);
    });
  const framebuffer = new Piece((v) =>
    gl.bindFramebuffer(gl.FRAMEBUFFER, v[0] as WebGLFramebuffer | null)
  );
  const viewport = new Piece((v) =>
    gl.viewport(v[0] as number, v[1] as number, v[2] as number, v[3] as number)
  );
  const scissor = new Piece((v) =>
    gl.scissor(v[0] as number, v[1] as number, v[2] as number, v[3] as number)
  );
  const colorMask = new Piece((v) =>
    gl.colorMask(v[0] as boolean, v[1] as boolean, v[2] as boolean, v[3] as boolean)
  );
  const depthMask = new Piece((v) => gl.depthMask(v[0] as boolean));
  const depthFunc = new Piece((v) => gl.depthFunc(v[0] as GLenum));
  const depthTest = capability(gl.DEPTH_TEST);
  const stencilTest = capability(gl.STENCIL_TEST);
  const scissorTest = capability(gl.SCISSOR_TEST);
  const blend = capability(gl.BLEND);
  const stencilMask = new Piece((v) => gl.stencilMask(v[0] as number));
  const stencilFunc = new Piece((v) =>
    gl.stencilFunc(v[0] as GLenum, v[1] as number, v[2] as number)
  );
  const stencilOp = new Piece((v) => gl.stencilOp(v[0] as GLenum, v[1] as GLenum, v[2] as GLenum));
  const clearStencil = new Piece((v) => gl.clearStencil(v[0] as number));
  // Sent as it was asked: the one function for colour and alpha where they agree.
  const blendFunc = new Piece((v) => {
    if (v[0] === v[2] && v[1] === v[3]) gl.blendFunc(v[0] as GLenum, v[1] as GLenum);
    else gl.blendFuncSeparate(v[0] as GLenum, v[1] as GLenum, v[2] as GLenum, v[3] as GLenum);
  });
  const capabilities = new Map<unknown, Piece>([
    [gl.DEPTH_TEST, depthTest],
    [gl.STENCIL_TEST, stencilTest],
    [gl.SCISSOR_TEST, scissorTest],
    [gl.BLEND, blend],
  ]);
  /** Every piece a draw reads, in the order a flush sends them. */
  const drawn = [
    framebuffer,
    viewport,
    scissor,
    colorMask,
    depthMask,
    depthFunc,
    depthTest,
    stencilTest,
    scissorTest,
    blend,
    stencilMask,
    stencilFunc,
    stencilOp,
    blendFunc,
  ];
  // A capability the copy does not hold would be left as the batch set it, so
  // asking for one is a mistake to find in a test, not state to pass through.
  const capabilityPiece = (cap: GLenum): Piece => {
    const piece = capabilities.get(cap);
    if (!piece) throw new Error(`A draw batch does not hold capability ${String(cap)}`);
    return piece;
  };
  const enums = Object.fromEntries(DRAW_STATE_ENUMS.map((name) => [name, gl[name]])) as Pick<
    WebGL2RenderingContext,
    (typeof DRAW_STATE_ENUMS)[number]
  >;
  const copy: DrawBatchState = {
    ...enums,
    bindFramebuffer(target, value) {
      if (target !== gl.FRAMEBUFFER) throw new Error('A draw batch binds only FRAMEBUFFER');
      framebuffer.ask(value);
    },
    viewport: (x, y, width, height) => viewport.ask(x, y, width, height),
    scissor: (x, y, width, height) => scissor.ask(x, y, width, height),
    colorMask: (red, green, blue, alpha) => colorMask.ask(red, green, blue, alpha),
    depthMask: (flag) => depthMask.ask(flag),
    depthFunc: (func) => depthFunc.ask(func),
    enable: (cap) => capabilityPiece(cap).ask(true),
    disable: (cap) => capabilityPiece(cap).ask(false),
    stencilMask: (mask) => stencilMask.ask(mask),
    stencilFunc: (func, ref, mask) => stencilFunc.ask(func, ref, mask),
    stencilOp: (fail, zfail, zpass) => stencilOp.ask(fail, zfail, zpass),
    clearStencil: (s) => clearStencil.ask(s),
    blendFunc: (sfactor, dfactor) => blendFunc.ask(sfactor, dfactor, sfactor, dfactor),
    blendFuncSeparate: (srcRGB, dstRGB, srcAlpha, dstAlpha) =>
      blendFunc.ask(srcRGB, dstRGB, srcAlpha, dstAlpha),
    clear(mask) {
      assertOpen();
      framebuffer.flush();
      scissorTest.flush();
      scissor.flush();
      if (mask & gl.COLOR_BUFFER_BIT) colorMask.flush();
      if (mask & gl.DEPTH_BUFFER_BIT) depthMask.flush();
      if (mask & gl.STENCIL_BUFFER_BIT) {
        stencilMask.flush();
        clearStencil.flush();
      }
      gl.clear(mask);
    },
    flush() {
      assertOpen();
      for (const piece of drawn) piece.flush();
    },
    end() {
      assertOpen();
      try {
        framebuffer.flush();
        viewport.flush();
        scissor.flush();
        depthFunc.flush();
      } finally {
        open = false;
        openBatches.delete(gl);
      }
    },
  };
  openBatches.add(gl);
  return copy;
}

/**
 * Put the context in the state every user leaves it in, unconditionally: the
 * end of every draw batch.
 *
 * The rest state: no VAO bound; every colour channel and depth written; the
 * depth test on, as every render leaves it (the solver's passes draw into
 * depthless framebuffers, where it passes everything); the stencil test,
 * scissor test and blending off, as GlCore set them at context creation and
 * every render puts them back (a pass left blending would blend the next solve
 * step into the last one); stencil writes to the eight bits a render opens. And
 * GL's initial values for what only a batch or a blended draw changes and each
 * puts back: stencil function `ALWAYS, 0, ~0`, stencil operation `KEEP` three
 * times, stencil clear value 0, blend function `ONE, ZERO`.
 *
 * A batch opens on that state (a render ended just before it, or another
 * batch), so this is the state it found. What has no rest value (framebuffer,
 * viewport, depth function, scissor box, program, textures) every user sets
 * before it draws, and a batch leaves as its calls asked
 * ({@link DrawBatchState.end}); a batch whose draws use the target and camera
 * of the render before it, as `renderSpatialMesh`'s do, leaves the first four
 * as it found them.
 */
export function restoreRestState(gl: WebGL2RenderingContext): void {
  gl.bindVertexArray(null);
  gl.colorMask(true, true, true, true);
  gl.depthMask(true);
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.STENCIL_TEST);
  gl.disable(gl.SCISSOR_TEST);
  gl.disable(gl.BLEND);
  gl.stencilMask(0xff);
  gl.stencilFunc(gl.ALWAYS, 0, 0xffffffff);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  gl.clearStencil(0);
  gl.blendFunc(gl.ONE, gl.ZERO);
}
