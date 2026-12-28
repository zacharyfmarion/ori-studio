//! Sliding per sheet (`implementation-plans/fold-3d-folds.md`, "Motion
//! (D1′)", "Sliding is per sheet"), on cards in the plane z = 0.2 turning
//! about the z axis, fed straight to the check: the rules the 3D fold reaches
//! (`tests/spatial_fold_sliding.rs`) and those no fold reaches, each against
//! the per-face judgement (`check`, every polygon a sheet of its own).

use std::f64::consts::PI;

use oristudio_fold::motion::{
    Axis, CrossingPair, Motion, Polygon, Sense, Sheets, Start, Tolerances, Wall, check, check_with,
    trace_with,
};

const FOLD: Tolerances = Tolerances::FOLD;
const TOL: f64 = 1e-6;
const Z: f64 = 0.2;

/// The card `[x0, x1] × [y0, y1]` in the plane z = 0.2.
fn card(id: u32, [x0, x1]: [f64; 2], [y0, y1]: [f64; 2]) -> Polygon {
    Polygon {
        id,
        points: vec![[x0, y0, Z], [x1, y0, Z], [x1, y1, Z], [x0, y1, Z]],
    }
}

/// A turn about the z axis through `extent` radians, `sense` the way.
fn turning(sense: Sense, extent: f64, moving: Vec<Polygon>, stationary: Vec<Polygon>) -> Motion {
    Motion {
        axis: Axis {
            point: [0.0; 3],
            direction: [0.0, 0.0, 1.0],
        },
        sense,
        extent,
        moving,
        stationary,
    }
}

/// Every polygon id in `ids` in the sheet `sheet`.
fn one_sheet(sheets: &mut Sheets, sheet: u32, ids: &[u32]) {
    for &id in ids {
        sheets.set_sheet(id, sheet);
    }
}

/// The review's probe S1 in the motion alone: a card stacked on precreased
/// paper (two faces of one flat sheet, joined at y = 0.3), turned so that it
/// slides across the crease onto the far face while it still lies on the
/// near one. Judged per face, the far face is paper met for the first time
/// and stops it edge on where the card comes onto it; judged per sheet it
/// slides on, and off the sheet's far side, with no stop at all.
#[test]
fn a_layer_sliding_over_precreased_paper_slides_across_its_creases_per_sheet() {
    let motion = turning(
        Sense::Positive,
        1.2,
        vec![card(0, [0.3, 0.6], [-0.1, 0.1])],
        vec![
            card(100, [0.2, 0.7], [0.05, 0.3]),
            card(101, [0.2, 0.7], [0.3, 0.6]),
        ],
    );
    let per_face = check(&motion, &FOLD)
        .unwrap_or_else(|e| panic!("{e}"))
        .crossing
        .unwrap_or_else(|| panic!("per face: no stop"));
    assert_eq!(
        per_face.pairs,
        vec![CrossingPair {
            moving: 0,
            stationary: 101,
            start: Start::EdgeOn
        }]
    );
    // The card's corner (0.6, 0.1) comes TOL across the crease y = 0.3:
    // 0.6 sin φ + 0.1 cos φ = 0.3 + TOL.
    let r = 0.6f64.hypot(0.1);
    let onset = ((0.3 + TOL) / r).asin() - 0.1f64.atan2(0.6);
    assert!((per_face.angle - onset).abs() < 1e-12, "{per_face:?}");

    let mut sheets = Sheets::new();
    one_sheet(&mut sheets, 1, &[100, 101]);
    sheets.set_side(0, 100, true);
    let per_sheet = check_with(&motion, &sheets, &FOLD).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(per_sheet.crossing, None);
    let traced = trace_with(&motion, &sheets, &FOLD).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(traced.verdict.crossing, None);
    for pair in &traced.pairs {
        assert!(pair.spans.is_empty(), "{pair:?}");
        assert_eq!(pair.in_plane, vec![[0.0, 1.2]]);
    }
    assert!(traced.pairs[0].sliding && !traced.pairs[1].sliding);
}

