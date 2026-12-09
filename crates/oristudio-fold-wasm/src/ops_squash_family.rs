//! The vertex folds — squash, petal fold, rabbit ear, swivel (plan Phase 11)
//! — on the bridge.
//!
//! **Ops** are the Fold document's own shapes (`FoldSquashOp`,
//! `FoldPetalOp`, `FoldRabbitEarOp`, `FoldSwivelOp` in
//! `apps/web/src/fold/document/foldSequenceDocument.ts`). What names paper is
//! a sheet point, resolved here in the parent (plan D6): the flap and the
//! petal on their layers, a point on H's precrease or H's two ends, the
//! triangle's corners, the swivel's vertex and the points its rays run
//! toward, the stayer. A petal fold's H named by its ends need not be
//! creased: the engine creases it (`PetalHinge::Points`). What
//! the step chose is a result: the spine's target and the emergent ray are
//! directions in the parent's model frame, and replay takes the nearest (an
//! axiom's root is replayed the same way). A step's `choices.completion` is
//! the engine's `VertexChoices` as it is. A rabbit ear's fourth crease rises
//! as its ridge, so it has none to choose: an older step's `ridge` is an
//! unknown field, ignored. A squash of a flap whose walls are several plies
//! stores `opening` when it opens elsewhere than between them: how many of
//! its layers at the flap point lie above the opening, a depth at a sheet
//! point as a seed's is. The question answers which openings land
//! (`openings`, 1 to the analysis' `layers` − 1). A squash refused as asked
//! that lands opened deeper — a closed pocket, which the engine reads only
//! for an opening asked — is answered for the opening it opens at unless the
//! folder steps it, marked `deeper`: the step stores that opening.
//!
//! A swivel takes one of three forms ([`SwivelOp`]): by its rays, by its
//! valley and mountain, or by its edge (`via: 'edge'`: the pivot, a sheet point on the edge, the target line as
//! a crease's point or two points, the layers, the direction, and the ridge
//! when it is not the foot's — a direction, the nearer far ray taken, the
//! choice stored as its result). `compound_analysis` answers the edge form
//! with `kind: 'swivel-by-edge'` (the engine's `SwivelEdgeAnalysis`: vertex,
//! creases with their letters as seen, landing, ridges, moving regions) and
//! per ridge in `emergents`; a refusal's `use_emergent` fix names the other
//! ridge, to store as `ridge`. The edge form on a folded edge names `fold`,
//! a sheet point on that folded crease, in place of `pivot` and `seed` and
//! with no ridge (engine `compound::swivel_on_edge`): its answer adds the
//! folded edge (`fold`), lists no ridges, and says which directions land
//! (`directions`, valley then mountain). An older build reads `fold` as a
//! key it does not know and locks the step. It is the open swivel, or with
//! `swivel: 'inside'` the inside one, its strip tucked between the two
//! layers; the answer says which ways land of both kinds (`kinds`, open
//! then inside, each valley then mountain) — its choices besides the
//! order. A build before the inside swivel reads `swivel` as a key it does
//! not know and locks the step rather than fold it open.
//!
//! With `lineOntoLine: true` the edge form on a folded edge lays one line
//! onto another (engine `SwivelByEdge::line_onto_line`): `edge` names any
//! line that folds, a flat crease too, and the folded edge through `fold` is
//! where the swivel that lays it onto `target` meets; which part of the
//! paper carries the line is the engine's to find. Where a line can swivel
//! is its own question (`swivel_sites`): each site's `fold` is the sheet
//! point the op then names. An older build reads `lineOntoLine` as a key it
//! does not know and locks the step.
//!
//! The valley-and-mountain form (`via: 'valley-mountain'`, engine
//! `compound::swivel_valley_mountain`) names the two creases the swivel makes
//! on the layer that faces the viewer, each a located line as a fold along
//! a line stores it (an existing crease by a sheet point, a line through two
//! sheet points, or an axiom's inputs with the root taken), and the kind; no
//! direction, since its letters are the viewer's. Its answer is `kind:
//! 'swivel-valley-mountain'` (vertex, creases with their letters as seen —
//! the one on the layer behind split where it is `hidden` — layers, moving
//! regions, the folded edge), and `kinds` says which kinds land, each in the
//! valley column: folded away from the viewer its letters would swap, which
//! is the same two lines named the other way round, so the mountain column
//! is always false.
//!
//! Its valley may be the crease on the layer behind instead (`valleyOn:
//! 'behind'`, engine `SwivelValleyOn`): the crease a diagram draws as the
//! swivel's valley where it shows past the front layer's edge. Absent, it
//! is the front layer's, as every earlier step stored it; an older build
//! reads `valleyOn` as a key it does not know and locks the step rather
//! than fold the other swivel. Where the valley reads two ways, the answer
//! says which land (`valleys`, in front then behind, the kind as asked),
//! which reading it is for (`valley_on`), and which the points the valley
//! was picked by lie on (`valley_picked`): a tool offers both and starts
//! from the one the folder pointed at. A free line is stored by its ends on
//! the paper, not where it was clicked, so a tool asking about one sends its
//! clicks' sheet points as `valleyPicks`, which a step never stores. One
//! refused as asked before it could be analysed is answered for the other
//! reading when that one can be, which the step must store. With `otherEnd`
//! these are the second swivel's, unless its valley is the first's, which it
//! reads as the first does.
//!
//! **Replay** (`FoldEngine::apply`, through the compound seam,
//! [`crate::compound`]): a stored step lands, or is refused — the engine's
//! refusal, a stored choice that no longer resolves (`choice_broken`), or a
//! completion that leaves a choice the step does not store
//! (`choice_needed`) — and the replay marks it broken. A landed one reports
//! as the step's `compound`, `{ family: 'vertex', kind, … }`; its summary is
//! the diff from its parent.
//!
//! **The picture** (`FoldEngine::action` before it lands, `step_action` once
//! it has) is the engine's along the one crease that tells the fold best
//! (`compound::vertex`): a squash's lower crease with its arrow and the push
//! onto its spine, a petal fold's H, a fan's crease from its center. A
//! vertex fold folds along no one line, so it answers none of a plain fold's
//! other queries (what moves, its depth choices).
//!
//! **The tools** ask the compound question, as the reverse fold's do: what
//! the op names (its flap, line or fan), which of a fan's fourth rays land,
//! and the orders it leaves, each the `completion` that picks it. A tool
//! then previews and commits the step with its choices through `step`, like
//! any other. The calls below are the family's
//! own besides ([`Pending`]): a fold that leaves a choice is held under its
//! own handle, like an opened import, and each pick lands one order as a
//! held state with the choices the step stores.
//!
//! ```ts
//! // `apps/web/src/fold/engine/foldEngineSquashWire.ts` holds these shapes.
//! class FoldEngine {
//!   /** For a vertex op, `{ family: 'vertex', analysis, emergents, orders }`:
//!    *  the flap, line or fan it names, before it folds, and the choices it
//!    *  leaves. */
//!   compound_analysis(state: number, op: FoldVertexOp, choices?: FoldChoices):
//!     Outcome<FoldCompoundAnalysis>;
//!   /** Fold it: landed (a held state, as `apply` returns it) or a choice
//!    *  of orders held under `pending`. `choices` may be undefined. */
//!   vertex_fold(state: number, op: FoldVertexOp, choices?: FoldChoices): Outcome<VertexTried>;
//!   /** Land one listed order per component; its `compound.stored` is what
//!    *  the step stores. */
//!   vertex_pick(pending: number, choice: Uint32Array): Outcome<Applied>;
//!   /** Let pending choices go; how many were held. */
//!   release_vertex_choices(pending: Uint32Array): number;
//!   /** Where the line through each edge op's `edge` can be laid onto its
//!    *  `target`, on a flat state or a 3D one's working plane: each site's
//!    *  `fold`, for the op with `lineOntoLine`. Ops alike but for a target
//!    *  on one line share one answer, found once. Their pivot and fold are
//!    *  not read. */
//!   swivel_sites(state: number, ops: FoldSwivelEdgeOp[]): FoldSwivelSites;
//! }
//! ```

use std::collections::HashMap;

