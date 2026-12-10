import { useTranslation } from 'react-i18next';
import type { DiagramPageSetting } from '../../analytics';
import {
  DEFAULT_FLOW_PACKING,
  FLOW_WEIGHT_RANGE,
  type DiagramFlowBands,
  type DiagramPageSetup,
  type DiagramStepNumberPlace,
} from '../../diagram/document/diagramDocument';
import { useDiagramPageActions } from '../../diagram/pages/useDiagramPageActions';
import { Button } from '../ui/Button';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { SegmentedRow, SelectRow, SliderRow, ToggleRow } from '../ui/fieldRows';
import styles from './DiagramPagePacking.module.css';

/**
 * The band counts offered: Auto and the odd counts. A page that hands the lane
 * on in a spread — a left page over its spine, a right page at its page turn
 * (`handsLaneOn`) — must end its last band at its right edge, so it takes an
 * odd count; an even one would be rounded on such a page, so it is not offered
 * (Zach, 12 Oct).
 */
const BANDS: readonly DiagramFlowBands[] = ['auto', 3, 5];

/** The weights move in twentieths, as the prototype's sliders did. */
const WEIGHT_STEP = 0.05;

type FlowWeight = 'flowPreferBands' | 'flowNesting' | 'flowSteadiness';

/**
 * The Page pane's Packing section (`implementation-plans/diagram-flow-packing.md`,
 * Decision 7), the flow's alone: how its pages are packed — Bands, Prefer three
 * bands while Bands is Auto, Steps in bends, Nesting and Scale steadiness —
 * where its step numbers go (`implementation-plans/step-number-placement.md`),
 * and the way to pack them again, the current page (`useCurrentDiagramPage`)
 * or every one. A packing setting changes every page's structure, so every
 * page is packed again as it lands; a slider hands its value over where it is
 * let go, so a drag packs them once. Where the numbers go is no part of a
 * page's structure: every page keeps its layout, and a re-pack makes room.
 */
export function DiagramPagePacking({
  page,
  readOnly,
  setPage,
  setStepNumbers,
}: {
  page: DiagramPageSetup;
  readOnly: boolean;
  /** One page-setup change: one undo step, and one count of `setting`. */
  setPage: (patch: Partial<DiagramPageSetup>, setting: DiagramPageSetting) => void;
  /** Where the step numbers go: one undo step, a number moved by hand kept where it is. */
  setStepNumbers: (rule: DiagramStepNumberPlace) => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const { repackPage, repackAll } = useDiagramPageActions('page_pane');
  const weight = (value: number) =>
    new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(value);
  const weightRow = (
    key: FlowWeight,
    setting: DiagramPageSetting,
    label: string,
    help: string,
    nested = false
  ) => (
    <SliderRow
      label={label}
      help={help}
      nested={nested}
      value={page[key]}
      min={FLOW_WEIGHT_RANGE.min}
      max={FLOW_WEIGHT_RANGE.max}
      step={WEIGHT_STEP}
      format={weight}
      disabled={readOnly}
      onCommit={(value) => setPage({ [key]: value }, setting)}
      onReset={
        page[key] !== DEFAULT_FLOW_PACKING[key]
          ? () => setPage({ [key]: DEFAULT_FLOW_PACKING[key] }, setting)
          : undefined
      }
    />
  );
  return (
    // Closed until opened, as Edit's More foldability settings is: the defaults suit most diagrams.
    <CollapsibleSection collapsible title={t('panels:diagram.packing.title', 'Packing')}>
      <SegmentedRow
        label={t('panels:diagram.packing.bands', 'Bands')}
        help={t(
          'panels:diagram.packing.bandsHelp',
          'How many times the path crosses a page. Auto tries each count and keeps the one that prints the steps largest.'
        )}
        value={String(page.flowBands)}
        disabled={readOnly}
        options={BANDS.map((bands) => ({
          id: String(bands),
          label: bands === 'auto' ? t('panels:diagram.packing.bandsAuto', 'Auto') : String(bands),
        }))}
        onChange={(id) =>
          setPage(
            { flowBands: id === 'auto' ? 'auto' : (Number(id) as DiagramFlowBands) },
            'flow_bands'
          )
        }
      />
      {page.flowBands === 'auto' &&
        weightRow(
          'flowPreferBands',
          'flow_prefer_bands',
          t('panels:diagram.packing.preferBands', 'Prefer three bands'),
          t(
            'panels:diagram.packing.preferBandsHelp',
            'How strongly Auto keeps to three bands where another count would print the steps a little larger.'
          ),
          true
        )}
      <ToggleRow
        label={t('panels:diagram.packing.bendSteps', 'Steps in bends')}
        help={t(
          'panels:diagram.packing.bendStepsHelp',
          'Let a step stand at the page’s edge, where the path turns from one band into the next, when that packs the page better.'
        )}
        checked={page.flowBendSteps}
        disabled={readOnly}
        onChange={(flowBendSteps) => setPage({ flowBendSteps }, 'flow_bend_steps')}
      />
      {weightRow(
        'flowNesting',
        'flow_nesting',
        t('panels:diagram.packing.nesting', 'Nesting'),
        t(
          'panels:diagram.packing.nestingHelp',
          'How far the steps in a band rise and drop in turn, so that a tall step and a short one beside it fit together.'
        )
      )}
      {weightRow(
        'flowSteadiness',
        'flow_steadiness',
        t('panels:diagram.packing.steadiness', 'Scale steadiness'),
        t(
          'panels:diagram.packing.steadinessHelp',
          'How closely each page keeps to the size the page before it prints its steps at. Higher keeps the steps one size from page to page; lower lets each page fill itself.'
        )
      )}
      <SelectRow
        label={t('panels:diagram.packing.stepNumbers', 'Step numbers')}
        help={t(
          'panels:diagram.packing.stepNumbersHelp',
          'Where each step’s number goes: the top left corner of its box, or 4 mm from the top left of what the step draws. Switching keeps every page as it is; re-pack the pages to make room for the numbers.'
        )}
        value={page.stepNumbers}
        disabled={readOnly}
        options={[
          { id: 'box', label: t('panels:diagram.packing.stepNumbersBox', 'At corner') },
          { id: 'ink', label: t('panels:diagram.packing.stepNumbersInk', 'By drawing') },
        ]}
        onChange={(id) => void setStepNumbers(id as DiagramStepNumberPlace)}
      />
      <div className={styles.actions}>
        {[repackPage, repackAll].map(
          (action) =>
            action && (
              <Button
                key={action.id}
                size="sm"
                disabled={action.disabled}
                title={action.hint}
                onClick={action.run}
              >
                {action.label}
              </Button>
            )
        )}
      </div>
    </CollapsibleSection>
  );
}
