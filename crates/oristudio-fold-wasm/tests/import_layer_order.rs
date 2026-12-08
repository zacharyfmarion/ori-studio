//! Fold's Import CP choosing its order in the Layer order dialog, natively
//! (`implementation-plans/layer-order-dialog.md`, row H10): a held import
//! opened onto the dialog's faces (`Imports::layer_opening`), the dialog's
//! session on them (`LayerSessions`, as its worker holds it), and the order
//! its Apply chose landed back (`Imports::pick_layer_order`).
//!
//! What holds, on kabuto and `solution_sample_1`, from either start side:
//!
//! - the dialog opens on the import's default order, held whole, so an Apply
//!   that changed nothing is the import's default pick, state for state;
//! - every layer order the dialog steps through lands as a state whose order
//!   is that order, pair for pair, and the state the existing route by paper
//!   points (`ImportedPattern::from_oriedita`, Start from Edit's figure)
//!   makes of it;
//! - those orders are exactly the orders the import's own chooser lists;
//! - a pick that is not the dialog's is a caller's mistake, and relations
//!   that clash with the creases are a refusal that lands nothing;
//! - an import whose faces are not Edit's says so, and keeps its chooser;
//! - the Hold still pin (`implementation-plans/hold-still-face.md`, P8–P10):
//!   an import landing on the flat sheet opens from the face it holds and
//!   offers the pin, after a step it offers none; a face the pin picks across
//!   the paper lands held, keeping its point, in the order the dialog chose,
//!   and replays so; a pin the import cannot hold leaves it as it was;
//! - the dialog's Side and Rotate (`implementation-plans/fold-import-dialog-side.md`):
//!   an import the dialog showed from the other side lands turned over, with
//!   the pin or without, and replays so; its look reads the side and turn.
//!
//! With `H10_IMPORT_CORPUS_DIR` set, every `<case>/truth.fold` under it (the
//! cpoogle layout) that imports with more than one order is opened onto the
//! dialog, the dialog's session opened on it, and its untouched Apply landed:
//! one row per case (the opening's time, whether the dialog held the default
//! order whole, whether the Apply landed the default pick, whether the
//! opening offered the Hold still pin, as every import into an empty
//! sequence should), then a summary.
//! Run it in release:
//!
//! ```sh
//! H10_IMPORT_CORPUS_DIR=/path/to/cpoogle \
//!   cargo test -p oristudio-fold-wasm --release --test import_layer_order -- --nocapture corpus
//! ```
#![cfg(not(target_arch = "wasm32"))]

use std::collections::BTreeSet;
use std::time::Instant;

use oristudio_cp::folding::{HierarchyRelation, held_face_from_segments};
use oristudio_cp::geometry::Point;
use oristudio_fold::complete::CompletionLimits;
use oristudio_fold::steer::{ImportedFaces, LayerSource, StepBy, StepDirection, ViewSide};
use oristudio_fold::{
    FaceId, HeldPoint, ImportTarget, ImportedPattern, Isometry, Sheet, StartSide, State,
};
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::canonical::canonical_keys;
use oristudio_fold_wasm::io::kernel::input_of_cp_json;
use oristudio_fold_wasm::io::{
    CpFile, CpFormat, CpJump, HeldMove, Imports, IoCallError, JumpOp, Landed, LayerHold,
    LayerOpening, Limits, Opened, Target,
};
use oristudio_fold_wasm::steer::{
    LayerLimits, LayerSessions, LayerSolutionCaps, OpenedOnWire, Opening, Stepping,
};
use oristudio_fold_wasm::wire::{Choices, Op, Outcome, Paper, PaperSide};
use serde_json::json;

fn repo(relative: &str) -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .join(relative)
}

const KABUTO: &str = "tests/fixtures/flat-folder/kabuto.fold";
const SAMPLE_1: &str = "tests/fixtures/oriedita/solution_sample_1.cp";

fn file_of(relative: &str) -> (CpFile, Vec<u8>) {
    let bytes = std::fs::read(repo(relative)).unwrap_or_else(|e| panic!("{relative}: {e}"));
    let format = if relative.ends_with(".fold") {
        CpFormat::Fold
    } else {
        CpFormat::Cp
    };
    (CpFile::of(format), bytes)
}

fn keys(state: &State) -> BTreeSet<String> {
    canonical_keys(state).into_iter().collect()
}

/// An import of `relative` into an empty sequence started from `start`.
struct Imported {
    bridge: Bridge,
    imports: Imports,
    opened: Opened,
}

fn import(relative: &str, start: StartSide) -> Imported {
    import_holding(relative, start, None)
}

/// [`import`] holding `held`, a spot picked in Edit as the target names it.
fn import_holding(relative: &str, start: StartSide, held: Option<[f64; 2]>) -> Imported {
    let (file, bytes) = file_of(relative);
    let bridge = Bridge::new();
    let mut imports = Imports::new();
    let opened = match imports.open(
        &bridge,
        file,
        &bytes,
        Target::Empty {
            start_side: start,
            held,
        },
        &Limits::default(),
    ) {
        Ok(Outcome::Ok(opened)) => opened,
        other => panic!("{relative}: {other:?}"),
    };
    Imported {
        bridge,
        imports,
        opened,
    }
}

impl Imported {
    fn first_choice(&self) -> Vec<usize> {
        vec![0; self.opened.components.len()]
    }

    fn opening(&mut self) -> LayerOpening {
        let choice = self.first_choice();
        match self.imports.layer_opening(self.opened.import, &choice) {
            Ok(Outcome::Ok(opening)) => opening,
            other => panic!("{other:?}"),
        }
    }

    fn pick(&mut self, choice: &[usize]) -> Landed {
        match self
            .imports
            .pick(&mut self.bridge, self.opened.import, choice)
        {
            Ok(Outcome::Ok(landed)) => landed,
            other => panic!("{other:?}"),
        }
    }

    fn pick_layer_order(&mut self, digest: &str, relations: &[u32]) -> Outcome<Landed> {
        self.pick_holding(digest, relations, None)
            .unwrap_or_else(|e| panic!("{}: {e}", e.code()))
    }

    /// [`Imported::pick_layer_order`] with the Hold still pin moved to
    /// `held`: the engine's answer, a mistake included.
    fn pick_holding(
        &mut self,
        digest: &str,
        relations: &[u32],
        held: Option<HeldMove>,
    ) -> Result<Outcome<Landed>, IoCallError> {
        self.imports.pick_layer_order(
            &mut self.bridge,
            self.opened.import,
            digest,
            relations,
            held,
        )
    }

