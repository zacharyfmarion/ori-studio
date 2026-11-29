//! Two planes coinciding as the turn goes on (Edit's same-plane test): at
//! which turns they do, and what the paper does there.
//!
//! The moving normal turned by φ makes an angle with the stationary one that
//! depends on φ only through `cos(φ − δ)`, so the turns at which Edit's angle
//! bar holds are at most two arcs, each about a best alignment, or the whole
//! turn ([`parallel_arcs`], exact). An arc across which the moving paper
//! moves no farther than the contact band is an *instant*: the planes pass
//! through each other there, and paper they share at it passes through face
//! on ([`passes_through`]). A wider arc is a *stretch*, which needs both
//! planes nearly perpendicular to the axis: the moving paper turns in their
//! common plane, and its footprint is swept across the stretch
//! ([`in_plane`]).

use std::f64::consts::{PI, TAU};

use super::pair::inside_turn;
use super::planar::{ccw, footprints_overlap, plane_basis, shared_area, shrunk2};
use super::polygon::Prepared;
use super::roots::{self, trig1};
use super::statics;
use super::vector::{P3, add, dot, rot, scale, wrap};
use super::{Span, Start, Stats, Tolerances};

/// Where on the circle of turns the moving normal, turned by φ, lies within
/// the parallel bar of the stationary one as lines (Edit's angle test).
#[derive(Debug, Clone, Copy, PartialEq)]
enum Parallel {
    /// At no turn.
    Never,
    /// At every turn.
    Always,
    /// Within `half` of each `centre` (radians, `half < π`): at most two
    /// arcs, about the turns that align the normals best and worst.
    Arcs([Option<(f64, f64)>; 2]),
}

/// [`Parallel`] for the unit normals `na` (moving, unturned) and `nb`.
///
/// Write each normal as its part across the axis and its part along it,
/// `(p, z)`, with `ℓ = |p|`, `r = ℓ_a ℓ_b` and `δ` the turn that takes `p_a`
/// onto `p_b`'s direction. The squared sine of the normals' angle at the turn
/// φ is `z_b² ℓ_a² + z_a² ℓ_b² − 2 z_a z_b r cos(φ − δ) + r² sin²(φ − δ)`.
/// About a centre `c = δ` (σ = 1) or `δ + π` (σ = −1), with
/// `t = sin²((φ − c) / 2)` and `Q = σ z_a z_b`, that is
/// `D + 4 Q r t + 4 r² t (1 − t)`, where `D = (z_b ℓ_a − σ z_a ℓ_b)²` is its
/// least, at the centre, and it rises with `t` up to its top. Edit's bar
/// holds where it is at most `sin²(parallel)`, so each arc's half width is
/// `2 asin √t*` for `t*` the smaller root of
/// `4 r² t² − 4 r (r + Q) t + (sin² parallel − D) = 0`, taken in the form
/// that does not cancel.
///
/// Every term is a product of the small quantities themselves, so planes
/// nearly perpendicular to the axis (`ℓ` near 1e-7, where an arc can span
/// most of the turn) are as exact as any. It is never a deficit of cosines
/// near 1: `cos(5e-11)` is exactly 1 in double precision.
fn parallel_arcs(na: P3, nb: P3, parallel: f64) -> Parallel {
    let (la, lb) = (na[0].hypot(na[1]), nb[0].hypot(nb[1]));
    let (za, zb) = (na[2], nb[2]);
    let bar = parallel.sin() * parallel.sin();
    let r = la * lb;
    if r == 0.0 {
        // A normal along the axis: the angle does not change with the turn.
        let least = (zb * la) * (zb * la) + (za * lb) * (za * lb);
        return if least <= bar {
            Parallel::Always
        } else {
            Parallel::Never
        };
    }
    let delta = (na[0] * nb[1] - na[1] * nb[0]).atan2(na[0] * nb[0] + na[1] * nb[1]);
    let mut arcs = [None, None];
    for (slot, (centre, sigma)) in arcs.iter_mut().zip([(delta, 1.0), (delta + PI, -1.0)]) {
        let gap = zb * la - sigma * za * lb;
        let least = gap * gap;
        if least > bar {
            continue;
        }
        let room = bar - least;
        let rise = r + sigma * za * zb;
        // It falls from the centre, or tops out below the bar: within the
        // bar at every turn.
        if rise <= 0.0 || rise * rise <= room {
            return Parallel::Always;
        }
        let t = room / (2.0 * r * (rise + (rise * rise - room).sqrt()));
        if t >= 1.0 {
            return Parallel::Always;
        }
        *slot = Some((centre, 2.0 * t.sqrt().asin()));
    }
    if arcs.iter().all(Option::is_none) {
        Parallel::Never
    } else {
        Parallel::Arcs(arcs)
    }
}

