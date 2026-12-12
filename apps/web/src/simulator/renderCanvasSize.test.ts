import { describe, expect, it } from 'vitest';
import { MAX_BITMAP_RENDER_EDGE, fitRenderWithin } from './simulatorLimits';
import {
  activePeakSize,
  bitmapCanvasEdge,
  createPeakHold,
  nextRenderCanvasSize,
  renderCanvasResize,
  steadyCanvasEdge,
} from './simulatorSession';

type Size = { width: number; height: number };

const at = (width: number, height: number) => ({ width, height });

describe('choosing a canvas size', () => {
  it('snaps up to the next power of two while sizes change', () => {
    // Grow-only does nothing for a monotonically increasing sequence, and zooming
    // in is exactly that: every frame wants a few more pixels than the last, so
    // the buffer reallocated every frame anyway — 3.6ms small, 95ms by 8192.
    expect(bitmapCanvasEdge(300)).toBe(512);
    expect(bitmapCanvasEdge(513)).toBe(1024);
    expect(bitmapCanvasEdge(1024)).toBe(1024);
  });

  it('fits a steady size to the next 64 pixels', () => {
    // Pose's view at pixel ratio 2 is the case that showed the cost: a power of
    // two gave it 2048x2048, and WebKit pays for the whole buffer every frame.
    expect(steadyCanvasEdge(1900)).toBe(1920);
    expect(steadyCanvasEdge(1344)).toBe(1344);
    expect(steadyCanvasEdge(300)).toBe(320);
  });

  it('never fits a steady size smaller than the request, nor a step larger', () => {
    for (let edge = 128; edge <= MAX_BITMAP_RENDER_EDGE; edge += 1) {
      const fitted = steadyCanvasEdge(edge);
      expect(fitted).toBeGreaterThanOrEqual(edge);
      expect(fitted - edge).toBeLessThan(64);
    }
  });

  it('never exceeds the cap', () => {
    // Past what the browser can back, the drawing buffer is silently clamped and
    // every window renders transparent with no error raised anywhere.
    for (const edge of [2049, 4000, 50_000]) {
      expect(bitmapCanvasEdge(edge)).toBe(MAX_BITMAP_RENDER_EDGE);
      expect(steadyCanvasEdge(edge)).toBe(MAX_BITMAP_RENDER_EDGE);
    }
  });

  it('keeps a floor for a window measured before layout', () => {
    expect(bitmapCanvasEdge(0)).toBeGreaterThan(0);
    expect(bitmapCanvasEdge(1)).toBe(bitmapCanvasEdge(0));
    expect(steadyCanvasEdge(0)).toBeGreaterThan(0);
    expect(steadyCanvasEdge(1)).toBe(steadyCanvasEdge(0));
  });

  it('takes at most a handful of steps across the whole range', () => {
    const steps = new Set<number>();
    for (let edge = 1; edge <= 4000; edge += 1) steps.add(bitmapCanvasEdge(edge));
    expect(steps.size).toBeLessThanOrEqual(6);
  });
});

