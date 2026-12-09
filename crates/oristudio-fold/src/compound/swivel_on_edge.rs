//! The swivel on a folded edge (plan Phase 11, research §5.3's "swivels on
//! folded paper"): the classic swivel, whose creases meet on a folded edge
//! of the model. A [`SwivelByEdge`] with its `fold` set.
//!
//! # In a folder's words
//!
//! *Swivel this edge onto that line, the creases meeting on this folded
//! edge.* Two layers are joined along a folded edge `h`: the layer whose
//! edge `e` moves, and the other one, folded over it (or under it) along
//! `h`. The edge's line meets the target `t` at `M`, the point the swivel
//! turns about: in Abrashi's "What is Swivel fold?", the squashed flap's
//! bottom tip, where its lower-left edge meets the centre line. The swivel
//! crease `s` is the line halfway between `e` and `t` through `M` (one of
//! their two bisectors), so a fold along it lays `e` on `t`; it runs from `M`
//! up the edge's layer until it meets the folded edge, at `V`. That is where
//! the creases meet, and what the first click names: a point on the folded
//! edge, moved along it to `V` (as a free swivel's pivot is moved onto the
//! bisector, so a click near the crossing lands on it and replay recomputes
//! it exactly). The clicks are the free swivel's three — the folded edge
//! (by a point on it), the edge that moves, the line it lands on — and the
//! layers are the two the folded edge joins, so there are none to pick.
//!
//! The edge that moves names a line. Edges of several layers can lie along
//! one line of the folded form — the squashed flap's lower-left edge runs
//! along the base flaps' behind it, the model's lower-left edge — and a click
//! takes whichever is nearest; what swivels is the edge layer's own side
//! along that line, which is what lands on the target. The edge's layer is
//! the one of the two whose wedge `D` has such a side (the face the clicked
//! edge bounds is tried first).
//!
//! At `V` the folded edge has two halves: `h₋`, toward the edge that moves,
//! and `h₊`, the other. With `α` the angle from `h₋` to `s` (at `V`, inside
//! the paper):
//!
//! - **The edge's layer** creases along `s` alone. Its paper between `h₋` and
//!   `s` — the wedge `D` holding the edge — folds over `s`, laying the edge
//!   on the target. That is the swivel proper: `D` turns about `M`, and the
//!   fold along `s` is the direction's (a valley lifts `D` toward the
//!   viewer).
//! - **The folded edge opens along `h₋`**: the other layer's paper on it,
//!   `W₃` (between `h₋` and `s`), goes with `D`, unfolded beside it. Turned by
//!   both reflections, `R_s ∘ R_h`, it turns in place about `V` by `2α`.
//! - **The other layer creases twice**: along `s` too, where `W₃` leaves it,
//!   and along `s′`, the folded edge's line reflected in `s` — at `α` past
//!   `s`, Abrashi's line to the squashed flap's right corner. Its strip `W₂`
//!   between them folds over `s′` ("the top layer folds up and over along
//!   it"), and `W₃` comes to lie on it: `s′` folds as the direction says and
//!   that layer's `s` the other way, the crease `W₃` folds back over `W₂`
//!   along.
//! - **What stays**: the other layer past `s′` (`W₁`), the edge's layer past
//!   `s` (`W₅`), the folded edge's half `h₊` between them, and everything
//!   else.
//!
//! Round `V` the motions are `R_s` (`D`), `R_s ∘ R_h` (`W₃`, across the
//! opened `h₋`), `R_s ∘ R_h ∘ R_s = R_{s′}` (`W₂`, across the other layer's
//! `s`) and the identity (`W₁`, across `s′`): they close for every `s`, and
//! Kawasaki's theorem holds at `V` — on the sheet, in the edge layer's frame
//! from `h₊`, the sectors are `180° − 2α`, `α`, `2α` and `180° − α` between
//! `h₊`, the other layer's `s′` and `s`, and the edge layer's `s`, with `h₋`
//! flat. That needs `α < 90°`, or `s′` would lie past `h₊`, outside the other
//! layer's paper (`swivel_fold_wide`). The letters are Maekawa's 3 : 1.
//!
//! **At the folded edge's end.** The creases may meet exactly where the
//! folded edge ends and other paper carries on: a roof's slanted edge at
//! its apex, where the other slope begins. Then all of `h` is `h₋` and
//! opens, and there is no `h₊`: what stays is the edge layer's paper past
//! `s` and the other layer's past `s′`, joined elsewhere or not at all, each
//! part staying (`super::folded_swivel`). A crossing inside the run is
//! taken before one at an end, so a swivel that met inside a run meets
//! there still; but when it makes no swivel at all (its crease too steep,
//! say: on a roof whose apex lies inside the paper, the other bisector
//! crosses the slope it does not swivel), the next crossing is tried, and
//! only when none makes one is the first one's refusal given. A crossing
//! near an end but not at it is a near miss, and an end the edge lies past
//! opens no folded edge; both are refused as before.
//!
//! Paper beyond the two layers that holds the wedges together is creased
//! along the same rays or carried (`super::folded_swivel`), as long as no
//! paper along the edge's line past where it meets the target is carried off.
//!
//! The regions name these wedges as the free swivel's do: `D` the near one
//! (it folds across the meet ray, `s`), `W₃` the one that turns in place,
//! `W₂` the one beyond (it folds across `s′`, as the free swivel's beyond
//! wedge folds across its hinge).
//!
//! # Open or inside ([`SwivelKind`])
//!
//! That is the **open** swivel (Abrashi's figure 1): `W₂` folds up over
//! `W₁`, its back on show, and `W₃` lies on it. The **inside** (closed)
//! swivel, his figure 2, has the same creases, the same wedges and the same
//! motions — so the same crease pattern and the same picture of where the
//! paper goes — but `W₂` folds the other way across `s′`, under `W₁`, into
//! the pocket between the folded edge's two layers, and `W₃` follows it in,
//! under `W₂`. `D` still swings the direction's way. As the viewer sees it,
//! `s′` takes the other letter (the diagram's mountain to the squashed
//! flap's right corner) and the other layer's `s` the direction's, so the
//! whole line from `V` to `M` is one letter; `h₋` still opens, and the
//! letters are still Maekawa's 3 : 1, now with `s′` the odd one out.
//!
//! Direction constrains each moving wedge against its own stationary
//! body, not against unrelated flaps it reaches over. `D` lies against the
//! edge layer's body on the direction's side; `W₂` and `W₃` lie against
//! `W₁`, the other layer's body, on that side for an open swivel and the
//! opposite side for an inside swivel. Each body includes its flat-connected
//! subdivisions, so precreasing it does not change the available orders.
//! Material continuity completes the local ordering. Where the wedges
//! reach over other paper, their order is a choice. All stationary pairs
//! remain carried from the parent.
//!
//! Every swivel that lands has the other layer on the direction's side of
//! the edge's (the squashed flap's top layer, folding toward the viewer):
//! with it on the far side, `s′` lies inside the edge layer's `W₅`, which
//! can be neither between `W₁` and `W₂` nor on either side of both and
//! still let `D` and `W₃` meet across `h₋`. So open lies above its own
//! body and inside between its two layers. Other flaps are still choices.
//!
//! **Into the pipeline** (`super::vertex`): each crease is scored through
//! the layers it runs through (`pieces::score_cuts`, a line per crease, as a
//! squash's per layer): from `V` through its layer, on across every flat
//! crease, to the paper's edge (or a vertex). The blocks are the paper
//! joined to each moving wedge across every crease but the new ones and
//! `h₋`; the direction seeds each block against its own body; the
//! completion does the rest — `W₃` above `W₂` is forced, since
//! `D` and `W₃` lie flat across the fold `W₂` makes with `W₁`.
//!
//! **Refusals** (plan D14), besides the free swivel's on the edge and the
//! target: a point on no folded crease (`swivel_not_a_fold`); a bisector that
//! crosses the folded edge nowhere inside one of its creases, nor exactly at
//! an end of its run on the side it opens (`swivel_misses_fold`); `V` on the
//! edge's line (`swivel_pivot_on_edge`); a
//! crease meeting the folded edge at a right angle or wider
//! (`swivel_fold_wide`); paper whose motion no assignment of the swivel's
//! four agrees with (`fan_ray_blocked`, naming it); an
//! edge whose line neither layer's wedge `D` has a side along, past where it
//! meets the target (`swivel_edge_stays`); and no order (`no_order`, offering
//! the other direction when it lands).
//!
//! # One line onto another
//!
//! *Swivel this line onto that one* (`SwivelByEdge::line_onto_line`). The
//! line that moves is any line the paper folds along: a raw edge, a folded
//! edge or a flat crease, a run of collinear creases read as one line
//! (`super::swivel::line_run`). The fold line is halfway between it and the
//! target: one of their two bisectors, or their midline when they are
//! parallel. Each folding part of the swivel lays a line on the target by
//! one reflection, so the line may lie on either:
//!
//! - on the edge layer's wedge `D`, folding across `s`: the fold line is
//!   `s`, as when an edge is laid onto a line;
//! - on the other layer's strip `W₂`, folding across `s′`: the fold line is
//!   `s′`, and `s` halves the angle from the half of the folded edge that
//!   opens to it. A roof's 45° crease from its apex, laid onto the roof's
//!   centre line, is the strip's edge folding across `s′`.
//!
//! The two lines may meet where the creases meet: `V` on the moving line is
//! refused (`swivel_pivot_on_edge`) unless the target meets it there too.
//! The candidates are at the crossing of a fold line with the folded edge
//! nearest the point `fold` names, through each fold line that crosses
//! there (both, where the lines meet on the folded edge), read on the wedge
//! and then on the strip. Each is compiled with either of the folded edge's
//! two layers as the edge's, the one the clicked line bounds first. Of every
//! reading that lands the asked way, the best ranked is taken (`rank`: the
//! part that moves carries the clicked crease itself, then the other layer
//! lies on the direction's side of the edge's), the first among equals.
//! When none lands, the first candidate's refusal is given:
//! `swivel_edge_stays` when a layer would leave the line where it is, else
//! the first layer's. So a valley and a mountain can both land at one site,
//! each with the layers read the way that lands it.
//!
//! A step names its site by `fold`, as an edge laid onto a line does, so
//! replay never searches. `State::swivel_sites` lists the sites: every folded
//! edge a fold line crosses where a swivel compiles, valley or mountain,
//! nearest where the lines meet first (where the line was clicked, for
//! parallel lines), then by the smaller turn. With the flag unset, the op is
//! an edge laid onto a line and resolves exactly as before.
//!
//! A line is laid on another only where their paper overlaps (owner
//! feedback, 2026-12-08). Each site says where it lays the line, valley and
//! mountain (`SwivelSite::landed`): the stretch of the line the moving
//! paper has past where the lines meet, reflected in the fold line. Asked
//! of stretches of the target (the creases a tool offers), `swivel_sites`
//! lists only the sites that lay it on one of them by more than a feature
//! ([`lands_on`]), and passes over a crossing whose paper could not reach
//! them before compiling it.
//!
//! A reading's paper (how its creases cut it, the parts that move and
//! where they land, where it lays the line) does not depend on the
//! direction or the kind: those only place the moving paper against what
//! stays (`folded_swivel::finish`) and rank the readings. So
//! `State::swivel_on_fold_ways`, which a tool uses to ask every way at
//! once, compiles each candidate once, scores and lands each reading's
//! paper once (`Compiled::prepare`), and per way only places it again
//! (`Compiled::prepare_from`) before searching for its order.

