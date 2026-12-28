/**
 * The Layer order dialog's inspector state, the actions that change it and
 * the effects it asks its hook to run (`implementation-plans/layer-order-dialog.md`,
 * U9; the reducer is `layerOrderReducer.ts`).
 *
 * **Effects are data.** The reducer never calls the engine, a timer or the
 * analytics layer: each step returns the effects to run, and the hook
 * (`useLayerOrderDialog`, U10) runs them and dispatches what they answer.
 * Every call that answers carries the `request` it was asked with; an answer
 * for a request the state no longer waits on is dropped, which is how a
 * superseded preview, a commit after Cancel or a stale count goes nowhere.
 *
 * Pure: no React, no store, no engine calls.
 */
import type { LayerOrderOutcome, LayerOrderFact, LayerOrderSurface } from './layerOrderAnalytics';
import type { LayerOrderBaseline } from './layerOrderDecisions';
import type {
  LayerCarriedFacts,
  LayerChangedSpots,
  LayerCommitFacts,
  LayerConstraint,
  LayerExplainFacts,
  LayerFace,
  LayerHoldPoses,
  LayerOpenedOn,
  LayerOpenFacts,
  LayerOrderBits,
  LayerOrderLimits,
  LayerPosition,
  LayerPreviewFacts,
  LayerProvedEnds,
  LayerRefusal,
  LayerSide,
  LayerSidesStacks,
  LayerSolutionCount,
  LayerSpot,
  LayerStepBy,
  LayerStepFacts,
  LayerVerb,
} from './layerOrderEngineFacts';
import type { LayerHistory, LayerHistoryMove } from './layerOrderHistory';
import type { LayerRowKey } from './layerOrderRowGroups';
import type {
  LayerLetterRanks,
  LayerOpenIndex,
  LayerPickOrigin,
  LayerSentence,
  LayerSlot,
} from './layerOrderSentence';

// ---------------------------------------------------------------------------
// Rows

/** A constraint the session holds, as built. */
export interface LayerCommittedRow {
  readonly kind: 'committed';
  readonly id: number;
  /** `[subject, object, sign]`: the row reads subject first, its verb from the side shown. */
  readonly constraint: LayerConstraint;
}

/** A saved constraint a restore did not apply (E5's carried rows): shown by its status, written back unless removed. */
export interface LayerCarriedRow {
  readonly kind: 'carried';
  readonly id: number;
  readonly facts: LayerCarriedFacts;
}

export type LayerRow = LayerCommittedRow | LayerCarriedRow;

/** The constraints list: the committed rows, then the carried ones, as `layer_save` writes them. */
export interface LayerRows {
  readonly committed: readonly LayerCommittedRow[];
  readonly carried: readonly LayerCarriedRow[];
}

// ---------------------------------------------------------------------------
// The figure and the phase

export interface LayerFigure {
  readonly faces: number;
  /** Per face, 1 when it shows its front from the front side. */
  readonly frontUp: Uint8Array;
  /** Per face, 1 when it shares a spot with another face: "everything it overlaps is settled" or "it overlaps no other face". */
  readonly overlapping: Uint8Array;
  /** Per face, its place in letter order: a sentence's and a row's objects read in it (D21). */
  readonly letterRank: LayerLetterRanks;
  /** Per face, its pose held still (the open's `holds`): null when the host offers no pin or the scenes can't say. */
  readonly holds: LayerHoldPoses | null;
}

/** How the session opens: on the host's order, or by restoring its saved record. */
export type LayerOpenHow = 'showing' | 'restore';

export type LayerPhase =
  /** Working out the layer orders; Cancel stops it. */
  | { readonly kind: 'opening'; readonly request: number; readonly limits: LayerOrderLimits }
  | { readonly kind: 'open' }
  /** No session: the refusal says why, by code. `session_timed_out` offers Keep trying. */
  | { readonly kind: 'refused'; readonly refusal: LayerRefusal; readonly limits: LayerOrderLimits }
  /**
   * The engine went away (a rejected call): Try again reopens. `unavailable`
   * when the browser failed to load it (offline, say), not a crash.
   */
  | { readonly kind: 'failed'; readonly limits: LayerOrderLimits; readonly unavailable: boolean }
  | { readonly kind: 'closed'; readonly outcome: LayerOrderOutcome };