describe('sizing the shared render canvas', () => {
  describe('bitmap mode — the canvas is scratch, shared by every window', () => {
    it('does not resize for a smaller request', () => {
      expect(
        nextRenderCanvasSize({
          current: at(1024, 1024),
          requested: at(240, 240),
          mode: 'bitmap',
        })
      ).toBeNull();
    });

    it('does not resize across a whole zoom within one bucket', () => {
      // The regression this exists for: every one of these used to reallocate.
      for (let edge = 520; edge <= 1024; edge += 4) {
        expect(
          nextRenderCanvasSize({
            current: at(1024, 1024),
            requested: at(edge, edge),
            mode: 'bitmap',
          })
        ).toBeNull();
      }
    });

    it('grows to the bucket, not to the request', () => {
      expect(
        nextRenderCanvasSize({
          current: at(256, 256),
          requested: at(300, 300),
          mode: 'bitmap',
        })
      ).toEqual(at(512, 512));
    });

    it('grows on one axis without shrinking the other', () => {
      expect(
        nextRenderCanvasSize({
          current: at(1024, 256),
          requested: at(300, 480),
          mode: 'bitmap',
        })
      ).toEqual(at(1024, 512));
    });

    it('grows out of a fitted size a power of two at a time', () => {
      // A fitted buffer is not a power of two. Growing out of it in 64px steps
      // would reallocate on nearly every frame of a zoom.
      expect(
        nextRenderCanvasSize({
          current: at(1920, 1344),
          requested: at(1910, 1350),
          mode: 'bitmap',
        })
      ).toEqual(at(2048, 2048));
    });

    it('stops growing at the cap however far you zoom', () => {
      let size = at(128, 128);
      const resizes: number[] = [];
      // A fast zoom in: the request climbs without bound.
      for (let edge = 130; edge <= 12_000; edge += 37) {
        const next = nextRenderCanvasSize({
          current: size,
          requested: at(edge, edge),
          mode: 'bitmap',
        });
        if (next) {
          resizes.push(next.width);
          size = next;
        }
      }
      expect(resizes).toEqual([256, 512, 1024, MAX_BITMAP_RENDER_EDGE]);
      expect(size.width).toBe(MAX_BITMAP_RENDER_EDGE);
    });

    it('fits a steady request, shrinking the buffer', () => {
      // Why this is worth a reallocation. The buffer is only read through
      // `createImageBitmap`, and with `preserveDrawingBuffer: false` that
      // obliges the browser to clear the whole of it before the next draw — a
      // clear that is the browser's, so no scissor of ours bounds it, and that
      // is charged per render for as long as the buffer stays big. Measured in
      // WebKit: 234x234 windows drawing into a 2048x2048 buffer cost ~7ms a
      // render against 0.69ms at 512x512.
      expect(
        nextRenderCanvasSize({
          current: at(2048, 2048),
          requested: at(234, 234),
          mode: 'bitmap',
          steady: true,
        })
      ).toEqual(at(256, 256));
      expect(
        nextRenderCanvasSize({
          current: at(2048, 2048),
          requested: at(1900, 1344),
          mode: 'bitmap',
          steady: true,
        })
      ).toEqual(at(1920, 1344));
    });

    it('fits only when steady, so a caller that cannot see the other windows does not shrink it', () => {
      // The buffer is shared. A window sizing it by its own request alone would
      // thrash it against a larger sibling on every message, which is the
      // regression the grow-only rule was introduced to remove.
      expect(
        nextRenderCanvasSize({
          current: at(2048, 2048),
          requested: at(234, 234),
          mode: 'bitmap',
        })
      ).toBeNull();
    });

    it('still does not resize when the buffer already fits the steady request', () => {
      // Fitting must not mean resizing on every render.
      expect(
        nextRenderCanvasSize({
          current: at(1920, 1344),
          requested: at(1900, 1344),
          mode: 'bitmap',
          steady: true,
        })
      ).toBeNull();
    });

    it('does not mistake a request past the cap for growth', () => {
      // The buffer cannot serve more than the cap, so a deep zoom's request
      // fits a capped buffer; anything else would set the canvas to the size it
      // already is, which reallocates it, on every frame.
      for (const steady of [false, true]) {
        expect(
          nextRenderCanvasSize({
            current: at(MAX_BITMAP_RENDER_EDGE, MAX_BITMAP_RENDER_EDGE),
            requested: at(9000, 3000),
            mode: 'bitmap',
            steady,
          })
        ).toBeNull();
      }
    });

    it('settles once the largest window has been seen', () => {
      let size = at(1, 1);
      let resizes = 0;
      for (let i = 0; i < 60; i += 1) {
        const want = [at(240, 240), at(520, 520), at(380, 380)][i % 3]!;
        const next = nextRenderCanvasSize({ current: size, requested: want, mode: 'bitmap' });
        if (next) {
          resizes += 1;
          size = next;
        }
      }
      expect(resizes).toBe(2);
      expect(size).toEqual(at(1024, 1024));
    });
  });

  describe('canvas mode — the canvas is the visible surface', () => {
    it('matches the request exactly, and shrinks', () => {
      // Unlike bitmap mode: here the canvas is what the user sees, so a buffer
      // that does not match the drawing gets stretched by the compositor.
      expect(
        nextRenderCanvasSize({
          current: at(800, 800),
          requested: at(400, 400),
          mode: 'canvas',
        })
      ).toEqual(at(400, 400));
      expect(
        nextRenderCanvasSize({
          current: at(400, 400),
          requested: at(830, 830),
          mode: 'canvas',
        })
      ).toEqual(at(830, 830));
    });

    it('does nothing when already exact', () => {
      expect(
        nextRenderCanvasSize({
          current: at(400, 400),
          requested: at(400, 400),
          mode: 'canvas',
        })
      ).toBeNull();
    });

    it('never sizes to zero', () => {
      expect(
        nextRenderCanvasSize({
          current: at(0, 0),
          requested: at(0, 0),
          mode: 'canvas',
        })
      ).toEqual(at(1, 1));
    });
  });
});

