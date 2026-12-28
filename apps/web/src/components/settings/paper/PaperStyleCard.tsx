import { memo, useCallback, useRef, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Lock, Plus } from 'lucide-react';
import type { PaperStyle } from '../../../lib/paper/paperStyle';
import type { PaperPresetRow } from '../../../lib/paperPresetRows';
import { drawPicture, PAPER_PICTURES, showOn } from './paperPictures';
import { StyleSwatch } from './PaperSamples';
import type { LivePaperStyles } from './paperStyleHistory';
import { PaperStyleMenu } from './PaperStyleMenu';
import { PaperStyleNameField } from './PaperStyleNameField';
import { usePaintedCanvas } from './usePaintedCanvas';
import { usePaperStyleOnScreen } from './usePaperStyleOnScreen';
import styles from './PaperStyleCard.module.css';

/**
 * A style in the strip: the folded figure in it, and its name, with a lock on a built-in. The one in
 * use is pressed in.
 */
export const PaperStyleCard = memo(function PaperStyleCard({
  row,
  live,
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
  live: LivePaperStyles;
  name: string;
  inUse: boolean;
  /** Exported pictures use it, and not the one on screen. */
  forExports: boolean;
  /**
   * On a phone a card is the picture and the name: the style's ⋯ is beside the name of the one in
   * use, and what exports use at the foot of the screen.
   */
  phone: boolean;
  onUse: (row: PaperPresetRow) => void;
  onRename: (row: PaperPresetRow, name: string) => void;
  onDuplicate: (row: PaperPresetRow) => void;
  onExport: (row: PaperPresetRow) => void;
  onDelete: (row: PaperPresetRow) => void;
}) {
  const { t } = useTranslation();
  const builtIn = row.builtIn !== null;
  const note = builtIn
    ? t('dialogs:settings.paper.styles.builtInNote', 'Built in. Edits make a copy.')
    : undefined;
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
        title={note ? `${name}\n${note}` : name}
        // Said in place of the title, which has the button's name in it.
        aria-description={note}
        onClick={() => onUse(row)}
        onDoubleClick={!phone && !builtIn ? rename : undefined}
      >
        <CardFace row={row} live={live} name={name} inUse={inUse} />
      </button>
      {renaming && (
        <PaperStyleNameField
          className={styles.rename}
          name={name}
          onRename={(to) => onRename(row, to)}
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
            onDuplicate={() => onDuplicate(row)}
            onExport={() => onExport(row)}
            onDelete={() => onDelete(row)}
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
});

/** What a card has of its style. The one in use may be being changed: it is as a drag has it now. */
function CardFace({
  row,
  live,
  name,
  inUse,
}: Pick<ComponentProps<typeof PaperStyleCard>, 'row' | 'live' | 'name' | 'inUse'>) {
  const { builtIn, preset } = row;
  const style = usePaperStyleOnScreen(live, (now) => (inUse ? now : preset.style));
  return (
    <>
      <StylePicture style={style} />
      <span className={styles.label}>
        <span className={styles.swatch}>
          <StyleSwatch style={style} />
        </span>
        <span className={styles.name}>{name}</span>
        {builtIn && <Lock className={styles.lock} size={12} aria-hidden="true" />}
      </span>
    </>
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

/** What is on show of the folded figure: all of it, with room around it. */
const FIGURE = { x: 0, y: -44, width: 400, height: 384 };
/** A figure this small has its lines drawn this much heavier than to scale. */
const PEN_SCALE = 2.6;
/** The finest edges it is drawn with, in pt: finer, and it has no outline. */
const FINEST_EDGE_PT = 0.5;

function StylePicture({ style }: { style: PaperStyle }) {
  const canvas = usePaintedCanvas(
    useCallback(
      (context, width, height) => {
        const { edges } = style;
        showOn(context, FIGURE, width, height);
        drawPicture(
          context,
          PAPER_PICTURES.folded,
          { ...style, edges: { ...edges, width: Math.max(FINEST_EDGE_PT, edges.width) } },
          { penScale: PEN_SCALE }
        );
      },
      [style]
    )
  );
  return (
    <span className={styles.picture} aria-hidden="true">
      <canvas ref={canvas} className={styles.figure} />
    </span>
  );
}
