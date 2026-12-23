/**
 * The diagnostic HUD: a collapsed headline over the canvas, expanding to the
 * list of issues behind it.
 *
 * Needs no props: a screen that opens the list itself passes some
 * ({@link CpDiagnosticHudProps}). Its store bindings are in {@link useCpDiagnosticList}, its
 * headline rule is in `hudStatus.ts`, and where it sits relative to the tool
 * hint's status readout is in `hudPlacement.ts`; what is here is the surface
 * itself — the expand toggle and the windowed list.
 *
 * # Why the list is windowed
 *
 * It used to render `entries.slice(0, 12)`, so a pattern with 2,000 foldability
 * errors showed twelve and said nothing about the rest. Removing the cap without
 * windowing would put every row in the DOM, inside a 320px box, above a WebGL
 * canvas — thousands of grid containers and SVG glyphs, each running
 * `cpDiagnosticEntryMessage` and `cpDiagnosticMarkerStyle`.
 *
 * So the rows near the viewport are the only ones mounted. Heights are measured
 * rather than fixed: messages wrap, and the eight shipped locales run longer
 * than English, so a fixed height would mean truncating exactly the languages
 * that need the words most.
 */
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type Ref,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { TFunction } from 'i18next';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { OristudioCpDiagnosticEntry } from '../../engine/oristudioCpTypes';
import { useEventCallback } from '../../hooks/useEventCallback';
import { cpDiagnosticEntryMessage } from './foldabilityMessages';
import { CpDiagnosticGlyph } from './CpDiagnosticGlyph';
import { useCpDiagnosticList } from './useCpDiagnosticList';
import { useCpDiagnosticHudLane } from './useCpDiagnosticHudLane';
import type { CpDiagnosticHudStatus } from './hudStatus';
import styles from './CpDiagnosticHud.module.css';

/**
 * A one-line row, from the stylesheet: 7px padding twice, 0.72rem at line-height
 * 1.25, and the 1px rule. Only a starting guess — every mounted row is measured —
 * but it sets the scrollbar before anything has been measured, so a bad value
 * shows up as the thumb jumping while you scroll into new rows.
 *
 * One line rather than the average: measured across all fifteen English
 * foldability messages at the panel's width, thirteen come out at exactly this
 * height and two wrap. The common case is the better anchor, and the average
 * would be a constant that only holds for one locale — the longer languages wrap
 * more.
 */
const ROW_ESTIMATE_PX = 7 + 7 + Math.round(0.72 * 16 * 1.25) + 1;

/**
 * One issue.
 *
 * Memoized, and it has to be by hand: React Compiler skips this file (see the
 * `useVirtualizer` call below), and the parent re-renders on every scroll frame.
 * Without it, each frame would re-run `cpDiagnosticEntryMessage` and
 * `cpDiagnosticMarkerStyle` and rebuild the glyph SVG for every mounted row,
 * rather than only for the rows that just entered the window.
 *
 * Every prop is stable per index: `start` is an absolute offset, and
 * `measureElement` is bound in the virtualizer's constructor and the instance
 * itself comes from `useState`. There is deliberately no `onClick` — a closure
 * per row per render would defeat the memo on its own. The list container reads
 * `data-diagnostic-id` instead.
 */
const CpDiagnosticHudRow = memo(function CpDiagnosticHudRow({
  t,
  entry,
  index,
  start,
  active,
  measureElement,
}: {
  t: TFunction;
  entry: OristudioCpDiagnosticEntry;
  index: number;
  start: number;
  active: boolean;
  measureElement: (node: Element | null) => void;
}) {
  return (
    <button
      type="button"
      className={styles.row}
      data-hud-part="row"
      data-active={active || undefined}
      data-severity={entry.severity}
      data-index={index}
      data-diagnostic-id={entry.id}
      ref={measureElement}
      style={{ transform: `translateY(${start}px)` }}
    >
      <CpDiagnosticGlyph t={t} entry={entry} />
      <span>{cpDiagnosticEntryMessage(t, entry)}</span>
    </button>
  );
});

export interface CpDiagnosticHudProps {
  /** Whether the list is open, for a screen that opens it itself. The HUD keeps its own by default. */
  expanded?: boolean;
  /** With {@link expanded}: a press on the headline, and false as the last issue goes. */
  onExpandedChange?: (expanded: boolean) => void;
  /** The headline's id, for a dialog the errors describe (`aria-describedby`). */
  headlineId?: string;
  /** The headline, for a screen that puts focus there. */
  headlineRef?: Ref<HTMLButtonElement>;
  /** On touch, under the row of pills the screen has over its canvas (`CanvasPillLane`). */
  belowPills?: boolean;
}

