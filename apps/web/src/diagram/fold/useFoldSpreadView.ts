import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { loadFold } from '../../workspaces/foldGateway';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import { useConnectedSpread } from '../../layer-spread/useConnectedSpread';
import type { DiagramFoldStepSource } from '../document/diagramDocument';

/** Only the open Pose retains a source. Cards never start a solve on mount. */
export function useFoldSpreadView(source: DiagramFoldStepSource | null, live: boolean) {
  const { t } = useTranslation();
  const key =
    source?.render.mode === 'folded-flat' && source.render.spread?.kind === 'connected'
      ? JSON.stringify([
          source.sequence,
          source.step,
          source.through,
          source.moment,
          source.path,
          source.state,
          source.render.side,
        ])
      : null;
  const [read, setRead] = useState<{
    key: string;
    scene: OristudioCpFoldedPaperScene | null;
  } | null>(null);
  useEffect(() => {
    if (!live || !key || !source) return;
    let current = true;
    void loadFold()
      .then(async (fold) => {
        const session = fold.foldSession(),
          release = session.retain();
        try {
          const result = await fold.readFoldStepCapture(session, source, t);
          if (!current) return;
          // A state that went 3D since has no flat layers to spread: its next capture draws it in 3D.
          const shown =
            result.status === 'ready' && !result.input.picture.shown.spatial
              ? result.input.picture.shown
              : null;
          if (!shown || source.render.mode !== 'folded-flat') {
            setRead({ key, scene: null });
            return;
          }
          const { foldScenePattern } = await import('./foldStepPicture');
          if (current) setRead({ key, scene: foldScenePattern(shown, source.render.side) });
        } finally {
          release();
        }
      })
      .catch(() => {
        if (current) setRead({ key, scene: null });
      });
    return () => {
      current = false;
    };
    // A source's pose is deliberately excluded: only its model and side matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, live, t]);
  const scene = key && read?.key === key ? read.scene : null;
  const { prepared, status } = useConnectedSpread(scene, live && !!key);
  const view = useMemo(() => (scene && prepared ? { scene, prepared } : null), [scene, prepared]);
  const preparing = !!(live && key && (read?.key !== key || status === 'preparing'));
  return { view, preparing };
}
