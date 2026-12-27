//! Import CP, Start from Edit's folded figure, Send to Edit and the FOLD
//! export, natively (`src/io.rs`; plan D10, D16):
//!
//! - the kernel round trip — Send to Edit, then Import CP, gives the same
//!   state, `fs1` keys equal — over the classic sequences and seeded random
//!   states, and the import's own completion offers that order first, since
//!   none of its paper moved;
//! - an Import-CP golden through `.cp` and `.fold`: the same state from
//!   both, its letters where the files draw them, front and back;
//! - the samples that ship with Fold each import to their one order;
//! - opening and picking through the bridge, an empty sequence adopting the
//!   pattern's sheet, the op a pick returns replaying to its state, stored
//!   ops that no longer land refused, a caller's mistakes thrown;
//! - Edit's folded figure, folded by the kernel itself, front and rear, as
//!   the state it was folded from.
//!
//! `tests/io_node.rs` covers the same calls across the wasm boundary.

#![cfg(not(target_arch = "wasm32"))]

use std::collections::BTreeSet;
use std::path::PathBuf;

use oristudio_cp::folding::{
    FoldedFigureModel, FoldedFigureState, FoldedPaperScene, folded_figure_paper_scene_from_segments,
};
use oristudio_cp::geometry::LineSegment;
use oristudio_fold::complete::{CompletionLimits, Completions};
use oristudio_fold::random::Sequence;
use oristudio_fold::{
    CreaseKind, ImportTarget, ImportedPattern, Letter, PlainFold, Sheet, SheetShape, StartSide,
    State, fold_cp_to_model,
};
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::canonical::canonical_keys;
use oristudio_fold_wasm::io::kernel::{cp_json, input_of_cp_json, load};
use oristudio_fold_wasm::io::{
    CpFile, CpFormat, CpJump, CpOrigin, Imports, IoCallError, JumpOp, Landed, Limits, Opened,
    Target, export_fold, import_figure, jump, land, send_to_edit, send_to_edit_text,
};
use oristudio_fold_wasm::wire::{Choices, Op, Outcome, Paper};
use oristudio_geometry::convex;
use serde::Deserialize;
use serde_json::{Value, json};

type Point = [f64; 2];

fn keys(state: &State) -> BTreeSet<String> {
    canonical_keys(state).into_iter().collect()
}

fn json_of(value: &impl serde::Serialize) -> Value {
    serde_json::to_value(value).unwrap_or_else(|e| panic!("{e}"))
}

/// Whether the sheet is a square or a rectangle.
fn rectangular(state: &State) -> bool {
    let outline = state.sheet().outline();
    outline.len() == 4
        && (0..4).all(|i| {
            let [a, b] = [outline[i], outline[(i + 1) % 4]];
            (a[0] - b[0]).abs() < 1e-12 || (a[1] - b[1]).abs() < 1e-12
        })
}

/// The `cpJson` Import CP stores for the file Send to Edit writes of `state`.
fn sent(state: &State) -> String {
    let text = send_to_edit_text(state, None).unwrap_or_else(|e| panic!("{e}"));
    let model = load(CpFormat::Fold, text.as_bytes()).unwrap_or_else(|e| panic!("{e}"));
    cp_json(&model).unwrap_or_else(|e| panic!("{e}"))
}

/// Send to Edit, then the `cp-jump` Import CP stores for it — the sent
/// file and the state's own order — landed after the state itself.
fn round_trip(state: &State) -> State {
    let jump = CpJump {
        cp_json: sent(state),
        order_json: jump::order_json(state).unwrap_or_else(|e| panic!("{e}")),
        origin: CpOrigin::Fold,
        turn_deg: 0.0,
        turned_over: false,
        held_at: None,
        up: None,
        spatial: false,
    };
    land(state, &jump).unwrap_or_else(|e| panic!("{}: {e}", e.code()))
}

/// Import CP's completion of the sent pattern after `state`, its letters as
/// the seeds.
fn completions(state: &State) -> Completions {
    let input = input_of_cp_json(&sent(state)).unwrap_or_else(|e| panic!("{e}"));
    ImportedPattern::new(&input, ImportTarget::After(state))
        .and_then(|pattern| pattern.complete_after(state.into(), &CompletionLimits::default()))
        .unwrap_or_else(|e| panic!("{}: {e}", e.code()))
}

/// A key's numbers, and the key with each of them replaced by `#`.
fn key_numbers(key: &str) -> (String, Vec<i64>) {
    let (mut shape, mut numbers, mut digits) = (String::new(), Vec::new(), String::new());
    for c in key.chars().chain(['\0']) {
        if c.is_ascii_digit() || (c == '-' && digits.is_empty() && !shape.ends_with('#')) {
            digits.push(c);
            continue;
        }
        if !digits.is_empty() {
            match digits.parse() {
                Ok(n) => {
                    numbers.push(n);
                    shape.push('#');
                }
                Err(_) => shape.push_str(&digits),
            }
            digits.clear();
        }
        shape.push(c);
    }
    (shape, numbers)
}

/// Whether two states' keys name the same facts, a number of one allowed to
/// be one unit (1e-9 of the sheet) from the other's. The kernel's frame and
/// back leave the last bit of a coordinate free, and a face's witness — its
/// centroid — multiplies that by its own thinness: now and then one lands on
/// the other side of a unit.
fn same_to_a_unit(a: &BTreeSet<String>, b: &BTreeSet<String>) -> bool {
    let mut theirs: Vec<(String, Vec<i64>)> = b.difference(a).map(|k| key_numbers(k)).collect();
    a.difference(b).count() == theirs.len()
        && a.difference(b).all(|key| {
            let (shape, numbers) = key_numbers(key);
            let Some(k) = theirs.iter().position(|(s, n)| {
                *s == shape
                    && n.len() == numbers.len()
                    && n.iter().zip(&numbers).all(|(x, y)| (x - y).abs() <= 1)
            }) else {
                return false;
            };
            theirs.swap_remove(k);
            true
        })
}

/// The round trip lands the same state, and of the orders the letters allow
/// Import CP's completion lists the state's first. Returns the completion.
fn assert_round_trips(name: &str, state: &State) -> Completions {
    let jumped = round_trip(state);
    assert_eq!(keys(&jumped), keys(state), "{name} step {}", state.step());
    offers_itself(name, state, &jumped)
}

/// [`assert_round_trips`] with the keys' numbers allowed a unit
/// ([`same_to_a_unit`]).
fn assert_round_trips_to_a_unit(name: &str, state: &State) -> Completions {
    let jumped = round_trip(state);
    assert!(
        same_to_a_unit(&keys(&jumped), &keys(state)),
        "{name} step {}: {:?} against {:?}",
        state.step(),
        keys(&jumped).difference(&keys(state)).collect::<Vec<_>>(),
        keys(state).difference(&keys(&jumped)).collect::<Vec<_>>(),
    );
    offers_itself(name, state, &jumped)
}

/// Import CP's completion of `state`'s pattern, which must list the order
/// `jumped` landed first: all of the paper stayed where it was, so its layers
/// did too.
fn offers_itself(name: &str, state: &State, jumped: &State) -> Completions {
    let completions = completions(state);
    // The jump's faces are the completion's: one import of one text.
    assert_eq!(
        completions.choice_of(jumped.order()),
        Some(vec![0; completions.components().len()]),
        "{name} step {}: the state's order is not the first",
        state.step()
    );
    completions
}

// --- The classics, replayed natively -----------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case", tag = "op")]
enum ClassicOp {
    Fold { fold: PlainFold },
    Precrease { fold: PlainFold },
    TurnOver,
}

