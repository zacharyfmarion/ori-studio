import { memo, useCallback, useMemo, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useStore } from 'zustand';
import { isPaperLinePart, isPaperSidePart, type PaperPart } from './paperParts';
import {
  drawPicture,
  PAPER_PICTURES,
  pictureMarks,
  pictureShows,
  pictureTargets,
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
        'A crane’s base part way through its collapse, in this style'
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

/** The part of the style under a pointer or a press, or null. */
function partAt(target: EventTarget): PaperPart | null {
  const found = target instanceof Element ? target.closest('[data-part]') : null;
  return (found?.getAttribute('data-part') as PaperPart | null | undefined) ?? null;
}

/**
 * One of the pictures a style is shown in: its paper on a canvas, and over that a step's arrows and
 * what can be pressed. A part of the style that is pointed out is found by what is around it: a side
 * of the paper gets an outline, and the lines of a kind the others step back from. A press on
 * something in it picks the part it is drawn from; the sidebar's rows do the same for the keyboard
 * and for assistive tech, which has it as a picture.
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
  const pointedOut = useStore(pointed, (part) =>
    part && pictureShows(picture, { foldsAsEdges }, part) ? part : null
  );
  const rim = pointedOut && isPaperSidePart(pointedOut) ? rims[pointedOut] : '';
  const point = (event: PointerEvent, part: PaperPart | null) => {
    if (event.pointerType !== 'touch') onPoint(part, 'picture');
  };

  return (
    <div
      className={styles.picture}
      role="img"
      aria-label={pictureDescription(t, id)}
      data-page={id === 'step' || undefined}
      data-pointed-out={pointedOut ?? undefined}
      onPointerOver={(event) => point(event, partAt(event.target))}
      onPointerLeave={(event) => point(event, null)}
      onClick={(event) => {
        const part = partAt(event.target);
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
        <Targets id={id} live={live} />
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
  return <canvas ref={canvas} className={styles.paper} />;
}

/** What a press on a picture lands on: its paper, and room round each line. Nothing of it is seen. */
const Targets = memo(function Targets({ id, live }: { id: PaperPictureId; live: LivePaperStyles }) {
  const foldsAsEdges = usePaperStyleOnScreen(live, (style) => style.foldsAsEdges);
  const auxShows = usePaperStyleOnScreen(live, (style) => style.auxCreases.visible);
  return (
    <g className={styles.targets}>
      {pictureTargets(PAPER_PICTURES[id], { foldsAsEdges, auxShows }).map(
        ({ part, path }, index) => (
          <path
            key={index}
            d={path}
            data-part={part}
            data-line={isPaperLinePart(part) || undefined}
          />
        )
      )}
    </g>
  );
});

/** A step's arrows, and over them the same again, unseen and wider, to be pressed. */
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
  return (
    <>
      <g className={styles.marks} opacity={opacity} dangerouslySetInnerHTML={html} />
      <g className={styles.markTargets} data-part="arrows" dangerouslySetInnerHTML={html} />
    </>
  );
});
