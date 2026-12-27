import { memo, useRef, type ComponentProps, type PointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useEventCallback } from '../../../hooks/useEventCallback';
import { DesignedBy } from '../../start/DesignedBy';
import { START_FIGURES } from '../../start/startFigures';
import { IconButton } from '../../ui/IconButton';
import { SegmentedControl } from '../../ui/SegmentedControl';
import type { PaperPart } from './paperParts';
import { PAPER_PICTURE_IDS, type PaperPictureId } from './paperPictures';
import { PaperPictureView } from './PaperPictureView';
import styles from './PaperPictureTiles.module.css';

function pictureName(t: TFunction, id: PaperPictureId): string {
  switch (id) {
    case 'pattern':
      return t('dialogs:settings.paper.picture.pattern', 'Crease pattern');
    case 'simulation':
      return t('dialogs:settings.paper.picture.simulation', 'Simulation');
    case 'folded':
      return t('dialogs:settings.paper.picture.folded', 'Folded figure');
    case 'step':
      return t('dialogs:settings.paper.picture.step', 'Diagram step');
  }
}

/** A picture's name on a phone, where the four share a line. */
function pictureTabName(t: TFunction, id: PaperPictureId): string {
  switch (id) {
    case 'pattern':
      return t('dialogs:settings.paper.picture.patternTab', 'Pattern');
    case 'simulation':
      return pictureName(t, id);
    case 'folded':
      return t('dialogs:settings.paper.picture.foldedTab', 'Folded');
    case 'step':
      return t('dialogs:settings.paper.picture.stepTab', 'Step');
  }
}

/** What a picture's name does not say of it, or null. */
function PictureNote({ id }: { id: PaperPictureId }): ReactNode {
  const { t } = useTranslation();
  if (id === 'folded') {
    return <DesignedBy designer={START_FIGURES.penguin.designer} linkClassName={styles.designer} />;
  }
  return id === 'step'
    ? t('dialogs:settings.paper.picture.stepNote', 'Diagrams keep their own style')
    : null;
}

const HAS_NOTE: ReadonlySet<PaperPictureId> = new Set(['folded', 'step']);

type PaperPicturesProps = Omit<ComponentProps<typeof PaperPictureView>, 'id'>;

/** The style in the four things it is used for, all at once; or one of them, larger. */
export function PaperPictureTiles({
  enlarged,
  onEnlarge,
  ...picture
}: PaperPicturesProps & {
  enlarged: PaperPictureId | null;
  onEnlarge: (id: PaperPictureId | null) => void;
}) {
  return (
    <div className={styles.look}>
      <div className={styles.pictures} data-enlarged={enlarged ? '' : undefined}>
        {PAPER_PICTURE_IDS.filter((id) => !enlarged || id === enlarged).map((id) => (
          <figure key={id} className={styles.tile} data-paper-picture={id}>
            <div className={styles.canvas}>
              <PaperPictureView id={id} {...picture} />
            </div>
            <TileFoot id={id} enlarged={enlarged !== null} onEnlarge={onEnlarge} />
          </figure>
        ))}
      </div>
    </div>
  );
}

/** What a picture is of, and the button that has it alone, or all four again. */
const TileFoot = memo(function TileFoot({
  id,
  enlarged,
  onEnlarge,
}: {
  id: PaperPictureId;
  enlarged: boolean;
  onEnlarge: (id: PaperPictureId | null) => void;
}) {
  const { t } = useTranslation();
  const name = pictureName(t, id);
  const sizeLabel = enlarged
    ? t('dialogs:settings.paper.picture.showAll', 'Show all four')
    : t('dialogs:settings.paper.picture.enlarge', 'Enlarge');
  return (
    <>
      <span className={styles.size}>
        <IconButton
          size="sm"
          title={sizeLabel}
          aria-label={`${sizeLabel}: ${name}`}
          onClick={() => onEnlarge(enlarged ? null : id)}
        >
          {enlarged ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </IconButton>
      </span>
      <figcaption className={styles.caption}>
        {name}
        {HAS_NOTE.has(id) && (
          <span className={styles.note}>
            <PictureNote id={id} />
          </span>
        )}
      </figcaption>
    </>
  );
});

/** How far a finger goes across a picture to turn to the next, in px. */
const SWIPE_PX = 44;

/** On a phone, one of the four, with a tab for each under it. A swipe goes to the next one. */
export function PaperPictureTabs({
  view,
  onView,
  onPick,
  ...picture
}: PaperPicturesProps & { view: PaperPictureId; onView: (id: PaperPictureId) => void }) {
  const { t } = useTranslation();
  const pressed = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const lift = (event: PointerEvent) => {
    const from = pressed.current;
    pressed.current = null;
    if (!from) return;
    const across = event.clientX - from.x;
    if (Math.abs(across) < SWIPE_PX || Math.abs(across) < Math.abs(event.clientY - from.y)) return;
    swiped.current = true;
    const next = PAPER_PICTURE_IDS[PAPER_PICTURE_IDS.indexOf(view) + (across < 0 ? 1 : -1)];
    if (next) onView(next);
  };
  // The press that ends a swipe is not one on what it ends over.
  const pick = useEventCallback((part: PaperPart) => {
    if (!swiped.current) onPick(part);
  });
  return (
    <div className={styles.look} data-tabs="">
      <figure
        className={styles.tile}
        data-paper-picture={view}
        onPointerDown={(event) => {
          pressed.current = { x: event.clientX, y: event.clientY };
          swiped.current = false;
        }}
        onPointerUp={lift}
        onPointerCancel={() => {
          pressed.current = null;
        }}
      >
        <div className={styles.canvas}>
          <PaperPictureView id={view} {...picture} onPick={pick} />
        </div>
        {HAS_NOTE.has(view) && (
          <figcaption className={styles.caption}>
            <span className={styles.note}>
              <PictureNote id={view} />
            </span>
          </figcaption>
        )}
      </figure>
      <div className={styles.tabs}>
        <SegmentedControl
          size="lg"
          fill
          aria-label={t('dialogs:settings.paper.picture.tabs', 'Picture')}
          value={view}
          onChange={onView}
          options={PAPER_PICTURE_IDS.map((id) => ({ value: id, label: pictureTabName(t, id) }))}
        />
      </div>
    </div>
  );
}
