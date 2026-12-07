import styles from './HeldFaceDot.module.css';

/** The dot's radius, CSS px: one size on screen at every zoom. */
export const HELD_FACE_DOT_PX = 4;

/**
 * The dot on the face a fold holds still
 * (`implementation-plans/hold-still-face.md`, D4): one solid dot inside the
 * face, on the crease pattern, in the face-pick ink and ringed in the ground
 * so it reads over any paper or tint. A dot, not an icon. Drawn inside an
 * SVG whose units are CSS px; `at` is where, in them.
 *
 * Edit's crease pattern draws it (`CpHeldFaceMarks`), at the size and in the
 * inks of the Layer order dialog's held dot (`LayerOrderPaneMarks`), so the
 * two read as one mark.
 */
export function HeldFaceDot({ at, face }: { at: { x: number; y: number }; face?: number }) {
  return (
    <circle
      className={styles.dot}
      data-held-face-dot={face ?? ''}
      cx={at.x}
      cy={at.y}
      r={HELD_FACE_DOT_PX}
    />
  );
}
