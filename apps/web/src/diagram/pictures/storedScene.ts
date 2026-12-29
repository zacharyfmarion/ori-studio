/**
 * A step's captured scene as the file stores it, and as a picture paints it.
 *
 * Pure: no DOM, no store.
 */
import {
  withLinesDrawnLate,
  type PaperItem,
  type PaperScene,
  type ScenePoint,
} from '@treemaker/origami-simulator';
import { withJoinedOutlines, withOutlinesOverLayers } from '../../lib/paper/layerOutlines';
import { readPaperScene } from '../../lib/paper/paperSceneValidate';
import { isAuxLine, withWholeCreases } from '../../lib/paper/wholeCreases';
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
 * Whether a simulated picture is surely one drawn now: a line in it ends where
 * paper covers it. An earlier build's says that such an end is joined to the
 * rest of its line, and so does one with too much paper to work out what shows
 * (`meshToPaperScene`). A picture that cuts no line short can be anyone's.
 */
export function surelyDrawnNow(picture: DiagramScenePicture): boolean {
  const endsAtPaper = (end: ScenePoint, own: ScenePoint, joined: boolean | undefined): boolean =>
    !joined && (end[0] !== own[0] || end[1] !== own[1]);
  return (storedScene(picture)?.items ?? []).some((item) => {
    // An aux line states its crease however it was drawn (`withCreasesStated`).
    if (item.kind !== 'line' || item.role === 'aux' || !item.whole) return false;
    const { a, b, whole, joined } = item;
    return endsAtPaper(a, whole.a, joined?.[0]) || endsAtPaper(b, whole.b, joined?.[1]);
  });
}

/**
 * Whether a picture shows a scene in stored form already, item for item. Not
 * to the last digits of a shade, which browsers work out differently.
 */
export function showsScene(picture: DiagramScenePicture, scene: PaperScene): boolean {
  const shown = storedScene(picture)?.items ?? [];
  // Read back, so that both name their items' fields in one order.
  const drawn = readPaperScene(scene)?.items ?? [];
  const plain = (item: PaperItem | undefined) =>
    JSON.stringify(item, (_field, value) =>
      typeof value === 'number' ? Number(value.toFixed(6)) : value
    );
  return shown.length === drawn.length && shown.every((item, k) => plain(item) === plain(drawn[k]));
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
 * - A folded figure's aux lines state their whole creases
 *   (`withWholeCreases`), read here off all of it, before a window or a mark
 *   leaves some of it out. A crease pattern's do not.
 *
 * Its bounds and items are the stored scene's: only the order of its lines
 * changes, how their ends meet, and what they say of their creases. Read once
 * per picture object.
 */
export function paintedScene(
  picture: DiagramScenePicture,
  { pattern, simulated = false }: { pattern: boolean; simulated?: boolean }
): PaperScene | null {
  const scene = redrawnScene(picture, simulated);
  return scene && !pattern ? withWholeCreases(scene) : scene;
}

/** A picture's stored scene, its lines in the order and with the ends a capture made now gives them. */
function redrawnScene(picture: DiagramScenePicture, simulated: boolean): PaperScene | null {
  const redrawn = simulated ? simulatedScenes : outlinedScenes;
  if (redrawn.has(picture)) return redrawn.get(picture)!;
  const stored = storedScene(picture);
  const scene =
    stored && (simulated ? withLinesDrawnLate(stored) : outlined(stored, picture.paperFaces));
  redrawn.set(picture, scene);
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
 * stored in another order, and without saying how long a crease partly under
 * paper is (`withCreasesStated`). So what aux lines say of their creases is
 * not compared: it can take a dot off the picture, and moves nothing in it.
 */
export function paintedAlike(one: DiagramScenePicture, other: DiagramScenePicture): boolean {
  if (one.key === other.key) return true;
  const [a, b] = [itemsPainted(one), itemsPainted(other)];
  return a !== null && a === b;
}

/**
 * Whether two pictures show the same paper: the same faces at the same places,
 * one over the other in the same order, whatever lines are drawn on them. An
 * earlier build drew the lines of a precreased fold another way.
 */
export function paperAlike(one: DiagramScenePicture, other: DiagramScenePicture): boolean {
  if (one.key === other.key) return true;
  const [a, b] = [facesPainted(one), facesPainted(other)];
  return a !== null && a === b;
}

/** A picture's paper as {@link paperAlike} compares it: null for one that does not read. */
function facesPainted(picture: DiagramScenePicture): string | null {
  const scene = storedScene(picture);
  if (!scene) return null;
  const items = scene.items.flatMap((item) =>
    item.kind === 'face' ? [{ ...item, outline: undefined }] : []
  );
  return JSON.stringify(readPaperScene({ ...scene, items }));
}

/** A picture's scene as {@link paintedAlike} compares it: null for one that does not read. */
function itemsPainted(picture: DiagramScenePicture): string | null {
  const scene = redrawnScene(picture, false);
  if (!scene) return null;
  const items = scene.items.map((item) => (isAuxLine(item) ? { ...item, whole: undefined } : item));
  // Read back, so that two pictures name their items' fields in one order.
  return JSON.stringify(readPaperScene({ ...scene, items }));
}