#[derive(Debug, Deserialize)]
struct Classic {
    name: String,
    sheet: SheetShape,
    start: StartSide,
    steps: Vec<(ClassicOp, Value)>,
}

/// `oristudio-fold`'s classic sequences, each as its path of states.
fn classic_paths() -> Vec<(String, Vec<State>)> {
    let dir =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../oristudio-fold/tests/fixtures/classics");
    let mut files: Vec<PathBuf> = std::fs::read_dir(&dir)
        .unwrap_or_else(|e| panic!("{}: {e}", dir.display()))
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect();
    files.sort();
    let paths: Vec<(String, Vec<State>)> = files
        .iter()
        .map(|file| {
            let text = std::fs::read_to_string(file).unwrap_or_default();
            let classic: Classic = serde_json::from_str(&text).unwrap_or_else(|e| panic!("{e}"));
            let sheet = Sheet::new(&classic.sheet).unwrap_or_else(|e| panic!("{e}"));
            let flat = State::flat(sheet, classic.start).unwrap_or_else(|e| panic!("{e}"));
            let mut path = vec![flat];
            for (op, _) in &classic.steps {
                let state = &path[path.len() - 1];
                let next = match op {
                    ClassicOp::Fold { fold } => state.fold(fold).map(|f| f.state),
                    ClassicOp::Precrease { fold } => state.precrease(fold).map(|f| f.state),
                    ClassicOp::TurnOver => Ok(state.turn_over()),
                }
                .unwrap_or_else(|e| panic!("{}: {e}", classic.name));
                path.push(next);
            }
            (classic.name, path)
        })
        .collect();
    assert!(paths.len() >= 4, "only {} classics", paths.len());
    paths
}

/// The landed states of seeded random sequences on square and rectangular
/// sheets, or on regular polygon sheets.
fn random_states(
    seeds: std::ops::Range<u64>,
    steps: usize,
    max_faces: usize,
    polygons: bool,
) -> Vec<(String, State)> {
    let mut states = Vec::new();
    for seed in seeds {
        let Ok(sequence) = Sequence::new(seed, steps, max_faces) else {
            continue;
        };
        if rectangular(sequence.state()) == polygons {
            continue;
        }
        for step in sequence {
            if let Some(state) = step.state() {
                states.push((format!("seed {seed}"), state.clone()));
            }
        }
    }
    states
}

#[test]
fn send_to_edit_then_import_cp_gives_the_classics_back() {
    let mut states = 0;
    for (name, path) in classic_paths() {
        for state in &path {
            assert_round_trips(&name, state);
            states += 1;
        }
    }
    assert!(states >= 15, "only {states} states");
}

#[test]
fn send_to_edit_then_import_cp_gives_random_states_back() {
    // Turned, rotated by any angle, precreased, up to 64 faces. On
    // 2026-10-08: 364 states, the letters' orders listed in full for all.
    let states = random_states(0x5eed_0000..0x5eed_0040, 12, 64, false);
    let mut listed = 0;
    for (name, state) in &states {
        if assert_round_trips(name, state).count().exact {
            listed += 1;
        }
    }
    eprintln!("{} random states, {listed} listed in full", states.len());
    assert!(states.len() >= 100, "only {} states", states.len());
    assert!(listed * 2 >= states.len(), "{listed} listed in full");
}

#[test]
fn send_to_edit_then_import_cp_gives_random_polygon_states_back() {
    // The same on regular polygon sheets of 3 to 8 sides: Send to Edit
    // writes the pattern in the kernel's frame, and Import CP fits its
    // border back onto the sheet's corners. Every vertex comes back within
    // the last bit, as a rectangle's does; one sliver's witness of these
    // seeds then rounds to the next unit of its key.
    let states = random_states(0x5eed_0000..0x5eed_0040, 12, 64, true);
    let mut listed = 0;
    for (name, state) in &states {
        if assert_round_trips_to_a_unit(name, state).count().exact {
            listed += 1;
        }
    }
    eprintln!(
        "{} random polygon states, {listed} listed in full",
        states.len()
    );
    assert!(states.len() >= 60, "only {} states", states.len());
    assert!(listed * 2 >= states.len(), "{listed} listed in full");
}

#[test]
fn a_cp_json_is_a_fraction_of_the_kernel_models_own_serde() {
    // What `cpJson` saves over storing the kernel's model as its serde
    // writes it, on the larger random states: on 2026-10-08, 210 kB against
    // 1.4 MB.
    let (mut fold, mut serde) = (0, 0);
    for (_, state) in random_states(0x5eed_0000..0x5eed_0040, 12, 64, false) {
        if state.faces().len() < 16 {
            continue;
        }
        let model = load(
            CpFormat::Fold,
            send_to_edit_text(&state, None)
                .unwrap_or_default()
                .as_bytes(),
        )
        .unwrap_or_else(|e| panic!("{e}"));
        fold += cp_json(&model).unwrap_or_default().len();
        serde += serde_json::to_string(&model).unwrap_or_default().len();
    }
    eprintln!("cpJson {fold} B, the model's serde {serde} B");
    assert!(fold > 0 && fold * 4 < serde, "{fold} against {serde}");
}

// --- The golden: one pattern through `.cp` and `.fold` -----------------------

/// tan 22.5°: where the kite's valleys from the lower-left corner meet the
/// right and top edges.
fn t() -> f64 {
    22.5f64.to_radians().tan()
}

/// The kite base without its diagonal precrease, as Oriedita writes a `.cp`:
/// on its default paper (±200, y down, so the lower-left corner is
/// (−200, 200)); `1` border, `3` valley.
fn kite_cp() -> String {
    let t = t();
    [
        "1 -200 -200 200 -200".to_string(),
        "1 200 -200 200 200".to_string(),
        "1 200 200 -200 200".to_string(),
        "1 -200 200 -200 -200".to_string(),
        format!("3 -200 200 200 {}", 200.0 - 400.0 * t),
        format!("3 -200 200 {} -200", -200.0 + 400.0 * t),
    ]
    .join("\n")
}

/// The same kite as a FOLD file on the unit square, y down as Edit reads
/// FOLD, its edges in another order.
fn kite_fold() -> String {
    let t = t();
    json!({
        "file_spec": 1.1,
        "vertices_coords": [[0, 0], [1, 0], [1, 1], [0, 1], [1, 1.0 - t], [t, 0]],
        "edges_vertices": [[3, 4], [1, 4], [4, 2], [2, 3], [3, 0], [3, 5], [5, 1], [0, 5]],
        "edges_assignment": ["V", "B", "B", "B", "B", "V", "B", "B"]
    })
    .to_string()
}

/// An import into an empty sequence through the bridge, its first order
/// picked.
fn import_empty(format: CpFormat, text: &str, start: StartSide) -> (Bridge, Landed, Opened) {
    import_file(CpFile::of(format), text, start)
}

/// [`import_empty`] of a file described in full.
fn import_file(file: CpFile, text: &str, start: StartSide) -> (Bridge, Landed, Opened) {
    let format = file.format;
    let mut bridge = Bridge::new();
    let mut imports = Imports::new();
    let opened = match imports.open(
        &bridge,
        file,
        text.as_bytes(),
        Target::Empty {
            start_side: start,
            held: None,
        },
        &Limits::default(),
    ) {
        Ok(Outcome::Ok(opened)) => opened,
        other => panic!("{format:?}: {other:?}"),
    };
    let choice = vec![0; opened.components.len()];
    let landed = match imports.pick(&mut bridge, opened.import, &choice) {
        Ok(Outcome::Ok(landed)) => landed,
        other => panic!("{format:?} pick: {other:?}"),
    };
    (bridge, landed, opened)
}