describe("the render viewport keeps the window's shape", () => {
  const aspect = (s: { width: number; height: number }) => s.width / s.height;
  const huge = { width: 100_000, height: 100_000 };

  it("renders at the window's exact size when it fits", () => {
    expect(fitRenderWithin({ width: 257, height: 255 }, huge)).toEqual({ width: 257, height: 255 });
  });

  it('does not round the viewport to a bucket', () => {
    // The bug this replaced: bucketing each axis separately sent a 257x255
    // window to 512x256, and the bitmap is stretched to the window's box on the
    // way to the screen — so the fold appeared twice as wide as it is.
    const fitted = fitRenderWithin({ width: 257, height: 255 }, huge);
    expect(aspect(fitted)).toBeCloseTo(257 / 255, 4);
  });

  it('keeps the aspect when scaling down to a limit', () => {
    const fitted = fitRenderWithin({ width: 3000, height: 1000 }, { width: 2048, height: 1024 });
    expect(aspect(fitted)).toBeCloseTo(3, 2);
    expect(fitted.width).toBeLessThanOrEqual(2048);
    expect(fitted.height).toBeLessThanOrEqual(1024);
  });

  it('never scales up past the requested size', () => {
    expect(fitRenderWithin({ width: 300, height: 200 }, huge)).toEqual({ width: 300, height: 200 });
  });

  it('holds the aspect across every size a zoom passes through', () => {
    // The reported symptom was a flicker between right and wrong as the window
    // crossed a bucket boundary on one axis but not the other.
    for (let w = 120; w < 1400; w += 7) {
      const h = Math.round(w * 0.83);
      for (const edge of [bitmapCanvasEdge, steadyCanvasEdge]) {
        const canvas = { width: edge(w), height: edge(h) };
        const fitted = fitRenderWithin({ width: w, height: h }, canvas);
        expect(aspect(fitted)).toBeCloseTo(w / h, 2);
      }
    }
  });

  it('stays inside the canvas it will be cropped from', () => {
    for (let w = 120; w < 4000; w += 31) {
      const h = Math.round(w * 1.6);
      for (const edge of [bitmapCanvasEdge, steadyCanvasEdge]) {
        const canvas = { width: edge(w), height: edge(h) };
        const fitted = fitRenderWithin({ width: w, height: h }, canvas);
        expect(fitted.width).toBeLessThanOrEqual(canvas.width);
        expect(fitted.height).toBeLessThanOrEqual(canvas.height);
      }
    }
  });

  it('crops the same frame from a fitted buffer as from a grown one', () => {
    // What keeps the picture identical when the buffer is fitted: the render's
    // viewport and crop, and so its camera, depend on the request alone.
    for (let w = 100; w < 4200; w += 53) {
      for (const ratio of [0.5, 0.71, 1, 1.4, 2.3]) {
        const h = Math.round(w * ratio);
        const grown = { width: bitmapCanvasEdge(w), height: bitmapCanvasEdge(h) };
        const fitted = { width: steadyCanvasEdge(w), height: steadyCanvasEdge(h) };
        expect(fitRenderWithin({ width: w, height: h }, fitted)).toEqual(
          fitRenderWithin({ width: w, height: h }, grown)
        );
      }
    }
  });

  it('never exceeds the cap once the canvas is the limit', () => {
    const canvas = { width: MAX_BITMAP_RENDER_EDGE, height: MAX_BITMAP_RENDER_EDGE };
    const fitted = fitRenderWithin({ width: 9000, height: 9000 }, canvas);
    expect(fitted.width).toBe(MAX_BITMAP_RENDER_EDGE);
  });
});