use oristudio_fold::{
    ChoiceCount, CompoundRefused, Direction, FanAnalysis, FoldActionGeometry, LineRefusal,
    PetalAnalysis, PetalFold, PetalHinge, RabbitEar, Refused, Squash, SquashAnalysis, State,
    StepSummary, Swivel, SwivelByEdge, SwivelEdgeAnalysis, SwivelKind, SwivelPair, SwivelSite,
    SwivelValleyMountain, SwivelValleyMountainAnalysis, SwivelValleyOn, VertexChoice,
    VertexChoices, VertexFolded, VertexOutcome, WitnessOrder, lands_on,
};
use oristudio_fold::{numerics::MIN_FEATURE, reversal::StateRef};
use oristudio_geometry::Line;
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

use crate::bridge::{Bridge, settle};
use crate::compound::{
    CompoundAsked, CompoundLanded, CompoundOp, CompoundStepReport, Parent, compound_refusal, landed,
};
use crate::ops_reverse::MAX_ORDERS;
use crate::resolve::{Rejection, check_choices, finite_point};
use crate::spatial::compound::PlacedCompound;
use crate::wire::{
    Applied, BridgeError, BridgeRefusal, Choices, LineInput, Op, Outcome, Point, RefInput, Refusal,
    SeedInput,
};
use crate::{FoldEngine, bridge_error, parse_choices, parse_op, to_js_value};

// ---------------------------------------------------------------------------
// The document's ops

/// `FoldSquashOp`: the flap by a sheet point on its upper layer as the
/// viewer sees it; where its spine lands, a model-frame direction from the
/// vertex (absent: the hinge line); valley or mountain as seen; and a drawn
/// hinge, located as a fold's line is (absent: the hinge the lower layer
/// folds over), only the flap's end on the flap point's side squashing; and
/// for a flap whose walls are several plies, how many of its layers at the
/// flap point lie above where it opens (absent: between its walls).
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SquashOp {
    #[serde(default)]
    pub plane: Option<crate::wire::WorkingPlane>,
    pub flap: Point,
    #[serde(default)]
    pub target: Option<Point>,
    pub direction: Direction,
    #[serde(default)]
    pub hinge: Option<LocatedLine>,
    #[serde(default)]
    pub opening: Option<usize>,
}

/// `FoldPetalOp`: H by a sheet point inside its precrease's sheet segment
/// (`crease`, H and the kite creases precreased), or by two sheet points,
/// its ends, that need not be on any crease (`ends`, the fold creasing what
/// is missing) — one of the two; the petal by a sheet point on the flap's top
/// layer below H; the direction.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct PetalOp {
    #[serde(default)]
    pub plane: Option<crate::wire::WorkingPlane>,
    #[serde(default)]
    pub crease: Option<Point>,
    #[serde(default)]
    pub ends: Option<[Point; 2]>,
    pub petal: Point,
    pub direction: Direction,
}

/// `FoldRabbitEarOp`: the triangle's corners as sheet points, the emergent
/// ray as a model-frame direction from the incenter, the layers at the
/// incenter (`seed`), a sheet point that stays, the direction. An older
/// step's `ridge` is not read.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct RabbitEarOp {
    #[serde(default)]
    pub plane: Option<crate::wire::WorkingPlane>,
    pub corners: [Point; 3],
    pub emergent: Point,
    pub seed: SeedInput,
    pub stayer: Point,
    pub direction: Direction,
}

/// A swivel op in one of the document's forms: by its rays (`FoldSwivelOp`,
/// no `via`), by its edge (`FoldSwivelEdgeOp`, `via: 'edge'`) or by its
/// valley and mountain (`FoldSwivelValleyMountainOp`,
/// `via: 'valley-mountain'`). Any other `via` is the caller's mistake.
#[derive(Debug, Clone, PartialEq)]
pub enum SwivelOp {
    Rays(SwivelRaysOp),
    Edge(SwivelEdgeOp),
    ValleyMountain(SwivelValleyMountainOp),
}

impl<'de> Deserialize<'de> for SwivelOp {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<SwivelOp, D::Error> {
        use serde::de::Error;
        let value = serde_json::Value::deserialize(deserializer)?;
        match value.get("via") {
            None => serde_json::from_value(value)
                .map(SwivelOp::Rays)
                .map_err(D::Error::custom),
            Some(via) if via == "edge" => serde_json::from_value(value)
                .map(SwivelOp::Edge)
                .map_err(D::Error::custom),
            Some(via) if via == "valley-mountain" => serde_json::from_value(value)
                .map(SwivelOp::ValleyMountain)
                .map_err(D::Error::custom),
            Some(via) => Err(D::Error::custom(format!(
                "a swivel's `via` is 'edge', 'valley-mountain' or absent, got {via}"
            ))),
        }
    }
}

/// `FoldSwivelOp`: the vertex and the points its three given rays run
/// toward as sheet points, the emergent ray as a model-frame direction, the
/// layers at the vertex, a sheet point that stays, the direction.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct SwivelRaysOp {
    #[serde(default)]
    pub plane: Option<crate::wire::WorkingPlane>,
    pub vertex: Point,
    pub toward: [Point; 3],
    pub emergent: Point,
    pub seed: SeedInput,
    pub stayer: Point,
    pub direction: Direction,
}

/// `FoldSwivelEdgeOp`: swivel the edge through the sheet point `edge` (a raw
/// edge or a folded crease) onto `target`, its creases meeting at one of:
///
/// - **a free vertex** (`FoldSwivelFreeOp`): the sheet point `pivot`, its
///   image moved onto the nearer bisector of edge and target; with the
///   layers at the vertex (`seed`), and the ridge, a model-frame direction,
///   when it is not the crease square to the edge;
/// - **a folded edge** (`FoldSwivelOnFoldOp`): the folded crease through the
///   sheet point `fold`, where the bisector nearer it crosses that crease —
///   the classic swivel, through the two layers the folded edge joins, so
///   it has no `seed` and no ridge to choose (engine
///   `compound::swivel_on_edge`).
///
/// One of `pivot` and `fold`, never both; the direction. The target is a
/// crease or edge by a sheet point on it (`via: 'crease'`) or the line
/// through two sheet points' images (`via: 'free'`): an axiom's would need a
/// root the step does not store, and a model line is not one it can store.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct SwivelEdgeOp {
    #[serde(default)]
    pub plane: Option<crate::wire::WorkingPlane>,
    #[serde(default)]
    pub pivot: Option<Point>,
    #[serde(default)]
    pub fold: Option<Point>,
    pub edge: Point,
    pub target: LineInput,
    #[serde(default)]
    pub seed: Option<SeedInput>,
    #[serde(default)]
    pub ridge: Option<Point>,
    pub direction: Direction,
    /// On a folded edge, `'inside'` for the inside swivel, the strip tucked
    /// between the two layers; absent (or `'open'`) for the open one. At a
    /// free vertex the engine refuses an inside one (`swivel_inside_free`).
    #[serde(default)]
    pub swivel: Option<SwivelKind>,
    /// One line laid onto another (the module docs): `edge` names any line
    /// that folds. Only with `fold`.
    #[serde(default, rename = "lineOntoLine")]
    pub line_onto_line: bool,
}

/// A line as a step stores it to locate it again: an existing crease or edge
/// by a sheet point, the line through two sheet points, or an axiom's inputs
/// with the root taken (`FoldLocatedLine`).
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LocatedLine {
    pub line: LineInput,
    #[serde(default)]
    pub root: Option<Line>,
}

/// `FoldSwivelValleyMountainOp`: the valley and the mountain the swivel makes
/// on the layer that faces the viewer, and the kind, open unless `'inside'`;
/// the valley's layer, the one behind with `valleyOn: 'behind'`; and
/// `otherEnd`, the second swivel made with it where a crease of each is the
/// same crease (engine `compound::swivel_pair`), of the same kind.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SwivelValleyMountainOp {
    #[serde(default)]
    pub plane: Option<crate::wire::WorkingPlane>,
    pub via: String,
    pub valley: LocatedLine,
    pub mountain: LocatedLine,
    #[serde(default)]
    pub swivel: Option<SwivelKind>,
    #[serde(default, rename = "valleyOn")]
    pub valley_on: SwivelValleyOn,
    #[serde(default, rename = "otherEnd")]
    pub other_end: Option<SwivelOtherEndOp>,
    /// The tools' addition, which the document never writes: the sheet
    /// points the asked valley was clicked through, where its line does not
    /// keep them — a free line is stored by its ends on the paper. They name
    /// the reading the tools start from (`valley_picked`) in place of the
    /// points its line was picked by.
    #[serde(default, rename = "valleyPicks")]
    pub valley_picks: Option<Vec<Point>>,
}