/// A card that starts off the precreased paper and turns onto it meets the
/// sheet for the first time: it stops edge on where it comes onto it, per
/// face and per sheet alike.
#[test]
fn a_sheet_met_for_the_first_time_stops_the_fold_edge_on_where_they_meet() {
    let motion = turning(
        Sense::Positive,
        1.2,
        vec![card(0, [0.3, 0.6], [-0.3, -0.1])],
        vec![
            card(100, [0.2, 0.7], [0.05, 0.3]),
            card(101, [0.2, 0.7], [0.3, 0.6]),
        ],
    );
    let mut sheets = Sheets::new();
    one_sheet(&mut sheets, 1, &[100, 101]);
    let per_face = check(&motion, &FOLD).unwrap_or_else(|e| panic!("{e}"));
    let per_sheet = check_with(&motion, &sheets, &FOLD).unwrap_or_else(|e| panic!("{e}"));
    let stop = per_sheet
        .crossing
        .clone()
        .unwrap_or_else(|| panic!("no stop"));
    assert_eq!(per_face.crossing, per_sheet.crossing);
    assert_eq!(
        stop.pairs,
        vec![CrossingPair {
            moving: 0,
            stationary: 100,
            start: Start::EdgeOn
        }]
    );
    // The corner (0.6, −0.1) comes TOL onto y = 0.05.
    let r = 0.6f64.hypot(0.1);
    let onset = ((0.05 + TOL) / r).asin() + 0.1f64.atan2(0.6);
    assert!((stop.angle - onset).abs() < 1e-12, "{stop:?}");
}

/// The review's probe P4 with its stack split in two faces of one sheet at
/// y = 0.15: the card slides off the face it lies on, and coming back round
/// meets the sheet again at the other face's corner (0.3, 0.3), which it
/// never lay on. The sheet slid from the start, but it came apart: it stops
/// there, edge on, as the face alone would (`0.3√2 cos(χ + π/4) = TOL −
/// 0.1`, a turn of 2π − χ).
#[test]
fn a_sheet_that_comes_apart_and_meets_its_slider_again_stops_there() {
    let chi = ((TOL - 0.1) / (0.3 * std::f64::consts::SQRT_2)).acos() - PI / 4.0;
    let meets = 2.0 * PI - chi;
    let motion = turning(
        Sense::Negative,
        6.0,
        vec![card(0, [0.3, 0.6], [-0.1, 0.1])],
        vec![
            card(100, [0.3, 0.6], [0.05, 0.15]),
            card(101, [0.3, 0.6], [0.15, 0.3]),
        ],
    );
    let mut sheets = Sheets::new();
    one_sheet(&mut sheets, 1, &[100, 101]);
    sheets.set_side(0, 100, false);
    for (label, verdict) in [
        ("per face", check(&motion, &FOLD)),
        ("per sheet", check_with(&motion, &sheets, &FOLD)),
    ] {
        let stop = verdict
            .unwrap_or_else(|e| panic!("{label}: {e}"))
            .crossing
            .unwrap_or_else(|| panic!("{label}: no stop"));
        assert!((stop.angle - meets).abs() < 1e-12, "{label}: {stop:?}");
        assert_eq!(
            stop.pairs,
            vec![CrossingPair {
                moving: 0,
                stationary: 101,
                start: Start::EdgeOn
            }],
            "{label}"
        );
    }
}

/// A card stacked across two faces of one sheet (joined at x = 0.45), on
/// one face's front and the other's back as the turn starts: no one order
/// carries the slide, so the fold stops as it starts, at both pairs
/// (`Start::OutOfOrder`). Given the same side for both, it slides. Not a
/// state a fold reaches: the card would pass through the sheet's 0° crease,
/// which validity 6 refuses (`tests/spatial_fold_sliding.rs`).
#[test]
fn sheets_whose_stacked_pairs_disagree_stop_the_fold_as_it_starts() {
    let motion = turning(
        Sense::Positive,
        0.5,
        vec![card(0, [0.3, 0.6], [-0.1, 0.1])],
        vec![
            card(100, [0.2, 0.45], [0.05, 0.3]),
            card(101, [0.45, 0.7], [0.05, 0.3]),
        ],
    );
    let mut sheets = Sheets::new();
    one_sheet(&mut sheets, 1, &[100, 101]);
    sheets.set_side(0, 100, true);
    sheets.set_side(0, 101, true);
    let agreeing = check_with(&motion, &sheets, &FOLD).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(agreeing.crossing, None);
    sheets.set_side(0, 101, false);
    let stop = check_with(&motion, &sheets, &FOLD)
        .unwrap_or_else(|e| panic!("{e}"))
        .crossing
        .unwrap_or_else(|| panic!("no stop"));
    assert_eq!(stop.angle, 0.0);
    assert_eq!(
        stop.pairs,
        [100, 101].map(|stationary| CrossingPair {
            moving: 0,
            stationary,
            start: Start::OutOfOrder,
        })
    );
    // Per face, each pair is a sheet of its own and has one side.
    assert_eq!(
        check(&motion, &FOLD)
            .unwrap_or_else(|e| panic!("{e}"))
            .crossing,
        None
    );
}

