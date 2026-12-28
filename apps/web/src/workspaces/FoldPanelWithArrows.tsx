import { FoldPanel } from '../components/panels/FoldPanel';
import { layFoldPreviewArrows } from '../diagram/fold/layFoldPreviewArrows';
import { FoldPreviewArrowsContext } from '../fold/canvas/foldPreviewArrows';

/**
 * The Fold workspace's panel, its canvas drawing a previewed fold's arrows as
 * the Diagram draws them: neither workspace imports the other for it.
 */
export function FoldPanelWithArrows() {
  return (
    <FoldPreviewArrowsContext value={layFoldPreviewArrows}>
      <FoldPanel />
    </FoldPreviewArrowsContext>
  );
}