/// `FoldSwivelOtherEnd`: the valley and the mountain of the swivel at the
/// other end of the crease the two share, located as the first's are, and
/// its valley's layer.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SwivelOtherEndOp {
    pub valley: LocatedLine,
    pub mountain: LocatedLine,
    #[serde(default, rename = "valleyOn")]
    pub valley_on: SwivelValleyOn,
}

impl SwivelValleyMountainOp {
    /// The valley whose reading a tool asks about (module docs): the second
    /// swivel's with its other end, else this one's.
    fn asked_valley(&self) -> (&LocatedLine, SwivelValleyOn) {
        match &self.other_end {
            Some(other) => (&other.valley, other.valley_on),
            None => (&self.valley, self.valley_on),
        }
    }
}

/// `op` with the asked valley ([`SwivelValleyMountainOp::asked_valley`]) read
/// on `valley_on`; any other op unchanged.
pub(crate) fn with_valley_on(op: &Op, valley_on: SwivelValleyOn) -> Op {
    let mut op = op.clone();
    if let Op::Swivel(SwivelOp::ValleyMountain(swivel)) = &mut op {
        match &mut swivel.other_end {
            Some(other) => other.valley_on = valley_on,
            None => swivel.valley_on = valley_on,
        }
    }
    op
}

/// The sheet points a located line was picked by: a crease's point, the two
/// a line runs through, an axiom's points and the ends of its edges.
fn picked_by(located: &LocatedLine) -> Vec<Point> {
    match &located.line {
        LineInput::Crease { at } => vec![*at],
        LineInput::Free { through } => through.to_vec(),
        LineInput::Axiom { inputs, .. } => inputs
            .iter()
            .flat_map(|input| match input {
                RefInput::Point { at } | RefInput::Mark { at, .. } => vec![*at],
                RefInput::Edge { a, b } => vec![*a, *b],
            })
            .collect(),
        LineInput::Model { .. } => Vec::new(),
    }
}

/// A located line in the parent's model frame: an axiom's root as stored,
/// replayed onto the nearest candidate; a crease's or two points' line.
fn located_line(parent: &State, located: &LocatedLine) -> Result<Line, Rejection> {
    match &located.line {
        LineInput::Axiom { axiom, inputs } => {
            let root = crate::resolve::model_line(
                located.root.as_ref().ok_or(BridgeRefusal::RootMissing)?,
            )?
            .0;
            let axiom = crate::resolve::axiom_of(*axiom, inputs)?;
            Ok(parent.axiom_root(&axiom, &root)?.candidate.line)
        }
        _ if located.root.is_some() => {
            Err(BridgeRefusal::UnexpectedChoice { choice: "root" }.into())
        }
        LineInput::Model { .. } => Err(BridgeError::InvalidInput(
            "a saved located line needs sheet references".into(),
        )
        .into()),
        _ => swivel_target(parent, &located.line),
    }
}

/// A vertex op resolved in its parent: the engine's op, and the choice the
/// step stores.
#[derive(Debug, Clone)]
pub struct VertexFold {
    pub op: EngineOp,
    pub choices: VertexChoices,
    /// A swivel by its valley and mountain's: the sheet points its asked
    /// valley was picked by, which say the layer the folder meant (module
    /// docs). Empty for every other fold.
    pub valley_picks: Vec<Point>,
}

/// The engine's vertex op.
#[derive(Debug, Clone)]
pub enum EngineOp {
    Squash(Squash),
    Petal(PetalFold),
    RabbitEar(RabbitEar),
    Swivel(Swivel),
    SwivelByEdge(SwivelByEdge),
    SwivelValleyMountain(SwivelValleyMountain),
    /// A swivel by its valley and mountain with its other end (`otherEnd`).
    SwivelPair(SwivelPair),
}

/// Resolve a vertex op's anchors in `parent`; any other op is the caller's
/// mistake. Its choices are checked before (`resolve::check_choices`).
pub fn resolve(parent: &State, op: &Op, choices: &Choices) -> Result<VertexFold, Rejection> {
    let wire = op;
    let image = |name: &str, p: Point| -> Result<Point, Rejection> {
        finite_point(name, p)?;
        parent.resolve_point(p).ok_or(Rejection::Refused(
            LineRefusal::PointOffPaper { point: p }.into(),
        ))
    };
    let direction = |name: &str, d: Point| -> Result<Point, BridgeError> {
        finite_point(name, d)?;
        if d[0].hypot(d[1]) > 0.0 {
            Ok(d)
        } else {
            Err(BridgeError::InvalidInput(format!(
                "{name} has no direction"
            )))
        }
    };
    let op = match op {
        Op::Squash(op) => {
            finite_point("flap", op.flap)?;
            EngineOp::Squash(Squash {
                flap: op.flap,
                target: op.target.map(|t| direction("target", t)).transpose()?,
                direction: op.direction,
                hinge: op
                    .hinge
                    .as_ref()
                    .map(|hinge| located_line(parent, hinge))
                    .transpose()?,
                opening: op.opening,
            })
        }
        Op::Petal(op) => {
            finite_point("petal", op.petal)?;
            let hinge = match (op.crease, op.ends) {
                (Some(crease), None) => {
                    finite_point("crease", crease)?;
                    let line = parent
                        .crease_at(crease)
                        .and_then(|c| parent.crease_line(c.id))
                        .ok_or(BridgeRefusal::CreaseNotFound { point: crease })?;
                    PetalHinge::Crease { line }
                }
                (None, Some([a, b])) => {
                    // As a free line's two points resolve (the crimp's
                    // second line's rule).
                    let (from, to) = (image("ends", a)?, image("ends", b)?);
                    let distance = (to[0] - from[0]).hypot(to[1] - from[1]);
                    if distance < MIN_FEATURE {
                        return Err(LineRefusal::FreeLineTooShort { a, b, distance }.into());
                    }
                    PetalHinge::Points { from, to }
                }
                _ => {
                    return Err(BridgeError::InvalidInput(
                        "a petal fold names H by `crease` or by `ends`, one of the two".to_string(),
                    )
                    .into());
                }
            };
            EngineOp::Petal(PetalFold {
                hinge,
                petal: op.petal,
                direction: op.direction,
            })
        }
        Op::RabbitEar(op) => {
            finite_point("stayer", op.stayer)?;
            let [a, b, c] = op.corners;
            EngineOp::RabbitEar(RabbitEar {
                corners: [
                    image("corners", a)?,
                    image("corners", b)?,
                    image("corners", c)?,
                ],
                emergent: direction("emergent", op.emergent)?,
                layers: seed(&op.seed)?,
                stayer: op.stayer,
                direction: op.direction,
            })
        }
        Op::Swivel(SwivelOp::Rays(op)) => {
            finite_point("stayer", op.stayer)?;
            let [a, b, c] = op.toward;
            EngineOp::Swivel(Swivel {
                vertex: image("vertex", op.vertex)?,
                toward: [
                    image("toward", a)?,
                    image("toward", b)?,
                    image("toward", c)?,
                ],
                emergent: direction("emergent", op.emergent)?,
                layers: seed(&op.seed)?,
                stayer: op.stayer,
                direction: op.direction,
            })
        }
        Op::Swivel(SwivelOp::ValleyMountain(op)) => {
            let kind = op.swivel.unwrap_or_default();
            let first = SwivelValleyMountain {
                valley: located_line(parent, &op.valley)?,
                mountain: located_line(parent, &op.mountain)?,
                kind,
                valley_on: op.valley_on,
            };
            match &op.other_end {
                None => EngineOp::SwivelValleyMountain(first),
                Some(other) => EngineOp::SwivelPair(SwivelPair {
                    swivels: [
                        first,
                        SwivelValleyMountain {
                            valley: located_line(parent, &other.valley)?,
                            mountain: located_line(parent, &other.mountain)?,
                            kind,
                            valley_on: other.valley_on,
                        },
                    ],
                }),
            }
        }
        Op::Swivel(SwivelOp::Edge(op)) => {
            finite_point("edge", op.edge)?;
            let mistake = |message: &str| -> Rejection {
                BridgeError::InvalidInput(message.to_string()).into()
            };
            let kind = op.swivel.unwrap_or_default();
            if op.line_onto_line && op.fold.is_none() {
                return Err(mistake(
                    "a line laid onto a line swivels on a folded edge: it names `fold`",
                ));
            }
            let by_edge = match (op.pivot, op.fold, &op.seed) {
                (Some(pivot), None, Some(layers)) => SwivelByEdge {
                    pivot: image("pivot", pivot)?,
                    edge: op.edge,
                    target: swivel_target(parent, &op.target)?,
                    layers: seed(layers)?,
                    ridge: op.ridge.map(|r| direction("ridge", r)).transpose()?,
                    direction: op.direction,
                    fold: None,
                    kind,
                    line_onto_line: false,
                },
                (None, Some(fold), None) if op.ridge.is_none() => SwivelByEdge {
                    // The bisector nearer the point clicked on the folded
                    // edge is the one its creases meet on.
                    pivot: image("fold", fold)?,
                    edge: op.edge,
                    target: swivel_target(parent, &op.target)?,
                    layers: oristudio_fold::Seed::All,
                    ridge: None,
                    direction: op.direction,
                    fold: Some(fold),
                    kind,
                    line_onto_line: op.line_onto_line,
                },
                (Some(_), None, None) => {
                    return Err(mistake(
                        "a swivel at a free vertex names its layers (`seed`)",
                    ));
                }
                (None, Some(_), _) => {
                    return Err(mistake(
                        "a swivel on a folded edge takes no `seed` and no `ridge`: its layers \
                         are the two the edge joins",
                    ));
                }
                _ => {
                    return Err(mistake(
                        "a swivel by its edge names where its creases meet by `pivot` or by \
                         `fold`, one of the two",
                    ));
                }
            };
            EngineOp::SwivelByEdge(by_edge)
        }
        other => {
            return Err(BridgeError::InvalidInput(format!(
                "a {} step is no vertex fold",
                other.kind()
            ))
            .into());
        }
    };
    let valley_picks = match wire {
        Op::Swivel(SwivelOp::ValleyMountain(swivel)) => match &swivel.valley_picks {
            Some(clicked) => {
                for &p in clicked {
                    finite_point("valleyPicks", p)?;
                }
                clicked.clone()
            }
            None => picked_by(swivel.asked_valley().0),
        },
        _ => Vec::new(),
    };
    Ok(VertexFold {
        op,
        choices: VertexChoices {
            completion: choices.completion().cloned(),
        },
        valley_picks,
    })
}

