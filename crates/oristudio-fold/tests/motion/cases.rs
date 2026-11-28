//! Named geometric cases, each with the verdict the plan's rules give it in
//! Fold's band, each in a general frame too, and each against sampling.

use std::f64::consts::PI;

use oristudio_fold::motion::{
    Axis, ContactClass, Crossing, Feature, Motion, Polygon, Sense, Start, Tolerances, Touch, check,
    trace,
};
use oristudio_fold::random::Rng;

use crate::oracle::{self, Seen};
use crate::real::{FLAT_PARENT, campaign_parents, real_motion};
use crate::{COMPARE, assert_samples_agree};

const FOLD: Tolerances = Tolerances::FOLD;

fn poly(id: u32, points: &[[f64; 3]]) -> Polygon {
    Polygon {
        id,
        points: points.to_vec(),
    }
}

/// A motion about the z axis.
fn z_motion(extent: f64, moving: Vec<Polygon>, stationary: Vec<Polygon>) -> Motion {
    Motion {
        axis: Axis {
            point: [0.0; 3],
            direction: [0.0, 0.0, 1.0],
        },
        sense: Sense::Positive,
        extent,
        moving,
        stationary,
    }
}

fn crossing(motion: &Motion, tol: &Tolerances) -> Option<Crossing> {
    check(motion, tol)
        .unwrap_or_else(|e| panic!("{e}"))
        .crossing
}

fn touch(motion: &Motion, tol: &Tolerances) -> Option<Touch> {
    check(motion, tol).unwrap_or_else(|e| panic!("{e}")).touch
}

/// A rigid motion of space from a seed, to run each case in a general frame.
fn rigidly_moved(motion: &Motion, seed: u64) -> Motion {
    let mut rng = Rng::new(seed);
    let (u1, u2, u3) = (rng.next_f64(), rng.next_f64(), rng.next_f64());
    let tau = 2.0 * PI;
    let (x, y) = (
        (1.0 - u1).sqrt() * (tau * u2).sin(),
        (1.0 - u1).sqrt() * (tau * u2).cos(),
    );
    let (z, w) = (u1.sqrt() * (tau * u3).sin(), u1.sqrt() * (tau * u3).cos());
    let r = [
        [
            1.0 - 2.0 * (y * y + z * z),
            2.0 * (x * y - z * w),
            2.0 * (x * z + y * w),
        ],
        [
            2.0 * (x * y + z * w),
            1.0 - 2.0 * (x * x + z * z),
            2.0 * (y * z - x * w),
        ],
        [
            2.0 * (x * z - y * w),
            2.0 * (y * z + x * w),
            1.0 - 2.0 * (x * x + y * y),
        ],
    ];
    let t = [
        rng.next_f64() * 4.0 - 2.0,
        rng.next_f64() * 4.0 - 2.0,
        rng.next_f64() * 4.0 - 2.0,
    ];
    let vector = |v: [f64; 3]| {
        [
            r[0][0] * v[0] + r[0][1] * v[1] + r[0][2] * v[2],
            r[1][0] * v[0] + r[1][1] * v[1] + r[1][2] * v[2],
            r[2][0] * v[0] + r[2][1] * v[1] + r[2][2] * v[2],
        ]
    };
    let point = |p: [f64; 3]| {
        let q = vector(p);
        [q[0] + t[0], q[1] + t[1], q[2] + t[2]]
    };
    let move_all = |list: &[Polygon]| -> Vec<Polygon> {
        list.iter()
            .map(|p| Polygon {
                id: p.id,
                points: p.points.iter().map(|&q| point(q)).collect(),
            })
            .collect()
    };
    Motion {
        axis: Axis {
            point: point(motion.axis.point),
            direction: vector(motion.axis.direction),
        },
        moving: move_all(&motion.moving),
        stationary: move_all(&motion.stationary),
        ..motion.clone()
    }
}

/// The case and the case rigidly moved.
fn framed(label: &str, motion: Motion, seed: u64) -> [(String, Motion); 2] {
    let moved = rigidly_moved(&motion, seed);
    [
        (label.to_string(), motion),
        (format!("{label}, moved"), moved),
    ]
}