use oristudio_geometry::{Line, convex};

use super::folded_swivel::{FoldCompiled, FoldFan, compile, flat_region};
use crate::complete::CompletionLimits;
use crate::compound::pieces::Scoring;
use crate::compound::swivel::{
    SwivelByEdge, SwivelCrease, SwivelEdgeAnalysis, SwivelEdgeOn, SwivelFold, SwivelKind,
    SwivelRay, SwivelRegion, SwivelSite, SwivelWedge, dot, edge_run, internal, line_run, sub, wrap,
};
use crate::compound::vertex::{Compiled, VertexChoices, VertexOutcome, angle_between, unit};
use crate::compound::{CompoundRefused, Prepared, first};
use crate::fold::{ActionKind, FoldActionGeometry, FoldAnalysis, Snap, Within};
use crate::numerics::{MIN_FEATURE, TOL};
use crate::pattern::{CreaseKind, FaceId, Letter, opposite};
use crate::refusal::{FoldRefusal, Refused, Side};
use crate::state::State;
use crate::view::Direction;

type Point = [f64; 2];

/// A swivel on a folded edge resolved in its parent (the module docs).
#[derive(Debug, Clone)]
pub(crate) struct OnFold {
    pivot: Point,
    fan: FoldFan,
    meet: Point,
    /// The edge's straight run, its end nearer `meet` first.
    edge: [Point; 2],
    edge_faces: Vec<FaceId>,
    /// The same faces, by position.
    edge_faces_positions: Vec<usize>,
    /// The unit direction of `eₛ`, from `meet`.
    along: Point,
    foot: Point,
    target: Line,
    rotation: f64,
    landed: Vec<[Point; 2]>,
    /// The part the edge is on, which folds it across [`OnFold::mirror`].
    edge_on: SwivelEdgeOn,
}

impl FoldCompiled {
    /// Where the edge lies once folded, on the target: the moving part's
    /// side along it, reflected in the crease it folds across.
    fn landed(&self, built: &OnFold) -> Option<[Point; 2]> {
        let [a, b] = self.reach?;
        let mirror = built.mirror().ok()?;
        let at = |t: f64| {
            [
                built.meet[0] + t * built.along[0],
                built.meet[1] + t * built.along[1],
            ]
        };
        Some([mirror.reflect_point(at(a)), mirror.reflect_point(at(b))])
    }
}

impl OnFold {
    /// The crease the edge folds across onto the target: the swivel crease
    /// on the wedge, the second crease on the strip.
    fn mirror(&self) -> Result<Line, Refused> {
        match self.edge_on {
            SwivelEdgeOn::Wedge => self.fan.swivel_line(),
            SwivelEdgeOn::Strip => self.fan.second_line(),
        }
    }

    /// The direction of [`OnFold::mirror`] from the vertex, into the paper.
    fn mirror_ray(&self) -> Point {
        match self.edge_on {
            SwivelEdgeOn::Wedge => self.fan.swivel,
            SwivelEdgeOn::Strip => self.fan.second,
        }
    }

    /// The wedge that carries the edge.
    fn moving(&self) -> SwivelWedge {
        match self.edge_on {
            SwivelEdgeOn::Wedge => SwivelWedge::Near,
            SwivelEdgeOn::Strip => SwivelWedge::Beyond,
        }
    }

    /// Whether any reading could lay the line on one of `onto` ([`lands_on`]),
    /// before one compiles: where a reading lays it ([`FoldCompiled::landed`])
    /// is a moving face's side along the line past where the lines meet
    /// (`edge_reach`), so within `paper`'s stretch of the line past there,
    /// laid across the mirror.
    fn may_land_on(&self, paper: &[[Point; 2]], onto: &[[Point; 2]]) -> bool {
        let along = |p: Point| dot(sub(p, self.meet), self.along);
        let (lo, hi) = paper
            .iter()
            .flatten()
            .map(|&p| along(p))
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), t| {
                (lo.min(t), hi.max(t))
            });
        if hi <= MIN_FEATURE / 2.0 {
            return false;
        }
        let Ok(mirror) = self.mirror() else {
            return false;
        };
        let at = |t: f64| {
            [
                self.meet[0] + t * self.along[0],
                self.meet[1] + t * self.along[1],
            ]
        };
        let reach = [
            mirror.reflect_point(at(lo.max(0.0))),
            mirror.reflect_point(at(hi)),
        ];
        onto.iter().any(|&section| lands_on(reach, section))
    }

    /// The readings of the two layers to try, the edge layer first. The
    /// edge is on one of them: the one whose face the edge clicked bounds,
    /// or else whose flat region holds it. On the wedge that is the edge
    /// layer; on the strip it is the other one.
    fn readings(&self, state: &State) -> Vec<usize> {
        let [a, b] = self.fan.faces;
        let bounds = |f: usize| self.edge_faces_positions.contains(&f);
        let on_b = if bounds(a) || bounds(b) {
            bounds(b) && !bounds(a)
        } else {
            let holds = |f: usize| {
                let region = flat_region(state, f);
                self.edge_faces_positions
                    .iter()
                    .any(|&p| region.get(p).copied().unwrap_or(false))
            };
            holds(b) && !holds(a)
        };
        let edge_layer_is_b = match self.edge_on {
            SwivelEdgeOn::Wedge => on_b,
            SwivelEdgeOn::Strip => !on_b,
        };
        if edge_layer_is_b {
            vec![b, a]
        } else {
            vec![a, b]
        }
    }
}

/// The line halfway between two parallel lines; None when they are one
/// line.
fn midline(a: &Line, b: &Line) -> Option<Line> {
    let d = if dot(a.n, b.n) >= 0.0 { b.d } else { -b.d };
    if (a.d - d).abs() < MIN_FEATURE {
        return None;
    }
    Line::new(a.n, (a.d + d) / 2.0)
}

