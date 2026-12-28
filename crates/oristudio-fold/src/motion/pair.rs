//! One moving and one stationary polygon, not both in planes through the axis
//! (those are [`super::axial`]'s): the windows in which they can meet, their
//! contacts, the coincidences of their planes ([`super::coincide`]), and the
//! walk over the pieces between cuts that finds where their paper crosses.

use std::f64::consts::{PI, TAU};

use super::coincide::{self, InPlane};
use super::polygon::{Prepared, windows};
use super::roots::{self, Found, trig1};
use super::sheets::Deferred;
use super::statics::{self, Static};
use super::vector::{P3, cross, dot, norm, radius, rot, wrap};
use super::{Contact, ContactClass, Feature, PairTrace, Search, Span, Start, Stats, Tolerances};

/// Buffers the narrow phase reuses from pair to pair, so it does not
/// allocate for them.
#[derive(Debug, Default)]
pub(super) struct Scratch {
    av: Vec<(f64, f64, f64)>,
    bv: Vec<(f64, f64, f64)>,
    cuts: Vec<f64>,
    /// Where some corner is exactly `tol.depth` from the other plane, sorted:
    /// the only angles at which the depth band's verdict can change.
    depth_cuts: Vec<f64>,
    pts: Vec<f64>,
}

/// A root in `[0, 2π)` as an angle of the turn `[0, θ]`, or none outside it:
/// a root within `eps` past θ is θ, and one just below 2π is the start.
pub(super) fn in_turn(phi: f64, theta: f64, eps: f64) -> Option<f64> {
    if phi <= theta + eps {
        Some(phi.min(theta))
    } else if phi >= TAU - eps {
        Some(0.0)
    } else {
        None
    }
}

/// A coincidence of two planes counts when its band (the angles at which the
/// normals stay within `tol.parallel`) lies strictly inside the turn:
/// coplanar at the start is the departure rule's, at the end the arrival
/// rule's.
pub(super) fn inside_turn(at: f64, half_width: f64, theta: f64) -> bool {
    at - half_width > 0.0 && at + half_width < theta
}

fn in_windows(phi: f64, ws: &[[f64; 2]], eps: f64) -> bool {
    ws.iter().any(|w| phi >= w[0] - eps && phi <= w[1] + eps)
}

/// How far apart, besides the contact band, two polygons' paper can lie where
/// Edit's same-plane test holds and the paper overlaps. Edit measures the
/// offset at the centroids, along the normals' bisector; over the shared
/// paper, normals up to the parallel bar apart add at most half the bar times
/// its distance from the two centroids, which is within the two polygons'
/// sizes. The whole bar times the sizes bounds that with room for rounding
/// and for the bar's own second-order terms.
pub(super) fn coplanar_slack(a_size: f64, b_size: f64, tol: &Tolerances) -> f64 {
    tol.parallel * (a_size + b_size)
}

