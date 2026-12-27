//! The io calls on [`FoldEngine`], across the wasm boundary.
//!
//! ```ts
//! // `apps/web/src/fold/engine/foldEngineIoWire.ts` holds these shapes in full.
//! class FoldEngine {
//!   /** Import CP: read the file, import it against the target and
//!    *  complete its order. A sample's step records `origin: 'sample'`.
//!    *  `limits` may be undefined. A pattern with creases folded short of
//!    *  flat lands in 3D with one order: the first of `orders` (FOLD
//!    *  `faceOrders` over witnesses in the file's coordinates) or of the
//!    *  file's own that its gate accepts, else Edit's search's. After a
//!    *  step, the first order listed, or the one Edit's search is asked for,
//!    *  leaves the layers that did not move as they are, when one does. */
//!   import_cp(file: { format: 'cp' | 'fold' | 'ori' | 'orh'; sample?: boolean;
//!       orders?: { faces: [number, number][]; orders: [number, number, 1 | -1][] }[] },
//!     bytes: Uint8Array, target: ImportTarget, limits?: ImportLimits):
//!     Outcome<ImportOpened>;
//!   /** Import starting sheet: the sheet the pattern's border outlines
//!    *  (square, rectangle or polygon); only the border is read. */
//!   import_sheet(file: { format: 'cp' | 'fold' | 'ori' | 'orh' }, bytes: Uint8Array):
//!     Outcome<{ sheet: SheetShape }>;
//!   /** Land one listed order per component as a step: its state and op. */
//!   import_pick(import: number, choice: Uint32Array): Outcome<ImportLanded>;
//!   /** Open an import onto the Layer order dialog (row H10): the fold it
//!    *  analyses (the CP bridge's FoldSource), the order `choice` picks drawn
//!    *  over its faces (FoldedPaperScene, front pass), how Fold shows it, and,
//!    *  for a file's import landing on the flat sheet, the Hold still pin:
//!    *  the spot it holds (null for the middle) and the look a face held anew
//!    *  gets; the source then starts from the face the import holds. */
//!   import_layer_opening(import: number, choice: Uint32Array):
//!     Outcome<{ source: FoldSource; shown: FoldedPaperScene;
//!       look: { side: 'front' | 'back'; turn_deg: number };
//!       held?: { spot: [number, number] | null; rest_turn_deg: number;
//!         rest_side: 'front' | 'back' } }>;
//!   /** Show an import opened onto the dialog as the dialog's folded pane
//!    *  showed it at Apply: turned `turn_deg` clockwise from the picture of
//!    *  the side its opening's look gave (the dialog's Rotate), then turned
//!    *  over when `side` (may be undefined or null: that side) is the other
//!    *  (the dialog's Side). Every step it lands after stores both
//!    *  (`turnedOver`, `turnDeg` on its op). */
//!   import_turn(import: number, turn_deg: number, side?: 'front' | 'back'):
//!     { side: 'front' | 'back'; turn_deg: number };
//!   /** Land the order the dialog's Apply chose: [upper, lower, …] over the
//!    *  faces of the opening whose source digest is `digest`. With `held`
//!    *  (may be undefined or null), the pin moved: the import lands holding
//!    *  the face under `spot` (the face `startingFaceId` names), turned
//!    *  `turnDeg` from its rest side and shown from `side` (left out: the
//!    *  rest side), in that face's terms, in this one call. */
//!   import_pick_layer_order(import: number, digest: string, relations: Uint32Array,
//!     held?: { spot: [number, number]; turnDeg: number; startingFaceId: number;
//!       side?: 'front' | 'back' }):
//!     Outcome<ImportLanded>;
//!   /** Open a checking session on an import (the Layer order dialog; no
//!    *  caller in apps/web yet): what its letters force, a first order. */
//!   import_session(import: number, limits?: ImportLimits):
//!     Outcome<{ import: number; forced: number; nodes: number }>;
//!   /** Whether the letters and these [upper, lower] pairs leave an order;
//!    *  a fit becomes the order shown, which the next check prefers. */
//!   import_check(import: number, pairs: [number, number][],
//!     limits?: { maxNodes?: number; fastNodes?: number }): ImportChecked;
//!   /** Start from Edit's folded figure: the kernel's folded paper scene. */
//!   import_edit_folded_figure(scene: FoldedPaperScene, target: ImportTarget,
//!     limits?: ImportLimits): Outcome<ImportLanded>;
//!   /** Adjust order: the Layer order dialog's opening on a held state's
//!    *  own paper, its order drawn over Edit's faces of its creases. */
//!   adjust_order_opening(state: number):
//!     Outcome<{ source: FoldSource; shown: FoldedPaperScene;
//!       look: { side: 'front' | 'back'; turn_deg: number } }>;
//!   /** Adjust order: land the dialog's Apply as an `adjust-order` step
//!    *  after the held state. */
//!   adjust_order_pick(state: number, digest: string, relations: Uint32Array):
//!     Outcome<{ state: number; summary: StateSummary;
//!       op: { kind: 'adjust-order'; orderJson: string } }>;
//!   /** Collapse: the held state's own crease pattern with these stretches
//!    *  changed and these lines added, imported after it and held as an
//!    *  import is. Every list is given, empty or not. The paper under
//!    *  `held`, a sheet point, holds still; with none, the paper that keeps
//!    *  the most of the sheet where it was. The answer's `held` says which,
//!    *  and the pieces of paper that move as one, each as a sheet point in
//!    *  each of its faces. A mountain or valley entry may carry an `angle`,
//!    *  in degrees strictly between 0 and 180 (never with 'open'): it lands
//!    *  the Collapse in 3D with one order, as Import CP lands a pattern with
//!    *  angles, and the answer's `spatial` is set. With `keepOrder`, the
//!    *  orders are those that leave the state's layers as they are in the
//!    *  paper that moves as one, with `others` when there are more; or
//!    *  every order when none does. */
//!   collapse_open(state: number,
//!     named: {
//!       creases: { a: [number, number]; b: [number, number];
//!         to: 'mountain' | 'valley' | 'open'; angle?: number }[];
//!       newCreases: { a: [number, number]; b: [number, number];
//!         to: 'mountain' | 'valley'; angle?: number }[];
//!       newMarks: { a: [number, number]; b: [number, number];
//!         letter: 'mountain' | 'valley' }[] },
//!     limits?: ImportLimits,
//!     held?: [number, number] | null,
//!     keepOrder?: boolean): Outcome<ImportOpened & { others?: true; held?: {
//!       at: [number, number]; pieces: [number, number][][];
//!       piece: number; root: number } }>;
//!   /** Collapse: the `collapse` op one listed order per component lands,
//!    *  as its step stores it, a new list left out when empty; nothing
//!    *  lands. One that lands in 3D takes no choice. */
//!   collapse_op(import: number, choice: Uint32Array):
//!     Outcome<{ op: { kind: 'collapse'; creases: …; newCreases?: …;
//!       newMarks?: …; heldAt?: [number, number]; orderJson: string } }>;
//!   /** Edit layer order…: the Layer order dialog's opening on the order
//!    *  `choice` picks of a held flat Collapse, as Adjust order's on a
//!    *  state: its paper, that order drawn over Edit's faces of its creases.
//!    *  Nothing is held. */
//!   collapse_layer_opening(import: number, choice: Uint32Array):
//!     Outcome<{ source: FoldSource; shown: FoldedPaperScene;
//!       look: { side: 'front' | 'back'; turn_deg: number } }>;
//!   /** Edit layer order…: the `collapse` op of the order the dialog's Apply
//!    *  chose for that Collapse, as `collapse_op` answers one; nothing
//!    *  lands. */
//!   collapse_pick_layer_order(import: number, choice: Uint32Array,
//!     digest: string, relations: Uint32Array):
//!     Outcome<{ op: { kind: 'collapse'; … } }>;
//!   /** Let imports go; how many were held. */
//!   release_imports(imports: Uint32Array): number;
//!   live_imports(): number;
//!   /** Send to Edit: the state's crease pattern as FOLD text; a 3D state's
//!    *  with its layer order, FOLD `faceOrders` over witnesses in the text's
//!    *  coordinates, and the text's line bounds. */
//!   send_to_edit(state: number, title?: string): { text: string;
//!     folded?: { order: { faces: [number, number][];
//!       orders: [number, number, 1 | -1][] };
//!       bounds: [number, number, number, number] } };
//!   /** The FOLD file of a path of states, first to last, a 3D state's
//!    *  frame in 3D. */
//!   export_fold(states: Uint32Array, title?: string): Outcome<{ text: string }>;
//! }
//! ```

