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
import { ExportStage } from '../../paperExport/ExportStage';
import { Button } from '../../ui/Button';
import { observeResizeDeferred } from '../../ui/observeResizeDeferred';
import { PictureLoading } from '../../ui/PictureLoading';
import { FoldVideoPlayerRow } from './FoldVideoPlayerRow';
import styles from './FoldVideoPreview.module.css';

/** The video as it will look, played, and turned by dragging it where its steps have no poses. */
export function FoldVideoPreview({
  binding,
  active,
}: {
  binding: FoldVideoExportBinding;
  /** Whether it is in sight: out of it, the video stands still. */
  active: boolean;
}) {
  const { t } = useTranslation();
  const { player, status, work, reading, range } = binding;
  const live = status === 'ready' && work === null;
  let nothing: string | null = null;
  if (status === 'undrawable') {
    nothing = foldVideoLackNote('drawing', t);
  } else if (reading && !range) {
    nothing = t(
      'dialogs:diagramExport.nothing',
      'No step has a picture yet: there is nothing to export.'
    );
  }
  return (
    <ExportStage
      busy={status === 'reading'}
      under={<FoldVideoPlayerRow player={player} disabled={!live || nothing !== null} />}
    >
      {nothing !== null ? (
        <p className={styles.nothing} role="alert">
          {nothing}
        </p>
      ) : (
        <Picture binding={binding} active={active} live={live} />
      )}
    </ExportStage>
  );
}

function Picture({
  binding,
  active,
  live,
}: {
  binding: FoldVideoExportBinding;
  active: boolean;
  live: boolean;
}) {
  const { t } = useTranslation();
  const { player, settings, size, status, diagramsMissing, posed, turned, turn } = binding;
  const aspect = size.width / size.height;
  const canvasRef = useScreen(player, aspect, active);
  const picture = useSyncExternalStore(player.subscribe, player.picture);
  const coming = status !== 'failed' && diagramsMissing !== 'failed';
  const turnable = live && !posed;
  const camera = useOrbitCamera({
    initialView: { ...FOLD_TURN_VIEW, zoom: 1 },
    onView: (view) => turn(foldOrbitAnglesOfView(view)),
    interactive: turnable,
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
        data-turnable={turnable || undefined}
        onPointerDown={camera.pointer.down}
        onPointerMove={camera.pointer.move}
        onPointerUp={camera.pointer.up}
        onPointerCancel={camera.pointer.cancel}
        onDoubleClick={turnable ? camera.reset : undefined}
      />
      {picture === 'none' && coming && <PictureLoading />}
      {turned && turnable && (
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

/** Shows the player's pictures on the canvas while it is in sight, asking for them at the size it is laid out at. */
function useScreen(player: FoldVideoPlayer, aspect: number, active: boolean) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('bitmaprenderer');
    if (!active || !canvas || !context) return;
    const show = (picture: ImageBitmap) => {
      // The canvas does not take a picture's size with it, and would stretch it.
      if (canvas.width !== picture.width) canvas.width = picture.width;
      if (canvas.height !== picture.height) canvas.height = picture.height;
      context.transferFromImageBitmap(picture);
    };
    const fit = () => player.setScreen({ size: pixelsOf(canvas), show });
    fit();
    const stop = typeof ResizeObserver === 'undefined' ? null : observeResizeDeferred(canvas, fit);
    return () => stop?.();
    // A new shape is another size of canvas.
  }, [player, aspect, active]);
  useLayoutEffect(() => {
    if (!active) return;
    return () => player.setScreen(null);
  }, [player, active]);
  return canvasRef;
}

/** Sharp on a dense screen, but no more than twice over; even, as the file's own size is. */
function pixelsOf(canvas: HTMLCanvasElement): FoldVideoSize {
  const density = Math.min(2, window.devicePixelRatio || 1);
  const even = (length: number) => Math.max(2, 2 * Math.round((length * density) / 2));
  return { width: even(canvas.clientWidth), height: even(canvas.clientHeight) };
}
