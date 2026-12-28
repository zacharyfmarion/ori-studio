/**
 * The Light row of the Step pane's Pose section
 * (`implementation-plans/diagram-step-light.md`, D6): for a step shown Folded
 * in 3D or Simulated, the light it is drawn in — the diagram's, its own
 * (Custom), or none (Off). Custom opens the light disc Settings ▸ Paper aims
 * a light with, its angles, and its Strength.
 *
 * The verbs are `useDiagramStepLight`'s; this draws them.
 */
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { DiagramStep } from '../../diagram/document/diagramDocument';
import {
  STEP_LIGHT_STRENGTH_PERCENT,
  useDiagramStepLight,
  type StepLightMode,
} from '../../diagram/capture/useDiagramStepLight';
import { formatLightDegrees, PaperLightDisc } from '../paper/PaperLightDisc';
import { SliderRow, StackedRow } from '../ui/fieldRows';
import { SegmentedControl } from '../ui/SegmentedControl';
import styles from './DiagramStepLight.module.css';

const MODES: readonly StepLightMode[] = ['diagram', 'custom', 'off'];

function isMode(value: string): value is StepLightMode {
  return (MODES as readonly string[]).includes(value);
}

export function DiagramStepLight({ step }: { step: DiagramStep }) {
  const { t } = useTranslation();
  const labelId = useId();
  const row = useDiagramStepLight(step);
  if (!row) return null;
  return (
    <div className={styles.light} data-step-light={row.mode}>
      {/* The label over the choices, as Show as has it: three side by side are too wide to
          sit beside a label in a pane this narrow, and cut short they say nothing. */}
      <StackedRow
        label={t('panels:diagram.pose.light', 'Light')}
        labelId={labelId}
        help={t(
          'panels:diagram.pose.lightHelp',
          'Diagram uses the light of the diagram’s style. Custom and Off keep a light for this step alone.'
        )}
      >
        <SegmentedControl
          size="sm"
          fill
          aria-labelledby={labelId}
          value={row.mode}
          options={[
            { value: 'diagram', label: t('panels:diagram.pose.lightDiagram', 'Diagram') },
            { value: 'custom', label: t('panels:diagram.pose.lightCustom', 'Custom') },
            { value: 'off', label: t('panels:diagram.pose.lightOff', 'Off') },
          ]}
          disabled={row.disabled}
          onChange={(mode) => {
            if (isMode(mode)) row.choose(mode);
          }}
        />
      </StackedRow>
      {row.mode === 'custom' && (
        <>
          <div className={styles.disc}>
            <div className={styles.aim}>
              <PaperLightDisc
                light={row.light}
                disabled={row.disabled}
                onAdjust={row.adjust}
                onSet={row.set}
                onCommit={row.release}
              />
              {/* The numbers too: a step that has to match a diagram needs them exactly. */}
              <div className={styles.angles}>
                <Angle
                  label={t('dialogs:settings.paper.lightAzimuth', 'Azimuth')}
                  degrees={row.light.azimuth}
                />
                <Angle
                  label={t('dialogs:settings.paper.lightElevation', 'Elevation')}
                  degrees={row.light.elevation}
                />
                <span className={styles.hint}>
                  {t(
                    'dialogs:settings.paper.light.discHint',
                    'Drag the highlight. Centre is straight at the paper.'
                  )}
                </span>
              </div>
            </div>
          </div>
          <SliderRow
            label={t('panels:diagram.pose.lightStrength', 'Strength')}
            help={t(
              'panels:diagram.pose.lightStrengthHint',
              'How much the light darkens faces turned away from it. Lower keeps each side nearer its own colour.'
            )}
            value={row.strengthPercent}
            min={0}
            max={STEP_LIGHT_STRENGTH_PERCENT}
            step={5}
            format={(percent) =>
              t('panels:diagram.pose.lightStrengthAmount', '{{percent}}%', { percent })
            }
            disabled={row.disabled}
            onDrag={row.dragStrength}
            onCommit={row.setStrength}
          />
        </>
      )}
    </div>
  );
}

/** One angle, named on the left and stated in monospace on the right. */
function Angle({ label, degrees }: { label: string; degrees: number }) {
  return (
    <div className={styles.angle}>
      <span className={styles.angleName}>{label}</span>
      <span className={styles.angleValue}>{formatLightDegrees(degrees)}</span>
    </div>
  );
}