/// A swivel's target in the parent's model frame: the line of the crease
/// or edge whose sheet segment holds a point, or the line through two sheet
/// points' images.
fn swivel_target(parent: &State, target: &LineInput) -> Result<Line, Rejection> {
    match target {
        LineInput::Crease { at } => {
            finite_point("target.at", *at)?;
            parent
                .crease_at(*at)
                .and_then(|c| parent.crease_line(c.id))
                .ok_or_else(|| BridgeRefusal::CreaseNotFound { point: *at }.into())
        }
        LineInput::Free { through: [a, b] } => {
            let image = |p: Point| -> Result<Point, Rejection> {
                finite_point("target.through", p)?;
                parent
                    .resolve_point(p)
                    .ok_or_else(|| LineRefusal::PointOffPaper { point: p }.into())
            };
            let (pa, pb) = (image(*a)?, image(*b)?);
            let distance = (pb[0] - pa[0]).hypot(pb[1] - pa[1]);
            if distance < MIN_FEATURE {
                return Err(LineRefusal::FreeLineTooShort {
                    a: *a,
                    b: *b,
                    distance,
                }
                .into());
            }
            Line::from_points(pa, pb).ok_or_else(|| {
                LineRefusal::FreeLineTooShort {
                    a: *a,
                    b: *b,
                    distance,
                }
                .into()
            })
        }
        LineInput::Axiom { .. } | LineInput::Model { .. } => Err(BridgeError::InvalidInput(
            "a swivel's target is a crease or edge (`via: 'crease'`) or a line through two \
             points (`via: 'free'`)"
                .to_string(),
        )
        .into()),
    }
}

fn seed(seed: &SeedInput) -> Result<oristudio_fold::Seed, BridgeError> {
    match seed {
        SeedInput::All => {}
        SeedInput::Depth { at, .. } => finite_point("seed.at", *at)?,
        SeedInput::Flaps { at } => {
            for p in at {
                finite_point("seed.at", *p)?;
            }
        }
    }
    Ok(seed.seed())
}

/// The picture of `op` on `parent`, with `landed`'s cover at the arrow's
/// head once it has landed (the engine's `compound::vertex`).
pub(crate) fn picture(
    parent: &State,
    op: &EngineOp,
    landed: Option<&State>,
) -> Result<FoldActionGeometry, Refused> {
    match op {
        EngineOp::Squash(op) => parent.squash_action(op, landed),
        EngineOp::Petal(op) => parent.petal_action(op, landed),
        EngineOp::RabbitEar(op) => parent.rabbit_ear_action(op, landed),
        EngineOp::Swivel(op) => parent.swivel_action(op, landed),
        EngineOp::SwivelByEdge(op) => parent.swivel_by_edge_action(op, landed),
        EngineOp::SwivelValleyMountain(op) => parent.swivel_valley_mountain_action(op, landed),
        EngineOp::SwivelPair(op) => parent.swivel_pair_action(op, landed),
    }
}

/// The fold, as the engine lands it.
pub(crate) fn fold(parent: &State, fold: &VertexFold) -> Result<VertexOutcome, CompoundRefused> {
    let choices = &fold.choices;
    match &fold.op {
        EngineOp::Squash(op) => parent.squash(op, choices),
        EngineOp::Petal(op) => parent.petal_fold(op, choices),
        EngineOp::RabbitEar(op) => parent.rabbit_ear(op, choices),
        EngineOp::Swivel(op) => parent.swivel(op, choices),
        EngineOp::SwivelByEdge(op) => parent.swivel_by_edge(op, choices),
        EngineOp::SwivelValleyMountain(op) => parent.swivel_valley_mountain(op, choices),
        EngineOp::SwivelPair(op) => parent.swivel_pair(op, choices),
    }
}

fn fold_within(
    parent: &State,
    fold: &VertexFold,
    limits: &oristudio_fold::CompletionLimits,
) -> Result<VertexOutcome, CompoundRefused> {
    let choices = &fold.choices;
    match &fold.op {
        EngineOp::Squash(op) => parent.squash_within(op, choices, limits),
        EngineOp::Petal(op) => parent.petal_fold_within(op, choices, limits),
        EngineOp::RabbitEar(op) => parent.rabbit_ear_within(op, choices, limits),
        EngineOp::Swivel(op) => parent.swivel_within(op, choices, limits),
        EngineOp::SwivelByEdge(op) => parent.swivel_by_edge_within(op, choices, limits),
        EngineOp::SwivelValleyMountain(op) => {
            parent.swivel_valley_mountain_within(op, choices, limits)
        }
        EngineOp::SwivelPair(op) => parent.swivel_pair_within(op, choices, limits),
    }
}

/// The flap, petal or fan an op names, before it folds.
fn analyse(parent: &State, op: &EngineOp) -> Result<VertexAnalysis, Refused> {
    match op {
        EngineOp::Squash(op) => parent.analyse_squash(op).map(VertexAnalysis::Squash),
        EngineOp::Petal(op) => parent.analyse_petal(op).map(VertexAnalysis::Petal),
        EngineOp::RabbitEar(op) => parent.analyse_rabbit_ear(op).map(VertexAnalysis::RabbitEar),
        EngineOp::Swivel(op) => parent.analyse_swivel(op).map(VertexAnalysis::Swivel),
        EngineOp::SwivelValleyMountain(op) => parent
            .analyse_swivel_valley_mountain(op)
            .map(|a| VertexAnalysis::SwivelValleyMountain(Box::new(a))),
        EngineOp::SwivelByEdge(op) => parent
            .analyse_swivel_by_edge(op)
            .map(|a| VertexAnalysis::SwivelByEdge(Box::new(a))),
        // Two swivels' preview is a swivel's, both sets of creases in it and
        // `other_end` the second's vertex.
        EngineOp::SwivelPair(op) => parent
            .analyse_swivel_pair(op)
            .map(|a| VertexAnalysis::SwivelValleyMountain(Box::new(a))),
    }
}