#[test]
fn an_import_reads_the_same_pattern_from_cp_and_fold_with_its_letters_and_sides() {
    let t = t();
    for start in [StartSide::Front, StartSide::Back] {
        let (cp_bridge, cp, opened) = import_empty(CpFormat::Cp, &kite_cp(), start);
        let (fold_bridge, fold, _) = import_empty(CpFormat::Fold, &kite_fold(), start);
        assert_eq!(json_of(&opened.paper), json!({ "kind": "square" }));
        assert_eq!((opened.count.orders, opened.count.exact), (1, true));
        assert_eq!((opened.summary.faces, opened.summary.valleys), (3, 2));

        let state = cp_bridge
            .flat_state(cp.state)
            .unwrap_or_else(|e| panic!("{e}"));
        let from_fold = fold_bridge
            .flat_state(fold.state)
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(keys(state), keys(from_fold), "{start:?}");
        assert_eq!(state.view().flipped, start == StartSide::Back);

        // The valleys where the files draw them, from the lower-left corner:
        // the picture as drawn. A mirrored import would find no crease here.
        for mid in [[0.5, t / 2.0], [t / 2.0, 0.5]] {
            let crease = state
                .crease_at(mid)
                .unwrap_or_else(|| panic!("no crease at {mid:?}"));
            assert_eq!(crease.kind, CreaseKind::Folded(Letter::Valley), "{mid:?}");
        }
        // A valley, seen from the pattern's front, folds the flaps toward
        // that viewer: each lies on the kite showing its back.
        let face = |p: Point| state.face_at(p).unwrap_or_else(|| panic!("{p:?}"));
        let kite = face([0.5, 0.5]);
        assert_eq!(state.front_up(kite), Some(true), "the root keeps the front");
        for flap in [face([0.9, 0.1]), face([0.1, 0.9])] {
            assert_eq!(state.front_up(flap), Some(false));
            assert_eq!(state.above(flap, kite), Some(true));
        }
    }
}

// --- The samples -------------------------------------------------------------

fn samples() -> Vec<(String, String)> {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/fold-samples");
    let mut files: Vec<PathBuf> = std::fs::read_dir(&dir)
        .unwrap_or_else(|e| panic!("{}: {e}", dir.display()))
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "fold"))
        .collect();
    files.sort();
    files
        .iter()
        .map(|f| {
            let name = f
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default();
            (name, std::fs::read_to_string(f).unwrap_or_default())
        })
        .collect()
}

#[test]
fn every_sample_imports_to_its_one_order() {
    let samples = samples();
    let names: Vec<&str> = samples.iter().map(|(n, _)| n.as_str()).collect();
    assert_eq!(
        names,
        ["pleat-in-eighths", "preliminary-base", "waterbomb-base"]
    );
    for (name, text) in &samples {
        let fold: Value = serde_json::from_str(text).unwrap_or_else(|e| panic!("{name}: {e}"));
        for key in [
            "file_title",
            "file_author",
            "file_creator",
            "file_description",
        ] {
            assert!(fold[key].is_string(), "{name}: no {key}");
        }
        let sample = CpFile {
            format: CpFormat::Fold,
            sample: true,
        };
        let (bridge, landed, opened) = import_file(sample, text, StartSide::Front);
        let JumpOp::CpJump(op) = &landed.op else {
            panic!("an import lands a cp-jump")
        };
        assert_eq!(op.origin, CpOrigin::Sample, "{name}");
        // Their letters decide one order (the spike's bases have 18 without).
        assert_eq!(
            (opened.count.orders, opened.count.exact),
            (1, true),
            "{name}"
        );
        assert_eq!(opened.summary.unknown_letters, 0, "{name}");
        assert_eq!(
            json_of(&opened.paper),
            json!({ "kind": "square" }),
            "{name}"
        );
        let state = bridge
            .flat_state(landed.state)
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(state.faces().len(), 8, "{name}");
        let flats = state
            .creases()
            .iter()
            .filter(|c| matches!(c.kind, CreaseKind::Flat(_)))
            .count();
        let precreases = if name == "pleat-in-eighths" { 0 } else { 2 };
        assert_eq!(flats, precreases, "{name}: the precreases");
    }
}

/// An import's step summary is the pattern it brings — its letters, no diff,
/// no layers — and needs no parent: a pick into an empty sequence lands it
/// after a sheet it has already let go, and one after a state outlives that
/// state.
#[test]
fn an_import_summarises_as_its_pattern_without_its_parent() {
    let expect_pattern = |bridge: &Bridge, state: u32, name: &str| {
        let summarised = match bridge.step_summary(state) {
            Ok(Outcome::Ok(summarised)) => json_of(&summarised),
            other => panic!("{name}: {other:?}"),
        };
        let held = bridge.flat_state(state).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(
            summarised["summary"],
            json!({
                "counts": json_of(&held.crease_counts()),
                "diff": { "added": [], "reversed": [], "unfolded": [], "refolded": [] },
                "layers": null,
            }),
            "{name}"
        );
        assert!(
            summarised["summary"]["counts"]["valley"].as_u64() > Some(0),
            "{name}: its own creases"
        );
        let acted = match bridge.step_action(state) {
            Ok(Outcome::Ok(acted)) => json_of(&acted),
            other => panic!("{name}: {other:?}"),
        };
        assert_eq!(acted["action"], Value::Null, "{name}");
    };

    for (name, text) in samples() {
        let sample = CpFile {
            format: CpFormat::Fold,
            sample: true,
        };
        let (bridge, landed, _) = import_file(sample, &text, StartSide::Front);
        // The sheet the pick landed it after is gone already.
        assert_eq!(bridge.len(), 1, "{name}");
        expect_pattern(&bridge, landed.state, &name);
    }

    let mut bridge = Bridge::new();
    let flat = square(&mut bridge);
    let mut imports = Imports::new();
    let Ok(Outcome::Ok(opened)) = imports.open(
        &bridge,
        CpFile::of(CpFormat::Fold),
        kite_fold().as_bytes(),
        Target::After {
            state: flat,
            up: None,
            held: None,
        },
        &Limits::default(),
    ) else {
        panic!("open");
    };
    let choice = vec![0; opened.components.len()];
    let Ok(Outcome::Ok(picked)) = imports.pick(&mut bridge, opened.import, &choice) else {
        panic!("pick");
    };
    assert!(bridge.release(flat));
    expect_pattern(&bridge, picked.state, "kite after a released sheet");
}

// --- Opening and picking through the bridge ----------------------------------

fn paper(value: Value) -> Paper {
    serde_json::from_value(value).unwrap_or_else(|e| panic!("paper: {e}"))
}

fn sheet(bridge: &mut Bridge, value: Value) -> u32 {
    match bridge.sheet(&paper(value)) {
        Outcome::Ok(made) => made.state,
        Outcome::Refused(r) => panic!("{:?}", r.refusal),
    }
}

fn square(bridge: &mut Bridge) -> u32 {
    sheet(bridge, json!({ "shape": { "kind": "square" } }))
}

fn apply(bridge: &mut Bridge, state: u32, op: Value) -> Outcome<u32> {
    let op: Op = serde_json::from_value(op).unwrap_or_else(|e| panic!("op: {e}"));
    match bridge.apply(state, &op, &Choices::default()) {
        Ok(Outcome::Ok(applied)) => Outcome::Ok(applied.state),
        Ok(Outcome::Refused(r)) => Outcome::Refused(r),
        Err(e) => panic!("{e}"),
    }
}