/// The narrow phase of one pair that passed the bounds along and from the
/// axis: offers its earliest crossing to the search and, when tracing,
/// records its whole turn.
///
/// The planes' coincidences are looked for before the pair is pruned by its
/// planes at the contact band: where Edit's test holds, polygons sharing
/// paper can each lie a little farther than the band from the other's plane
/// ([`coplanar_slack`]). Only a pair farther apart than both is pruned first.
pub(super) fn narrow(
    a: &Prepared,
    b: &Prepared,
    theta: f64,
    tol: &Tolerances,
    search: &mut Search,
    stats: &mut Stats,
    scratch: &mut Scratch,
) {
    let slack = coplanar_slack(a.size, b.size, tol);
    let r_low = a.rad[0].max(b.rad[0]).max(tol.axis);
    let reach = tol.contact + tol.axis + slack;
    let ang_pad = (reach / r_low).min(1.0).asin() + 1e-9;
    // The moving extent at rest: `windows` turns it by φ itself.
    let ws = windows(a.arc, b.arc, theta, ang_pad);
    if ws.is_empty() {
        stats.bounds_pruned += 1;
        return;
    }
    let limit = search.limit();
    if search.first && ws.as_slice()[0][0] > limit {
        stats.late_pruned += 1;
        return;
    }
    let clear = clearance(a, b);
    if clear > tol.contact + slack {
        stats.plane_pruned += 1;
        return;
    }
    let coincide::Coincidences {
        instants,
        stretches,
    } = coincide::coincidences(a, b, theta, tol);
    let near = if clear > tol.contact {
        scratch.depth_cuts.clear();
        Vec::new()
    } else {
        near_windows(a, b, ws.as_slice(), theta, tol, scratch)
    };
    let moments: Vec<f64> = instants
        .into_iter()
        .filter(|&m| in_windows(m, ws.as_slice(), tol.angle))
        .collect();
    let earliest = [
        near.first().map(|w| w[0]),
        moments.first().copied(),
        stretches.first().map(|s| s[0]),
    ]
    .into_iter()
    .flatten()
    .reduce(f64::min);
    let Some(earliest) = earliest else {
        stats.plane_pruned += 1;
        return;
    };
    if search.first && earliest > limit {
        stats.late_pruned += 1;
        return;
    }
    stats.narrow += 1;
    let contacts = pair_contacts(a, b, &near, theta, tol, stats);
    if let Some(first) = contacts
        .iter()
        .filter(|e| e.class == ContactClass::Genuine)
        .min_by(|x, y| x.angle.total_cmp(&y.angle))
    {
        search.touched(first.angle, a, b);
    }
    let cuts = Cuts {
        contacts: &contacts,
        moments: &moments,
        stretches: &stretches,
        band: band_cuts(a, b, theta, tol),
        depth: &scratch.depth_cuts,
        theta,
    };
    let mut spans = walk(a, b, &near, &cuts, limit, search.first, tol, stats);
    for &m in &moments {
        if m > limit {
            continue;
        }
        stats.footprint_tests += 1;
        if coincide::passes_through(a, b, m, tol) {
            spans.push(Span {
                start: m,
                end: m,
                how: Start::FaceOn,
                deep_at: Some(m),
            });
        }
    }
    // Stable: at a tie the walk's crossing comes first.
    spans.sort_by(|x, y| x.start.total_cmp(&y.start));
    let mut sliding = false;
    let mut opening = false;
    let mut runs = Vec::new();
    for &stretch in &stretches {
        let InPlane {
            sliding: stacked,
            runs: found,
            opening: first,
        } = coincide::in_plane(a, b, stretch, tol, stats);
        sliding |= stacked;
        // Only a stretch that starts the turn opens over a stacked layer, and
        // it is the first.
        opening |= first && runs.is_empty();
        runs.extend(found);
    }
    let first = spans.first().copied();
    let in_plane = !stretches.is_empty();
    let trace = search.record(
        a,
        b,
        PairTrace {
            moving: a.id,
            stationary: b.id,
            windows: near,
            contacts,
            coplanar: moments,
            in_plane: stretches,
            sliding,
            spans,
        },
    );
    if !in_plane {
        if let Some(span) = first {
            search.offer(a, b, &span);
        }
    } else {
        // Paper in a plane both share: judged per sheet once every pair is
        // known (`super::sheets`), its trace's spans with it.
        search.defer(Deferred {
            moving: a.id,
            stationary: b.id,
            first,
            runs,
            opening,
            trace,
        });
    }
}

/// How far one polygon stays on one side of the other's plane at every turn,
/// whichever stays farther (negative when neither stays on one side): each
/// corner's distance is `a cos φ + b sin φ + c`, within `c ± √(a² + b²)`.
/// Farther than the contact band, they cannot touch.
fn clearance(a: &Prepared, b: &Prepared) -> f64 {
    let side = |ranges: &mut dyn Iterator<Item = (f64, f64)>| {
        let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
        for (l, h) in ranges {
            lo = lo.min(l);
            hi = hi.max(h);
        }
        lo.max(-hi)
    };
    let mut av = a.pts.iter().map(|&v| {
        let (x, y, c) = roots::moving_vertex(b.normal, b.offset, v);
        let r = x.hypot(y);
        (c - r, c + r)
    });
    let mut bv = b.pts.iter().map(|&w| {
        let (x, y, c) = roots::stationary_vertex(a.normal, a.offset, w);
        let r = x.hypot(y);
        (c - r, c + r)
    });
    side(&mut av).max(side(&mut bv))
}