/// The orders a fold leaves to choose from, when it leaves several: the
/// first [`MAX_ORDERS`], each as the completion that picks it. None when it
/// lands with one, or is refused (the preview says why).
fn listed(outcome: Result<VertexOutcome, CompoundRefused>) -> Option<VertexOrders> {
    let Ok(VertexOutcome::ChooseOrder(choice)) = outcome else {
        return None;
    };
    let (picks, more) = choice.choices(MAX_ORDERS);
    Some(VertexOrders {
        count: choice.count(),
        orders: picks
            .iter()
            .filter_map(|pick| choice.pick(pick).ok()?.report.stored.completion)
            .collect(),
        more,
    })
}

/// Per emergent candidate of a rabbit ear or a swivel, whether the fold
/// lands with it, its other inputs as asked (as a reverse fold's question
/// says which kinds land): what a tool takes first, and marks the others by.
/// Empty for the other folds.
fn emergents(parent: &State, op: &EngineOp, analysis: &VertexAnalysis) -> Vec<bool> {
    let none = VertexChoices::default();
    match (op, analysis) {
        (EngineOp::RabbitEar(ear), VertexAnalysis::RabbitEar(fan)) => fan
            .candidates
            .iter()
            .map(|&emergent| {
                let each = RabbitEar {
                    emergent,
                    ..ear.clone()
                };
                parent.rabbit_ear(&each, &none).is_ok()
            })
            .collect(),
        (EngineOp::Swivel(swivel), VertexAnalysis::Swivel(fan)) => fan
            .candidates
            .iter()
            .map(|&emergent| {
                let each = Swivel {
                    emergent,
                    ..swivel.clone()
                };
                parent.swivel(&each, &none).is_ok()
            })
            .collect(),
        // A swivel by its edge's: per ridge it can take.
        (EngineOp::SwivelByEdge(swivel), VertexAnalysis::SwivelByEdge(analysis)) => analysis
            .ridges
            .iter()
            .map(|&ridge| {
                let each = SwivelByEdge {
                    ridge: Some(ridge),
                    ..swivel.clone()
                };
                parent.swivel_by_edge(&each, &none).is_ok()
            })
            .collect(),
        _ => Vec::new(),
    }
}

/// A squash of a flap whose walls are several plies: per opening, from
/// under its first layer to over its last (`opening` 1 to `layers` − 1),
/// whether it lands, its other inputs as asked — what a tool offers. Empty
/// for a two-layer flap, which opens one way, and for the other folds.
fn openings(parent: &State, op: &EngineOp, analysis: &VertexAnalysis) -> Vec<bool> {
    match (op, analysis) {
        (EngineOp::Squash(squash), VertexAnalysis::Squash(flap)) if flap.layers > 2 => (1..flap
            .layers)
            .map(|opening| {
                let each = Squash {
                    opening: Some(opening),
                    ..squash.clone()
                };
                parent.squash(&each, &VertexChoices::default()).is_ok()
            })
            .collect(),
        _ => Vec::new(),
    }
}

/// A squash refused as asked — between the walls of the first flap at its
/// point — that lands opened deeper (the engine's closed pocket, read only
/// for an opening asked): per opening, 1 to the layers at the point − 1,
/// whether it lands, and the answer for the one it opens at unless the
/// folder steps it — between the walls if that lands, else the nearest that
/// does, the shallower on a tie — marked `deeper`, so the step stores it.
/// None for any other fold, an op that names an opening, a hinge or a
/// target, and when no opening lands.
fn deeper_squash(parent: &State, op: &EngineOp) -> Option<VertexAnalysed> {
    let EngineOp::Squash(squash) = op else {
        return None;
    };
    if squash.opening.is_some() || squash.hinge.is_some() || squash.target.is_some() {
        return None;
    }
    let layers = parent
        .image_of(squash.flap)
        .and_then(|at| parent.stack_at(at))?
        .len();
    let at = |opening: usize| Squash {
        opening: Some(opening),
        ..squash.clone()
    };
    let openings: Vec<bool> = (1..layers)
        .map(|k| parent.squash(&at(k), &VertexChoices::default()).is_ok())
        .collect();
    let half = layers / 2;
    let opening = (1..layers)
        .filter(|&k| openings[k - 1])
        .min_by_key(|&k| (k.abs_diff(half), k))?;
    let deeper = EngineOp::Squash(at(opening));
    let fold_at = VertexFold {
        op: deeper.clone(),
        choices: VertexChoices::default(),
        valley_picks: Vec::new(),
    };
    Some(VertexAnalysed {
        analysis: analyse(parent, &deeper).ok()?,
        emergents: Vec::new(),
        openings,
        directions: Vec::new(),
        kinds: Vec::new(),
        valleys: Vec::new(),
        valley_on: None,
        valley_picked: None,
        orders: listed(fold(parent, &fold_at)),
        deeper: true,
    })
}

/// The kinds a swivel on a folded edge takes, in the order its answer lists
/// them.
const SWIVEL_KINDS: [SwivelKind; 2] = [SwivelKind::Open, SwivelKind::Inside];

/// The layers a swivel's valley is read on, likewise: in front, then behind.
const VALLEYS: [SwivelValleyOn; 2] = [SwivelValleyOn::Front, SwivelValleyOn::Behind];

/// The swivel whose valley's reading a tool asks about (module docs): a
/// single swivel by its valley and mountain, or the second of two made
/// together unless its valley is the first's. None for every other fold.
fn asked_swivel(op: &EngineOp) -> Option<&SwivelValleyMountain> {
    match op {
        EngineOp::SwivelValleyMountain(swivel) => Some(swivel),
        EngineOp::SwivelPair(SwivelPair {
            swivels: [first, second],
        }) if !first.valley.approx_eq(&second.valley) => Some(second),
        _ => None,
    }
}

/// `op` with [`asked_swivel`]'s valley read on `valley_on`.
fn read_on(op: &EngineOp, valley_on: SwivelValleyOn) -> EngineOp {
    match op {
        EngineOp::SwivelValleyMountain(swivel) => {
            EngineOp::SwivelValleyMountain(SwivelValleyMountain {
                valley_on,
                ..swivel.clone()
            })
        }
        EngineOp::SwivelPair(SwivelPair {
            swivels: [first, second],
        }) => EngineOp::SwivelPair(SwivelPair {
            swivels: [
                first.clone(),
                SwivelValleyMountain {
                    valley_on,
                    ..second.clone()
                },
            ],
        }),
        other => other.clone(),
    }
}

/// The directions, likewise: valley, then mountain, as the viewer sees them.
const DIRECTIONS: [Direction; 2] = [Direction::Valley, Direction::Mountain];

/// A swivel on a folded edge's ways: its only choices besides the order, so
/// a tool offers only the ways that land.
struct SwivelWays {
    /// Per kind, open then inside, per direction, valley then mountain as
    /// the viewer sees them: whether the fold lands that way.
    kinds: Vec<[bool; 2]>,
    /// The kind asked's row.
    directions: Vec<bool>,
    /// The way asked, as it folds: whose orders the answer lists.
    asked: Result<VertexOutcome, CompoundRefused>,
}

