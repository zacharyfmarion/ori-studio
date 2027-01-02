import { useTranslation } from 'react-i18next';
import type { WebPageExportBinding } from '../../../diagram/webPage/useWebPageExport';
import { PaperStyleChoiceRow } from '../../paper/PaperStyleChoiceRow';
import { NumberRow, SegmentedRow, ToggleRow } from '../../ui/fieldRows';
import styles from './WebPageOptions.module.css';

/** Which steps the page has, how they are drawn, and whether its readers can have the crease patterns. */
export function WebPageOptions({ binding }: { binding: WebPageExportBinding }) {
  const { t } = useTranslation();
  const { creasePatterns, setCreasePatterns, hasPatterns, isSaving: disabled } = binding;
  return (
    <div className={styles.options}>
      <StepsRows binding={binding} />
      <PaperStyleChoiceRow
        label={t('dialogs:foldVideo.paperStyle', 'Paper style')}
        help={t('dialogs:webPage.paperStyleHelp', 'For this page only.')}
        value={binding.style}
        own={binding.ownStyle}
        disabled={disabled}
        keptLabel={t('panels:diagram.pagePane.keptStyle', 'This diagram’s own')}
        surface="web-page"
        onChange={binding.setStyle}
      />
      {/* The last row, so that none moves where the diagram turns out to have no crease pattern. */}
      {hasPatterns !== false && (
        <ToggleRow
          label={t('dialogs:foldVideo.pattern', 'Crease pattern')}
          help={t(
            'dialogs:webPage.patternHelp',
            'Lets readers see each step’s crease pattern beside the model.'
          )}
          note={
            creasePatterns
              ? undefined
              : t('dialogs:webPage.patternOff', 'Someone could still work it out from the file.')
          }
          checked={creasePatterns}
          disabled={disabled}
          divider={false}
          onChange={setCreasePatterns}
        />
      )}
    </div>
  );
}

function StepsRows({ binding }: { binding: WebPageExportBinding }) {
  const { t } = useTranslation();
  const { numbers, range, setRange, isSaving: disabled } = binding;
  const hasChoice = numbers !== null && numbers.from < numbers.to;
  return (
    <>
      <SegmentedRow
        label={t('dialogs:paperExport.scope', 'Steps')}
        shortLabel
        value={range ? 'some' : 'all'}
        disabled={disabled}
        onChange={(id) => setRange(id === 'some' ? numbers : null)}
        options={[
          { id: 'all', label: t('dialogs:paperExport.scopeAll', 'All steps') },
          {
            id: 'some',
            label: t('dialogs:webPage.scopeSome', 'Some steps'),
            disabled: !hasChoice,
          },
        ]}
      />
      {range && numbers && (
        <>
          <NumberRow
            label={t('dialogs:webPage.from', 'From step')}
            value={range.from}
            min={numbers.from}
            max={range.to}
            step={1}
            minChars={3}
            disabled={disabled}
            onCommit={(from) => setRange({ ...range, from })}
          />
          <NumberRow
            label={t('dialogs:webPage.to', 'To step')}
            value={range.to}
            min={range.from}
            max={numbers.to}
            step={1}
            minChars={3}
            disabled={disabled}
            onCommit={(to) => setRange({ ...range, to })}
          />
        </>
      )}
    </>
  );
}