use oristudio_cp::folding::FoldedPaperScene;
use serde::de::DeserializeOwned;
use wasm_bindgen::prelude::*;

use oristudio_fold::FaceId;

use super::collapse_order;
use super::export::{export_fold, send_to_edit};
use super::figure::import_figure;
use super::imports::starting_sheet;
use super::reorder;
use super::wire::{
    CarriedOrders, CheckWireLimits, CollapseStep, CpFile, HeldMove, IoCallError, JumpOp, Limits,
    Target,
};
use crate::wire::{Outcome, PaperSide};
use crate::{FoldEngine, js_error, parse, to_js_value};

#[wasm_bindgen]
impl FoldEngine {
    /// Import CP: read `bytes` as `file` says, import the crease pattern
    /// against `target` and complete its order within `limits`, which may be
    /// `undefined` or `null`.
    pub fn import_cp(
        &mut self,
        file: JsValue,
        bytes: &[u8],
        target: JsValue,
        limits: JsValue,
    ) -> Result<JsValue, JsValue> {
        // The layer orders the file carries beside it (a 3D import's), on
        // the same object.
        let carried: CarriedOrders = parse("file", file.clone())?;
        let file: CpFile = parse("file", file)?;
        let target: Target = parse("target", target)?;
        let limits: Limits = optional("limits", limits)?;
        let opened = self
            .imports
            .open_carrying(&self.inner, file, &carried.orders, bytes, target, &limits)
            .map_err(thrown)?;
        to_js_value(&opened)
    }

