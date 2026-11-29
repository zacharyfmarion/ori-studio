//! Two planes coinciding as the turn goes on (Edit's same-plane test): at
//! which turns they do, and what the paper does there.
//!
//! Edit's test has two halves, and both are found exactly. The moving normal
//! turned by φ makes an angle with the stationary one that depends on φ only
//! through `cos(φ − δ)`, so the turns at which the angle bar holds are at most
//! two arcs, each about a best alignment, or the whole turn
//! ([`parallel_arcs`]). The centroids' offset along the normals' bisector is
//! `a cos φ + b sin φ + c` over the bisector's length, which the angle bar
//! holds at 2 to within a part in 10¹⁵, so the turns at which the offset bar
//! holds are cut out of each arc in closed form too ([`offset_parts`]).
//!
//! An arc across which the moving paper moves no farther than the contact
//! band is an *instant*: the planes pass through each other there, and paper
//! they share at it passes through face on ([`passes_through`]). It stands at
//! a turn of its arc at which Edit's whole test holds ([`instant_in`]). A
//! wider arc is a *stretch*, which needs both planes nearly perpendicular to
//! the axis: the moving paper turns in their common plane, and its footprint
//! is swept across each part of the stretch where the offset bar holds too
//! ([`in_plane`]), unless the paper overlaps by Fold's own test as the turn
//! starts, a stacked layer sliding over another.

use std::f64::consts::{PI, TAU};

use super::pair::inside_turn;
use super::planar::{fold_overlap, footprints_overlap, shared_area};
use super::polygon::Prepared;
use super::roots::{self, trig1};
use super::statics;
use super::vector::{P3, rot, wrap};
use super::{Span, Start, Stats, Tolerances};

/// Where on the circle of turns the moving normal, turned by φ, lies within
/// the parallel bar of the stationary one as lines (Edit's angle test).
#[derive(Debug, Clone, Copy, PartialEq)]
enum Parallel {
    /// At no turn.
    Never,
    /// At every turn, the stationary normal times `sigma` (±1) pointing the
    /// moving one's way throughout.
    Always { sigma: f64 },
    /// At most two arcs, about the turns that align the normals best and
    /// worst.
    Arcs([Option<ParallelArc>; 2]),
}