// ---------------------------------------------------------------------------
// The preview of a complete sentence

/**
 * The smallest clashing set, once explained: indices into the list checked,
 * the committed constraints first, then the sentence's candidates in their
 * order (so an index past the committed ones names one of the objects).
 */
export interface LayerClash {
  readonly constraints: readonly number[];
  readonly faces: readonly LayerFace[];
  readonly minimal: boolean;
}

/**
 * A can't-fit's explain: not asked yet (it is asked when the entry comes on
 * display, so a set the sentence has moved past costs nothing), running, or
 * done; or out of time, within the preview's short deadline so it never holds
 * the worker from the next preview or Apply. Then the check's own set stands
 * in, not claimed smallest, and Keep trying asks again with later `limits`.
 */
export type LayerExplainState =
  | { readonly kind: 'none' }
  | { readonly kind: 'pending'; readonly request: number; readonly limits: LayerOrderLimits }
  | ({ readonly kind: 'done' } & LayerClash)
  | ({ readonly kind: 'timed_out'; readonly limits: LayerOrderLimits } & LayerClash);

/**
 * One sentence's preview against the order on screen: the committed list plus
 * its `candidates`, one constraint per object in letter order, less any the
 * list holds already (D21). Each is kept until the order on screen changes.
 */
export type LayerPreviewEntry =
  /** The check is running: Add waits. */
  | {
      readonly kind: 'pending';
      readonly request: number;
      readonly candidates: readonly LayerConstraint[];
      readonly limits: LayerOrderLimits;
    }
  /**
   * The fitting order closest to the one on screen, and the spots that would
   * change. Its `token` adopts it with no search only while it is the
   * session's last preview ({@link LayerOrderDialogState.lastPreview}).
   */
  | {
      readonly kind: 'fits';
      readonly request: number;
      readonly candidates: readonly LayerConstraint[];
      readonly token: number;
      /** What it fit under: a later Add that has to search gets at least this. */
      readonly limits: LayerOrderLimits;
      readonly changed: LayerChangedSpots;
      readonly stacks: LayerSidesStacks;
    }
  /** No order fits: the check's set, refined by explain into the smallest clashing set. */
  | {
      readonly kind: 'cant_fit';
      readonly candidates: readonly LayerConstraint[];
      readonly constraints: readonly number[];
      readonly explain: LayerExplainState;
    }
  /** "Couldn't check in time" (D8): Keep trying runs it again, later. */
  | {
      readonly kind: 'timed_out';
      readonly candidates: readonly LayerConstraint[];
      readonly limits: LayerOrderLimits;
    };

// ---------------------------------------------------------------------------
// Commits

/** What a commit is for. `settle` applies a restore's remaining rows together after a removal (D10). */
export type LayerCommitVia = 'add' | 'remove' | 'undo' | 'redo' | 'clear_all' | 'settle';

/** A commit asked for, and what lands with it. */
export interface LayerCommitAsk {
  readonly via: LayerCommitVia;
  /** The list sent: the committed rows' constraints once it lands. */
  readonly constraints: readonly LayerConstraint[];
  /** For Add: the preview's token, when it is the session's last preview, so it is adopted with no search; else null, a search. */
  readonly token: number | null;
  /**
   * For undo and redo: the order to put back exactly (`show`), no search;
   * null for a new change, which re-solves for the fitting order closest to
   * the one on screen.
   */
  readonly order: LayerOrderBits | null;
  readonly limits: LayerOrderLimits;
  /** The rows once it lands. */
  readonly rows: LayerRows;
  /** How the history moves once it lands, from the past's length when it was asked (`landed`). */
  readonly move: LayerHistoryMove<LayerUndoEntry>;
  readonly at: number;
  /**
   * The sentence on screen when it was asked: Add's own, which it clears, and
   * the one an undo or redo replaces with {@link restore}. Either only if it
   * is still on screen: an edit since is newer, and stays.
   */
  readonly sentence: LayerSentence;
  /** For undo and redo of a change to the list: the sentence and the restore's settling the entry brings back. */
  readonly restore: (LayerSentenceEntry & { readonly settle: LayerSettle }) | null;
  /** The row each constraint of the list came from, by id. */
  readonly listRows: readonly number[];
}

