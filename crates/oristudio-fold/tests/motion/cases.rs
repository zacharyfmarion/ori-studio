//! Named geometric cases, each with the verdict the plan's rules give it in
//! Fold's band, each in a general frame too, and each against sampling.

use std::f64::consts::PI;

use oristudio_fold::motion::{
    Axis, ContactClass, Crossing, CrossingPair, Feature, Motion, Polygon, Sense, Start, Tolerances,
    Touch, check, trace,
};
use oristudio_fold::random::Rng;
use oristudio_geometry::convex;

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
pub fn rigidly_moved(motion: &Motion, seed: u64) -> Motion {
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

/// A family of cases by name, each built from one length.
type Named = (&'static str, fn(f64) -> Motion);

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
/// turn, one of the two hinges moved off the axis by a little, or tilted (the
/// stationary one from its foot, the moving one about its middle).
fn near_axis(
    stationary_offset: f64,
    stationary_tilt: f64,
    moving_offset: f64,
    moving_tilt: f64,
) -> Motion {
    let y = |z: f64| moving_offset + moving_tilt * (z - 0.5);
    let (xb, xt) = (-stationary_offset, -stationary_offset - stationary_tilt);
    z_motion(
        PI,
        vec![poly(
            0,
            &[
                [0.0, y(0.1), 0.1],
                [0.4, y(0.1), 0.1],
                [0.4, y(0.9), 0.9],
                [0.0, y(0.9), 0.9],
            ],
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

/// The same motion with the axis given by another point of the same line,
/// `t` along it.
fn slid(motion: &Motion, t: f64) -> Motion {
    let d = motion.axis.direction;
    let length = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
    let p = motion.axis.point;
    Motion {
        axis: Axis {
            point: [
                p[0] + t * d[0] / length,
                p[1] + t * d[1] / length,
                p[2] + t * d[2] / length,
            ],
            direction: d,
        },
        ..motion.clone()
    }
}

#[test]
fn a_plane_within_tol_of_the_fold_line_is_on_it() {
    // Hinges up to TOL off the axis, or tilted so they stay within TOL of it
    // along the card: in Fold's band each card is on the fold line, so the
    // fold stops at exactly the standing card's angle (the coincidence's
    // footprint test), whichever point of the line names the axis. Near-exact
    // the tilted ones are general paper, and agree with sampling.
    let mut cases: Vec<(String, Motion)> =
        vec![("on the axis".into(), near_axis(0.0, 0.0, 0.0, 0.0))];
    // Just inside TOL rather than at it: exactly TOL off (and so exactly at
    // Edit's offset bar too) is decided by rounding once the frame or the
    // point naming the axis moves.
    for d in [5e-10, 2e-9, 1e-8, 1e-7, 9.99e-7] {
        cases.push((
            format!("stationary hinge {d:e} off"),
            near_axis(d, 0.0, 0.0, 0.0),
        ));
    }
    for t in [5e-10, 3e-9, 1e-8, 1e-7, 5e-7, 9e-7] {
        cases.push((
            format!("stationary hinge tilted {t:e}"),
            near_axis(0.0, t, 0.0, 0.0),
        ));
    }
    for d in [5e-10, 2e-9, 1e-8, 1e-7, 9.99e-7] {
        cases.push((
            format!("moving hinge {d:e} off"),
            near_axis(0.0, 0.0, d, 0.0),
        ));
    }
    // Tilted about its middle: within 0.36e-6 and 0.6e-6 of the axis at its
    // ends, although its plane turns 9e-7 and 1.5e-6 off the axis's direction.
    for t in [5e-7, 9e-7, 1.5e-6] {
        cases.push((
            format!("moving hinge tilted {t:e}"),
            near_axis(0.0, 0.0, 0.0, t),
        ));
    }
    for (label, motion) in &cases {
        for (label, motion) in framed(label, motion.clone(), 59) {
            for along in [0.0, 2.0, -1.5, 20.0, -20.0] {
                let label = format!("{label}, axis point {along} along");
                let stop = assert_stops(&slid(&motion, along), &FOLD, PI / 2.0, 1e-12, &label);
                assert_eq!(stop.pairs[0].start, Start::FaceOn, "{label}");
            }
            assert_samples_agree(&motion, &label);
        }
    }
    // Farther off along the card than TOL: general paper, which crosses the
    // standing card's paper beside the axis rather than face on.
    for (label, motion) in [
        (
            "stationary hinge tilted 3e-6",
            near_axis(0.0, 3e-6, 0.0, 0.0),
        ),
        ("moving hinge tilted 3e-6", near_axis(0.0, 0.0, 0.0, 3e-6)),
    ] {
        let stop = crossing(&motion, &FOLD).unwrap_or_else(|| panic!("{label}: no stop"));
        assert_ne!(stop.pairs[0].start, Start::FaceOn, "{label}: {stop:?}");
        crate::assert_samples_agree_in(&motion, label, &FOLD);
        assert_samples_agree(&motion, label);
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

/// [`card_through_a_roof`] with the roof a right-angled triangle in the
/// plane y = 0.5 whose tip, at mid height, pokes `poke` into the card's
/// footprint across its edge x = −0.1 when the card lies in that plane at a
/// quarter turn.
fn card_through_a_tip(poke: f64) -> Motion {
    let mut motion = card_through_a_roof(PI);
    motion.stationary = vec![poly(
        100,
        &[
            [-0.1 - poke, 0.5, 0.15],
            [-poke, 0.5, 0.05],
            [-poke, 0.5, 0.25],
        ],
    )];
    motion
}

/// A flap hinged on the z axis, in the plane y = 0, turning past a
/// right-angled triangle standing in the plane x = 0 (through the axis), its
/// tip poking `poke` into the flap's paper across its outer edge where the
/// two planes coincide, at a quarter turn.
fn flap_past_a_standing_tip(poke: f64) -> Motion {
    z_motion(
        PI,
        vec![poly(
            0,
            &[
                [0.0, 0.0, 0.1],
                [0.5, 0.0, 0.1],
                [0.5, 0.0, 0.6],
                [0.0, 0.0, 0.6],
            ],
        )],
        vec![poly(
            100,
            &[
                [0.0, 0.5 - poke, 0.35],
                [0.0, 0.6 - poke, 0.25],
                [0.0, 0.6 - poke, 0.45],
            ],
        )],
    )
}

#[test]
fn a_coplanar_moment_stops_the_fold_only_where_the_landing_sees_overlap() {
    // At a coincidence of planes strictly inside the turn, paper passes
    // through paper face on where the landing's own test sees it overlap: a
    // corner poking just past TOL into the other's paper stops the fold
    // there, one poking just under TOL touches. The same for an instant of
    // planes in general position and for two planes through the axis.
    let builds: [Named; 2] = [
        ("instant", card_through_a_tip),
        ("through the axis", flap_past_a_standing_tip),
    ];
    for (name, build) in builds {
        for (poke, stops) in [(1.1 * TOL, true), (0.9 * TOL, false), (5.0 * TOL, true)] {
            let label = format!("{name}, tip {:.1} TOL in", poke / TOL);
            let base = build(poke);
            assert_eq!(
                trace(&base, &FOLD)
                    .expect("traced")
                    .verdict
                    .stats
                    .axial_pairs,
                u64::from(name == "through the axis"),
                "{label}"
            );
            for (label, motion) in framed(&label, base, 101) {
                if stops {
                    let stop = assert_stops(&motion, &FOLD, PI / 2.0, 1e-9, &label);
                    assert_eq!(stop.pairs[0].start, Start::FaceOn, "{label}");
                } else {
                    assert_eq!(crossing(&motion, &FOLD), None, "{label}");
                }
                crate::assert_samples_agree_in(&motion, &label, &FOLD);
                assert_samples_agree(&motion, &label);
            }
        }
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

/// Fold's band.
const TOL: f64 = FOLD.shrink;

/// A footprint in a plane z = const turned by `phi` about the z axis, drawn
/// by dropping z, counter-clockwise.
fn flat_footprint(points: &[[f64; 3]], phi: f64) -> Vec<[f64; 2]> {
    let (s, c) = phi.sin_cos();
    let mut ring: Vec<[f64; 2]> = points
        .iter()
        .map(|p| [p[0] * c - p[1] * s, p[0] * s + p[1] * c])
        .collect();
    if convex::signed_area(&ring) < 0.0 {
        ring.reverse();
    }
    ring
}

/// The landing's own overlap test, `convex::penetration`, on a motion about
/// the z axis (`z_motion`, either sense) whose paper lies in one plane
/// z = const: its first moving polygon turned `phi` into the turn against its
/// first stationary one.
fn penetration_in_plane(motion: &Motion, phi: f64) -> f64 {
    let turn = match motion.sense {
        Sense::Positive => phi,
        Sense::Negative => -phi,
    };
    convex::penetration(
        &flat_footprint(&motion.moving[0].points, turn),
        &flat_footprint(&motion.stationary[0].points, 0.0),
    )
}

/// How far past TOL rounding alone may put the landing's penetration at an
/// in-plane stop: the stop is a closed-form root, good to a few ulps of the
/// angle, and the landing draws the footprints with rounding of its own, so
/// at the exact onset `convex::penetration` comes out within about 1e-16 of
/// TOL, either side. (Seen in these tests: TOL + 1.3e-16 at most, and as low
/// as TOL − 1.1e-14 where two roots within `tol.angle`, one angle, stood for
/// the onset and the earlier was kept.)
const LANDING_ROUNDING: f64 = 1e-9 * TOL;

/// The landing at an in-plane stop sees the paper touching, and a small
/// step past it overlapping: `convex::penetration` is TOL at the stop, up to
/// rounding, and past TOL `step` on.
fn assert_lands_touching(motion: &Motion, stop: f64, step: f64, label: &str) {
    let at = penetration_in_plane(motion, stop);
    let past = penetration_in_plane(motion, stop + step);
    println!(
        "{label}: penetration at the stop {stop:.12} is TOL {:+e}, {step:e} past it TOL {:+e}",
        at - TOL,
        past - TOL
    );
    assert!(
        at <= TOL + LANDING_ROUNDING,
        "{label}: penetration {at:e} at the stop {stop}"
    );
    assert!(
        past > TOL,
        "{label}: penetration {past:e} at {}",
        stop + step
    );
}

#[test]
fn paper_turning_in_its_own_plane_stops_edge_on_where_the_landing_sees_overlap() {
    // The stationary corner (0.15, 0.3) first meets the moving card's leading
    // edge (y = 0.1 in its own frame) at atan2(0.3, 0.15) − asin(0.1 / r), r
    // its distance from the axis, and reaches the bar inside it at
    // atan2(0.3, 0.15) − asin((0.1 − bar) / r): the landing's overlap starts
    // there (0.804405890 in Fold's band), and every other edge line is
    // reached far deeper. The stop is there, not where the shrunk footprints
    // first share paper (0.804410306, 2.4 TOL deep, which the landing
    // refuses).
    let (r, beta) = (0.15f64.hypot(0.3), 0.3f64.atan2(0.15));
    let onset = |bar: f64| beta - ((0.1 - bar) / r).asin();
    assert!((onset(TOL) - 0.804_405_890).abs() < 1e-9);
    let base = card_sliding_into_a_card(PI);
    let stop = assert_stops(&base, &FOLD, onset(TOL), 1e-12, "edge on").angle;
    assert!((stop - 0.804_410_306).abs() > 4e-6, "{stop}");
    assert_lands_touching(&base, stop, 1e-6, "edge on");
    for (label, motion) in framed("edge on", base, 41) {
        for (tol, bar) in [(FOLD, TOL), (COMPARE, COMPARE.shrink)] {
            let stop = assert_stops(&motion, &tol, onset(bar), 1e-11, &label);
            assert_eq!(stop.pairs[0].start, Start::EdgeOn, "{label}");
        }
        crate::assert_samples_agree_in(&motion, &label, &FOLD);
        assert_samples_agree(&motion, &label);
    }
}

/// A random hexagon turning in the plane z = 0.2 into a triangle in it (the
/// review's motion 148). Shrunk by Fold's band, the stationary triangle's
/// clipped ring ended in two corners 4e-17 apart, and clipping the moving
/// paper by that ring's 4e-17 edge, whose direction is rounding, once cut
/// away every bit of shared paper, so the slide-in went unseen. The overlap
/// test reads only the polygons' own corners and edge lines.
fn hexagon_into_a_triangle() -> Motion {
    z_motion(
        3.707442057966824,
        vec![poly(
            0,
            &[
                [0.6504102448377274, -0.13733498984064446, 0.2],
                [0.618304810331464, -0.11671954909263482, 0.2],
                [0.5398105649536709, -0.09545557315106132, 0.2],
                [0.4474020048449997, -0.0943466112963345, 0.2],
                [0.3120761383552785, -0.18406907266079847, 0.2],
                [0.36328154270538515, -0.22831162870476768, 0.2],
            ],
        )],
        vec![poly(
            100,
            &[
                [0.184368691139306, 0.23690475538338673, 0.2],
                [-0.09533389657662511, 0.3612270867056693, 0.2],
                [-0.09262296058278065, 0.11137746601773232, 0.2],
            ],
        )],
    )
}

#[test]
fn paper_turning_in_its_own_plane_is_cut_only_by_its_own_edges() {
    let base = hexagon_into_a_triangle();
    let translated = {
        let mut m = base.clone();
        for p in m.moving.iter_mut().chain(m.stationary.iter_mut()) {
            for q in &mut p.points {
                *q = [q[0] + 5.0, q[1] - 3.0, q[2] + 1.0];
            }
        }
        m.axis.point = [5.0, -3.0, 1.0];
        m
    };
    let mut stops = Vec::new();
    for (label, motion) in [
        ("hexagon", base.clone()),
        ("hexagon, translated", translated),
    ]
    .into_iter()
    .flat_map(|(label, m)| framed(label, m, 43))
    {
        let stop = assert_stops(&motion, &FOLD, 2.303_128, 1e-5, &label);
        assert_eq!(stop.pairs[0].start, Start::EdgeOn, "{label}");
        stops.push(stop.angle);
        crate::assert_samples_agree_in(&motion, &label, &FOLD);
    }
    // The frame no longer decides it.
    let spread = stops
        .iter()
        .fold(0.0f64, |w, &s| w.max((s - stops[0]).abs()));
    assert!(spread < 1e-9, "{stops:?}");
    assert_samples_agree(&base, "hexagon");
}

/// A right-angled corner turning in the plane z = 0.2, its tip 0.5 from the
/// axis and its bisector on the line from it, that dips across the bottom
/// edge of a card in that plane and back out: at φ = 1 its tip is `poke` past
/// the edge, its most. A moving corner against a stationary edge line.
fn corner_grazing_in_its_plane(poke: f64) -> Motion {
    let at_one = |x: f64, y: f64| {
        let (sin, cos) = (-1.0f64).sin_cos();
        [x * cos - y * sin, x * sin + y * cos, 0.2]
    };
    let bottom = 0.5 - poke;
    let card = |x: f64, y: f64| [x, y, 0.2];
    z_motion(
        PI,
        vec![poly(
            0,
            &[at_one(0.0, 0.5), at_one(-0.1, 0.4), at_one(0.1, 0.4)],
        )],
        vec![poly(
            100,
            &[
                card(-0.1, bottom),
                card(0.27, bottom),
                card(0.27, bottom + 0.25),
                card(-0.1, bottom + 0.25),
            ],
        )],
    )
}

/// A stationary right-angled tip at (0.5, 0, 0.2), its bisector along +x,
/// and a card in that plane turning past it, whose inner edge sweeps across
/// the tip: at φ = 1 the tip is `poke` past the edge, its most. A stationary
/// corner, read in the moving card's frame, against one of its edge lines.
/// The review's probe pokes `(1 + √2) TOL + 1e-7`: shrunk by TOL, its tip is
/// 1e-7 past the card's inner edge shrunk by TOL.
fn tip_grazing_a_turning_card(poke: f64) -> Motion {
    let inner = 0.5 - poke;
    let card = |u: f64, v: f64| {
        let (sin, cos) = (-1.0f64).sin_cos();
        [u * cos - v * sin, u * sin + v * cos, 0.2]
    };
    z_motion(
        PI,
        vec![poly(
            0,
            &[
                card(inner, -0.15),
                card(inner + 0.2, -0.15),
                card(inner + 0.2, 0.15),
                card(inner, 0.15),
            ],
        )],
        vec![poly(
            100,
            &[[0.5, 0.0, 0.2], [0.4, 0.1, 0.2], [0.4, -0.1, 0.2]],
        )],
    )
}

/// Where a tip 0.5 from the axis that pokes `poke` past an edge at φ = 1, its
/// most, comes `bar` past it, going in and coming out: its depth past the
/// edge is `poke − 0.5 (1 − cos(φ − 1))`.
fn graze_onset(poke: f64, bar: f64) -> [f64; 2] {
    let half = (1.0 - 2.0 * (poke - bar)).acos();
    [1.0 - half, 1.0 + half]
}

#[test]
fn a_corner_grazing_paper_in_its_own_plane_stops_where_the_landing_sees_overlap() {
    // A corner dipping across an edge in the plane both lie in stops the
    // fold where its tip comes TOL past the edge, the landing's own overlap
    // onset, whether the corner turns past the edge or the edge past the
    // corner; one that never comes TOL past it touches. The review's probe
    // starts to overlap at 0.997538932, where it now stops; the shrunk
    // footprints first shared paper at 0.999367544, 1.8e-3 rad later, every
    // landing between them refused.
    let review = (1.0 + std::f64::consts::SQRT_2) * TOL + 1e-7;
    let [onset, _] = graze_onset(review, TOL);
    assert!((onset - 0.997_538_932).abs() < 1e-9, "{onset}");
    let builds: [Named; 2] = [
        ("corner", corner_grazing_in_its_plane),
        ("tip", tip_grazing_a_turning_card),
    ];
    for (name, build) in builds {
        for poke in [0.9 * TOL, 1.1 * TOL, review, 40.0 * TOL] {
            let [enter, _] = graze_onset(poke, TOL);
            let label = format!("{name} poking {:.3} TOL", poke / TOL);
            let base = build(poke);
            if poke > TOL {
                let stop = assert_stops(&base, &FOLD, enter, 1e-12, &label).angle;
                assert_lands_touching(&base, stop, 1e-6, &label);
            }
            for (label, motion) in framed(&label, base, 79) {
                if poke > TOL {
                    let stop = assert_stops(&motion, &FOLD, enter, 1e-9, &label);
                    let pair = CrossingPair {
                        moving: 0,
                        stationary: 100,
                        start: Start::EdgeOn,
                    };
                    assert_eq!(stop.pairs, vec![pair], "{label}");
                } else {
                    assert_eq!(crossing(&motion, &FOLD), None, "{label}");
                }
                // Paper in one plane never touches genuinely.
                assert_eq!(touch(&motion, &FOLD), None, "{label}");
                crate::assert_samples_agree_in(&motion, &label, &FOLD);
                assert_samples_agree(&motion, &label);
            }
        }
    }
    // A check that missed the graze, or stopped where the shrunk footprints
    // first share paper, fails the comparison in Fold's band: the oracle sees
    // the paper overlap at poses before its stop.
    let motion = tip_grazing_a_turning_card(review);
    let late = 0.999_367_544;
    let stopping_late = |t: &mut oristudio_fold::motion::Trace| {
        for pair in &mut t.pairs {
            for span in &mut pair.spans {
                span.start = late;
            }
        }
        if let Some(c) = &mut t.verdict.crossing {
            c.angle = late;
        }
    };
    let missing = |t: &mut oristudio_fold::motion::Trace| {
        for pair in &mut t.pairs {
            pair.spans.clear();
        }
        t.verdict.crossing = None;
    };
    for (name, change) in [
        (
            "late",
            &stopping_late as &dyn Fn(&mut oristudio_fold::motion::Trace),
        ),
        ("missed", &missing),
    ] {
        let (mut traced, sampled) = crate::compare::run(&motion, crate::POSES, &FOLD).expect("ran");
        change(&mut traced);
        let tally = crate::compare::tally(&motion, &traced, &sampled, name, &FOLD);
        assert!(
            !tally.overlap_before_stop.is_empty(),
            "{name}: {}",
            tally.summary()
        );
    }
}

/// Two cards in planes each leaning `lean` off perpendicular to the axis, in
/// directions a quarter turn apart: the moving one along y, the stationary
/// one along x. Their normals are within Edit's parallel bar only over a
/// stretch of the turn about π/2 (for leans past half the bar), wide when the
/// leans are small. `stacked` puts the stationary card under the moving one
/// at the start; otherwise the moving card slides into it edge on.
fn leaning_cards(lean: f64, stacked: bool) -> Motion {
    let moving = |x: f64, y: f64| [x, y, 0.2 + lean * y];
    let stationary = |x: f64, y: f64| [x, y, 0.2 - lean * x];
    let (x0, x1, y0, y1) = if stacked {
        (0.4, 0.7, -0.3, 0.3)
    } else {
        (-0.15, 0.15, 0.3, 0.6)
    };
    z_motion(
        PI,
        vec![poly(
            0,
            &[
                moving(0.3, -0.1),
                moving(0.6, -0.1),
                moving(0.6, 0.1),
                moving(0.3, 0.1),
            ],
        )],
        vec![poly(
            100,
            &[
                stationary(x0, y0),
                stationary(x1, y0),
                stationary(x1, y1),
                stationary(x0, y1),
            ],
        )],
    )
}

/// Where the normals of [`leaning_cards`] come within Edit's bar, each side of
/// π/2: `2 lean² (1 − cos ψ) = sin²(bar)`, as `ψ = 2 asin(sin(bar) / 2 lean)`
/// (none past it: within the bar at every turn).
fn leaning_stretch(lean: f64, bar: f64) -> Option<f64> {
    let half = bar.sin() / (2.0 * lean.sin() * lean.cos());
    (half < 1.0).then(|| 2.0 * half.asin())
}

/// Where the corner (0.15, 0.3) of the cards of [`leaning_cards`] and
/// [`at_the_offset_bar`] comes `bar` inside the moving card's leading edge,
/// y = 0.1 in its own frame: the landing's overlap onset, past the bar
/// (`paper_turning_in_its_own_plane_stops_edge_on_where_the_landing_sees_overlap`).
/// Leaning planes that Edit's test holds coplanar change the corner's
/// distance to that edge's line by their lean times their gap, a part in
/// 10¹⁴ here, so the onset is the flat cards' to well within 1e-11.
fn card_onset(bar: f64) -> f64 {
    0.3f64.atan2(0.15) - ((0.1 - bar) / 0.15f64.hypot(0.3)).asin()
}

#[test]
fn planes_leaning_off_perpendicular_are_judged_where_edits_test_holds() {
    let slide_in = 0.3f64.atan2(0.15) - (0.1 / 0.15f64.hypot(0.3)).asin();
    let onset = card_onset(TOL);
    // Per lean: whether the stacked cards still overlap where their planes
    // come to coincide (they part at about 0.9).
    for (lean, shared_at_entry) in [
        (3e-8, false),
        (4.5e-8, false),
        (5.5e-8, false),
        (9e-8, true),
        (2e-7, false),
    ] {
        // Where Edit's test starts to hold: at the start for the three
        // smallest leans (it holds over the whole turn). Planes this near
        // perpendicular make it touchy: a normal's last bit moves it by about
        // 1e-9 rad here, so a rigid move of the whole motion does too.
        let entry = leaning_stretch(lean, FOLD.parallel).map_or(0.0, |h| (PI / 2.0 - h).max(0.0));
        let near_entry = |angle: f64| (angle - entry).abs() < 1e-7;
        // Sliding in edge on where the footprints meet, when Edit's test holds
        // there; otherwise stopped where the planes come to coincide over the
        // paper the footprints already share.
        let label = format!("slide-in, lean {lean:e}");
        for (label, motion) in framed(&label, leaning_cards(lean, false), 71) {
            let stop = crossing(&motion, &FOLD).unwrap_or_else(|| panic!("{label}: no stop"));
            if entry < slide_in {
                // Where the landing first sees the paper overlap, past TOL,
                // not where the footprints first meet (`slide_in`, 3e-6 rad
                // earlier).
                assert!((stop.angle - onset).abs() < 1e-11, "{label}: {stop:?}");
                assert!(stop.angle - slide_in > 2e-6, "{label}: {stop:?}");
                assert_eq!(stop.pairs[0].start, Start::EdgeOn, "{label}");
            } else {
                assert!(near_entry(stop.angle), "{label}: {stop:?} not {entry}");
                assert_eq!(stop.pairs[0].start, Start::FaceOn, "{label}");
            }
            crate::assert_samples_agree_in(&motion, &label, &FOLD);
        }
        // Stacked from the start: coplanar there, a layer sliding over another
        // (no stop); coplanar only later, stopped where the planes come to
        // coincide if the paper still overlaps there. Sampling sees the same:
        // stacked at the start exactly when Edit's test holds there, and,
        // where the fold stops, stacked just after the stretch starts and not
        // just before.
        let label = format!("stacked, lean {lean:e}");
        for (label, motion) in framed(&label, leaning_cards(lean, true), 73) {
            let traced = trace(&motion, &FOLD).expect("traced");
            let seen = |phi: f64| {
                let tol = crate::compare::sample_tolerances(&FOLD);
                oracle::seen_at(&motion, 0, 0, phi, &tol)
            };
            assert_eq!(seen(0.0) == Some(Seen::Stacked), entry == 0.0, "{label}");
            match traced.verdict.crossing {
                None => assert!(entry == 0.0 || !shared_at_entry, "{label}: no stop"),
                Some(stop) => {
                    assert!(entry > 0.0 && shared_at_entry, "{label}: {stop:?}");
                    assert!(near_entry(stop.angle), "{label}: {stop:?} not {entry}");
                    assert_eq!(stop.pairs[0].start, Start::FaceOn, "{label}");
                    assert_ne!(seen(entry - 1e-4), Some(Seen::Stacked), "{label}");
                    assert_eq!(seen(entry + 1e-4), Some(Seen::Stacked), "{label}");
                }
            }
            assert_eq!(traced.pairs[0].sliding, entry == 0.0, "{label}");
            crate::assert_samples_agree_in(&motion, &label, &FOLD);
        }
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
        assert!(traced.pairs[0].sliding);
        assert_eq!(traced.pairs[0].in_plane, vec![[0.0, PI]]);
    }
    let tally = assert_samples_agree(&motion, "sliding");
    assert_eq!(tally.sliding_pairs, 1);
}

/// A card turning in the plane z = 0.2 over a card in that plane that it
/// overlaps along a strip `w` wide as the turn starts: the moving card is
/// [0.3, 0.6] × [−0.1, 0.1], the stationary one [0.3, 0.6] × [0.1 − w, 0.4].
/// Turned the positive way the moving card slides further onto the other;
/// the other way, off it.
fn strip_stacked_in_its_plane(w: f64, sense: Sense) -> Motion {
    let card = |y0: f64, y1: f64| {
        [
            [0.3, y0, 0.2],
            [0.6, y0, 0.2],
            [0.6, y1, 0.2],
            [0.3, y1, 0.2],
        ]
    };
    Motion {
        sense,
        ..z_motion(
            PI,
            vec![poly(0, &card(-0.1, 0.1))],
            vec![poly(100, &card(0.1 - w, 0.4))],
        )
    }
}

/// Where the moving card of [`strip_stacked_in_its_plane`], turned the
/// positive way, first overlaps the stationary one by the landing's test at
/// the bar `bar`: the later of its corner (0.6, 0.1) rising `bar` above the
/// stationary card's bottom edge, `y = 0.1 − w`, and the stationary corner
/// (0.6, 0.1 − w) sinking `bar` inside its own top edge, `y = 0.1` in its
/// frame. Every other edge line is reached far deeper.
fn strip_onset(w: f64, bar: f64) -> f64 {
    let rise = ((0.1 - w + bar) / 0.6f64.hypot(0.1)).asin() - 0.1f64.atan2(0.6);
    let sink = (0.1 - w).atan2(0.6) - ((0.1 - bar) / 0.6f64.hypot(0.1 - w)).asin();
    rise.max(sink)
}

#[test]
fn a_layer_folds_order_holds_slides_however_thin_the_overlap() {
    // Fold's layer order holds two faces in one plane whose images reach more
    // than TOL into each other (`convex::overlaps`), and a layer it holds as
    // the turn starts slides over its stack, which the order decides: strips
    // 1.2, 1.5 and 1.9 TOL wide slide with no stop either way, although the
    // shrunk footprints share paper only past 2 TOL. Paper the order does not
    // hold, a strip of 0.8 or 0.9 TOL, is touching: turned onto the other
    // card it stops where the slide takes it past TOL, about
    // (TOL − w) / 0.6 into the turn, and turned off it never does.
    let footprint = |y0: f64, y1: f64| vec![[0.3, y0], [0.6, y0], [0.6, y1], [0.3, y1]];
    let tol = crate::compare::sample_tolerances(&FOLD);
    let stacked = |yes: bool| Some(if yes { Seen::Stacked } else { Seen::Flush });
    for k in [0.8, 0.9, 1.2, 1.5, 1.9, 2.002, 3.0] {
        let w = k * FOLD.shrink;
        let held = convex::overlaps(&footprint(-0.1, 0.1), &footprint(0.1 - w, 0.4));
        assert_eq!(held, k > 1.0, "{k} TOL");
        for sense in [Sense::Positive, Sense::Negative] {
            let label = format!("strip {k} TOL wide, {sense:?}");
            let base = strip_stacked_in_its_plane(w, sense);
            let stops = !held && sense == Sense::Positive;
            if stops {
                let onset = strip_onset(w, TOL);
                assert!(
                    (onset - (1.0 - k) * TOL / 0.6).abs() < 1e-3 * onset,
                    "{onset}"
                );
                let stop = assert_stops(&base, &FOLD, onset, 1e-12, &label).angle;
                assert_lands_touching(&base, stop, 1e-7, &label);
            }
            for (label, motion) in framed(&label, base, 89) {
                let traced = trace(&motion, &FOLD).expect("traced");
                assert_eq!(traced.pairs[0].in_plane, vec![[0.0, PI]], "{label}");
                assert_eq!(traced.pairs[0].sliding, held, "{label}");
                if stops {
                    let stop = assert_stops(&motion, &FOLD, strip_onset(w, TOL), 1e-9, &label);
                    let pair = CrossingPair {
                        moving: 0,
                        stationary: 100,
                        start: Start::EdgeOn,
                    };
                    assert_eq!(stop.pairs, vec![pair], "{label}");
                } else {
                    assert_eq!(crossing(&motion, &FOLD), None, "{label}");
                }
                crate::assert_samples_agree_in(&motion, &label, &FOLD);
                assert_samples_agree(&motion, &label);
            }
        }
        // Sampling's own view at the start: overlapping past TOL.
        let motion = strip_stacked_in_its_plane(w, Sense::Positive);
        assert_eq!(
            oracle::seen_at(&motion, 0, 0, 0.0, &tol),
            stacked(held),
            "{k} TOL"
        );
    }
}

/// The review's probe P4: a card [0.3, 0.6] × [−0.1, 0.1] in the plane
/// z = 0.2 stacked on a card [0.3, 0.6] × [0.05, 0.3] in it (an overlap 0.05
/// wide), turned the negative way through `extent`: it slides off its stack
/// at once, and comes back round onto it from the other side.
fn sliding_off_and_round_again(extent: f64) -> Motion {
    let card = |y0: f64, y1: f64| {
        [
            [0.3, y0, 0.2],
            [0.6, y0, 0.2],
            [0.6, y1, 0.2],
            [0.3, y1, 0.2],
        ]
    };
    Motion {
        sense: Sense::Negative,
        ..z_motion(
            extent,
            vec![poly(0, &card(-0.1, 0.1))],
            vec![poly(100, &card(0.05, 0.3))],
        )
    }
}

#[test]
fn a_sliding_layer_that_comes_apart_and_meets_its_stack_again_stops_there() {
    // Stacked at the start: the layer order's, until the moving card has slid
    // off. Its stack's corner (0.3, 0.3) then comes back TOL inside the moving
    // card's bottom edge (y = −0.1 in its frame) after a turn of 2π − χ,
    // `0.3√2 cos(χ + π/4) = TOL − 0.1`: a new overlap, which stops the fold
    // edge on there. Every other edge line is reached far deeper.
    let chi = ((TOL - 0.1) / (0.3 * std::f64::consts::SQRT_2)).acos() - PI / 4.0;
    let meets = 2.0 * PI - chi;
    assert!((meets - 5.26).abs() < 0.01, "{meets}");
    for extent in [3.0, 5.0, 6.0, 6.2] {
        let base = sliding_off_and_round_again(extent);
        let label = format!("round again, extent {extent}");
        if extent > meets {
            let stop = assert_stops(&base, &FOLD, meets, 1e-12, &label).angle;
            assert_lands_touching(&base, stop, 1e-6, &label);
        }
        for (label, motion) in framed(&label, base, 97) {
            let traced = trace(&motion, &FOLD).expect("traced");
            assert!(traced.pairs[0].sliding, "{label}");
            if extent > meets {
                let stop = assert_stops(&motion, &FOLD, meets, 1e-9, &label);
                assert_eq!(stop.pairs[0].start, Start::EdgeOn, "{label}");
            } else {
                assert_eq!(traced.verdict.crossing, None, "{label}");
            }
            crate::assert_samples_agree_in(&motion, &label, &FOLD);
            assert_samples_agree(&motion, &label);
        }
    }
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

/// A moving triangle whose tip, a corner of angle `alpha`, circles the axis at
/// radius 0.5 in the plane z = 0.1 and dips `dip` into a square tangent to
/// the circle at φ = 1 (the review's corner families). Its bisector is
/// horizontal, turned `skew` off the line from the tip to the axis, and its
/// plane is turned `chi` about the bisector from the vertical: square to the
/// axis at `chi` = π/2.
fn corner_of_angle_dipping(alpha: f64, skew: f64, chi: f64, dip: f64) -> Motion {
    let tip = [0.5, 0.0, 0.1];
    let half = 0.5 * alpha;
    let (s, c) = skew.sin_cos();
    let bisector = [-c, -s, 0.0];
    let across = [s * chi.sin(), -c * chi.sin(), chi.cos()];
    let side = 0.3;
    let corner = |sign: f64| -> [f64; 3] {
        std::array::from_fn(|k| {
            tip[k] + side * (half.cos() * bisector[k] + sign * half.sin() * across[k])
        })
    };
    let mut motion = corner_dipping(dip);
    motion.moving = vec![poly(0, &[tip, corner(1.0), corner(-1.0)])];
    motion
}

/// The deepest dip of [`corner_of_angle_dipping`]'s tip that still only
/// touches, in Fold's band: crossing is the interiors' (each polygon shrunk
/// by TOL), and the triangle's interior has its tip `TOL / sin(α/2)` inside
/// the corner along the bisector, so the paper crosses once that point's
/// circle about the axis reaches the face. With the bisector on the line
/// from the axis (no skew) that is a dip of `TOL / sin(α/2)`, the module's
/// table; skewed, the interior's tip is nearer the axis by less than that,
/// and the corner touches only less deep.
fn deepest_touch(alpha: f64, skew: f64) -> f64 {
    let inside = FOLD.shrink / (0.5 * alpha).sin();
    let (s, c) = skew.sin_cos();
    0.5 - (0.5 - inside * c).hypot(inside * s)
}

#[test]
fn a_dip_shallower_than_tol_is_a_touch_and_a_deeper_one_a_crossing() {
    // In and out again on the same side: shallower than TOL a touch, deeper a
    // crossing from where the corner first reaches the face's plane. Depth is
    // the interiors' (each shrunk by TOL), so this 65° corner touches until
    // its shrunk tip, 1.87e-6 inside it, is through the face: still a touch
    // 1.8e-6 deep, a crossing 2e-6 deep (the module's "Crossing is the
    // interiors'").
    assert!((deepest_touch(0.4286f64.acos(), 0.0) - 1.87e-6).abs() < 1e-8);
    for dip in [1e-8, 5e-7, 1.5e-6, 1.8e-6] {
        for (label, motion) in framed(&format!("dip {dip:e}"), corner_dipping(dip), 17) {
            assert_eq!(crossing(&motion, &FOLD), None, "{label}");
            let t = touch(&motion, &FOLD).unwrap_or_else(|| panic!("{label}: it touches"));
            assert!((t.angle - 1.0).abs() < 3e-3, "{label}: {t:?}");
        }
    }
    for dip in [2e-6, 5e-6, 1e-5f64, 1e-3] {
        let expected = 1.0 - (1.0 - 2.0 * dip).acos();
        for (label, motion) in framed(&format!("dip {dip:e}"), corner_dipping(dip), 19) {
            let stop = assert_stops(&motion, &FOLD, expected, 1e-9, &label);
            assert_eq!(stop.pairs[0].start, Start::Contact, "{label}");
        }
    }
    // The module's table, `TOL / sin(α/2)`: for each corner, its plane turned
    // 0.7 off the vertical, 1% shallower than its deepest touch touches, and
    // 1% deeper crosses, stopping where the corner first meets the face. The
    // table's entries in TOL, to its one decimal.
    for (degrees, in_tol) in [
        (90.0f64, 1.4),
        (65.0, 1.9),
        (30.0, 3.9),
        (22.5, 5.1),
        (10.0, 11.5),
        (5.0, 22.9),
        (2.0, 57.3),
    ] {
        let alpha = degrees.to_radians();
        let deepest = deepest_touch(alpha, 0.0);
        assert!(
            (deepest / FOLD.shrink - in_tol).abs() < 0.051,
            "{degrees}°: {deepest:e}"
        );
        let label = format!("{degrees}° corner");
        let touching = corner_of_angle_dipping(alpha, 0.0, 0.7, 0.99 * deepest);
        assert_eq!(
            crossing(&touching, &FOLD),
            None,
            "{label}, 0.99 × its deepest"
        );
        let crossing_dip = 1.01 * deepest;
        let expected = 1.0 - (1.0 - 2.0 * crossing_dip).acos();
        let stop = assert_stops(
            &corner_of_angle_dipping(alpha, 0.0, 0.7, crossing_dip),
            &FOLD,
            expected,
            1e-9,
            &format!("{label}, 1.01 × its deepest"),
        );
        assert_eq!(stop.pairs[0].start, Start::Contact, "{label}");
    }
    // Near-exact, every one of them against sampling.
    for dip in [1e-11, 5e-11, 2e-10, 1e-9, 1e-7, 1e-5, 1e-3] {
        assert_samples_agree(&corner_dipping(dip), &format!("dip {dip:e}"));
    }
}

/// One of [`skewed_corner_family`].
pub struct SkewedCorner {
    pub label: String,
    pub motion: Motion,
    /// How far the tip dips into the face.
    pub dip: f64,
    /// That dip over the deepest that only touches ([`deepest_touch`]).
    pub times: f64,
}

/// The review's skewed corners: corners of 2°, 4°, 10° and 30° whose bisector
/// is up to 1.1 rad off the line from the axis, square to the axis or turned
/// 0.7 off the vertical, each dipping 0.9 to 2.2 times as deep as it can and
/// still only touch. Skewed, the depth of the dip and the length of the chord
/// the interiors share peak at different turns.
pub fn skewed_corner_family() -> Vec<SkewedCorner> {
    let mut out = Vec::new();
    for (degrees, skews) in [
        (2.0f64, [0.0, 0.4, 0.8, 1.1]),
        (4.0, [0.0, 0.4, 0.8, 1.1]),
        (10.0, [0.0, 0.4, 0.8, 1.1]),
        // Skewed farther, the 30° corner's far corner circles outside the
        // tip's circle and meets the face first.
        (30.0, [0.0, 0.4, 0.8, 0.9]),
    ] {
        let alpha = degrees.to_radians();
        for skew in skews {
            let deepest = deepest_touch(alpha, skew);
            for chi in [PI / 2.0, 0.7] {
                for times in [0.9, 0.99, 1.01, 1.1, 1.3, 1.6, 2.2] {
                    let dip = times * deepest;
                    out.push(SkewedCorner {
                        label: format!(
                            "{degrees}° corner, skew {skew}, χ {chi:.3}, {times} × its deepest"
                        ),
                        motion: corner_of_angle_dipping(alpha, skew, chi, dip),
                        dip,
                        times,
                    });
                }
            }
        }
    }
    out
}

/// The review's motion r1d, as it gave it: a 2° corner square to the axis,
/// its bisector 0.8 rad off the line from the axis, dipping 5.381773769e-5
/// into the square of [`corner_dipping`]. With `card`, also the motion r1late:
/// a card hinged on the axis below them, and a wall through the axis that it
/// meets face on at 1.0714.
pub fn skewed_corner_review(card: bool) -> Motion {
    let mut motion = corner_dipping(5.381773769e-5);
    motion.moving = vec![poly(
        0,
        &[
            [0.5, 0.0, 0.1],
            [0.2947756977553647, -0.21882181282541868, 0.1],
            [0.28726394372018105, -0.21152628762995324, 0.1],
        ],
    )];
    if card {
        let at = |r: f64, z: f64| {
            let wall: f64 = 1.0714;
            [r * wall.cos(), r * wall.sin(), z]
        };
        motion.moving.push(poly(
            1,
            &[
                [0.2, 0.0, -0.5],
                [0.4, 0.0, -0.5],
                [0.4, 0.0, -0.3],
                [0.2, 0.0, -0.3],
            ],
        ));
        motion.stationary.push(poly(
            101,
            &[
                at(0.25, -0.5),
                at(0.45, -0.5),
                at(0.45, -0.3),
                at(0.25, -0.3),
            ],
        ));
    }
    motion
}

#[test]
fn a_skewed_corner_crosses_once_its_interior_is_through() {
    // The review's motion. Its interior's tip, 57.3 TOL inside the corner
    // along the bisector, is 39.9 TOL nearer the axis than the tip, so with
    // the tip 53.8 TOL through the face the interiors cross from 0.9926 to
    // 1.0075, and the fold stops where the tip first meets the face. The
    // review found that a bar on the length of the chord the interiors share
    // (longer than TOL) held only from 1.00004 to 1.00024, where the check
    // never read it: it found no crossing, and with the card it stopped at
    // the wall instead.
    let dip = 5.381773769e-5f64;
    let tip_meets = 1.0 - (1.0 - 2.0 * dip).acos();
    let deepest = deepest_touch(2f64.to_radians(), 0.8);
    assert!((deepest / FOLD.shrink - 39.9).abs() < 0.05, "{deepest:e}");
    let tol = crate::compare::sample_tolerances(&FOLD);
    let seen = |phi: f64| oracle::seen_at(&skewed_corner_review(false), 0, 0, phi, &tol);
    assert!(matches!(seen(0.992), Some(Seen::Open { .. })));
    assert_eq!(seen(0.993), Some(Seen::Deep));
    assert_eq!(seen(1.0), Some(Seen::Deep));
    assert_eq!(seen(1.0075), Some(Seen::Deep));
    assert!(matches!(seen(1.0076), Some(Seen::Open { .. })));
    for card in [false, true] {
        let motion = skewed_corner_review(card);
        let label = if card { "r1late" } else { "r1d" };
        for (label, motion) in framed(label, motion.clone(), 83) {
            let stop = assert_stops(&motion, &FOLD, tip_meets, 1e-9, &label);
            assert_eq!(
                stop.pairs,
                vec![CrossingPair {
                    moving: 0,
                    stationary: 100,
                    start: Start::Contact
                }],
                "{label}"
            );
        }
        if card {
            // The card alone stops at the wall, face on.
            let traced = trace(&motion, &FOLD).expect("traced");
            let wall = traced
                .pairs
                .iter()
                .find(|p| (p.moving, p.stationary) == (1, 101))
                .and_then(|p| p.spans.first())
                .expect("the card meets the wall");
            assert!((wall.start - 1.0714).abs() < 1e-12, "{wall:?}");
            assert_eq!(wall.how, Start::FaceOn);
        }
        crate::assert_samples_agree_at(&motion, label, &FOLD, 36_000);
    }
    // The family: a dip deeper than its deepest touch stops where the tip
    // first meets the face, a shallower one only touches there, and every
    // fourth one agrees with sampling at 36,000 poses (the ignored comparison
    // runs all of them).
    let family = skewed_corner_family();
    assert_eq!(family.len(), 224);
    for (k, corner) in family.iter().enumerate() {
        let (label, motion) = (&corner.label, &corner.motion);
        let tip_meets = 1.0 - (1.0 - 2.0 * corner.dip).acos();
        if corner.times > 1.0 {
            let stop = assert_stops(motion, &FOLD, tip_meets, 1e-9, label);
            assert_eq!(stop.pairs[0].start, Start::Contact, "{label}");
        } else {
            assert_eq!(crossing(motion, &FOLD), None, "{label}");
            let t = touch(motion, &FOLD).unwrap_or_else(|| panic!("{label}: it touches"));
            assert!((t.angle - tip_meets).abs() < 1e-9, "{label}: {t:?}");
        }
        if k % 4 == 0 {
            crate::assert_samples_agree_at(motion, label, &FOLD, 36_000);
        }
    }
}

/// A quadrilateral whose tip A circles the axis at radius 0.5 and dips `dip`
/// into the square of [`corner_dipping`], with a second corner B trailing it
/// by `delta` at radius 0.5 − `inset`, so that B's contacts fall inside A's
/// dip; its plane slopes by `slope` (the review's family E5). None when the
/// four corners are not a convex polygon the check takes.
pub fn trailing_corner_dip(dip: f64, delta: f64, inset: f64, slope: f64) -> Option<Motion> {
    let height = |x: f64| 0.1 + (0.5 - x) * slope.tan();
    let rb = 0.5 - inset;
    let corners = [
        [0.5, 0.0],
        [0.2, 0.12],
        [0.2, -0.15],
        [rb * delta.cos(), -rb * delta.sin()],
    ];
    let mut motion = corner_dipping(dip);
    motion.moving = vec![poly(0, &corners.map(|[x, y]| [x, y, height(x)]))];
    check(&motion, &FOLD).ok().map(|_| motion)
}

/// The review's family E5: dips of 2e-6 to 2e-5, the trailing corner a sixth
/// to two whole dips behind, on A's circle or up to 3e-6 inside it, the plane
/// sloping 0.3 or 1 rad.
pub fn trailing_corner_family() -> Vec<(String, Motion)> {
    let mut out = Vec::new();
    for dip in [2e-6f64, 3e-6, 4e-6, 5e-6, 7e-6, 1e-5, 2e-5] {
        // A's half dip, as an angle of the turn.
        let window = (1.0 - 2.0 * dip).acos();
        for k in 1..=12 {
            let delta = window * f64::from(k) / 6.0;
            for inset in [0.0, 1e-7, 1e-6, 3e-6] {
                for slope in [0.3, 1.0] {
                    if let Some(motion) = trailing_corner_dip(dip, delta, inset, slope) {
                        out.push((
                            format!(
                                "dip {dip:e}, B {delta:.3e} behind, {inset:e} in, slope {slope}"
                            ),
                            motion,
                        ));
                    }
                }
            }
        }
    }
    out
}

#[test]
fn a_corner_trailing_inside_a_dip_does_not_delay_the_stop() {
    // A's tip meets the face at 0.99717 and its interior crosses deep from
    // about 0.998; B, 1.4e-3 behind, meets the face only at 0.99859. The
    // piece between the two contacts crosses in its later part only, which the
    // interiors' own contacts find: the fold stops where A first meets the
    // face, not at B.
    let motion = trailing_corner_dip(2e-6, 1.414_213_562e-3, 0.0, 0.3).expect("a motion");
    let a_meets = 1.0 - (1.0 - 2.0 * 2e-6f64).acos();
    for (label, motion) in framed("trailing corner", motion.clone(), 79) {
        let stop = assert_stops(&motion, &FOLD, a_meets, 1e-9, &label);
        assert_eq!(stop.pairs[0].start, Start::Contact, "{label}");
    }
    crate::assert_samples_agree_at(&motion, "trailing corner", &FOLD, 36_000);
    // Every eighth of the family at 36,000 poses; the ignored comparison runs
    // all of it.
    let family = trailing_corner_family();
    assert!(family.len() > 600, "{} motions", family.len());
    for (label, motion) in family.iter().step_by(8) {
        crate::assert_samples_agree_at(motion, label, &FOLD, 36_000);
    }
}

/// A card in the plane z = 0.2 turning in it past a card leaning `lean`
/// towards `towards` and lifted `lift` (the review's family E3). Edit's angle
/// bar holds at every turn; its offset bar holds where the leaning card's
/// height under the moving card's centroid stays within the contact band.
pub fn at_the_offset_bar(lean: f64, towards: f64, lift: f64) -> Motion {
    let (s, c) = towards.sin_cos();
    let stationary = |x: f64, y: f64| [x, y, 0.2 + lift + lean * (c * x + s * y)];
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
                stationary(-0.15, 0.3),
                stationary(0.15, 0.3),
                stationary(0.15, 0.6),
                stationary(-0.15, 0.6),
            ],
        )],
    )
}

/// The review's family E3: leans of 0, 5e-8 and 9e-8 towards eight
/// directions, lifted 1e-6 ± 3e-8 above or below in steps of 2.5e-9 (every
/// `stride`-th of the 25 steps).
pub fn offset_bar_family(stride: usize) -> Vec<(String, Motion)> {
    let mut out = Vec::new();
    for towards in [0.0, 0.8, 1.6, 2.4, 3.2, 4.0, 4.8, 5.6] {
        for k in (-12..=12).step_by(stride) {
            let lift = FOLD.contact + f64::from(k) * 2.5e-9;
            for lean in [0.0, 5e-8, 9e-8] {
                for side in [1.0, -1.0] {
                    out.push((
                        format!("lean {lean:e} towards {towards}, lift {:+e}", side * lift),
                        at_the_offset_bar(lean, towards, side * lift),
                    ));
                }
            }
        }
    }
    out
}

#[test]
fn paper_at_edits_offset_bar_is_judged_where_edits_test_holds() {
    // The offset of a leaning card from the moving one's plane crosses Edit's
    // bar as the moving card turns, so the planes coincide over parts of the
    // turn only. Every part is found exactly, and the edge-on and face-on
    // rules hold across it: sampling agrees in Fold's band on all 1,200 of
    // the review's motions.
    let (mut partial, mut edge_on, mut face_on) = (0, 0, 0);
    for (label, motion) in offset_bar_family(1) {
        let (tally, traced) = crate::compared(&motion, &label, &FOLD);
        assert_eq!(tally.bugs(), 0, "{label}: {}", tally.summary());
        let pair = traced.pairs.first();
        partial +=
            usize::from(pair.is_some_and(|p| p.in_plane.iter().any(|s| s[0] > 0.0 || s[1] < PI)));
        match traced.verdict.crossing.map(|c| c.pairs[0].start) {
            Some(Start::EdgeOn) => edge_on += 1,
            Some(Start::FaceOn) => face_on += 1,
            _ => {}
        }
    }
    println!(
        "at Edit's offset bar: {partial} motions coincide over part of the turn; {edge_on} stop \
         edge on, {face_on} face on"
    );
    assert!(
        partial > 50 && edge_on > 20 && face_on > 5,
        "{partial} motions coincide over part of the turn; {edge_on} stop edge on, {face_on} face on"
    );
    // Leaning 5e-8 towards +x and 1.005e-6 below: the centroids' offset along
    // the bisector is 1.005e-6 − 1.125e-8 cos φ, within the bar from the start
    // until cos φ = 4/9. The card slides in edge on at 0.8044, inside it.
    let motion = at_the_offset_bar(5e-8, 0.0, -1.005e-6);
    let traced = trace(&motion, &FOLD).expect("traced");
    let stretch = traced.pairs[0].in_plane[0];
    let leaves = (4.0f64 / 9.0).acos();
    assert!(
        stretch[0] == 0.0 && (stretch[1] - leaves).abs() < 1e-6,
        "{stretch:?}, not [0, {leaves}]"
    );
    let stop = traced.verdict.crossing.expect("it slides in");
    assert_eq!(stop.pairs[0].start, Start::EdgeOn);
    // Where the landing first sees the paper overlap, past TOL.
    assert!((stop.angle - card_onset(TOL)).abs() < 1e-11, "{stop:?}");
}

/// [`near_axis`] with both hinges `d` off the axis on opposite sides of it.
fn hinges_on_opposite_sides(d: f64) -> Motion {
    near_axis(-d, 0.0, d, 0.0)
}

#[test]
fn hinges_within_tol_on_opposite_sides_of_the_fold_line_are_both_on_it() {
    // The plan: "a plane through ℓ means within TOL of ℓ". Both hinges 9e-7
    // off the axis, on opposite sides, are then both on the fold line, and
    // two planes through it meet only on it or face on: the fold stops at the
    // standing card's angle, π/2, by the angular rule's footprint test.
    let motion = hinges_on_opposite_sides(9e-7);
    let traced = trace(&motion, &FOLD).expect("traced");
    assert_eq!(traced.verdict.stats.axial_pairs, 1);
    let stop = traced
        .verdict
        .crossing
        .expect("the standing card is in the way");
    assert!((stop.angle - PI / 2.0).abs() < 1e-12, "{stop:?}");
    assert_eq!(stop.pairs[0].start, Start::FaceOn);
    // What the rule decides there, which sampling (which does not know it)
    // sees otherwise. Each card's hinge is 9e-7 (1 + sin φ) beyond the other's
    // plane, so from a turn of about 0.11 their paper crosses beside the axis
    // deeper than the depth band: 1.4e-6 from the axis at 0.2 (past the axis
    // band), 1e-5 by 1.4. And at π/2 Edit's test sees the planes 1.8e-6
    // apart, past its 1e-6 offset bar.
    let tol = crate::compare::sample_tolerances(&FOLD);
    let seen = |phi: f64| oracle::seen_at(&motion, 0, 0, phi, &tol);
    assert_eq!(seen(0.2), Some(Seen::Deep));
    assert_eq!(seen(1.4), Some(Seen::Deep));
    assert!(matches!(seen(PI / 2.0), Some(Seen::Open { .. })));
    // Near-exact, neither plane is through the axis: their paper crosses from
    // the start.
    let near = crossing(&motion, &COMPARE).expect("crossing at once");
    assert_eq!((near.angle, near.pairs[0].start), (0.0, Start::AtStart));
    // Within the band on one side, or each at most half the band off on
    // opposite sides (their paper then crossing within the axis band), the
    // rule and sampling agree.
    for (label, motion) in [
        ("opposite, 5e-7 off", hinges_on_opposite_sides(5e-7)),
        ("same side, 9e-7 off", near_axis(9e-7, 0.0, 9e-7, 0.0)),
    ] {
        let stop = assert_stops(&motion, &FOLD, PI / 2.0, 1e-12, label);
        assert_eq!(stop.pairs[0].start, Start::FaceOn, "{label}");
        crate::assert_samples_agree_in(&motion, label, &FOLD);
    }
}

#[test]
fn a_stop_at_the_start_keeps_its_touch() {
    // A card hinged on the z axis whose outer edge lies on a wall at the
    // start: turning into the wall it crosses at once, turning away it only
    // touched. Either way the touch is the contact at the start, solved at
    // about 2e-16.
    let card = poly(
        0,
        &[
            [0.0, 0.0, 0.0],
            [0.5, 0.0, 0.0],
            [0.5, 0.0, 0.5],
            [0.0, 0.0, 0.5],
        ],
    );
    let wall = poly(
        100,
        &[
            [0.3, -0.2, -0.2],
            [0.8, 0.3, -0.2],
            [0.8, 0.3, 0.7],
            [0.3, -0.2, 0.7],
        ],
    );
    for sense in [Sense::Negative, Sense::Positive] {
        let motion = Motion {
            sense,
            ..z_motion(PI / 2.0, vec![card.clone()], vec![wall.clone()])
        };
        for (label, motion) in framed(&format!("{sense:?}"), motion, 47) {
            let verdict = check(&motion, &FOLD).expect("checked");
            let t = verdict.touch.unwrap_or_else(|| panic!("{label}: no touch"));
            assert!(t.angle.abs() < 1e-12, "{label}: {t:?}");
            match sense {
                Sense::Negative => {
                    let stop = verdict
                        .crossing
                        .unwrap_or_else(|| panic!("{label}: no stop"));
                    assert!(stop.angle.abs() < 1e-12, "{label}: {stop:?}");
                    assert_eq!(stop.pairs[0].start, Start::Contact, "{label}");
                }
                Sense::Positive => assert_eq!(verdict.crossing, None, "{label}"),
            }
        }
    }
}

/// A card hinged on the z axis turning into a tilted triangle with a corner
/// `reach` from the axis and the others at 0.4 and 0.7 about it: the pair
/// reaches the axis the whole turn, at that corner and the card's hinge, but
/// the card first meets the triangle's paper at its corner at 0.4.
fn triangle_near_the_axis(reach: f64) -> Motion {
    let at = |angle: f64, r: f64, z: f64| [r * angle.cos(), r * angle.sin(), z];
    z_motion(
        1.2,
        vec![poly(
            0,
            &[
                [0.0, 0.0, 0.0],
                [0.5, 0.0, 0.0],
                [0.5, 0.0, 0.5],
                [0.0, 0.0, 0.5],
            ],
        )],
        vec![poly(
            100,
            &[at(0.55, reach, 0.25), at(0.4, 0.3, 0.1), at(0.7, 0.4, 0.45)],
        )],
    )
}

#[test]
fn contact_on_the_axis_is_judged_by_the_contact_point() {
    // Paper reaching the axis does not exempt a pair: only a contact whose
    // point is on the axis is the layer rules'. The stop is where the card
    // meets the triangle's far corner, however near the axis its other
    // corner is.
    for reach in [0.0, 5e-7, 1e-6, 1.5e-6, 3e-6, 1e-4] {
        for tol in [FOLD, COMPARE] {
            for (label, motion) in framed(
                &format!("corner {reach:e} from the axis"),
                triangle_near_the_axis(reach),
                53,
            ) {
                let stop = assert_stops(&motion, &tol, 0.4, 1e-9, &label);
                assert_eq!(stop.pairs[0].start, Start::Contact, "{label}");
                crate::assert_samples_agree_in(&motion, &label, &tol);
            }
        }
    }
}

/// A card in the plane x = 0.5 turning about the z axis off a card stacked
/// with it in that plane. Its points at y > 0 leave the plane towards −x and
/// those at y < 0 towards +x, so a card on one side of y = 0 departs to one
/// side, and one across it splits through the other card's paper.
fn stacked_in_x(y: [f64; 2], under: [f64; 2]) -> Motion {
    let card = |id: u32, y: [f64; 2]| {
        poly(
            id,
            &[
                [0.5, y[0], 0.0],
                [0.5, y[1], 0.0],
                [0.5, y[1], 0.3],
                [0.5, y[0], 0.3],
            ],
        )
    };
    z_motion(1.0, vec![card(0, y)], vec![card(100, under)])
}

#[test]
fn coincidences_at_the_start_are_reported_not_judged() {
    // Coplanar at the start: the departure rule's. Departing to one side is
    // no stop; splitting through the paper as it departs is paper through
    // paper from the start.
    let clean = stacked_in_x([0.1, 0.4], [0.05, 0.45]);
    let split = stacked_in_x([-0.1, 0.1], [-0.15, 0.15]);
    for tol in [FOLD, COMPARE] {
        for (label, motion) in framed("departing", clean.clone(), 61) {
            let traced = trace(&motion, &tol).expect("traced");
            assert_eq!(traced.verdict.crossing, None, "{label}");
            assert!(
                traced.pairs.iter().all(|p| p.coplanar.is_empty()),
                "{label}"
            );
            crate::assert_samples_agree_in(&motion, &label, &tol);
        }
        for (label, motion) in framed("splitting", split.clone(), 67) {
            let stop = assert_stops(&motion, &tol, 0.0, 1e-12, &label);
            assert_eq!(stop.pairs[0].start, Start::FaceOn, "{label}");
            crate::assert_samples_agree_in(&motion, &label, &tol);
        }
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

/// Past a half turn every plane of a flat parent coincides with every other
/// (the reach asks this at the hinges' own limit): n × n squares in the
/// plane y = 0 on one side of the axis, turning a degree past a half turn
/// onto n × n squares on the other side, each landing on one. The first
/// crossing is at the half turn, face on, with each square and the one it
/// lands on, as the trace, which tests every pair, finds it; looking for it
/// tests only the footprints whose bounds settle nothing, one per square,
/// not all n⁴ coinciding pairs (#689's review: those made the reach on a
/// flat parent at the face cap 29 times slower).
#[test]
fn past_a_half_turn_a_flat_stack_tests_only_the_footprints_that_meet() {
    let n = 12;
    let w = 1.0 / n as f64;
    let square = |id: u32, x: f64, z: f64| {
        poly(
            id,
            &[
                [x, 0.0, z],
                [x + w, 0.0, z],
                [x + w, 0.0, z + w],
                [x, 0.0, z + w],
            ],
        )
    };
    let squares = (n * n) as u32;
    let mut moving = Vec::new();
    let mut stationary = Vec::new();
    for i in 0..n {
        for j in 0..n {
            let k = (i * n + j) as u32;
            let z = j as f64 * w;
            moving.push(square(k, i as f64 * w, z));
            stationary.push(square(squares + k, -(i as f64 + 1.0) * w, z));
        }
    }
    let motion = z_motion(PI + 1f64.to_radians(), moving, stationary);
    let verdict = check(&motion, &FOLD).expect("checked");
    let traced = trace(&motion, &FOLD).expect("traced");
    assert_eq!(verdict, traced.verdict);
    let crossing = verdict.crossing.as_ref().expect("a crossing");
    assert!((crossing.angle - PI).abs() < 1e-12, "{}", crossing.angle);
    let pairs: Vec<(u32, u32, Start)> = crossing
        .pairs
        .iter()
        .map(|p| (p.moving, p.stationary, p.start))
        .collect();
    let expected: Vec<(u32, u32, Start)> = (0..squares)
        .map(|k| (k, squares + k, Start::FaceOn))
        .collect();
    assert_eq!(pairs, expected);
    // The trace records every pair coinciding inside the turn.
    assert_eq!(traced.pairs.len(), (squares * squares) as usize);
    let tests = verdict.stats.footprint_tests;
    assert!(tests <= 2 * u64::from(squares), "{tests} footprint tests");
}

/// Real flat parents' folds run a degree past a half turn, where every
/// moving footprint coincides with every stationary one: the first
/// crossing found among the footprints whose bounds meet is the trace's,
/// which tests every pair, and no more footprint tests find it (on these
/// small stacked parents, often as many: their footprints' bounds meet).
#[test]
fn past_a_half_turn_a_flat_parents_first_crossing_is_the_traces() {
    let parents = campaign_parents(6, 12, 64, 10);
    let (mut built, mut crossed) = (0, 0);
    for (i, parent) in parents.iter().enumerate().take(16) {
        let mut rng = Rng::new(0xf1a7 ^ i as u64);
        let Some(real) = real_motion(parent, &mut rng, &FLAT_PARENT) else {
            continue;
        };
        built += 1;
        let motion = Motion {
            extent: PI + 1f64.to_radians(),
            ..real.motion
        };
        let verdict = check(&motion, &FOLD).expect("checked");
        let traced = trace(&motion, &FOLD).expect("traced");
        assert_eq!(verdict, traced.verdict, "parent {i}");
        assert_eq!(
            verdict.crossing.as_ref().map(|c| &c.pairs),
            traced.verdict.crossing.as_ref().map(|c| &c.pairs),
            "parent {i}"
        );
        crossed += usize::from(verdict.crossing.is_some());
        let (found, all) = (
            verdict.stats.footprint_tests,
            traced.verdict.stats.footprint_tests,
        );
        assert!(found <= all, "parent {i}: {found} of {all}");
    }
    assert!(built >= 6, "{built} flat motions built");
    assert!(crossed >= 3, "{crossed} of {built} cross past a half turn");
}