    /// The flat sheet the import adopted, as the document stores it and every
    /// replay of its first step starts from.
    fn sheet(&mut self, start: StartSide) -> u32 {
        let paper = self
            .opened
            .paper
            .as_ref()
            .expect("an empty sequence adopts a sheet");
        let paper = Paper {
            shape: paper.paper_shape(),
            start_side: start,
        };
        match self.bridge.sheet(&paper) {
            Outcome::Ok(made) => made.state,
            Outcome::Refused(refusal) => panic!("{:?}", refusal.refusal),
        }
    }

    /// `landed`'s op landed after `parent`, as a replay lands a stored step.
    fn replay(&mut self, parent: u32, landed: &Landed) -> u32 {
        let op: Op = serde_json::from_value(json!(landed.op)).expect("an op");
        match self.bridge.apply(parent, &op, &Choices::default()) {
            Ok(Outcome::Ok(applied)) => applied.state,
            other => panic!("{other:?}"),
        }
    }

    fn state(&self, landed: &Landed) -> &State {
        self.bridge.flat_state(landed.state).expect("held")
    }

    /// The `cpJson` the import stores, from a landed step.
    fn cp_json(landed: &Landed) -> String {
        let JumpOp::CpJump(jump) = &landed.op else {
            panic!("an import lands a cp-jump")
        };
        jump.cp_json.clone()
    }
}

/// The import's pattern as the bridge made it for an empty sequence: after
/// the flat sheet it adopts (`imports.rs`'s `import`).
fn pattern_of(cp_json: &str, start: StartSide) -> ImportedPattern {
    pattern_holding(cp_json, start, None)
}

/// [`pattern_of`] holding the face under `spot`, in the input's coordinates.
fn pattern_holding(cp_json: &str, start: StartSide, spot: Option<[f64; 2]>) -> ImportedPattern {
    let input = input_of_cp_json(cp_json).expect("cpJson");
    let found = ImportedPattern::new(&input, ImportTarget::Empty { start }).expect("import");
    let flat = Sheet::new(&found.summary().shape)
        .and_then(|sheet| State::flat(sheet, start))
        .expect("flat sheet");
    let target = match spot {
        Some(spot) => ImportTarget::Holding {
            after: &flat,
            held: HeldPoint::Input(spot),
        },
        None => ImportTarget::After(&flat),
    };
    ImportedPattern::new(&input, target).expect("import after the sheet")
}

