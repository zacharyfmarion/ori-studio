import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Layers,
  type LucideIcon,
} from 'lucide-react';
import type { SpreadDirection } from '../../cp-workspace/folded/foldedLayerSpread';
import {
  spreadAmountSlider,
  spreadValuesHold,
  type LayerSpreadChoice,
  type LayerSpreadDrag,
  type LayerSpreadToggle,
} from '../../cp-workspace/folded/layerSpreadControls';
import {
  DEFAULT_CONNECTED_SPREAD,
  SPREAD_AXIS_RANGE,
} from '../../cp-workspace/folded/layerSpreadSettings';
import { LayerRevealControl } from './LayerRevealControl';
import { SegmentedControl } from '../ui/SegmentedControl';
import { AffineSpreadCredit } from './AffineSpreadCredit';
import { IconButton } from '../ui/IconButton';
import { FieldRow, SegmentedRow, SliderRow, StackedRow, ToggleRow } from '../ui/fieldRows';
import styles from './LayerSpreadRows.module.css';

const ARROWS: Record<SpreadDirection, LucideIcon> = {
  'up-left': ArrowUpLeft,
  up: ArrowUp,
  'up-right': ArrowUpRight,
  right: ArrowRight,
  'down-right': ArrowDownRight,
  down: ArrowDown,
  'down-left': ArrowDownLeft,
  left: ArrowLeft,
};

/**
 * A flat picture's layers spread apart (Phase 13), as rows: Spread Layers on
 * or off, and while on, Default, Affine or Depth. Default has a height amount
 * and a two-dimensional reveal pad. By depth: how far the
 * deepest layer steps, a slider whose drag previews the picture and commits
 * once, and which way, eight buttons round a centre. Affine: how far points
 * move back toward the sheet, which layer holds still, and the skew and its
 * axis, sliders as the amount is.
 *
 * Every surface that spreads a picture lays its spread out with these — a
 * Diagram step's Pose section, whose verbs are the open step's pose
 * controller's (`useDiagramLinkedPose`), Fold's Step pane, whose edit the
 * step (`useFoldStepSpread`), and the Export and Share dialogs' folded
 * figure, whose setting is the dialog's own (`useExportFoldedSpread`) — so it
 * reads and works the same in each. This only lays the verbs out
 * (`layerSpreadControls.ts`), and says under Spread layers why its layers
 * are not spread where a surface says so (`LayerSpreadToggle.note`).
 */