// ---------------------------------------------------------------------------
// The undo history (`layerOrderHistory.ts`)

/** The sentence an entry brings back, and the block `layer constraint blocked` had reported for it (see {@link LayerOrderDialogState.blocked}). */
export interface LayerSentenceEntry {
  readonly sentence: LayerSentence;
  readonly blocked: string | null;
}

/**
 * One undo step: every inspector action is one (plan, "The inspector's
 * behaviour"). In the past it is what undo goes back to; in the future, what
 * redo goes forward to, as it was when undone. View toggles (Front/Back,
 * X-ray, Undecided) and the pointer are no step: they change what is seen,
 * never what Apply writes.
 *
 * An entry that changed the order on screen holds the order on its side of
 * the change, packed (`order`), and undo and redo put that order back
 * exactly, with no search (#539's review: stepping back relatively stuck or
 * landed on another picture). It is null only when the engine never said.
 */
export type LayerUndoEntry =
  /** A sentence edit (a pick, a ×, the verb, Clear, a row click): the sentence on the other side of it. No engine call. */
  | ({ readonly kind: 'sentence' } & LayerSentenceEntry)
  /**
   * A change to the list (Add, a row's trash, Clear all, a saved row's
   * removal while the restore settles): the rows, the order on screen, the
   * restore's settling and the sentence on the other side of it.
   */
  | ({
      readonly kind: 'list';
      readonly rows: LayerRows;
      readonly order: LayerOrderBits | null;
      readonly settle: LayerSettle;
    } & LayerSentenceEntry)
  /** A solution step (‹ ›), which only moved the order on screen: the order on the other side of it. */
  | { readonly kind: 'step'; readonly order: LayerOrderBits | null }
  /**
   * A face held still with the pin (D3): the held face, and the pose a pick
   * starts over (D5), on the other side of it. No engine call: holding
   * another face changes no order inside the dialog (D6).
   */
  | {
      readonly kind: 'held';
      readonly held: LayerHeld;
      readonly side: LayerSide;
      readonly turnDeg: number;
    };

export type LayerCommitState =
  | { readonly kind: 'idle' }
  | ({ readonly kind: 'pending'; readonly request: number } & LayerCommitAsk)
  /** It ran out; nothing changed. Keep trying sends it again, later. */
  | ({ readonly kind: 'timed_out' } & LayerCommitAsk);

// ---------------------------------------------------------------------------
// A restored record's rows (D10)

export type LayerSettle =
  /** Every row that can apply is applied: the builder and Apply work as usual. */
  | { readonly kind: 'settled' }
  /**
   * The rows that can apply clash: none is committed, the builder is inert and
   * Apply waits until one is removed. `explain` refines the set after a re-check.
   */
  | {
      readonly kind: 'clash';
      /** The clashing rows, by id. */
      readonly rows: readonly number[];
      readonly explain: { readonly request: number; readonly listRows: readonly number[] } | null;
    }
  /** The restore ran out of time: none is committed. Keep trying restores again, later. */
  | { readonly kind: 'timed_out'; readonly limits: LayerOrderLimits }
  | { readonly kind: 'restoring'; readonly request: number; readonly limits: LayerOrderLimits };

// ---------------------------------------------------------------------------
// Solutions

export type LayerStepDirection = 'next' | 'previous';

export type LayerStepState =
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'pending';
      readonly request: number;
      readonly direction: LayerStepDirection;
      readonly by: LayerStepBy;
      readonly limits: LayerOrderLimits;
      /** How the history moves once it moves the order: an entry holding the order before (an undo or redo of it is an exact `show`). */
      readonly move: LayerHistoryMove<LayerUndoEntry>;
      readonly at: number;
    }
  /** No solution lies that way: proved (E9), whatever the count says, and kept in {@link LayerSolutionsState.ended}. */
  | { readonly kind: 'end'; readonly direction: LayerStepDirection }
  /**
   * The search for the next solution that way ran out (E9): nothing moved.
   * Keep trying steps that way again, with later limits than `limits`.
   */
  | {
      readonly kind: 'timed_out';
      readonly direction: LayerStepDirection;
      readonly limits: LayerOrderLimits;
    };