/// The parts of the windows where each polygon reaches the other's plane
/// (within the contact band): a contact needs both. Every corner's distance
/// from the other plane is `a cos φ + b sin φ + c`; a polygon reaches the
/// plane where the least of them is at most the band and the greatest at
/// least minus it. That can only change where some distance crosses ±band,
/// so one evaluation per piece between those angles decides the piece, and a
/// cut where it holds alone is kept as a window of its own. Leaves the depth
/// band's cuts in `scratch.depth_cuts`.
fn near_windows(
    a: &Prepared,
    b: &Prepared,
    ws: &[[f64; 2]],
    theta: f64,
    tol: &Tolerances,
    scratch: &mut Scratch,
) -> Vec<[f64; 2]> {
    let Scratch {
        av,
        bv,
        cuts,
        depth_cuts,
        pts,
    } = scratch;
    av.clear();
    av.extend(
        a.pts
            .iter()
            .map(|&v| roots::moving_vertex(b.normal, b.offset, v)),
    );
    bv.clear();
    bv.extend(
        b.pts
            .iter()
            .map(|&w| roots::stationary_vertex(a.normal, a.offset, w)),
    );
    let roots_at = |out: &mut Vec<f64>, band: f64| {
        for &(x, y, c) in av.iter().chain(bv.iter()) {
            for shift in [band, -band] {
                out.extend(
                    trig1(x, y, c - shift, 1e-15, 0.0)
                        .iter()
                        .filter_map(|(phi, _)| in_turn(phi, theta, tol.angle)),
                );
            }
        }
    };
    cuts.clear();
    roots_at(cuts, tol.contact);
    depth_cuts.clear();
    if tol.depth == tol.contact {
        depth_cuts.extend_from_slice(cuts);
    } else {
        roots_at(depth_cuts, tol.depth);
    }
    depth_cuts.sort_by(f64::total_cmp);
    depth_cuts.dedup();
    let (av, bv, cuts) = (&*av, &*bv, &*cuts);
    let reaches = |coefs: &[(f64, f64, f64)], co: f64, s: f64| {
        let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
        for &(x, y, c) in coefs {
            let d = x * co + y * s + c;
            lo = lo.min(d);
            hi = hi.max(d);
        }
        lo <= tol.contact && hi >= -tol.contact
    };
    let both = |phi: f64| {
        let (s, co) = phi.sin_cos();
        reaches(av, co, s) && reaches(bv, co, s)
    };
    let mut out: Vec<[f64; 2]> = Vec::new();
    let mut add = |w: [f64; 2]| match out.last_mut() {
        Some(last) if w[0] <= last[1] + tol.angle => last[1] = last[1].max(w[1]),
        _ => out.push(w),
    };
    for w in ws {
        pts.clear();
        pts.extend([w[0], w[1]]);
        pts.extend(cuts.iter().copied().filter(|&p| p > w[0] && p < w[1]));
        pts.sort_by(f64::total_cmp);
        pts.dedup();
        for k in 0..pts.len() {
            if both(pts[k]) {
                add([pts[k], pts[k]]);
            }
            if k + 1 < pts.len() && both(0.5 * (pts[k] + pts[k + 1])) {
                add([pts[k], pts[k + 1]]);
            }
        }
    }
    out
}

