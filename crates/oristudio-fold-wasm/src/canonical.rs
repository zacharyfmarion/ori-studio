//! A state spelled for its `fs1` fingerprint (plan D17): one key per fact,
//! none naming a face, vertex or crease by its number, which a replay is free
//! to change (research §10). The digest over the keys is TypeScript's
//! (`lib/keyDigest`, prefixed `fs1:` and taken over the keys sorted), so the
//! order here does not matter.
//!
//! | Key | Fact |
//! |---|---|
//! | `s:` | the sheet's outline |
//! | `c:` | a crease: its sheet end points, smaller first, and what it is (`B`, `M`, `V`, or `F` with the letter it remembers) |
//! | `o:` | an ordered pair of overlapping faces, by witnesses, as a FOLD `faceOrders` sign |
//! | `v:` | the view, as the display sees one face |
//! | `m:` | a crease mark (a partial crease): its sheet end points, smaller first, and its letter (`M` or `V`) |
//!
//! A state without crease marks has no `m:` key, so its keys, and its
//! `fs1`, are what they were before marks existed.
//!
//! - **Witnesses** are each face's sheet-polygon centroid: interior, and a
//!   function of the creases alone.
//! - **Pairs** are FOLD triples — `+` when the first face lies on the side the
//!   second's front faces — with the smaller witness first. A triple does not
//!   depend on which face is the root, so the key is the pair's physical
//!   stacking rather than a frame's.
//! - **The view** is the linear part of the display transform of the face
//!   with the smallest witness: the turn-overs and rotations as the viewer
//!   sees the paper, independent of how the model frame was reached.
//! - **Numbers** are integers in units of 1e-9 of the sheet, so the last bits
//!   of a sine (which differ between platforms) never change a key.
//!
//! # A 3D state
//!
//! A 3D state (`implementation-plans/fold-3d-folds.md`, "Bridge, wire,
//! fingerprints") is spelled by [`spatial_canonical_keys`], with the same
//! keys read in 3D. A flat state never reaches it, so every flat `fs1`, saved
//! `expect`, card cache and Diagram link stays what it was.
//!
//! - `s:` and `m:` are a flat state's.
//! - `c:` is a flat state's for a crease at 0 or 180°; an open crease is
//!   `c:a;b:V@<units>` (or `M@`), its magnitude in Edit's 1e-7° units, exact.
//! - `o:` is one per pair of faces lying in one plane and overlapping, by the
//!   same FOLD sign: a 3D state stores exactly that side.
//! - `v:` is the 3×3 linear part of the home camera after the pose of the face
//!   with the smallest witness: the view as the camera sees that face. The
//!   home camera is the view's motion, then the state's tilt when a step
//!   turned it in 3D (`SpatialParts::home`); a state never turned in 3D has
//!   no tilt, so its `v:` is the view's alone, as it always was.

use oristudio_fold::{Crease, CreaseKind, FaceId, Letter, SpatialState, State};
use oristudio_geometry::convex;

type Point = [f64; 2];

/// Every key of `state`, in no particular order.
pub fn canonical_keys(state: &State) -> Vec<String> {
    let vertices = state.vertices();
    let mut keys = Vec::with_capacity(2 + state.creases().len() + state.order().len());
    keys.push(sheet_key(state.sheet().outline()));

    for crease in state.creases() {
        keys.push(crease_key(vertices, crease, None));
    }

    keys.extend(mark_keys(state.crease_marks()));

    let witnesses = witnesses(vertices, state.faces());
    let witness = |id: FaceId| -> Option<&String> {
        let k = state.faces().binary_search_by_key(&id, |f| f.id).ok()?;
        witnesses.get(k)
    };

    for (pair, _) in state.order().pairs() {
        let [lo, hi] = pair.faces();
        let (Some(wl), Some(wh)) = (witness(lo), witness(hi)) else {
            continue;
        };
        let ((f, wf), (g, wg)) = if wl <= wh {
            ((lo, wl), (hi, wh))
        } else {
            ((hi, wh), (lo, wl))
        };
        let sign = match (state.above(f, g), state.front_up(g)) {
            (Some(above), Some(front_up)) if above == front_up => "+",
            (Some(_), Some(_)) => "-",
            _ => "?",
        };
        keys.push(format!("o:{wf}|{wg}:{sign}"));
    }

    let reference = state
        .faces()
        .iter()
        .zip(&witnesses)
        .min_by(|a, b| a.1.cmp(b.1))
        .map(|(face, _)| face.id);
    if let Some(t) = reference.and_then(|f| state.isometry(f)) {
        let [a, b, _, d, e, _] = state.view().transform().after(&t).0;
        keys.push(format!(
            "v:{},{},{},{}",
            nanos(a),
            nanos(b),
            nanos(d),
            nanos(e)
        ));
    }
    keys
}