export interface LayerSolutionsState {
  /** Whether the background count runs (D7), by the open pairs at the open and after each commit; the stepper steps either way. */
  readonly runs: boolean;
  /** Bumped by every open and commit: a count or a position for another generation is dropped. */
  readonly generation: number;
  readonly count: LayerSolutionCount | null;
  /** Where the order on screen lies in the stepper's order, for {@link positionBy}. */
  readonly position: LayerPosition | null;
  readonly positionBy: string | null;
  readonly step: LayerStepState;
  /**
   * The ways a step proved nothing lies from the order on screen (E9), both
   * kept: a › that runs out or ends after a ‹ that ended leaves ‹ waiting.
   * Let go when the order moves or the generation or what it steps by
   * changes; never by a read of its position, whose index moves with the
   * count until the total is exact.
   */
  readonly ended: LayerProvedEnds;
}

// ---------------------------------------------------------------------------
// What the pointer is on, and the view

export interface LayerHover {
  /** The face under the pointer on either pane (on the folded pane, the face on top there). */
  readonly face: LayerFace | null;
  /** A builder slot under the pointer: its face wins over the panes. */
  readonly slot: LayerSlot | null;
  /** A row of the list under the pointer, pressed or focused (D6), by its key: it stays on the row as its constraints go. */
  readonly row: LayerRowKey | null;
  /** Pointing at the can't-fit reason strengthens the clash's tints. */
  readonly reason: boolean;
}

export interface LayerView {
  /** Front/Back is a lens: constraints are paper-relative, and Apply never turns the host over. */
  readonly side: LayerSide;
  readonly xray: boolean;
  readonly openSpots: boolean;
  /**
   * How far the folded pane turns the paper, in degrees in [0, 360), in the
   * host's terms (`LayerOrderLook.turnDeg`): clockwise on screen from the
   * host's side ({@link LayerHostTurn.side}), the other way round from the
   * other side (`paneTurnDeg`). It opens at the host's turn; Rotate Left and
   * Right move it, and Apply hands it back when it moved.
   */
  readonly turnDeg: number;
}

/** The turn the host opened the dialog at, and the side it is read from (`look.turnDeg`, `look.side`). */
export interface LayerHostTurn {
  readonly side: LayerSide;
  readonly deg: number;
}

/** Which way a press of Rotate turns the folded pane, as seen: Left anticlockwise, Right clockwise. */
export type LayerTurnDirection = 'left' | 'right';

/** How far one press of Rotate Left or Right turns the folded pane, as the Diagram's Pose controls do. */
export const LAYER_TURN_STEP_DEG = 15;

/** An angle in degrees, in [0, 360); a hair under a whole turn, from float drift, is no turn. */
export function wrapTurn(degrees: number): number {
  const wrapped = ((degrees % 360) + 360) % 360;
  return wrapped > 360 - 1e-9 ? 0 : wrapped;
}

/** The face a fold holds still, and the spot on the paper that holds it. */
export interface LayerHeld {
  readonly face: LayerFace;
  /**
   * The spot, in the crease pattern's coordinates: inside the face for one
   * the pin picked; the host's for the one it opened holding, or null when
   * it saved none.
   */
  readonly spot: LayerSpot | null;
}

/**
 * The Hold still pin (`implementation-plans/hold-still-face.md`, D2–D5):
 * offered by a host that asks for it (`LayerOrderRequest.held`). Pressing the
 * pin arms a pick; a crease pattern face pointed at previews the figure held
 * by it, and a click holds it, as one undo step, and lets the pin go.
 */