/// Where the edge's line meets the target, and the lines a fold across
/// lays one on the other: their two bisectors through where they meet, or,
/// parallel, the line halfway between them. None when they are one line.
fn fold_lines(edge: &Line, target: &Line) -> Option<(Option<Point>, Vec<Line>)> {
    match edge.intersect(target) {
        Some(meet) => {
            let (ue, ut) = (edge.direction(), target.direction());
            let folds = [
                [ue[0] + ut[0], ue[1] + ut[1]],
                [ue[0] - ut[0], ue[1] - ut[1]],
            ]
            .into_iter()
            .filter_map(|d| Line::from_point_direction(meet, unit(d)?))
            .collect();
            Some((Some(meet), folds))
        }
        None => Some((None, vec![midline(edge, target)?])),
    }
}

/// How far `d` turns from `opens`, toward the paper (`paper`, a normal to
/// the folded edge on its layers' side): from −π to π, positive into the
/// paper.
fn turn_from(opens: Point, paper: Point, d: Point) -> f64 {
    dot(d, paper).atan2(dot(d, opens))
}

/// A turn's slack: a line along a swivel crease, to rounding.
const ALONG: f64 = 1e-9;

fn neg(p: Point) -> Point {
    [-p[0], -p[1]]
}

fn add(a: Point, b: Point) -> Point {
    [a[0] + b[0], a[1] + b[1]]
}

/// Where a line meets a folded edge's run: the vertex, the crease of the
/// run it lies on, and whether it is an end of the run.
type Crossing = (Point, usize, bool);

impl SwivelByEdge {
    /// The swivel on a folded edge through the sheet point `fold`, compiled
    /// the way `direction` asks (the module docs). An edge laid onto a line:
    /// its one candidate, compiled or refused. One line onto another: of
    /// every candidate and reading that compiles, the best ranked
    /// ([`rank`]), the first among equals; when none compiles, the first
    /// candidate with its refusal.
    pub(crate) fn resolve_on_fold(
        &self,
        state: &State,
        fold: Point,
        direction: Direction,
    ) -> Result<Resolved, Refused> {
        let candidates = self.on_fold(state, fold)?;
        if !self.line_onto_line {
            let built = candidates
                .into_iter()
                .next()
                .ok_or_else(|| internal("a swivel on a folded edge with no candidate"))?;
            let compiled = compile_reading(state, &built, direction, self.kind);
            return Ok(Resolved { built, compiled });
        }
        Candidates::compile(state, candidates, direction, self.kind).resolved(state, direction)
    }

    /// The swivels on the folded edge through the sheet point `fold` to
    /// compile, in order (the module docs): an edge laid onto a line, on its
    /// wedge, at the first crossing that makes one; one line onto another,
    /// at the crossing nearest the pivot, on the wedge and then the strip.
    /// Never empty.
    fn on_fold(&self, state: &State, fold: Point) -> Result<Vec<OnFold>, Refused> {
        let run = if self.line_onto_line {
            line_run(state, self.edge)?
        } else {
            edge_run(state, self.edge)?
        };
        let edge_faces = run.faces.clone();
        let [e1, e2] = run.ends;
        let edge = Line::from_points(e1, e2).ok_or_else(|| internal("an edge has no length"))?;
        let parallel = || {
            Refused::from(FoldRefusal::SwivelTargetParallel {
                faces: edge_faces.clone(),
            })
        };
        let target = Line::new(self.target.n, self.target.d)
            .filter(|t| t.d.is_finite())
            .ok_or_else(parallel)?;
        let (meet, folds) = fold_lines(&edge, &target)
            .filter(|(meet, _)| meet.is_some() || self.line_onto_line)
            .ok_or_else(parallel)?;

        // The folded edge: the folded crease through the sheet point, run
        // on straight.
        let not_a_fold = || Refused::from(FoldRefusal::SwivelNotAFold { point: fold });
        let named = state
            .crease_at(fold)
            .filter(|c| matches!(c.kind, CreaseKind::Folded(_)))
            .ok_or_else(not_a_fold)?;
        let named_faces: Vec<FaceId> = {
            let k = state
                .creases()
                .iter()
                .position(|c| c.id == named.id)
                .ok_or_else(|| internal("no folded crease"))?;
            let mut ids: Vec<FaceId> = state.topology().crease_faces[k]
                .iter()
                .map(|&f| state.faces()[f].id)
                .collect();
            ids.sort_unstable();
            ids
        };
        let fold_run = edge_run(state, fold)?;
        let [h1, h2] = fold_run.ends;
        let fold_line =
            Line::from_points(h1, h2).ok_or_else(|| internal("a folded edge has no length"))?;
        let missed = || {
            Refused::from(FoldRefusal::SwivelMissesFold {
                faces: named_faces.clone(),
            })
        };

        // Where each fold line crosses the run: inside it, away from its
        // physical ends, or exactly at one of them (the module docs, "At the
        // folded edge's end"); for an edge, one inside first, then the one
        // nearer the pivot; for a line, the one nearer the pivot. An exact
        // flat-precrease subdivision is not a physical end. A nearby miss
        // still obeys MIN_FEATURE.
        let ue = edge.direction();
        let geometry = state.geometry();
        let topology = state.topology();
        let images = &geometry.vertex_images;
        let crossing = |fold_by: &Line| -> Option<Crossing> {
            let v = fold_by.intersect(&fold_line)?;
            let end = [h1, h2]
                .into_iter()
                .find(|e| (v[0] - e[0]).hypot(v[1] - e[1]) <= TOL);
            let v = end.unwrap_or(v);
            let run_length = (h2[0] - h1[0]).hypot(h2[1] - h1[1]);
            let along_run = dot(sub(v, h1), sub(h2, h1)) / run_length;
            if end.is_none() && (along_run <= MIN_FEATURE || along_run >= run_length - MIN_FEATURE)
            {
                return None;
            }
            fold_run.creases.iter().copied().find_map(|k| {
                let [a, b] = state.creases()[k].vertices.map(|w| images[w.index()]);
                let length = (b[0] - a[0]).hypot(b[1] - a[1]);
                let t = dot(sub(v, a), sub(b, a)) / length;
                let inside = t > MIN_FEATURE && t < length - MIN_FEATURE;
                let at_vertex = t.abs() <= TOL || (t - length).abs() <= TOL;
                (inside || at_vertex).then_some((v, k, end.is_some()))
            })
        };
        let mut crossings: Vec<(Line, Crossing)> = folds
            .into_iter()
            .filter_map(|fold_by| crossing(&fold_by).map(|c| (fold_by, c)))
            .collect();
        let off = |v: &Point| (v[0] - self.pivot[0]).hypot(v[1] - self.pivot[1]);
        crossings.sort_by(|(_, (p, _, p_end)), (_, (q, _, q_end))| {
            let ends = if self.line_onto_line {
                std::cmp::Ordering::Equal
            } else {
                p_end.cmp(q_end)
            };
            ends.then(off(p).total_cmp(&off(q)))
        });
        let lines = Lines {
            edge: &edge,
            ue,
            ends: [e1, e2],
            meet,
            fold_line: &fold_line,
            run: [h1, h2],
            clicked: state.resolve_point(self.edge),
            edge_faces: &edge_faces,
        };
        let swivel_at = |fold_by: &Line,
                         (vertex, k, at_end): Crossing,
                         edge_on: SwivelEdgeOn|
         -> Result<OnFold, Refused> {
            // One line onto another may meet it where the creases do;
            // otherwise the vertex lies off the edge's line.
            let at_vertex = self.line_onto_line
                && meet.is_some_and(|m| (m[0] - vertex[0]).hypot(m[1] - vertex[1]) < MIN_FEATURE);
            if !at_vertex && edge.distance_to_point(vertex) < MIN_FEATURE {
                return Err(FoldRefusal::SwivelPivotOnEdge {
                    faces: edge_faces.clone(),
                }
                .into());
            }
            let faces: [usize; 2] = match topology.crease_faces[k][..] {
                [a, b] => [a, b],
                _ => return Err(internal("a folded crease does not join two faces")),
            };
            // The side of the folded edge its two layers lie on.
            let paper = convex::centroid(&geometry.images[faces[0]])
                .ok_or_else(|| internal("a layer has no centroid"))?;
            let paper_side = Side::of_point(&fold_line, paper).ok_or_else(missed)?;
            let into_paper = |d: Point| {
                if Side::of_point(&fold_line, add(vertex, d)) == Some(paper_side) {
                    d
                } else {
                    neg(d)
                }
            };
            let hd = fold_line.direction();
            let at = Crossed {
                fold_by,
                vertex,
                at_end,
                at_vertex,
                paper: into_paper([-hd[1], hd[0]]),
            };
            let shape = match edge_on {
                SwivelEdgeOn::Wedge => lines.on_wedge(&at, into_paper, &missed, &named_faces)?,
                SwivelEdgeOn::Strip => lines.on_strip(&at, into_paper, &missed, &named_faces)?,
            };
            let Shape {
                meet,
                es,
                opens,
                stays,
                swivel,
                second,
                mirror,
            } = shape;
            let along = |p: Point| dot(sub(p, meet), es);
            let at = |s: f64| [meet[0] + s * es[0], meet[1] + s * es[1]];
            let foot = at(along(vertex));
            let (near, far) = if along(e1) <= along(e2) {
                (e1, e2)
            } else {
                (e2, e1)
            };
            let rotation = wrap(2.0 * angle_between(opens, swivel));
            // Where the edge lies once folded: its part from the meeting point
            // (or its near end) on, reflected in the crease it folds across.
            let near_start = if along(near) <= 0.0 { meet } else { near };
            let landed = vec![[mirror.reflect_point(near_start), mirror.reflect_point(far)]];
            Ok(OnFold {
                pivot: self.pivot,
                fan: FoldFan {
                    vertex,
                    fold_line,
                    fold_run: [h1, h2],
                    run: fold_run.creases.clone(),
                    faces,
                    opens,
                    stays,
                    swivel,
                    counter: swivel,
                    second,
                },
                meet,
                edge: [near, far],
                edge_faces_positions: edge_faces
                    .iter()
                    .filter_map(|&id| state.face_position(id))
                    .collect(),
                edge_faces: edge_faces.clone(),
                along: es,
                foot,
                target,
                rotation,
                landed,
                edge_on,
            })
        };
        let mut refused = None;
        if !self.line_onto_line {
            // The first crossing that makes a swivel at all: one too steep,
            // say, gives way to the next. When none does, the first one's
            // refusal.
            for (fold_by, crossing) in crossings {
                match swivel_at(&fold_by, crossing, SwivelEdgeOn::Wedge) {
                    Ok(built) => return Ok(vec![built]),
                    Err(refusal) => {
                        refused.get_or_insert(refusal);
                    }
                }
            }
            return Err(refused.unwrap_or_else(missed));
        }
        // One line onto another: the crossing nearest the pivot, through
        // each fold line that crosses there (both, where the lines meet on
        // the folded edge), on the wedge and then on the strip.
        let nearest = crossings.first().map(|(_, (v, _, _))| *v);
        let here: Vec<&(Line, Crossing)> = crossings
            .iter()
            .filter(|(_, (v, _, _))| {
                nearest.is_some_and(|n| (v[0] - n[0]).hypot(v[1] - n[1]) < MIN_FEATURE)
            })
            .collect();
        let mut built = Vec::new();
        for edge_on in [SwivelEdgeOn::Wedge, SwivelEdgeOn::Strip] {
            for (fold_by, crossing) in &here {
                match swivel_at(fold_by, *crossing, edge_on) {
                    Ok(b) => built.push(b),
                    Err(refusal) => {
                        refused.get_or_insert(refusal);
                    }
                }
            }
        }
        if built.is_empty() {
            return Err(refused.unwrap_or_else(missed));
        }
        Ok(built)
    }
}

