import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { lightStrength, withLightStrength, type PaperLight } from '../../../lib/paper/paperStyle';
import { PaperLightDisc } from '../../paper/PaperLightDisc';
import { useModalFullScreen } from '../../ui/ModalFrame';
import { Slider } from '../../ui/Slider';
import type { LivePaperStyles } from './paperStyleHistory';
import { PaperSwitch } from './PaperSwitch';
import { usePaperSliderSize } from './usePaperSliderSize';
import type { PaperEditOptions, PaperStylesBinding } from './usePaperStyles';
import { usePaperStyleOnScreen } from './usePaperStyleOnScreen';
import styles from './PaperLightEditor.module.css';

const PERCENT_STEP = 5;

/** The light folded paper is shaded in: whether there is one, where it comes from and how strong. */
export function PaperLightEditor({
  live,
  edit,
}: {
  live: LivePaperStyles;
  edit: PaperStylesBinding['edit'];
}) {
  const { t } = useTranslation();
  const strengthId = useId();
  const phone = useModalFullScreen('window');
  const sliderSize = usePaperSliderSize();
  const style = usePaperStyleOnScreen(live, (now) => now);
  const { light } = style;
  const percent = Math.round(lightStrength(light) * 100);
  const change = (to: (light: PaperLight) => PaperLight, options?: PaperEditOptions) =>
    edit('light', (current) => ({ ...current, light: to(current.light) }), options);

  const aim = (aimed: PaperLight) => change(() => ({ ...aimed, enabled: true }), { run: 'aim' });

  return (
    <div className={styles.editor}>
      <PaperSwitch
        label={t('dialogs:settings.paper.light.shade', 'Shade folded paper')}
        checked={light.enabled}
        onChange={(enabled) => change((current) => ({ ...current, enabled }))}
      />
      {/* Setting where it comes from, or how strong it is, turns it on. */}
      <div className={styles.lamp}>
        <PaperLightDisc
          light={light}
          paper={style}
          size={phone ? 'lg' : 'md'}
          onAdjust={aim}
          onSet={aim}
        />
        <div className={styles.strength}>
          <label className={styles.strengthLabel} htmlFor={strengthId}>
            {t('dialogs:settings.paper.lightStrength', 'Strength')}
            <span className={styles.percent}>{percent}%</span>
          </label>
          <Slider
            id={strengthId}
            size={sliderSize}
            aria-valuetext={`${percent}%`}
            min={0}
            max={100}
            step={PERCENT_STEP}
            value={percent}
            onChange={(value) =>
              change((current) => ({ ...withLightStrength(current, value / 100), enabled: true }), {
                run: 'strength',
              })
            }
          />
          <p className={styles.note}>
            {t('dialogs:settings.paper.light.hint', 'Drag the dot to where the light comes from.')}
          </p>
        </div>
      </div>
    </div>
  );
}
