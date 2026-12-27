import { memo, useCallback, useId, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Upload } from 'lucide-react';
import type { PaperPresetRow } from '../../../lib/paperPresetRows';
import { Button } from '../../ui/Button';
import { PaperExportsChoice } from './PaperExportsChoice';
import { NewPaperStyleCard, PaperStyleCard } from './PaperStyleCard';
import type { LivePaperStyles } from './paperStyleHistory';
import { PaperTextButton } from './PaperTextButton';
import type { PaperStylesBinding } from './usePaperStyles';
import styles from './PaperStyleList.module.css';

/** The paper styles: a strip of cards, New style first, and which of them exports use. */
export const PaperStyleList = memo(function PaperStyleList({
  binding,
  live,
  phone,
  strip,
  onAdd,
  onDuplicate,
  onDelete,
  onImport,
}: {
  binding: PaperStylesBinding;
  live: LivePaperStyles;
  /** On a phone the choice for exports is at the foot of the screen, and a style's ⋯ by its name. */
  phone: boolean;
  /** The strip itself, for whoever scrolls it. */
  strip: Ref<HTMLDivElement>;
  onAdd: () => void;
  onDuplicate: (row: PaperPresetRow) => void;
  onDelete: (row: PaperPresetRow) => void;
  onImport: () => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const { rows, inUse, exportsUse, nameOf, exportFile } = binding;
  const exportFromCard = useCallback(
    (row: PaperPresetRow) => void exportFile(row, 'card'),
    [exportFile]
  );
  const importLabel = t('dialogs:settings.paper.presets.import', 'Import…');
  return (
    <section className={styles.list} aria-labelledby={titleId}>
      <div className={styles.head}>
        <h2 className={styles.title} id={titleId}>
          {t('dialogs:settings.paper.styles.title', 'Paper styles')}
        </h2>
        {phone ? (
          <PaperTextButton icon={<Upload size={17} aria-hidden="true" />} onClick={onImport}>
            {importLabel}
          </PaperTextButton>
        ) : (
          <Button variant="ghost" onClick={onImport}>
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
      <div ref={strip} className={styles.strip} role="group" aria-labelledby={titleId}>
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
            onUse={binding.use}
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