/// Every contact of the pair inside its windows, by angle.
fn pair_contacts(
    a: &Prepared,
    b: &Prepared,
    ws: &[[f64; 2]],
    theta: f64,
    tol: &Tolerances,
    stats: &mut Stats,
) -> Vec<Contact> {
    let mut out = Vec::new();
    let classify = |c: f64, s: f64, r: f64| {
        if statics::coplanar(a, b, c, s, tol) {
            ContactClass::Coplanar
        } else if r <= tol.axis {
            ContactClass::Axis
        } else {
            ContactClass::Genuine
        }
    };
    let push = |out: &mut Vec<Contact>, phi: f64, feature: Feature, tangent: bool, point: P3| {
        let (s, c) = phi.sin_cos();
        let r = radius(point);
        out.push(Contact {
            angle: phi,
            feature,
            class: classify(c, s, r),
            tangent,
            radius: r,
        });
    };
    // Moving corners against the stationary face.
    for (i, &v) in (0u32..).zip(&a.pts) {
        let (x, y, c) = roots::moving_vertex(b.normal, b.offset, v);
        for (phi, tangent) in trig1(x, y, c, 1e-15, tol.contact).iter() {
            stats.roots += 1;
            let Some(phi) = in_turn(phi, theta, tol.angle) else {
                continue;
            };
            if !in_windows(phi, ws, tol.angle) {
                continue;
            }
            let (s, co) = phi.sin_cos();
            let p = rot(v, co, s);
            if b.contains(p, tol.contact) {
                push(&mut out, phi, Feature::MovingVertex(i), tangent, p);
            }
        }
    }
    // Stationary corners against the moving face.
    for (j, &w) in (0u32..).zip(&b.pts) {
        let (x, y, c) = roots::stationary_vertex(a.normal, a.offset, w);
        for (phi, tangent) in trig1(x, y, c, 1e-15, tol.contact).iter() {
            stats.roots += 1;
            let Some(phi) = in_turn(phi, theta, tol.angle) else {
                continue;
            };
            if !in_windows(phi, ws, tol.angle) {
                continue;
            }
            let (s, co) = phi.sin_cos();
            let q = rot(w, co, -s);
            if a.contains(q, tol.contact) {
                push(&mut out, phi, Feature::StationaryVertex(j), tangent, w);
            }
        }
    }
    // Edges against edges.
    let (na, nb) = (a.pts.len(), b.pts.len());
    for (i, iu) in (0..na).zip(0u32..) {
        let (v0, v1) = (a.pts[i], a.pts[(i + 1) % na]);
        for (j, ju) in (0..nb).zip(0u32..) {
            let (w0, w1) = (b.pts[j], b.pts[(j + 1) % nb]);
            let (al, be, ga, scale) = roots::edges(v0, v1, w0, w1);
            let found = match trig1(al, be, ga, 1e-14 * scale, 0.0) {
                r if !r.is_empty() => r,
                // A closest approach of the two lines inside the band, when
                // they never quite meet.
                _ => near_miss(v0, v1, w0, w1, tol),
            };
            for (phi, tangent) in found.iter() {
                stats.roots += 1;
                let Some(phi) = in_turn(phi, theta, tol.angle) else {
                    continue;
                };
                if !in_windows(phi, ws, tol.angle) {
                    continue;
                }
                if let Some(p) = edge_contact(v0, v1, w0, w1, phi, tol) {
                    push(&mut out, phi, Feature::Edges(iu, ju), tangent, p);
                }
            }
        }
    }
    stats.contacts += out.len() as u64;
    out.sort_by(|x, y| x.angle.total_cmp(&y.angle).then(x.feature.cmp(&y.feature)));
    out
}

/// The two lines' closest approach angle when it is inside the contact band
/// but they never meet.
fn near_miss(v0: P3, v1: P3, w0: P3, w1: P3, tol: &Tolerances) -> Found {
    let (al, be, ga, _) = roots::edges(v0, v1, w0, w1);
    let r = al.hypot(be);
    if r == 0.0 {
        return Found::NONE;
    }
    let delta = be.atan2(al);
    let at = if -ga / r >= 1.0 { delta } else { delta + PI };
    let at = wrap(at);
    let (s, c) = at.sin_cos();
    let e = super::vector::sub(rot(v1, c, s), rot(v0, c, s));
    let f = super::vector::sub(w1, w0);
    let ef = norm(cross(e, f));
    if ef == 0.0 {
        return Found::NONE;
    }
    let distance = (al * c + be * s + ga).abs() / ef;
    if distance <= tol.contact {
        Found::one(at, true)
    } else {
        Found::NONE
    }
}

