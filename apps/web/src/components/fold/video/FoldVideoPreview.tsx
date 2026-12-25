import { useLayoutEffect, useRef, useSyncExternalStore, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FOLD_TURNTABLE,
  foldOrbitAnglesOfView,
} from '../../../fold/canvas/placed/foldPlacedCamera';
import { FOLD_ORBIT_INPUT } from '../../../fold/canvas/placed/foldOrbitInput';
import { FOLD_TURN_VIEW } from '../../../fold/canvas/placed/foldPlacedViews';
import type { FoldVideoSize } from '../../../fold/video/foldVideo';
import { foldVideoLackNote } from '../../../fold/video/foldVideoLackNote';
import type { FoldVideoPlayer } from '../../../fold/video/foldVideoPlayer';
import type { FoldVideoExportBinding } from '../../../fold/video/useFoldVideoExport';
import { useOrbitCamera } from '../../../paper3d/orbit/useOrbitCamera';
import { Button } from '../../ui/Button';
import { observeResizeDeferred } from '../../ui/observeResizeDeferred';
import { PictureLoading } from '../../ui/PictureLoading';
import { FoldVideoPlayerRow } from './FoldVideoPlayerRow';
import styles from './FoldVideoPreview.module.css';

/** The video as it will look, played, and turned by dragging it. */
export function FoldVideoPreview({ binding }: { binding: FoldVideoExportBinding }) {
  const { t } = useTranslation();
  const { player, status, work } = binding;
  const live = status === 'ready' && work === null;
  return (
    <div className={styles.column}>
      <div className={styles.stage} aria-busy={status === 'reading'}>
        {status === 'undrawable' ? (
          <p className={styles.undrawable} role="alert">
            {foldVideoLackNote('drawing', t)}
          </p>
        ) : (
          <Picture binding={binding} live={live} />
        )}
      </div>
      <FoldVideoPlayerRow player={player} disabled={!live} />
    </div>
  );
}

function Picture({ binding, live }: { binding: FoldVideoExportBinding; live: boolean }) {
  const { t } = useTranslation();
  const { player, settings, size, status, turned, turn } = binding;
  const aspect = size.width / size.height;
  const canvasRef = useScreen(player, aspect);
  const picture = useSyncExternalStore(player.subscribe, player.picture);
  const camera = useOrbitCamera({
    initialView: { ...FOLD_TURN_VIEW, zoom: 1 },
    onView: (view) => turn(foldOrbitAnglesOfView(view)),
    interactive: live,
    input: FOLD_ORBIT_INPUT,
    perfSurface: 'fold-video',
    turntable: FOLD_TURNTABLE,
  });
  return (
    <>
      <canvas
        ref={canvasRef}
        className={styles.picture}
        style={
          {
            '--picture-aspect': String(aspect),
            '--picture-background': settings.background,
          } as CSSProperties
        }
        role="img"
        aria-label={t('dialogs:export.preview', 'Export preview')}
        data-blank={picture === 'none' || undefined}
        data-turnable={live || undefined}
        onPointerDown={camera.pointer.down}
        onPointerMove={camera.pointer.move}
        onPointerUp={camera.pointer.up}
        onPointerCancel={camera.pointer.cancel}
        onDoubleClick={live ? camera.reset : undefined}
      />
      {picture === 'none' && status !== 'failed' && <PictureLoading />}
      {turned && live && (
        <Button
          size="sm"
          variant="secondary"
          className={styles.reset}
          onClick={(event) => {
            // The button goes with the turn: focus let go first comes back to the window.
            event.currentTarget.blur();
            camera.reset();
          }}
        >
          {t('panels:fold.canvas.view3d.reset', 'Reset view')}
        </Button>
      )}
    </>
  );
}

/** Shows the player's pictures on the canvas, asking for them at the size it is laid out at. */
function useScreen(player: FoldVideoPlayer, aspect: number) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('bitmaprenderer');
    if (!canvas || !context) return;
    const show = (picture: ImageBitmap) => {
      // The canvas does not take a picture's size with it, and would stretch it.
      if (canvas.width !== picture.width) canvas.width = picture.width;
      if (canvas.height !== picture.height) canvas.height = picture.height;
      context.transferFromImageBitmap(picture);
    };
    const fit = () => player.setScreen({ size: pixelsOf(canvas), show });
    fit();
    const stop = typeof ResizeObserver === 'undefined' ? null : observeResizeDeferred(canvas, fit);
    return () => {
      stop?.();
      player.setScreen(null);
    };
    // A new shape is another size of canvas.
  }, [player, aspect]);
  return canvasRef;
}

/** Sharp on a dense screen, but no more than twice over; even, as the file's own size is. */
function pixelsOf(canvas: HTMLCanvasElement): FoldVideoSize {
  const density = Math.min(2, window.devicePixelRatio || 1);
  const even = (length: number) => Math.max(2, 2 * Math.round((length * density) / 2));
  return { width: even(canvas.clientWidth), height: even(canvas.clientHeight) };
}