    /// Import starting sheet: the sheet the border of the crease pattern in
    /// `bytes` outlines, for a sequence to start from. Only the border is
    /// read; nothing is held.
    pub fn import_sheet(&self, file: JsValue, bytes: &[u8]) -> Result<JsValue, JsValue> {
        let file: CpFile = parse("file", file)?;
        to_js_value(&starting_sheet(file, bytes))
    }

    /// Land the order `choice` picks, one listed order per component.
    pub fn import_pick(&mut self, import: u32, choice: &[u32]) -> Result<JsValue, JsValue> {
        let choice: Vec<usize> = choice.iter().map(|&k| k as usize).collect();
        let landed = self
            .imports
            .pick(&mut self.inner, import, &choice)
            .map_err(thrown)?;
        to_js_value(&landed)
    }

    /// Open a held import onto the Layer order dialog (row H10): the fold the
    /// dialog analyses, the order `choice` picks drawn over its faces (the
    /// dialog opens on it) and how Fold shows the state.
    pub fn import_layer_opening(
        &mut self,
        import: u32,
        choice: &[u32],
    ) -> Result<JsValue, JsValue> {
        let choice: Vec<usize> = choice.iter().map(|&k| k as usize).collect();
        to_js_value(
            &self
                .imports
                .layer_opening(import, &choice)
                .map_err(thrown)?,
        )
    }

    /// Show a held import opened onto the Layer order dialog as its folded
    /// pane showed it at Apply: turned `turn_deg`, clockwise on screen, from
    /// the picture of its opening's side (the dialog's Rotate), and from
    /// `side`, `'front'` or `'back'` (the dialog's Side; `undefined` or
    /// `null` for the opening's). Every step it lands after stores the turn
    /// and the turn-over. Answers its look now.
    pub fn import_turn(
        &mut self,
        import: u32,
        turn_deg: f64,
        side: JsValue,
    ) -> Result<JsValue, JsValue> {
        let side: Option<PaperSide> = optional("side", side)?;
        to_js_value(
            &self
                .imports
                .turn(import, turn_deg, side.map(Into::into))
                .map_err(thrown)?,
        )
    }

    /// Land the order the Layer order dialog's Apply chose: `relations`,
    /// `[upper, lower, …]` over the faces of the opening whose source digest
    /// is `digest`. `held` is the Hold still pin, when it moved
    /// (`{ spot, turnDeg, startingFaceId, side? }`); `undefined` or `null`
    /// for none.
    pub fn import_pick_layer_order(
        &mut self,
        import: u32,
        digest: &str,
        relations: &[u32],
        held: JsValue,
    ) -> Result<JsValue, JsValue> {
        let held: Option<HeldMove> = optional("held", held)?;
        let landed = self
            .imports
            .pick_layer_order(&mut self.inner, import, digest, relations, held)
            .map_err(thrown)?;
        to_js_value(&landed)
    }

