//! Import CP holding a spot picked in Edit, through the bridge
//! (`implementation-plans/hold-still-face.md`, build decision 12):
//!
//! - the spot travels on the target as fractions of the bounding box of the
//!   pattern's border, so it names the same face of a sheet Edit draws
//!   anywhere, which the kernel's FOLD reader moves and scales into its own
//!   frame;
//! - the first import into an empty sequence, and one after its sheet's
//!   state (an update of that first step), holds the face under it where the
//!   sheet has it, and the op keeps the point it held, in the sheet frame, so
//!   the stored op replays to the same state;
//! - a later import, after a fold, lands as it always did: Edit's spot is
//!   not used and its op keeps no point; a point stored there (only Fold
//!   Insert, putting a step in before the first, leaves one) holds its paper
//!   where the step before has it
//!   (`implementation-plans/fold-collapse-hold-still.md`, D5);
//! - Edit's folded figure imports holding its spot the same way;
//! - the Layer order dialog's Hold still pin (P8–P10) is offered on the spot
//!   the import holds, in the dialog's coordinates, from either start side,
//!   and a face it picks across the paper lands held, the op keeping its
//!   point, and replays so;
//! - a pattern that lands in 3D (`implementation-plans/fold-3d-folds.md`,
//!   Import CP of a pattern with fold angles) holds the spot the same way,
//!   its `spatial` op keeping the point.
//!
//! On the synthetic pleated strip (`tests/fixtures/oristudio-cp/pleated-strip.cp`):
//! ten faces, some across the paper from the face under its middle; and, in
//! 3D, a square whose one crease is folded to 90°.

#![cfg(not(target_arch = "wasm32"))]

use std::collections::BTreeSet;
use std::path::Path;

use oristudio_cp::folding::{
    FoldedFigureModel, folded_figure_paper_scene_from_segments, held_face_from_segments,
};
use oristudio_cp::geometry::{LineColor, LineSegment, Point};
use oristudio_cp::io::cp::import_cp_str;
use oristudio_cp::io::fold::export_fold_document;
use oristudio_cp::model::CreasePatternModel;
use oristudio_fold::reversal::StateRef;
use oristudio_fold::spatial::Pose;
use oristudio_fold::steer::{LayerSource, ViewSide, scene_relations};
use oristudio_fold::{
    FaceId, ImportTarget, ImportedPattern, Isometry, Sheet, SpatialState, StartSide, State,
};
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::canonical::{canonical_keys, spatial_canonical_keys};
use oristudio_fold_wasm::io::kernel::input_of_model;
use oristudio_fold_wasm::io::{
    CpFile, CpFormat, CpJump, HeldMove, Imports, JumpOp, Landed, Limits, Opened, Target,
    import_figure,
};
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::wire::{Choices, Op, Outcome, Paper};
use oristudio_geometry::convex;
use serde_json::{Value, json};

type Xy = [f64; 2];

fn json_of(value: &impl serde::Serialize) -> Value {
    serde_json::to_value(value).unwrap_or_else(|e| panic!("{e}"))
}

/// The strip as the kernel reads its `.cp`: the pattern as Edit draws it.
fn strip() -> CreasePatternModel {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/fixtures/oristudio-cp/pleated-strip.cp");
    let text = std::fs::read_to_string(&path)
        .unwrap_or_else(|error| panic!("read {}: {error}", path.display()));
    import_cp_str(&text).unwrap_or_else(|error| panic!("load the strip: {error:?}"))
}

/// `model` drawn `scale` times larger and moved by `shift`: a sheet Edit
/// keeps away from the kernel's frame, beside others.
fn moved(model: &CreasePatternModel, scale: f64, shift: Xy) -> CreasePatternModel {
    let at = |p: Point| Point::new(p.x * scale + shift[0], p.y * scale + shift[1]);
    let mut moved = model.clone();
    for segment in &mut moved.line_segments {
        segment.a = at(segment.a);
        segment.b = at(segment.b);
    }
    moved
}

