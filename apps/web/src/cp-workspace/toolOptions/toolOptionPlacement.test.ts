import { describe, expect, it } from 'vitest';

import type { CpOverlayView } from '../CreasePatternWebglCanvas';
import {
  FRAME_PADDING_CSS,
  toolOptionFrame,
  toolOptionHeaderOffset,
  toolOptionInView,
} from './toolOptionPlacement';
import { boundsOfPoints } from './toolOptionWindow';

/** Model space scaled by `scale`, with the origin at `origin`. */
function view(scale: number, origin: [number, number] = [0, 0]): CpOverlayView {
  return { origin, ex: [scale, 0], ey: [0, scale] } as CpOverlayView;
}

/** A quarter turn, which is what makes the four-corner projection load-bearing. */
function rotatedView(scale: number): CpOverlayView {
  return { origin: [0, 0], ex: [0, scale], ey: [-scale, 0] } as CpOverlayView;
}

const BOUNDS = { minX: 0, minY: 0, maxX: 100, maxY: 50 };

describe('toolOptionFrame', () => {
  const viewport = { width: 300, height: 200 };

  it('clips just the edges outside the pane as the pattern pans and zooms', () => {
    expect(toolOptionFrame(view(1, [60, 50]), BOUNDS, viewport)).toEqual(
      toolOptionFrame(view(1, [60, 50]), BOUNDS)
    );
    expect(toolOptionFrame(view(4, [-180, 100]), BOUNDS, viewport)).toEqual({
      left: 8,
      top: 84,
      width: 228,
      height: 108,
    });
    expect(toolOptionFrame(view(10, [-300, -180]), BOUNDS, viewport)).toEqual({
      left: 8,
      top: 8,
      width: 284,
      height: 184,
    });
  });

  it('keeps an offscreen pattern anchored at the nearest pane edge', () => {
    expect(toolOptionFrame(view(1, [400, -300]), BOUNDS, viewport)).toEqual({
      left: 292,
      top: 8,
      width: 0,
      height: 0,
    });
  });
  it('encloses the geometry with a constant screen-space margin', () => {
    const frame = toolOptionFrame(view(1), BOUNDS);
    expect(frame.left).toBe(-FRAME_PADDING_CSS);
    expect(frame.top).toBe(-FRAME_PADDING_CSS);
    expect(frame.width).toBe(100 + FRAME_PADDING_CSS * 2);
    expect(frame.height).toBe(50 + FRAME_PADDING_CSS * 2);
  });

  it('scales with the camera, because it surrounds model-space geometry', () => {
    // The opposite of the chrome rule below. A frame that held one screen size
    // would stop surrounding the creases the moment you zoomed, which is the
    // only thing it is for.
    const frame = toolOptionFrame(view(3), BOUNDS);
    expect(frame.width).toBe(300 + FRAME_PADDING_CSS * 2);
    expect(frame.height).toBe(150 + FRAME_PADDING_CSS * 2);
  });

  it('uses all four corners, so a rotated view still frames the geometry', () => {
    // Under a quarter turn a box built from min/max of two corners is the wrong
    // rectangle — it would cut the geometry on one diagonal.
    const frame = toolOptionFrame(rotatedView(1), BOUNDS);
    expect(frame.width).toBe(50 + FRAME_PADDING_CSS * 2);
    expect(frame.height).toBe(100 + FRAME_PADDING_CSS * 2);
  });

  it('holds a minimum size, centred on the geometry', () => {
    // Three short creases at low zoom project to almost nothing; a frame that
    // collapsed onto them would read as a smudge.
    const degenerate = { minX: 10, minY: 10, maxX: 10, maxY: 10 };
    const frame = toolOptionFrame(view(1), degenerate);
    expect(frame.width).toBeGreaterThanOrEqual(48);
    expect(frame.height).toBeGreaterThanOrEqual(48);
    expect(frame.left + frame.width / 2).toBeCloseTo(10, 6);
    expect(frame.top + frame.height / 2).toBeCloseTo(10, 6);
  });
});

