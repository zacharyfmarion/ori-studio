import { useTranslation } from 'react-i18next';
import { LayoutGrid, Waypoints } from 'lucide-react';
import {
  DEFAULT_PATH_WIDTH_MM,
  FIRST_PAGE_NUMBER_RANGE,
  PAGE_COLUMNS_RANGE,
  PAGE_MARGIN_MM_RANGE,
  PAGE_ROWS_RANGE,
  PAPER_SIDE_MM_RANGE,
  PAPER_SIZES,
  PATH_WIDTH_MM_RANGE,
  STEPS_PER_PAGE_RANGE,
  type DiagramFlowContinuation,
  type DiagramHanStyle,
  type DiagramPageLayout,
  type DiagramPageOrientation,
  type DiagramPageSide,
  type DiagramPaperSize,
} from '../../diagram/document/diagramDocument';
import { hasTitleBlock } from '../../diagram/pages/pagePlan';
import { layoutLabel, orientationLabel, paperSizeLabel } from '../../diagram/pages/pageSetupLabels';
import { printPaper } from '../../diagram/pages/printPaper';
import { useDiagramPageSetup } from '../../diagram/pages/useDiagramPageSetup';
import { DiagramPagePacking } from '../diagram/DiagramPagePacking';
import { DiagramPagePlacements } from '../diagram/DiagramPagePlacements';
import { CurrentDiagramPageStepsRow } from '../diagram/DiagramPageStepsRow';
import { DiagramPathColorRow } from '../diagram/DiagramPathColorRow';
import { DiagramStepNumbersRow } from '../diagram/DiagramStepNumbersRow';
import { DiagramStyleControl } from '../diagram/DiagramStyleControl';
import { DiagramTitleBlockSection } from '../diagram/DiagramTitleBlockSection';
import { DiagramTitleRow } from '../diagram/DiagramTitleRow';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { NumberRow, SegmentedRow, SelectRow, ToggleRow } from '../ui/fieldRows';
import { OptionCards } from '../ui/OptionCard';
import styles from './DiagramPagePanel.module.css';

/** A custom side as typed: to a tenth of a millimetre, so US Letter's 215.9 survives Custom. */
const tenthMm = (mm: number) => Math.round(mm * 10) / 10;

/**
 * The Page pane, its settings grouped by what they cover
 * (`implementation-plans/page-pane-cleanup.md`): the diagram as a whole — its
 * title (`DiagramTitleRow`) and the style every step is drawn in, with how Han
 * characters are drawn while a text it sets is in the diagram, and whether new
 * steps get their fold lines — then the paper, how steps are laid out on it
 * and how their numbers print (`DiagramStepNumbersRow`; in the flow, how its
 * pages are packed, `DiagramPagePacking`, right under the counts), the steps
 * placed by hand, the flow's path, what the header and footer carry, and last
 * the first page's title block (`DiagramTitleBlockSection`), so turning it on or off moves
 * nothing under it. The path and the title block each have their switch in
 * their section's header (D10, D13; `diagram-title-block.md`, Phase 1c).
 *
 * A composition site (AGENTS.md › Panel components): the bindings, each one
 * undo step and one count, are `useDiagramPageSetup`, and the page a count of
 * its own is for `useCurrentDiagramPage`; the rows are the shared field rows,
 * but for the path's colour (`DiagramPathColorRow`), whose pick re-renders its
 * row and not the pane, and the current page's count (`DiagramPageStepsRow`).
 */