fn landed(outcome: Outcome<u32>) -> u32 {
    match outcome {
        Outcome::Ok(state) => state,
        Outcome::Refused(r) => panic!("refused: {}", json_of(&r.refusal)),
    }
}

fn refusal(outcome: Outcome<u32>) -> Value {
    match outcome {
        Outcome::Refused(r) => json_of(&r.refusal),
        Outcome::Ok(state) => panic!("landed {state}"),
    }
}

fn held_keys(bridge: &Bridge, state: u32) -> BTreeSet<String> {
    keys(bridge.flat_state(state).unwrap_or_else(|e| panic!("{e}")))
}

/// The book fold, then the half folded again: four layers.
fn four_layers(bridge: &mut Bridge) -> u32 {
    let sheet = square(bridge);
    let book = landed(apply(
        bridge,
        sheet,
        json!({
            "kind": "valley",
            "line": { "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] },
            "moving": [0.75, 0.5], "seed": { "scope": "all" }
        }),
    ));
    landed(apply(
        bridge,
        book,
        json!({
            "kind": "mountain",
            "line": { "via": "free", "through": [[0.0, 0.5], [0.5, 0.5]] },
            "moving": [0.25, 0.75], "seed": { "scope": "all" }
        }),
    ))
}

/// Every choice of a completion's components, in odometer order.
fn every_choice(sizes: &[usize]) -> Vec<Vec<usize>> {
    let mut out = vec![Vec::new()];
    for &n in sizes {
        out = out
            .into_iter()
            .flat_map(|prefix| {
                (0..n).map(move |k| {
                    let mut c = prefix.clone();
                    c.push(k);
                    c
                })
            })
            .collect();
    }
    out
}

/// `state` sent to Edit and the file opened after it, within `limits`.
fn opened_after(bridge: &Bridge, imports: &mut Imports, state: u32, limits: &Limits) -> Opened {
    let text = send_to_edit(bridge, state, None)
        .map(|sent| sent.text)
        .unwrap_or_default();
    let target = Target::After {
        state,
        up: None,
        held: None,
    };
    let file = CpFile::of(CpFormat::Fold);
    match imports.open(bridge, file, text.as_bytes(), target, limits) {
        Ok(Outcome::Ok(opened)) => opened,
        other => panic!("{other:?}"),
    }
}

/// The step the order `choice` picks of an import lands.
fn picked(bridge: &mut Bridge, imports: &Imports, import: u32, choice: &[usize]) -> Landed {
    match imports.pick(bridge, import, choice) {
        Ok(Outcome::Ok(picked)) => picked,
        other => panic!("pick {choice:?}: {other:?}"),
    }
}

/// Send `state` to Edit and open the file after it: every order the
/// letters allow, each picked and landed as a step, only the first of them
/// the state that was sent, and each op landing its state again from the
/// parent. Returns the import and the components' sizes.
fn assert_offers_itself(
    bridge: &mut Bridge,
    imports: &mut Imports,
    state: u32,
) -> (u32, Vec<usize>) {
    let opened = opened_after(bridge, imports, state, &Limits::default());
    assert_eq!(
        opened.paper, None,
        "after a state the sheet is the sequence's"
    );
    let sizes: Vec<usize> = opened.components.iter().map(|c| c.orders).collect();
    let want = held_keys(bridge, state);
    let step = bridge.summary(state).map(|s| s.step).unwrap_or_default();
    let choices = every_choice(&sizes);
    assert!(opened.count.exact);
    assert_eq!(choices.len() as u64, opened.count.orders);
    let mut same = Vec::new();
    for choice in &choices {
        let picked = picked(bridge, imports, opened.import, choice);
        let JumpOp::CpJump(op) = &picked.op else {
            panic!("an import lands a cp-jump")
        };
        assert_eq!(op.origin, CpOrigin::Fold);
        assert_eq!(
            picked.summary.step,
            step + 1,
            "the jump is a step after its parent"
        );
        let picked_keys = held_keys(bridge, picked.state);
        same.push(picked_keys == want);
        let replayed = landed(apply(bridge, state, json_of(&picked.op)));
        assert_eq!(held_keys(bridge, replayed), picked_keys);
    }
    assert!(same[0], "{choices:?}: {same:?}");
    assert_eq!(same.iter().filter(|&&same| same).count(), 1, "{same:?}");
    (opened.import, sizes)
}

#[test]
fn opening_after_a_state_offers_its_order_and_a_pick_lands_it() {
    let mut bridge = Bridge::new();
    let mut imports = Imports::new();
    let state = four_layers(&mut bridge);
    let sent = send_to_edit(&bridge, state, Some("Four layers")).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(sent.folded, None, "a flat state sends its pattern alone");
    let text = sent.text;
    assert!(text.contains("\"Four layers\""), "the title: {text}");
    // The four layers' letters decide their order.
    let (import, sizes) = assert_offers_itself(&mut bridge, &mut imports, state);
    assert!(sizes.is_empty());
    assert_eq!(imports.len(), 1);

    // A state whose letters leave a choice: the first such seeded one.
    let (name, several) = random_states(0xf16_0000..0xf16_0030, 6, 24, false)
        .into_iter()
        .find(|(_, s)| {
            let count = completions(s).count();
            count.exact && (3..=24).contains(&count.orders)
        })
        .unwrap_or_else(|| panic!("no state leaves a choice"));
    let held = hold(&mut bridge, &several);
    let (orders, sizes) = assert_offers_itself(&mut bridge, &mut imports, held);
    assert!(sizes.iter().product::<usize>() >= 3, "{name}: {sizes:?}");
    // Each of them, landed and sent, comes back first too, cut short to one
    // order, and searched on from there.
    let one = Limits {
        per_component: Some(1),
        ..Limits::default()
    };
    for choice in every_choice(&sizes) {
        let state = picked(&mut bridge, &imports, orders, &choice).state;
        let opened = opened_after(&bridge, &mut imports, state, &one);
        assert!(!opened.count.exact);
        let first = vec![0; opened.components.len()];
        let searched = match imports.search(opened.import, &first, &Limits::default()) {
            Ok(Outcome::Ok(searched)) => searched,
            other => panic!("{other:?}"),
        };
        assert_eq!(searched.choice, first);
        assert_eq!(
            searched.opened.count.orders as usize,
            sizes.iter().product::<usize>()
        );
        let first = picked(&mut bridge, &imports, opened.import, &first).state;
        assert_eq!(held_keys(&bridge, first), held_keys(&bridge, state));
        assert!(imports.release(opened.import));
    }

    // A caller's mistakes are thrown: a choice that names no order, an
    // import or a state that is not held.
    let code = |error: Option<IoCallError>| error.map(|e| e.code());
    assert_eq!(
        code(imports.pick(&mut bridge, import, &[0]).err()),
        Some("invalid_input")
    );
    assert_eq!(
        code(imports.pick(&mut bridge, import + 2, &[]).err()),
        Some("unknown_import")
    );
    let unknown = imports.open(
        &bridge,
        CpFile::of(CpFormat::Fold),
        text.as_bytes(),
        Target::After {
            state: 999,
            up: None,
            held: None,
        },
        &Limits::default(),
    );
    assert_eq!(code(unknown.err()), Some("unknown_state"));
    assert_eq!(imports.len(), 2);
    assert!(imports.release(import));
    assert!(!imports.release(import));
    imports.clear();
    assert!(imports.is_empty());
}

#[test]
fn an_empty_sequence_adopts_the_patterns_sheet_and_the_pick_replays_from_it() {
    // A 2 : 1 rectangle with a valley across its middle.
    let fold = json!({
        "vertices_coords": [[0, 0], [2, 0], [2, 1], [0, 1], [1, 0], [1, 1]],
        "edges_vertices": [[0, 4], [4, 1], [1, 2], [2, 5], [5, 3], [3, 0], [4, 5]],
        "edges_assignment": ["B", "B", "B", "B", "B", "B", "V"]
    })
    .to_string();
    let (mut bridge, picked, opened) = import_empty(CpFormat::Fold, &fold, StartSide::Back);
    let adopted = json_of(&opened.paper);
    assert_eq!(
        adopted,
        json!({ "kind": "rectangle", "aspect": [1.0, 0.5] })
    );
    assert_eq!(picked.summary.step, 1);
    assert!(picked.summary.view.flipped);
    assert_eq!(
        bridge.len(),
        1,
        "the sheet the step was landed from is released"
    );

    // The document stores the adopted paper, and a replay lands the step
    // from its flat sheet.
    let flat = sheet(
        &mut bridge,
        json!({ "shape": adopted, "startSide": "back" }),
    );
    let replayed = landed(apply(&mut bridge, flat, json_of(&picked.op)));
    assert_eq!(
        held_keys(&bridge, replayed),
        held_keys(&bridge, picked.state)
    );

    // After a square sheet the same op no longer fits: the step is broken.
    let other = sheet(
        &mut bridge,
        json!({ "shape": { "kind": "square" }, "startSide": "back" }),
    );
    let broken = refusal(apply(&mut bridge, other, json_of(&picked.op)));
    assert_eq!(broken["code"], "import_shape_mismatch", "{broken}");
}

#[test]
fn an_empty_sequence_adopts_a_polygon_and_a_polygon_sequence_takes_it_turned() {
    // A regular hexagon, flat top and bottom, 2 across, with a valley from
    // its left corner to its right: the polygon as Import starting sheet
    // reads it.
    let h = 3f64.sqrt() / 2.0;
    let fold = json!({
        "vertices_coords": [[0, h], [0.5, 0], [1.5, 0], [2, h], [1.5, 2.0 * h], [0.5, 2.0 * h]],
        "edges_vertices": [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 3]],
        "edges_assignment": ["B", "B", "B", "B", "B", "B", "V"]
    })
    .to_string();
    let (mut bridge, picked, opened) = import_empty(CpFormat::Fold, &fold, StartSide::Front);
    let found = match oristudio_fold_wasm::io::starting_sheet(
        CpFile::of(CpFormat::Fold),
        fold.as_bytes(),
    ) {
        Outcome::Ok(found) => found.sheet,
        other => panic!("{other:?}"),
    };
    let SheetShape::Polygon { points } = found else {
        panic!("a hexagon is a polygon sheet");
    };
    let adopted = json_of(&opened.paper);
    assert_eq!(adopted, json!({ "kind": "polygon", "points": points }));
    assert_eq!(picked.summary.faces, 2);

    // The document stores the adopted paper, and a replay lands the step
    // from its flat sheet.
    let flat = sheet(
        &mut bridge,
        json!({ "shape": adopted, "startSide": "front" }),
    );
    let replayed = landed(apply(&mut bridge, flat, json_of(&picked.op)));
    assert_eq!(
        held_keys(&bridge, replayed),
        held_keys(&bridge, picked.state)
    );

    // The app's regular hexagon stands on a corner: the pattern goes onto
    // it turned 30°, its valley still from corner to corner.
    let regular = Sheet::regular(6).unwrap_or_else(|e| panic!("{e}"));
    let hexagon = sheet(
        &mut bridge,
        json!({ "shape": { "kind": "polygon", "points": regular.outline() } }),
    );
    let mut imports = Imports::new();
    let opened = match imports.open(
        &bridge,
        CpFile::of(CpFormat::Fold),
        fold.as_bytes(),
        Target::After {
            state: hexagon,
            up: None,
            held: None,
        },
        &Limits::default(),
    ) {
        Ok(Outcome::Ok(opened)) => opened,
        other => panic!("{other:?}"),
    };
    assert_eq!(opened.paper, None);
    assert_eq!(opened.summary.faces, 2);
    let choice = vec![0; opened.components.len()];
    let landed = match imports.pick(&mut bridge, opened.import, &choice) {
        Ok(Outcome::Ok(landed)) => landed,
        other => panic!("{other:?}"),
    };
    let state = bridge
        .flat_state(landed.state)
        .unwrap_or_else(|e| panic!("{e}"));
    let valley: Vec<[Point; 2]> = state
        .creases()
        .iter()
        .filter(|c| c.kind == CreaseKind::Folded(Letter::Valley))
        .map(|c| c.vertices.map(|v| state.vertices()[v.0 as usize]))
        .collect();
    assert_eq!(valley.len(), 1);
    for end in valley[0] {
        assert!(
            regular.outline().contains(&end),
            "{end:?} is no corner of the sheet"
        );
    }
}

