//! Reuse flat crease material in a partial precrease. Marks remain beside
//! the face graph; overlapping portions instead update its remembered
//! letters. A bounded reversal inserts collinear vertices in both incident
//! rings, retaining face identities, isometries, order and crease provenance.
//!
//! [`reuse`] rewrites the crease pattern of a state of either kind, so a
//! flat state ([`land`]) and one plane of a 3D state
//! (`crate::spatial`, "partial precrease": scoped to a plane) land marks
//! the same way.

use crate::crease_marks::{self, CreaseMark};
use crate::numerics::{MIN_FEATURE, TOL};
use crate::pattern::{Crease, CreaseKind, EdgeId, Face, VertexId};
use crate::refusal::FoldRefusal;
use crate::state::State;

type Point = [f64; 2];

pub(super) fn land(state: &State, marks: Vec<CreaseMark>, step: u32) -> Result<State, FoldRefusal> {
    let mut parts = state.parts().clone();
    let reused = reuse(
        PatternMut {
            vertices: &mut parts.vertices,
            creases: &mut parts.creases,
            faces: &mut parts.faces,
            face_creases: &state.topology().face_creases,
            next_edge: state.next_ids().1,
        },
        state.crease_marks(),
        marks,
    )?;
    if !reused.changed {
        return state.with_marks(reused.marks, step);
    }
    parts.marks = reused.marks;
    parts.step = step;
    State::make(parts)
}

/// A state's crease pattern, for [`reuse`] to rewrite in place.
pub(crate) struct PatternMut<'a> {
    /// Sheet coordinates; a vertex's id is its index.
    pub(crate) vertices: &'a mut Vec<Point>,
    pub(crate) creases: &'a mut Vec<Crease>,
    pub(crate) faces: &'a mut [Face],
    /// Per face position, the positions of the creases around it, aligned
    /// with its ring (the state's topology).
    pub(crate) face_creases: &'a [Vec<usize>],
    /// The next free crease id.
    pub(crate) next_edge: u32,
}

/// What [`reuse`] did.
pub(crate) struct Reused {
    /// The state's crease marks with the new ones: each carried off the
    /// flat creases it now lies along, then added.
    pub(crate) marks: Vec<CreaseMark>,
    /// Whether a flat crease took a new remembered letter somewhere. Only
    /// then were the vertices, creases and rings rewritten.
    pub(crate) changed: bool,
}

/// Land `marks` on a crease pattern whose crease marks are `existing`: where
/// a mark runs along a flat crease with another remembered letter, that
/// crease is cut at the mark's ends and the part it covers remembers the
/// mark's letter; the rest of every mark is added to the crease marks.
/// Refused when a cut leaves a piece shorter than the minimum feature, with
/// the pattern part way rewritten: the caller drops it.
pub(crate) fn reuse(
    pattern: PatternMut<'_>,
    existing: &[CreaseMark],
    marks: Vec<CreaseMark>,
) -> Result<Reused, FoldRefusal> {
    let PatternMut {
        vertices,
        creases: old,
        faces,
        face_creases,
        mut next_edge,
    } = pattern;
    let mut creases = Vec::new();
    let mut cuts = vec![Vec::new(); old.len()];
    let mut changed = false;
    for (k, crease) in old.iter().enumerate() {
        let CreaseKind::Flat(letter) = crease.kind else {
            creases.push(crease.clone());
            continue;
        };
        let [a, b] = crease.vertices.map(|v| vertices[v.index()]);
        let material = CreaseMark {
            a,
            b,
            letter,
            made_at: crease.made_at,
        };
        let length = material.length();
        let intervals: Vec<_> = marks
            .iter()
            .filter(|m| m.letter != letter)
            .filter_map(|m| crease_marks::covered(&material, m.a, m.b).map(|span| (span, m.letter)))
            .collect();
        if intervals.is_empty() {
            creases.push(crease.clone());
            continue;
        }
        changed = true;
        let mut ts = vec![0.0, 1.0];
        for (span, _) in &intervals {
            ts.extend(
                span.iter()
                    .copied()
                    .filter(|t| *t * length > TOL && (1.0 - t) * length > TOL),
            );
        }
        ts.sort_by(f64::total_cmp);
        ts.dedup_by(|a, b| (*a - *b).abs() * length <= TOL);
        let mut chain = vec![crease.vertices[0]];
        for &t in &ts[1..ts.len() - 1] {
            let v = VertexId(vertices.len() as u32);
            vertices.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
            chain.push(v);
            cuts[k].push(v);
        }
        chain.push(crease.vertices[1]);
        for (span, vertices) in ts.windows(2).zip(chain.windows(2)) {
            let vertices = [vertices[0], vertices[1]];
            let piece_length = (span[1] - span[0]) * length;
            if piece_length < MIN_FEATURE {
                return Err(FoldRefusal::ShortCrease {
                    vertices,
                    length: piece_length,
                });
            }
            let middle = (span[0] + span[1]) / 2.0;
            let remembered = intervals
                .iter()
                .find(|(s, _)| middle >= s[0] && middle <= s[1])
                .map_or(letter, |(_, l)| *l);
            let id = if ts.len() == 2 {
                crease.id
            } else {
                let id = EdgeId(next_edge);
                next_edge += 1;
                id
            };
            creases.push(Crease {
                id,
                vertices,
                kind: CreaseKind::Flat(remembered),
                ..crease.clone()
            });
        }
    }
    let marks = crease_marks::carry(&marks, vertices, &creases);
    let marks = crease_marks::add(existing, marks);
    if !changed {
        return Ok(Reused { marks, changed });
    }
    for (f, face) in faces.iter_mut().enumerate() {
        let mut ring = Vec::new();
        for (i, &v) in face.ring.iter().enumerate() {
            ring.push(v);
            let k = face_creases[f][i];
            if old[k].vertices[0] == v {
                ring.extend(cuts[k].iter().copied());
            } else {
                ring.extend(cuts[k].iter().rev().copied());
            }
        }
        face.ring = ring;
    }
    *old = creases;
    Ok(Reused { marks, changed })
}
