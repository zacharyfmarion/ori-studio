import type { TFunction } from 'i18next';
import { toast } from 'sonner';
import { track } from '../analytics';
import { ANALYTICS_EVENTS } from '../analytics/events';

/**
 * Say that the model's up was set, and count it.
 *
 * A toast rather than something on the button, because this verb is **invisible
 * by construction**: the whole contract of `setUpright` is that the picture does
 * not move at the moment of the press — only the axis a later drag will spin
 * about changes. So the press has nothing to show for itself until the user
 * drags again, and without this it reads as a dead button.
 *
 * Shared by every surface that offers the verb — the Simulate workspace's view
 * pane, an inline simulation window's toolbar, a 3D folded figure, and a
 * Diagram step's live views in Pose — because a copy of "toast, then track" per
 * surface is how one of them quietly ends up saying something different, or
 * saying nothing.
 *
 * One surface counts the press without the toast: Fold's Rotate window on a 3D
 * state (`fold/canvas/placed/useFoldPlacedTurn.ts`) calls {@link countUprightSet}
 * alone (`implementation-plans/fold-3d-hold-still.md`, L29). There the press is
 * answered where the folder is already looking: the window's three angles read
 * 0 from the new up, and its rings are drawn as the eye now sees them, straight
 * on. And the toaster, bottom-right (`App.tsx`), would cover that window's own
 * Set upright, Cancel and Apply for the toast's four seconds, just as the
 * folder reaches for Apply.
 *
 * No properties on the event: an orientation is a measured value about someone's
 * design, which the privacy contract keeps out of analytics.
 */
export function announceUprightSet(t: TFunction): void {
  toast.success(t('toasts:upright.set', 'Up direction set — drag to turn around it'));
  countUprightSet();
}

/**
 * Count a Set upright press, with no toast: the half of
 * {@link announceUprightSet} for a surface whose press shows for itself. Every
 * press on every surface sends `model upright set` once, through here.
 */
export function countUprightSet(): void {
  track(ANALYTICS_EVENTS.modelUprightSet);
}
