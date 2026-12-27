import { useMemo, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { PaperStyle } from '../../../lib/paper/paperStyle';
import { isPaperLinePart, isPaperSidePart, type PaperPart } from './paperParts';
import {
  PAPER_PICTURES,
  pictureLayers,
  pictureTargets,
  type PaperPictureId,
  type PictureLayer,
} from './paperPictures';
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
 * One of the pictures a style is shown in. A part of the style that is pointed out stands out in
 * it: a side of the paper gets an outline, and the lines of a kind the others fade away from. A
 * press on something in it picks the part it is drawn from; the sidebar's rows do the same for
 * the keyboard and for assistive tech, which has it as a picture.
 */
export function PaperPictureView({
  id,
  style,
  lit,
  onPoint,
  onPick,
}: {
  id: PaperPictureId;
  style: PaperStyle;
  lit: PaperPart | null;
  /** The mouse is over a part of the picture, or over none of it. */
  onPoint: (part: PaperPart | null) => void;
  onPick: (part: PaperPart) => void;
}) {
  const { t } = useTranslation();
  const picture = PAPER_PICTURES[id];
  const litLine = lit && isPaperLinePart(lit) ? lit : null;
  const layers = useMemo(() => pictureLayers(picture, style, litLine), [picture, style, litLine]);
  const targets = useMemo(() => pictureTargets(picture, style), [picture, style]);
  const marks = layers.filter(({ part }) => part === 'arrows');
  const fades = litLine !== null && layers.some(({ part }) => part === litLine);
  const rim = lit && isPaperSidePart(lit) ? picture.rims[lit] : '';
  const onPage = id === 'step';

  const point = (event: PointerEvent, part: PaperPart | null) => {
    if (event.pointerType !== 'touch') onPoint(part);
  };

  return (
    <svg
      className={styles.picture}
      viewBox={`0 0 ${picture.size.width} ${picture.size.height}`}
      role="img"
      aria-label={pictureDescription(t, id)}
      onPointerOver={(event) => point(event, partAt(event.target))}
      onPointerLeave={(event) => point(event, null)}
      onClick={(event) => {
        const part = partAt(event.target);
        if (part) onPick(part);
      }}
    >
      {onPage && <rect className={styles.page} x="64" y="8" width="272" height="278" rx="3" />}
      <g transform={onPage ? 'translate(48 9) scale(0.76)' : undefined}>
        {layers.map((layer, index) => (
          <Markup
            key={index}
            className={styles.layer}
            layer={layer}
            faded={fades && isPaperLinePart(layer.part) && layer.part !== litLine}
          />
        ))}
        {rim && (
          <g className={styles.rim}>
            <path d={rim} />
            <path d={rim} />
          </g>
        )}
        {/* What a press lands on, over the picture: room round each line, and no more to draw. */}
        <g className={styles.targets}>
          {targets.map(({ part, path }, index) => (
            <path
              key={index}
              d={path}
              data-part={part}
              data-line={isPaperLinePart(part) || undefined}
            />
          ))}
          {marks.map((layer, index) => (
            <Markup key={index} className={styles.markTargets} layer={layer} />
          ))}
        </g>
      </g>
      {onPage && (
        <foreignObject x="84" y="244" width="236" height="38">
          <p className={styles.pageText}>
            <b>4.</b>{' '}
            {t(
              'dialogs:settings.paper.picture.stepText',
              'Collapse the base along the shown creases.'
            )}
          </p>
        </foreignObject>
      )}
    </svg>
  );
}

function Markup({
  className,
  layer,
  faded = false,
}: {
  className: string;
  layer: PictureLayer;
  faded?: boolean;
}) {
  const { part, markup } = layer;
  // React writes it to the page again for every new object, whether or not the markup in it is new.
  const html = useMemo(() => ({ __html: markup }), [markup]);
  return (
    <g
      className={className}
      data-part={part}
      data-faded={faded || undefined}
      dangerouslySetInnerHTML={html}
    />
  );
}