    pub fn import_search(
        &mut self,
        import: u32,
        choice: &[u32],
        limits: JsValue,
    ) -> Result<JsValue, JsValue> {
        let limits: Limits = optional("limits", limits)?;
        let choice: Vec<usize> = choice.iter().map(|&i| i as usize).collect();
        to_js_value(
            &self
                .imports
                .search(import, &choice, &limits)
                .map_err(thrown)?,
        )
    }

    /// Open a checking session on a held import (the Layer order dialog):
    /// what its letters force and a first order, which becomes the order
    /// shown. `limits` (`maxNodes`) may be `undefined` or `null`.
    pub fn import_session(&mut self, import: u32, limits: JsValue) -> Result<JsValue, JsValue> {
        let limits: Limits = optional("limits", limits)?;
        to_js_value(&self.imports.open_session(import, &limits).map_err(thrown)?)
    }

    /// Whether the import's letters and `pairs` (`[upper, lower]` face ids)
    /// leave an order. The search prefers the order shown; a fit becomes it.
    /// `limits` (`maxNodes`, `fastNodes`) may be `undefined` or `null`.
    pub fn import_check(
        &mut self,
        import: u32,
        pairs: JsValue,
        limits: JsValue,
    ) -> Result<JsValue, JsValue> {
        let pairs: Vec<[FaceId; 2]> = parse("pairs", pairs)?;
        let limits: CheckWireLimits = optional("limits", limits)?;
        to_js_value(
            &self
                .imports
                .check(import, &pairs, &limits)
                .map_err(thrown)?,
        )
    }

    /// Start from Edit's folded figure: `scene` is the kernel's folded paper
    /// scene of the figure, as `folded_figure_paper_scene` returned it.
    pub fn import_edit_folded_figure(
        &mut self,
        scene: JsValue,
        target: JsValue,
        limits: JsValue,
    ) -> Result<JsValue, JsValue> {
        let scene: FoldedPaperScene = parse("scene", scene)?;
        let target: Target = parse("target", target)?;
        let limits: Limits = optional("limits", limits)?;
        let landed = import_figure(&mut self.inner, &scene, target, &limits).map_err(thrown)?;
        to_js_value(&landed)
    }

    /// Adjust order: open the Layer order dialog on the held state's own
    /// paper — the fold it analyses, the state's order drawn over its faces
    /// (the dialog opens on it) and how Fold shows the state. Nothing is
    /// held.
    pub fn adjust_order_opening(&self, state: u32) -> Result<JsValue, JsValue> {
        // Adjust order needs flat paper (plan D6): a 3D state is refused.
        to_js_value(&reorder::held_opening(&self.inner, state).map_err(thrown)?)
    }

    /// Adjust order: land the order the dialog's Apply chose for the held
    /// state, `relations` `[upper, lower, …]` over the faces of the opening
    /// whose source digest is `digest`, as a step after it: its state and
    /// its `adjust-order` op.
    pub fn adjust_order_pick(
        &mut self,
        state: u32,
        digest: &str,
        relations: &[u32],
    ) -> Result<JsValue, JsValue> {
        let landed = reorder::pick(&mut self.inner, state, digest, relations).map_err(thrown)?;
        to_js_value(&landed)
    }

    /// Collapse: the held state's own crease pattern with `named`'s creases
    /// changed and its new lines added (`{ creases, newCreases, newMarks }`,
    /// sheet points, every list given), imported after it and its order
    /// completed within `limits`, which may be `undefined` or `null`; held
    /// under an import's handle. The paper under `held`, a sheet point or
    /// `undefined` or `null`, holds still; with none, the paper that keeps
    /// the most of the sheet where it was. With `keep_order`, only the orders
    /// that leave the state's layers as they are, when there is one, and
    /// whether there are `others`. Both last, so a caller from before them
    /// holds the most paper and lists every order.
    pub fn collapse_open(
        &mut self,
        state: u32,
        named: JsValue,
        limits: JsValue,
        held: JsValue,
        keep_order: Option<bool>,
    ) -> Result<JsValue, JsValue> {
        let named: oristudio_fold::CollapseNamed = parse("named", named)?;
        let limits: Limits = optional("limits", limits)?;
        let held: Option<[f64; 2]> = optional("held", held)?;
        let opened = self
            .imports
            .open_collapse(
                &self.inner,
                state,
                &named,
                &limits,
                held,
                keep_order.unwrap_or_default(),
            )
            .map_err(thrown)?;
        to_js_value(&opened)
    }