/// `model` as Edit hands a sheet to Fold's Import CP: the kernel's FOLD.
fn fold_text(model: &CreasePatternModel) -> String {
    serde_json::to_string(&export_fold_document(model, None)).unwrap_or_else(|e| panic!("{e}"))
}

/// The bounding box of the border's lines, `[x0, y0, x1, y1]`.
fn border_box(model: &CreasePatternModel) -> [f64; 4] {
    let ends: Vec<Xy> = model
        .line_segments
        .iter()
        .filter(|segment| segment.color == LineColor::Black0)
        .flat_map(|segment| [[segment.a.x, segment.a.y], [segment.b.x, segment.b.y]])
        .collect();
    convex::bounding_box(&ends)
}

/// A spot as an import's target names it: fractions of `bounds`.
fn fraction(bounds: [f64; 4], spot: Xy) -> Xy {
    let [x0, y0, x1, y1] = bounds;
    [(spot[0] - x0) / (x1 - x0), (spot[1] - y0) / (y1 - y0)]
}

/// Each face of `model` imported into an empty sequence: its witness in the
/// sheet frame, and a spot inside it as the pattern is drawn.
fn faces(model: &CreasePatternModel) -> Vec<(Xy, Xy)> {
    let input = input_of_model(model);
    let start = StartSide::Front;
    let found = ImportedPattern::new(&input, ImportTarget::Empty { start })
        .unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let flat = Sheet::new(&found.summary().shape)
        .and_then(|sheet| State::flat(sheet, start))
        .unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let pattern = ImportedPattern::new(&input, ImportTarget::After(&flat))
        .unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let unordered = pattern.unordered();
    unordered
        .parts()
        .faces
        .iter()
        .map(|face| {
            let witness = unordered
                .face_witness(face.id)
                .unwrap_or_else(|| panic!("face {:?} has a witness", face.id));
            (witness, pattern.to_input(witness))
        })
        .collect()
}