export interface LayerHoldState {
  /** The pin is pressed: the next face picked on a pane is held, not built into the sentence. A view toggle, no undo step. */
  readonly armed: boolean;
  /**
   * The host asked for the pin pressed as the dialog opens
   * (`LayerOrderHeld.armed`), and it has not pressed yet: it presses once the
   * session can offer it (`holdOffered`), and this goes false.
   */
  readonly armOnOpen: boolean;
  /** The crease pattern face pointed at while armed, which has a pose: the folded pane shows the figure held by it. */
  readonly preview: LayerFace | null;
  /** The face held now. */
  readonly held: LayerHeld;
  /** The face the dialog opened holding: Apply hands a held face back only when {@link held} is another. */
  readonly opened: LayerHeld;
  /**
   * The host's turn for a fold it holds anew, its pose started over
   * (`LayerOrderHeld.restTurnDeg`, D5): clockwise on screen from
   * {@link restSide}.
   */
  readonly restTurnDeg: number;
  /**
   * The side of a fold held anew the host shows (`LayerOrderHeld.restSide`):
   * the front for Edit and the Diagram (D5); for Fold, the side its sequence
   * starts from. A pick shows the held face from it, and Apply's turn is in
   * its terms.
   */
  readonly restSide: LayerSide;
}

/** The changed spots' one fade, after a commit or a step. `n` tells one flash from the next. */
export interface LayerFlash {
  readonly changed: LayerChangedSpots;
  readonly n: number;
}

// ---------------------------------------------------------------------------
// The state

/** Where a plain click's add is: waiting on the sentence's check, or committing it. */
export type LayerClickAdd = 'checking' | 'adding';

export interface LayerOrderDialogState {
  /** Which host asked, when it says: the analytics' `surface`. */
  readonly surface: LayerOrderSurface | null;
  readonly how: LayerOpenHow;
  /** Opened from the host's "Review…" (D14). */
  readonly review: boolean;
  /** Whether the record came flagged by its host, so even an untouched Apply writes (D16). */
  readonly recordNeedsAttention: boolean;
  /** When the dialog opened, by the hook's clock, for `elapsed_ms_bucket`. */
  readonly openedAt: number;
  readonly reportedOpen: boolean;
  readonly nextRequest: number;
  readonly nextRowId: number;
  readonly flashes: number;

  readonly phase: LayerPhase;
  readonly figure: LayerFigure | null;
  readonly openedOn: LayerOpenedOn | null;
  /** The limits the session last opened or restored with: what Try again opens with after a loss. */
  readonly openedLimits: LayerOrderLimits | null;
  readonly open: LayerOpenIndex;
  /** The order on screen's stacks, top first, per side. */
  readonly shown: LayerSidesStacks | null;
  /** The order on screen, packed, as the engine last said it: what an undo entry holds. */
  readonly shownOrder: LayerOrderBits | null;

  readonly rows: LayerRows;
  readonly history: LayerHistory<LayerUndoEntry>;
  readonly commit: LayerCommitState;
  readonly settle: LayerSettle;
  /** The rows "Review…" opened on (D14). */
  readonly reviewRows: readonly number[] | null;

  readonly sentence: LayerSentence;
  /**
   * A plain click's add (`clickFace`): `checking` until the sentence's check
   * answers, when a fit is added as Add adds it and a can't-fit or a check
   * that ran out lets go, the hint line saying why; then `adding` while that
   * commit is in the worker, until it lands. Any other edit of the sentence
   * lets go of `checking`; `adding` lands whatever happens meanwhile. While
   * it is either, the panes' picks and empty-paper clicks are ignored, so a
   * quick second click never lands on a sentence that is about to clear.
   */
  readonly clickAdd: LayerClickAdd | null;
  /** The verb under the pointer or focus in the open verb menu: previewed in place of the sentence's (Round3:457, 893). */
  readonly pointedVerb: LayerVerb | null;
  /**
   * Each sentence's preview, by its candidates' key (`candidatesKey`): emptied when the list changes
   * (a commit) or the session opens again; a step keeps the can't-fits, which no order on screen
   * changes, and drops the fits.
   */
  readonly previews: Readonly<Record<string, LayerPreviewEntry>>;
  /**
   * The request of the preview the session holds: the last one asked, until
   * a commit, a step that moves or an open drops it. Only its token adopts
   * with no search.
   */
  readonly lastPreview: number | null;
  /**
   * The sentence `layer constraint blocked` last went out for, by its subject
   * and its verb as read from the front (D21): once per sentence, until the
   * subject or that verb changes, an Add, or a Clear. A commit and a step
   * leave it, so a sentence blocked again after one is not counted again; an
   * undo or redo never reports one: it keeps this while the sentence it
   * brings back has the same subject and verb, and otherwise brings back the
   * one that sentence had.
   */
  readonly blocked: string | null;