/// Whether the part that moves the line carries the clicked crease itself:
/// some of its paper is a face the clicked line bounds.
fn carries_clicked(built: &OnFold, compiled: &FoldCompiled) -> bool {
    let moving = compiled.wedges.iter().position(|&w| w == built.moving());
    let c = &compiled.compiled;
    moving.is_some()
        && (0..c.scoring.faces.len()).any(|p| {
            c.block_of[p] == moving && built.edge_faces_positions.contains(&c.scoring.old[p])
        })
}

/// A swivel on a folded edge as one candidate built it, and what compiling
/// it the asked way gave.
pub(crate) struct Resolved {
    built: OnFold,
    compiled: Result<FoldCompiled, Refused>,
}

/// One line onto another's candidates at a crossing
/// (`SwivelByEdge::on_fold`), each of their readings compiled
/// ([`compile_layer`]). Whether a reading lands, and where it lays the line,
/// is the same either way: the way only orders the paper
/// (`super::folded_swivel`'s `finish`) and ranks the reading ([`rank`]). So
/// one compile answers both ways (`State::swivel_sites`).
struct Candidates {
    candidates: Vec<OnFold>,
    /// Every reading that lands, in the order tried: its candidate, by
    /// index, and what it compiled.
    lands: Vec<(usize, FoldCompiled)>,
    /// The first candidate's refusal: what is said when none lands.
    first: Option<Refused>,
}

impl Candidates {
    fn compile(
        state: &State,
        candidates: Vec<OnFold>,
        direction: Direction,
        kind: SwivelKind,
    ) -> Self {
        let mut lands = Vec::new();
        let mut first = None;
        for (c, built) in candidates.iter().enumerate() {
            let mut stays = false;
            let mut refused = None;
            for layer in built.readings(state) {
                match compile_layer(state, built, layer, direction, kind) {
                    LayerCompiled::Lands(compiled) => lands.push((c, *compiled)),
                    LayerCompiled::Stays => stays = true,
                    LayerCompiled::Refused(r) => {
                        refused.get_or_insert(r);
                    }
                }
            }
            if first.is_none() {
                first = Some(if stays {
                    edge_stays(built)
                } else {
                    refused.unwrap_or_else(|| internal("a folded edge with no layers"))
                });
            }
        }
        Self {
            candidates,
            lands,
            first,
        }
    }

    /// The reading `direction` folds, by its index in `lands`: the best
    /// ranked ([`rank`]), the first among equals.
    fn best(&self, state: &State, direction: Direction) -> Option<usize> {
        let mut best: Option<(u8, usize)> = None;
        for (k, (c, compiled)) in self.lands.iter().enumerate() {
            let ranked = rank(state, &self.candidates[*c], compiled, direction);
            if best.is_none_or(|(b, _)| ranked > b) {
                best = Some((ranked, k));
            }
        }
        best.map(|(_, k)| k)
    }

    /// The swivel `direction` folds: its best reading, else the first
    /// candidate with its refusal.
    fn resolved(mut self, state: &State, direction: Direction) -> Result<Resolved, Refused> {
        if let Some(k) = self.best(state, direction) {
            let (c, compiled) = self.lands.swap_remove(k);
            return Ok(Resolved {
                built: self.candidates.swap_remove(c),
                compiled: Ok(compiled),
            });
        }
        let none = || internal("a swivel on a folded edge with no candidate");
        let refusal = self.first.ok_or_else(none)?;
        let built = self.candidates.into_iter().next().ok_or_else(none)?;
        Ok(Resolved {
            built,
            compiled: Err(refusal),
        })
    }
}

/// `compiled` prepared ([`Compiled::prepare`]): from `base`, the same
/// reading prepared another way, when there is one, placed again
/// ([`Compiled::prepare_from`]); otherwise prepared, and kept as `base`.
/// Whether it lands does not depend on the way, so neither does a refusal.
fn placed_way(
    state: &State,
    compiled: &Compiled,
    base: &mut Option<Result<Prepared, FoldRefusal>>,
) -> Result<Prepared, FoldRefusal> {
    match base {
        Some(Ok(base)) => Ok(compiled.prepare_from(state, base)),
        Some(Err(refusal)) => Err(refusal.clone()),
        None => base.insert(compiled.prepare(state)).clone(),
    }
}

/// The two lines and the folded edge, as a crossing reads them.
struct Lines<'a> {
    edge: &'a Line,
    ue: Point,
    /// The edge's run's two ends.
    ends: [Point; 2],
    /// Where the edge's line meets the target; None when they are parallel.
    meet: Option<Point>,
    fold_line: &'a Line,
    /// The folded edge's run.
    run: [Point; 2],
    /// Where the edge was clicked, in the model frame.
    clicked: Option<Point>,
    edge_faces: &'a [FaceId],
}

/// A fold line's crossing of the folded edge.
struct Crossed<'a> {
    fold_by: &'a Line,
    vertex: Point,
    at_end: bool,
    /// The edge's line and the target meet there too.
    at_vertex: bool,
    /// A unit normal to the folded edge, into its layers' paper.
    paper: Point,
}

/// What a crossing makes: where the edge's moving part starts and which way
/// it runs (`eₛ`), the two halves of the folded edge, the swivel's two
/// creases and the one the edge folds across.
struct Shape {
    meet: Point,
    es: Point,
    opens: Point,
    stays: Point,
    swivel: Point,
    second: Point,
    mirror: Line,
}