export function CpDiagnosticHud({
  expanded: expandedProp,
  onExpandedChange,
  headlineId,
  headlineRef,
  belowPills = false,
}: CpDiagnosticHudProps = {}) {
  const { t } = useTranslation();
  const { entries, status, hiddenCount, activeId, selectDiagnostic } = useCpDiagnosticList();
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = expandedProp ?? ownExpanded;
  const setExpanded = useEventCallback((next: boolean) => {
    if (expandedProp === undefined) setOwnExpanded(next);
    if (next !== expanded) onExpandedChange?.(next);
  });
  const listRef = useRef<HTMLDivElement | null>(null);
  // State rather than a ref: the lane is measured from this element, so the hook
  // has to be told when it arrives. The HUD unmounts whenever there is nothing to
  // report, so that is not a one-time event.
  const [hudEl, setHudEl] = useState<HTMLDivElement | null>(null);
  const laneTop = useCpDiagnosticHudLane(hudEl);

  // Nothing to report means nothing to expand — otherwise the HUD would come
  // back already open the next time an issue appears.
  useEffect(() => {
    if (!status) setExpanded(false);
  }, [status, setExpanded]);

  // One handler for the whole list rather than a closure per row, which would
  // give every mounted row a new prop each render and defeat its memo.
  const handleRowClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>('[data-diagnostic-id]');
      const id = row?.dataset.diagnosticId;
      if (id) selectDiagnostic(id);
    },
    [selectDiagnostic]
  );

  // React Compiler cannot memoize a component that uses `useVirtualizer`, so
  // this one is not compiler-memoized and re-renders on every scroll frame.
  // That is exactly why the row above is hand-memoized and why the click
  // handler is delegated rather than passed down.
  //
  // The rule's real warning is about passing this API's functions into memoized
  // children. `CpDiagnosticHudRow` takes one — `measureElement` — and it is
  // safe: the instance comes from `useState` and `measureElement` is bound in
  // its constructor, so both are stable for the life of the component.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => ROW_ESTIMATE_PX,
    // By entry id, not index: keys survive the list shifting under a CAMV
    // recompute, so a mounted row is not remounted just because rows above it
    // changed.
    getItemKey: (index) => entries[index]?.id ?? index,
    overscan: 8,
  });

  /**
   * What the scoped check filter is costing, in words.
   *
   * A filter whose cost cannot be seen is how "no errors" comes to mean "no
   * errors we told you about" — the failure the whole scoped-filter design is
   * built to avoid, and the reason a suppression region may not be `hidden`. Each
   * region's chip carries its own share; this is the document's total, and it is
   * the only place the document-wide rule's share is ever stated.
   */
  const hiddenNote =
    hiddenCount > 0
      ? t('panels:creasePattern.diagnosticsHidden', {
          count: hiddenCount,
          defaultValue_one: '1 finding hidden by a filter',
          defaultValue_other: '{{count}} findings hidden by a filter',
        })
      : null;
  // With everything suppressed there is no check left to name, and returning
  // null here would hand the user a clean canvas over a document nobody checked.
  // So the count stands in as the headline: informational, because it reports on
  // the filter rather than on the pattern's foldability.
  const shown: CpDiagnosticHudStatus | null =
    status ?? (hiddenNote === null ? null : { label: hiddenNote, detail: null, tone: 'info' });
  if (!shown) return null;

  const items = virtualizer.getVirtualItems();

  return (
    <div
      ref={setHudEl}
      className={styles.hud}
      data-diagnostic-hud=""
      data-tone={shown.tone}
      data-expanded={expanded || undefined}
      data-below-pills={belowPills || undefined}
      // Nothing at all while the HUD clears the status readout, which is every
      // desktop width — the stylesheet's own inset stays in charge there. See
      // `hudPlacement.ts`. A property and not `top`, as the height is worked out
      // from it too.
      style={laneTop === null ? undefined : ({ '--hud-top': `${laneTop}px` } as CSSProperties)}
      aria-live="polite"
    >
      <button
        ref={headlineRef}
        id={headlineId}
        type="button"
        className={styles.summary}
        data-hud-part="summary"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <span className={styles.copy} data-hud-part="copy">
          <span>{shown.label}</span>
          {shown.detail && shown.detail !== shown.label && <small>{shown.detail}</small>}
          {/* Only when a check named the headline — otherwise the note *is* the
              headline and this would say it twice. */}
          {status && hiddenNote && <small data-hud-part="hidden">{hiddenNote}</small>}
        </span>
        {expanded ? (
          <ChevronDown aria-hidden="true" size={16} />
        ) : (
          <ChevronRight aria-hidden="true" size={16} />
        )}
      </button>
      {expanded && entries.length > 0 && (
        <div
          className={styles.list}
          data-hud-part="list"
          ref={listRef}
          onClick={handleRowClick}
          // `group` so the label below is actually exposed: `aria-label` on a
          // bare div is not reliably announced. It matters more now than it did
          // behind the 12-row cap — windowed, assistive tech can only see the
          // ~27 mounted rows, so the count in the label is the only place the
          // real total is stated.
          role="group"
          // The total, not the headline's issue count: the headline names errors
          // and warnings, and an informational row is neither.
          aria-label={t('panels:creasePattern.canvasDiagnostics', 'Canvas diagnostics: {{count}}', {
            count: entries.length,
          })}
        >
          <div
            className={styles.spacer}
            data-hud-part="spacer"
            style={{ height: `${virtualizer.getTotalSize()}px` }}
          >
            {items.map((item) => {
              const entry = entries[item.index];
              if (!entry) return null;
              return (
                <CpDiagnosticHudRow
                  key={item.key}
                  t={t}
                  entry={entry}
                  index={item.index}
                  start={item.start}
                  active={entry.id === activeId}
                  measureElement={virtualizer.measureElement}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
