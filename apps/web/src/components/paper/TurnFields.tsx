import { useId } from 'react';
import type { TurnControls, TurnField } from '../../paper3d/turn/turnFields';
import { FieldRow } from '../ui/fieldRows/FieldRow';
import { NumberField } from '../ui/NumberField';
import type { PaperGround } from './paperGround';
import { TurnRingSwatch } from './TurnRings';
import styles from './TurnFields.module.css';

/** Room for a signed three-digit angle, so a field keeps one width from 0 to −180. */
const ANGLE_CHARS = 4;

function TurnFieldRow({
  field,
  disabled,
  ground,
}: {
  field: TurnField;
  disabled: boolean;
  ground: PaperGround;
}) {
  const inputId = useId();
  return (
    <FieldRow
      label={field.label}
      htmlFor={inputId}
      kind="input"
      disabled={disabled}
      title={field.title}
      divider={false}
      aside={
        <span className={styles.swatch}>
          <TurnRingSwatch ring={field.ring} ground={ground} />
        </span>
      }
    >
      <NumberField
        id={inputId}
        label={field.label}
        value={field.value}
        step={field.step}
        bigStep={field.bigStep}
        suffix={field.suffix}
        disabled={disabled}
        normalize={field.normalize}
        minChars={ANGLE_CHARS}
        onCommit={field.set}
      />
    </FieldRow>
  );
}

/**
 * The turn's fields (`implementation-plans/fold-3d-hold-still.md`, section 5):
 * Tilt front/back, Tilt left/right and Spin, each in its ring's colour,
 * stepping by a degree and by 15° with Shift. A field commits as every
 * `NumberField` does — on Enter, a blur or a step — and Enter there settles
 * the field, never adds the turn. Fold's 3D Rotate window shows them; they
 * moved out of Fold (`FoldRotate3dFields`) with no logic change, so Pose's
 * Step pane shows the same (`implementation-plans/pose-floor-rotation.md`,
 * section 3). `data-fold-rotate-3d` keeps its name (L16).
 *
 * `ground` is what the rings these fields turn are laid on (`TurnRings`), so
 * each swatch wears its ring's ink there: the theme's beside Fold's pane, the
 * stage's in Pose, wherever the fields themselves sit.
 */
export function TurnFields({
  controls,
  ground = 'pane',
}: {
  controls: TurnControls;
  ground?: PaperGround;
}) {
  return (
    <div className={styles.fields} data-fold-rotate-3d="">
      {controls.fields.map((field) => (
        <TurnFieldRow key={field.ring} field={field} disabled={controls.disabled} ground={ground} />
      ))}
    </div>
  );
}
