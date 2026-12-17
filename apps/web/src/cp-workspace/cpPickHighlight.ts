import type { CpRenderer } from './renderer/CpRenderer';
import { instanceRuns } from './renderer/instanceRuns';
import type { StrokeGeometry } from './renderer/types';

/** The creases built with some lines picked, with what lets other picks patch them. */
export interface CpPickScene {
  strokes: StrokeGeometry;
  /**
   * Restyle `strokes` in place for other picks, exactly as building with them
   * would: the slots it rewrote, or null, having written nothing, when only a
   * build can. Null itself when the strokes came from a builder that cannot.
   */
  repick: ((picked: readonly number[]) => number[] | null) | null;
}

/** Builds the creases whole, with `picked` drawn in the selection style. */
export type CpPickBuild = (picked: readonly number[]) => CpPickScene;

/** The set a build draws in the selection style: the selection, and the picks on top. */
export function cpSelectedWithPicks(
  selected: ReadonlySet<number>,
  picked: readonly number[] | undefined
): ReadonlySet<number> {
  return picked && picked.length ? new Set([...selected, ...picked]) : selected;
}

/**
 * Draws the creases a line tool has picked, and the ones an erase would take,
 * in the selection style, one change at a time.
 *
 * The first change builds the crease buffer whole. Each later one, under the
 * same builder, restyles only the lines that changed and uploads only those:
 * the Eraser's target follows the pointer, and on a pattern of 144k lines
 * rebuilding everything for each crease it passes over is what made it lag.
 *
 * It shows exactly what building whole would show: a restyle runs the build's
 * own styling for those lines (`CpStrokeScene.reselect`), and the buffer is
 * built whole again whenever anything else it depends on may have changed — a
 * new builder, which is what a new document, selection, theme or line style
 * makes — or when a restyle cannot match a build.
 */
export interface CpPickHighlight {
  show(picked: readonly number[], build: CpPickBuild): void;
  /** Let go of the buffer. The next change builds whole. */
  end(): void;
}

export function createCpPickHighlight(renderer: CpRenderer): CpPickHighlight {
  let session: { build: CpPickBuild; scene: CpPickScene } | null = null;
  return {
    show(picked, build) {
      const current = session;
      if (current && current.build === build && current.scene.repick) {
        const slots = current.scene.repick(picked);
        if (slots) {
          renderer.updateStrokes(current.scene.strokes, instanceRuns(slots));
          return;
        }
      }
      const scene = build(picked);
      renderer.setStrokes(scene.strokes);
      session = { build, scene };
    },
    end() {
      session = null;
    },
  };
}
