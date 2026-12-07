import { RectangleVertical } from 'lucide-react';

/**
 * Front view's mark: the held face standing upright and facing you, seen
 * straight on (`implementation-plans/fold-3d-hold-still.md`, L15). One
 * concept, one icon: Fold's 3D view menu (`FoldViewportToolbar`) and a Fold
 * step's Pose (`DiagramLinkedPoseControls`) both offer Front view, and both
 * draw this.
 *
 * Not an arrow down to a line or a dot, which the view wore when it looked
 * down on a table: those are Fold's sink tools' (`FoldToolGlyph`), and the
 * line is Edit's Send to back too.
 */
export const FrontViewIcon = RectangleVertical;
