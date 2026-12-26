import type { MouseEvent } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/ui/Button';
import { IconButton } from '../components/ui/IconButton';
import { ToggleRow } from '../components/ui/fieldRows/ToggleRow';
import { ToolHintInstructions } from '../components/ui/tools/ToolHintInstructions';
import { ToolHintWindow } from '../components/ui/tools/ToolHintWindow';
import { STORAGE_KEYS } from '../lib/storage';
import type { SimulatorPinRow, SimulatorToolWindowModel } from './tools/actions';
import styles from './SimulatorToolWindow.module.css';

/**
 * The Simulate canvas's tool window: Edit's window chrome, with whatever the
 * tool in hand has to say inside it — what it needs first, how to use it, its
 * options, the pins and Clear while there are any, Spring back while the paper
 * holds a pose, and the simulation's notices about them.
 *
 * One renderer for every tool. What a tool shows is its model, built in
 * `tools/actions.ts`; nothing here knows which tool it is drawing.
 *
 * Mounted outside `.simulator-panel__body` in the React tree. The window is
 * portaled, and portal events still bubble through React: inside the body a
 * right click on the window would open the viewport's context menu. A host
 * other than Simulate says where its workspace keeps the window's collapse,
 * whether the pane beside it has fields the overhang would cover (`inside`),
 * and whether it starts collapsed: Diagram Pose's, beside the Step pane, and
 * collapsed on a phone.
 */
export function SimulatorToolWindow({
  container,
  model,
  collapseKey = STORAGE_KEYS.simulatorToolHintCollapsed,
  inside = false,
  startsCollapsed = false,
}: {
  /** The viewport cell the window anchors to. */
  container: HTMLElement | null;
  model: SimulatorToolWindowModel | null;
  /** The workspace's collapse preference (`ToolHintWindow`): Simulate's unless given. */
  collapseKey?: string;
  /** Kept on the viewport's side of the seam (`toolHintPlacement`). */
  inside?: boolean;
  /** Collapsed until someone opens it, while that preference is unset (`ToolHintWindow`). */
  startsCollapsed?: boolean;
}) {
  const { t } = useTranslation();
  if (!model) return null;
  return (
    <ToolHintWindow
      container={container}
      collapseKey={collapseKey}
      inside={inside}
      startsCollapsed={startsCollapsed}
      title={model.title}
      meta={model.meta}
      ariaLabel={t('panels:simulator.tools.windowLabel', 'Simulator tool options')}
    >
      {model.needsPins && (
        <div className={styles.section}>
          <p className={styles.notice}>{model.needsPins.text}</p>
          <Button
            size="sm"
            variant="secondary"
            className={styles.action}
            onClick={model.needsPins.pin}
          >
            {model.needsPins.pinLabel}
          </Button>
        </div>
      )}
      {model.instructions.length > 0 && (
        <div className={styles.section}>
          <ToolHintInstructions
            heading={t('panels:simulator.tools.instructions', 'Instructions')}
            items={model.instructions}
          />
        </div>
      )}
      {/* No divider: the window divides its own sections, so a rule under the
          last option would separate it from nothing. */}
      {model.toggles.length > 0 && (
        <div className={styles.section}>
          {model.toggles.map((toggle) => (
            <ToggleRow
              key={toggle.id}
              label={toggle.label}
              checked={toggle.checked}
              divider={false}
              onChange={toggle.set}
            />
          ))}
        </div>
      )}
      {model.pins && (
        <div className={styles.section}>
          <ul className={styles.pins} aria-label={model.pins.listLabel}>
            {model.pins.rows.map((pin) => (
              <PinRow key={pin.face} pin={pin} />
            ))}
          </ul>
          <Button
            size="sm"
            variant="secondary"
            className={styles.action}
            onClick={model.pins.clear}
          >
            {model.pins.clearLabel}
          </Button>
        </div>
      )}
      {model.pose && (
        <div className={styles.section}>
          <Button
            size="sm"
            variant="secondary"
            className={styles.action}
            onClick={model.pose.springBack}
          >
            {model.pose.springBackLabel}
          </Button>
        </div>
      )}
      {model.notices.length > 0 && (
        <div className={styles.section} role="status">
          {model.notices.map((notice) => (
            <p key={notice} className={styles.notice}>
              {notice}
            </p>
          ))}
        </div>
      )}
    </ToolHintWindow>
  );
}

/**
 * One pin: its face, and the × that unpins it. Pointing at the row or focusing
 * its × shows the face on the model over every layer, so a pin hidden under
 * others can be found before it is removed.
 */
function PinRow({ pin }: { pin: SimulatorPinRow }) {
  const show = () => pin.emphasize(true);
  const hide = () => pin.emphasize(false);
  return (
    <li className={styles.pin} onPointerEnter={show} onPointerLeave={hide}>
      <span className={styles.pinLabel}>{pin.label}</span>
      <IconButton
        size="sm"
        aria-label={pin.removeLabel}
        title={pin.removeLabel}
        data-unpin=""
        onFocus={show}
        onBlur={hide}
        onClick={(event) => {
          keepFocusInList(event);
          pin.remove();
        }}
      >
        <X size={14} />
      </IconButton>
    </li>
  );
}

/**
 * A × pressed from the keyboard goes with its row: hand the focus to the row
 * that takes its place, else the one before it. A pointer's press (a click with
 * a count) has no focus to keep.
 */
function keepFocusInList(event: MouseEvent<HTMLButtonElement>) {
  if (event.detail !== 0) return;
  const row = event.currentTarget.closest('li');
  const next = row?.nextElementSibling ?? row?.previousElementSibling;
  const target = next?.querySelector('[data-unpin]');
  if (target instanceof HTMLElement) target.focus();
}
