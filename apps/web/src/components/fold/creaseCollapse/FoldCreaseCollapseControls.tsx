import { useTranslation } from 'react-i18next';
import { CpDiagnosticGlyph } from '../../../cp-workspace/diagnostics/CpDiagnosticGlyph';
import type { FoldCollapseTo } from '../../../fold/document/foldSequenceDocument';
import type { FoldCreaseCollapseControls as Controls } from '../../../fold/creaseCollapse/creaseCollapseToolWindow';
import { FieldRow } from '../../ui/fieldRows/FieldRow';
import { SegmentedRow } from '../../ui/fieldRows/SegmentedRow';
import { ToggleRow } from '../../ui/fieldRows/ToggleRow';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { FoldKindMark } from '../FoldKindMark';
import styles from './FoldCreaseCollapseControls.module.css';

/**
 * Each letter by the mark the rest of Fold draws it with: Auxiliary, a flat
 * line, by the Precrease kind's dashed mark — what a precrease leaves — so
 * the solid line keeps meaning a crease the paper already has.
 */
const MARKS: Readonly<Record<FoldCollapseTo, 'valley' | 'mountain' | 'precrease'>> = {
  valley: 'valley',
  mountain: 'mountain',
  open: 'precrease',
};

/**
 * Collapse's controls in the Fold tool window
 * (`fold/creaseCollapse/creaseCollapseToolWindow`): whether a click sets a
 * crease the paper has or draws a new one, the letter it sets, Crease
 * through all layers, then how many creases are set and where they stand.
 * The status line keeps its room whether or not it has words, so a message
 * that comes and goes never moves the rows above it.
 */
export function FoldCreaseCollapseControls({ controls }: { controls: Controls }) {
  const { t } = useTranslation();
  const { mode, letter, throughAll } = controls;
  return (
    <div className={styles.root} data-fold-collapse="">
      <SegmentedRow
        label={mode.label}
        value={mode.value}
        options={mode.options.map((option) => ({
          id: option.value,
          label: option.label,
          tooltip: option.tooltip,
          disabled: option.disabled,
        }))}
        disabled={mode.disabled}
        divider={false}
        onChange={(value) => mode.set(value === 'new' ? 'new' : 'existing')}
      />
      <FieldRow label={letter.label} kind="segmented" divider={false} disabled={letter.disabled}>
        <SegmentedControl<FoldCollapseTo>
          size="sm"
          iconsOnly
          aria-label={letter.label}
          value={letter.value}
          disabled={letter.disabled}
          options={letter.options.map((option) => ({
            value: option.value,
            label: option.label,
            icon: <FoldKindMark kind={MARKS[option.value]} />,
            tooltip: option.label,
          }))}
          onChange={letter.set}
        />
      </FieldRow>
      <ToggleRow
        label={throughAll.label}
        checked={throughAll.checked}
        disabled={throughAll.disabled}
        divider={false}
        onChange={throughAll.set}
      />
      <p className={styles.count} data-fold-collapse-count="">
        {controls.count}
      </p>
      <p
        className={styles.status}
        role="status"
        aria-live="polite"
        data-refused={controls.refused ? '' : undefined}
      >
        {controls.glyphs.length > 0 && (
          // The shapes the panes mark the vertices counted with, as Edit's list draws them.
          <span className={styles.glyphs} data-fold-collapse-glyphs="">
            {controls.glyphs.map((finding) => (
              <CpDiagnosticGlyph key={finding.id} t={t} entry={finding} />
            ))}
          </span>
        )}
        {controls.status ?? ''}
      </p>
    </div>
  );
}