/// A swivel on a folded edge's ways, each folded once; none for every other
/// fold. A swivel by its valley and mountain folds its letters' way only:
/// per kind, its valley column (module docs).
fn swivel_ways(parent: &State, op: &EngineOp) -> Option<SwivelWays> {
    // Two swivels made together, both of one kind: per kind, both of it.
    if let EngineOp::SwivelPair(pair) = op {
        let asked_kind = pair.swivels[0].kind;
        let mut asked = None;
        let mut kinds = Vec::with_capacity(SWIVEL_KINDS.len());
        for kind in SWIVEL_KINDS {
            let outcome = parent.swivel_pair(
                &SwivelPair {
                    swivels: pair
                        .swivels
                        .clone()
                        .map(|s| SwivelValleyMountain { kind, ..s }),
                },
                &VertexChoices::default(),
            );
            kinds.push([outcome.is_ok(), false]);
            if kind == asked_kind {
                asked = Some(outcome);
            }
        }
        let directions = kinds[SWIVEL_KINDS.iter().position(|&k| k == asked_kind)?].to_vec();
        return Some(SwivelWays {
            kinds,
            directions,
            asked: asked?,
        });
    }
    if let EngineOp::SwivelValleyMountain(swivel) = op {
        let mut asked = None;
        let mut kinds = Vec::with_capacity(SWIVEL_KINDS.len());
        for kind in SWIVEL_KINDS {
            let outcome = parent.swivel_valley_mountain(
                &SwivelValleyMountain {
                    kind,
                    ..swivel.clone()
                },
                &VertexChoices::default(),
            );
            kinds.push([outcome.is_ok(), false]);
            if kind == swivel.kind {
                asked = Some(outcome);
            }
        }
        let directions = kinds[SWIVEL_KINDS.iter().position(|&k| k == swivel.kind)?].to_vec();
        return Some(SwivelWays {
            kinds,
            directions,
            asked: asked?,
        });
    }
    let swivel = match op {
        EngineOp::SwivelByEdge(swivel) if swivel.fold.is_some() => swivel,
        _ => return None,
    };
    let (chosen_kind, chosen_direction) = (swivel.kind, swivel.direction);
    // Every way at once: the engine compiles the swivel once for them all.
    let every: Vec<(SwivelKind, Direction)> = SWIVEL_KINDS
        .iter()
        .flat_map(|&kind| DIRECTIONS.map(|direction| (kind, direction)))
        .collect();
    let mut outcomes = parent
        .swivel_by_edge_ways(swivel, &every, &VertexChoices::default())
        .into_iter();
    let mut asked = None;
    let mut kinds = Vec::with_capacity(SWIVEL_KINDS.len());
    let mut directions = Vec::new();
    for kind in SWIVEL_KINDS {
        let mut ways = [false; 2];
        for (way, direction) in ways.iter_mut().zip(DIRECTIONS) {
            let outcome = outcomes.next()?;
            *way = outcome.is_ok();
            if kind == chosen_kind && direction == chosen_direction {
                asked = Some(outcome);
            }
        }
        if kind == chosen_kind {
            directions = ways.to_vec();
        }
        kinds.push(ways);
    }
    Some(SwivelWays {
        kinds,
        directions,
        asked: asked?,
    })
}

impl CompoundOp for VertexFold {
    fn order_selection(
        &self,
        parent: &State,
        query: &crate::order_selection::OrderQuery,
    ) -> Result<crate::order_selection::OrderSelection, Refusal> {
        use crate::order_selection::OrderSelection;
        match fold_within(parent, self, &query.limits()) {
            Ok(VertexOutcome::Landed(folded)) => {
                Ok(OrderSelection::unique(folded.report.stored.completion))
            }
            Ok(VertexOutcome::ChooseOrder(choice)) => {
                OrderSelection::pick(choice.completions(), query, |pick| {
                    choice
                        .pick(pick)
                        .map(|folded| folded.report.stored.completion)
                })
            }

            Err(refused) => Err(crate::compound::compound_refusal(refused)),
        }
    }

    /// Its picture along the crease that tells it best: no plain fold's
    /// analysis or depth pick, since it folds along no one line.
    fn action(&self, parent: &State) -> Option<Result<FoldActionGeometry, Refusal>> {
        Some(picture(parent, &self.op, None).map_err(Refusal::from))
    }

    /// The flap, petal or fan it names, before it folds, and what a tool
    /// chooses among (as a reverse fold's question lists its kinds and
    /// orders): which of a fan's emergent candidates land, and the orders it
    /// leaves, whichever completion is stored, so a chooser can move between
    /// them.
    fn ask(&self, parent: &State) -> Result<Result<CompoundAsked, Refusal>, BridgeError> {
        // Whether the asked swivel's valley reads two ways, and which the
        // points it was picked by name (module docs).
        let readings = asked_swivel(&self.op)
            .map(|swivel| parent.swivel_valley_readings(swivel, &self.valley_picks))
            .filter(|readings| readings.two);
        let (op, analysis) = match analyse(parent, &self.op) {
            Ok(analysis) => (self.op.clone(), analysis),
            Err(refused) => {
                // Refused before it could be analysed: the valley read on
                // the other layer, when that can be.
                let other = readings.and_then(|_| {
                    let asked = asked_swivel(&self.op)?.valley_on;
                    let reading = *VALLEYS.iter().find(|&&reading| reading != asked)?;
                    let other = read_on(&self.op, reading);
                    let analysis = analyse(parent, &other).ok()?;
                    Some((other, analysis))
                });
                match other {
                    Some(other) => other,
                    None => {
                        return Ok(deeper_squash(parent, &self.op)
                            .map(|answer| CompoundAsked::Vertex(Box::new(answer)))
                            .ok_or(refused.into()));
                    }
                }
            }
        };
        let unstored = VertexFold {
            op: op.clone(),
            choices: VertexChoices::default(),
            valley_picks: Vec::new(),
        };
        // A swivel on a folded edge folds each of its ways once, the way
        // asked among them.
        let SwivelWays {
            kinds,
            directions,
            asked,
        } = swivel_ways(parent, &op).unwrap_or_else(|| SwivelWays {
            kinds: Vec::new(),
            directions: Vec::new(),
            asked: fold(parent, &unstored),
        });
        // Its valley read on each layer, the kind as answered: the reading
        // answered for as it folded, the other folded once more.
        let valley_on = readings.and_then(|_| Some(asked_swivel(&op)?.valley_on));
        let valleys = match valley_on {
            Some(answered) => VALLEYS
                .iter()
                .map(|&reading| {
                    if reading == answered {
                        return asked.is_ok();
                    }
                    let other = VertexFold {
                        op: read_on(&op, reading),
                        ..unstored.clone()
                    };
                    fold(parent, &other).is_ok()
                })
                .collect(),
            None => Vec::new(),
        };
        Ok(Ok(CompoundAsked::Vertex(Box::new(VertexAnalysed {
            emergents: emergents(parent, &op, &analysis),
            openings: openings(parent, &op, &analysis),
            directions,
            kinds,
            valleys,
            valley_on,
            valley_picked: readings.and_then(|readings| readings.picked),
            analysis,
            orders: listed(asked),
            deeper: false,
        }))))
    }

    /// The one state its op and stored choice name (replay), or a refusal
    /// through the seam's one path.
    fn apply(&self, parent: &State) -> Result<Box<dyn CompoundLanded>, Refusal> {
        Ok(Box::new(Landed {
            folded: landed(fold(parent, self))?,
            op: self.op.clone(),
        }))
    }
}

/// A landed vertex fold, held by the bridge with the op that landed it: its
/// summary is the diff from its parent, its picture drawn on its parent from
/// the op, with its own cover at the arrow's head.
#[derive(Debug)]
struct Landed {
    folded: Box<VertexFolded>,
    op: EngineOp,
}

impl CompoundLanded for Landed {
    fn state(&self) -> &State {
        &self.folded.state
    }

    fn report(&self) -> CompoundStepReport {
        CompoundStepReport::Vertex(Box::new(self.folded.report.clone()))
    }

    fn summary(&self, parent: Parent<'_>) -> Result<Result<StepSummary, Refusal>, BridgeError> {
        Ok(Ok(StepSummary::new(parent?, &self.folded.state, None)))
    }

    fn action(
        &self,
        parent: Parent<'_>,
    ) -> Result<Option<Result<FoldActionGeometry, Refusal>>, BridgeError> {
        Ok(Some(
            picture(parent?, &self.op, Some(&self.folded.state)).map_err(Refusal::from),
        ))
    }
}

// ---------------------------------------------------------------------------
// Outputs

/// A vertex op before it folds, by kind.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum VertexAnalysis {
    Squash(SquashAnalysis),
    Petal(PetalAnalysis),
    RabbitEar(FanAnalysis),
    Swivel(FanAnalysis),
    /// A swivel by its edge (`via: 'edge'`): its vertex, creases with their
    /// letters, landing, ridges and moving paper.
    SwivelByEdge(Box<SwivelEdgeAnalysis>),
    /// A swivel by its valley and mountain (`via: 'valley-mountain'`): its
    /// vertex, creases with their letters (the one behind split where it is
    /// hidden), layers, moving paper and folded edge.
    SwivelValleyMountain(Box<SwivelValleyMountainAnalysis>),
}

