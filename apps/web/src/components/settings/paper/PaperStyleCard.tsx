import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Plus } from 'lucide-react';
import { PT_TO_CSS_PX, type PaperStyle } from '../../../lib/paper/paperStyle';
import type { PaperPresetRow } from '../../../lib/paperPresetRows';
import { drawPicture, PAPER_PICTURES } from './paperPictures';
import { StyleSwatch } from './PaperSamples';
import { PaperStyleMenu } from './PaperStyleMenu';
import { PaperStyleNameField } from './PaperStyleNameField';
import styles from './PaperStyleCard.module.css';

/** A style in the strip: the folded figure in it, and its name. The one in use is pressed in. */
export function PaperStyleCard({
  row,
  name,
  inUse,
  forExports,
  phone,
  onUse,
  onRename,
  onDuplicate,
  onExport,
  onDelete,
}: {
  row: PaperPresetRow;
  name: string;
  inUse: boolean;
  /** Exported pictures use it, and not the one on screen. */
  forExports: boolean;
  /**
   * On a phone a card is the picture and the name: the style's ⋯ is beside the name of the one in
   * use, and what exports use at the foot of the screen.
   */
  phone: boolean;
  onUse: () => void;
  onRename: (name: string) => void;
  onDuplicate: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const pick = useRef<HTMLButtonElement>(null);
  /** Whether the name's field has yet to take the keyboard. */
  const starts = useRef(false);
  const rename = () => {
    starts.current = true;
    setRenaming(true);
  };
  return (
    <div
      className={styles.card}
      data-paper-style={row.key}
      data-in-use={inUse || undefined}
      data-menu-open={menuOpen || undefined}
    >
      <button
        ref={pick}
        type="button"
        className={styles.pick}
        aria-pressed={inUse}
        title={name}
        onClick={onUse}
        onDoubleClick={!phone && row.builtIn === null ? rename : undefined}
      >
        <StylePicture style={row.preset.style} />
        <span className={styles.label}>
          {!phone && <StyleSwatch style={row.preset.style} />}
          <span className={styles.name}>{name}</span>
        </span>
      </button>
      {renaming && (
        <PaperStyleNameField
          className={styles.rename}
          name={name}
          onRename={onRename}
          onDone={() => setRenaming(false)}
          onKeyedOut={() => pick.current?.focus({ preventScroll: true })}
          takesFocus={() => {
            const now = starts.current;
            starts.current = false;
            return now;
          }}
        />
      )}
      {!phone && !renaming && (
        <span className={styles.menu}>
          <PaperStyleMenu
            row={row}
            name={name}
            onRename={rename}
            onDuplicate={onDuplicate}
            onExport={onExport}
            onDelete={onDelete}
            onOpenChange={setMenuOpen}
          />
        </span>
      )}
      {inUse && (
        <span className={styles.check} aria-hidden="true">
          <Check size={12} strokeWidth={3.2} />
        </span>
      )}
      {forExports && !phone && (
        <span className={styles.tag}>
          {t('dialogs:settings.paper.styles.forExports', 'For exports')}
        </span>
      )}
    </div>
  );
}

/** The first card: another style, from the one in use. */
export function NewPaperStyleCard({ phone, onAdd }: { phone: boolean; onAdd: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className={styles.new} data-new-paper-style="" onClick={onAdd}>
      <Plus size={20} aria-hidden="true" />
      {t('dialogs:settings.paper.styles.new', 'New style')}
      {!phone && (
        <small className={styles.newNote}>
          {t('dialogs:settings.paper.styles.newNote', 'Starts as a copy of the one in use')}
        </small>
      )}
    </button>
  );
}

/**
 * A card's picture, in px: as wide for its height as the lowest card is, so that any other shows less
 * of its sides and all of its height.
 */
const PICTURE = { width: 212, height: 96 };
/** The figure in it, in the picture's own px. */
const FIGURE = { x: 16, y: 8, width: 368, height: 280 };
/** A figure this small has its lines drawn this much heavier than to scale. */
const PEN_BOOST = 2.1;
/** The finest edges it is drawn with, in pt: finer, and it has no outline. */
const FINEST_EDGE_PT = 0.5;

/** The folded figure in a style, painted again only when the style changes. */
function StylePicture({ style }: { style: PaperStyle }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!canvas.current || !context) return;
    const dpr = Math.max(2, window.devicePixelRatio || 1);
    canvas.current.width = PICTURE.width * dpr;
    canvas.current.height = PICTURE.height * dpr;
    const scale = (PICTURE.height / FIGURE.height) * dpr;
    const left = (PICTURE.width * dpr - FIGURE.width * scale) / 2;
    context.clearRect(0, 0, canvas.current.width, canvas.current.height);
    drawPicture(
      context,
      PAPER_PICTURES.folded,
      { ...style, edges: { ...style.edges, width: Math.max(FINEST_EDGE_PT, style.edges.width) } },
      {
        project: ([x, y]) => [left + (x - FIGURE.x) * scale, (y - FIGURE.y) * scale],
        unitsPerPt: PT_TO_CSS_PX * scale * PEN_BOOST,
      }
    );
  }, [style]);
  return <canvas ref={canvas} className={styles.picture} aria-hidden="true" />;
}