impl Lines<'_> {
    /// The edge does not lie on the part that would lay it on the target.
    fn stays(&self) -> Refused {
        FoldRefusal::SwivelEdgeStays {
            faces: self.edge_faces.to_vec(),
        }
        .into()
    }

    /// The run's far end from a vertex at one of its ends.
    fn far_end(&self, vertex: Point) -> Point {
        let [h1, h2] = self.run;
        if (vertex[0] - h1[0]).hypot(vertex[1] - h1[1]) <= TOL {
            h2
        } else {
            h1
        }
    }

    /// The edge's half-line from `from` toward where it was clicked; when
    /// it was clicked there, toward its run's farther end.
    fn toward_clicked(&self, from: Point) -> Point {
        let ue = self.ue;
        let reach = |p: Point| dot(sub(p, from), ue);
        let toward = self
            .clicked
            .map(reach)
            .filter(|t| t.abs() > MIN_FEATURE)
            .unwrap_or_else(|| {
                let [a, b] = self.ends.map(reach);
                if a.abs() >= b.abs() { a } else { b }
            });
        if toward >= 0.0 { ue } else { neg(ue) }
    }

    /// The edge on the edge layer's wedge, folding across the swivel
    /// crease: the fold line is `s` (the module docs).
    fn on_wedge(
        &self,
        at: &Crossed,
        into_paper: impl Fn(Point) -> Point,
        missed: &impl Fn() -> Refused,
        named_faces: &[FaceId],
    ) -> Result<Shape, Refused> {
        let ue = self.ue;
        let vertex = at.vertex;
        let s_line = match self.meet {
            Some(meet) if !at.at_vertex => Line::from_points(meet, vertex).ok_or_else(missed)?,
            _ => *at.fold_by,
        };
        let swivel = into_paper(s_line.direction());
        // The edge's half-line that moves, from where it starts moving:
        // inside a run, the one on the vertex's side; at an end, where all of
        // the run opens, the one on the run's side of the swivel crease. Where
        // the lines meet at the vertex, the one clicked; along a parallel
        // edge, from where it crosses the folded edge, into the paper.
        let (meet, es) = match self.meet {
            None => {
                let meet = self.edge.intersect(self.fold_line).ok_or_else(missed)?;
                (meet, if dot(ue, swivel) >= 0.0 { ue } else { neg(ue) })
            }
            Some(meet) => {
                let meet = if at.at_vertex { vertex } else { meet };
                let es = if at.at_end {
                    let run_side =
                        Side::of_point(&s_line, self.far_end(vertex)).ok_or_else(missed)?;
                    let on_run = Side::of_point(&s_line, add(meet, ue)) == Some(run_side);
                    if on_run { ue } else { neg(ue) }
                } else if at.at_vertex {
                    self.toward_clicked(vertex)
                } else if dot(sub(vertex, meet), ue) > 0.0 {
                    ue
                } else {
                    neg(ue)
                };
                (meet, es)
            }
        };
        // The folded edge's half on the side of the swivel crease the edge
        // that moves lies on.
        let hd = self.fold_line.direction();
        let edge_side = Side::of_point(&s_line, add(meet, es)).ok_or_else(missed)?;
        let (opens, stays) = if Side::of_point(&s_line, add(vertex, hd)) == Some(edge_side) {
            (hd, neg(hd))
        } else {
            (neg(hd), hd)
        };
        let alpha = angle_between(opens, swivel);
        if alpha.abs() >= std::f64::consts::FRAC_PI_2 - 1e-9 {
            return Err(FoldRefusal::SwivelFoldWide {
                faces: named_faces.to_vec(),
            }
            .into());
        }
        // Where the lines meet at the vertex, the half that moves lies in
        // `D`, from `h₋` (the folded edge itself) up to `s`. Both turns are
        // read toward the paper, which can lie either way round `h₋`.
        if at.at_vertex {
            let wedge = turn_from(opens, at.paper, swivel);
            let turn = turn_from(opens, at.paper, es);
            if !(-ALONG..wedge - ALONG).contains(&turn) {
                return Err(self.stays());
            }
        }
        // The folded edge's half reflected in the swivel crease.
        let c = 2.0 * dot(opens, swivel);
        let second = unit([c * swivel[0] - opens[0], c * swivel[1] - opens[1]])
            .ok_or_else(|| internal("a swivel crease has no direction"))?;
        Ok(Shape {
            meet,
            es,
            opens,
            stays,
            swivel,
            second,
            mirror: s_line,
        })
    }

    /// The edge on the other layer's strip, folding across its second
    /// crease: the fold line is `s′`, and the swivel crease halves the angle
    /// from the half of the folded edge that opens to it (the module docs,
    /// "One line onto another").
    fn on_strip(
        &self,
        at: &Crossed,
        into_paper: impl Fn(Point) -> Point,
        missed: &impl Fn() -> Refused,
        named_faces: &[FaceId],
    ) -> Result<Shape, Refused> {
        let ue = self.ue;
        let vertex = at.vertex;
        let second_line = *at.fold_by;
        let second = into_paper(second_line.direction());
        // The edge's half-line that moves: at an end, the one on the run's
        // side of the second crease; else the one clicked, from where the
        // lines meet; along a parallel edge, into the paper.
        let es = match self.meet {
            None => {
                if dot(ue, second) >= 0.0 {
                    ue
                } else {
                    neg(ue)
                }
            }
            Some(meet) => {
                let meet = if at.at_vertex { vertex } else { meet };
                if at.at_end {
                    let run_side =
                        Side::of_point(&second_line, self.far_end(vertex)).ok_or_else(missed)?;
                    let on_run = Side::of_point(&second_line, add(meet, ue)) == Some(run_side);
                    if on_run { ue } else { neg(ue) }
                } else {
                    self.toward_clicked(meet)
                }
            }
        };
        // The half of the folded edge that opens: on the strip's side of the
        // second crease, the side the edge's moving part lies on.
        let probe = match self.meet {
            Some(meet) if !at.at_vertex => add(meet, es),
            Some(_) => add(vertex, es),
            None => self.ends[0],
        };
        let hd = self.fold_line.direction();
        let edge_side = Side::of_point(&second_line, probe).ok_or_else(missed)?;
        let (opens, stays) = if Side::of_point(&second_line, add(vertex, hd)) == Some(edge_side) {
            (hd, neg(hd))
        } else {
            (neg(hd), hd)
        };
        let swivel = unit(add(opens, second)).ok_or_else(missed)?;
        let alpha = angle_between(opens, swivel);
        if alpha.abs() >= std::f64::consts::FRAC_PI_2 - 1e-9 {
            return Err(FoldRefusal::SwivelFoldWide {
                faces: named_faces.to_vec(),
            }
            .into());
        }
        // Where the lines meet at the vertex, the half that moves lies on
        // the strip, from `s` (a line along it, the strip's edge) up to
        // `s′`, and lands on the paper's side of the folded edge: of the two
        // bisectors there, the one that lays it on the target's half over
        // the layers. Every turn is read toward the paper, which can lie
        // either way round `h₋`.
        if at.at_vertex {
            let strip = turn_from(opens, at.paper, swivel);
            let turn = turn_from(opens, at.paper, es);
            let c = 2.0 * dot(es, second);
            let lands = [c * second[0] - es[0], c * second[1] - es[1]];
            let lands_turn = turn_from(opens, at.paper, lands);
            if !(strip - ALONG..2.0 * strip - ALONG).contains(&turn)
                || !(ALONG..std::f64::consts::PI - ALONG).contains(&lands_turn)
            {
                return Err(self.stays());
            }
        }
        let s_line = Line::from_point_direction(vertex, swivel).ok_or_else(missed)?;
        let meet = match self.meet {
            Some(_) if at.at_vertex => vertex,
            Some(meet) => meet,
            // Along a parallel edge, the moving part starts where the edge
            // crosses the swivel crease.
            None => self.edge.intersect(&s_line).ok_or_else(missed)?,
        };
        Ok(Shape {
            meet,
            es,
            opens,
            stays,
            swivel,
            second,
            mirror: second_line,
        })
    }
}

