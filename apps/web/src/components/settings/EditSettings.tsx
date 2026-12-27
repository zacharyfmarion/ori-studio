import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CP_MAX_SNAP_RADIUS,
  CP_MIN_SNAP_RADIUS,
  hasCoarsePointer,
  resolveCpSnapRadius,
} from '../../lib/cpSnapRadiusSetting';
import { useSettingsStore } from '../../store/settingsStore';
import { NumberField } from '../ui/NumberField';
import { SegmentedControl } from '../ui/SegmentedControl';
import { SettingsCard, SettingsGroup, SettingsPage } from './SettingsPage';
import { SettingsRow } from './SettingsRow';
import { SettingsToggleRow } from './SettingsToggleRow';

/**
 * The field's bound, resolved against the live pointer so that it and the
 * store's hydration are the same law rather than two that happen to agree.
 *
 * `NumberField` already refuses to commit an entry it cannot read, so this only
 * ever sees a finite number and today returns exactly what `clampCpSnapRadius`
 * would. It goes through the resolver anyway to keep one entry point, not
 * because a second default is reachable here.
 */
function normalizeCpSnapRadius(value: number): number {
  return resolveCpSnapRadius(value, hasCoarsePointer());
}

/** Settings ▸ Edit Workspace. */
export function EditSettings() {
  const { t } = useTranslation();
  const foldWarningEnabled = useSettingsStore((state) => state.foldWarningEnabled);
  const setFoldWarningEnabled = useSettingsStore((state) => state.setFoldWarningEnabled);
  const cpWheelGesture = useSettingsStore((state) => state.cpWheelGesture);
  const setCpWheelGesture = useSettingsStore((state) => state.setCpWheelGesture);
  const cpSnapRadius = useSettingsStore((state) => state.cpSnapRadius);
  const setCpSnapRadius = useSettingsStore((state) => state.setCpSnapRadius);
  const scrollingId = useId();
  const snapRadiusId = useId();
  const snapRadiusLabel = t('dialogs:settings.workspace.snapRadius', 'Snap radius');

  return (
    <SettingsPage>
      <SettingsGroup title={t('dialogs:settings.workspace.folding', 'Folding')}>
        <SettingsCard>
          <SettingsToggleRow
            label={t(
              'dialogs:settings.workspace.foldWarning',
              'Warn before folding a crease pattern with flat-foldability errors'
            )}
            checked={foldWarningEnabled}
            onChange={setFoldWarningEnabled}
          />
        </SettingsCard>
      </SettingsGroup>
      <SettingsGroup
        title={t('dialogs:settings.workspace.creasePatternCanvas', 'Crease pattern canvas')}
      >
        <SettingsCard>
          <SettingsRow
            label={t('dialogs:settings.workspace.scrolling', 'Scrolling')}
            labelId={scrollingId}
            description={t(
              'dialogs:settings.workspace.wheelGestureHint',
              'Pinch and Cmd/Ctrl+scroll always zoom, whichever you choose.'
            )}
            stacked
          >
            {/* Default first. */}
            <SegmentedControl
              aria-labelledby={scrollingId}
              value={cpWheelGesture}
              onChange={setCpWheelGesture}
              options={[
                {
                  value: 'zoom',
                  label: t('dialogs:settings.workspace.wheelZooms', 'Scroll zooms'),
                },
                {
                  value: 'pan',
                  label: t('dialogs:settings.workspace.wheelPans', 'Scroll pans, pinch zooms'),
                },
              ]}
            />
          </SettingsRow>
          <SettingsRow
            label={snapRadiusLabel}
            htmlFor={snapRadiusId}
            description={t(
              'dialogs:settings.workspace.snapRadiusHint',
              'How close the pointer has to come to a vertex, crease or grid point to snap to it, in paper units. The paper is 400 across.'
            )}
          >
            <NumberField
              id={snapRadiusId}
              label={snapRadiusLabel}
              value={cpSnapRadius}
              min={CP_MIN_SNAP_RADIUS}
              max={CP_MAX_SNAP_RADIUS}
              step={1}
              normalize={normalizeCpSnapRadius}
              onCommit={setCpSnapRadius}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsGroup>
    </SettingsPage>
  );
}