/// A square creased with a plus, neither crease's letter known: an import
/// whose order needs a search.
fn plus_unknown() -> String {
    json!({
        "vertices_coords": [[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5], [0.5, 0.5]],
        "edges_vertices": [[0, 4], [4, 1], [1, 5], [5, 2], [2, 6], [6, 3], [3, 7], [7, 0],
            [4, 8], [8, 6], [7, 8], [8, 5]],
        "edges_assignment": ["B", "B", "B", "B", "B", "B", "B", "B", "U", "U", "U", "U"]
    })
    .to_string()
}

#[test]
fn imports_that_cannot_land_are_refusals_with_import_codes() {
    let mut bridge = Bridge::new();
    let mut imports = Imports::new();
    let flat = square(&mut bridge);
    let after = Target::After {
        state: flat,
        up: None,
        held: None,
    };
    let limits = Limits::default();
    let refused =
        |imports: &mut Imports, format, text: &[u8], target, limits: &Limits| match imports.open(
            &bridge,
            CpFile::of(format),
            text,
            target,
            limits,
        ) {
            Ok(Outcome::Refused(r)) => json_of(&r.refusal),
            other => panic!("{other:?}"),
        };

    // Unreadable, a folded form, no border.
    assert_eq!(
        refused(&mut imports, CpFormat::Cp, b"1 2 3", after, &limits),
        json!({ "code": "import_unreadable", "format": "cp" })
    );
    let folded = json!({
        "frame_classes": ["foldedForm"],
        "vertices_coords": [[0, 0], [1, 0]], "edges_vertices": [[0, 1]]
    })
    .to_string();
    let code = refused(
        &mut imports,
        CpFormat::Fold,
        folded.as_bytes(),
        after,
        &limits,
    );
    assert_eq!(code, json!({ "code": "import_folded_form" }));
    let code = refused(&mut imports, CpFormat::Cp, b"2 0 0 1 1", after, &limits);
    assert_eq!(code["code"], "import_no_border");

    // A rectangle after a square sheet; anything after a polygon sheet.
    let rectangle = b"1 0 0 2 0\n1 2 0 2 1\n1 2 1 0 1\n1 0 1 0 0\n";
    let code = refused(&mut imports, CpFormat::Cp, rectangle, after, &limits);
    assert_eq!(code["code"], "import_shape_mismatch");
    let hexagon = sheet(
        &mut bridge,
        json!({ "shape": { "kind": "polygon", "points": [
            [0.5, 0.0], [1.0, 0.25], [1.0, 0.75], [0.5, 1.0], [0.0, 0.75], [0.0, 0.25]
        ] } }),
    );
    let mut refused = |format, text: &[u8], target, limits: &Limits| match imports.open(
        &bridge,
        CpFile::of(format),
        text,
        target,
        limits,
    ) {
        Ok(Outcome::Refused(r)) => json_of(&r.refusal),
        other => panic!("{other:?}"),
    };
    let code = refused(
        CpFormat::Cp,
        rectangle,
        Target::After {
            state: hexagon,
            up: None,
            held: None,
        },
        &limits,
    );
    assert_eq!(code["code"], "import_shape_mismatch");
    assert_eq!(code["expected_corners"].as_array().map(Vec::len), Some(6));
    assert_eq!(code["found_corners"].as_array().map(Vec::len), Some(4));
    // A border that bends inward is no sheet at all.
    let ell = b"1 0 0 2 0\n1 2 0 2 1\n1 2 1 1 1\n1 1 1 1 2\n1 1 2 0 2\n1 0 2 0 0\n";
    let code = refused(
        CpFormat::Cp,
        ell,
        Target::After {
            state: hexagon,
            up: None,
            held: None,
        },
        &limits,
    );
    assert_eq!(code["code"], "import_shape_unsupported");
    assert_eq!(code["which"]["source"], "pattern");

    // A search that needs more than its budget.
    let tight = Limits {
        per_component: None,
        max_nodes: Some(0),
    };
    let code = refused(CpFormat::Fold, plus_unknown().as_bytes(), after, &tight);
    assert_eq!(code["code"], "import_budget_exceeded", "{code}");
    assert!(imports.is_empty(), "no refusal holds an import");

    // Within the budget the same pattern lists every order.
    let Ok(Outcome::Ok(opened)) = imports.open(
        &bridge,
        CpFile::of(CpFormat::Fold),
        plus_unknown().as_bytes(),
        after,
        &limits,
    ) else {
        panic!("open");
    };
    assert_eq!(opened.summary.unknown_letters, 4);
    assert!(opened.count.exact && opened.count.orders > 1, "{opened:?}");
}