export function LayerSpreadRows({
  toggle,
  spread,
  revealVisible = true,
  kindLayout = 'row',
}: {
  revealVisible?: boolean;
  /**
   * Spread by beside its label, or stacked under it with its choices across
   * the row, for a column too narrow for both (the Share modal's).
   */
  kindLayout?: 'row' | 'stacked';
  /** Spread Layers; absent where the picture has no layers to offer it for. */
  toggle: LayerSpreadToggle | undefined;
  /** The spread while it is on; null while off. */
  spread: LayerSpreadDrag | null;
}) {
  const { t, i18n } = useTranslation();
  const kindLabelId = useId();
  if (!toggle) return null;
  const percent = (value: number) =>
    new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 0 }).format(
      value / 100
    );
  const degrees = (value: number) =>
    t('panels:diagram.pose.spreadAxisDegrees', '{{degrees}}°', {
      degrees: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 0 }).format(value),
    });
  const shown = spread?.spread;
  const amount = shown ? spreadAmountSlider(shown.kind, shown.amount) : null;
  // Its kind, and its own values: held apart where only another kind can change the picture (`valuesHeld`).
  const values = spread ? spreadValuesHold(spread) : { disabled: true };
  const kinds =
    spread?.kinds.map(({ value, label, disabled, waiting, hint }) => ({
      value,
      label,
      disabled: disabled || waiting,
      title: hint,
    })) ?? [];
  return (
    <>
      <ToggleRow
        label={t('panels:diagram.pose.spreadLayersRow', 'Spread layers')}
        note={toggle.note}
        checked={toggle.pressed ?? false}
        disabled={toggle.disabled}
        title={toggle.disabled ? toggle.hint : undefined}
        // Waiting for a capture, the switch refuses, as the verb does.
        onChange={() => toggle.run()}
      />
      {spread && shown && amount && (
        <>
          {kindLayout === 'stacked' ? (
            <StackedRow
              label={t('panels:diagram.pose.spreadKind', 'Spread by')}
              labelId={kindLabelId}
              aside={shown.kind === 'affine' ? <AffineSpreadCredit /> : undefined}
              title={spread.hint}
              aria-busy={spread.busy || undefined}
            >
              <SegmentedControl
                size="sm"
                fill
                aria-labelledby={kindLabelId}
                value={shown.kind}
                options={kinds}
                disabled={spread.disabled}
                onChange={(value) => choose(spread.kinds, value)}
              />
            </StackedRow>
          ) : (
            <FieldRow
              label={t('panels:diagram.pose.spreadKind', 'Spread by')}
              kind="segmented"
              title={spread.hint}
            >
              <span className={styles.kind} aria-busy={spread.busy || undefined}>
                <SegmentedControl
                  size="sm"
                  aria-label={t('panels:diagram.pose.spreadKind', 'Spread by')}
                  value={shown.kind}
                  options={kinds}
                  disabled={spread.disabled}
                  onChange={(value) => choose(spread.kinds, value)}
                />
                {shown.kind === 'affine' && <AffineSpreadCredit />}
              </span>
            </FieldRow>
          )}
          <SliderRow
            label={t('panels:diagram.pose.spreadAmount', 'Amount')}
            ariaLabel={t('panels:diagram.pose.spreadAmountName', 'Spread amount')}
            value={amount.value}
            min={amount.min}
            max={amount.max}
            step={amount.step}
            format={percent}
            valueText={(value) =>
              shown.kind === 'connected'
                ? percent(value)
                : shown.kind === 'depth'
                  ? t('panels:diagram.pose.spreadAmountValue', '{{percent}} of the model', {
                      percent: percent(value),
                    })
                  : t(
                      'panels:diagram.pose.spreadAffineAmountValue',
                      '{{percent}} of the way back to the sheet along the axis',
                      {
                        percent: percent(value),
                      }
                    )
            }
            disabled={values.disabled}
            title={values.hint}
            onChange={(value) => spread.preview('amount', value / amount.scale)}
            onGestureStart={spread.start}
            onGestureCommit={spread.commit}
            onReset={
              shown.kind === 'connected'
                ? () => {
                    if (spread.start()) {
                      spread.preview(
                        'amount',
                        spread.defaultAmount ?? DEFAULT_CONNECTED_SPREAD.amount
                      );
                      spread.commit();
                    }
                  }
                : undefined
            }
          />
          {shown.kind === 'connected' ? (
            revealVisible ? (
              <LayerRevealControl spread={spread} />
            ) : null
          ) : shown.kind === 'depth' ? (
            <FieldRow
              label={t('panels:diagram.pose.spreadDirection', 'Direction')}
              kind="segmented"
              title={values.hint}
            >
              <SpreadDirectionCompass
                label={t('panels:diagram.pose.spreadDirectionName', 'Spread direction')}
                directions={spread.directions}
              />
            </FieldRow>
          ) : (
            <>
              <SegmentedRow
                label={t('panels:diagram.pose.spreadKeep', 'Keep still')}
                value={shown.keep}
                options={spread.keeps.map(({ value, label }) => ({ id: value, label }))}
                disabled={values.disabled}
                title={values.hint}
                help={t(
                  'panels:diagram.pose.spreadKeepHelp',
                  'The layer that does not move: the one on top, or the one at the bottom, as the front shows them.'
                )}
                onChange={(value) => choose(spread.keeps, value)}
              />
              <SliderRow
                label={t('panels:diagram.pose.spreadSkew', 'Skew')}
                ariaLabel={t('panels:diagram.pose.spreadSkewName', 'Spread skew')}
                value={shown.skew * 100}
                min={0}
                max={100}
                step={1}
                format={percent}
                valueText={(value) =>
                  t('panels:diagram.pose.spreadSkewValue', '{{percent}} skewed about the axis', {
                    percent: percent(value),
                  })
                }
                disabled={values.disabled}
                title={values.hint}
                onChange={(value) => spread.preview('skew', value / 100)}
                onGestureStart={spread.start}
                onGestureCommit={spread.commit}
              />
              <SliderRow
                label={t('panels:diagram.pose.spreadAxis', 'Axis')}
                ariaLabel={t('panels:diagram.pose.spreadAxisName', 'Spread axis')}
                value={shown.axisDeg}
                min={SPREAD_AXIS_RANGE.min}
                max={SPREAD_AXIS_RANGE.max}
                step={1}
                format={degrees}
                valueText={(value) =>
                  t('panels:diagram.pose.spreadAxisValue', 'Axis at {{degrees}} on the sheet', {
                    degrees: degrees(value),
                  })
                }
                disabled={values.disabled}
                title={values.hint}
                onChange={(value) => spread.preview('axis', value)}
                onGestureStart={spread.start}
                onGestureCommit={spread.commit}
              />
            </>
          )}
        </>
      )}
    </>
  );
}

/** One of a depth spread's eight ways, as the compass offers it: a spread choice's look and its verb. */
export type SpreadDirectionCompassChoice = Pick<
  LayerSpreadChoice<SpreadDirection>,
  'value' | 'label' | 'pressed' | 'disabled' | 'waiting' | 'hint' | 'run'
>;

/**
 * Which way a depth spread's deeper layers step: eight buttons round a
 * centre. A refused one keeps its place and the focus a press gave it.
 * Shared by the spread rows and the Properties sheet's `direction` field
 * (`PropertySheetView`), so it reads the same in both.
 */
export function SpreadDirectionCompass({
  label,
  directions,
}: {
  /** The group's accessible name ("Spread direction"). */
  label: string;
  directions: readonly SpreadDirectionCompassChoice[];
}) {
  return (
    <div className={styles.compass} role="group" aria-label={label}>
      {directions.map((direction) => {
        const Icon = ARROWS[direction.value];
        const held = direction.disabled || direction.waiting;
        return (
          <IconButton
            key={direction.value}
            size="sm"
            className={styles.direction}
            data-toward={direction.value}
            aria-label={direction.label}
            title={held && direction.hint ? direction.hint : direction.label}
            aria-pressed={direction.pressed}
            // Refused, but still holding the focus, as Pose's verbs are.
            aria-disabled={held || undefined}
            onClick={direction.run}
          >
            <Icon size={14} />
          </IconButton>
        );
      })}
      <Layers className={styles.centre} size={14} aria-hidden="true" />
    </div>
  );
}

/** The choice a segmented row picked: run, which refuses while a capture runs. */
function choose<T extends string>(choices: readonly LayerSpreadChoice<T>[], value: string): void {
  choices.find((choice) => choice.value === value)?.run();
}