fn assert_stops(motion: &Motion, tol: &Tolerances, at: f64, within: f64, label: &str) -> Crossing {
    let found = crossing(motion, tol).unwrap_or_else(|| panic!("{label}: no stop"));
    assert!(
        (found.angle - at).abs() <= within,
        "{label}: stops at {} not {at} ({found:?})",
        found.angle
    );
    found
}

// --- Paper on the fold line and carried flaps (the plan's named cases) ---

/// A base folding about the y axis (its moving half at x > 0 lifting towards
/// +z), carrying a flap that stands at 90° on the line x = 0.8.
fn carried_flap(extent: f64, stationary: Vec<Polygon>) -> Motion {
    Motion {
        // Turning about −y lifts +x towards +z.
        axis: Axis {
            point: [0.0; 3],
            direction: [0.0, -1.0, 0.0],
        },
        sense: Sense::Positive,
        extent,
        moving: vec![
            poly(
                0,
                &[
                    [0.0, 0.0, 0.0],
                    [1.0, 0.0, 0.0],
                    [1.0, 1.0, 0.0],
                    [0.0, 1.0, 0.0],
                ],
            ),
            poly(
                1,
                &[
                    [0.8, 0.3, 0.0],
                    [0.8, 0.7, 0.0],
                    [0.8, 0.7, 0.3],
                    [0.8, 0.3, 0.3],
                ],
            ),
        ],
        stationary,
    }
}