#[test]
fn a_stored_import_whose_witnesses_no_longer_resolve_is_broken() {
    let mut bridge = Bridge::new();
    let flat = square(&mut bridge);
    let mut imports = Imports::new();
    let Ok(Outcome::Ok(opened)) = imports.open(
        &bridge,
        CpFile::of(CpFormat::Fold),
        plus_unknown().as_bytes(),
        Target::After {
            state: flat,
            up: None,
            held: None,
        },
        &Limits::default(),
    ) else {
        panic!("open");
    };
    let choice = vec![0; opened.components.len()];
    let Ok(Outcome::Ok(picked)) = imports.pick(&mut bridge, opened.import, &choice) else {
        panic!("pick");
    };
    let JumpOp::CpJump(stored) = picked.op else {
        panic!("an import lands a cp-jump")
    };
    let op = |cp_json: &str, order_json: &str| json!({ "kind": "cp-jump", "cpJson": cp_json, "orderJson": order_json, "origin": "fold" });
    landed(apply(
        &mut bridge,
        flat,
        op(&stored.cp_json, &stored.order_json),
    ));

    // Two witnesses in one face; one off the paper.
    let mut order: Value = serde_json::from_str(&stored.order_json).unwrap_or_default();
    order["faces"][1] = order["faces"][0].clone();
    let broken = refusal(apply(
        &mut bridge,
        flat,
        op(&stored.cp_json, &order.to_string()),
    ));
    assert_eq!(broken["code"], "import_order_broken");
    assert_eq!(broken["broken"]["broken"], "witness");
    assert_eq!(broken["broken"]["witness"]["cause"], "shared_face");
    order["faces"][1] = json!([3.0, 3.0]);
    let broken = refusal(apply(
        &mut bridge,
        flat,
        op(&stored.cp_json, &order.to_string()),
    ));
    assert_eq!(broken["broken"]["witness"]["cause"], "no_face");
    // No stored pairs: the unknown letters leave the order open.
    let open = json!({ "faces": [], "orders": [] }).to_string();
    let broken = refusal(apply(&mut bridge, flat, op(&stored.cp_json, &open)));
    assert_eq!(broken["broken"]["broken"], "not_unique", "{broken}");
    // Text that no longer reads.
    let unreadable = refusal(apply(&mut bridge, flat, op("[1, 2", &stored.order_json)));
    assert_eq!(
        unreadable,
        json!({ "code": "import_stored_unreadable", "field": "cp_json" })
    );
    // A jump moves no paper to analyse.
    let jump: Op = serde_json::from_value(op(&stored.cp_json, &stored.order_json))
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        bridge
            .analyse(flat, &jump, &Choices::default())
            .err()
            .map(|e| e.code()),
        Some("invalid_input")
    );
}

// --- Edit's folded figure ----------------------------------------------------

/// Edit's folded figure of `state`'s crease pattern: folded by the kernel
/// from the folding colours as Edit folds them, starting at face 1, its
/// paper scene from `pass`.
fn edit_figure(state: &State, pass: FoldedFigureState) -> Option<FoldedPaperScene> {
    let folding: Vec<LineSegment> = fold_cp_to_model(state)
        .line_segments
        .into_iter()
        .filter(|s| s.color.is_folding_line())
        .collect();
    let model = FoldedFigureModel {
        state: pass,
        ..FoldedFigureModel::default()
    };
    folded_figure_paper_scene_from_segments(&folding, &[], 1, &model)
        .unwrap_or_else(|e| panic!("{e:?}"))
}

/// `state`'s crease pattern and order held in `bridge` as a sequence's
/// step: its sheet, then the `cp-jump` Send to Edit and Import CP make.
fn hold(bridge: &mut Bridge, state: &State) -> u32 {
    let [x0, y0, x1, y1] = convex::bounding_box(state.sheet().outline());
    let (w, h) = (x1 - x0, y1 - y0);
    let shape = if (w - h).abs() < 1e-12 {
        json!({ "kind": "square" })
    } else {
        json!({ "kind": "rectangle", "aspect": [w, h] })
    };
    let flat = sheet(bridge, json!({ "shape": shape }));
    let op = json!({
        "kind": "cp-jump",
        "cpJson": sent(state),
        "orderJson": jump::order_json(state).unwrap_or_default(),
        "origin": "fold"
    });
    landed(apply(bridge, flat, op))
}

/// The crease keys: every crease where it is, with its letter.
fn creases(keys: &BTreeSet<String>) -> BTreeSet<&String> {
    keys.iter().filter(|k| k.starts_with("c:")).collect()
}

