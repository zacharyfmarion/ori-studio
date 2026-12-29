/**
 * The Folded layer order setting of the step Pose shows Simulated
 * (`implementation-plans/simulated-folded-order.md`): whether its layers are drawn in
 * the order the finished fold stacks them in, that order, asked of the step's pose
 * controller, and the Step pane's switch.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { FoldDocument } from '@treemaker/origami-simulator';
import { trackDiagramPicturePosed } from '../../analytics';
import { hasNonClassicCreases } from '../../lib/creaseExportFold';
import type { SheetFoldedOrder } from '../../simulator/foldedOrderMatch';
import type { SimulatedOrderSwitch } from './openLinkedPose';
import type { PoseController } from './poseController';
import type { StepFoldedOrder } from './stepFoldedOrder';

/** What the setting asks of the view it is of. */
export interface FoldedOrderHost {
  /** Draw in this order from now on, a model still to load included; null, by depth. */
  draw: (order: SheetFoldedOrder | null) => void;
  /** Save the view as it draws now, which the switch changed. */
  save: () => void;
}

export interface SimulatedFoldedOrder {
  /** On, and its order not in yet: the model waits for it, so it is never shown by depth first. */
  waiting: boolean;
  /** The setting a save of the view writes: off where it is drawn by depth, its order not to be read. */
  drawn: () => boolean;
  /** The order it is drawn in; null, by depth. */
  drawnIn: () => SheetFoldedOrder | null;
  /** The setting as the step has it, or as the switch left it since. */
  kept: () => boolean;
  /** Take the setting of a render the view goes to: an undo's, or Reset's. */
  follow: (on: boolean) => void;
  /** The Step pane's switch. */
  control: SimulatedOrderSwitch;
}

interface Setting {
  /** As the step has it, or as the switch left it since. */
  on: boolean;
  /** Pressed on, and its order not in yet: the view and the step are as they were until it is. */
  asked: boolean;
  /** What the controller last answered, and the model and the finished fold it answered for. */
  read: { fold: FoldDocument; foldKey: string | null; answer: StepFoldedOrder } | null;
}

/** Whether the order was looked for and could not be read, which another press may. */
const unread = ({ read }: Setting) =>
  read?.answer.kind === 'no-order' && read.answer.why === 'unread';

/**
 * Whether the view is drawn as the setting on has it: in the order, or by depth where the fold has none.
 * By depth because the order could not be read, it is drawn as with the setting off.
 */
const drawnOn = (setting: Setting) => setting.on && !setting.asked && !unread(setting);

/** The order the view is drawn in; null, by depth. */
const orderDrawn = ({ on, read }: Setting) =>
  on && read?.answer.kind === 'order' ? read.answer.order : null;

export function useSimulatedFoldedOrder({
  on: opening,
  fold,
  foldKey = null,
  read,
  hostRef,
}: {
  /** The step's setting as Pose opens it. */
  on: boolean;
  /** The model the view draws; null while there is none. */
  fold: FoldDocument | null;
  /**
   * Which finished fold the step has now (`finishedFoldKey`): its order is read again as that
   * changes — an order applied, or undone — and the view is drawn as it was until it is in.
   */
  foldKey?: string | null;
  /** The finished fold's layers (`PoseController.foldedOrder`); absent, they cannot be had. */
  read: PoseController['foldedOrder'] | undefined;
  hostRef: RefObject<FoldedOrderHost>;
}): SimulatedFoldedOrder {
  const [setting, setSetting] = useState<Setting>({ on: opening, asked: false, read: null });
  // What the switch, a save and a follow read, which come between renders.
  const latest = useRef(setting);
  const change = useCallback((next: Partial<Setting>) => {
    latest.current = { ...latest.current, ...next };
    setSetting(latest.current);
  }, []);

  const redraw = useCallback(() => hostRef.current.draw(orderDrawn(latest.current)), [hostRef]);

  const switched = useCallback(
    (next: Partial<Setting> & { on: boolean }) => {
      change(next);
      redraw();
      trackDiagramPicturePosed(next.on ? 'layer_order_on' : 'layer_order_off', 'simulated');
      hostRef.current.save();
    },
    [change, redraw, hostRef]
  );

  const answerNow = useCallback(
    ({ read: known }: Setting) =>
      known?.fold === fold && known.foldKey === foldKey ? known.answer : null,
    [fold, foldKey]
  );
  const answer = answerNow(setting);
  const wanted = (setting.on || setting.asked) && fold !== null && answer === null;
  useEffect(() => {
    if (!wanted) return undefined;
    const stop = new AbortController();
    void (async () => {
      const found: StepFoldedOrder | null = read
        ? await read(stop.signal)
        : { kind: 'no-order', why: 'unread' };
      if (stop.signal.aborted || !found) return;
      const landed = { read: { fold, foldKey, answer: found }, asked: false };
      if (latest.current.asked && found.kind === 'order') {
        switched({ ...landed, on: true });
      } else {
        change(landed);
        redraw();
      }
    })();
    return () => stop.abort();
  }, [wanted, fold, foldKey, read, change, redraw, switched]);

  const set = useCallback(
    (next: boolean) => {
      const now = latest.current;
      if (next === (now.asked || drawnOn(now))) return;
      if (next) {
        if (answerNow(now)?.kind === 'order') switched({ on: true });
        // Asked for again, where the last answer was that it could not be read.
        else change({ asked: true, read: null });
      } else if (now.on) {
        switched({ on: false, asked: false });
      } else {
        change({ asked: false });
      }
    },
    [answerNow, change, switched]
  );

  const follow = useCallback(
    (next: boolean) => {
      const again = next && unread(latest.current);
      change({ on: next, asked: false, ...(again ? { read: null } : {}) });
      redraw();
    },
    [change, redraw]
  );
  const drawn = useCallback(() => drawnOn(latest.current), []);
  const drawnIn = useCallback(() => orderDrawn(latest.current), []);
  const kept = useCallback(() => latest.current.on, []);

  // A crease that stops short of a full fold leaves no flat fold to take an order from.
  const spatial = useMemo(() => fold !== null && hasNonClassicCreases(fold), [fold]);
  const why = answer?.kind === 'no-order' ? answer.why : spatial ? 'spatial' : null;
  const shown = setting.asked || drawnOn(setting);
  const control = useMemo(() => ({ on: shown, why, set }), [shown, why, set]);
  const waiting = wanted && setting.on && !setting.asked && setting.read?.fold !== fold;
  return { waiting, drawn, drawnIn, kept, follow, control };
}