describe('the resize policy as the session actually applies it', () => {
  // The tests above set `steady` themselves, which proves the leaf handles it
  // and nothing about whether anything ever asks. These drive the policy the
  // way `sizeRenderCanvas` does, so a fit that is unreachable in practice fails
  // here rather than passing everywhere.
  /**
   * One render. What the windows need has held its size for `heldMs`, and the
   * buffer has not changed size for `unchangedMs` (as long, unless given).
   */
  const policy = (
    over: Partial<Parameters<typeof renderCanvasResize>[0]> & {
      heldMs?: number;
      unchangedMs?: number;
    } = {}
  ) => {
    const { heldMs = 10_000, unchangedMs = heldMs, ...rest } = over;
    const peak = rest.peak ?? at(234, 234);
    const callerRequest = rest.callerRequest ?? at(234, 234);
    const need = at(
      Math.max(peak.width, callerRequest.width),
      Math.max(peak.height, callerRequest.height)
    );
    return renderCanvasResize({
      current: at(2048, 2048),
      callerRequest,
      peak,
      mode: 'bitmap',
      hold: { ...need, since: -heldMs, resizedAt: -unchangedMs },
      at: 0,
      ...rest,
    });
  };

  it('hands the buffer back once every window is small and the peak has held', () => {
    // The reported bug, end to end: zoom in far, zoom back out, and the buffer
    // stops being charged for the zoom.
    expect(policy()).toEqual(at(256, 256));
  });

  it("fits the buffer to Pose's view once it holds", () => {
    expect(policy({ callerRequest: at(1900, 1344), peak: at(1900, 1344) })).toEqual(at(1920, 1344));
  });

  it('keeps the buffer while the hold runs, within SHRINK_HOLD_MS of its last resize', () => {
    // Otherwise a zoom-out reallocates once per frame of the gesture, which is
    // the thrash grow-only was introduced to remove.
    expect(policy({ heldMs: 100 })).toBeNull();
  });

  it('hands the buffer back to the power of two the windows need while the hold runs, once it has gone SHRINK_HOLD_MS unchanged', () => {
    // A long zoom out, or a window that draws only as it is resized, stops
    // paying for the largest size of the gesture as it goes; the 64 px fit
    // still waits for the size to hold.
    const small = at(300, 300);
    expect(policy({ peak: small, callerRequest: small, heldMs: 100, unchangedMs: 800 })).toEqual(
      at(512, 512)
    );
    expect(policy({ peak: small, callerRequest: small })).toEqual(at(320, 320));
  });

  it('restarts the hold when what the windows need changes size, and shrinks meanwhile', () => {
    // A size held long ago says nothing about this one.
    const hold = { width: 1800, height: 1800, since: -10_000, resizedAt: -10_000 };
    expect(policy({ hold })).toEqual(at(256, 256));
    expect(hold).toEqual({ width: 234, height: 234, since: 0, resizedAt: 0 });
  });

  it('restarts the hold when what the windows need grows, but not for a pixel back and forth', () => {
    const hold = { width: 1900, height: 1344, since: -10_000, resizedAt: -10_000 };
    const pose = (request: Size) =>
      renderCanvasResize({
        current: at(1920, 1344),
        callerRequest: request,
        peak: request,
        mode: 'bitmap',
        hold,
        at: 0,
      });
    // A pixel narrower and shorter: the same fitted size, so the hold runs on.
    expect(pose(at(1899, 1343))).toBeNull();
    expect(hold.since).toBe(-10_000);
    // A pixel wider: a view still growing is not fitted mid-gesture.
    expect(pose(at(1901, 1343))).toBeNull();
    expect(hold).toMatchObject({ width: 1901, height: 1344, since: 0 });
  });

  it('never shrinks the buffer below the window being attached', () => {
    // `attachBitmapOutput` sizes the buffer for a window that has not drawn yet,
    // so it is not in the peak: handing the buffer back to the others' size
    // would only have it grown again on that window's first frame.
    expect(
      policy({ peak: at(300, 300), callerRequest: at(1500, 1500), heldMs: 100, unchangedMs: 800 })
    ).toBeNull();
  });

  it('fits the buffer to the largest window in use, not to the one drawing', () => {
    // The buffer is shared. Sizing it to whoever is drawing right now is how two
    // windows of different sizes thrash it against each other.
    expect(policy({ peak: at(1800, 1800) })).toEqual(at(1856, 1856));
  });

  it('grows for the caller immediately, without waiting out the hold', () => {
    // A window that needs more pixels gets them on the frame it asks, even mid
    // gesture — only fitting waits.
    expect(
      policy({
        current: at(256, 256),
        callerRequest: at(900, 900),
        peak: at(900, 900),
        heldMs: 0,
      })
    ).toEqual(at(1024, 1024));
  });

  it('does not collapse to the floor before any window has a size', () => {
    // `peakRequestedSize` reports zeros when no session has been given a size
    // yet, and taking that literally would size the buffer to the minimum and
    // then immediately regrow it. The caller's request stands.
    expect(policy({ peak: at(0, 0), callerRequest: at(1500, 1500), heldMs: 0 })).toBeNull();
    expect(policy({ peak: at(0, 0), callerRequest: at(1500, 1500) })).toEqual(at(1536, 1536));
  });

  it('ignores the peak in canvas mode, where the buffer is the visible surface', () => {
    // It must match the drawing exactly or the compositor stretches it, and
    // there is one consumer — so the caller's request wins over any other
    // window's, whatever the peak says.
    expect(policy({ mode: 'canvas', callerRequest: at(400, 400), peak: at(2048, 2048) })).toEqual(
      at(400, 400)
    );
  });
});