/// Where the moving wedge's own paper runs along the edge's line, past
/// where it meets the target: the stretch of block `moving`'s sides on that
/// line, as distances along `eₛ` from the meeting point. None when it has no
/// side there, so nothing it carries lands on the target.
///
/// The edge names a line, not one layer's crease: edges stacked along one
/// line of the folded form (the squashed flap's lower-left edge over the
/// base flaps' behind it) all name it, and the wedge's own is the one that
/// swivels.
fn edge_reach(
    state: &State,
    built: &OnFold,
    scoring: &Scoring,
    block_of: &[Option<usize>],
    moving: usize,
) -> Option<[f64; 2]> {
    let geometry = state.geometry();
    let line = Line::from_points(built.edge[0], built.edge[1])?;
    let along = |p: Point| dot(sub(p, built.meet), built.along);
    let mut reach: Option<[f64; 2]> = None;
    for (p, face) in scoring.faces.iter().enumerate() {
        if block_of[p] != Some(moving) {
            continue;
        }
        let isometry = geometry.isometries[scoring.old[p]];
        let m = face.ring.len();
        for i in 0..m {
            let x = isometry.apply(scoring.vertices[face.ring[i].index()]);
            let y = isometry.apply(scoring.vertices[face.ring[(i + 1) % m].index()]);
            if line.distance_to_point(x) > TOL || line.distance_to_point(y) > TOL {
                continue;
            }
            let (a, b) = (along(x).min(along(y)), along(x).max(along(y)));
            if b <= MIN_FEATURE / 2.0 {
                continue;
            }
            let a = a.max(0.0);
            reach = Some(reach.map_or([a, b], |[lo, hi]| [lo.min(a), hi.max(b)]));
        }
    }
    reach
}

/// Whether any paper along the edge's line moves on the far side of where it
/// meets the target: the part of the edge that the swivel leaves in place.
/// Paper creased through the stack (`super::folded_swivel`) must not carry
/// it off.
fn edge_moves_past_meeting(
    state: &State,
    built: &OnFold,
    scoring: &Scoring,
    block_of: &[Option<usize>],
) -> bool {
    let geometry = state.geometry();
    let Some(line) = Line::from_points(built.edge[0], built.edge[1]) else {
        return false;
    };
    let along = |p: Point| dot(sub(p, built.meet), built.along);
    scoring.faces.iter().enumerate().any(|(p, face)| {
        if block_of[p].is_none() {
            return false;
        }
        let isometry = geometry.isometries[scoring.old[p]];
        let m = face.ring.len();
        (0..m).any(|i| {
            let x = isometry.apply(scoring.vertices[face.ring[i].index()]);
            let y = isometry.apply(scoring.vertices[face.ring[(i + 1) % m].index()]);
            line.distance_to_point(x) <= TOL
                && line.distance_to_point(y) <= TOL
                && along(x).min(along(y)) < -MIN_FEATURE / 2.0
        })
    })
}

/// One reading compiled, the edge layer `layer`: what lands the edge on the
/// target, what compiles with the edge staying, or a refusal.
enum LayerCompiled {
    Lands(Box<FoldCompiled>),
    Stays,
    Refused(Refused),
}

fn compile_layer(
    state: &State,
    built: &OnFold,
    layer: usize,
    direction: Direction,
    kind: SwivelKind,
) -> LayerCompiled {
    match compile(state, &built.fan, layer, direction, kind) {
        Ok(compiled)
            if compiled.stacked
                && edge_moves_past_meeting(
                    state,
                    built,
                    &compiled.compiled.scoring,
                    &compiled.compiled.block_of,
                ) =>
        {
            LayerCompiled::Refused(
                FoldRefusal::FanRayBlocked {
                    faces: built.edge_faces.clone(),
                }
                .into(),
            )
        }
        Ok(mut compiled) => {
            compiled.reach = compiled
                .wedges
                .iter()
                .position(|&w| w == built.moving())
                .and_then(|moving| {
                    edge_reach(
                        state,
                        built,
                        &compiled.compiled.scoring,
                        &compiled.compiled.block_of,
                        moving,
                    )
                });
            if compiled.reach.is_some() {
                LayerCompiled::Lands(Box::new(compiled))
            } else {
                LayerCompiled::Stays
            }
        }
        Err(refused) => LayerCompiled::Refused(refused),
    }
}

fn edge_stays(built: &OnFold) -> Refused {
    FoldRefusal::SwivelEdgeStays {
        faces: built.edge_faces.clone(),
    }
    .into()
}

/// The reading that lands the edge on the target, compiled. Otherwise, when
/// a reading compiled, its edge stays (`swivel_edge_stays`); when none did,
/// the first reading's refusal.
fn compile_reading(
    state: &State,
    built: &OnFold,
    direction: Direction,
    kind: SwivelKind,
) -> Result<FoldCompiled, Refused> {
    let mut first: Option<Refused> = None;
    let mut stays = false;
    for layer in built.readings(state) {
        match compile_layer(state, built, layer, direction, kind) {
            LayerCompiled::Lands(compiled) => return Ok(*compiled),
            LayerCompiled::Stays => stays = true,
            LayerCompiled::Refused(refused) => {
                first.get_or_insert(refused);
            }
        }
    }
    if stays {
        return Err(edge_stays(built));
    }
    Err(first.unwrap_or_else(|| internal("a folded edge with no layers")))
}

/// How well a compiled reading of one line onto another fits what was
/// clicked, best highest: the part that moves carries the very crease
/// clicked, not another layer's along the same line (a line precreased
/// through every layer lies on both parts); and the other layer lies on the
/// direction's side of the edge's, as a swivel's does (the module docs), not
/// the edge layer folding toward it — a larger turn of the paper behind.
fn rank(state: &State, built: &OnFold, compiled: &FoldCompiled, direction: Direction) -> u8 {
    let id = |f: usize| state.faces()[f].id;
    let toward = state
        .above(id(compiled.other_layer), id(compiled.edge_layer))
        .is_some_and(|above| above == (direction == Direction::Valley));
    2 * u8::from(carries_clicked(built, compiled)) + u8::from(toward)
}

/// How far a crease runs along `u` from `from` before `to`, and where the
/// part of it seen from the direction's side starts once the nearer layer's
/// crease along the same line is drawn: what a tool draws.
fn seen_from(from: Point, covered_to: Option<Point>, to: Point, u: Point) -> Point {
    match covered_to {
        Some(c) if dot(sub(c, from), u) > dot(sub(to, from), u) - TOL => to,
        Some(c) => c,
        None => from,
    }
}

impl State {
    /// A swivel on a folded edge before it folds (the module docs): its
    /// vertex, creases with their letters as seen, landing, the folded
    /// edge and the half of it that opens, and the paper that moves.
    pub(crate) fn analyse_swivel_on_fold(
        &self,
        op: &SwivelByEdge,
        fold: Point,
    ) -> Result<SwivelEdgeAnalysis, Refused> {
        let direction = self.view().model_direction(op.direction);
        let Resolved { built, compiled } = op.resolve_on_fold(self, fold, direction)?;
        let given = match op.direction {
            Direction::Valley => Letter::Valley,
            Direction::Mountain => Letter::Mountain,
        };
        // The layers' order as the direction names it, the nearer first;
        // the edge's layer is the first reading's when nothing compiled.
        let (edge_layer, other_layer) = match &compiled {
            Ok(c) => (c.edge_layer, c.other_layer),
            Err(_) => {
                let first = built.readings(self)[0];
                let [a, b] = built.fan.faces;
                (first, if first == a { b } else { a })
            }
        };
        let id = |f: usize| self.faces()[f].id;
        let other_nearer = self
            .above(id(other_layer), id(edge_layer))
            .is_some_and(|above| above == (direction == Direction::Valley));
        let layers = if other_nearer {
            vec![id(other_layer), id(edge_layer)]
        } else {
            vec![id(edge_layer), id(other_layer)]
        };
        let v = built.fan.vertex;
        // Where each crease ends: through its layer, when it compiled.
        let reach = |run_end: Option<Point>, u: Point| -> Point {
            run_end.unwrap_or_else(|| {
                let t = [edge_layer, other_layer]
                    .iter()
                    .filter_map(|&f| {
                        crate::compound::swivel::exit(&self.geometry().images[f], v, u)
                    })
                    .fold(0.0, f64::max);
                [v[0] + t * u[0], v[1] + t * u[1]]
            })
        };
        let ends = compiled.as_ref().ok().map(|c| c.ends);
        let edge_s = reach(ends.map(|e| e[0]), built.fan.swivel);
        let other_s = reach(ends.map(|e| e[1]), built.fan.swivel);
        let other_second = reach(ends.map(|e| e[2]), built.fan.second);
        // Where the two layers' swivel creases coincide, the one in the
        // layer the viewer sees on top is the one seen.
        let other_seen_on_top = self
            .seen_above(id(other_layer), id(edge_layer))
            .unwrap_or(other_nearer);
        let (edge_from, other_from) = if other_seen_on_top {
            (seen_from(v, Some(other_s), edge_s, built.fan.swivel), v)
        } else {
            (v, seen_from(v, Some(edge_s), other_s, built.fan.swivel))
        };
        let crease = |ray, direction, from, to, letter, ridge| SwivelCrease {
            ray,
            direction,
            from,
            to,
            letter,
            ridge,
            hidden: false,
        };
        // The odd letter out of the three: open, the other layer's swivel
        // crease (the little wedge folds back over the strip); inside, its
        // second (the strip folds under), the whole line to the meeting
        // point taking the direction's letter.
        let inside = op.kind == SwivelKind::Inside;
        let creases = vec![
            crease(
                SwivelRay::Meet,
                built.fan.swivel,
                edge_from,
                edge_s,
                given,
                false,
            ),
            crease(
                SwivelRay::Meet,
                built.fan.swivel,
                other_from,
                other_s,
                if inside { given } else { opposite(given) },
                !inside,
            ),
            crease(
                SwivelRay::Hinge,
                built.fan.second,
                v,
                other_second,
                if inside { opposite(given) } else { given },
                inside,
            ),
        ];
        let opens_to = {
            let run = built.fan.fold_run;
            let t = run
                .iter()
                .map(|&p| dot(sub(p, v), built.fan.opens))
                .fold(0.0, f64::max);
            [v[0] + t * built.fan.opens[0], v[1] + t * built.fan.opens[1]]
        };
        let regions = compiled
            .as_ref()
            .map(|c| on_fold_regions(self, c))
            .unwrap_or_default();
        Ok(SwivelEdgeAnalysis {
            pivot: built.pivot,
            vertex: v,
            meet: built.meet,
            edge: built.edge,
            edge_faces: built.edge_faces.clone(),
            foot: built.foot,
            target: built.target,
            rotation: built.rotation,
            // The wedge's own side along the edge's line, where it compiled.
            landed: compiled
                .as_ref()
                .ok()
                .and_then(|c| c.landed(&built))
                .map_or_else(|| built.landed.clone(), |segment| vec![segment]),
            creases,
            ridges: Vec::new(),
            ridge: 0,
            layers,
            regions,
            fold: Some(SwivelFold {
                edge: built.fan.fold_run,
                opens: [v, opens_to],
                faces: built.fan.ids(self),
                edge_on: built.edge_on,
            }),
        })
    }