/// The arc `[centre − half, centre + half]` of the circle of turns
/// (`half < π`) within the turn `[0, θ]`: up to two stretches, ascending.
fn arc_in_turn(centre: f64, half: f64, theta: f64) -> [Option<[f64; 2]>; 2] {
    let lo = wrap(centre - half);
    let hi = lo + 2.0 * half;
    [
        (hi > TAU).then(|| [0.0, (hi - TAU).min(theta)]),
        (lo <= theta).then(|| [lo, hi.min(theta)]),
    ]
}

/// Where a moving and a stationary plane coincide by Edit's test (angle and
/// offset) during a turn.
#[derive(Debug, Clone, Default, PartialEq)]
pub(super) struct Coincidences {
    /// The instants strictly inside the turn, ascending: coincidences the
    /// moving paper crosses by no more than the contact band. One at the
    /// start or the end of the turn is the departure or the arrival rule's.
    pub(super) instants: Vec<f64>,
    /// The stretches within `[0, θ]`, ascending and apart: the moving paper
    /// turns in the planes' common plane across each.
    pub(super) stretches: Vec<[f64; 2]>,
}

impl Coincidences {
    fn add_stretch(&mut self, a: &Prepared, b: &Prepared, stretch: [f64; 2], tol: &Tolerances) {
        let mid = 0.5 * (stretch[0] + stretch[1]);
        let (s, c) = mid.sin_cos();
        if stretch[1] - stretch[0] > tol.angle && statics::coplanar(a, b, c, s, tol) {
            self.stretches.push(stretch);
        }
    }
}

/// Where the planes of `a` turned and `b` coincide during the turn `[0, θ]`.
///
/// An arc of [`parallel_arcs`] is an instant when the moving paper moves no
/// farther than `tol.contact` across its half width (its farthest point from
/// the axis times the half width): then the paper anywhere in the arc is
/// where it is at the centre, within the contact band, and one footprint test
/// there decides it. Otherwise it is a stretch. Both need Edit's offset test
/// too, taken at the instant or the stretch's middle.
pub(super) fn coincidences(
    a: &Prepared,
    b: &Prepared,
    theta: f64,
    tol: &Tolerances,
) -> Coincidences {
    let mut out = Coincidences::default();
    match parallel_arcs(a.normal, b.normal, tol.parallel) {
        Parallel::Never => {}
        Parallel::Always => out.add_stretch(a, b, [0.0, theta], tol),
        Parallel::Arcs(arcs) => {
            for (centre, half) in arcs.into_iter().flatten() {
                if half * a.rad[1] <= tol.contact {
                    let at = wrap(centre);
                    let (s, c) = at.sin_cos();
                    if inside_turn(at, half, theta) && statics::coplanar(a, b, c, s, tol) {
                        out.instants.push(at);
                    }
                } else {
                    for stretch in arc_in_turn(centre, half, theta).into_iter().flatten() {
                        out.add_stretch(a, b, stretch, tol);
                    }
                }
            }
        }
    }
    out.instants.sort_by(f64::total_cmp);
    out.stretches.sort_by(|x, y| x[0].total_cmp(&y[0]));
    out
}

/// At a coincidence of the planes, the moving polygon turned onto the
/// stationary one shares paper with it: it passes through face on.
pub(super) fn passes_through(a: &Prepared, b: &Prepared, at: f64, tol: &Tolerances) -> bool {
    let (s, c) = at.sin_cos();
    let turned: Vec<P3> = a.pts.iter().map(|&p| rot(p, c, s)).collect();
    footprints_overlap(&turned, &b.pts, b.normal, tol)
}