  readonly solutions: LayerSolutionsState;
  readonly hover: LayerHover;
  readonly view: LayerView;
  /** The host's turn: what the view's turn opened at, and what Apply compares it with. */
  readonly hostTurn: LayerHostTurn;
  /** The Hold still pin: null when the host offers none. */
  readonly hold: LayerHoldState | null;
  readonly flash: LayerFlash | null;
  /** What the dialog opened on, for an Apply that changed nothing (D16). */
  readonly baseline: LayerOrderBaseline | null;
}

// ---------------------------------------------------------------------------
// Effects

/**
 * The face the pin moved the hold to, as Apply hands it on: the face, the
 * spot inside it that holds it, whether it lies on the other side of the
 * paper from the face the session's fold holds, and the view's turn in the
 * terms of a fold from it.
 */
export interface LayerHeldMove {
  readonly face: LayerFace;
  readonly spot: LayerSpot;
  readonly sideChanged: boolean;
  /**
   * Clockwise on screen from the side the host shows the new fold from
   * (`LayerHoldState.restSide`, its front unless the host says otherwise), in
   * [0, 360): the host's rest turn right after a pick (D5).
   */
  readonly turnDeg: number;
}

/** What Apply hands the hook: nothing to write (D16), or the session's order with these rows. */
export type LayerOrderApplyResult =
  | { readonly kind: 'no_change' }
  | {
      readonly kind: 'changed';
      /** The committed constraints, as built: what the session saves first. */
      readonly constraints: readonly LayerConstraint[];
      /**
       * The carried rows to write back, by record index: the save's `keep`
       * (`layer_save`), which leaves the session's carried rows as they are,
       * so a save the host refuses has removed nothing an undo would want
       * back. Then the hook reads the order on screen
       * (`layer_oriedita_relations`) for the host.
       */
      readonly keepCarried: readonly number[];
      /**
       * The face the pin moved the hold to, or null. A moved hold always
       * writes, so it is never a `no_change` (the plan's build decision 8):
       * the host folds again from it, with the order on screen.
       */
      readonly held: LayerHeldMove | null;
    };

export type LayerOrderEffect =
  /**
   * Open the session: on the host's order (`layer_open_showing`), or by
   * restoring the record (`layer_restore`, or `layer_restore_record` on a
   * session already open). Then read both sides' stacks and a paper scene's
   * letters (`faceLettersOf(scene).inLetterOrder`, `engine/faceIndex.ts`), and
   * answer `opened` (`openFacts(…, letterOrder)`) or `open_refused`.
   */
  | {
      readonly type: 'open';
      readonly request: number;
      readonly how: LayerOpenHow;
      readonly limits: LayerOrderLimits;
    }
  /**
   * Check `constraints` (`layer_preview_list`): the committed list, then the
   * sentence's candidates, one per object (D21). Answer `previewed`; a fit's
   * token adopts exactly this list (`commit` with the token).
   */
  | {
      readonly type: 'preview';
      readonly request: number;
      readonly constraints: readonly LayerConstraint[];
      readonly limits: LayerOrderLimits;
    }
  /**
   * Find the smallest clashing set of `constraints` (`layer_explain_list`): a
   * preview's list, or a restore's rows after a removal. Answer `explained`.
   */
  | {
      readonly type: 'explain';
      readonly request: number;
      readonly constraints: readonly LayerConstraint[];
      readonly limits: LayerOrderLimits;
    }
  /**
   * Make `constraints` the committed list (`layer_commit`, or
   * `layer_commit_preview` with a token), and read the order it landed on
   * (`layer_order`): answer `committed`. With an `order` (undo, redo), put
   * that order back exactly instead (`layer_show`), or, should that be
   * refused, commit the list as a commit does.
   */
  | {
      readonly type: 'commit';
      readonly request: number;
      readonly constraints: readonly LayerConstraint[];
      readonly token: number | null;
      readonly order: LayerOrderBits | null;
      readonly limits: LayerOrderLimits;
    }
  /**
   * Close any solutions cursor and start one for the committed list; read its
   * position by `by`, and with `count`, one slice of the count first. Answer
   * `solutions_counted`.
   */
  | {
      readonly type: 'solutions_restart';
      readonly generation: number;
      readonly by: LayerStepBy;
      readonly count: boolean;
    }
  /** One more slice of the count, then the position by `by`: answer `solutions_counted`. */
  | {
      readonly type: 'solutions_slice';
      readonly generation: number;
      readonly by: LayerStepBy;
      readonly limits: LayerOrderLimits;
    }
  /** The position by `by` (the side or X-ray changed): answer `solutions_positioned`. */
  | { readonly type: 'solutions_position'; readonly generation: number; readonly by: LayerStepBy }
  /** Show the next or previous solution (`layer_step`): answer `stepped`. */
  | {
      readonly type: 'step';
      readonly request: number;
      readonly generation: number;
      readonly by: LayerStepBy;
      readonly direction: LayerStepDirection;
      readonly limits: LayerOrderLimits;
    }
  /** Fade the changed spots once; answer `flash_ended` with `n` when the fade is over. */
  | { readonly type: 'flash'; readonly n: number }
  /**
   * Apply: hand the host its result (or nothing to write), then close.
   * `turnDeg` is the folded pane's turn in the host's terms when Rotate moved
   * it from the host's, else null: the host turns its picture to it. With a
   * held face moved (`result.held`), it is the turn in the new fold's terms,
   * clockwise on screen from the side the host shows it from (its rest side),
   * and never null. `side` is the side the folded pane shows when it is not
   * the host's, else null: a host that can shows its picture from it
   * (`implementation-plans/fold-import-dialog-side.md`). With a held face
   * moved, it is in the new fold's terms, and null for its rest side.
   */
  | {
      readonly type: 'apply';
      readonly result: LayerOrderApplyResult;
      readonly turnDeg: number | null;
      readonly side: LayerSide | null;
    }
  /** Cancel: close and leave the host untouched. */
  | { readonly type: 'close' }
  | { readonly type: 'track'; readonly fact: LayerOrderFact };

