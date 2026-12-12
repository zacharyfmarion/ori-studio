import { useRef, type ReactNode } from 'react';
import { useFoldCubeLift } from '../../../fold/canvas/placed/useFoldCubeLift';
import styles from './FoldViewCubeCorner.module.css';

/**
 * The box the folded pane's view cube is placed in (`SimulatorViewCube`'s
 * bottom-left placement): the pane's own box, its bottom raised clear of the
 * viewport toolbar where the bar reaches the cube's corner
 * (`useFoldCubeLift`), so every part of the cube can be pressed. Never takes
 * a press itself. Pose's view cube is placed in one too, clear of the bar at
 * the foot of the step's stage (`frame`, `DiagramPoseStage`).
 */
export function FoldViewCubeCorner({
  children,
  frame,
}: {
  children: ReactNode;
  /** What holds the toolbar the cube clears: the Fold canvas unless given. */
  frame?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const lift = useFoldCubeLift(ref, frame);
  return (
    <div ref={ref} className={styles.corner} data-fold-cube-corner="" style={{ bottom: lift }}>
      {children}
    </div>
  );
}