export function DiagramPagePanel() {
  const { t } = useTranslation();
  const setup = useDiagramPageSetup();
  const { page, readOnly, setPage } = setup;
  const flow = page.layout === 'flow';
  // A custom size's sides, as the page prints: across and down.
  const paper = page.size === 'custom' ? printPaper(page) : null;
  return (
    <section className="panel-shell" aria-label={t('panels:diagram.pagePane.label', 'Page setup')}>
      <div className="panel-body">
        <CollapsibleSection title={t('panels:diagram.pagePane.diagramSection', 'Diagram')}>
          <DiagramTitleRow />
          <DiagramStyleControl value={setup.style} disabled={readOnly} onChange={setup.setStyle} />
          {/* Only while a text it sets is in the diagram: anywhere else it changes nothing. */}
          {setup.usesHanStyle && (
            <SelectRow
              label={t('panels:diagram.pagePane.hanStyle', 'Han characters')}
              help={t(
                'panels:diagram.pagePane.hanStyleHint',
                'How Chinese characters are drawn where a text has no kana or Hangul to say which language it is.'
              )}
              value={setup.hanStyle}
              disabled={readOnly}
              options={[
                { id: 'sc', label: t('panels:diagram.pagePane.han.sc', 'Simplified Chinese') },
                { id: 'tc', label: t('panels:diagram.pagePane.han.tc', 'Traditional Chinese') },
                { id: 'jp', label: t('panels:diagram.pagePane.han.jp', 'Japanese') },
                { id: 'kr', label: t('panels:diagram.pagePane.han.kr', 'Korean') },
              ]}
              onChange={(hanStyle) => setup.setHanStyle(hanStyle as DiagramHanStyle)}
            />
          )}
          <ToggleRow
            label={t('panels:diagram.pagePane.foldLines', 'Automatic fold lines')}
            help={t(
              'panels:diagram.pagePane.foldLinesHelp',
              'Draws the mountain and valley lines on each new step, for the folds that take it to the next one. Steps already in the diagram keep their own setting, in the Step pane.'
            )}
            checked={setup.foldLines}
            disabled={readOnly}
            onChange={setup.setFoldLines}
          />
        </CollapsibleSection>
        <CollapsibleSection title={t('panels:diagram.pagePane.paper', 'Paper')}>
          <SelectRow
            label={t('panels:diagram.pagePane.size', 'Size')}
            value={page.size}
            disabled={readOnly}
            options={PAPER_SIZES.map((size) => ({ id: size, label: paperSizeLabel(size, t) }))}
            onChange={(size) => setup.setPaperSize(size as DiagramPaperSize)}
          />
          {/* Under Size, so choosing Custom moves no row above them; a width past the height turns the page. */}
          {paper && (
            <>
              <NumberRow
                label={t('panels:diagram.pagePane.paperWidthMm', 'Width (mm)')}
                value={paper.widthMm}
                min={PAPER_SIDE_MM_RANGE.min}
                max={PAPER_SIDE_MM_RANGE.max}
                step={1}
                bigStep={10}
                minChars={5}
                normalize={tenthMm}
                disabled={readOnly}
                onCommit={(mm) => setup.setPaperSide('width', mm)}
              />
              <NumberRow
                label={t('panels:diagram.pagePane.paperHeightMm', 'Height (mm)')}
                value={paper.heightMm}
                min={PAPER_SIDE_MM_RANGE.min}
                max={PAPER_SIDE_MM_RANGE.max}
                step={1}
                bigStep={10}
                minChars={5}
                normalize={tenthMm}
                disabled={readOnly}
                onCommit={(mm) => setup.setPaperSide('height', mm)}
              />
            </>
          )}
          <SegmentedRow
            label={t('panels:diagram.pagePane.orientation', 'Orientation')}
            value={page.orientation}
            disabled={readOnly}
            options={[
              // Words alone: with an icon each, the pair is wider than the
              // pane's default width leaves it, and both words were cut.
              { id: 'portrait', label: orientationLabel('portrait', t) },
              { id: 'landscape', label: orientationLabel('landscape', t) },
            ]}
            onChange={(orientation) => setup.setOrientation(orientation as DiagramPageOrientation)}
          />
          <NumberRow
            // The unit in the label, not after the field: the stepper with a
            // suffix ran past the pane at its default width.
            label={t('panels:diagram.pagePane.marginMm', 'Margin (mm)')}
            value={page.marginMm}
            min={PAGE_MARGIN_MM_RANGE.min}
            max={PAGE_MARGIN_MM_RANGE.max}
            step={1}
            disabled={readOnly}
            onCommit={(marginMm) => setPage({ marginMm }, 'margin')}
          />
        </CollapsibleSection>
        <CollapsibleSection title={t('panels:diagram.pagePane.layout', 'Layout')}>
          <div className={styles.cards}>
            <OptionCards<DiagramPageLayout>
              label={t('panels:diagram.pagePane.layout', 'Layout')}
              value={page.layout}
              disabled={readOnly}
              // Flow first: the layout a new diagram starts in.
              options={[
                {
                  value: 'flow',
                  label: layoutLabel('flow', t),
                  description: t('panels:diagram.pagePane.flowHint', 'Rows turn back at each end.'),
                  icon: <Waypoints size={16} />,
                },
                {
                  value: 'grid',
                  label: layoutLabel('grid', t),
                  description: t('panels:diagram.pagePane.gridHint', 'Rows read left to right.'),
                  icon: <LayoutGrid size={16} />,
                },
              ]}
              onChange={(layout) => setPage({ layout }, 'layout')}
            />
          </div>
          {flow ? (
            <>
              <SelectRow
                label={t('panels:diagram.pagePane.flowContinuation', 'Page flow')}
                value={page.flowContinuation}
                disabled={readOnly}
                options={[
                  {
                    id: 'stacked',
                    label: t('panels:diagram.pagePane.stackedPages', 'Stacked pages (PDF)'),
                  },
                  {
                    id: 'spread',
                    label: t('panels:diagram.pagePane.facingPages', 'Facing pages (print)'),
                  },
                ]}
                onChange={(value) =>
                  setPage(
                    { flowContinuation: value as DiagramFlowContinuation },
                    'flow_continuation'
                  )
                }
              />
              {/* The flow takes a number of steps and chooses its rows to suit the paper (`flowShape`): the
                  default, and the current page's own. */}
              <NumberRow
                label={t('panels:diagram.pagePane.stepsPerPage', 'Steps per page')}
                value={page.stepsPerPage}
                min={STEPS_PER_PAGE_RANGE.min}
                max={STEPS_PER_PAGE_RANGE.max}
                step={1}
                disabled={readOnly}
                onCommit={(stepsPerPage) => setPage({ stepsPerPage }, 'steps_per_page')}
              />
              <CurrentDiagramPageStepsRow disabled={readOnly} onChange={setup.setPageSteps} />
            </>
          ) : (
            <>
              <NumberRow
                label={t('panels:diagram.pagePane.columns', 'Columns')}
                value={page.columns}
                min={PAGE_COLUMNS_RANGE.min}
                max={setup.gridLimits.columns}
                step={1}
                disabled={readOnly}
                onCommit={(columns) => setPage({ columns }, 'columns')}
              />
              <NumberRow
                label={t('panels:diagram.pagePane.rows', 'Rows')}
                value={page.rows}
                min={PAGE_ROWS_RANGE.min}
                max={setup.gridLimits.rows}
                step={1}
                disabled={readOnly}
                onCommit={(rows) => setPage({ rows }, 'rows')}
              />
            </>
          )}
          <DiagramStepNumbersRow
            page={page}
            readOnly={readOnly}
            setStepNumbers={setup.setStepNumbers}
          />
          <SegmentedRow
            label={t('panels:diagram.pagePane.firstPageSide', 'First page')}
            value={page.firstPageSide}
            disabled={readOnly}
            help={
              flow && page.flowContinuation === 'spread'
                ? t(
                    'panels:diagram.pagePane.firstPageSideFlowHint',
                    'Which side of a printed spread page 1 falls on. Across each spread the path runs on over the spine, so a right-hand page starts at the bottom, where the left one ends. Page numbers print at the outer corners.'
                  )
                : t(
                    'panels:diagram.pagePane.firstPageSideHint',
                    'Which side of a printed spread page 1 falls on. Page numbers print at the outer corners.'
                  )
            }
            options={[
              { id: 'left', label: t('panels:diagram.pagePane.sideLeft', 'Left') },
              { id: 'right', label: t('panels:diagram.pagePane.sideRight', 'Right') },
            ]}
            onChange={(side) =>
              setPage({ firstPageSide: side as DiagramPageSide }, 'first_page_side')
            }
          />
        </CollapsibleSection>
        {flow && <DiagramPagePacking page={page} readOnly={readOnly} setPage={setPage} />}
        <DiagramPagePlacements />
        {flow && (
          <CollapsibleSection
            title={t('panels:diagram.pagePane.path', 'Path')}
            toggle={{
              checked: page.showPath,
              disabled: readOnly,
              onChange: (showPath) => setPage({ showPath }, 'path'),
            }}
          >
            <NumberRow
              label={t('panels:diagram.pagePane.pathWidthMm', 'Width (mm)')}
              value={page.pathWidthMm}
              min={PATH_WIDTH_MM_RANGE.min}
              max={PATH_WIDTH_MM_RANGE.max}
              step={1}
              disabled={readOnly}
              onCommit={(pathWidthMm) => setPage({ pathWidthMm }, 'path_width')}
              onReset={
                page.pathWidthMm !== DEFAULT_PATH_WIDTH_MM
                  ? () => setPage({ pathWidthMm: DEFAULT_PATH_WIDTH_MM }, 'path_width')
                  : undefined
              }
            />
            <DiagramPathColorRow />
          </CollapsibleSection>
        )}
        <CollapsibleSection title={t('panels:diagram.pagePane.headerFooter', 'Header & footer')}>
          <ToggleRow
            label={t('panels:diagram.pagePane.title', 'Title tab')}
            help={
              // The title block carries the title on the first page, which prints no tab (T-5 A).
              hasTitleBlock(page)
                ? t(
                    'panels:diagram.pagePane.titleHelpWithBlock',
                    'The diagram’s title, in a tab at the top of every page. On the first page the title block carries it instead.'
                  )
                : t(
                    'panels:diagram.pagePane.titleHelp',
                    'The diagram’s title, in a tab at the top of every page.'
                  )
            }
            checked={page.showTitle}
            disabled={readOnly}
            onChange={(showTitle) => setPage({ showTitle }, 'title')}
          />
          <ToggleRow
            label={t('panels:diagram.pagePane.pageNumbers', 'Page numbers')}
            checked={page.pageNumbers.enabled}
            disabled={readOnly}
            onChange={(enabled) =>
              setPage({ pageNumbers: { ...page.pageNumbers, enabled } }, 'page_numbers')
            }
          />
          {page.pageNumbers.enabled && (
            <NumberRow
              label={t('panels:diagram.pagePane.firstPage', 'First number')}
              value={page.pageNumbers.first}
              min={FIRST_PAGE_NUMBER_RANGE.min}
              max={FIRST_PAGE_NUMBER_RANGE.max}
              step={1}
              disabled={readOnly}
              onCommit={(first) =>
                setPage({ pageNumbers: { ...page.pageNumbers, first } }, 'first_page')
              }
            />
          )}
        </CollapsibleSection>
        <DiagramTitleBlockSection />
      </div>
    </section>
  );
}