/// Where the turned moving edge meets the stationary one, if it does within
/// the contact band and inside both segments.
fn edge_contact(v0: P3, v1: P3, w0: P3, w1: P3, phi: f64, tol: &Tolerances) -> Option<P3> {
    use super::vector::{add, scale, sub};
    let (s, c) = phi.sin_cos();
    let p0 = rot(v0, c, s);
    let d1 = sub(rot(v1, c, s), p0);
    let d2 = sub(w1, w0);
    let r = sub(p0, w0);
    let aa = dot(d1, d1);
    let bb = dot(d1, d2);
    let cc = dot(d2, d2);
    let dd = dot(d1, r);
    let ee = dot(d2, r);
    let denom = aa * cc - bb * bb;
    if denom <= 1e-24 * aa * cc {
        return None;
    }
    let t1 = (bb * ee - cc * dd) / denom;
    let t2 = (aa * ee - bb * dd) / denom;
    let m1 = tol.contact / aa.sqrt();
    let m2 = tol.contact / cc.sqrt();
    if t1 < -m1 || t1 > 1.0 + m1 || t2 < -m2 || t2 > 1.0 + m2 {
        return None;
    }
    let q1 = add(p0, scale(d1, t1));
    let q2 = add(w0, scale(d2, t2));
    if norm(sub(q1, q2)) > 2.0 * tol.contact {
        return None;
    }
    Some(scale(add(q1, q2), 0.5))
}

/// The contacts of the two interiors (each polygon shrunk by `tol.shrink`,
/// [`Prepared::shrunk`]) in `[0, θ]`, sorted: a shrunk corner of one meeting
/// the other's plane inside the other polygon, or a shrunk edge meeting a
/// shrunk edge, the contact equations of [`pair_contacts`] on the shrunk
/// corners. Where the interiors start or stop sharing paper, so they cut a
/// piece in which the polygons meet into sub-pieces in each of which one
/// static test decides the interiors ([`walk`]). An edge of a shrunk ring
/// shorter than `1e-12` (two corners the shrink left within rounding of each
/// other) is skipped: its corners' own contacts stand for it.
fn interior_cuts(a: &Prepared, b: &Prepared, theta: f64, tol: &Tolerances) -> Vec<f64> {
    let mut out = Vec::new();
    for &v in a.shrunk() {
        let (x, y, c) = roots::moving_vertex(b.normal, b.offset, v);
        for (phi, _) in trig1(x, y, c, 1e-15, 0.0).iter() {
            let Some(phi) = in_turn(phi, theta, tol.angle) else {
                continue;
            };
            let (s, co) = phi.sin_cos();
            if b.contains(rot(v, co, s), tol.contact) {
                out.push(phi);
            }
        }
    }
    for &w in b.shrunk() {
        let (x, y, c) = roots::stationary_vertex(a.normal, a.offset, w);
        for (phi, _) in trig1(x, y, c, 1e-15, 0.0).iter() {
            let Some(phi) = in_turn(phi, theta, tol.angle) else {
                continue;
            };
            let (s, co) = phi.sin_cos();
            if a.contains(rot(w, co, -s), tol.contact) {
                out.push(phi);
            }
        }
    }
    let edges_of = |ring: &[P3]| -> Vec<(P3, P3)> {
        (0..ring.len())
            .map(|i| (ring[i], ring[(i + 1) % ring.len()]))
            .filter(|&(p, q)| norm(super::vector::sub(q, p)) > 1e-12)
            .collect()
    };
    let (edges_a, edges_b) = (edges_of(a.shrunk()), edges_of(b.shrunk()));
    for &(v0, v1) in &edges_a {
        for &(w0, w1) in &edges_b {
            let (al, be, ga, scale) = roots::edges(v0, v1, w0, w1);
            for (phi, _) in trig1(al, be, ga, 1e-14 * scale, 0.0).iter() {
                let Some(phi) = in_turn(phi, theta, tol.angle) else {
                    continue;
                };
                if edge_contact(v0, v1, w0, w1, phi, tol).is_some() {
                    out.push(phi);
                }
            }
        }
    }
    out.sort_by(f64::total_cmp);
    out.dedup();
    out
}

