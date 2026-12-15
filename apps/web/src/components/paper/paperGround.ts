/**
 * What a folded model's layers on screen are laid on, which sets their look
 * (`implementation-plans/pose-floor-rotation.md`, L18):
 *
 * - `'pane'`: a pane whose ground is the theme's (Fold's 3D pane).
 * - `'stage'`: Pose's stage, white under a step with a picture whatever the
 *   theme, and `--bg-secondary` under one without.
 *
 * The floor (`PaperFloor`) and the turn's rings (`TurnRings`) each take it,
 * and each module styles its own look on it. Pose lays both on its stage,
 * so they are told the same word.
 */
export type PaperGround = 'pane' | 'stage';
