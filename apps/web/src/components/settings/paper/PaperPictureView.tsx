import { memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useStore } from 'zustand';
import { isPaperLinePart, isPaperSidePart, type PaperPart } from './paperParts';
import {
  drawPicture,
  isInPicture,
  PAPER_PICTURES,
  partSeenAt,
  pictureMarks,
  shownAt,
  showOn,
  STEP_TEXT,
  STEPPED_BACK,
  type PaperPicture,
  type PaperPictureId,
} from './paperPictures';
import type { LivePaperStyles } from './paperStyleHistory';
import { usePaintedCanvas } from './usePaintedCanvas';
import type { PaperPartsOnShow } from './usePaperParts';
import { usePaperStyleOnScreen } from './usePaperStyleOnScreen';
import styles from './PaperPictureView.module.css';

function pictureDescription(t: TFunction, id: PaperPictureId): string {
  switch (id) {
    case 'pattern':
      return t(
        'dialogs:settings.paper.picture.patternAlt',
        'A crane’s crease pattern in this style'
      );
    case 'simulation':
      return t(
        'dialogs:settings.paper.picture.simulationAlt',
        'A tube of diamond shapes, part way through folding, in this style'
      );
    case 'folded':
      return t('dialogs:settings.paper.picture.foldedAlt', 'A folded penguin in this style');
    case 'step':
      return t(
        'dialogs:settings.paper.picture.stepAlt',
        'A step of a crane’s diagram in this style'
      );
  }
}

/**
 * One of the pictures a style is shown in: its paper on a canvas, and over that a step's arrows. A
 * part of the style that is pointed out is found by what is around it: a side of the paper gets an
 * outline, and the lines of a kind the others step back from. A press on something in it picks the
 * part it is drawn from; the sidebar's rows do the same for the keyboard and for assistive tech,
 * which has it as a picture.
 */
export const PaperPictureView = memo(function PaperPictureView({
  id,
  live,
  pointed,
  onPoint,
  onPick,
}: {
  id: PaperPictureId;
  live: LivePaperStyles;
  pointed: PaperPartsOnShow['pointed'];
  onPoint: PaperPartsOnShow['point'];
  onPick: (part: PaperPart) => void;
}) {
  const { t } = useTranslation();
  const picture = PAPER_PICTURES[id];
  const { view, rims } = picture;
  const foldsAsEdges = usePaperStyleOnScreen(live, (style) => style.foldsAsEdges);
  const auxShows = usePaperStyleOnScreen(live, (style) => style.auxCreases.visible);
  const pointedOut = useStore(pointed, (part) =>
    part && isInPicture(picture, { foldsAsEdges, auxShows }, part) ? part : null
  );
  const rim = pointedOut && isPaperSidePart(pointedOut) ? rims[pointedOut] : '';

  /** The part under a pointer or a press, or null. An arrow's own ink is its, however wide that is. */
  const partAt = (event: MouseEvent): PaperPart | null => {
    if (event.target instanceof Element && event.target.closest('[data-arrows]')) return 'arrows';
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const at = shownAt([event.clientX - left, event.clientY - top], view, width, height);
    return partSeenAt(picture, { foldsAsEdges, auxShows }, at);
  };
  /** The part the mouse is on, in this picture: as it is now, for it can be left before that is drawn. */
  const under = useRef<PaperPart | null>(null);
  const [onPart, setOnPart] = useState(false);
  const point = useCallback(
    (part: PaperPart | null) => {
      if (part === under.current) return;
      under.current = part;
      setOnPart(part !== null);
      onPoint(part, 'picture');
    },
    [onPoint]
  );
  // The mouse does not leave a picture that is taken away from under it, as another is enlarged.
  useEffect(() => () => point(null), [point]);

  return (
    <div
      className={styles.picture}
      role="img"
      aria-label={pictureDescription(t, id)}
      data-pointed-out={pointedOut ?? undefined}
      data-on-part={onPart ? '' : undefined}
      onPointerMove={(event) => {
        if (event.pointerType !== 'touch') point(partAt(event));
      }}
      onPointerLeave={() => point(null)}
      onClick={(event) => {
        const part = partAt(event);
        if (part) onPick(part);
      }}
    >
      <PicturePaper picture={picture} live={live} pointedOut={pointedOut} />
      <svg
        className={styles.over}
        viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
        aria-hidden="true"
      >
        {rim && (
          <g className={styles.rim}>
            <path d={rim} />
            <path d={rim} />
          </g>
        )}
        {picture.marks && (
          <Marks
            id={id}
            live={live}
            opacity={
              pointedOut && isPaperLinePart(pointedOut) && pointedOut !== 'arrows'
                ? STEPPED_BACK
                : undefined
            }
          />
        )}
        {id === 'step' && (
          <foreignObject className={styles.text} {...STEP_TEXT}>
            <p>
              <b>4.</b>{' '}
              {t(
                'dialogs:settings.paper.picture.stepText',
                'Collapse the base along the shown creases.'
              )}
            </p>
          </foreignObject>
        )}
      </svg>
    </div>
  );
});

/** A picture's paper and its lines, painted again at every move of a drag that changes the style. */
function PicturePaper({
  picture,
  live,
  pointedOut,
}: {
  picture: PaperPicture;
  live: LivePaperStyles;
  pointedOut: PaperPart | null;
}) {
  const style = usePaperStyleOnScreen(live, (now) => now);
  const canvas = usePaintedCanvas(
    useCallback(
      (context, width, height) => {
        showOn(context, picture.view, width, height);
        drawPicture(context, picture, style, { pointedOut });
      },
      [picture, pointedOut, style]
    )
  );
  return <canvas ref={canvas} className={styles.paper} aria-hidden="true" />;
}

/** A step's arrows. */
const Marks = memo(function Marks({
  id,
  live,
  opacity,
}: {
  id: PaperPictureId;
  live: LivePaperStyles;
  opacity: number | undefined;
}) {
  const pen = usePaperStyleOnScreen(live, (style) => style.arrows);
  // React writes it to the page again for every new object, whether or not the markup in it is new.
  const html = useMemo(() => ({ __html: pictureMarks(PAPER_PICTURES[id], pen) }), [id, pen]);
  return <g data-arrows="" opacity={opacity} dangerouslySetInnerHTML={html} />;
});