/// The angles at which a chord can leave or enter the axis band: a point of
/// either polygon's [`Prepared::band`] lying in the other's plane.
fn band_cuts(a: &Prepared, b: &Prepared, theta: f64, tol: &Tolerances) -> Vec<f64> {
    let mut out = Vec::new();
    let mut add = |(x, y, c): (f64, f64, f64)| {
        out.extend(
            trig1(x, y, c, 1e-15, 0.0)
                .iter()
                .filter_map(|(phi, _)| in_turn(phi, theta, tol.angle)),
        );
    };
    for &q in &a.band {
        add(roots::moving_vertex(b.normal, b.offset, q));
    }
    for &q in &b.band {
        add(roots::stationary_vertex(a.normal, a.offset, q));
    }
    out
}

/// Everything that cuts a pair's windows into pieces.
struct Cuts<'a> {
    contacts: &'a [Contact],
    moments: &'a [f64],
    /// The stretches in which the planes coincide: their ends cut, and inside
    /// them the paper is the footprints' ([`coincide::in_plane`]), with no
    /// side to take.
    stretches: &'a [[f64; 2]],
    band: Vec<f64>,
    /// Sorted.
    depth: &'a [f64],
    /// The turn's extent.
    theta: f64,
}

/// A run of crossing pieces: where it starts, where it has got to, a point
/// deeper than the band if one was found, and the index of its first piece.
#[derive(Debug, Clone, Copy)]
struct Run {
    start: f64,
    end: f64,
    deep: Option<f64>,
    first: usize,
}

/// What a piece between cuts does, decided over its sub-pieces.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Piece {
    /// The interiors cross nowhere in it.
    Apart,
    /// They cross somewhere in it; `deep` is a turn at which they cross
    /// deeper than the depth band, when they do anywhere in it.
    Crosses { deep: Option<f64> },
}

/// The crossing spans of a pair.
///
/// Its windows are cut into pieces at every contact of the polygons, coplanar
/// moment, stretch end and axis-band cut, and a piece crosses when the
/// interiors cross anywhere in it. Whether the polygons meet at all can change
/// only at their contacts, so it is one test per piece; where they meet, the
/// interiors' own contacts and the depth band's cuts ([`interior_cuts`], found
/// once per pair, when first needed) cut the piece into sub-pieces, one test
/// each ([`sub_pieces`]). A span is a run of crossing pieces in which the
/// interiors cross deeper than the depth band somewhere, and starts where
/// the run does: where the paper first meets, which is where a crossing grows
/// out of a touch, not where its interiors first share a chord. Runs starting
/// after `limit` are not tested; with `first`, the walk stops at the first
/// span.
#[allow(clippy::too_many_arguments)]
fn walk(
    a: &Prepared,
    b: &Prepared,
    ws: &[[f64; 2]],
    cuts: &Cuts,
    limit: f64,
    first: bool,
    tol: &Tolerances,
    stats: &mut Stats,
) -> Vec<Span> {
    let mut spans: Vec<Span> = Vec::new();
    let mut points: Vec<f64> = Vec::new();
    // The interiors' contacts and the depth band's cuts, sorted.
    let mut interior: Option<Vec<f64>> = None;
    for w in ws {
        points.clear();
        points.extend([w[0], w[1]]);
        let inside = |x: &f64| *x > w[0] && *x < w[1];
        points.extend(cuts.contacts.iter().map(|e| e.angle).filter(inside));
        points.extend(cuts.moments.iter().copied().filter(inside));
        points.extend(cuts.stretches.iter().flatten().copied().filter(inside));
        points.extend(cuts.band.iter().copied().filter(inside));
        points.sort_by(f64::total_cmp);
        points.dedup_by(|x, y| (*x - *y).abs() <= tol.angle);
        let mut run: Option<Run> = None;
        let mut done = false;
        for k in 0..points.len().saturating_sub(1) {
            let (lo, hi) = (points[k], points[k + 1]);
            // A piece starting after the limit can still finish a run that
            // started before it. A piece starting exactly at the limit is
            // tested: a tie is reported with the first crossing.
            if run.is_none() && lo > limit {
                break;
            }
            let mid = 0.5 * (lo + hi);
            let (s, c) = mid.sin_cos();
            stats.static_tests += 1;
            let piece = match statics::crossing(a, b, c, s, tol) {
                Static::Crossing => Piece::Crosses { deep: Some(mid) },
                verdict @ (Static::Shallow | Static::Touching) => {
                    let interior = interior.get_or_insert_with(|| {
                        let mut all = interior_cuts(a, b, cuts.theta, tol);
                        all.extend_from_slice(cuts.depth);
                        all.sort_by(f64::total_cmp);
                        all.dedup();
                        all
                    });
                    sub_pieces(a, b, [lo, hi], mid, verdict, interior, tol, stats)
                }
                Static::Coplanar | Static::Clear => Piece::Apart,
            };
            if let Piece::Crosses { deep: deep_here } = piece {
                let r = run.get_or_insert(Run {
                    start: lo,
                    end: hi,
                    deep: None,
                    first: k,
                });
                r.end = hi;
                r.deep = r.deep.or(deep_here);
                if first && r.deep.is_some() {
                    done = true;
                    break;
                }
            } else if let Some(r) = run.take()
                && let Some(span) = close(a, b, &r, &points, Some(hi), cuts, tol, stats)
            {
                spans.push(span);
                if first {
                    done = true;
                    break;
                }
            }
        }
        if let Some(r) = run {
            // Past the window nothing meets, up to the end of the turn.
            let upper = (w[1] < cuts.theta - tol.angle).then_some(cuts.theta);
            spans.extend(close(a, b, &r, &points, upper, cuts, tol, stats));
        }
        if done || (first && !spans.is_empty()) {
            break;
        }
    }
    spans.sort_by(|x, y| x.start.total_cmp(&y.start));
    spans
}