/// Every key of the 3D `state`, in no particular order (see the module
/// docs).
pub fn spatial_canonical_keys(state: &SpatialState) -> Vec<String> {
    let parts = state.parts();
    let vertices = &parts.vertices;
    let mut keys = Vec::with_capacity(2 + parts.creases.len() + parts.order.len());
    keys.push(sheet_key(parts.sheet.outline()));

    for crease in &parts.creases {
        let open = parts.open.get(&crease.id).map(|angle| angle.units());
        keys.push(crease_key(vertices, crease, open));
    }

    keys.extend(mark_keys(&parts.marks));

    let witnesses = witnesses(vertices, &parts.faces);
    let witness =
        |id: FaceId| -> Option<&String> { parts.face_position(id).and_then(|k| witnesses.get(k)) };
    // Whether a face's front looks along its plane's up.
    let front_up = |id: FaceId| -> Option<bool> {
        let k = parts.face_position(id)?;
        state.plane_view_of(id)?.front_up(k)
    };

    for (pair, _) in parts.order.pairs() {
        let [lo, hi] = pair.faces();
        let (Some(wl), Some(wh)) = (witness(lo), witness(hi)) else {
            continue;
        };
        let ((f, wf), (g, wg)) = if wl <= wh {
            ((lo, wl), (hi, wh))
        } else {
            ((hi, wh), (lo, wl))
        };
        let same_facing = match (front_up(f), front_up(g)) {
            (Some(a), Some(b)) => Some(a == b),
            _ => None,
        };
        let sign = match same_facing.and_then(|same| parts.order.side(f, g, same)) {
            Some(true) => "+",
            Some(false) => "-",
            None => "?",
        };
        keys.push(format!("o:{wf}|{wg}:{sign}"));
    }

    let reference = parts
        .faces
        .iter()
        .zip(&witnesses)
        .min_by(|a, b| a.1.cmp(b.1))
        .map(|(face, _)| face.id);
    if let Some(pose) = reference.and_then(|f| state.pose(f)) {
        // The home camera: the rigid motion of its 2D view (turned over is a
        // half turn about an axis in the table), then the state's tilt when
        // it was turned in 3D. Without a tilt it is the view's motion alone,
        // the same bits as before tilts existed.
        let camera = parts.home();
        let seen = camera.compose(&pose).r;
        let entries: Vec<String> = seen
            .iter()
            .flatten()
            .map(|&x| nanos(x).to_string())
            .collect();
        keys.push(format!("v:{}", entries.join(",")));
    }
    keys
}

/// The sheet's outline.
fn sheet_key(outline: &[Point]) -> String {
    format!("s:{}", points(outline))
}

/// A crease: its sheet end points, smaller first, and what it is; an open
/// one's magnitude after `@`, in 1e-7° units.
fn crease_key(vertices: &[Point], crease: &Crease, open: Option<u32>) -> String {
    let [a, b] = crease.vertices.map(|v| point(vertices[v.0 as usize]));
    let (a, b) = if a <= b { (a, b) } else { (b, a) };
    let kind = match crease.kind {
        CreaseKind::Border => "B",
        CreaseKind::Folded(Letter::Mountain) => "M",
        CreaseKind::Folded(Letter::Valley) => "V",
        CreaseKind::Flat(Letter::Mountain) => "Fm",
        CreaseKind::Flat(Letter::Valley) => "Fv",
    };
    match open {
        Some(units) => format!("c:{a};{b}:{kind}@{units}"),
        None => format!("c:{a};{b}:{kind}"),
    }
}

/// The crease marks.
fn mark_keys(marks: &[oristudio_fold::CreaseMark]) -> impl Iterator<Item = String> + '_ {
    marks.iter().map(|mark| {
        let [a, b] = [point(mark.a), point(mark.b)];
        let (a, b) = if a <= b { (a, b) } else { (b, a) };
        let letter = match mark.letter {
            Letter::Mountain => "M",
            Letter::Valley => "V",
        };
        format!("m:{a};{b}:{letter}")
    })
}

/// Each face's witness, its sheet-polygon centroid, spelled.
fn witnesses(vertices: &[Point], faces: &[oristudio_fold::Face]) -> Vec<String> {
    faces
        .iter()
        .map(|face| {
            let polygon: Vec<Point> = face.ring.iter().map(|v| vertices[v.0 as usize]).collect();
            let c = convex::centroid(&polygon).unwrap_or_else(|| average(&polygon));
            point(c)
        })
        .collect()
}

/// In range for any sheet coordinate or matrix entry, and `as` saturates.
fn nanos(x: f64) -> i64 {
    (x * 1e9).round() as i64
}

fn point(p: Point) -> String {
    format!("{},{}", nanos(p[0]), nanos(p[1]))
}

fn points(ps: &[Point]) -> String {
    ps.iter().map(|&p| point(p)).collect::<Vec<_>>().join(";")
}

fn average(ps: &[Point]) -> Point {
    let n = ps.len().max(1) as f64;
    let (x, y) = ps.iter().fold((0.0, 0.0), |(x, y), p| (x + p[0], y + p[1]));
    [x / n, y / n]
}
