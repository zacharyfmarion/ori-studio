import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { OristudioCpCommandPreview } from "../../engine/oristudioCpTypes";
import { useVertexSolve } from "./useVertexSolve";
import { createStarterOristudioCpDocument } from "../../lib/oristudioCpStarterDocument";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Options = Parameters<typeof useVertexSolve>[0];
const mixed = "VertexAddCreaseAdjustFold";
const result: OristudioCpCommandPreview = {
  segments: [],
  circles: [],
  points: [{ x: 0, y: 0 }],
  diagnostics: [],
  candidate_count: 3,
  mixed_fold: {
    adjusted_line_id: 9,
    previous_degrees: null,
    additional_family: false,
    self_crossing: false,
  },
};

let root: ReturnType<typeof createRoot>;
let latest: ReturnType<typeof useVertexSolve>;
function Probe(props: Options) {
  const solve = useVertexSolve(props);
  useEffect(() => {
    latest = solve;
  });
  return null;
}
beforeEach(() => {
  root = createRoot(document.createElement("div"));
});
afterEach(() => act(() => root.unmount()));

function setup() {
  const preview = vi.fn<Options["preview"]>();
  const execute = vi.fn<Options["execute"]>().mockResolvedValue(true);
  const options: Options = {
    preview,
    execute,
    activeOperation: mixed,
    lineSegments: createStarterOristudioCpDocument().crease_pattern.line_segments,
    buildPayload: (picks) => ({ ...picks, stop_on_auxiliary: true }),
  };
  const render = (overrides?: Partial<Options>) =>
    act(() => root.render(<Probe {...options} {...overrides} />));
  render();
  return { preview, execute, render };
}

it.each(["cancel", "document change", "mode switch"])(
  "discards a late preview after %s",
  async (reason) => {
    const { preview, execute, render } = setup();
    let finish!: (value: OristudioCpCommandPreview) => void;
    preview.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    let pending!: Promise<void>;
    act(() => {
      pending = latest.begin(mixed, {});
    });
    if (reason === "cancel") act(() => latest.cancel());
    else if (reason === "document change") render({ lineSegments: [] });
    else render({ activeOperation: "VertexSolveFoldAngles" });
    await act(async () => {
      finish(result);
      await pending;
    });
    expect(latest.review).toBeNull();
    expect(execute).not.toHaveBeenCalled();
  },
);

it("applies the displayed branch with the same picks and stop preference", async () => {
  const { preview, execute } = setup();
  preview.mockResolvedValue(result);
  const picks = {
    points: [
      { x: 0, y: 0 },
      { x: 80, y: 0 },
    ],
  };
  await act(() => latest.begin(mixed, picks));
  expect(latest.replacedLineIds).toEqual([9]);
  await act(async () => latest.step(1));
  expect(latest.review?.index).toBe(1);
  expect(execute).not.toHaveBeenCalled();
  await act(() => latest.apply());
  expect(execute).toHaveBeenCalledExactlyOnceWith(mixed, {
    ...picks,
    candidate_index: 1,
    stop_on_auxiliary: true,
  });
  expect(latest.review).toBeNull();
});

it("frames the entire crease pattern for every branch of a solve", async () => {
  const { preview } = setup();
  preview.mockResolvedValueOnce(result).mockResolvedValueOnce({
    ...result, points: [{ x: 125, y: 80 }],
  });
  await act(() => latest.begin(mixed, {}));
  const bounds = latest.option?.bounds;
  expect(bounds).toEqual({ minX: -200, minY: -200, maxX: 200, maxY: 200 });
  expect(latest.option?.clipFrameToViewport).toBe(true);
  await act(async () => latest.step(1));
  expect(latest.option?.bounds).toBe(bounds);
});