/// A finished run as a span, or none when it is a touch. A run deeper than
/// the band somewhere is a crossing. One that never is, shallower than every
/// band throughout, crosses only when it takes the moving paper from one side
/// of the stationary paper to the other ([`statics::side_over`] just before
/// and just after it): a sweep through nearly coplanar paper. Otherwise it
/// dipped in and came back. At the start of the turn (the departure rule's),
/// its end (the arrival rule's) and inside a stretch in which the planes
/// coincide (the footprints', [`coincide::in_plane`]) there is no other side
/// to compare.
///
/// Each side is read just outside the run, within the turn over which the
/// moving paper moves by the contact band, and never past the middle of the
/// piece beside it (`upper` is where the piece after the run ends). Not at
/// that piece's middle: the moving paper's shadow on the stationary paper
/// comes and goes where no cut marks it, so far from the run there may be no
/// side at all although there is one where the crossing starts.
#[allow(clippy::too_many_arguments)]
fn close(
    a: &Prepared,
    b: &Prepared,
    r: &Run,
    points: &[f64],
    upper: Option<f64>,
    cuts: &Cuts,
    tol: &Tolerances,
    stats: &mut Stats,
) -> Option<Span> {
    if let Some(deep) = r.deep {
        return Some(span_of(r.start, r.end, Some(deep), cuts, tol));
    }
    // Before a window's first piece nothing meets, back to the turn's start.
    let lower = if r.first > 0 {
        points[r.first - 1]
    } else {
        0.0
    };
    let near = tol.contact / a.rad[1];
    let before = (r.start > tol.angle).then(|| r.start - near.min(0.5 * (r.start - lower)));
    let after = upper.map(|u| r.end + near.min(0.5 * (u - r.end)));
    let sided = |phi: &f64| !cuts.stretches.iter().any(|s| *phi > s[0] && *phi < s[1]);
    let (Some(x), Some(y)) = (before.filter(sided), after.filter(sided)) else {
        return None;
    };
    let side = |phi: f64| {
        let (s, c) = phi.sin_cos();
        statics::side_over(a, b, c, s)
    };
    stats.footprint_tests += 2;
    match (side(x), side(y)) {
        (Some(p), Some(q)) if p != q => Some(span_of(r.start, r.end, None, cuts, tol)),
        _ => None,
    }
}

