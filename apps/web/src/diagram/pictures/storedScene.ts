/**
 * A step's captured scene as the file stores it, and as a picture paints it.
 *
 * Pure: no DOM, no store.
 */
import { withLinesDrawnLate, type PaperScene } from '@treemaker/origami-simulator';
import { withJoinedOutlines, withOutlinesOverLayers } from '../../lib/paper/layerOutlines';
import { readPaperScene } from '../../lib/paper/paperSceneValidate';
import type { DiagramScenePicture } from '../document/diagramDocument';
import { NEWER_PAPER_FACES, readPaperFaces } from '../document/paperFacesFile';
import { paperLayers } from './paperLayers';

const scenes = new WeakMap<DiagramScenePicture, PaperScene | null>();
const simulatedScenes = new WeakMap<DiagramScenePicture, PaperScene | null>();
const outlinedScenes = new WeakMap<DiagramScenePicture, PaperScene | null>();

/** A stored scene, read once per picture object; null for one that does not read. */
export function storedScene(picture: DiagramScenePicture): PaperScene | null {
  if (scenes.has(picture)) return scenes.get(picture)!;
  let scene: PaperScene | null;
  try {
    scene = readPaperScene(JSON.parse(picture.sceneJson));
  } catch {
    scene = null;
  }
  scenes.set(picture, scene);
  return scene;
}

/**
 * The scene a picture is painted from: its stored scene with its lines drawn
 * as a capture made now draws them, so a step captured by an earlier build is
 * mended with no Refresh.
 *
 * - A simulated capture's lines go as late as nothing covers them
 *   (`withLinesDrawnLate`): a step posed before the simulator's scenes did
 *   loses the faces painted over its creases where they only touch them.
 * - A flat fold's outlines go over the layers they bound ({@link outlined}):
 *   one captured before the folded figure's did loses the notches its existing
 *   creases left in them.
 *
 * Its bounds and what it shows are the stored scene's: only the order of its
 * lines changes, and how their ends meet. Read once per picture object.
 */
export function paintedScene(picture: DiagramScenePicture, simulated: boolean): PaperScene | null {
  const painted = simulated ? simulatedScenes : outlinedScenes;
  if (painted.has(picture)) return painted.get(picture)!;
  const stored = storedScene(picture);
  const scene =
    stored && (simulated ? withLinesDrawnLate(stored) : outlined(stored, picture.paperFaces));
  painted.set(picture, scene);
  return scene;
}

/**
 * A flat fold's scene with its outlines drawn as `foldedFlatPaperScene` draws
 * them, its layers read off its faces on the paper: the scene as it is for a
 * picture that keeps none. A Default spread — whose faces say where each is
 * drawn — keeps its lines' own ends, as its capture does.
 */
function outlined(scene: PaperScene, paperFaces: string | undefined): PaperScene {
  const read = paperFaces === undefined ? null : readPaperFaces(paperFaces);
  if (!read || read === NEWER_PAPER_FACES) return scene;
  const layers = paperLayers(read.faces);
  const ordered = withOutlinesOverLayers(scene, (face) => layers[face]);
  return read.faces.drawn ? ordered : withJoinedOutlines(ordered);
}

/**
 * Whether two pictures are painted alike, item for item, neither simulated:
 * one picture, or a fold captured again as it was, which an earlier build
 * stored in another order.
 */
export function paintedAlike(one: DiagramScenePicture, other: DiagramScenePicture): boolean {
  if (one.key === other.key) return true;
  const [a, b] = [paintedScene(one, false), paintedScene(other, false)];
  // Read back, so that both name their items' fields in one order.
  return !!a && !!b && JSON.stringify(readPaperScene(a)) === JSON.stringify(readPaperScene(b));
}