/// What `compound_analysis` answers for a vertex op.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct VertexAnalysed {
    pub analysis: VertexAnalysis,
    /// A rabbit ear's or a swivel's: per emergent candidate (the analysis'
    /// `candidates`), whether the fold lands with it; a swivel by its
    /// edge's, per ridge (the analysis' `ridges`). Empty for the other
    /// folds.
    pub emergents: Vec<bool>,
    /// A squash of a flap whose walls are several plies: per opening, 1 to
    /// the analysis' `layers` − 1, whether it lands. Empty for a two-layer
    /// flap and the other folds.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub openings: Vec<bool>,
    /// A swivel on a folded edge's: valley, then mountain, as the viewer
    /// sees them, each whether the fold lands that way, its kind as asked.
    /// Empty for the other folds.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub directions: Vec<bool>,
    /// A swivel on a folded edge's: per kind, open then inside, its
    /// directions as `directions` lists them, each whether the fold lands
    /// that way. Empty for the other folds.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub kinds: Vec<[bool; 2]>,
    /// A swivel by its valley and mountain whose valley reads two ways
    /// (module docs): per reading, in front then behind, whether it lands,
    /// its kind as answered. Empty for every other fold.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub valleys: Vec<bool>,
    /// With `valleys`, the reading this answer is for: the one asked, or the
    /// other where the one asked was refused before it could be analysed,
    /// which the step must store.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub valley_on: Option<SwivelValleyOn>,
    /// With `valleys`, the reading the points the valley was picked by name,
    /// when they all name one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub valley_picked: Option<SwivelValleyOn>,
    /// The orders the op leaves as asked, its stored completion aside, when
    /// it leaves more than one; null when it lands with one, or is refused.
    pub orders: Option<VertexOrders>,
    /// A squash refused as asked that lands opened deeper ([`deeper_squash`]):
    /// the analysis and orders are for the analysis' `opening`, which the
    /// step must store.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub deeper: bool,
}

/// The orders a vertex fold leaves (as a reverse fold's question lists
/// them, `ops_reverse::ReverseOrders`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct VertexOrders {
    /// The true ‹ n of m ›.
    pub count: ChoiceCount,
    /// The first [`MAX_ORDERS`], each the `completion` that picks it.
    pub orders: Vec<WitnessOrder>,
    /// More are listed than `orders` holds.
    pub more: bool,
}

/// What `vertex_fold` came to.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "result", rename_all = "snake_case")]
pub enum VertexTried {
    /// One order: the step, held as `apply` holds it.
    Landed(Box<Applied>),
    /// More than one: a choice held under `pending`.
    Choose(Choose),
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Choose {
    pub pending: u32,
    /// The true ‹ n of m ›.
    pub count: ChoiceCount,
    /// How many orders each independent component lists: a pick names one
    /// of each.
    pub components: Vec<usize>,
}

// ---------------------------------------------------------------------------
// Pending choices

/// Every choice of orders the caller still holds, each with its parent's
/// handle and the op it folds (which a landed pick is pictured by). Handles
/// start at 1 and are never reused while this store lives.
#[derive(Debug, Default)]
pub struct Pending {
    held: HashMap<u32, (u32, PendingOp)>,
    last: u32,
}

#[derive(Debug)]
enum PendingOp {
    Flat {
        op: Box<EngineOp>,
        choice: Box<VertexChoice>,
    },
    Spatial {
        op: Box<Op>,
        choices: Box<Choices>,
        orders: crate::spatial::compound_orders::CheckedOrders,
    },
}

impl Pending {
    pub fn new() -> Pending {
        Pending::default()
    }

    pub fn clear(&mut self) {
        self.held.clear();
    }

    /// Fold `op` on the held state `state`.
    pub fn try_fold(
        &mut self,
        bridge: &mut Bridge,
        state: u32,
        op: &Op,
        choices: &Choices,
    ) -> Result<Outcome<VertexTried>, BridgeError> {
        if let StateRef::Spatial(parent) = bridge.state(state)? {
            let placed = match settle(PlacedCompound::new(parent, op, choices))? {
                Ok(placed) => placed,
                Err(r) => return Ok(Outcome::Refused(r)),
            };
            if !matches!(
                op,
                Op::Squash(_) | Op::Petal(_) | Op::RabbitEar(_) | Op::Swivel(_)
            ) {
                return Err(BridgeError::InvalidInput(format!(
                    "{} is not a vertex fold",
                    op.kind()
                )));
            }
            let mut stored = choices.clone();
            if choices.completion().is_none() {
                let orders = match settle(placed.orders(op, choices, &Default::default(), false))? {
                    Ok(valid) => valid,
                    Err(r) => return Ok(Outcome::Refused(r)),
                };
                if orders.count.orders > 1 || !orders.count.exact {
                    return Ok(Outcome::Ok(self.hold(
                        state,
                        orders.count,
                        vec![orders.picks.len()],
                        PendingOp::Spatial {
                            op: Box::new(op.clone()),
                            choices: Box::new(stored),
                            orders,
                        },
                    )));
                }
                stored.completion = orders.picks[0].completion.clone();
            }
            return Ok(match settle(placed.land_with(&stored))? {
                Ok(step) => Outcome::Ok(VertexTried::Landed(Box::new(
                    bridge.hold_placed_compound(state, step),
                ))),
                Err(r) => Outcome::Refused(r),
            });
        }
        // On a flat parent the same vertex choice lands directly.
        let parent = match bridge.flat_parent(state, op.kind())? {
            Ok(parent) => parent,
            Err(refusal) => return Ok(Outcome::Refused(refusal)),
        };
        // The choices first, as `apply` checks them; then the anchors, which
        // only a vertex op has.
        let resolved =
            check_choices(op.takes(), choices).and_then(|()| resolve(parent, op, choices));
        let resolved = match settle(resolved)? {
            Ok(resolved) => resolved,
            Err(refusal) => return Ok(Outcome::Refused(refusal)),
        };
        Ok(match fold(parent, &resolved) {
            Ok(VertexOutcome::Landed(folded)) => {
                let landed = Landed {
                    folded,
                    op: resolved.op,
                };
                Outcome::Ok(VertexTried::Landed(Box::new(
                    bridge.hold_compound(Box::new(landed), state),
                )))
            }
            Ok(VertexOutcome::ChooseOrder(choice)) => {
                let components = choice
                    .completions()
                    .components()
                    .iter()
                    .map(|c| c.orders.len())
                    .collect();
                Outcome::Ok(self.hold(
                    state,
                    choice.count(),
                    components,
                    PendingOp::Flat {
                        op: Box::new(resolved.op),
                        choice,
                    },
                ))
            }
            Err(refused) => Outcome::Refused(compound_refusal(refused)),
        })
    }

    /// Land the order `choice` names from the held choice `pending`.
    pub fn pick(
        &mut self,
        bridge: &mut Bridge,
        pending: u32,
        choice: &[usize],
    ) -> Result<Outcome<Applied>, BridgeError> {
        let (parent, pending) = self
            .held
            .get(&pending)
            .ok_or_else(|| BridgeError::InvalidInput(format!("no pending choice {pending}")))?;
        match pending {
            PendingOp::Spatial {
                op,
                choices,
                orders,
            } => {
                let picked = match orders.picked(choice) {
                    Ok(p) => p,
                    Err(r) => return Ok(Outcome::Refused(r)),
                };
                let stored = Choices {
                    completion: picked.completion.clone(),
                    ..*choices.clone()
                };
                bridge.apply(*parent, op, &stored)
            }
            PendingOp::Flat { op, choice: held } => Ok(match held.pick(choice) {
                Ok(folded) => Outcome::Ok(bridge.hold_compound(
                    Box::new(Landed {
                        folded: Box::new(folded),
                        op: *op.clone(),
                    }),
                    *parent,
                )),
                Err(r) => Outcome::Refused(r.into()),
            }),
        }
    }

    /// Let a pending choice go; whether it was held.
    pub fn release(&mut self, pending: u32) -> bool {
        self.held.remove(&pending).is_some()
    }