export interface LayerOrderStep {
  readonly state: LayerOrderDialogState;
  readonly effects: readonly LayerOrderEffect[];
}

// ---------------------------------------------------------------------------
// Actions

export type LayerOrderAction =
  // The engine's answers, each with the request it answers.
  | { readonly type: 'opened'; readonly request: number; readonly facts: LayerOpenFacts }
  | { readonly type: 'open_refused'; readonly request: number; readonly refusal: LayerRefusal }
  | { readonly type: 'previewed'; readonly request: number; readonly facts: LayerPreviewFacts }
  | { readonly type: 'explained'; readonly request: number; readonly facts: LayerExplainFacts }
  | { readonly type: 'committed'; readonly request: number; readonly facts: LayerCommitFacts }
  | {
      readonly type: 'solutions_counted';
      readonly generation: number;
      readonly by: LayerStepBy;
      /** Null when the count does not run (D7): a cursor for the stepper only. */
      readonly count: LayerSolutionCount | null;
      readonly position: LayerPosition;
    }
  | {
      readonly type: 'solutions_positioned';
      readonly generation: number;
      readonly by: LayerStepBy;
      readonly position: LayerPosition;
    }
  | { readonly type: 'stepped'; readonly request: number; readonly facts: LayerStepFacts }
  /**
   * A call rejected: the engine is gone, and so is its session; `unavailable`
   * when the browser failed to load it (`isLayerOrderLoadFailure`).
   */
  | { readonly type: 'engine_lost'; readonly unavailable?: boolean }
  // The panes.
  /**
   * The face under the pointer on a pane, or none. `origin` says which pane:
   * while the pin is armed, only the crease pattern's previews a hold (the
   * folded pane's would move the face under the pointer as it showed it).
   */
  | {
      readonly type: 'face_hovered';
      readonly face: LayerFace | null;
      readonly origin?: LayerPickOrigin;
    }
  /**
   * A face picked: into the sentence, or, while the pin is armed, a pick on a
   * pane holds it still and leaves the sentence alone.
   */
  | {
      readonly type: 'face_picked';
      readonly face: LayerFace;
      readonly origin: LayerPickOrigin;
      /**
       * A plain click on a pane: on one of the subject's faces it adds the
       * sentence once its check fits (`clickFace`, {@link LayerOrderDialogState.clickAdd}).
       * Left out for Shift+click and the face menus, which only pick.
       */
      readonly adds?: boolean;
    }
  | { readonly type: 'ground_clicked' }
  // The builder.
  | { readonly type: 'slot_activated'; readonly slot: LayerSlot }
  /** A slot's ×: the object slot's clears every object. */
  | { readonly type: 'slot_cleared'; readonly slot: LayerSlot }
  /** An object chip's ×: that one object goes, whichever slot is active; the subject stays (D21). */
  | { readonly type: 'object_removed'; readonly face: LayerFace }
  | { readonly type: 'slot_hovered'; readonly slot: LayerSlot | null }
  | { readonly type: 'sentence_cleared' }
  | { readonly type: 'verb_pointed'; readonly verb: LayerVerb | null }
  | { readonly type: 'verb_set'; readonly verb: LayerVerb }
  | { readonly type: 'reason_hovered'; readonly on: boolean }
  | { readonly type: 'add' }
  /** The hint line's Keep trying, or a refusal's: whatever ran out runs again, later. */
  | { readonly type: 'keep_trying' }
  // The constraints list, by row key.
  | { readonly type: 'row_hovered'; readonly key: LayerRowKey | null }
  | { readonly type: 'row_clicked'; readonly key: LayerRowKey }
  /**
   * A row's trash, the one way to remove constraints: every constraint the
   * row shows goes, as one undo step. A row has no per-object remove (D21,
   * your words after trying it, 2026-10-26).
   */
  | { readonly type: 'row_removed'; readonly key: LayerRowKey }
  | { readonly type: 'undo' }
  | { readonly type: 'redo' }
  | { readonly type: 'clear_all' }
  // The view and the stepper.
  | { readonly type: 'side_set'; readonly side: LayerSide }
  | { readonly type: 'xray_set'; readonly on: boolean }
  | { readonly type: 'open_spots_set'; readonly on: boolean }
  /** Rotate Left or Right on the folded pane: a view action, on no undo history. */
  | { readonly type: 'turned'; readonly direction: LayerTurnDirection }
  /** The Hold still pin on the crease pattern pane's bar, pressed on or off (D3): no undo step. */
  | { readonly type: 'hold_armed'; readonly on: boolean }
  | { readonly type: 'step'; readonly direction: LayerStepDirection }
  | { readonly type: 'flash_ended'; readonly n: number }
  /** The failed state's Try again. */
  | { readonly type: 'retry_open' }
  // The footer, with the hook's clock.
  | { readonly type: 'apply'; readonly at: number }
  | { readonly type: 'cancel'; readonly at: number };