    /// Collapse: the `collapse` op the order `choice` picks of a held
    /// Collapse lands, one listed order per component. Nothing lands.
    pub fn collapse_op(&self, import: u32, choice: &[u32]) -> Result<JsValue, JsValue> {
        let choice: Vec<usize> = choice.iter().map(|&k| k as usize).collect();
        let op = match self.imports.collapse_op(import, &choice).map_err(thrown)? {
            Outcome::Ok(collapse) => Outcome::Ok(CollapseStep {
                op: JumpOp::Collapse(collapse),
            }),
            Outcome::Refused(refusal) => Outcome::Refused(refusal),
        };
        to_js_value(&op)
    }

    /// Edit layer order… (`implementation-plans/fold-order-constraints.md`):
    /// open a held flat Collapse onto the Layer order dialog, as Adjust order
    /// opens a state — the fold the dialog analyses, the order `choice`
    /// picks drawn over its faces (the dialog opens on it) and how Fold shows
    /// the paper. Refused as `import_layer_unavailable` when the dialog
    /// cannot work on it. Nothing is held.
    pub fn collapse_layer_opening(&self, import: u32, choice: &[u32]) -> Result<JsValue, JsValue> {
        let choice: Vec<usize> = choice.iter().map(|&k| k as usize).collect();
        to_js_value(&collapse_order::opening(&self.imports, import, &choice).map_err(thrown)?)
    }

    /// Edit layer order…: the `collapse` op that lands the order the Layer
    /// order dialog's Apply chose for a held flat Collapse opened on the
    /// order `choice` picks — `relations` `[upper, lower, …]` over the faces
    /// of the opening whose source digest is `digest` — as [`Self::collapse_op`]
    /// answers the order on screen. Nothing lands.
    pub fn collapse_pick_layer_order(
        &self,
        import: u32,
        choice: &[u32],
        digest: &str,
        relations: &[u32],
    ) -> Result<JsValue, JsValue> {
        let choice: Vec<usize> = choice.iter().map(|&k| k as usize).collect();
        let picked = collapse_order::pick(&self.imports, import, &choice, digest, relations)
            .map_err(thrown)?;
        let op = match picked {
            Outcome::Ok(collapse) => Outcome::Ok(CollapseStep {
                op: JumpOp::Collapse(collapse),
            }),
            Outcome::Refused(refusal) => Outcome::Refused(refusal),
        };
        to_js_value(&op)
    }

    /// Let imports go; how many were held.
    pub fn release_imports(&mut self, imports: &[u32]) -> u32 {
        let released = imports.iter().filter(|&&i| self.imports.release(i)).count();
        u32::try_from(released).unwrap_or(u32::MAX)
    }

    /// How many imports are held.
    pub fn live_imports(&self) -> u32 {
        u32::try_from(self.imports.len()).unwrap_or(u32::MAX)
    }

    /// Send to Edit: the state's crease pattern as FOLD text, and a 3D
    /// state's layer order for Edit's 3D figure.
    pub fn send_to_edit(&self, state: u32, title: Option<String>) -> Result<JsValue, JsValue> {
        to_js_value(&send_to_edit(&self.inner, state, title.as_deref()).map_err(thrown)?)
    }

    /// The FOLD file of the path `states` names, first step shown to last.
    pub fn export_fold(&self, states: &[u32], title: Option<String>) -> Result<JsValue, JsValue> {
        to_js_value(&export_fold(&self.inner, states, title.as_deref()).map_err(thrown)?)
    }
}

/// `value` parsed, or the default when it is `undefined` or `null`.
fn optional<T: DeserializeOwned + Default>(name: &str, value: JsValue) -> Result<T, JsValue> {
    if value.is_undefined() || value.is_null() {
        Ok(T::default())
    } else {
        parse(name, value)
    }
}

fn thrown(error: IoCallError) -> JsValue {
    js_error(error.code(), error.to_string())
}
