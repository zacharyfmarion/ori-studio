import type { PaperItem, PaperScene } from '../../lib/paper/paperScene';
import type { DiagramScenePicture } from '../document/diagramDocument';
import { storedSceneJson } from '../document/diagramFile';

/**
 * A flat capture as builds before `layerOutlines.ts` stored it: a face at a
 * time, each face's creases and outline before the next face, and no piece of
 * an outline joined to the next. For a fold with no woven layer, whose only
 * faces with lines of their own are ones a flat crease cuts.
 */
export function olderCapture(picture: DiagramScenePicture): DiagramScenePicture {
  const { items, ...scene } = JSON.parse(picture.sceneJson) as PaperScene;
  const linesOf = (face: number) =>
    items.flatMap((item): PaperItem[] => {
      if (item.kind !== 'line' || item.face !== face) return [];
      const { joined: _joined, ...line } = item;
      return [line];
    });
  const faceByFace = items.flatMap((item) =>
    item.kind === 'face' ? [item, ...linesOf(item.face)] : []
  );
  return {
    ...picture,
    sceneJson: storedSceneJson({ ...scene, items: faceByFace })!,
    key: `${picture.key}-older`,
  };
}