/** What the host's opening request decides, and the hook's clock. */
export interface LayerOrderDialogInit {
  /** Which host asked (`LayerOrderRequest.surface`), or null when it doesn't say: sent as the opened event's `surface`. */
  readonly surface: LayerOrderSurface | null;
  /** Whether the host hands a saved record: the session restores it, else opens on the host's order. */
  readonly hasRecord: boolean;
  /** Whether the record came with `attention` set: `recordNeedsAttentionOf(request.record)`, as the dialog shell asks it. */
  readonly recordNeedsAttention: boolean;
  /** Opened from the host's "Review…" action (D14). */
  readonly review: boolean;
  /** The host's `look.xray`: X-ray on for an Edit figure in Transparent3. */
  readonly xray: boolean;
  /** The side the host's picture shows (`look.side`): the folded pane opens on it. The front when left out. */
  readonly side?: LayerSide;
  /** How far the host turns its picture from that side (`look.turnDeg`). None when left out. */
  readonly turnDeg?: number;
  /**
   * The Hold still pin, when the host offers it (`LayerOrderRequest.held`):
   * the face its fold holds (`source.startingFaceId` less one), the spot it
   * saved, its turn and side for a fold it holds anew, and whether the pin
   * opens pressed. None when left out.
   */
  readonly hold?: {
    readonly face: LayerFace;
    readonly spot: LayerSpot | null;
    readonly restTurnDeg: number;
    readonly restSide: LayerSide;
    readonly armed: boolean;
  } | null;
  readonly at: number;
}
