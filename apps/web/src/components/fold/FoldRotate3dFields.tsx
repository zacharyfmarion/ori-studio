import { useId } from 'react';
import type {
  FoldRotate3dControls,
  FoldRotate3dField,
} from '../../fold/tools/rotate/rotate3dToolWindow';
import { FieldRow } from '../ui/fieldRows/FieldRow';
import { NumberField } from '../ui/NumberField';
import { FoldRingSwatch } from './canvas/FoldRotateRings';
import styles from './FoldRotate3dFields.module.css';

/** Room for a signed three-digit angle, so a field keeps one width from 0 to −180. */
const ANGLE_CHARS = 4;

function FoldRotate3dFieldRow({
  field,
  disabled,
}: {
  field: FoldRotate3dField;
  disabled: boolean;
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
          <FoldRingSwatch ring={field.ring} />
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
 * The Rotate window's fields on a 3D state (`implementation-plans/fold-3d-hold-still.md`,
 * section 5): Tilt front/back, Tilt left/right and Spin, each in its ring's
 * colour, stepping by a degree and by 15° with Shift. A field commits as
 * every `NumberField` does — on Enter, a blur or a step — and Enter there
 * settles the field, never adds the turn.
 */
export function FoldRotate3dFields({ controls }: { controls: FoldRotate3dControls }) {
  return (
    <div className={styles.fields} data-fold-rotate-3d="">
      {controls.fields.map((field) => (
        <FoldRotate3dFieldRow key={field.ring} field={field} disabled={controls.disabled} />
      ))}
    </div>
  );
}