describe('the buffer across a gesture', () => {
  // Frames as `sizeRenderCanvas` sees them, one hold carried throughout. Each
  // frame is one window's render; `peak` is the largest window in use.
  const FRAME_MS = 16;

  function run(frames: ReadonlyArray<{ request: Size; peak?: Size }>, start: Size) {
    const hold = createPeakHold();
    let current = start;
    const resizes: Array<{ frame: number; size: Size }> = [];
    frames.forEach((frame, index) => {
      const next = renderCanvasResize({
        current,
        callerRequest: frame.request,
        peak: frame.peak ?? frame.request,
        mode: 'bitmap',
        hold,
        at: index * FRAME_MS,
      });
      if (next) {
        resizes.push({ frame: index, size: next });
        current = next;
      }
    });
    return { resizes, current };
  }

  /** `count` frames of one unchanging request. */
  const holding = (request: Size, count: number) =>
    Array.from({ length: count }, () => ({ request }));

  /** A request moving evenly from one size to another over `count` frames. */
  const sweep = (from: Size, to: Size, count: number) =>
    Array.from({ length: count }, (_, i) => {
      const t = count === 1 ? 1 : i / (count - 1);
      return {
        request: at(
          Math.round(from.width + (to.width - from.width) * t),
          Math.round(from.height + (to.height - from.height) * t)
        ),
      };
    });

  const second = Math.ceil(1000 / FRAME_MS);

  it('opens on a steady view: grows once, then fits once it holds', () => {
    // Pose at pixel ratio 2. Fitting at once would be a guess: the first frames
    // of a window are exactly when its size is still being measured.
    const { resizes, current } = run(holding(at(1900, 1344), 2 * second), at(512, 512));
    expect(resizes.map((r) => r.size)).toEqual([at(2048, 2048), at(1920, 1344)]);
    expect(resizes[1]!.frame * FRAME_MS).toBeGreaterThanOrEqual(750);
    expect(current).toEqual(at(1920, 1344));
  });

  it('a zoom in grows a power of two at a time, then fits once when it ends', () => {
    // From a fitted buffer. Each axis grows at most once an octave, however
    // many frames the zoom takes.
    const zoom = sweep(at(300, 240), at(1500, 1200), 2 * second);
    const { resizes } = run([...zoom, ...holding(at(1500, 1200), second)], at(320, 256));
    expect(resizes.map((r) => r.size)).toEqual([
      at(512, 512),
      at(1024, 512),
      at(1024, 1024),
      at(2048, 1024),
      at(2048, 2048),
      at(1536, 1216),
    ]);
    expect(resizes.at(-1)!.frame).toBeGreaterThanOrEqual(zoom.length);
  });

  it('a slow zoom is not fitted until it stops', () => {
    // A pixel a frame for thirteen seconds. Fitting to the size of the moment
    // whenever the buffer had held would shrink it, then regrow it a frame
    // later, over and over for as long as the zoom went on.
    const zoom = sweep(at(1100, 1100), at(1900, 1900), 801);
    const { resizes } = run([...zoom, ...holding(at(1900, 1900), second)], at(1024, 1024));
    expect(resizes.map((r) => r.size)).toEqual([at(2048, 2048), at(1920, 1920)]);
    expect(resizes[1]!.frame).toBeGreaterThanOrEqual(zoom.length);
  });

  it('a zoom out hands the buffer back as it goes, at most once per SHRINK_HOLD_MS, and fits it when it ends', () => {
    const zoom = sweep(at(2000, 2000), at(300, 300), 2 * second);
    const { resizes } = run([...zoom, ...holding(at(300, 300), second)], at(2048, 2048));
    expect(resizes.map((r) => r.size)).toEqual([at(1024, 1024), at(512, 512), at(320, 320)]);
    expect((resizes[1]!.frame - resizes[0]!.frame) * FRAME_MS).toBeGreaterThanOrEqual(750);
    expect(resizes[1]!.frame).toBeLessThan(zoom.length);
    expect(resizes[2]!.frame).toBeGreaterThanOrEqual(zoom.length);
  });

  it('a window that draws only as it is resized stops paying for the largest size of a zoom out', () => {
    // The inline window on a zoomed crease pattern draws once per size and not
    // again until something changes: the hold never sees its size settle, so
    // only the shrinks made during the gesture hand the buffer back.
    const { current } = run(sweep(at(2000, 2000), at(300, 300), 2 * second), at(2048, 2048));
    expect(current).toEqual(at(512, 512));
  });

  it('two windows taking turns share one buffer sized for the larger', () => {
    // Each draws on alternate frames; both are in use, so the peak is the larger.
    const peak = at(1500, 1500);
    const frames = Array.from({ length: 3 * second }, (_, i) => ({
      request: i % 2 === 0 ? at(300, 300) : peak,
      peak,
    }));
    const { resizes, current } = run(frames, at(512, 512));
    expect(resizes.map((r) => r.size)).toEqual([at(2048, 2048), at(1536, 1536)]);
    expect(current).toEqual(at(1536, 1536));
  });

  it('a window measured a pixel differently does not reallocate', () => {
    const frames = [
      ...holding(at(1900, 1344), 2 * second),
      ...holding(at(1901, 1343), 2 * second),
      ...holding(at(1900, 1344), 2 * second),
    ];
    const { resizes } = run(frames, at(512, 512));
    expect(resizes.map((r) => r.size)).toEqual([at(2048, 2048), at(1920, 1344)]);
  });

  it('a window measured a pixel differently frame to frame is still fitted', () => {
    // Its size never holds to the pixel, but it holds to the size it is fitted
    // to: a hold that restarted on every change would leave it in the power of
    // two for as long as it drew.
    const frames = Array.from({ length: 2 * second }, (_, i) => ({
      request: i % 2 === 0 ? at(1900, 1344) : at(1901, 1343),
    }));
    const { resizes } = run(frames, at(512, 512));
    expect(resizes.map((r) => r.size)).toEqual([at(2048, 2048), at(1920, 1344)]);
    expect(resizes[1]!.frame * FRAME_MS).toBeLessThan(750 + 2 * FRAME_MS);
  });
});

