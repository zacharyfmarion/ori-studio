// Paints a mesh's paper in the order of its finished flat fold, with the program and the
// elements the caller has bound: a frame's own, or those that look at it (`seenPaper.ts`).
//
// Which side of a face the eye sees is not known here, so each is painted as both. For
// each, the triangles over it are drawn into a bit of the stencil buffer, and it is painted
// where that bit is clear: the depth test then settles only what the fold leaves open. The
// program leaves out the triangles that have yet to come round (`COVER_GLSL`).
import type { FaceSide, OrderedMesh, Run } from '../orderedMesh.js';

/** Set where paper is painted, in a mesh with a ring. */
const PAINTED = 0x80;

export class OrderedDraw {
  /** Which triangles the context draws: those that turn counterclockwise on screen, the others, or both. */
  private counterclockwise: boolean | null = null;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly mesh: Pick<OrderedMesh, 'sides' | 'ring'>
  ) {}

  /**
   * Paint a frame this size, from the corner of a target with a stencil buffer. `covering`
   * tells the program which layer it draws the cover of, as its `u_covered`.
   */
  paint(width: number, height: number, covering: (layer: number) => void): void {
    const { gl } = this;
    const { sides, ring } = this.mesh;
    // A clear covers the whole buffer otherwise, which other windows share.
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, width, height);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.stencilMask(0xff);
    gl.clear(gl.STENCIL_BUFFER_BIT);

    const covered = sides.findIndex(({ over }) => over.count > 0);
    const free = covered < 0 ? sides.length : covered;
    this.paintWhereClear(0);
    for (const side of sides.slice(0, free)) this.drawPaper(side);
    const round = ring ? 7 : 8;
    for (let at = free; at < sides.length; at += round) {
      const some = sides.slice(at, at + round);
      this.markWhatIsOver(some, 2 ** round - 1, covering);
      some.forEach((side, bit) => {
        this.paintWhereClear(1 << bit);
        this.drawPaper(side);
      });
    }
    if (ring) this.paintLeftOver();
    this.close();
  }

  /** Set a bit of the stencil buffer for each side, wherever paper is over it. */
  private markWhatIsOver(
    sides: readonly FaceSide[],
    bits: number,
    covering: (layer: number) => void
  ): void {
    const { gl } = this;
    gl.stencilMask(bits);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.colorMask(false, false, false, false);
    gl.disable(gl.DEPTH_TEST);
    gl.stencilFunc(gl.ALWAYS, 0xff, 0xff);
    sides.forEach(({ face, from, over }, bit) => {
      gl.stencilMask(1 << bit);
      covering(from * (face + 1));
      this.showOnly(from > 0);
      this.drawRun(over);
    });
    covering(0);
    gl.colorMask(true, true, true, true);
    gl.enable(gl.DEPTH_TEST);
  }

  /** Paint only where some bits are clear. */
  private paintWhereClear(bits: number): void {
    const { gl } = this;
    const leaves = this.mesh.ring ? PAINTED : 0;
    gl.stencilMask(leaves);
    gl.stencilFunc(gl.EQUAL, leaves, bits);
  }

  /** Paint by depth alone where every face there is under another. */
  private paintLeftOver(): void {
    const { gl } = this;
    gl.stencilMask(0);
    gl.stencilFunc(gl.EQUAL, 0, PAINTED);
    this.showOnly(null);
    for (const { from, paper } of this.mesh.sides) if (from >= 0) this.drawRun(paper);
  }

  private drawPaper({ front, paper }: FaceSide): void {
    this.showOnly(front);
    this.drawRun(paper);
  }

  private drawRun({ start, count }: Run): void {
    this.gl.drawElements(this.gl.TRIANGLES, count, this.gl.UNSIGNED_INT, start * 4);
  }

  /** Draw only triangles that turn counterclockwise on screen, only the others, or both. */
  private showOnly(counterclockwise: boolean | null): void {
    const { gl } = this;
    if (counterclockwise === this.counterclockwise) return;
    if (counterclockwise === null) gl.disable(gl.CULL_FACE);
    else {
      if (this.counterclockwise === null) gl.enable(gl.CULL_FACE);
      gl.cullFace(counterclockwise ? gl.BACK : gl.FRONT);
    }
    this.counterclockwise = counterclockwise;
  }

  /** Leave the context as every render does (`restoreRestState`). */
  private close(): void {
    const { gl } = this;
    this.showOnly(null);
    gl.cullFace(gl.BACK);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);
    gl.stencilFunc(gl.ALWAYS, 0, 0xffffffff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  }
}