/// One arc of [`Parallel::Arcs`]: the turns within `half` of `centre`
/// (radians, `half < π`), across which the stationary normal times `sigma`
/// (+1 about the best alignment, −1 about the worst) points the moving one's
/// way.
#[derive(Debug, Clone, Copy, PartialEq)]
struct ParallelArc {
    centre: f64,
    half: f64,
    sigma: f64,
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
    // The sign that points `n_b` the moving normal's way where their dot is
    // `dot`. Within the bar the dot never passes zero, so one turn decides an
    // arc, or the whole circle.
    let aligning = |dot: f64| if dot < 0.0 { -1.0 } else { 1.0 };
    if r == 0.0 {
        // A normal along the axis: the angle does not change with the turn,
        // and neither does `n_a · n_b = z_a z_b`.
        let least = (zb * la) * (zb * la) + (za * lb) * (za * lb);
        return if least <= bar {
            Parallel::Always {
                sigma: aligning(za * zb),
            }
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
        // `σ` times the normals' dot at the centre, `σ r + z_a z_b`.
        let rise = r + sigma * za * zb;
        // It falls from the centre, or tops out below the bar: within the
        // bar at every turn, aligned as they are at the centre. (Falling from
        // the centre, `rise ≤ 0`, they point apart there: two normals nearly
        // along the axis, one up and one down.)
        if rise <= 0.0 || rise * rise <= room {
            return Parallel::Always {
                sigma: aligning(sigma * r + za * zb),
            };
        }
        let t = room / (2.0 * r * (rise + (rise * rise - room).sqrt()));
        if t >= 1.0 {
            return Parallel::Always {
                sigma: aligning(sigma * r + za * zb),
            };
        }
        // Here `rise > 0`, so `σ` itself aligns them across the arc.
        *slot = Some(ParallelArc {
            centre,
            half: 2.0 * t.sqrt().asin(),
            sigma,
        });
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

/// The coefficients `(x, y, z)` of `N(φ) = x cos φ + y sin φ + z`: the
/// offset of the moving centroid turned by φ from the stationary one along
/// `R n_a + σ n_b`, the normals' bisector before it is normalised, for `σ`
/// the sign that points `n_b` the moving normal's way.
///
/// `(R n_a + σ n_b) · (R c_a − c_b) = n_a · c_a − R n_a · c_b + σ n_b · R c_a −
/// σ n_b · c_b`, since a turn keeps dot products: the first and last terms are
/// the planes' own offsets, and each other is a turned vector against a fixed
/// one, a stationary or moving vertex's equation against a plane through the
/// origin ([`roots`]).
fn offset_coefficients(a: &Prepared, b: &Prepared, sigma: f64) -> (f64, f64, f64) {
    let (x1, y1, z1) = roots::stationary_vertex(a.normal, 0.0, b.centroid);
    let (x2, y2, z2) = roots::moving_vertex(b.normal, 0.0, a.centroid);
    (
        sigma * x2 - x1,
        sigma * y2 - y1,
        a.offset - sigma * b.offset + sigma * z2 - z1,
    )
}

/// The parts of `[lo, hi]`, turns at which Edit's angle bar holds with the
/// normals aligned by `sigma`, where its offset bar holds too: ascending and
/// apart, every turn of them one at which Edit's whole test holds.
///
/// Edit's offset is `|N(φ)|` ([`offset_coefficients`]) over the bisector's
/// length `|R n_a + σ n_b| = 2 cos(α/2)`, for normals `α` apart. Inside the
/// angle bar that length is 2 to within a relative `bar²/8` (1.25e-15 at
/// Fold's), so the offset bar holds where `|N(φ)| ≤ 2 tol.contact`, give or
/// take that fraction of the bar: tens of thousands of times less than the
/// rounding of Edit's own offset, a dot product of vectors of the paper's
/// size. The turns at which `N(φ) = ±2 tol.contact` are closed form, and
/// between them Edit's test ([`statics::coplanar`]), taken once at the
/// middle, decides each piece.
fn offset_parts(
    a: &Prepared,
    b: &Prepared,
    [lo, hi]: [f64; 2],
    sigma: f64,
    tol: &Tolerances,
) -> Vec<[f64; 2]> {
    let (x, y, z) = offset_coefficients(a, b, sigma);
    let bar = 2.0 * tol.contact;
    let mut cuts = vec![lo, hi];
    for shift in [bar, -bar] {
        cuts.extend(
            trig1(x, y, z - shift, 1e-15, 0.0)
                .iter()
                .map(|(phi, _)| phi)
                .filter(|&phi| phi > lo && phi < hi),
        );
    }
    cuts.sort_by(f64::total_cmp);
    cuts.dedup();
    let mut out: Vec<[f64; 2]> = Vec::new();
    for piece in cuts.windows(2) {
        let mid = 0.5 * (piece[0] + piece[1]);
        let (s, c) = mid.sin_cos();
        if !statics::coplanar(a, b, c, s, tol) {
            continue;
        }
        match out.last_mut() {
            Some(last) if last[1] == piece[0] => last[1] = piece[1],
            _ => out.push([piece[0], piece[1]]),
        }
    }
    out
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
    /// turns in the planes' common plane across each, and Edit's test holds
    /// at every turn of each.
    pub(super) stretches: Vec<[f64; 2]>,
}

impl Coincidences {
    /// The parts of `stretch` (turns at which Edit's angle bar holds) where
    /// its offset bar holds too, each wider than `tol.angle`.
    fn add_stretch(
        &mut self,
        a: &Prepared,
        b: &Prepared,
        stretch: [f64; 2],
        sigma: f64,
        tol: &Tolerances,
    ) {
        self.stretches.extend(
            offset_parts(a, b, stretch, sigma, tol)
                .into_iter()
                .filter(|part| part[1] - part[0] > tol.angle),
        );
    }
}

/// Where the planes of `a` turned and `b` coincide during the turn `[0, θ]`.
///
/// An arc of [`parallel_arcs`] is an instant when the moving paper moves no
/// farther than `tol.contact` across its half width (its farthest point from
/// the axis times the half width): then the paper anywhere in the arc is
/// where it is at the centre, within the contact band, and one footprint test
/// at a turn of the arc at which Edit's offset bar holds too decides it
/// ([`instant_in`]). Otherwise it is a stretch, kept where the offset bar
/// holds ([`offset_parts`]).
pub(super) fn coincidences(
    a: &Prepared,
    b: &Prepared,
    theta: f64,
    tol: &Tolerances,
) -> Coincidences {
    let mut out = Coincidences::default();
    match parallel_arcs(a.normal, b.normal, tol.parallel) {
        Parallel::Never => {}
        Parallel::Always { sigma } => out.add_stretch(a, b, [0.0, theta], sigma, tol),
        Parallel::Arcs(arcs) => {
            for ParallelArc {
                centre,
                half,
                sigma,
            } in arcs.into_iter().flatten()
            {
                if half * a.rad[1] <= tol.contact {
                    let at = wrap(centre);
                    if inside_turn(at, half, theta)
                        && let Some(at) = instant_in(a, b, at, half, sigma, tol)
                    {
                        out.instants.push(at);
                    }
                } else {
                    for stretch in arc_in_turn(centre, half, theta).into_iter().flatten() {
                        out.add_stretch(a, b, stretch, sigma, tol);
                    }
                }
            }
        }
    }
    out.instants.sort_by(f64::total_cmp);
    out.stretches.sort_by(|x, y| x[0].total_cmp(&y[0]));
    out
}

/// The turn that stands for an instant's arc `[at − half, at + half]`: its
/// best alignment `at` when Edit's test holds there, otherwise the middle of
/// the part of the arc where the offset bar holds nearest `at`; none when it
/// holds nowhere in the arc.
fn instant_in(
    a: &Prepared,
    b: &Prepared,
    at: f64,
    half: f64,
    sigma: f64,
    tol: &Tolerances,
) -> Option<f64> {
    let (s, c) = at.sin_cos();
    if statics::coplanar(a, b, c, s, tol) {
        return Some(at);
    }
    offset_parts(a, b, [at - half, at + half], sigma, tol)
        .into_iter()
        .map(|[lo, hi]| 0.5 * (lo + hi))
        .min_by(|x, y| (x - at).abs().total_cmp(&(y - at).abs()))
}

/// At a coincidence of the planes, the moving polygon turned onto the
/// stationary one shares paper with it, more than Edit's area bar: it passes
/// through face on. One footprint test at the instant itself, so the bar is
/// read where it applies, never between readings.
pub(super) fn passes_through(a: &Prepared, b: &Prepared, at: f64, tol: &Tolerances) -> bool {
    let (s, c) = at.sin_cos();
    let turned: Vec<P3> = a.pts.iter().map(|&p| rot(p, c, s)).collect();
    footprints_overlap(&turned, &b.pts, b.normal, tol)
}

/// What the paper of a pair does across a stretch of the turn in which
/// their planes coincide.
#[derive(Debug, Clone, PartialEq)]
pub(super) enum InPlane {
    /// The paper overlaps by Fold's own test as the turn starts
    /// ([`fold_overlap`]): a stacked layer sliding over another, which the
    /// layer order decides.
    Sliding,
    /// Where it comes to share paper, by start: edge on where the footprints
    /// meet inside the stretch, face on where the planes come to coincide
    /// over paper the footprints already share.
    Spans(Vec<Span>),
}

/// The paper of `a` turning past `b` across a stretch of the turn in which
/// their planes coincide, judged by their footprints in `b`'s plane, each
/// shrunk by `tol.shrink`.
///
/// A stretch that starts the turn over paper already overlapping by Fold's
/// own test ([`fold_overlap`]: the footprints, unshrunk, reach more than
/// `tol.shrink` into each other) is a stacked layer sliding over another,
/// which the layer order decides ([`InPlane::Sliding`]). That test finds the
/// pairs Fold's order holds, strips too thin for the shrunk footprints to
/// share (up to twice `tol.shrink` wide) among them; the order has put one
/// layer above the other, and a stop where the layer slides further onto
/// its own stack would overrule it (the named test
/// `a_layer_folds_order_holds_slides_however_thin_the_overlap`).
///
/// Otherwise paper crosses paper here where the shrunk footprints share
/// paper, of any area: the interiors' rule in a plane the paper shares, as a
/// crossing elsewhere takes a shared chord of any length. The paper they
/// share can appear, vanish or change shape only where a corner of one
/// shrunk footprint crosses an edge line of the other's: a moving corner
/// meeting the plane through a stationary edge across its polygon, or a
/// stationary corner meeting the turned plane through a moving edge,
/// `a cos φ + b sin φ + c = 0` once more. So one footprint test per piece
/// between those turns decides the piece, exactly. The lines are the
/// polygons' own edges moved in by the shrink, never the edges of a ring
/// already cut (see `planar`).
///
/// Edit's area bar is not asked here. Whether the shared paper passes it has
/// no such root, and read at the tests' turns it missed a graze whose shared
/// paper passed the bar only between two of them (the named test
/// `a_graze_in_its_own_plane_crosses_however_little_paper_it_shares`).
///
/// A run of pieces sharing paper is a span, and starts where the run does:
/// where the footprints meet, or where the stretch starts over paper they
/// already share.
pub(super) fn in_plane(
    a: &Prepared,
    b: &Prepared,
    stretch: [f64; 2],
    tol: &Tolerances,
    stats: &mut Stats,
) -> InPlane {
    let [lo, hi] = stretch;
    // The moving paper turned by φ, where Edit's test holds. It holds across
    // the whole stretch ([`coincidences`]); it is asked again here only so
    // that a turn rounding puts past the stretch's end is never judged as
    // coplanar paper.
    let turned = |phi: f64| -> Option<Vec<P3>> {
        let (s, c) = phi.sin_cos();
        statics::coplanar(a, b, c, s, tol).then(|| a.pts.iter().map(|&p| rot(p, c, s)).collect())
    };
    let shares =
        |phi: f64| turned(phi).is_some_and(|pts| shared_area(&pts, &b.pts, b.normal, tol) > 0.0);
    stats.footprint_tests += 1;
    if lo <= 0.0 && turned(0.0).is_some_and(|pts| fold_overlap(&pts, &b.pts, b.normal, tol)) {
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
    for &v in a.shrunk() {
        for (&m, &d) in b.edge_n.iter().zip(&b.edge_d) {
            add_roots(roots::moving_vertex(m, d + tol.shrink, v));
        }
    }
    for &w in b.shrunk() {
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
        if shares(mid) {
            run.get_or_insert(Span {
                start: from,
                end: to,
                how: if from == lo && lo > 0.0 {
                    Start::FaceOn
                } else {
                    Start::EdgeOn
                },
                deep_at: Some(mid),
            })
            .end = to;
        } else {
            spans.extend(run.take());
        }
    }
    spans.extend(run.take());
    InPlane::Spans(spans)
}

#[cfg(test)]
mod tests {
    use super::super::frame::AxisFrame;
    use super::super::planar::plane_basis;
    use super::super::vector::{add, cross, dot, norm, scale};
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
            Parallel::Always { .. } => true,
            Parallel::Arcs(list) => list.iter().flatten().any(|arc| {
                let d = (phi - arc.centre).rem_euclid(TAU);
                d.min(TAU - d) <= arc.half + slack
            }),
        }
    }

    /// The sign that points `nb` the way of `na` turned by φ.
    fn aligning(na: P3, nb: P3, phi: f64) -> f64 {
        let (s, c) = phi.sin_cos();
        if dot(rot(na, c, s), nb) < 0.0 {
            -1.0
        } else {
            1.0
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
                    Parallel::Always { .. } => 1,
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
                    // Across the whole circle, or an arc, its sign aligns the
                    // normals.
                    if edit && let Parallel::Always { sigma } = arcs {
                        assert_eq!(sigma, aligning(na, nb, phi), "φ {phi}: {arcs:?}");
                    }
                }
                // At a centre the test holds (an arc's centre is a best
                // alignment), and the arc's sign aligns the normals.
                if let Parallel::Arcs(list) = arcs {
                    for arc in list.iter().flatten() {
                        assert!(edit_parallel(na, nb, arc.centre, parallel * (1.0 + 1e-6)));
                        assert_eq!(arc.sigma, aligning(na, nb, arc.centre), "{arc:?}");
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

    /// A square of half side `w` about `centre` in the plane with normal `n`.
    fn square(n: P3, centre: P3, w: f64) -> Prepared {
        let (e1, e2) = plane_basis(n);
        let at = |u: f64, v: f64| add(centre, add(scale(e1, u), scale(e2, v)));
        prepared(&[at(-w, -w), at(w, -w), at(w, w), at(-w, w)])
    }

    /// The stretches hold exactly the turns at which Edit's whole test holds,
    /// its angle half and its offset half, for cards in planes leaning less
    /// than the bar off perpendicular to the axis and sitting within 6% of the
    /// offset bar above or below each other, so the offset crosses the bar as
    /// the moving one turns. Turns within a hair of a stretch's end may go
    /// either way.
    #[test]
    fn the_stretches_are_where_edits_whole_test_holds() {
        let tol = Tolerances::FOLD;
        let mut rng = Rng::new(0x000f_f5e7);
        let (mut whole, mut partial, mut none) = (0, 0, 0);
        for _ in 0..400 {
            let card = |rng: &mut Rng, reach: [f64; 2], height: f64| {
                let lean = 0.9 * tol.parallel * rng.next_f64();
                let n = leaning(rng, lean);
                let rho = reach[0] + (reach[1] - reach[0]) * rng.next_f64();
                let alpha = TAU * rng.next_f64();
                square(n, [rho * alpha.cos(), rho * alpha.sin(), height], 0.1)
            };
            let side = if rng.chance(0.5) { 1.0 } else { -1.0 };
            let lift = side * tol.contact * (1.0 + 0.06 * (2.0 * rng.next_f64() - 1.0));
            let a = card(&mut rng, [0.2, 0.6], 0.2);
            let b = card(&mut rng, [0.0, 0.7], 0.2 + lift);
            let found = coincidences(&a, &b, PI, &tol);
            match found.stretches.as_slice() {
                [] => none += 1,
                [only] if only[0] == 0.0 && only[1] == PI => whole += 1,
                _ => partial += 1,
            }
            let slack = 1e-6;
            let within = |phi: f64, slack: f64| {
                found
                    .stretches
                    .iter()
                    .any(|s| phi >= s[0] - slack && phi <= s[1] + slack)
            };
            for k in 0..=3600 {
                let phi = PI * f64::from(k) / 3600.0;
                let (s, c) = phi.sin_cos();
                let edit = statics::coplanar(&a, &b, c, s, &tol);
                let at_instant = found.instants.iter().any(|&m| (m - phi).abs() <= 1e-5);
                if edit {
                    assert!(
                        within(phi, slack) || at_instant,
                        "φ {phi}: Edit coplanar, outside {found:?}"
                    );
                } else {
                    assert!(
                        !within(phi, -slack),
                        "φ {phi}: Edit apart, inside {found:?}"
                    );
                }
            }
        }
        assert!(
            whole > 20 && partial > 100 && none > 20,
            "{whole} whole, {partial} partial, {none} none"
        );
    }

    /// An instant stands at a turn of its arc at which Edit's whole test
    /// holds, and there is one exactly when the test holds somewhere in the
    /// arc: the roof moved off the card's quarter-turn plane by amounts
    /// around the offset bar, which the card's centroid crosses within the
    /// arc for the amounts just past it.
    #[test]
    fn an_instant_stands_where_edits_test_holds_in_its_arc() {
        let tol = Tolerances::FOLD;
        let card = prepared(&[
            [0.5, 0.1, 0.0],
            [0.5, 0.4, 0.0],
            [0.5, 0.4, 0.3],
            [0.5, 0.1, 0.3],
        ]);
        let roof_at = |y: f64| {
            prepared(&[
                [-0.45, y, -0.05],
                [-0.05, y, -0.05],
                [-0.05, y, 0.35],
                [-0.45, y, 0.35],
            ])
        };
        let Parallel::Arcs(arcs) = parallel_arcs(card.normal, roof_at(0.5).normal, tol.parallel)
        else {
            panic!("the planes are parallel only near a quarter turn");
        };
        let arc = arcs
            .into_iter()
            .flatten()
            .find(|arc| (wrap(arc.centre) - PI / 2.0).abs() < 1e-12)
            .expect("an arc about the quarter turn");
        let mut off_centre = 0;
        for off in [
            0.0, 5e-7, 9.9e-7, 1.002e-6, 1.006e-6, 1.01e-6, 1.016e-6, 1.03e-6, 1.1e-6,
        ] {
            for side in [1.0, -1.0] {
                let roof = roof_at(0.5 + side * off);
                let found = coincidences(&card, &roof, PI, &tol);
                let somewhere = (0..=2000).any(|k| {
                    let phi = PI / 2.0 + arc.half * (f64::from(k) / 1000.0 - 1.0);
                    let (s, c) = phi.sin_cos();
                    statics::coplanar(&card, &roof, c, s, &tol)
                });
                let label = format!("off {:+e}", side * off);
                assert_eq!(!found.instants.is_empty(), somewhere, "{label}: {found:?}");
                if let Some(&at) = found.instants.first() {
                    let (s, c) = at.sin_cos();
                    assert!(statics::coplanar(&card, &roof, c, s, &tol), "{label}");
                    assert!((at - PI / 2.0).abs() <= arc.half, "{label}: {at}");
                    off_centre += usize::from((at - wrap(arc.centre)).abs() > 1e-12);
                }
            }
        }
        // Some of them hold only away from the best alignment.
        assert!(off_centre > 0);
    }
}