fn near(a: [f64; 2], b: [f64; 2]) -> bool {
    (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-9 * (1.0 + a[0].abs().max(a[1].abs()))
}

/// A face of the opening's fold across the paper from the face it starts
/// from (it shows its back in the front pass), and a spot inside it, in the
/// source's coordinates: a pick of the Hold still pin there.
fn face_across(opening: &LayerOpening, layer: &LayerSource) -> (u32, [f64; 2]) {
    let face = opening
        .shown
        .faces
        .iter()
        .position(|face| !face.front_up)
        .expect("a face across the paper") as u32;
    let spot = layer
        .interior_point(FaceId(face))
        .expect("an interior point");
    (face, spot)
}

/// That `state` holds the face of `pattern` (the same import) under `spot`
/// still: that face is its root, where the sheet has it.
fn assert_holds(state: &State, pattern: &ImportedPattern, spot: [f64; 2], what: &str) {
    let unordered = pattern.unordered();
    let face = unordered
        .face_at(pattern.to_sheet(spot))
        .expect("a face under the spot");
    let witness = unordered.face_witness(face).expect("a witness");
    assert_eq!(
        state.face_at(witness),
        Some(state.root()),
        "{what}: the face picked is the root"
    );
    assert_eq!(
        state.isometry(state.root()),
        Some(Isometry::IDENTITY),
        "{what}: the face held stays where the sheet has it"
    );
}

fn flat(relations: &[HierarchyRelation]) -> Vec<u32> {
    relations
        .iter()
        .flat_map(|r| [r.upper_face as u32, r.lower_face as u32])
        .collect()
}

fn pair_set(relations: &[u32]) -> BTreeSet<(u32, u32)> {
    relations.chunks_exact(2).map(|p| (p[0], p[1])).collect()
}

fn generous() -> LayerLimits {
    LayerLimits::default()
}

/// Every layer order the dialog's stepper reaches with X-ray on (decision
/// D5), from the one it opened on: its relations, each once.
fn every_dialog_order(layers: &mut LayerSessions, session: u32) -> Vec<Vec<u32>> {
    let cursor = layers
        .solutions_start(session, &LayerSolutionCaps::default())
        .expect("cursor");
    loop {
        let count = layers
            .solutions_advance(session, cursor, &generous())
            .expect("count");
        if count.done {
            break;
        }
    }
    let mut orders = vec![layers.oriedita_relations(session).expect("relations")];
    for direction in [StepDirection::Previous, StepDirection::Next] {
        loop {
            match layers
                .step(session, cursor, StepBy::LayerOrder, direction, &generous())
                .expect("step")
            {
                Stepping::Moved(_) => {
                    let relations = layers.oriedita_relations(session).expect("relations");
                    if !orders.contains(&relations) {
                        orders.push(relations);
                    }
                }
                Stepping::End => break,
                Stepping::TimedOut(out) => panic!("a step timed out: {out:?}"),
            }
        }
    }
    orders
}

/// Every order the import's own chooser lists, as the states they land.
fn every_chooser_state(imported: &mut Imported) -> BTreeSet<BTreeSet<String>> {
    assert!(imported.opened.count.exact, "the chooser lists every order");
    let sizes: Vec<usize> = imported
        .opened
        .components
        .iter()
        .map(|c| c.orders)
        .collect();
    let mut choices = vec![Vec::new()];
    for size in sizes {
        choices = choices
            .into_iter()
            .flat_map(|choice: Vec<usize>| {
                (0..size).map(move |k| {
                    let mut next = choice.clone();
                    next.push(k);
                    next
                })
            })
            .collect();
    }
    choices
        .iter()
        .map(|choice| {
            let landed = imported.pick(choice);
            keys(imported.state(&landed))
        })
        .collect()
}

#[test]
fn the_dialog_opens_on_the_imports_default_order_and_an_untouched_apply_is_that_pick() {
    for relative in [KABUTO, SAMPLE_1] {
        for start in [StartSide::Front, StartSide::Back] {
            let mut imported = import(relative, start);
            assert!(
                imported.opened.count.orders > 1,
                "{relative}: several orders to choose from"
            );
            let opening = imported.opening();
            assert!(!opening.shown.flipped, "the front pass");
            // On the flat sheet: the Hold still pin is offered, holding the
            // middle of the sheet, a face held anew seen as this one is, from
            // the side the sequence starts from.
            let side = match start {
                StartSide::Front => ViewSide::Front,
                StartSide::Back => ViewSide::Back,
            };
            assert_eq!(opening.look.side, side, "{relative} {start:?}");
            assert_eq!(
                opening.held,
                Some(LayerHold {
                    spot: None,
                    rest_turn_deg: opening.look.turn_deg,
                    rest_side: side,
                }),
                "{relative} {start:?}"
            );

            let mut layers = LayerSessions::new();
            let shown = flat(&oristudio_fold::steer::scene_relations(&opening.shown));
            let opened = match layers.open_showing(&opening.source, &shown, &generous()) {
                Ok(Opening::Opened(opened)) => opened,
                other => panic!("{relative}: {other:?}"),
            };
            assert_eq!(
                opened.opened_on,
                OpenedOnWire::Held { ignored: 0 },
                "{relative} {start:?}: held whole"
            );
            let relations = layers
                .oriedita_relations(opened.session)
                .expect("relations");
            assert_eq!(pair_set(&relations), pair_set(&shown), "{relative}");

            // `unchanged` imports the default pick; an Apply of the same
            // order through the dialog's relations lands the same state.
            let default = imported.pick(&imported.first_choice());
            let applied = match imported.pick_layer_order(&opening.source.digest, &relations) {
                Outcome::Ok(landed) => landed,
                Outcome::Refused(refusal) => panic!("{relative}: {refusal:?}"),
            };
            assert_eq!(
                keys(imported.state(&applied)),
                keys(imported.state(&default)),
                "{relative} {start:?}"
            );
            assert_eq!(
                applied.op, default.op,
                "{relative}: the same step, op for op"
            );

            // The dialog's fold starts from the face the import holds, its
            // root, rather than from Edit's first face: the pin's face.
            let pattern = pattern_of(&Imported::cp_json(&default), start);
            let layer = LayerSource::from_oriedita(&opening.source).expect("source");
            let faces = ImportedFaces::of(&layer, &pattern).expect("faces match");
            assert_eq!(
                faces.start(),
                pattern.unordered().parts().root,
                "{relative} {start:?}"
            );
        }
    }
}

/// A spot inside a face across the paper from the one the middle holds, as
/// an import's target names it (fractions of the border's box), and that
/// face's witness on the sheet.
fn spot_across_the_paper(relative: &str) -> ([f64; 2], [f64; 2]) {
    let mut plain = import(relative, StartSide::Front);
    let landed = plain.pick(&plain.first_choice());
    let cp_json = Imported::cp_json(&landed);
    let pattern = pattern_of(&cp_json, StartSide::Front);
    let unordered = pattern.unordered();
    let face = unordered
        .parts()
        .faces
        .iter()
        .map(|face| face.id)
        .find(|&face| !unordered.isometry(face).is_some_and(|t| t.front_up()))
        .unwrap_or_else(|| panic!("{relative}: a face across the paper"));
    let witness = unordered.face_witness(face).expect("a witness");
    let [x, y] = pattern.to_input(witness);
    // The stored pattern reads in the frame the file was imported in.
    let input = input_of_cp_json(&cp_json).expect("cpJson");
    let border: Vec<[f64; 2]> = input
        .segments
        .iter()
        .filter(|segment| segment.kind == oristudio_fold::ImportKind::Border)
        .flat_map(|segment| [segment.from, segment.to])
        .collect();
    let [x0, y0, x1, y1] = oristudio_geometry::convex::bounding_box(&border);
    ([(x - x0) / (x1 - x0), (y - y0) / (y1 - y0)], witness)
}

#[test]
fn a_held_import_opens_onto_the_dialog_as_fold_shows_it_and_its_apply_keeps_the_face_held() {
    for relative in [KABUTO, SAMPLE_1] {
        let (held, witness) = spot_across_the_paper(relative);
        let plain = import(relative, StartSide::Front).opening();
        let mut imported = import_holding(relative, StartSide::Front, Some(held));
        let opening = imported.opening();
        // The dialog's fold starts from the face held, across the paper from
        // the middle's: the same creases, its faces named from another face
        // (the digest hashes it). Fold shows the sheet alike whichever face
        // it holds, each landing where the sheet has it.
        assert_eq!(opening.source.segments, plain.source.segments, "{relative}");
        assert_ne!(
            opening.source.starting_face_id, plain.source.starting_face_id,
            "{relative}"
        );
        assert_ne!(opening.source.digest, plain.source.digest, "{relative}");
        assert_eq!(opening.look, plain.look, "{relative}");
        // The pin holds the spot the import holds, in the source's
        // coordinates, inside the face the source starts from.
        let hold = opening
            .held
            .unwrap_or_else(|| panic!("{relative}: the pin is offered"));
        let [x, y] = hold
            .spot
            .unwrap_or_else(|| panic!("{relative}: the spot the import holds"));
        let under = held_face_from_segments(&opening.source.segments, Some(Point::new(x, y)))
            .expect("the creases trace faces");
        assert_eq!(
            under.starting_face_id, opening.source.starting_face_id,
            "{relative}"
        );
        assert_eq!(
            (hold.rest_side, hold.rest_turn_deg),
            (plain.look.side, plain.look.turn_deg),
            "{relative}"
        );

        let mut layers = LayerSessions::new();
        let shown = flat(&oristudio_fold::steer::scene_relations(&opening.shown));
        let opened = match layers.open_showing(&opening.source, &shown, &generous()) {
            Ok(Opening::Opened(opened)) => opened,
            other => panic!("{relative}: {other:?}"),
        };
        let relations = layers
            .oriedita_relations(opened.session)
            .expect("relations");
        let default = imported.pick(&imported.first_choice());
        let applied = match imported.pick_layer_order(&opening.source.digest, &relations) {
            Outcome::Ok(landed) => landed,
            Outcome::Refused(refusal) => panic!("{relative}: {refusal:?}"),
        };
        assert_eq!(
            applied.op, default.op,
            "{relative}: the same step, op for op"
        );
        let JumpOp::CpJump(jump) = &applied.op else {
            panic!("an import lands a cp-jump")
        };
        assert!(
            jump.held_at.is_some(),
            "{relative}: the step keeps the spot"
        );
        let state = imported.state(&applied);
        assert_eq!(state.face_at(witness), Some(state.root()), "{relative}");
        assert_eq!(
            state.isometry(state.root()),
            Some(oristudio_fold::Isometry::IDENTITY),
            "{relative}: the face held stays where the sheet has it"
        );
    }
}

#[test]
fn every_order_the_dialog_reaches_lands_exactly_and_they_are_the_choosers_orders() {
    for relative in [KABUTO, SAMPLE_1] {
        for start in [StartSide::Front, StartSide::Back] {
            let mut imported = import(relative, start);
            let opening = imported.opening();
            let digest = opening.source.digest.clone();
            let layer = LayerSource::from_oriedita(&opening.source).expect("source");

            let mut layers = LayerSessions::new();
            let shown = flat(&oristudio_fold::steer::scene_relations(&opening.shown));
            let session = match layers.open_showing(&opening.source, &shown, &generous()) {
                Ok(Opening::Opened(opened)) => opened.session,
                other => panic!("{other:?}"),
            };
            let orders = every_dialog_order(&mut layers, session);
            assert_eq!(
                orders.len() as u64,
                imported.opened.count.orders,
                "{relative}: the dialog steps through as many orders as the import counts"
            );
            assert!(orders.len() > 1, "{relative}: the dialog steps");

            let mut landed_states = BTreeSet::new();
            for relations in &orders {
                let landed = match imported.pick_layer_order(&digest, relations) {
                    Outcome::Ok(landed) => landed,
                    Outcome::Refused(refusal) => panic!("{relative}: {refusal:?}"),
                };
                let state = imported.state(&landed).clone();

                // Pair for pair: the landed state's order, read back over
                // the dialog's faces, is the order the dialog chose.
                let pattern = pattern_of(&Imported::cp_json(&landed), start);
                let faces = ImportedFaces::of(&layer, &pattern).expect("faces match");
                let back = flat(&faces.oriedita_relations(&layer, &pattern, state.order()));
                assert_eq!(pair_set(&back), pair_set(relations), "{relative} {start:?}");

                // The same state as the route by paper points makes of it.
                let point = |k: u32| {
                    layer
                        .interior_point(oristudio_fold::FaceId(k))
                        .expect("an interior point")
                };
                let start_face = layer.render_inputs().wireframe().starting_face as u32;
                let by_points: Vec<[[f64; 2]; 2]> = relations
                    .chunks_exact(2)
                    .map(|p| [point(p[0]), point(p[1])])
                    .collect();
                let expected = pattern
                    .from_oriedita(point(start_face), &by_points, &CompletionLimits::default())
                    .unwrap_or_else(|e| panic!("{relative}: {}", e.code()));
                assert_eq!(keys(&state), keys(&expected), "{relative} {start:?}");
                landed_states.insert(keys(&state));
            }
            assert_eq!(
                landed_states.len(),
                orders.len(),
                "{relative}: one state per order"
            );
            assert_eq!(
                landed_states,
                every_chooser_state(&mut imported),
                "{relative} {start:?}: the dialog's orders are the chooser's"
            );
        }
    }
}

#[test]
fn the_look_is_the_side_fold_shows_and_turns_over_with_the_start_side() {
    for relative in [KABUTO, SAMPLE_1] {
        let front = import(relative, StartSide::Front).opening().look;
        let back = import(relative, StartSide::Back).opening().look;
        assert_ne!(front.side, back.side, "{relative}: {front:?} {back:?}");
        for look in [front, back] {
            assert!(
                (0.0..360.0).contains(&look.turn_deg),
                "{relative}: {look:?}"
            );
            // Fold's sheet is the crease pattern's, a whole number of
            // quarter turns from it.
            let quarters = look.turn_deg / 90.0;
            assert!(
                (quarters - quarters.round()).abs() < 1e-9,
                "{relative}: {look:?}"
            );
        }
    }
    // From the front, the dialog's fold starts from the face the import
    // holds, which Fold shows front up.
    assert_eq!(
        import(KABUTO, StartSide::Front).opening().look.side,
        ViewSide::Front
    );
}

/// A state's canonical keys but its view's (`v:`): its faces, creases and order.
fn unviewed(state: &State) -> BTreeSet<String> {
    keys(state)
        .into_iter()
        .filter(|key| !key.starts_with("v:"))
        .collect()
}

#[test]
fn a_turned_import_lands_turned_and_its_look_reads_the_turn_back() {
    // The dialog's Rotate on an import (Zach, 2026-10-27): the imported step
    // itself is stored at the turn, so no rotate step need follow it.
    for relative in [KABUTO, SAMPLE_1] {
        for start in [StartSide::Front, StartSide::Back] {
            let mut imported = import(relative, start);
            let opening = imported.opening();
            let plain = imported.pick(&imported.first_choice());
            let handle = imported.opened.import;
            // Rotate Right three times, from the side the dialog opened on.
            let want = (opening.look.turn_deg + 45.0) % 360.0;
            let look = imported.imports.turn(handle, want, None).expect("turned");
            assert_eq!(look.side, opening.look.side, "{relative} {start:?}");
            assert!(
                (look.turn_deg - want).abs() < 1e-9,
                "{relative} {start:?}: {look:?}"
            );
            assert_eq!(imported.opening().look, look, "a new opening reads it too");
            // Its pin's rest is the look without the Rotate: where a pick
            // starts the pose over.
            let rest = imported.opening().held.map(|hold| hold.rest_turn_deg);
            assert!(
                rest.is_some_and(|rest| (rest - opening.look.turn_deg).abs() < 1e-9),
                "{relative} {start:?}: {rest:?}"
            );

            // An untouched Apply's pick and the dialog's own Apply both store the turn.
            let shown = flat(&oristudio_fold::steer::scene_relations(
                &imported.opening().shown,
            ));
            let digest = imported.opening().source.digest;
            for landed in [
                imported.pick(&imported.first_choice()),
                match imported.pick_layer_order(&digest, &shown) {
                    Outcome::Ok(landed) => landed,
                    Outcome::Refused(refusal) => panic!("{relative}: {refusal:?}"),
                },
            ] {
                let JumpOp::CpJump(jump) = &landed.op else {
                    panic!("an import lands a cp-jump")
                };
                assert!(
                    (jump.turn_deg - 45.0).abs() < 1e-9,
                    "{relative} {start:?}: {}",
                    jump.turn_deg
                );
                let (was, now) = (imported.state(&plain), imported.state(&landed));
                // Seen 45° clockwise more: the view's turn the other way.
                let turned = was.view().rotated(-45f64.to_radians());
                assert!(
                    (now.view().rotation - turned.rotation).abs() < 1e-9,
                    "{relative} {start:?}: {:?} {:?}",
                    was.view(),
                    now.view()
                );
                assert_eq!(now.view().flipped, was.view().flipped);
                assert_eq!(
                    unviewed(now),
                    unviewed(was),
                    "{relative}: only the view turns"
                );
                assert_ne!(keys(now), keys(was), "{relative}: the view's key says so");
            }

            // Back to where it opened: no turn is stored.
            imported
                .imports
                .turn(handle, opening.look.turn_deg, None)
                .expect("turned back");
            let JumpOp::CpJump(jump) = imported.pick(&imported.first_choice()).op else {
                panic!("an import lands a cp-jump")
            };
            assert_eq!(jump.turn_deg, 0.0, "{relative} {start:?}");
        }
    }
    // Only an import opened onto the dialog turns, and only by a number.
    let mut imported = import(KABUTO, StartSide::Front);
    let handle = imported.opened.import;
    assert!(imported.imports.turn(handle, 15.0, None).is_err());
    imported.opening();
    assert!(imported.imports.turn(handle, f64::NAN, None).is_err());
}

fn other(side: ViewSide) -> ViewSide {
    match side {
        ViewSide::Front => ViewSide::Back,
        ViewSide::Back => ViewSide::Front,
    }
}

/// A side as the dialog's Apply hands it back.
fn paper_side(side: ViewSide) -> PaperSide {
    match side {
        ViewSide::Front => PaperSide::Front,
        ViewSide::Back => PaperSide::Back,
    }
}

/// Two turns in degrees the same, to a hair, whole turns apart or not.
fn same_turn(a: f64, b: f64) -> bool {
    let apart = (a - b).rem_euclid(360.0);
    apart.min(360.0 - apart) < 1e-9
}

/// Two views the same: the same side up, turned the same to a hair.
fn same_view(a: &oristudio_fold::View, b: &oristudio_fold::View) -> bool {
    a.flipped == b.flipped && same_turn(a.rotation.to_degrees(), b.rotation.to_degrees())
}

/// The `cp-jump` a step landed.
fn jump_of(landed: &Landed) -> &CpJump {
    let JumpOp::CpJump(jump) = &landed.op else {
        panic!("an import lands a cp-jump")
    };
    jump
}

#[test]
fn an_import_the_dialog_showed_from_the_other_side_lands_turned_over_and_replays() {
    // The dialog's Side at Apply (`implementation-plans/fold-import-dialog-side.md`):
    // the imported step itself is stored turned over, so no Turn over step
    // need follow it.
    for relative in [KABUTO, SAMPLE_1] {
        for start in [StartSide::Front, StartSide::Back] {
            let what = format!("{relative} {start:?}");
            let mut imported = import(relative, start);
            let opening = imported.opening();
            let host = opening.look;
            let plain = imported.pick(&imported.first_choice());
            let handle = imported.opened.import;
            let flipped = other(host.side);

            // From the other side, unturned: the dialog draws it as the
            // picture of the side it opened on mirrored, so its turn reads
            // the other way round.
            let look = imported
                .imports
                .turn(handle, host.turn_deg, Some(flipped))
                .expect("turned over");
            assert_eq!(look.side, flipped, "{what}");
            assert!(same_turn(look.turn_deg, -host.turn_deg), "{what}: {look:?}");
            // The same call again changes nothing.
            let again = imported
                .imports
                .turn(handle, host.turn_deg, Some(flipped))
                .expect("again");
            assert_eq!(again.side, look.side, "{what}");
            assert!(same_turn(again.turn_deg, look.turn_deg), "{what}");

            // An untouched Apply's pick and the dialog's own Apply both store
            // the turn-over and no turn, and land the plain pick seen from the
            // other side; replayed as the document stores it, each lands so.
            let shown = flat(&oristudio_fold::steer::scene_relations(&opening.shown));
            let digest = opening.source.digest.clone();
            for landed in [
                imported.pick(&imported.first_choice()),
                match imported.pick_layer_order(&digest, &shown) {
                    Outcome::Ok(landed) => landed,
                    Outcome::Refused(refusal) => panic!("{what}: {refusal:?}"),
                },
            ] {
                let jump = jump_of(&landed);
                assert!(jump.turned_over, "{what}");
                assert_eq!(jump.turn_deg, 0.0, "{what}");
                let (was, now) = (imported.state(&plain), imported.state(&landed));
                assert!(
                    same_view(&now.view(), &was.view().turned_over()),
                    "{what}: {:?} {:?}",
                    was.view(),
                    now.view()
                );
                assert_eq!(
                    unviewed(now),
                    unviewed(was),
                    "{what}: only the view turns over"
                );
                assert_ne!(keys(now), keys(was), "{what}: the view's key says so");
                let want = keys(now);
                let sheet = imported.sheet(start);
                let replayed = imported.replay(sheet, &landed);
                assert_eq!(
                    keys(imported.bridge.flat_state(replayed).expect("held")),
                    want,
                    "{what}: replayed"
                );
            }

            // Turned as well: the dialog's Rotate turns the picture of the
            // side it opened on, and the step turns over first, so from the
            // other side a quarter turn clockwise reads the other way round.
            let look = imported
                .imports
                .turn(handle, host.turn_deg + 90.0, Some(flipped))
                .expect("turned");
            assert_eq!(look.side, flipped, "{what}");
            assert!(
                same_turn(look.turn_deg, -(host.turn_deg + 90.0)),
                "{what}: {look:?}"
            );
            let landed = imported.pick(&imported.first_choice());
            let jump = jump_of(&landed);
            assert!(jump.turned_over, "{what}");
            assert!(
                (jump.turn_deg + 90.0).abs() < 1e-9,
                "{what}: {}",
                jump.turn_deg
            );
            let want = imported
                .state(&plain)
                .view()
                .turned_over()
                .rotated(90f64.to_radians());
            assert!(
                same_view(&imported.state(&landed).view(), &want),
                "{what}: {:?}",
                imported.state(&landed).view()
            );

            // Back to the side and the turn it opened on, named or not:
            // nothing is stored.
            for side in [Some(host.side), None] {
                imported
                    .imports
                    .turn(handle, host.turn_deg, Some(flipped))
                    .expect("over");
                imported
                    .imports
                    .turn(handle, host.turn_deg, side)
                    .expect("back");
                let landed = imported.pick(&imported.first_choice());
                let jump = jump_of(&landed);
                assert!(!jump.turned_over, "{what} {side:?}");
                assert_eq!(jump.turn_deg, 0.0, "{what} {side:?}");
                assert_eq!(landed.op, plain.op, "{what} {side:?}");
            }

            // Opened again once turned over, it opens on the side it lands
            // from, and reads the dialog's turns from there; the pin's rest
            // is still the side the sequence starts from, unturned, where a
            // pick starts the pose over.
            imported
                .imports
                .turn(handle, host.turn_deg, Some(flipped))
                .expect("over");
            let reopened = imported.opening();
            assert_eq!(reopened.look.side, flipped, "{what}");
            assert!(
                same_turn(reopened.look.turn_deg, -host.turn_deg),
                "{what}: {:?}",
                reopened.look
            );
            let rest = reopened
                .held
                .unwrap_or_else(|| panic!("{what}: the pin is offered"));
            assert_eq!(rest.rest_side, host.side, "{what}");
            assert!(same_turn(rest.rest_turn_deg, host.turn_deg), "{what}");
            imported
                .imports
                .turn(handle, reopened.look.turn_deg, None)
                .expect("as opened");
            let jump = jump_of(&imported.pick(&imported.first_choice())).clone();
            assert!(jump.turned_over, "{what}: the side it opened on");
            assert_eq!(jump.turn_deg, 0.0, "{what}");
            imported
                .imports
                .turn(handle, reopened.look.turn_deg, Some(host.side))
                .expect("the other side of this opening");
            let landed = imported.pick(&imported.first_choice());
            assert_eq!(landed.op, plain.op, "{what}");
        }
    }
}

#[test]
fn a_face_the_pin_holds_seen_from_the_other_side_lands_turned_over_and_replays() {
    for relative in [KABUTO, SAMPLE_1] {
        for start in [StartSide::Front, StartSide::Back] {
            let what = format!("{relative} {start:?}");
            let mut imported = import(relative, start);
            let opening = imported.opening();
            let hold = opening
                .held
                .unwrap_or_else(|| panic!("{what}: the pin is offered"));
            let layer = LayerSource::from_oriedita(&opening.source).expect("source");
            let shown = flat(&oristudio_fold::steer::scene_relations(&opening.shown));
            let digest = opening.source.digest.clone();
            let (face, spot) = face_across(&opening, &layer);
            let moved = HeldMove {
                spot,
                turn_deg: hold.rest_turn_deg,
                starting_face_id: face + 1,
                side: None,
            };
            let mut land =
                |moved: HeldMove| match imported.pick_holding(&digest, &shown, Some(moved)) {
                    Ok(Outcome::Ok(landed)) => landed,
                    other => panic!("{what}: {other:?}"),
                };
            let rest = land(moved);
            // The rest side named outright is the same Apply.
            let named = land(HeldMove {
                side: Some(paper_side(hold.rest_side)),
                ..moved
            });
            assert_eq!(named.op, rest.op, "{what}");
            // Seen from the other side: the face held, turned over.
            let over = land(HeldMove {
                side: Some(paper_side(other(hold.rest_side))),
                ..moved
            });
            let jump = jump_of(&over);
            assert!(jump.turned_over, "{what}");
            assert_eq!(jump.turn_deg, 0.0, "{what}");
            assert_eq!(
                jump.held_at,
                jump_of(&rest).held_at,
                "{what}: the same spot"
            );
            let (was, now) = (imported.state(&rest), imported.state(&over));
            assert!(
                same_view(&now.view(), &was.view().turned_over()),
                "{what}: {:?} {:?}",
                was.view(),
                now.view()
            );
            assert_eq!(
                unviewed(now),
                unviewed(was),
                "{what}: only the view turns over"
            );
            let want = keys(now);
            let sheet = imported.sheet(start);
            let replayed = imported.replay(sheet, &over);
            assert_eq!(
                keys(imported.bridge.flat_state(replayed).expect("held")),
                want,
                "{what}: replayed"
            );
        }
    }
}

#[test]
fn a_pick_that_is_not_the_dialogs_is_a_mistake_and_a_clash_lands_nothing() {
    let mut imported = import(KABUTO, StartSide::Front);
    let import_handle = imported.opened.import;
    let invalid = |result: Result<Outcome<Landed>, IoCallError>| match result {
        Err(error) => error.code(),
        Ok(other) => panic!("{other:?}"),
    };
    // Before any opening.
    assert_eq!(
        invalid(imported.pick_holding("x", &[], None)),
        "invalid_input"
    );
    let opening = imported.opening();
    let digest = opening.source.digest.clone();
    assert_eq!(
        invalid(imported.pick_holding("0000000000000000", &[], None)),
        "invalid_input",
        "another fold's faces"
    );
    assert_eq!(
        invalid(imported.pick_holding(&digest, &[1], None)),
        "invalid_input",
        "half a pair"
    );
    assert_eq!(
        invalid(imported.pick_holding(&digest, &[0, 999], None)),
        "invalid_input",
        "a face the fold lacks"
    );
    assert_eq!(
        invalid(
            imported
                .imports
                .pick_layer_order(&mut imported.bridge, 99, &digest, &[], None)
        ),
        "unknown_import"
    );

    // Every relation of the shown order turned over: the letters refuse it.
    let shown = flat(&oristudio_fold::steer::scene_relations(&opening.shown));
    let reversed: Vec<u32> = shown.chunks_exact(2).flat_map(|p| [p[1], p[0]]).collect();
    let before = imported.bridge.len();
    match imported.pick_layer_order(&digest, &reversed) {
        Outcome::Refused(refusal) => assert_eq!(refusal.code(), "import_no_order"),
        Outcome::Ok(landed) => panic!("landed {landed:?}"),
    }
    assert_eq!(imported.bridge.len(), before, "a refusal holds no state");

    // The opening is let go with the import.
    assert!(imported.imports.release(import_handle));
}

#[test]
fn the_pin_is_offered_only_where_the_import_lands_on_the_flat_sheet() {
    let (file, bytes) = file_of(KABUTO);
    let mut imported = import(KABUTO, StartSide::Front);
    let first = imported.pick(&imported.first_choice());
    // A branch from the sequence's sheet, or an update of its first step,
    // lands on the flat sheet; an import after the first step continues its
    // model.
    let sheet = imported.sheet(StartSide::Front);
    for (state, offered) in [(sheet, true), (first.state, false)] {
        let target = Target::After {
            state,
            up: None,
            held: None,
        };
        let limits = Limits::default();
        let opened = match imported
            .imports
            .open(&imported.bridge, file, &bytes, target, &limits)
        {
            Ok(Outcome::Ok(opened)) => opened,
            other => panic!("{other:?}"),
        };
        let choice = vec![0; opened.components.len()];
        let opening = match imported.imports.layer_opening(opened.import, &choice) {
            Ok(Outcome::Ok(opening)) => opening,
            other => panic!("{other:?}"),
        };
        assert_eq!(opening.held.is_some(), offered, "after state {state}");
        if offered {
            continue;
        }
        // A face held for it anyway is the caller's mistake, and leaves it
        // to land as it would.
        let shown = flat(&oristudio_fold::steer::scene_relations(&opening.shown));
        let moved = HeldMove {
            spot: [0.0, 0.0],
            turn_deg: opening.look.turn_deg,
            starting_face_id: opening.source.starting_face_id as u32,
            side: None,
        };
        let digest = &opening.source.digest;
        let mut pick = |held| {
            imported.imports.pick_layer_order(
                &mut imported.bridge,
                opened.import,
                digest,
                &shown,
                held,
            )
        };
        assert_eq!(
            pick(Some(moved)).map_err(|error| error.code()).err(),
            Some("invalid_input")
        );
        assert!(matches!(pick(None), Ok(Outcome::Ok(_))));
    }
}

#[test]
fn a_face_the_pin_holds_across_the_paper_lands_held_in_the_dialogs_order_and_replays() {
    for relative in [KABUTO, SAMPLE_1] {
        for start in [StartSide::Front, StartSide::Back] {
            let what = format!("{relative} {start:?}");
            let mut imported = import(relative, start);
            let opening = imported.opening();
            let hold = opening
                .held
                .unwrap_or_else(|| panic!("{what}: the pin is offered"));
            let layer = LayerSource::from_oriedita(&opening.source).expect("source");
            // An order the dialog steps to, off the import's default.
            let mut layers = LayerSessions::new();
            let shown = flat(&oristudio_fold::steer::scene_relations(&opening.shown));
            let session = match layers.open_showing(&opening.source, &shown, &generous()) {
                Ok(Opening::Opened(opened)) => opened.session,
                other => panic!("{what}: {other:?}"),
            };
            let chosen = every_dialog_order(&mut layers, session)
                .pop()
                .expect("an order");
            assert_ne!(
                pair_set(&chosen),
                pair_set(&shown),
                "{what}: not the default"
            );

            // The pin picks a face across the paper; Apply hands back its
            // spot, the turn the pick started the pose over at, and the face.
            let (face, spot) = face_across(&opening, &layer);
            let moved = HeldMove {
                spot,
                turn_deg: hold.rest_turn_deg,
                starting_face_id: face + 1,
                side: None,
            };
            let landed = match imported.pick_holding(&opening.source.digest, &chosen, Some(moved)) {
                Ok(Outcome::Ok(landed)) => landed,
                other => panic!("{what}: {other:?}"),
            };
            let state = imported.state(&landed).clone();
            let JumpOp::CpJump(jump) = &landed.op else {
                panic!("an import lands a cp-jump")
            };
            let middle = pattern_of(&jump.cp_json, start);
            assert_holds(&state, &middle, spot, &what);
            // The step keeps the point it holds, in the sheet frame, and no
            // turn: the pose started over, as Fold shows any face held there.
            let at = jump
                .held_at
                .unwrap_or_else(|| panic!("{what}: the step keeps the spot"));
            assert!(near(at, middle.to_sheet(spot)), "{what}: {at:?}");
            assert_eq!(jump.turn_deg, 0.0, "{what}");

            // Replayed from the sheet the document stores, it lands again.
            let sheet = imported.sheet(start);
            let replayed = imported.replay(sheet, &landed);
            assert_eq!(
                keys(imported.bridge.flat_state(replayed).expect("held")),
                keys(&state),
                "{what}"
            );

            // In the order the dialog chose: read from the face its fold
            // starts from, pair for pair; from the face held, across the
            // paper, every pair the other way up.
            let held = pattern_holding(&jump.cp_json, start, Some(spot));
            let faces = ImportedFaces::of(&layer, &held).expect("faces match");
            let back = flat(&faces.oriedita_relations(&layer, &held, state.order()));
            assert_eq!(pair_set(&back), pair_set(&chosen), "{what}");
            let from_held = faces
                .held_by(held.unordered().parts().root)
                .expect("the face held");
            let turned: Vec<u32> = chosen.chunks_exact(2).flat_map(|p| [p[1], p[0]]).collect();
            let back = flat(&from_held.oriedita_relations(&layer, &held, state.order()));
            assert_eq!(pair_set(&back), pair_set(&turned), "{what}");
        }
    }
}

#[test]
fn a_pin_the_import_cannot_hold_is_refused_and_leaves_the_import_as_it_was() {
    let mut imported = import(KABUTO, StartSide::Front);
    let opening = imported.opening();
    let hold = opening.held.expect("the pin is offered");
    let digest = opening.source.digest.clone();
    let shown = flat(&oristudio_fold::steer::scene_relations(&opening.shown));
    let layer = LayerSource::from_oriedita(&opening.source).expect("source");
    let (face, spot) = face_across(&opening, &layer);
    let moved = HeldMove {
        spot,
        turn_deg: hold.rest_turn_deg,
        starting_face_id: face + 1,
        side: None,
    };
    let another = (0..opening.shown.faces.len() as u32)
        .find(|&k| k != face)
        .expect("another face");
    let before = imported.bridge.len();

    // The face under the spot is not the face the dialog held, the one it
    // previewed: refused, the two folds' faces differing there.
    let elsewhere = HeldMove {
        starting_face_id: another + 1,
        ..moved
    };
    match imported.pick_holding(&digest, &shown, Some(elsewhere)) {
        Ok(Outcome::Refused(refusal)) => assert_eq!(
            json!(refusal)["refusal"],
            json!({ "code": "import_layer_unavailable", "reason": "faces_differ" })
        ),
        other => panic!("{other:?}"),
    }
    // The caller's mistakes: a spot off the paper, a spot or a turn that is
    // no number, a face numbered from 0 or past the fold's.
    for wrong in [
        HeldMove {
            spot: [1e6, 1e6],
            ..moved
        },
        HeldMove {
            spot: [f64::NAN, spot[1]],
            ..moved
        },
        HeldMove {
            turn_deg: f64::INFINITY,
            ..moved
        },
        HeldMove {
            starting_face_id: 0,
            ..moved
        },
        HeldMove {
            starting_face_id: opening.shown.faces.len() as u32 + 1,
            ..moved
        },
    ] {
        match imported.pick_holding(&digest, &shown, Some(wrong)) {
            Err(error) => assert_eq!(error.code(), "invalid_input", "{wrong:?}"),
            Ok(other) => panic!("{wrong:?}: {other:?}"),
        }
    }
    assert_eq!(imported.bridge.len(), before, "a refusal holds no state");

    // As it was: an Apply with no pin lands the import's own pick, op for
    // op, and the pin still lands.
    let default = imported.pick(&imported.first_choice());
    match imported.pick_layer_order(&digest, &shown) {
        Outcome::Ok(applied) => assert_eq!(applied.op, default.op),
        Outcome::Refused(refusal) => panic!("{refusal:?}"),
    }
    assert!(matches!(
        imported.pick_holding(&digest, &shown, Some(moved)),
        Ok(Outcome::Ok(_))
    ));
}

#[test]
fn an_import_whose_faces_are_not_edits_keeps_its_chooser() {
    // A square with a valley diagonal and an unassigned one: Fold folds the
    // unassigned crease, its letter the order's to decide; Edit folds only
    // what is coloured, so it traces two faces where the import has four.
    let cp = [
        "1 -200 -200 200 -200",
        "1 200 -200 200 200",
        "1 200 200 -200 200",
        "1 -200 200 -200 -200",
        "3 -200 -200 200 200",
    ]
    .join("\n");
    let unassigned = json!({
        "file_spec": 1.1,
        "vertices_coords": [[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]],
        "edges_vertices": [[0, 1], [1, 2], [2, 3], [3, 0], [0, 4], [4, 2], [1, 4], [4, 3]],
        "edges_assignment": ["B", "B", "B", "B", "V", "V", "U", "U"]
    })
    .to_string();
    for (file, bytes, faces) in [
        (CpFile::of(CpFormat::Cp), cp.into_bytes(), true),
        (CpFile::of(CpFormat::Fold), unassigned.into_bytes(), false),
    ] {
        let bridge = Bridge::new();
        let mut imports = Imports::new();
        let opened = match imports.open(
            &bridge,
            file,
            &bytes,
            Target::Empty {
                start_side: StartSide::Front,
                held: None,
            },
            &Limits::default(),
        ) {
            Ok(Outcome::Ok(opened)) => opened,
            other => panic!("{other:?}"),
        };
        let choice = vec![0; opened.components.len()];
        match imports.layer_opening(opened.import, &choice) {
            Ok(Outcome::Ok(_)) => assert!(faces, "{file:?}: the faces should differ"),
            Ok(Outcome::Refused(refusal)) => {
                assert!(!faces, "{file:?}: {refusal:?}");
                assert_eq!(
                    json!(refusal)["refusal"],
                    json!({ "code": "import_layer_unavailable", "reason": "faces_differ" })
                );
            }
            Err(error) => panic!("{file:?}: {error}"),
        }
        // Either way the chooser still picks.
        let mut bridge = bridge;
        assert!(matches!(
            imports.pick(&mut bridge, opened.import, &choice),
            Ok(Outcome::Ok(_))
        ));
    }
}

/// What became of one corpus design (see the module docs).
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
enum CorpusRow {
    /// Import CP refused it, or it has one order: the dialog is never asked.
    NotAsked(&'static str),
    /// The opening refused: the import keeps its chooser.
    Fallback(String),
    /// The dialog's own open refused (the user would see why, and Cancel).
    DialogRefused(String),
    /// Opened; whether the dialog held the default whole, whether its
    /// untouched Apply landed the default pick, and whether the opening
    /// offered the Hold still pin.
    Opened { held: bool, exact: bool, pin: bool },
}

#[test]
fn corpus() {
    let Some(dir) = std::env::var_os("H10_IMPORT_CORPUS_DIR") else {
        return;
    };
    let mut cases: Vec<_> = std::fs::read_dir(&dir)
        .expect("corpus dir")
        .filter_map(|entry| entry.ok().map(|e| e.path().join("truth.fold")))
        .filter(|path| path.exists())
        .collect();
    cases.sort();
    let mut rows = Vec::new();
    let mut openings_ms = Vec::new();
    for path in &cases {
        let name = path
            .parent()
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        let bytes = std::fs::read(path).expect("truth.fold");
        let mut bridge = Bridge::new();
        let mut imports = Imports::new();
        let row = (|| {
            let opened = match imports.open(
                &bridge,
                CpFile::of(CpFormat::Fold),
                &bytes,
                Target::Empty {
                    start_side: StartSide::Front,
                    held: None,
                },
                &Limits::default(),
            ) {
                Ok(Outcome::Ok(opened)) => opened,
                _ => return CorpusRow::NotAsked("import refused"),
            };
            let choice = vec![0; opened.components.len()];
            if opened.count.exact
                && opened
                    .components
                    .iter()
                    .all(|c| c.orders <= 1 && !c.truncated)
            {
                return CorpusRow::NotAsked("one order");
            }
            let started = Instant::now();
            let opening = match imports.layer_opening(opened.import, &choice) {
                Ok(Outcome::Ok(opening)) => opening,
                Ok(Outcome::Refused(refusal)) => {
                    return CorpusRow::Fallback(json!(refusal)["refusal"]["reason"].to_string());
                }
                Err(error) => return CorpusRow::Fallback(error.code().to_string()),
            };
            openings_ms.push(started.elapsed().as_secs_f64() * 1000.0);
            // Into an empty sequence, every import lands on the flat sheet.
            let pin = opening.held.is_some();
            let mut layers = LayerSessions::new();
            let shown = flat(&oristudio_fold::steer::scene_relations(&opening.shown));
            let opened_dialog = match layers.open_showing(&opening.source, &shown, &generous()) {
                Ok(Opening::Opened(opened)) => opened,
                Ok(Opening::Refused(refusal)) => {
                    let named = format!("{refusal:?}");
                    return CorpusRow::DialogRefused(
                        named
                            .split([' ', '(', '{'])
                            .next()
                            .unwrap_or_default()
                            .to_string(),
                    );
                }
                Err(error) => return CorpusRow::DialogRefused(format!("{error:?}")),
            };
            let held = opened_dialog.opened_on == OpenedOnWire::Held { ignored: 0 };
            let relations = layers
                .oriedita_relations(opened_dialog.session)
                .expect("relations");
            let default = match imports.pick(&mut bridge, opened.import, &choice) {
                Ok(Outcome::Ok(landed)) => landed,
                _ => {
                    return CorpusRow::Opened {
                        held,
                        exact: false,
                        pin,
                    };
                }
            };
            let applied = imports.pick_layer_order(
                &mut bridge,
                opened.import,
                &opening.source.digest,
                &relations,
                None,
            );
            let exact = matches!(applied, Ok(Outcome::Ok(ref landed)) if landed.op == default.op);
            CorpusRow::Opened { held, exact, pin }
        })();
        println!("{name}\t{row:?}");
        rows.push(row);
    }
    openings_ms.sort_by(f64::total_cmp);
    let at = |q: f64| {
        openings_ms
            .get(((openings_ms.len() as f64 - 1.0) * q).round() as usize)
            .copied()
            .unwrap_or(0.0)
    };
    let mut tally: std::collections::BTreeMap<String, usize> = std::collections::BTreeMap::new();
    for row in &rows {
        let key = match row {
            CorpusRow::Fallback(reason) => format!("Fallback({reason})"),
            CorpusRow::DialogRefused(code) => format!("DialogRefused({code})"),
            other => format!("{other:?}"),
        };
        *tally.entry(key).or_default() += 1;
    }
    println!("{} designs: {tally:?}", rows.len());
    println!(
        "opening ms: p50 {:.0}, p95 {:.0}, max {:.0} ({} opened)",
        at(0.5),
        at(0.95),
        at(1.0),
        openings_ms.len()
    );
    assert!(
        rows.iter().all(|row| !matches!(
            row,
            CorpusRow::Opened { held: false, .. }
                | CorpusRow::Opened { exact: false, .. }
                | CorpusRow::Opened { pin: false, .. }
        )),
        "every opening holds the default whole, its untouched Apply lands it, and it offers the pin"
    );
}
