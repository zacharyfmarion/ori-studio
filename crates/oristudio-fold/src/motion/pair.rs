//! One moving and one stationary polygon, not both in planes through the axis
//! (those are [`super::axial`]'s): the windows in which they can meet, their
//! contacts, the coincidences of their planes, and the walk over the pieces
//! between cuts that finds where their paper crosses.

use std::f64::consts::{PI, TAU};

use super::planar::{area2, ccw, footprints_overlap, shared2};
use super::polygon::{Prepared, windows};
use super::roots::{self, Found, trig1};
use super::statics::{self, Static};
use super::vector::{P2, P3, cross, dot, norm, radius, rot, wrap};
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

/// The narrow phase of one pair that passed the bounds along and from the
/// axis: offers its earliest crossing to the search and, when tracing,
/// records its whole turn.
pub(super) fn narrow(
    a: &Prepared,
    b: &Prepared,
    theta: f64,
    tol: &Tolerances,
    search: &mut Search,
    stats: &mut Stats,
    scratch: &mut Scratch,
) {
    let r_low = a.rad[0].max(b.rad[0]).max(tol.axis);
    let ang_pad = ((tol.contact + tol.axis) / r_low).min(1.0).asin() + 1e-9;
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
    if one_side(a, b, tol) {
        stats.plane_pruned += 1;
        return;
    }
    let near = near_windows(a, b, ws.as_slice(), theta, tol, scratch);
    if near.is_empty() {
        stats.plane_pruned += 1;
        return;
    }
    if search.first && near[0][0] > limit {
        stats.late_pruned += 1;
        return;
    }
    stats.narrow += 1;
    let (moments, throughout) = coplanar_angles(a, b, theta, tol);
    let moments: Vec<f64> = moments
        .into_iter()
        .filter(|&m| in_windows(m, &near, tol.angle))
        .collect();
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
        if passes_through(a, b, m, tol) {
            spans.push(Span {
                start: m,
                end: m,
                how: Start::FaceOn,
                deep_at: Some(m),
            });
        }
    }
    let mut sliding = false;
    if throughout {
        stats.footprint_tests += 1;
        match in_plane(a, b, theta, tol, stats) {
            InPlane::Sliding => sliding = true,
            InPlane::EdgeOn(found) => spans.extend(found),
        }
    }
    // Stable: at a tie the walk's crossing comes first.
    spans.sort_by(|x, y| x.start.total_cmp(&y.start));
    if let Some(span) = spans.first() {
        search.offer(a, b, span);
    }
    search.record(
        a,
        b,
        PairTrace {
            moving: a.id,
            stationary: b.id,
            windows: near,
            contacts,
            coplanar: moments,
            coplanar_throughout: throughout,
            sliding,
            spans,
        },
    );
}