    /// A swivel on a folded edge, landed or refused (the module docs).
    pub(crate) fn swivel_on_fold_within(
        &self,
        op: &SwivelByEdge,
        fold: Point,
        choices: &VertexChoices,
        limits: &CompletionLimits,
    ) -> Result<VertexOutcome, CompoundRefused> {
        let direction = self.view().model_direction(op.direction);
        let Resolved { built, compiled } = op
            .resolve_on_fold(self, fold, direction)
            .map_err(CompoundRefused::Refused)?;
        let reading = compiled.map_err(CompoundRefused::Refused)?;
        let edge_layer = reading.edge_layer;
        reading.land(self, choices, limits, || {
            if op.line_onto_line {
                // The other way may fold the line on the other part.
                return op
                    .resolve_on_fold(self, fold, direction.opposite())
                    .ok()
                    .and_then(|r| r.compiled.ok())
                    .map(|c| c.compiled);
            }
            compile(self, &built.fan, edge_layer, direction.opposite(), op.kind)
                .ok()
                .map(|c| c.compiled)
        })
    }

    /// [`State::swivel_on_fold_within`] each of `ways`, a kind and a
    /// direction as the viewer sees it in place of the op's, compiled once:
    /// a reading lands, and lays the line, alike every way, which only
    /// orders the paper and ranks the readings ([`Candidates`]).
    pub(crate) fn swivel_on_fold_ways(
        &self,
        op: &SwivelByEdge,
        fold: Point,
        ways: &[(SwivelKind, Direction)],
        choices: &VertexChoices,
        limits: &CompletionLimits,
    ) -> Vec<Result<VertexOutcome, CompoundRefused>> {
        let refused_every = |refused: Refused| -> Vec<Result<VertexOutcome, CompoundRefused>> {
            ways.iter()
                .map(|_| Err(CompoundRefused::Refused(refused.clone())))
                .collect()
        };
        let none = || internal("a swivel on a folded edge with no candidate");
        let candidates = match op.on_fold(self, fold) {
            Ok(candidates) => candidates,
            Err(refused) => return refused_every(refused),
        };
        let asked = self.view().model_direction(op.direction);
        // An edge laid onto a line folds its first reading that lands, the
        // same reading every way.
        let mut readings = if op.line_onto_line {
            Candidates::compile(self, candidates, asked, op.kind)
        } else {
            let Some(built) = candidates.into_iter().next() else {
                return refused_every(none());
            };
            match compile_reading(self, &built, asked, op.kind) {
                Ok(reading) => Candidates {
                    candidates: vec![built],
                    lands: vec![(0, reading)],
                    first: None,
                },
                Err(refused) => return refused_every(refused),
            }
        };
        // Each reading scored and landed once, then only placed again: the
        // way it folds changes its placements alone.
        let mut prepared: Vec<Option<Result<Prepared, FoldRefusal>>> =
            (0..readings.lands.len()).map(|_| None).collect();
        let mut outcomes = Vec::with_capacity(ways.len());
        for &(kind, way) in ways {
            let direction = self.view().model_direction(way);
            let Some(k) = readings.best(self, direction) else {
                let refusal = readings.first.clone().unwrap_or_else(none);
                outcomes.push(Err(CompoundRefused::Refused(refusal)));
                continue;
            };
            readings.lands[k].1.set_way(self, direction, kind);
            let reading = &readings.lands[k].1;
            let this = placed_way(self, &reading.compiled, &mut prepared[k]);
            let readings = &readings;
            let prepared = &mut prepared;
            outcomes.push(reading.land_prepared(this, choices, limits, || {
                // The other way may fold the line on the other part.
                let opposite = direction.opposite();
                let Some(other) = readings.best(self, opposite) else {
                    return false;
                };
                let compiled = readings.lands[other].1.compiled_way(self, opposite, kind);
                placed_way(self, &compiled, &mut prepared[other])
                    .is_ok_and(|p| p.complete(&[], &first(limits)).is_ok())
            }));
        }
        outcomes
    }

    /// The picture of a swivel on a folded edge, with `landed`'s cover at
    /// the arrow's head when it is given: the swivel crease from the vertex
    /// across the edge's layer, and the arrow from the wedge that holds the
    /// edge to where it lays it.
    pub(crate) fn swivel_on_fold_action(
        &self,
        op: &SwivelByEdge,
        fold: Point,
        landed: Option<&State>,
    ) -> Result<FoldActionGeometry, Refused> {
        let direction = self.view().model_direction(op.direction);
        let Resolved { built, compiled } = op.resolve_on_fold(self, fold, direction)?;
        let reading = compiled?;
        let compiled = &reading.compiled;
        let scoring = &compiled.scoring;
        let geometry = self.geometry();
        let near = reading.wedges.iter().position(|&w| w == built.moving());
        let reach: Vec<Vec<Point>> = (0..scoring.faces.len())
            .filter(|&p| near.is_some() && compiled.block_of[p] == near)
            .map(|p| {
                let isometry = geometry.isometries[scoring.old[p]];
                let image: Vec<Point> = scoring
                    .polygon(p)
                    .iter()
                    .map(|&q| isometry.apply(q))
                    .collect();
                convex::normalize(&image)
            })
            .collect();
        let line = built.mirror()?;
        let side = reach
            .iter()
            .filter_map(|image| convex::centroid(image))
            .find_map(|c| Side::of_point(&line, c))
            .ok_or_else(|| internal("a swivel's swinging wedge has no side"))?;
        let mut moving: Vec<FaceId> = (0..scoring.faces.len())
            .filter(|&p| compiled.block_of[p].is_some())
            .map(|p| self.faces()[scoring.old[p]].id)
            .collect();
        moving.sort_unstable();
        moving.dedup();
        let analysis = FoldAnalysis {
            line,
            side,
            snap: Snap::NONE,
            direction,
            flaps: Vec::new(),
            picked: Vec::new(),
            added: Vec::new(),
            moving,
        };
        self.fold_action_within(
            &analysis,
            ActionKind::Fold,
            landed,
            Within {
                ray: Some((built.fan.vertex, built.mirror_ray())),
                reach: Some(&reach),
            },
        )
    }
}