/// What the paper of a pair does across a stretch of the turn in which
/// their planes coincide.
#[derive(Debug, Clone, PartialEq)]
pub(super) enum InPlane {
    /// Sharing paper as the turn starts: a stacked layer sliding over
    /// another, which the layer order decides.
    Sliding,
    /// Where it comes to share paper, by start: edge on where the footprints
    /// meet inside the stretch, face on where the planes come to coincide
    /// over paper the footprints already share.
    Spans(Vec<Span>),
}

/// The corners of a polygon shrunk by `shrink` in its own plane, lifted back
/// into it.
fn shrunk_corners(p: &Prepared, shrink: f64) -> Vec<P3> {
    let (e1, e2) = plane_basis(p.normal);
    let ring = ccw(p.pts.iter().map(|&q| [dot(q, e1), dot(q, e2)]).collect());
    let base = scale(p.normal, p.offset);
    shrunk2(&ring, shrink)
        .into_iter()
        .map(|[u, v]| add(base, add(scale(e1, u), scale(e2, v))))
        .collect()
}

/// The paper of `a` turning past `b` across a stretch of the turn in which
/// their planes coincide, judged by their footprints in `b`'s plane, each
/// shrunk by `tol.shrink`.
///
/// The paper they share can appear, vanish or change shape only where a
/// corner of one shrunk footprint crosses an edge line of the other's: a
/// moving corner meeting the plane through a stationary edge across its
/// polygon, or a stationary corner meeting the turned plane through a moving
/// edge, `a cos φ + b sin φ + c = 0` once more. One footprint test per piece
/// between those turns decides the piece. The lines are the polygons' own
/// edges moved in by the shrink, never the edges of a ring already cut (see
/// `planar`).
///
/// A run of pieces sharing paper is a span when somewhere it shares more than
/// `tol.area` (Edit's touching-against-stacked bar), and starts where the run
/// does: where the footprints meet, not where the paper they share passes
/// the bar.
pub(super) fn in_plane(
    a: &Prepared,
    b: &Prepared,
    stretch: [f64; 2],
    tol: &Tolerances,
    stats: &mut Stats,
) -> InPlane {
    let [lo, hi] = stretch;
    let shared = |phi: f64| {
        let (s, c) = phi.sin_cos();
        if !statics::coplanar(a, b, c, s, tol) {
            return 0.0;
        }
        let turned: Vec<P3> = a.pts.iter().map(|&p| rot(p, c, s)).collect();
        shared_area(&turned, &b.pts, b.normal, tol)
    };
    stats.footprint_tests += 1;
    if lo <= 0.0 && shared(0.0) > tol.area {
        return InPlane::Sliding;
    }
    let mut cuts = vec![lo, hi];
    let mut add_roots = |(x, y, c): (f64, f64, f64)| {
        cuts.extend(
            trig1(x, y, c, 1e-15, 0.0)
                .iter()
                .map(|(phi, _)| phi)
                .filter(|&phi| phi > lo && phi < hi),
        );
    };
    for v in shrunk_corners(a, tol.shrink) {
        for (&m, &d) in b.edge_n.iter().zip(&b.edge_d) {
            add_roots(roots::moving_vertex(m, d + tol.shrink, v));
        }
    }
    for w in shrunk_corners(b, tol.shrink) {
        for (&m, &d) in a.edge_n.iter().zip(&a.edge_d) {
            add_roots(roots::stationary_vertex(m, d + tol.shrink, w));
        }
    }
    cuts.sort_by(f64::total_cmp);
    cuts.dedup_by(|x, y| (*x - *y).abs() <= tol.angle);
    let mut spans = Vec::new();
    let mut run: Option<Span> = None;
    for k in 0..cuts.len().saturating_sub(1) {
        let (from, to) = (cuts[k], cuts[k + 1]);
        let mid = 0.5 * (from + to);
        stats.footprint_tests += 1;
        let area = shared(mid);
        if area > 0.0 {
            let span = run.get_or_insert(Span {
                start: from,
                end: to,
                how: if from == lo && lo > 0.0 {
                    Start::FaceOn
                } else {
                    Start::EdgeOn
                },
                deep_at: None,
            });
            span.end = to;
            if area > tol.area && span.deep_at.is_none() {
                span.deep_at = Some(mid);
            }
        } else {
            spans.extend(run.take().filter(|s| s.deep_at.is_some()));
        }
    }
    spans.extend(run.take().filter(|s| s.deep_at.is_some()));
    InPlane::Spans(spans)
}