    fn hold(
        &mut self,
        parent: u32,
        count: ChoiceCount,
        components: Vec<usize>,
        op: PendingOp,
    ) -> VertexTried {
        loop {
            self.last = self.last.wrapping_add(1);
            if self.last != 0 && !self.held.contains_key(&self.last) {
                break;
            }
        }
        self.held.insert(self.last, (parent, op));
        VertexTried::Choose(Choose {
            pending: self.last,
            count,
            components,
        })
    }
}

// ---------------------------------------------------------------------------
// Where a line can swivel onto a line

/// Where a line can be laid onto lines (`swivel_sites`): per op asked, the
/// line its target names, and which of that line's sites lay it on the op's
/// own target; per line, where the line that moves can be laid onto it,
/// nearest where the two lines meet first (engine `State::swivel_sites`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SwivelSites {
    /// Per op asked, in order: its target's line, an index into `sites`;
    /// none when the op is refused (a target no line runs through, a working
    /// plane that is not there).
    pub line: Vec<Option<usize>>,
    /// Per line: where the line that moves can be laid onto it.
    pub sites: Vec<Vec<SwivelSite>>,
    /// Per op asked, in order, per site of its line: valley, then mountain,
    /// whether that way lays the line on the op's own target, the crease it
    /// names (engine `lands_on`: their paper overlaps); for a target through
    /// two points, anywhere on its line. Empty for an op refused.
    pub onto: Vec<Vec<[bool; 2]>>,
}

/// Two targets on one line, to rounding: creases that run on as one line in
/// the model, whose swivels are the same swivel.
const SAME_LINE: f64 = 1e-9;

/// A stretch of a line in the model frame.
type Point2 = [Point; 2];

/// The swivel `swivel_sites` asks of the engine for an edge op, on the flat
/// state it is asked on: its pivot and fold are found, not read. With it,
/// the stretch of its target the op names, in the model frame: the image of
/// the crease at its point; none for a line through two points.
fn sites_asked(
    flat: &State,
    op: &SwivelEdgeOp,
) -> Result<(SwivelByEdge, Option<[Point; 2]>), Rejection> {
    finite_point("edge", op.edge)?;
    let target = swivel_target(flat, &op.target)?;
    let section = match op.target {
        LineInput::Crease { at } => flat.crease_at(at).and_then(|c| flat.crease_image(c.id)),
        _ => None,
    };
    let asked = SwivelByEdge {
        pivot: [0.0, 0.0],
        edge: op.edge,
        target,
        layers: oristudio_fold::Seed::All,
        ridge: None,
        direction: op.direction,
        fold: None,
        kind: op.swivel.unwrap_or_default(),
        line_onto_line: true,
    };
    Ok((asked, section))
}

impl Bridge {
    /// Where the line through each edge op's `edge` can be laid onto its
    /// `target` (the module docs), on a flat state or on the working plane
    /// its `plane` names on a 3D one. Ops alike but for a target on one line
    /// share one answer, found once: a tool asks of every line either pane
    /// shows, and on a grid most lines are many creases (a 291-crease model
    /// has 44 lines). Each line is asked with the creases on it the ops
    /// name, so only the sites that lay the line on one of them are found,
    /// and each op is told which lay it on its own. Any other op is the
    /// caller's mistake.
    pub fn swivel_sites(&self, state: u32, ops: &[Op]) -> Result<SwivelSites, BridgeError> {
        let parent = self.state(state)?;
        let no_choices = Choices::default();
        // A 3D state's working planes, each built once: by the plane an op
        // names, the plane or why it is not there.
        let mut planes: Vec<(
            Option<crate::wire::WorkingPlane>,
            Result<PlacedCompound<'_>, Refusal>,
        )> = Vec::new();
        // Per line answered: the plane it was asked on, the swivel asked,
        // and the stretches of it the ops name (none: anywhere on it).
        let mut asked: Vec<(Option<usize>, SwivelByEdge, Option<Vec<Point2>>)> = Vec::new();
        // Per op: its line, and the stretch of it the op names.
        let mut each: Vec<Option<(usize, Option<Point2>)>> = Vec::with_capacity(ops.len());
        for op in ops {
            let Op::Swivel(SwivelOp::Edge(edge_op)) = op else {
                return Err(BridgeError::InvalidInput(format!(
                    "`swivel_sites` asks of a swivel by its edge, not a {} step",
                    op.kind()
                )));
            };
            let (plane, flat) = match parent {
                StateRef::Flat(flat) => (None, flat),
                StateRef::Spatial(spatial) => {
                    let named = op.working_plane();
                    let k = match planes.iter().position(|(p, _)| *p == named) {
                        Some(k) => k,
                        None => {
                            let placed = settle(PlacedCompound::new(spatial, op, &no_choices))?;
                            planes.push((named, placed));
                            planes.len() - 1
                        }
                    };
                    match &planes[k].1 {
                        Ok(placed) => (Some(k), placed.plane.flat()),
                        Err(_) => {
                            each.push(None);
                            continue;
                        }
                    }
                }
            };
            let Ok((by_edge, section)) = settle(sites_asked(flat, edge_op))? else {
                each.push(None);
                continue;
            };
            let same = |(p, a, _): &(Option<usize>, SwivelByEdge, Option<Vec<Point2>>)| {
                *p == plane
                    && a.edge == by_edge.edge
                    && a.kind == by_edge.kind
                    && a.direction == by_edge.direction
                    && a.target.approx_eq_within(&by_edge.target, SAME_LINE)
            };
            let line = match asked.iter().position(same) {
                Some(line) => line,
                None => {
                    asked.push((plane, by_edge, Some(Vec::new())));
                    asked.len() - 1
                }
            };
            match (&mut asked[line].2, section) {
                (Some(sections), Some(section)) => sections.push(section),
                (sections, None) => *sections = None,
                (None, Some(_)) => {}
            }
            each.push(Some((line, section)));
        }
        // Each line's sites, on the stretches of it asked.
        let sites: Vec<Vec<SwivelSite>> = asked
            .iter()
            .map(|(plane, by_edge, sections)| {
                let flat = match (parent, plane) {
                    (StateRef::Flat(flat), _) => Some(flat),
                    (StateRef::Spatial(_), Some(k)) => {
                        planes[*k].1.as_ref().ok().map(|placed| placed.plane.flat())
                    }
                    (StateRef::Spatial(_), None) => None,
                };
                flat.map_or_else(Vec::new, |flat| {
                    flat.swivel_sites(by_edge, sections.as_deref())
                })
            })
            .collect();
        let onto = each
            .iter()
            .map(|op| match op {
                None => Vec::new(),
                Some((line, section)) => sites[*line]
                    .iter()
                    .map(|site| match section {
                        Some(section) => site
                            .landed
                            .map(|landed| landed.is_some_and(|l| lands_on(l, *section))),
                        None => site.compiles,
                    })
                    .collect(),
            })
            .collect();
        Ok(SwivelSites {
            line: each.iter().map(|op| op.map(|(line, _)| line)).collect(),
            sites,
            onto,
        })
    }
}

// ---------------------------------------------------------------------------
// On `FoldEngine`

#[wasm_bindgen]
impl FoldEngine {
    /// Fold a vertex op on `state`: landed, or a choice held under its own
    /// handle. `choices` may be `undefined` or `null`.
    pub fn vertex_fold(
        &mut self,
        state: u32,
        op: JsValue,
        choices: JsValue,
    ) -> Result<JsValue, JsValue> {
        let op = parse_op(op)?;
        let choices = parse_choices(choices)?;
        to_js_value(
            &self
                .vertex
                .try_fold(&mut self.inner, state, &op, &choices)
                .map_err(bridge_error)?,
        )
    }

    /// Land the order `choice` picks, one listed order per component.
    pub fn vertex_pick(&mut self, pending: u32, choice: &[u32]) -> Result<JsValue, JsValue> {
        let choice: Vec<usize> = choice.iter().map(|&k| k as usize).collect();
        to_js_value(
            &self
                .vertex
                .pick(&mut self.inner, pending, &choice)
                .map_err(bridge_error)?,
        )
    }

    /// Let pending choices go; how many were held.
    pub fn release_vertex_choices(&mut self, pending: &[u32]) -> u32 {
        let released = pending.iter().filter(|&&p| self.vertex.release(p)).count();
        u32::try_from(released).unwrap_or(u32::MAX)
    }

    /// Where the line through each swivel edge op's `edge` can be laid
    /// onto its `target`, ops on one line answered once.
    pub fn swivel_sites(&self, state: u32, ops: JsValue) -> Result<JsValue, JsValue> {
        if !js_sys::Array::is_array(&ops) {
            return Err(crate::js_error("invalid_input", "ops: not an array".into()));
        }
        let ops = js_sys::Array::from(&ops)
            .iter()
            .map(parse_op)
            .collect::<Result<Vec<_>, _>>()?;
        to_js_value(&self.inner.swivel_sites(state, &ops).map_err(bridge_error)?)
    }
}