impl State {
    /// Where the line `op.edge` names, laid onto `op.target`, can swivel
    /// (the module docs, "One line onto another"): every folded edge a line
    /// halfway between them crosses, where a swivel compiles valley or
    /// mountain; nearest where the lines meet first (where the line was
    /// clicked, for parallel lines), then the smaller turn. Several folded
    /// edges can end where the lines meet: a roof's two slopes at its apex.
    /// Each site's `fold` names it: the op with that `fold` and
    /// `line_onto_line` set swivels there. The op's pivot, fold and
    /// direction are not read; whether a site lands is the landing's to say.
    ///
    /// `onto`, when given, is where on the target the line may land: model
    /// frame stretches of it, the creases a tool offers. Only the sites that
    /// lay the line on one of them some way are listed ([`lands_on`]), and a
    /// crossing that cannot is passed over before it compiles: wherever its
    /// paper reaches, the line's stretch past where the lines meet, laid
    /// across the fold line, misses them all. None: anywhere on the target.
    pub fn swivel_sites(&self, op: &SwivelByEdge, onto: Option<&[[Point; 2]]>) -> Vec<SwivelSite> {
        let Ok(run) = line_run(self, op.edge) else {
            return Vec::new();
        };
        let Some(edge) = Line::from_points(run.ends[0], run.ends[1]) else {
            return Vec::new();
        };
        let Some(target) = Line::new(op.target.n, op.target.d).filter(|t| t.d.is_finite()) else {
            return Vec::new();
        };
        let Some((meet, folds)) = fold_lines(&edge, &target) else {
            return Vec::new();
        };
        let from = meet.or_else(|| self.resolve_point(op.edge));
        let paper = paper_along(self, &edge);
        let creases = self.creases();
        let images = &self.geometry().vertex_images;
        let mut seen = vec![false; creases.len()];
        let mut sites: Vec<SwivelSite> = Vec::new();
        for k in 0..creases.len() {
            if seen[k] || !creases[k].kind.is_folded() {
                continue;
            }
            seen[k] = true;
            let [a, b] = creases[k].vertices.map(|v| self.vertices()[v.index()]);
            let Ok(fold_run) = edge_run(self, [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0]) else {
                continue;
            };
            for &c in &fold_run.creases {
                seen[c] = true;
            }
            let [h1, h2] = fold_run.ends;
            let Some(fold_line) = Line::from_points(h1, h2) else {
                continue;
            };
            let run_length = (h2[0] - h1[0]).hypot(h2[1] - h1[1]);
            let mut crossings: Vec<Point> = Vec::new();
            for v in folds.iter().filter_map(|f| f.intersect(&fold_line)) {
                let along = dot(sub(v, h1), sub(h2, h1)) / run_length;
                let on_run = (-TOL..=run_length + TOL).contains(&along);
                if on_run
                    && !crossings
                        .iter()
                        .any(|w| (w[0] - v[0]).hypot(w[1] - v[1]) < MIN_FEATURE)
                {
                    crossings.push(v);
                }
            }
            for (i, &v) in crossings.iter().enumerate() {
                let gap = crossings
                    .iter()
                    .enumerate()
                    .filter(|&(j, _)| j != i)
                    .map(|(_, w)| (w[0] - v[0]).hypot(w[1] - v[1]))
                    .fold(f64::INFINITY, f64::min);
                let Some(fold) = sheet_point_near(self, images, &fold_run.creases, v, gap) else {
                    continue;
                };
                let Some(pivot) = self.resolve_point(fold) else {
                    continue;
                };
                let site_op = SwivelByEdge {
                    pivot,
                    fold: Some(fold),
                    line_onto_line: true,
                    ..op.clone()
                };
                let Ok(candidates) = site_op.on_fold(self, fold) else {
                    continue;
                };
                if onto.is_some_and(|onto| {
                    !candidates
                        .iter()
                        .any(|built| built.may_land_on(&paper, onto))
                }) {
                    continue;
                }
                // Compiled once for both ways (`Candidates`); each way's
                // reading, where it lands at this crossing.
                let asked = self.view().model_direction(op.direction);
                let compiled = Candidates::compile(self, candidates, asked, op.kind);
                let ways = [Direction::Valley, Direction::Mountain].map(|way| {
                    compiled
                        .best(self, self.view().model_direction(way))
                        .map(|k| &compiled.lands[k])
                        .map(|(c, reading)| (&compiled.candidates[*c], reading))
                        .filter(|(built, _)| {
                            let at = built.fan.vertex;
                            (at[0] - v[0]).hypot(at[1] - v[1]) < MIN_FEATURE
                        })
                });
                let turns = ways.map(|way| way.map(|(built, _)| built.rotation.abs()));
                let Some(rotation) = turns.iter().flatten().copied().reduce(f64::min) else {
                    continue;
                };
                let landed = ways.map(|way| way.and_then(|(built, reading)| reading.landed(built)));
                let lays = |landed: &[Point; 2]| {
                    onto.is_none_or(|onto| onto.iter().any(|&section| lands_on(*landed, section)))
                };
                if !landed.iter().flatten().any(lays) {
                    continue;
                }
                sites.push(SwivelSite {
                    fold,
                    vertex: v,
                    compiles: turns.map(|t| t.is_some()),
                    rotation,
                    landed,
                });
            }
        }
        let off = |site: &SwivelSite| {
            from.map_or(0.0, |from| {
                (site.vertex[0] - from[0]).hypot(site.vertex[1] - from[1])
            })
        };
        sites.sort_by(|p, q| {
            let near = (off(p) - off(q)).abs() < MIN_FEATURE;
            let by_turn = p.rotation.total_cmp(&q.rotation);
            if near {
                by_turn
            } else {
                off(p).total_cmp(&off(q))
            }
        });
        sites
    }
}

/// The paper a line has along it, in the model frame: every crease whose
/// image lies on it.
fn paper_along(state: &State, line: &Line) -> Vec<[Point; 2]> {
    let images = &state.geometry().vertex_images;
    state
        .creases()
        .iter()
        .map(|c| c.vertices.map(|v| images[v.index()]))
        .filter(|ends| ends.iter().all(|&p| line.distance_to_point(p) <= TOL))
        .collect()
}

/// Whether a swivel that lays its line at `landed` lays it on `section`,
/// another stretch of the target in the model frame: whether they share
/// more than a feature's length along it (owner feedback, 2026-12-08: a line
/// is laid on another only where their paper overlaps).
pub fn lands_on(landed: [Point; 2], section: [Point; 2]) -> bool {
    let (Some(line), Some(u)) = (
        Line::from_points(landed[0], landed[1]),
        unit(sub(landed[1], landed[0])),
    ) else {
        return false;
    };
    if section.iter().any(|&p| line.distance_to_point(p) > TOL) {
        return false;
    }
    let along = |p: Point| dot(sub(p, landed[0]), u);
    let (a, b) = (along(section[0]), along(section[1]));
    along(landed[1]).min(a.max(b)) - a.min(b).max(0.0) > MIN_FEATURE
}

/// A sheet point on the folded edge's run whose image lies near `v`, on a
/// crease of the run through or ending at it, nearer `v` than any other
/// crossing (`gap` away): a point that names the crossing at `v`.
fn sheet_point_near(
    state: &State,
    images: &[Point],
    run: &[usize],
    v: Point,
    gap: f64,
) -> Option<Point> {
    run.iter().find_map(|&k| {
        let vertices = state.creases()[k].vertices;
        let [a, b] = vertices.map(|w| images[w.index()]);
        let length = (b[0] - a[0]).hypot(b[1] - a[1]);
        if length <= MIN_FEATURE {
            return None;
        }
        let t = dot(sub(v, a), sub(b, a)) / length;
        if !(-TOL..=length + TOL).contains(&t) {
            return None;
        }
        let step = (length / 4.0).min(gap / 3.0);
        let t = if t <= length / 2.0 {
            t + step
        } else {
            t - step
        };
        let [sa, sb] = vertices.map(|w| state.vertices()[w.index()]);
        let f = t / length;
        Some([sa[0] + f * (sb[0] - sa[0]), sa[1] + f * (sb[1] - sa[1])])
    })
}

/// The paper a swivel on a folded edge moves, by wedge, in the parent's
/// model frame.
pub(super) fn on_fold_regions(state: &State, reading: &FoldCompiled) -> Vec<SwivelRegion> {
    let geometry = state.geometry();
    let compiled = &reading.compiled;
    let scoring = &compiled.scoring;
    (0..scoring.faces.len())
        .filter_map(|p| {
            let wedge = *reading.wedges.get(compiled.block_of[p]?)?;
            let isometry = geometry.isometries[scoring.old[p]];
            let image: Vec<Point> = scoring
                .polygon(p)
                .iter()
                .map(|&q| isometry.apply(q))
                .collect();
            Some(SwivelRegion {
                wedge,
                polygon: convex::normalize(&image),
            })
        })
        .collect()
}
