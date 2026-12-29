import {
  memo,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Upload } from 'lucide-react';
import type { PaperPresetRow } from '../../../lib/paperPresetRows';
import { Button } from '../../ui/Button';
import { PaperExportsChoice } from './PaperExportsChoice';
import { NewPaperStyleCard, PaperStyleCard } from './PaperStyleCard';
import type { LivePaperStyles } from './paperStyleHistory';
import { PaperTextButton } from './PaperTextButton';
import { useOverflowEnds } from './useOverflowEnds';
import type { PaperStylesBinding } from './usePaperStyles';
import styles from './PaperStyleList.module.css';

/**
 * All of a card the keyboard comes to: the browser is content with an edge of it in sight. One that
 * is pressed stays where it is, under the mouse.
 */
const bringWhole = (event: FocusEvent<HTMLElement>) => {
  if (!event.target.matches(':focus-visible')) return;
  const card = [...event.currentTarget.children].find((each) => each.contains(event.target));
  card?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
};

/**
 * How far a card is from an end of the strip to be clear of its fade: its `scroll-padding`, but for
 * what the browser rounds a scroll by.
 */
const CLEAR_OF_END_PX = 39;

/**
 * Has the card in use in sight along the strip, as near its start as that goes. `scrollIntoView` moves
 * what the strip is in as well.
 */
function showInUse(strip: HTMLElement | null) {
  const card = strip?.querySelector('[data-in-use]');
  if (!strip || !card) return;
  const [its, all] = [card.getBoundingClientRect(), strip.getBoundingClientRect()];
  const past = its.right + CLEAR_OF_END_PX - all.right;
  if (past <= 0 && its.left - CLEAR_OF_END_PX >= all.left) return;
  strip.scrollLeft = Math.max(0, strip.scrollLeft + past);
}

/** The paper styles: a strip of cards, New style first, and which of them exports use. */
export const PaperStyleList = memo(function PaperStyleList({
  binding,
  live,
  phone,
  strip,
  onAdd,
  onDuplicate,
  onDelete,
}: {
  binding: PaperStylesBinding;
  live: LivePaperStyles;
  /** On a phone the choice for exports is at the foot of the screen, and a style's ⋯ by its name. */
  phone: boolean;
  /** The strip itself, for whoever puts the keyboard on a card of it. */
  strip: RefObject<HTMLDivElement | null>;
  onAdd: () => void;
  onDuplicate: (row: PaperPresetRow) => void;
  onDelete: (row: PaperPresetRow) => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const { rows, inUse, exportsUse, nameOf, use: putInUse, importFile, exportFile } = binding;
  /** The card pressed last, until another comes into use. */
  const pressed = useRef<string | null>(null);
  const press = useCallback(
    (row: PaperPresetRow) => {
      pressed.current = row.key;
      putInUse(row);
    },
    [putInUse]
  );
  // Not only as it opens: a change to a built-in makes a copy of it, first of them all, and an undo can
  // go back to one far along. One that is pressed stays where it is.
  useLayoutEffect(() => {
    if (pressed.current !== inUse.key) showInUse(strip.current);
    pressed.current = null;
  }, [strip, inUse.key]);
  const goesOn = useOverflowEnds(strip, rows.length);
  const exportFromCard = useCallback(
    (row: PaperPresetRow) => void exportFile(row, 'card'),
    [exportFile]
  );
  /** A style that was in use already changes nothing, and may be out of sight. */
  const importStyle = async () => {
    if (await importFile()) showInUse(strip.current);
  };
  const importLabel = t('dialogs:settings.paper.presets.import', 'Import…');
  return (
    <section className={styles.list} aria-labelledby={titleId}>
      <div className={styles.head}>
        <h2 className={styles.title} id={titleId}>
          {t('dialogs:settings.paper.styles.title', 'Paper styles')}
        </h2>
        {phone ? (
          <PaperTextButton
            icon={<Upload size={17} aria-hidden="true" />}
            onClick={() => void importStyle()}
          >
            {importLabel}
          </PaperTextButton>
        ) : (
          <Button variant="ghost" onClick={() => void importStyle()}>
            <Upload size={15} aria-hidden="true" />
            {importLabel}
          </Button>
        )}
        {!phone && (
          <div className={styles.exports}>
            <PaperExportsChoice {...binding} />
          </div>
        )}
      </div>
      <div
        ref={strip}
        className={styles.strip}
        data-goes-on={goesOn}
        role="group"
        aria-labelledby={titleId}
        onFocus={bringWhole}
      >
        <NewPaperStyleCard phone={phone} onAdd={onAdd} />
        {rows.map((row, index) => (
          <PaperStyleCard
            // By its place from the end: one that is renamed, or has another come before it, is the
            // same card, with its menu.
            key={row.builtIn ?? rows.length - index}
            row={row}
            live={live}
            name={nameOf(row)}
            inUse={row.key === inUse.key}
            forExports={row.key === exportsUse?.key}
            phone={phone}
            onUse={press}
            onRename={binding.rename}
            onDuplicate={onDuplicate}
            onExport={exportFromCard}
            onDelete={onDelete}
          />
        ))}
      </div>
    </section>
  );
});