fn table() -> Polygon {
    poly(
        10,
        &[
            [-1.0, 0.0, 0.0],
            [0.0, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [-1.0, 1.0, 0.0],
        ],
    )
}

#[test]
fn a_carried_flap_raised_to_90_degrees_is_clear() {
    for (label, motion) in framed("carried 90", carried_flap(PI / 2.0, vec![table()]), 5) {
        let traced = trace(&motion, &FOLD).expect("traced");
        assert_eq!(traced.verdict.crossing, None, "{label}");
        // The base and the table are both hinged on the axis, on opposite
        // sides: they meet only on it, and face on only at π, past the turn.
        assert_eq!(traced.verdict.stats.axial_pairs, 1, "{label}");
        assert_samples_agree(&motion, &label);
    }
}

#[test]
fn a_carried_flap_folded_flat_pierces_the_table() {
    // The flap's top edge (polar angle atan(0.3/0.8) about the axis) reaches
    // the table's plane, inside it, at π − atan(0.3/0.8). The end state only
    // touches: the flap hangs below the table from a line on it.
    let expected = PI - 0.3f64.atan2(0.8);
    for (label, motion) in framed("carried 180", carried_flap(PI, vec![table()]), 7) {
        let stop = assert_stops(&motion, &FOLD, expected, 1e-12, &label);
        assert_eq!(stop.pairs.len(), 1, "{label}");
        let pair = stop.pairs[0];
        assert_eq!(
            (pair.moving, pair.stationary, pair.start),
            (1, 10, Start::Contact),
            "{label}"
        );
        assert_samples_agree(&motion, &label);
    }
}

#[test]
fn a_carried_flap_sweeps_through_a_standing_wall_that_the_end_state_clears() {
    // The plan's case 11, which only the motion check sees. A wall stands at
    // x = −0.5, 0.7 high. The flap's top edge (radius √(0.8² + 0.3²) about the
    // axis) meets its plane at acos(−0.5 / r) − atan(0.3/0.8), at height
    // r·sin(…) < 0.7: inside the wall. At the end (π) the flap hangs at
    // x = −0.8 below the table's plane, clear of it.
    let wall = poly(
        20,
        &[
            [-0.5, 0.2, 0.0],
            [-0.5, 0.8, 0.0],
            [-0.5, 0.8, 0.7],
            [-0.5, 0.2, 0.7],
        ],
    );
    let r = 0.8f64.hypot(0.3);
    let expected = (-0.5 / r).acos() - 0.3f64.atan2(0.8);
    for (label, motion) in framed("carried wall", carried_flap(PI, vec![wall.clone()]), 11) {
        let stop = assert_stops(&motion, &FOLD, expected, 1e-12, &label);
        assert_eq!(
            (stop.pairs[0].moving, stop.pairs[0].stationary),
            (1, 20),
            "{label}"
        );
        // The end state on its own is clean: the turned flap and the wall do
        // not cross there (sampling's static test).
        let tol = crate::compare::sample_tolerances(&FOLD);
        assert!(
            matches!(
                oracle::seen_at(&motion, 1, 0, PI, &tol),
                Some(Seen::Open { .. })
            ),
            "{label}"
        );
        assert_samples_agree(&motion, &label);
    }
}

/// A flap turning about the y axis past a flap standing on the same hinge at
/// 135°, towards the table it lands on at π.
fn onto_a_standing_flap(extent: f64) -> Motion {
    let standing = poly(
        30,
        &[
            [0.0, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [-0.5, 1.0, 0.5],
            [-0.5, 0.0, 0.5],
        ],
    );
    Motion {
        axis: Axis {
            point: [0.0; 3],
            direction: [0.0, -1.0, 0.0],
        },
        sense: Sense::Positive,
        extent,
        moving: vec![poly(
            0,
            &[
                [0.0, 0.0, 0.0],
                [1.0, 0.0, 0.0],
                [1.0, 1.0, 0.0],
                [0.0, 1.0, 0.0],
            ],
        )],
        stationary: vec![standing, table()],
    }
}

#[test]
fn polygons_sharing_the_axis_meet_face_on_or_not_at_all() {
    // Every polygon is hinged on the axis: they can meet only on it or when
    // their planes coincide. At 135° the moving flap lies flat on the standing
    // one, and past it would pass through it face on: the fold stops at the
    // standing flap's angle (D2). The table, met at 180°, is the landing.
    for (label, motion) in framed("standing hinge", onto_a_standing_flap(PI), 13) {
        let traced = trace(&motion, &FOLD).expect("traced");
        let stop = traced
            .verdict
            .crossing
            .clone()
            .expect("the flap is in the way");
        assert!((stop.angle - 0.75 * PI).abs() < 1e-12, "{label}: {stop:?}");
        assert_eq!(stop.pairs.len(), 1, "{label}");
        assert_eq!(
            (
                stop.pairs[0].moving,
                stop.pairs[0].stationary,
                stop.pairs[0].start
            ),
            (0, 30, Start::FaceOn),
            "{label}"
        );
        assert_eq!(traced.verdict.stats.axial_pairs, 2, "{label}");
        // No contact off the axis, so no touch.
        assert_eq!(traced.verdict.touch, None, "{label}");
        assert_samples_agree(&motion, &label);
        // Folded only to 120° it never reaches the standing flap.
        let short = Motion {
            extent: 2.0 * PI / 3.0,
            ..motion.clone()
        };
        assert_eq!(crossing(&short, &FOLD), None, "{label}, 120°");
        assert_samples_agree(&short, &format!("{label}, 120°"));
    }
}

/// A card hinged on the axis turning through a card standing at a quarter
/// turn, one of the two hinges moved off the axis by a little.
fn near_axis(stationary_offset: f64, stationary_tilt: f64, moving_offset: f64) -> Motion {
    let d = moving_offset;
    let (xb, xt) = (-stationary_offset, -stationary_offset - stationary_tilt);
    z_motion(
        PI,
        vec![poly(
            0,
            &[[0.0, d, 0.1], [0.4, d, 0.1], [0.4, d, 0.9], [0.0, d, 0.9]],
        )],
        vec![poly(
            100,
            &[
                [xb, 0.0, 0.0],
                [xb, 0.5, 0.0],
                [xt, 0.5, 1.0],
                [xt, 0.0, 1.0],
            ],
        )],
    )
}

#[test]
fn a_plane_within_tol_of_the_fold_line_is_on_it() {
    // Hinges up to TOL off the axis, or tilted by up to TOL: in Fold's band
    // each standing card is on the fold line, so the fold stops at exactly its
    // angle (the coincidence's footprint test).
    let mut cases: Vec<(String, Motion)> = vec![("on the axis".into(), near_axis(0.0, 0.0, 0.0))];
    for d in [5e-10, 2e-9, 1e-8, 1e-7, 1e-6] {
        cases.push((
            format!("stationary hinge {d:e} off"),
            near_axis(d, 0.0, 0.0),
        ));
    }
    for t in [5e-10, 3e-9, 1e-8, 1e-7] {
        cases.push((
            format!("stationary hinge tilted {t:e}"),
            near_axis(0.0, t, 0.0),
        ));
    }
    for d in [5e-10, 2e-9, 1e-8] {
        cases.push((format!("moving hinge {d:e} off"), near_axis(0.0, 0.0, d)));
    }
    for (label, motion) in &cases {
        for (label, motion) in framed(label, motion.clone(), 59) {
            let stop = assert_stops(&motion, &FOLD, PI / 2.0, 1e-12, &label);
            assert_eq!(stop.pairs[0].start, Start::FaceOn, "{label}");
            assert_samples_agree(&motion, &label);
        }
    }
}

// --- Coincidences of planes inside the turn ---

/// A carried card in the plane x = 0.5 and a stationary roof in y = 0.5: at a
/// quarter turn the card lies flat inside the roof, and every point of it
/// passes from one side of the roof to the other at that instant. No crossing
/// span exists on either side of it.
fn card_through_a_roof(extent: f64) -> Motion {
    z_motion(
        extent,
        vec![poly(
            0,
            &[
                [0.5, 0.1, 0.0],
                [0.5, 0.4, 0.0],
                [0.5, 0.4, 0.3],
                [0.5, 0.1, 0.3],
            ],
        )],
        vec![poly(
            100,
            &[
                [-0.45, 0.5, -0.05],
                [-0.05, 0.5, -0.05],
                [-0.05, 0.5, 0.35],
                [-0.45, 0.5, 0.35],
            ],
        )],
    )
}

#[test]
fn a_coplanar_moment_mid_turn_where_paper_overlaps_stops_the_fold() {
    for (label, motion) in framed("roof", card_through_a_roof(PI), 23) {
        for tol in [FOLD, COMPARE] {
            let stop = assert_stops(&motion, &tol, PI / 2.0, 1e-9, &label);
            assert_eq!(stop.pairs[0].start, Start::FaceOn, "{label}");
        }
        // The instant is the whole span: nothing crosses on either side.
        let traced = trace(&motion, &FOLD).expect("traced");
        let spans = &traced.pairs[0].spans;
        assert_eq!(spans.len(), 1, "{label}: {spans:?}");
        assert_eq!(spans[0].start, spans[0].end, "{label}");
        assert_samples_agree(&motion, &label);
    }
    // Landing on the roof is not passing through it: the end is the arrival
    // rule's.
    for (label, landing) in framed("roof landing", card_through_a_roof(PI / 2.0), 29) {
        assert_eq!(crossing(&landing, &FOLD), None, "{label}");
    }
}

/// The roof tilted by `tau` about a horizontal line through its middle, so
/// the card never lies exactly in it: the planes come within `tau` of each
/// other, and the line where they cross sweeps across the card's footprint
/// while no crossing is ever deeper than about `0.15 tau`.
fn card_through_a_tilted_roof(tau: f64) -> Motion {
    let y = |z: f64| 0.5 - tau * (z - 0.15);
    let mut motion = card_through_a_roof(PI);
    motion.stationary = vec![poly(
        100,
        &[
            [-0.45, y(-0.05), -0.05],
            [-0.05, y(-0.05), -0.05],
            [-0.05, y(0.35), 0.35],
            [-0.45, y(0.35), 0.35],
        ],
    )];
    motion
}

/// A carried card landing flat at a quarter turn on a card tilted by τ about
/// a vertical line through their overlap.
fn landing_on_a_tilted_card(tau: f64, extent: f64) -> Motion {
    let yb = |x: f64| 0.5 + tau * (x + 0.25);
    z_motion(
        extent,
        vec![poly(
            0,
            &[
                [0.5, 0.1, 0.0],
                [0.5, 0.4, 0.0],
                [0.5, 0.4, 0.3],
                [0.5, 0.1, 0.3],
            ],
        )],
        vec![poly(
            100,
            &[
                [-0.45, yb(-0.45), -0.05],
                [-0.05, yb(-0.05), -0.05],
                [-0.05, yb(-0.05), 0.35],
                [-0.45, yb(-0.45), 0.35],
            ],
        )],
    )
}

/// A card spinning in a plane perpendicular to the axis over a card tilted by
/// τ about the line y = 0.45.
fn spinning_over_a_tilted_card(tau: f64) -> Motion {
    let zb = |y: f64| 0.2 + tau * (y - 0.45);
    z_motion(
        PI,
        vec![poly(
            0,
            &[
                [0.3, -0.1, 0.2],
                [0.6, -0.1, 0.2],
                [0.6, 0.1, 0.2],
                [0.3, 0.1, 0.2],
            ],
        )],
        vec![poly(
            100,
            &[
                [-0.15, 0.3, zb(0.3)],
                [0.15, 0.3, zb(0.3)],
                [0.15, 0.6, zb(0.6)],
                [-0.15, 0.6, zb(0.6)],
            ],
        )],
    )
}

#[test]
fn nearly_parallel_planes_are_judged_in_edits_bands() {
    // A landing on paper within Edit's parallel bar (1e-7 rad) is a landing,
    // and a crossing shallower than TOL is a touch: none of these stop short.
    for tau in [0.0, 1e-10, 5e-10, 2e-9, 1e-8, 5e-8, 1e-7, 1e-6] {
        let motion = landing_on_a_tilted_card(tau, PI / 2.0);
        assert_eq!(crossing(&motion, &FOLD), None, "landing τ {tau:e}");
    }
    // Outside Edit's coplanar band, shallower than the depth band throughout,
    // and still through the roof: a sweep through nearly coplanar paper.
    for (tol, tau) in [(COMPARE, 5e-10), (FOLD, 3e-7)] {
        for (label, motion) in framed(
            &format!("tilted roof τ {tau:e}"),
            card_through_a_tilted_roof(tau),
            67,
        ) {
            assert_stops(&motion, &tol, PI / 2.0, 1e-5, &label);
        }
    }
    // Near-exact, every one agrees with sampling, landing, sweeping or
    // spinning.
    for tau in [5e-10, 1e-9, 3e-7] {
        assert_samples_agree(&card_through_a_tilted_roof(tau), &format!("roof τ {tau:e}"));
    }
    for tau in [0.0, 1e-10, 5e-10, 2e-9, 1e-8, 5e-8, 1e-6] {
        assert_samples_agree(
            &landing_on_a_tilted_card(tau, PI / 2.0),
            &format!("landing τ {tau:e}"),
        );
    }
    for tau in [5e-10, 8e-10, 3e-9, 1e-7] {
        assert_samples_agree(
            &spinning_over_a_tilted_card(tau),
            &format!("spinning τ {tau:e}"),
        );
    }
}

// --- Paper turning in its own plane ---

/// A card turning in its own plane (perpendicular to the axis) into a
/// stationary card in the same plane, edge on.
fn card_sliding_into_a_card(extent: f64) -> Motion {
    z_motion(
        extent,
        vec![poly(
            0,
            &[
                [0.3, -0.1, 0.2],
                [0.6, -0.1, 0.2],
                [0.6, 0.1, 0.2],
                [0.3, 0.1, 0.2],
            ],
        )],
        vec![poly(
            100,
            &[
                [-0.15, 0.3, 0.2],
                [0.15, 0.3, 0.2],
                [0.15, 0.6, 0.2],
                [-0.15, 0.6, 0.2],
            ],
        )],
    )
}

#[test]
fn paper_turning_in_its_own_plane_stops_at_edge_on_contact() {
    // The stationary corner (0.15, 0.3) meets the moving card's leading edge
    // (y = 0.1 in its own frame) at atan2(0.3, 0.15) − asin(0.1 / |(0.15, 0.3)|).
    let expected = 0.3f64.atan2(0.15) - (0.1 / 0.15f64.hypot(0.3)).asin();
    for (label, motion) in framed("edge on", card_sliding_into_a_card(PI), 41) {
        for tol in [FOLD, COMPARE] {
            let stop = assert_stops(&motion, &tol, expected, 1e-5, &label);
            assert_eq!(stop.pairs[0].start, Start::EdgeOn, "{label}");
        }
        assert_samples_agree(&motion, &label);
    }
}

#[test]
fn a_layer_stacked_in_its_own_plane_slides_over_paper() {
    // The moving card overlaps the stationary one from the start, in a plane
    // perpendicular to the axis: a stacked layer sliding over another, which
    // the layer order decides. Reported, never a stop.
    let motion = z_motion(
        PI,
        vec![poly(
            0,
            &[
                [0.3, -0.1, 0.2],
                [0.6, -0.1, 0.2],
                [0.6, 0.1, 0.2],
                [0.3, 0.1, 0.2],
            ],
        )],
        vec![poly(
            100,
            &[
                [0.4, -0.3, 0.2],
                [0.7, -0.3, 0.2],
                [0.7, 0.3, 0.2],
                [0.4, 0.3, 0.2],
            ],
        )],
    );
    for tol in [FOLD, COMPARE] {
        let traced = trace(&motion, &tol).expect("traced");
        assert_eq!(traced.verdict.crossing, None);
        assert!(traced.pairs[0].sliding && traced.pairs[0].coplanar_throughout);
    }
    let tally = assert_samples_agree(&motion, "sliding");
    assert_eq!(tally.sliding_pairs, 1);
}

// --- Contacts that touch without crossing ---

/// A moving corner whose circle about the axis touches a stationary face at
/// φ = 1, the face moved in by `dip`.
fn corner_dipping(dip: f64) -> Motion {
    let psi: f64 = 1.0;
    let n = [psi.cos(), psi.sin(), 0.0];
    let t = [-psi.sin(), psi.cos(), 0.0];
    let c = [
        0.5 * psi.cos() - n[0] * dip,
        0.5 * psi.sin() - n[1] * dip,
        0.1,
    ];
    let at = |x: f64, z: f64| [c[0] + t[0] * x, c[1] + t[1] * x, c[2] + z];
    z_motion(
        2.0,
        vec![poly(
            0,
            &[[0.5, 0.0, 0.1], [0.25, 0.05, 0.25], [0.25, -0.05, -0.05]],
        )],
        vec![poly(
            100,
            &[at(-0.2, -0.2), at(0.2, -0.2), at(0.2, 0.2), at(-0.2, 0.2)],
        )],
    )
}

#[test]
fn a_vertex_grazing_a_face_only_touches() {
    for (label, motion) in framed("graze", corner_dipping(0.0), 3) {
        assert_eq!(crossing(&motion, &FOLD), None, "{label}");
        let t = touch(&motion, &FOLD).unwrap_or_else(|| panic!("{label}: it touches"));
        assert!((t.angle - 1.0).abs() < 1e-6, "{label}: {t:?}");
        assert_eq!((t.moving, t.stationary), (0, 100), "{label}");
        // The touch is the corner meeting the face.
        let traced = trace(&motion, &FOLD).expect("traced");
        assert!(
            traced.pairs[0]
                .contacts
                .iter()
                .any(|c| c.class == ContactClass::Genuine
                    && c.feature == Feature::MovingVertex(0)
                    && (c.angle - 1.0).abs() < 1e-6),
            "{label}: {:?}",
            traced.pairs[0].contacts
        );
        assert_samples_agree(&motion, &label);
    }
}

#[test]
fn a_dip_shallower_than_tol_is_a_touch_and_a_deeper_one_a_crossing() {
    // In and out again on the same side: shallower than TOL a touch, deeper a
    // crossing from where the corner first reaches the face's plane.
    for dip in [1e-8, 5e-7] {
        for (label, motion) in framed(&format!("dip {dip:e}"), corner_dipping(dip), 17) {
            assert_eq!(crossing(&motion, &FOLD), None, "{label}");
            let t = touch(&motion, &FOLD).unwrap_or_else(|| panic!("{label}: it touches"));
            assert!((t.angle - 1.0).abs() < 2e-3, "{label}: {t:?}");
        }
    }
    for dip in [1e-5f64, 1e-3] {
        let expected = 1.0 - (1.0 - 2.0 * dip).acos();
        for (label, motion) in framed(&format!("dip {dip:e}"), corner_dipping(dip), 19) {
            let stop = assert_stops(&motion, &FOLD, expected, 1e-9, &label);
            assert_eq!(stop.pairs[0].start, Start::Contact, "{label}");
        }
    }
    // Near-exact, every one of them against sampling.
    for dip in [1e-11, 5e-11, 2e-10, 1e-9, 1e-7, 1e-5, 1e-3] {
        assert_samples_agree(&corner_dipping(dip), &format!("dip {dip:e}"));
    }
}

// --- Edges ---

/// A thin card passing through a wall where only edges meet: its corners
/// pass beside the wall and the wall's corners above and below it.
fn slot_motion(extent: f64, tilt: f64) -> Motion {
    let a0: f64 = -1.2;
    let (u, up) = ([a0.cos(), a0.sin()], [-a0.sin(), a0.cos()]);
    let corner = |s: f64, l: f64| {
        [
            u[0] * s + up[0] * l,
            u[1] * s + up[1] * l,
            0.2 + l * tilt.tan(),
        ]
    };
    z_motion(
        extent,
        vec![poly(
            0,
            &[
                corner(0.2, -0.05),
                corner(1.0, -0.05),
                corner(1.0, 0.05),
                corner(0.2, 0.05),
            ],
        )],
        vec![poly(
            100,
            &[
                [0.6, -0.3, 0.0],
                [0.6, 0.3, 0.0],
                [0.6, 0.3, 0.4],
                [0.6, -0.3, 0.4],
            ],
        )],
    )
}

#[test]
fn a_face_sweeping_through_another_with_no_vertex_crossing_it_stops_at_its_edges() {
    for (label, motion) in framed("slot", slot_motion(2.0, 0.1), 31) {
        let traced = trace(&motion, &FOLD).expect("traced");
        let stop = traced.verdict.crossing.clone().expect("the slot crosses");
        assert_eq!(stop.pairs[0].start, Start::Contact, "{label}");
        // Every contact up to the stop is an edge meeting an edge: no corner
        // of either ever reaches the other's paper.
        let contacts = &traced.pairs[0].contacts;
        assert!(
            contacts.iter().any(|c| c.angle == stop.angle),
            "{label}: {contacts:?}"
        );
        assert!(
            contacts
                .iter()
                .all(|c| matches!(c.feature, Feature::Edges(..))),
            "{label}: {contacts:?}"
        );
        assert_samples_agree(&motion, &label);
    }
}

#[test]
fn edges_crossing_exactly_at_the_end_angle_are_reported_not_judged() {
    let contact = crossing(&slot_motion(2.0, 0.1), &FOLD)
        .expect("the slot crosses")
        .angle;
    for (label, motion) in framed("slot to its contact", slot_motion(contact, 0.1), 37) {
        // Turned exactly to where the edges meet: the end, the arrival
        // rule's. No stop, and the contact is reported as the touch.
        assert_eq!(crossing(&motion, &FOLD), None, "{label}");
        let t = touch(&motion, &FOLD).unwrap_or_else(|| panic!("{label}: it touches"));
        assert!((t.angle - contact).abs() < 1e-12, "{label}: {t:?}");
    }
    // Just past it, the stop is the contact; just short, nothing touches.
    let past = slot_motion(contact + 1e-3, 0.1);
    assert_stops(&past, &FOLD, contact, 1e-15, "slot past its contact");
    let short = slot_motion(contact - 1e-6, 0.1);
    assert_eq!(check(&short, &FOLD).expect("checked").touch, None);
    // Near-exact, around the contact, against sampling.
    let contact = crossing(&slot_motion(2.0, 0.1), &COMPARE)
        .expect("the slot crosses")
        .angle;
    for off in [-1e-9, 0.0, 1e-12, 1e-10, 1e-9, 1e-8, 1e-6, 1e-3] {
        let motion = slot_motion(contact + off, 0.1);
        assert_samples_agree(&motion, &format!("slot, extent = contact {off:+e}"));
        match crossing(&motion, &COMPARE) {
            Some(stop) => assert!(off >= 1e-9 && (stop.angle - contact).abs() < 1e-15),
            None => assert!(off < 1e-8, "extent = contact {off:+e}"),
        }
    }
}

// --- A flat parent ---

#[test]
fn a_fold_of_a_flat_parent_never_crosses() {
    // Every face lies in the table's plane, which contains the fold line: the
    // only contacts are on the axis and the only coincidences the start and
    // the landing, so flat-only use never stops (and costs little).
    let parents = campaign_parents(6, 12, 64, 10);
    let mut built = 0;
    for (i, parent) in parents.iter().enumerate().take(16) {
        let mut rng = Rng::new(0xf1a7 ^ i as u64);
        let Some(real) = real_motion(parent, &mut rng, &FLAT_PARENT) else {
            continue;
        };
        built += 1;
        let traced = trace(&real.motion, &FOLD).expect("traced");
        assert_eq!(traced.verdict.crossing, None, "parent {i}");
        assert!(
            traced.pairs.iter().all(|p| p.spans.is_empty()),
            "parent {i}"
        );
        // Every pair is two planes through the axis: none reaches the narrow
        // phase.
        let stats = traced.verdict.stats;
        assert_eq!(stats.axial_pairs, stats.pairs, "parent {i}");
        assert_eq!(stats.narrow, 0, "parent {i}");
    }
    assert!(built >= 6, "{built} flat motions built");
}