#[cfg(test)]
mod tests {
    use super::super::frame::AxisFrame;
    use super::super::vector::{cross, norm};
    use super::super::{Polygon, Tolerances};
    use super::*;
    use crate::random::Rng;

    fn prepared(points: &[P3]) -> Prepared {
        let frame = AxisFrame::new([0.0; 3], [0.0, 0.0, 1.0]).expect("a frame");
        let polygon = Polygon {
            id: 0,
            points: points.to_vec(),
        };
        Prepared::new(0, &polygon, &frame, &Tolerances::FOLD).expect("a polygon")
    }

    /// Edit's angle test on the two normals, `na` turned by φ.
    fn edit_parallel(na: P3, nb: P3, phi: f64, parallel: f64) -> bool {
        let (s, c) = phi.sin_cos();
        let n1 = rot(na, c, s);
        norm(cross(n1, nb)).atan2(dot(n1, nb).abs()) <= parallel
    }

    fn inside(arcs: Parallel, phi: f64, slack: f64) -> bool {
        match arcs {
            Parallel::Never => false,
            Parallel::Always => true,
            Parallel::Arcs(list) => list.iter().flatten().any(|&(centre, half)| {
                let d = (phi - centre).rem_euclid(TAU);
                d.min(TAU - d) <= half + slack
            }),
        }
    }

    fn leaning(rng: &mut Rng, lean: f64) -> P3 {
        let psi = TAU * rng.next_f64();
        let z = if rng.chance(0.5) { 1.0 } else { -1.0 };
        let n = [
            lean.sin() * psi.cos(),
            lean.sin() * psi.sin(),
            z * lean.cos(),
        ];
        let l = norm(n);
        [n[0] / l, n[1] / l, n[2] / l]
    }

    /// The arcs hold exactly the turns at which Edit's test holds, for
    /// normals nearly along the axis (arcs up to the whole turn), across it
    /// (instants), and between, at Fold's bar and the near-exact one; turns
    /// within a hair of an arc's end may go either way.
    #[test]
    fn the_arcs_are_where_edits_angle_test_holds() {
        let mut rng = Rng::new(0xa7c5);
        let mut seen = [0usize; 3];
        for parallel in [1e-7, 5e-11] {
            for _ in 0..3000 {
                let lean_a = match rng.below(4) {
                    0 => parallel * 4.0 * rng.next_f64(),
                    1 => 10f64.powf(-12.0 + 11.0 * rng.next_f64()),
                    2 => PI / 2.0 - parallel * 4.0 * rng.next_f64(),
                    _ => PI * rng.next_f64(),
                };
                // The second within a few bars of the first, so arcs exist.
                let lean_b = (lean_a + parallel * (4.0 * rng.next_f64() - 2.0)).clamp(0.0, PI);
                let na = leaning(&mut rng, lean_a);
                let nb = leaning(&mut rng, lean_b);
                let arcs = parallel_arcs(na, nb, parallel);
                seen[match arcs {
                    Parallel::Never => 0,
                    Parallel::Always => 1,
                    Parallel::Arcs(_) => 2,
                }] += 1;
                for k in 0..720 {
                    let phi = TAU * f64::from(k) / 720.0;
                    let edit = edit_parallel(na, nb, phi, parallel);
                    // Rounding in Edit's own test, at the arc's ends.
                    let slack = 1e-6;
                    if edit {
                        assert!(
                            inside(arcs, phi, slack),
                            "φ {phi}: Edit parallel, outside {arcs:?} ({na:?}, {nb:?})"
                        );
                    } else {
                        assert!(
                            !inside(arcs, phi, -slack),
                            "φ {phi}: Edit apart, inside {arcs:?} ({na:?}, {nb:?})"
                        );
                    }
                }
                // At a centre the test holds (an arc's centre is a best
                // alignment).
                if let Parallel::Arcs(list) = arcs {
                    for &(centre, _) in list.iter().flatten() {
                        assert!(edit_parallel(na, nb, centre, parallel * (1.0 + 1e-6)));
                    }
                }
            }
        }
        assert!(seen.iter().all(|&n| n > 20), "{seen:?}");
    }