#[test]
fn edits_folded_figure_imports_as_the_state_it_was_folded_from() {
    // States without a precrease (Edit folds only the folding colours, so a
    // precrease would join faces) on square and rectangular sheets: the
    // classics' and seeded random ones. Each is held as a step, and Edit's
    // figure of its crease pattern imported after it, from the front pass
    // and the rear: the same state either way, with the same letters, and
    // the held state itself whenever the letters leave one order. On
    // 2026-10-08: 114 figures, 86 of them with one order.
    let mut candidates: Vec<(String, State)> = classic_paths()
        .into_iter()
        .flat_map(|(name, path)| path.into_iter().map(move |s| (name.clone(), s)))
        .collect();
    candidates.extend(random_states(0xf16_0000..0xf16_0030, 6, 24, false));
    let (mut figures, mut identical) = (0, 0);
    for (name, state) in candidates {
        let precreased = state
            .creases()
            .iter()
            .any(|c| matches!(c.kind, CreaseKind::Flat(_)));
        if precreased || !rectangular(&state) || state.faces().len() < 2 {
            continue;
        }
        let mut bridge = Bridge::new();
        let parent = hold(&mut bridge, &state);
        let want = held_keys(&bridge, parent);
        let unique = completions(&state).is_unique();
        let mut passes = Vec::new();
        for pass in [FoldedFigureState::Front0, FoldedFigureState::Back1] {
            let scene =
                edit_figure(&state, pass).unwrap_or_else(|| panic!("{name}: Edit finds no figure"));
            let target = Target::After {
                state: parent,
                up: None,
                held: None,
            };
            let landed = match import_figure(&mut bridge, &scene, target, &Limits::default()) {
                Ok(Outcome::Ok(landed)) => landed,
                other => panic!("{name} {pass:?}: {other:?}"),
            };
            let JumpOp::CpJump(op) = &landed.op else {
                panic!("an import lands a cp-jump")
            };
            assert_eq!(op.origin, CpOrigin::EditFoldedFigure);
            let got = held_keys(&bridge, landed.state);
            assert_eq!(
                creases(&got),
                creases(&want),
                "{name} {pass:?}: the letters"
            );
            if unique {
                assert_eq!(got, want, "{name} {pass:?}");
            }
            passes.push(got);
        }
        assert_eq!(passes[0], passes[1], "{name}: the passes agree");
        figures += 1;
        identical += usize::from(unique);
    }
    eprintln!("{figures} figures, {identical} with one order");
    assert!(figures >= 15, "only {figures} figures");
    assert!(identical >= 5, "only {identical} with one order");
}

// --- Export -------------------------------------------------------------------

#[test]
fn a_path_exports_as_one_fold_file_with_a_frame_per_state() {
    let mut bridge = Bridge::new();
    let flat = square(&mut bridge);
    let state = four_layers(&mut bridge);
    let Ok(Outcome::Ok(exported)) = export_fold(&bridge, &[flat, state], Some("Two steps")) else {
        panic!("export");
    };
    let fold: Value = serde_json::from_str(&exported.text).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(fold["file_title"], "Two steps");
    assert_eq!(fold["file_frames"].as_array().map(Vec::len), Some(2));
    // The root is the last state's crease pattern, which Edit opens.
    let root = load(CpFormat::Fold, exported.text.as_bytes()).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        root.line_segments.len(),
        fold_cp_to_model(bridge.flat_state(state).unwrap_or_else(|e| panic!("{e}")))
            .line_segments
            .len()
    );

    let code = |error: Option<IoCallError>| error.map(|e| e.code());
    assert_eq!(
        code(export_fold(&bridge, &[], None).err()),
        Some("invalid_input")
    );
    assert_eq!(
        code(export_fold(&bridge, &[flat, 77], None).err()),
        Some("unknown_state")
    );
    assert_eq!(
        code(send_to_edit(&bridge, 77, None).err()),
        Some("unknown_state")
    );
}

/// A FOLD file of `corners` as its border, and `creases` (a, b, assignment) besides.
fn fold_file(corners: &[Point], creases: &[(Point, Point, &str)]) -> Vec<u8> {
    let mut vertices: Vec<Point> = corners.to_vec();
    let mut edges: Vec<[usize; 2]> = (0..corners.len())
        .map(|i| [i, (i + 1) % corners.len()])
        .collect();
    let mut assignments: Vec<&str> = vec!["B"; corners.len()];
    for &(a, b, assignment) in creases {
        vertices.push(a);
        vertices.push(b);
        edges.push([vertices.len() - 2, vertices.len() - 1]);
        assignments.push(assignment);
    }
    json!({
        "file_spec": 1.1,
        "frame_classes": ["creasePattern"],
        "vertices_coords": vertices,
        "edges_vertices": edges,
        "edges_assignment": assignments,
    })
    .to_string()
    .into_bytes()
}