fn near(a: Xy, b: Xy) -> bool {
    (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-6
}

fn keys(bridge: &Bridge, state: u32) -> BTreeSet<String> {
    let state = bridge.flat_state(state).unwrap_or_else(|e| panic!("{e}"));
    canonical_keys(state).into_iter().collect()
}

/// Open `text` as a FOLD file against `target`, held in `imports`.
fn open(imports: &mut Imports, bridge: &Bridge, text: &str, target: Target) -> Opened {
    match imports.open(
        bridge,
        CpFile::of(CpFormat::Fold),
        text.as_bytes(),
        target,
        &Limits::default(),
    ) {
        Ok(Outcome::Ok(opened)) => opened,
        other => panic!("open: {other:?}"),
    }
}

/// Open `text` as a FOLD file against `target` and land its first order.
fn import(bridge: &mut Bridge, text: &str, target: Target) -> (Opened, Landed) {
    let mut imports = Imports::new();
    let opened = open(&mut imports, bridge, text, target);
    let choice = vec![0; opened.components.len()];
    match imports.pick(bridge, opened.import, &choice) {
        Ok(Outcome::Ok(landed)) => (opened, landed),
        other => panic!("pick: {other:?}"),
    }
}

fn jump(landed: &Landed) -> &CpJump {
    match &landed.op {
        JumpOp::CpJump(jump) => jump,
        JumpOp::Collapse(_) => panic!("an import lands a cp-jump"),
    }
}

/// The flat sheet of `paper` (the document's spelling), seen from the front.
fn sheet(bridge: &mut Bridge, paper: Value) -> u32 {
    sheet_from(bridge, paper, StartSide::Front)
}

/// The flat sheet of `paper`, seen from `start`.
fn sheet_from(bridge: &mut Bridge, paper: Value, start: StartSide) -> u32 {
    let paper: Paper = serde_json::from_value(json!({ "shape": paper, "startSide": start }))
        .unwrap_or_else(|e| panic!("paper: {e}"));
    match bridge.sheet(&paper) {
        Outcome::Ok(made) => made.state,
        Outcome::Refused(r) => panic!("{:?}", r.refusal),
    }
}

/// `op` landed after `state`, as a replay lands a stored step: its keys
/// checked as the bridge checks an op from JavaScript, then read.
fn apply(bridge: &mut Bridge, state: u32, op: Value) -> u32 {
    let op: Op = op_from_json(op).unwrap_or_else(|e| panic!("op: {e}"));
    match bridge.apply(state, &op, &Choices::default()) {
        Ok(Outcome::Ok(applied)) => applied.state,
        Ok(Outcome::Refused(r)) => panic!("refused: {}", json_of(&r.refusal)),
        Err(e) => panic!("{e}"),
    }
}

/// The paper of `state`'s sheet as the document spells it.
fn paper_of(state: &State) -> Value {
    let [x0, y0, x1, y1] = convex::bounding_box(state.sheet().outline());
    json!({ "kind": "rectangle", "aspect": [x1 - x0, y1 - y0] })
}

/// That the face whose witness is `witness` holds still in `state`: it is
/// the root, kept where the sheet has it.
fn assert_holds(state: &State, witness: Xy, what: &str) {
    assert_eq!(
        state.face_at(witness),
        Some(state.root()),
        "{what}: the face picked is the root"
    );
    assert_eq!(
        state.isometry(state.root()),
        Some(Isometry::IDENTITY),
        "{what}: the root stays where the sheet has it"
    );
}

#[test]
fn a_spot_picked_on_a_sheet_drawn_anywhere_holds_its_face_and_its_op_replays() {
    let drawn = strip();
    // Beside other sheets, larger: the kernel's FOLD reader moves and scales
    // it into its own frame, which the spot's fractions follow.
    let elsewhere = moved(&drawn, 1.5, [500.0, -300.0]);
    let text = fold_text(&elsewhere);
    let bounds = border_box(&elsewhere);

    let mut bridge = Bridge::new();
    let (_, middle) = import(
        &mut bridge,
        &text,
        Target::Empty {
            start_side: StartSide::Front,
            held: None,
        },
    );
    assert_eq!(jump(&middle).held_at, None, "no spot, none kept");
    assert_eq!(json_of(&middle.op).get("heldAt"), None);
    let middle_keys = keys(&bridge, middle.state);

    let mut turned = 0;
    for (witness, [x, y]) in faces(&drawn) {
        let spot = [x * 1.5 + 500.0, y * 1.5 - 300.0];
        let mut bridge = Bridge::new();
        let target = Target::Empty {
            start_side: StartSide::Front,
            held: Some(fraction(bounds, spot)),
        };
        let (opened, landed) = import(&mut bridge, &text, target);
        let state = bridge
            .flat_state(landed.state)
            .unwrap_or_else(|e| panic!("{e}"));
        assert_holds(state, witness, &format!("{spot:?}"));
        let kept = jump(&landed)
            .held_at
            .unwrap_or_else(|| panic!("{spot:?}: the op keeps the spot"));
        assert!(
            near(kept, witness),
            "{spot:?}: kept {kept:?} in the sheet frame"
        );
        assert_eq!(json_of(&landed.op)["heldAt"], json!(kept));

        // The document stores the adopted paper and the op: a replay from
        // that sheet lands the same state, the same face held.
        let paper = json_of(&opened.paper);
        let flat = sheet(&mut bridge, paper);
        let replayed = apply(&mut bridge, flat, json_of(&landed.op));
        assert_eq!(
            keys(&bridge, replayed),
            keys(&bridge, landed.state),
            "{spot:?}"
        );
        assert_holds(
            bridge
                .flat_state(replayed)
                .unwrap_or_else(|e| panic!("{e}")),
            witness,
            &format!("{spot:?} replayed"),
        );
        turned += usize::from(keys(&bridge, landed.state) != middle_keys);
    }
    // A face across the paper from the middle's turns the folded paper over.
    assert!(turned > 0, "every spot shows the paper as the middle does");
}

#[test]
fn an_update_of_the_first_step_holds_its_spot_and_a_later_import_does_not() {
    let drawn = strip();
    let text = fold_text(&drawn);
    let bounds = border_box(&drawn);
    let (witness, spot) = faces(&drawn)
        .into_iter()
        .last()
        .unwrap_or_else(|| panic!("the strip has faces"));
    let held = Some(fraction(bounds, spot));

    // An update of a first step lands after the sequence's sheet: the spot holds.
    let mut bridge = Bridge::new();
    let (_, first) = import(
        &mut bridge,
        &text,
        Target::Empty {
            start_side: StartSide::Front,
            held: None,
        },
    );
    let first_state = bridge
        .flat_state(first.state)
        .unwrap_or_else(|e| panic!("{e}"))
        .clone();
    let flat = sheet(&mut bridge, paper_of(&first_state));
    let (_, updated) = import(
        &mut bridge,
        &text,
        Target::After {
            state: flat,
            up: None,
            held,
        },
    );
    assert_holds(
        bridge
            .flat_state(updated.state)
            .unwrap_or_else(|e| panic!("{e}")),
        witness,
        "after the sheet",
    );
    assert!(jump(&updated).held_at.is_some());

    // After a fold the model continues from it: the spot is not used, and
    // the op keeps none.
    let (_, plain) = import(
        &mut bridge,
        &text,
        Target::After {
            state: first.state,
            up: None,
            held: None,
        },
    );
    let (_, later) = import(
        &mut bridge,
        &text,
        Target::After {
            state: first.state,
            up: None,
            held,
        },
    );
    assert_eq!(jump(&later).held_at, None);
    assert_eq!(keys(&bridge, later.state), keys(&bridge, plain.state));

    // A point stored on a later step holds its paper where the step before
    // has it: the pattern after itself, so where the root continued has it.
    let mut stored = json_of(&plain.op);
    stored["heldAt"] = json!(witness);
    let replayed = apply(&mut bridge, first.state, stored);
    assert_eq!(keys(&bridge, replayed), keys(&bridge, plain.state));
}

#[test]
fn edits_folded_figure_imports_holding_its_spot() {
    let drawn = strip();
    let folding: Vec<LineSegment> = drawn
        .line_segments
        .iter()
        .filter(|segment| segment.color.is_folding_line())
        .cloned()
        .collect();
    let scene =
        folded_figure_paper_scene_from_segments(&folding, &[], 1, &FoldedFigureModel::default())
            .unwrap_or_else(|error| panic!("{error:?}"))
            .unwrap_or_else(|| panic!("Edit folds the strip"));
    let bounds = border_box(&drawn);
    for (witness, spot) in faces(&drawn) {
        let mut bridge = Bridge::new();
        let target = Target::Empty {
            start_side: StartSide::Front,
            held: Some(fraction(bounds, spot)),
        };
        let landed = match import_figure(&mut bridge, &scene, target, &Limits::default()) {
            Ok(Outcome::Ok(landed)) => landed,
            other => panic!("{spot:?}: {other:?}"),
        };
        let state = bridge
            .flat_state(landed.state)
            .unwrap_or_else(|e| panic!("{e}"))
            .clone();
        assert_holds(&state, witness, &format!("figure {spot:?}"));
        let kept = jump(&landed)
            .held_at
            .unwrap_or_else(|| panic!("{spot:?}: the op keeps the spot"));
        assert!(near(kept, witness), "{spot:?}: kept {kept:?}");
        let flat = sheet(&mut bridge, paper_of(&state));
        let replayed = apply(&mut bridge, flat, json_of(&landed.op));
        assert_eq!(
            keys(&bridge, replayed),
            keys(&bridge, landed.state),
            "{spot:?}"
        );
    }
}

#[test]
fn the_layer_order_pin_holds_edits_spot_and_lands_a_face_it_picks_across_the_paper() {
    let drawn = strip();
    // Drawn elsewhere and larger: the dialog's coordinates are the source's,
    // as the kernel's FOLD reader placed it, not Edit's.
    let elsewhere = moved(&drawn, 1.5, [500.0, -300.0]);
    let text = fold_text(&elsewhere);
    let (edits, [x, y]) = faces(&drawn)
        .into_iter()
        .last()
        .unwrap_or_else(|| panic!("the strip has faces"));
    let held = fraction(border_box(&elsewhere), [x * 1.5 + 500.0, y * 1.5 - 300.0]);
    for (start, side) in [
        (StartSide::Front, ViewSide::Front),
        (StartSide::Back, ViewSide::Back),
    ] {
        let mut bridge = Bridge::new();
        let mut imports = Imports::new();
        let target = Target::Empty {
            start_side: start,
            held: Some(held),
        };
        let opened = open(&mut imports, &bridge, &text, target);
        let choice = vec![0; opened.components.len()];
        let opening = match imports.layer_opening(opened.import, &choice) {
            Ok(Outcome::Ok(opening)) => opening,
            other => panic!("{start:?}: {other:?}"),
        };

        // The pin holds Edit's spot, inside the face the dialog's fold starts
        // from, seen from the side the sequence starts from.
        let hold = opening
            .held
            .unwrap_or_else(|| panic!("{start:?}: the pin is offered"));
        let [sx, sy] = hold
            .spot
            .unwrap_or_else(|| panic!("{start:?}: Edit's spot"));
        let under = held_face_from_segments(&opening.source.segments, Some(Point::new(sx, sy)))
            .unwrap_or_else(|| panic!("{start:?}: the creases trace faces"));
        assert_eq!(under.starting_face_id, opening.source.starting_face_id);
        assert_eq!(hold.rest_side, side);
        assert_eq!(opening.look.side, side);

        // A face across the paper from it, picked: the import lands holding
        // it, the op keeping a point of it in the sheet frame.
        let layer = LayerSource::from_oriedita(&opening.source)
            .unwrap_or_else(|refusal| panic!("{refusal:?}"));
        let face = opening
            .shown
            .faces
            .iter()
            .position(|face| !face.front_up)
            .unwrap_or_else(|| panic!("{start:?}: a face across the paper"))
            as u32;
        let picked = layer
            .interior_point(FaceId(face))
            .unwrap_or_else(|| panic!("{start:?}: an interior point"));
        let relations: Vec<u32> = scene_relations(&opening.shown)
            .iter()
            .flat_map(|r| [r.upper_face as u32, r.lower_face as u32])
            .collect();
        let moved = HeldMove {
            spot: picked,
            turn_deg: hold.rest_turn_deg,
            starting_face_id: face + 1,
            side: None,
        };
        let landed = match imports.pick_layer_order(
            &mut bridge,
            opened.import,
            &opening.source.digest,
            &relations,
            Some(moved),
        ) {
            Ok(Outcome::Ok(landed)) => landed,
            other => panic!("{start:?}: {other:?}"),
        };
        let state = bridge
            .flat_state(landed.state)
            .unwrap_or_else(|e| panic!("{e}"))
            .clone();
        let kept = jump(&landed)
            .held_at
            .unwrap_or_else(|| panic!("{start:?}: the op keeps the spot"));
        assert_holds(&state, kept, &format!("{start:?}"));
        assert_ne!(
            state.face_at(edits),
            Some(state.root()),
            "{start:?}: another face than Edit's"
        );
        assert_eq!(json_of(&landed.op)["heldAt"], json!(kept));

        // Replayed from the sheet the document stores, it lands again.
        let flat = sheet_from(&mut bridge, json_of(&opened.paper), start);
        let replayed = apply(&mut bridge, flat, json_of(&landed.op));
        assert_eq!(
            keys(&bridge, replayed),
            keys(&bridge, landed.state),
            "{start:?}"
        );
    }
}

/// A square whose one valley, down the middle, is folded to 90°, as a FOLD
/// file says it: it lands in 3D (`implementation-plans/fold-3d-folds.md`,
/// Import CP of a pattern with fold angles), a face either side of the
/// crease, no paper stacked.
fn raised_half() -> String {
    json!({
        "file_spec": 1.1,
        "vertices_coords": [[0, 0], [0.5, 0], [1, 0], [1, 1], [0.5, 1], [0, 1]],
        "edges_vertices": [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [1, 4]],
        "edges_assignment": ["B", "B", "B", "B", "B", "B", "V"],
        "edges_foldAngle": [0, 0, 0, 0, 0, 0, 90]
    })
    .to_string()
}

/// The 3D state held at `state`.
fn spatial(bridge: &Bridge, state: u32) -> &SpatialState {
    match bridge.state(state).unwrap_or_else(|e| panic!("{e}")) {
        StateRef::Spatial(state) => state,
        StateRef::Flat(_) => panic!("state {state} is flat"),
    }
}

fn spatial_keys(bridge: &Bridge, state: u32) -> BTreeSet<String> {
    spatial_canonical_keys(spatial(bridge, state))
        .into_iter()
        .collect()
}

/// A pattern that lands in 3D holds a spot picked in Edit as a flat one
/// does: the face under it is the root, kept where the sheet has it, the
/// `spatial` op keeps the point in the sheet frame, and a replay from the
/// sheet the document stores lands the same state. One half held is the
/// middle's own face; the other stands the first half up instead.
#[test]
fn a_pattern_that_lands_in_3d_holds_a_spot_picked_in_edit_and_its_op_replays() {
    let text = raised_half();
    let mut bridge = Bridge::new();
    let (opened, middle) = import(
        &mut bridge,
        &text,
        Target::Empty {
            start_side: StartSide::Front,
            held: None,
        },
    );
    assert!(opened.spatial.is_some(), "it lands in 3D");
    assert!(jump(&middle).spatial);
    assert_eq!(jump(&middle).held_at, None, "no spot, none kept");
    let middle_keys = spatial_keys(&bridge, middle.state);

    let mut roots = BTreeSet::new();
    let mut turned = 0;
    // Either half, as fractions of the border's box.
    for spot in [[0.25, 0.5], [0.75, 0.5]] {
        let mut bridge = Bridge::new();
        let target = Target::Empty {
            start_side: StartSide::Front,
            held: Some(spot),
        };
        let (opened, landed) = import(&mut bridge, &text, target);
        assert!(opened.spatial.is_some(), "{spot:?}: it lands in 3D");
        let op = jump(&landed);
        assert!(op.spatial, "{spot:?}");
        let kept = op
            .held_at
            .unwrap_or_else(|| panic!("{spot:?}: the op keeps the spot"));
        assert_eq!(json_of(&landed.op)["heldAt"], json!(kept));
        let state = spatial(&bridge, landed.state);
        let root = state.parts().root;
        assert_eq!(
            state.face_at(kept),
            Some(root),
            "{spot:?}: the face picked is the root"
        );
        assert_eq!(
            state.pose(root),
            Some(Pose::IDENTITY),
            "{spot:?}: the root stays where the sheet has it"
        );
        roots.insert(root);

        let flat = sheet(&mut bridge, json_of(&opened.paper));
        let replayed = apply(&mut bridge, flat, json_of(&landed.op));
        let landed_keys = spatial_keys(&bridge, landed.state);
        assert_eq!(spatial_keys(&bridge, replayed), landed_keys, "{spot:?}");
        turned += usize::from(landed_keys != middle_keys);
    }
    assert_eq!(roots.len(), 2, "each half held is the root");
    assert_eq!(turned, 1, "one half is the middle's own face");
}