    #[test]
    fn arcs_wrap_into_the_turn() {
        assert_eq!(arc_in_turn(1.0, 0.25, 2.0), [None, Some([0.75, 1.25])]);
        let [wrapped, direct] = arc_in_turn(0.1, 0.3, 3.0);
        let wrapped = wrapped.expect("past a whole turn");
        assert!(wrapped[0] == 0.0 && (wrapped[1] - 0.4).abs() < 1e-15);
        assert_eq!(direct, None);
        assert_eq!(arc_in_turn(5.0, 0.2, 3.0), [None, None]);
    }

    #[test]
    fn a_card_turning_onto_a_roof_coincides_with_it_at_a_quarter_turn() {
        let tol = Tolerances::FOLD;
        let card = prepared(&[
            [0.5, 0.1, 0.0],
            [0.5, 0.4, 0.0],
            [0.5, 0.4, 0.3],
            [0.5, 0.1, 0.3],
        ]);
        let roof = prepared(&[
            [-0.45, 0.5, -0.05],
            [-0.05, 0.5, -0.05],
            [-0.05, 0.5, 0.35],
            [-0.45, 0.5, 0.35],
        ]);
        let found = coincidences(&card, &roof, PI, &tol);
        assert!(found.stretches.is_empty());
        assert_eq!(found.instants.len(), 1, "{found:?}");
        assert!((found.instants[0] - PI / 2.0).abs() < 1e-15);
        assert!(passes_through(&card, &roof, found.instants[0], &tol));
        // Turned only to the quarter turn, the coincidence is the landing.
        assert_eq!(
            coincidences(&card, &roof, PI / 2.0, &tol),
            Coincidences::default()
        );
    }

    /// Two cards whose planes lean `lean` off perpendicular to the axis a
    /// quarter turn apart (the moving one along y, the stationary one along
    /// x): Edit's bar holds over a stretch about π/2 of half width
    /// `2 asin(sin(bar) / sin(2 lean))`, the whole turn once that passes 1.
    #[test]
    fn leaning_planes_coincide_over_a_stretch_and_slide_in_edge_on() {
        let tol = Tolerances::FOLD;
        let slide_in = 0.3f64.atan2(0.15) - (0.1 / 0.15f64.hypot(0.3)).asin();
        for lean in [0.0, 3e-8, 5.5e-8, 9e-8, 2e-7] {
            let card = prepared(&[
                [0.3, -0.1, 0.2 - 0.1 * lean],
                [0.6, -0.1, 0.2 - 0.1 * lean],
                [0.6, 0.1, 0.2 + 0.1 * lean],
                [0.3, 0.1, 0.2 + 0.1 * lean],
            ]);
            let other = prepared(&[
                [-0.15, 0.3, 0.2 + 0.15 * lean],
                [0.15, 0.3, 0.2 - 0.15 * lean],
                [0.15, 0.6, 0.2 - 0.15 * lean],
                [-0.15, 0.6, 0.2 + 0.15 * lean],
            ]);
            let found = coincidences(&card, &other, PI, &tol);
            assert!(found.instants.is_empty(), "lean {lean:e}: {found:?}");
            assert_eq!(found.stretches.len(), 1, "lean {lean:e}: {found:?}");
            let stretch = found.stretches[0];
            let half = tol.parallel.sin() / (2.0 * lean.atan().sin() * lean.atan().cos());
            let expected = if half >= 1.0 {
                [0.0, PI]
            } else {
                let h = 2.0 * half.asin();
                [(PI / 2.0 - h).max(0.0), (PI / 2.0 + h).min(PI)]
            };
            assert!(
                (stretch[0] - expected[0]).abs() < 1e-9 && (stretch[1] - expected[1]).abs() < 1e-9,
                "lean {lean:e}: {stretch:?} not {expected:?}"
            );
            let mut stats = Stats::default();
            let InPlane::Spans(spans) = in_plane(&card, &other, stretch, &tol, &mut stats) else {
                panic!("lean {lean:e}: not stacked at the start");
            };
            let first = spans.first().expect("it slides in");
            if stretch[0] < slide_in {
                assert_eq!(first.how, Start::EdgeOn, "lean {lean:e}");
                assert!(
                    (first.start - slide_in).abs() < 2e-5,
                    "lean {lean:e}: {first:?}"
                );
            } else {
                assert_eq!(first.how, Start::FaceOn, "lean {lean:e}");
                assert_eq!(first.start, stretch[0], "lean {lean:e}");
            }
        }
    }
}