/// A piece `[lo, hi]` whose middle showed the polygons meeting
/// (`at_mid` [`Static::Touching`]) or their interiors crossing only shallowly
/// ([`Static::Shallow`]): what the interiors do anywhere in it.
///
/// The `interior` cuts inside the piece (sorted) cut it into sub-pieces. In
/// each, the interiors share a chord throughout or nowhere (they start or
/// stop only at their own contacts), every corner stays on its side of the
/// depth band, and the chord stays inside or outside the axis band (the
/// piece's own cuts), so one static test at its middle decides it (the
/// module's "Exactness"); the sub-piece holding the piece's middle is decided
/// already. The first sub-piece deeper than the band ends the search.
#[allow(clippy::too_many_arguments)]
fn sub_pieces(
    a: &Prepared,
    b: &Prepared,
    [lo, hi]: [f64; 2],
    mid: f64,
    at_mid: Static,
    interior: &[f64],
    tol: &Tolerances,
    stats: &mut Stats,
) -> Piece {
    let mut crosses = at_mid == Static::Shallow;
    let from = interior.partition_point(|&x| x <= lo);
    let to = interior.partition_point(|&x| x < hi);
    let mut prev = lo;
    for &cut in interior[from..to].iter().chain(std::iter::once(&hi)) {
        if cut > prev && !(prev < mid && mid < cut) {
            let middle = 0.5 * (prev + cut);
            let (s, c) = middle.sin_cos();
            stats.static_tests += 1;
            match statics::crossing(a, b, c, s, tol) {
                Static::Crossing => return Piece::Crosses { deep: Some(middle) },
                Static::Shallow => crosses = true,
                _ => {}
            }
        }
        prev = cut;
    }
    if crosses {
        Piece::Crosses { deep: None }
    } else {
        Piece::Apart
    }
}

fn span_of(start: f64, end: f64, deep_at: Option<f64>, cuts: &Cuts, tol: &Tolerances) -> Span {
    Span {
        start,
        end,
        how: start_of(start, cuts, tol),
        deep_at,
    }
}

/// What starts a crossing at `at`: the best class of the contacts there, the
/// turn's start, the chord leaving the axis band, a coincidence of the planes
/// (an instant, or a stretch's end), or nothing (a window's edge, where no
/// crossing can start unless the bounds or the roots are wrong).
fn start_of(at: f64, cuts: &Cuts, tol: &Tolerances) -> Start {
    let near = |x: f64| (x - at).abs() <= tol.angle;
    let here = cuts
        .contacts
        .iter()
        .filter(|e| near(e.angle))
        .map(|e| e.class)
        .min();
    match here {
        Some(ContactClass::Genuine) => return Start::Contact,
        Some(ContactClass::Axis) => return Start::FromAxis,
        Some(ContactClass::Coplanar) => return Start::FaceOn,
        None => {}
    }
    if at <= tol.angle {
        return Start::AtStart;
    }
    if cuts.band.iter().any(|&x| near(x)) {
        return Start::FromAxis;
    }
    if cuts
        .moments
        .iter()
        .chain(cuts.stretches.iter().flatten())
        .any(|&x| near(x))
    {
        return Start::FaceOn;
    }
    Start::Unexplained
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roots_past_the_turn_are_dropped_and_those_at_its_ends_kept() {
        assert_eq!(in_turn(1.0, 2.0, 1e-12), Some(1.0));
        assert_eq!(in_turn(2.0 + 1e-13, 2.0, 1e-12), Some(2.0));
        assert_eq!(in_turn(3.0, 2.0, 1e-12), None);
        assert_eq!(in_turn(TAU - 1e-13, 2.0, 1e-12), Some(0.0));
        assert!(inside_turn(1.0, 0.1, 2.0));
        assert!(!inside_turn(1.95, 0.1, 2.0));
        assert!(!inside_turn(0.05, 0.1, 2.0));
    }
}