/// Paper standing on the stack's far edge (y = 0.3), up from the plane on
/// the card's side: the card may not slide across that hinge, between the
/// stack and the standing paper. No pair crosses there (the standing card
/// only touches the sliding one, along its hinge), so judged without the
/// wall the slide goes on; with it, the card stops where its corner, shrunk
/// by a tenth of TOL, first covers the hinge (`Start::IntoWall`), named with
/// the standing card. The same hinge on the sliding card's own edge, turning
/// with it, stops it where it first comes inside the stack.
#[test]
fn a_sheet_may_not_slide_across_a_hinge_of_paper_standing_toward_it() {
    let standing = Polygon {
        id: 102,
        points: vec![
            [0.2, 0.3, Z],
            [0.7, 0.3, Z],
            [0.7, 0.3, Z + 0.3],
            [0.2, 0.3, Z + 0.3],
        ],
    };
    let motion = turning(
        Sense::Positive,
        1.2,
        vec![card(0, [0.3, 0.6], [-0.1, 0.1])],
        vec![card(100, [0.2, 0.7], [0.05, 0.3]), standing],
    );
    let mut sheets = Sheets::new();
    one_sheet(&mut sheets, 1, &[100]);
    sheets.set_sheet(0, 2);
    sheets.set_side(0, 100, true);
    assert_eq!(
        check_with(&motion, &sheets, &FOLD)
            .unwrap_or_else(|e| panic!("{e}"))
            .crossing,
        None,
        "with no wall"
    );
    sheets.add_wall(Wall {
        on: 100,
        standing: 102,
        segment: [[0.2, 0.3, Z], [0.7, 0.3, Z]],
        blocks: 2,
    });
    let stop = check_with(&motion, &sheets, &FOLD)
        .unwrap_or_else(|e| panic!("{e}"))
        .crossing
        .unwrap_or_else(|| panic!("no stop at the wall"));
    let m = 0.1 * TOL;
    let (x, y) = (0.6 - m, 0.1 - m);
    let at = (0.3 / x.hypot(y)).asin() - y.atan2(x);
    assert!((stop.angle - at).abs() < 1e-12, "{stop:?} not {at}");
    assert_eq!(
        stop.pairs,
        vec![CrossingPair {
            moving: 0,
            stationary: 102,
            start: Start::IntoWall
        }]
    );

    // The wall on the sliding card's bottom edge, standing toward the stack.
    let motion = turning(
        Sense::Positive,
        1.2,
        vec![card(0, [0.3, 0.6], [-0.1, 0.1]), {
            Polygon {
                id: 1,
                points: vec![
                    [0.3, -0.1, Z],
                    [0.6, -0.1, Z],
                    [0.6, -0.1, Z + 0.3],
                    [0.3, -0.1, Z + 0.3],
                ],
            }
        }],
        vec![card(100, [0.2, 0.7], [0.05, 0.3])],
    );
    let mut sheets = Sheets::new();
    one_sheet(&mut sheets, 1, &[100]);
    sheets.set_sheet(0, 2);
    sheets.set_side(0, 100, true);
    sheets.add_wall(Wall {
        on: 0,
        standing: 1,
        segment: [[0.3, -0.1, Z], [0.6, -0.1, Z]],
        blocks: 1,
    });
    let stop = check_with(&motion, &sheets, &FOLD)
        .unwrap_or_else(|e| panic!("{e}"))
        .crossing
        .unwrap_or_else(|| panic!("no stop at the moving wall"));
    // The hinge's end (0.6, −0.1) comes a tenth of TOL inside y = 0.05.
    let at = ((0.05 + m) / 0.6f64.hypot(0.1)).asin() + 0.1f64.atan2(0.6);
    assert!((stop.angle - at).abs() < 1e-12, "{stop:?} not {at}");
    assert_eq!(
        stop.pairs,
        vec![CrossingPair {
            moving: 1,
            stationary: 100,
            start: Start::IntoWall
        }]
    );
}