#[test]
fn import_sheet_gives_the_border_whatever_the_creases() {
    let fold = CpFile::of(CpFormat::Fold);
    let sheet = |bytes: &[u8]| json_of(&oristudio_fold_wasm::io::starting_sheet(fold, bytes));
    // A square with a crease no fold could make: the sheet all the same.
    let square = fold_file(
        &[[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
        &[([0.2, 0.2], [0.3, 0.9], "M")],
    );
    assert_eq!(
        sheet(&square),
        json!({ "status": "ok", "sheet": { "shape": "square" } })
    );
    // A hexagon: a polygon, counter-clockwise in the unit frame.
    let h = 3f64.sqrt() / 2.0;
    let hexagon = fold_file(
        &[
            [-1.0, 0.0],
            [-0.5, -h],
            [0.5, -h],
            [1.0, 0.0],
            [0.5, h],
            [-0.5, h],
        ],
        &[],
    );
    let found = sheet(&hexagon);
    assert_eq!(found["status"], "ok");
    assert_eq!(found["sheet"]["shape"], "polygon");
    let points: Vec<Point> =
        serde_json::from_value(found["sheet"]["points"].clone()).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(points.len(), 6);
    assert!(convex::signed_area(&points) > 0.0);
    // An L is no sheet the engine folds; a file that does not read is no pattern.
    let ell = fold_file(
        &[
            [0.0, 0.0],
            [2.0, 0.0],
            [2.0, 1.0],
            [1.0, 1.0],
            [1.0, 2.0],
            [0.0, 2.0],
        ],
        &[],
    );
    assert_eq!(sheet(&ell)["refusal"]["code"], "sheet_not_convex");
    assert_eq!(
        sheet(b"not a fold file")["refusal"]["code"],
        "import_unreadable"
    );
}

/// Where `s` and `t` cross, as fractions along each, when they are not
/// parallel and meet within both (ends included, to `1e-9`).
fn crossing(s: &LineSegment, t: &LineSegment) -> Option<(f64, f64)> {
    let (d, e) = (
        [s.b.x - s.a.x, s.b.y - s.a.y],
        [t.b.x - t.a.x, t.b.y - t.a.y],
    );
    let den = d[0] * e[1] - d[1] * e[0];
    if den.abs() < 1e-9 * (d[0].hypot(d[1]) * e[0].hypot(e[1])) {
        return None;
    }
    let w = [t.a.x - s.a.x, t.a.y - s.a.y];
    let (u, v) = (
        (w[0] * e[1] - w[1] * e[0]) / den,
        (w[0] * d[1] - w[1] * d[0]) / den,
    );
    let within = |x: f64| (-1e-9..=1.0 + 1e-9).contains(&x);
    (within(u) && within(v)).then_some((u, v))
}

/// The square folded in half along x = 0.5 with three crease marks: y = 0.25
/// across the whole sheet, crossing the valley and the next mark; x = 0.25
/// from edge to edge, crossing both horizontal marks; and y = 0.75 from
/// x = 0.1 to 0.4, dangling, across the vertical mark.
fn state_with_crossing_marks() -> State {
    use oristudio_fold::{CreasePatternInput, ImportKind, ImportSegment, ImportSpace};

    let line = |from: Point, to: Point, kind| ImportSegment { from, to, kind };
    let mark = ImportKind::CreaseMark {
        letter: Letter::Valley,
    };
    let corners = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
    let mut segments: Vec<ImportSegment> = (0..4)
        .map(|i| line(corners[i], corners[(i + 1) % 4], ImportKind::Border))
        .collect();
    segments.extend([
        line([0.5, 0.0], [0.5, 1.0], ImportKind::Valley),
        line([0.0, 0.25], [1.0, 0.25], mark), // across the valley and the next mark
        line([0.25, 0.0], [0.25, 1.0], mark), // across both horizontal marks
        line([0.1, 0.75], [0.4, 0.75], mark), // dangling, across the vertical mark
    ]);
    let input = CreasePatternInput {
        space: ImportSpace::Sheet,
        segments,
    };
    let start = ImportTarget::Empty {
        start: StartSide::Front,
    };
    let pattern = ImportedPattern::new(&input, start).unwrap_or_else(|e| panic!("{e}"));
    let completions = pattern
        .complete(&CompletionLimits::default())
        .unwrap_or_else(|e| panic!("{e}"));
    let order = completions
        .order(&vec![0; completions.components().len()])
        .unwrap_or_default();
    let state = pattern.state(order).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(state.crease_marks().len(), 3);
    state
}

/// Send to Edit's FOLD text as Edit holds it once read and merged into a
/// blank document: the kernel's FOLD reader, then its import (add).
fn in_edit(text: &str) -> Vec<LineSegment> {
    use oristudio_cp::model::CreasePatternModel;
    use oristudio_cp::operations::arrangement::import_add;

    let imported = load(CpFormat::Fold, text.as_bytes()).unwrap_or_else(|e| panic!("{e}"));
    let mut edit = CreasePatternModel::default();
    import_add(&mut edit, &imported);
    edit.line_segments
}

fn auxiliary(s: &LineSegment) -> bool {
    s.color == oristudio_cp::geometry::LineColor::Cyan3
}

/// No two of `lines` cross inside both, and no auxiliary line runs on
/// through a point where another line meets it.
fn assert_divided(lines: &[LineSegment]) {
    let interior = |f: f64| f > 1e-9 && f < 1.0 - 1e-9;
    for (i, s) in lines.iter().enumerate() {
        for t in &lines[i + 1..] {
            let Some((u, v)) = crossing(s, t) else {
                continue;
            };
            assert!(
                !(interior(u) && interior(v)),
                "{s:?} and {t:?} cross with no vertex"
            );
            assert!(
                !(interior(u) && auxiliary(s) || interior(v) && auxiliary(t)),
                "an auxiliary line runs through a vertex: {s:?} / {t:?}"
            );
        }
    }
}

/// Send to Edit of a state whose crease marks cross a crease and each other:
/// once Edit has read the file and merged it into a blank document (the
/// kernel's FOLD reader, then its import (add)), every auxiliary line is
/// divided wherever it meets another line, and no two lines cross inside
/// both. A crease an auxiliary line crosses keeps its own vertices, as in
/// Oriedita.
#[test]
fn send_to_edit_divides_crease_marks_where_they_cross() {
    let state = state_with_crossing_marks();
    let text = send_to_edit_text(&state, None).unwrap_or_else(|e| panic!("{e}"));
    let lines = in_edit(&text);

    let creases = lines.iter().filter(|s| !auxiliary(s)).count();
    // The four border edges and the valley, each still one line.
    assert_eq!(creases, state.creases().len());
    // y = 0.25 cut at x = 0.25 and 0.5; x = 0.25 cut at y = 0.25 and 0.75;
    // y = 0.75 cut at x = 0.25.
    assert_eq!(lines.iter().filter(|s| auxiliary(s)).count(), 3 + 3 + 2);
    assert_divided(&lines);
}

/// Send to Edit of a 3D state divides its crease marks exactly as a flat
/// send does (`spatial_cp_to_edit_model`): the state above, raised to 90°
/// about y = 0.5 through both layers, so the vertical mark also crosses the
/// raise's creases. Read and merged as Edit does, no two lines cross inside
/// both; every crease is still one line, the raise's two at 90°; and the
/// auxiliary lines are cut where the flat send of the same fold made flat
/// (a full turn, which lands the flat kernel's state) cuts them.
#[test]
fn a_3d_send_divides_crease_marks_as_a_flat_send_does() {
    use oristudio_fold::{
        Direction, FoldParent, Normalised, Side, SpatialFold, Turn, spatial_cp_to_model,
    };
    use oristudio_fold_wasm::io::send_spatial_to_edit;
    use oristudio_geometry::Line;

    let book = state_with_crossing_marks();
    let across = Line::new([0.0, 1.0], 0.5).unwrap_or_else(|| unreachable!());
    let side = Side::of_point(&across, [0.25, 0.75]).unwrap_or_else(|| unreachable!());
    let op = PlainFold::new(across, side, Direction::Valley);
    let fold_by = |degrees: f64| {
        let turn = Turn::from_degrees(degrees).unwrap_or_else(|| panic!("{degrees}° is no turn"));
        let raise = SpatialFold::from_plain(&book, &op, turn).unwrap_or_else(|| panic!("a 3D op"));
        FoldParent::Flat(&book)
            .fold(&raise)
            .unwrap_or_else(|refused| panic!("{degrees}°: refused as {}", refused.code()))
            .state
    };
    let Normalised::Spatial(raised) = fold_by(90.0) else {
        panic!("the raise landed flat");
    };
    let Normalised::Flat { state: flat, .. } = fold_by(180.0) else {
        panic!("a full turn lands flat");
    };
    let parts = raised.parts();
    assert_eq!(parts.open.len(), 2, "y = 0.5 through both layers");

    // The model sent: the creases as `spatial_cp_to_model` spells them, in
    // id order, then the marks divided.
    let whole = spatial_cp_to_model(parts);
    assert!(
        whole.line_segments[parts.creases.len()..]
            .iter()
            .all(auxiliary),
        "the marks go over as auxiliary lines"
    );
    let sent = send_spatial_to_edit(&raised, None).unwrap_or_else(|e| panic!("{e}"));
    assert!(sent.folded.is_some(), "the 3D send carries its order");
    let lines = in_edit(&sent.text);
    assert_divided(&lines);

    let creases: Vec<&LineSegment> = lines.iter().filter(|s| !auxiliary(s)).collect();
    assert_eq!(creases.len(), parts.creases.len(), "every crease one line");
    let open: Vec<f64> = creases
        .iter()
        .filter_map(|s| s.fold_magnitude.map(|m| m.degrees()))
        .collect();
    assert_eq!(open.len(), 2, "{open:?}");
    assert!(open.iter().all(|m| (m - 90.0).abs() < 1e-6), "{open:?}");

    // The marks are cut as the flat send of the same fold made flat cuts
    // them: the same pieces, end for end, in Edit's model units.
    let pieces = |lines: &[LineSegment]| -> Vec<[i64; 4]> {
        let at = |c: f64| (c * 1e6).round() as i64;
        let mut pieces: Vec<[i64; 4]> = lines
            .iter()
            .filter(|s| auxiliary(s))
            .map(|s| {
                let (a, b) = ([at(s.a.x), at(s.a.y)], [at(s.b.x), at(s.b.y)]);
                let [a, b] = if a <= b { [a, b] } else { [b, a] };
                [a[0], a[1], b[0], b[1]]
            })
            .collect();
        pieces.sort_unstable();
        pieces
    };
    let flat_text = send_to_edit_text(&flat, None).unwrap_or_else(|e| panic!("{e}"));
    let flat_lines = in_edit(&flat_text);
    assert_divided(&flat_lines);
    let ours = pieces(&lines);
    // y = 0.25 cut at x = 0.25 and 0.5; x = 0.25 cut at y = 0.25, 0.5 (the
    // raise's crease) and 0.75; y = 0.75 cut at x = 0.25.
    assert_eq!(ours.len(), 3 + 4 + 2, "{ours:?}");
    assert_eq!(ours, pieces(&flat_lines));
}