describe('which windows the buffer is sized from', () => {
  const view = (edge: number, lastRenderedAt: number) => ({
    width: edge,
    height: edge,
    lastRenderedAt,
  });

  it('ignores a window that has stopped drawing', () => {
    // The bug this exists for. An inline window zoomed large once and then left
    // alone kept its claim on the shared buffer forever, pinning it at the 2048
    // cap — so the small window actually being orbited paid ~25ms a frame
    // instead of ~8ms, for a neighbour nobody was looking at. A render costs
    // buffer area whatever is drawn into it, so that is the whole session
    // taxed by one idle window.
    const peak = activePeakSize([view(783, 9_500), view(3648, 1_000)], 10_000, 1_000);
    expect(peak).toEqual({ width: 783, height: 783 });
  });

  it('still honours a window that is drawing', () => {
    // The other half, and the reason this is recency rather than "the caller
    // only": two windows both in use still share a buffer sized for the larger,
    // which is what stops them reallocating it against each other every frame.
    const peak = activePeakSize([view(783, 9_500), view(3648, 9_600)], 10_000, 1_000);
    expect(peak).toEqual({ width: 3648, height: 3648 });
  });

  it('reports zero when nothing has drawn recently', () => {
    // Not an error: `renderCanvasResize` reads a zero peak as "no window has a
    // size yet" and falls back to the caller's request rather than collapsing
    // the buffer to its floor.
    expect(activePeakSize([view(783, 0), view(3648, 0)], 10_000, 1_000)).toEqual({
      width: 0,
      height: 0,
    });
  });

  it('counts a window that has never drawn as idle', () => {
    // `lastRenderedAt` starts at -Infinity, so a freshly loaded session cannot
    // hold the buffer up before it has drawn anything.
    expect(activePeakSize([view(4096, -Infinity)], 10_000, 1_000)).toEqual({
      width: 0,
      height: 0,
    });
  });
});