describe('toolOptionHeaderOffset', () => {
  const viewport = { width: 1000, height: 800 };
  const HEADER = 30;

  it('sits on top of the frame, attached to its edge', () => {
    // Not floating near it: the offset is exactly the header's own height, so
    // the two share an edge and read as one window.
    const offset = toolOptionHeaderOffset(
      { left: 200, top: 300, width: 400, height: 200 },
      HEADER,
      viewport
    );
    expect(offset).toBe(-HEADER);
  });

  it('drops just inside the frame when there is no room above', () => {
    // Not below: below would cover whatever is outside the frame, while inside
    // overlaps only the region the user is already looking at. Still attached
    // to the same edge either way.
    const offset = toolOptionHeaderOffset(
      { left: 200, top: 4, width: 400, height: 300 },
      HEADER,
      viewport
    );
    expect(offset).toBe(0);
  });

  it('does not scale with the camera', () => {
    // Chrome, not content: a header that grew with the zoom would fill the
    // viewport at 800%. Only the frame it is attached to scales.
    const near = toolOptionFrame(view(1, [200, 200]), BOUNDS);
    const far = toolOptionFrame(view(4, [200, 200]), BOUNDS);
    expect(far.width).toBeGreaterThan(near.width);
    expect(toolOptionHeaderOffset(near, HEADER, viewport)).toBe(
      toolOptionHeaderOffset(far, HEADER, viewport)
    );
  });
});

describe('toolOptionInView', () => {
  // A 375 px phone pane whose bottom 300 px a tool window covers.
  const phone = { width: 375, height: 700 };
  const COVERED = 300;
  const header = { width: 266, height: 54 };
  const note = { width: 320, height: 41 };

  it('keeps the note visible at full zoom and clear of the controls on a visible sliver', () => {
    const frame = { left: 8, top: 8, width: 359, height: 684 };
    const full = toolOptionInView(frame, header, note, phone, 0);
    expect(frame.top + full.noteTop + note.height).toBe(phone.height - 8);
    const sliver = toolOptionInView({ ...frame, height: 1 }, header, note, phone, 0);
    expect(sliver.noteTop).toBeGreaterThan(sliver.headerTop + header.height);
  });

  it('slides the header and the note right, off the left edge, from where they are pinned', () => {
    // A small frame near the left edge: pinned to its right, both would start left of the screen.
    const frame = { left: 171, top: 36, width: 68, height: 68 };
    const placed = toolOptionInView(frame, header, note, phone, COVERED);
    expect(frame.left + frame.width - header.width + placed.headerShift).toBe(8);
    expect(frame.left + frame.width - note.width + placed.noteShift).toBe(8);
    // No room above the frame: the header sits inside its top edge, as it would anyway; the note under the frame.
    expect(placed.headerTop).toBe(0);
    expect(placed.noteTop).toBe(frame.height + 6);
  });

  it('slides them left off the right edge, and leaves them pinned where they fit', () => {
    const right = toolOptionInView(
      { left: 300, top: 200, width: 70, height: 70 },
      header,
      note,
      phone,
      COVERED
    );
    expect(300 + 70 - header.width + right.headerShift).toBe(375 - 8 - header.width);
    const middle = toolOptionInView(
      { left: 40, top: 200, width: 300, height: 70 },
      header,
      note,
      phone,
      COVERED
    );
    expect(middle.headerShift).toBe(0);
    expect(middle.noteShift).toBe(0);
    expect(middle.headerTop).toBe(-header.height);
  });

  it('puts the note above the header where under the frame it would fall behind the covered bottom', () => {
    // The frame reaches the window's top: a note under it would be covered.
    const frame = { left: 40, top: 280, width: 300, height: 100 };
    const placed = toolOptionInView(frame, header, note, phone, COVERED);
    expect(placed.headerTop).toBe(-header.height);
    expect(placed.noteTop).toBe(-header.height - 6 - note.height);
    // Uncovered, it fits under the frame.
    expect(toolOptionInView(frame, header, note, phone, 0).noteTop).toBe(frame.height + 6);
  });
});

describe('boundsOfPoints', () => {
  it('encloses every point', () => {
    expect(
      boundsOfPoints([
        { x: 1, y: 5 },
        { x: -3, y: 2 },
        { x: 4, y: -1 },
      ])
    ).toEqual({ minX: -3, minY: -1, maxX: 4, maxY: 5 });
  });

  it('is null with nothing to enclose, and skips non-finite points', () => {
    expect(boundsOfPoints([])).toBeNull();
    expect(boundsOfPoints([{ x: Number.NaN, y: 0 }])).toBeNull();
  });
});