/// One polygon stays strictly on one side of the other's plane at every turn:
/// each corner's distance is `a cos φ + b sin φ + c`, within `c ± √(a² + b²)`.
fn one_side(a: &Prepared, b: &Prepared, tol: &Tolerances) -> bool {
    let side = |ranges: &mut dyn Iterator<Item = (f64, f64)>| {
        let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
        for (l, h) in ranges {
            lo = lo.min(l);
            hi = hi.max(h);
        }
        lo > tol.contact || hi < -tol.contact
    };
    let mut av = a.pts.iter().map(|&v| {
        let (x, y, c) = roots::moving_vertex(b.normal, b.offset, v);
        let r = x.hypot(y);
        (c - r, c + r)
    });
    if side(&mut av) {
        return true;
    }
    let mut bv = b.pts.iter().map(|&w| {
        let (x, y, c) = roots::stationary_vertex(a.normal, a.offset, w);
        let r = x.hypot(y);
        (c - r, c + r)
    });
    side(&mut bv)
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

/// The angles strictly inside the turn at which the two planes coincide by
/// Edit's test, and whether they coincide throughout (the moving normal stays
/// within `tol.parallel` of the stationary one at every angle: a moving plane
/// perpendicular to the axis).
///
/// `R(φ) n_a · n_b = r cos(φ − δ) + C` with `r = |n_a,xy| |n_b,xy|`, so the
/// normals align best at `δ` and oppose best at `δ + π`. Every angle is
/// measured as Edit measures it, `atan2(|n × n'|, |n · n'|)`, never as a
/// dot-product deficit (`cos(5e-11)` is exactly 1 in double precision). Near a
/// best alignment at angle `α` the normals' angle is `√(α² + r (φ − δ)²)`,
/// which gives the band's half width.
fn coplanar_angles(a: &Prepared, b: &Prepared, theta: f64, tol: &Tolerances) -> (Vec<f64>, bool) {
    let (na, nb) = (a.normal, b.normal);
    // How far each normal leans from the axis: the turn keeps it.
    let lean = |n: P3| n[0].hypot(n[1]).atan2(n[2].abs());
    if lean(na) + lean(nb) <= tol.parallel {
        return (Vec::new(), statics::coplanar(a, b, 1.0, 0.0, tol));
    }
    let aa = na[0] * nb[0] + na[1] * nb[1];
    let bb = na[0] * nb[1] - na[1] * nb[0];
    let r = aa.hypot(bb);
    if r == 0.0 {
        return (Vec::new(), false);
    }
    let delta = bb.atan2(aa);
    let mut out = Vec::new();
    for at in [wrap(delta), wrap(delta + PI)] {
        let (s, c) = at.sin_cos();
        let n1 = rot(na, c, s);
        let alpha = norm(cross(n1, nb)).atan2(dot(n1, nb).abs());
        if alpha > tol.parallel {
            continue;
        }
        let half = ((tol.parallel * tol.parallel - alpha * alpha).max(0.0) / r).sqrt();
        if inside_turn(at, half, theta) && statics::coplanar(a, b, c, s, tol) {
            out.push(at);
        }
    }
    out.sort_by(f64::total_cmp);
    (out, false)
}

/// At a coincidence of the planes, the moving polygon turned onto the
/// stationary one shares paper with it: it passes through face on.
fn passes_through(a: &Prepared, b: &Prepared, at: f64, tol: &Tolerances) -> bool {
    let (s, c) = at.sin_cos();
    let turned: Vec<P3> = a.pts.iter().map(|&p| rot(p, c, s)).collect();
    footprints_overlap(&turned, &b.pts, b.normal, tol)
}

/// What a moving polygon turning in a stationary one's plane does.
enum InPlane {
    /// They overlap from the start: a stacked layer sliding over another,
    /// which the layer order decides.
    Sliding,
    /// Where its footprint overlaps the other's: it slides in edge on.
    EdgeOn(Vec<Span>),
}

/// A moving plane perpendicular to the axis that is the stationary plane
/// throughout: the polygons are drawn in `(x, y)` of the axis frame, the
/// moving one turning about the origin. Their footprints, each shrunk by
/// `tol.shrink`, can only start or stop overlapping where a corner of one
/// meets an edge line of the other, `a cos φ + b sin φ + c = 0` again.
fn in_plane(
    a: &Prepared,
    b: &Prepared,
    theta: f64,
    tol: &Tolerances,
    stats: &mut Stats,
) -> InPlane {
    let flat = |p: &Prepared| -> Vec<P2> {
        let ring = ccw(p.pts.iter().map(|q| [q[0], q[1]]).collect());
        shared2(&ring, &ring, tol.shrink)
    };
    let (sa, sb) = (flat(a), flat(b));
    if sa.len() < 3 || sb.len() < 3 {
        return InPlane::EdgeOn(Vec::new());
    }
    let overlaps = |phi: f64| {
        let (s, c) = phi.sin_cos();
        let turned: Vec<P2> = sa
            .iter()
            .map(|p| [p[0] * c - p[1] * s, p[0] * s + p[1] * c])
            .collect();
        let shared = shared2(&turned, &sb, 0.0);
        shared.len() >= 3
            && area2(&shared) > tol.area
            && shared.iter().any(|p| p[0].hypot(p[1]) > tol.axis)
    };
    if overlaps(0.0) {
        return InPlane::Sliding;
    }
    let edges = |ring: &[P2]| -> Vec<(P2, f64)> {
        (0..ring.len())
            .filter_map(|i| {
                let (p, q) = (ring[i], ring[(i + 1) % ring.len()]);
                let e = [q[0] - p[0], q[1] - p[1]];
                let len = e[0].hypot(e[1]);
                (len > 0.0).then(|| {
                    let n = [-e[1] / len, e[0] / len];
                    (n, n[0] * p[0] + n[1] * p[1])
                })
            })
            .collect()
    };
    let mut cuts = vec![0.0, theta];
    let mut add = |x: f64, y: f64, c: f64| {
        cuts.extend(
            trig1(x, y, c, 1e-15, 0.0)
                .iter()
                .filter_map(|(phi, _)| in_turn(phi, theta, tol.angle)),
        );
    };
    for (n, d) in edges(&sb) {
        for v in &sa {
            add(n[0] * v[0] + n[1] * v[1], n[1] * v[0] - n[0] * v[1], -d);
        }
    }
    for (n, d) in edges(&sa) {
        for w in &sb {
            add(n[0] * w[0] + n[1] * w[1], n[0] * w[1] - n[1] * w[0], -d);
        }
    }
    cuts.sort_by(f64::total_cmp);
    cuts.dedup_by(|x, y| (*x - *y).abs() <= tol.angle);
    let mut spans: Vec<Span> = Vec::new();
    let mut open: Option<Span> = None;
    for k in 0..cuts.len().saturating_sub(1) {
        let (lo, hi) = (cuts[k], cuts[k + 1]);
        let mid = 0.5 * (lo + hi);
        stats.static_tests += 1;
        match (overlaps(mid), open.as_mut()) {
            (true, Some(span)) => span.end = hi,
            (true, None) => {
                open = Some(Span {
                    start: lo,
                    end: hi,
                    how: Start::EdgeOn,
                    deep_at: Some(mid),
                })
            }
            (false, _) => spans.extend(open.take()),
        }
    }
    spans.extend(open.take());
    InPlane::EdgeOn(spans)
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

/// The crossing spans of a pair: its windows cut at every contact, coplanar
/// moment and axis-band cut, one static test per piece. A span is a run of
/// crossing pieces in which some piece is deeper than the depth band (decided
/// between the depth cuts inside a shallow piece); it starts where the run
/// does. Runs starting after `limit` are not tested; with `first`, the walk
/// stops at the first span.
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
    for w in ws {
        points.clear();
        points.extend([w[0], w[1]]);
        let inside = |x: &f64| *x > w[0] && *x < w[1];
        points.extend(cuts.contacts.iter().map(|e| e.angle).filter(inside));
        points.extend(cuts.moments.iter().copied().filter(inside));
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
            let verdict = statics::crossing(a, b, c, s, tol);
            if matches!(verdict, Static::Crossing | Static::Shallow) {
                let deep_here = if verdict == Static::Crossing {
                    Some(mid)
                } else {
                    deeper_inside(a, b, lo, hi, cuts.depth, tol, stats)
                };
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
                && let Some(span) = close(a, b, &r, &points, w, Some(mid), cuts, tol, stats)
            {
                spans.push(span);
                if first {
                    done = true;
                    break;
                }
            }
        }
        if let Some(r) = run {
            let after = (w[1] < cuts.theta - tol.angle).then_some(w[1]);
            spans.extend(close(a, b, &r, &points, w, after, cuts, tol, stats));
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
/// dipped in and came back. At the start of the turn (the departure rule's)
/// and its end (the arrival rule's) there is no other side to compare.
#[allow(clippy::too_many_arguments)]
fn close(
    a: &Prepared,
    b: &Prepared,
    r: &Run,
    points: &[f64],
    w: &[f64; 2],
    after: Option<f64>,
    cuts: &Cuts,
    tol: &Tolerances,
    stats: &mut Stats,
) -> Option<Span> {
    if let Some(deep) = r.deep {
        return Some(span_of(r.start, r.end, Some(deep), cuts, tol));
    }
    let before = if r.first > 0 {
        Some(0.5 * (points[r.first - 1] + points[r.first]))
    } else {
        (w[0] > tol.angle).then_some(w[0])
    };
    let (Some(x), Some(y)) = (before, after) else {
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

/// Inside a piece that crosses only shallowly at its middle, the first
/// stretch between depth cuts where the crossing is deeper than the band.
fn deeper_inside(
    a: &Prepared,
    b: &Prepared,
    lo: f64,
    hi: f64,
    depth: &[f64],
    tol: &Tolerances,
    stats: &mut Stats,
) -> Option<f64> {
    let from = depth.partition_point(|&x| x <= lo);
    let to = depth.partition_point(|&x| x < hi);
    if from >= to {
        return None;
    }
    let mut prev = lo;
    for &cut in depth[from..to].iter().chain(std::iter::once(&hi)) {
        if cut - prev > 0.0 {
            let mid = 0.5 * (prev + cut);
            let (s, c) = mid.sin_cos();
            stats.static_tests += 1;
            if statics::crossing(a, b, c, s, tol) == Static::Crossing {
                return Some(mid);
            }
        }
        prev = cut;
    }
    None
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
/// turn's start, the chord leaving the axis band, a coincidence of the
/// planes, or nothing (a window's edge, where no crossing can start unless
/// the bounds or the roots are wrong).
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
    if cuts.moments.iter().any(|&x| near(x)) {
        return Start::FaceOn;
    }
    Start::Unexplained
}

#[cfg(test)]
mod tests {
    use super::super::frame::AxisFrame;
    use super::super::{Polygon, Tolerances};
    use super::*;

    fn prepared(points: &[P3]) -> Prepared {
        let frame = AxisFrame::new([0.0; 3], [0.0, 0.0, 1.0]).expect("a frame");
        let polygon = Polygon {
            id: 0,
            points: points.to_vec(),
        };
        Prepared::new(0, &polygon, &frame, &Tolerances::FOLD).expect("a polygon")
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
        let (at, throughout) = coplanar_angles(&card, &roof, PI, &tol);
        assert!(!throughout);
        assert_eq!(at.len(), 1, "{at:?}");
        assert!((at[0] - PI / 2.0).abs() < 1e-15);
        assert!(passes_through(&card, &roof, at[0], &tol));
        // Turned only to the quarter turn, the coincidence is the landing.
        let (at, _) = coplanar_angles(&card, &roof, PI / 2.0, &tol);
        assert!(at.is_empty());
    }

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
