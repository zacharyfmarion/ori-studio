//! What crosses the bridge, as serde types.
//!
//! **Inputs** are the Fold document's own shapes (`FoldPaper`, `FoldOp` and
//! `FoldChoices` in `apps/web/src/fold/document/foldSequenceDocument.ts`),
//! spelled as the document spells them, so a replay hands a stored step over
//! unchanged and every sheet anchor is resolved here, in Rust, never in
//! TypeScript. The tools get four additions the document never writes:
//!
//! - `via: 'model'`, a line already in the parent's model frame, and `side`,
//!   a side of it relative to the normal *as given* (a refusal's `use_line`
//!   fix comes back in exactly this form);
//! - `placement`, a tuck over or under a stationary face, and `closure`, the
//!   engine's own types;
//! - `valleyPicks` on a swivel by its valley and mountain, the sheet points
//!   its valley was clicked through (`crate::ops_squash_family`).
//!
//! **Outputs** are the engine's serde types (snake_case, as every bridge's)
//! in an envelope tagged by `status`: `ok`, or `refused` with the refusal's
//! stable `code`, its fixes and the faces and vertices it names. A refusal
//! never carries a sentence: the UI words it from the code. A sliver
//! remedy's `use_line` fix also carries the step that folds along it, in the
//! document's shapes, so the tools commit it as it is ([`StoredStep`]).

use oristudio_fold::{
    AnchoredFold, Axiom, AxiomCandidate, Broken, ClosurePolicy, CrossSection, DepthChoice,
    Direction, EdgeId, FaceId, Fix as EngineFix, Flap, FoldActionGeometry, FoldLine, FoldRefusal,
    HomeView, LineRefusal, Placement, Refused, ReverseKind, ScenePoint, Seed, SheetSegment,
    SheetShape, Side, SinkKind, SpatialRefusal, SpatialRefused, StartSide, StepSummary,
    StoredOpening, Turn3d, TurnAxis, UpSide, VertexId, WitnessOrder,
};
use oristudio_geometry::Line;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::joins::SectionJoin;

pub type Point = [f64; 2];

// ---------------------------------------------------------------------------
// Inputs

/// The sheet a sequence starts from (`FoldPaper`).
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Paper {
    pub shape: PaperShape,
    #[serde(default)]
    pub start_side: StartSide,
}

/// `FoldPaperShape`: a rectangle's aspect is `[width, height]`, a polygon its
/// points in the unit sheet frame.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PaperShape {
    Square,
    Rectangle { aspect: [f64; 2] },
    Polygon { points: Vec<Point> },
}

impl PaperShape {
    pub fn sheet_shape(&self) -> SheetShape {
        match self {
            PaperShape::Square => SheetShape::Square,
            PaperShape::Rectangle { aspect } => SheetShape::Rectangle {
                width: aspect[0],
                height: aspect[1],
            },
            PaperShape::Polygon { points } => SheetShape::Polygon {
                points: points.clone(),
            },
        }
    }
}

/// The material face and its visible side when the first pick fixed a plane.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WorkingPlane {
    pub on: Point,
    pub seen: PaperSide,
}

/// One step (`FoldOp`). Valley, mountain, unfold and refold are all the
/// engine's plain fold; a precrease folds and unfolds; turn, rotate and
/// rotate-3d change only the view. A valley or mountain can also stop part
/// way, a 3D fold ([`PlainOp`], `crate::spatial`).
///
/// serde skips a key it does not know, so every op's keys are checked before
/// it is read ([`crate::keys`]): a field this build does not know is refused,
/// never dropped. One is written as the document stores it, what it does not
/// say left out.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Op {
    Valley(PlainOp),
    Mountain(PlainOp),
    /// Its `direction` is required; an `extent` makes it partial.
    Precrease(PrecreaseOp),
    /// Along a folded crease: unfolding the flap the seed picks.
    Unfold(AlongCrease),
    /// Along a flat crease: refolding a precrease.
    Refold(AlongCrease),
    Turn {
        axis: TurnAxis,
    },
    Rotate {
        rotate: Rotation,
    },
    /// A 3D state's model turned as seen, by three angles: a tilt of its
    /// home camera (`implementation-plans/fold-3d-hold-still.md`, "A 3D
    /// turn"). Kebab case would spell it `rotate3d`, so it is named here.
    #[serde(rename = "rotate-3d")]
    Rotate3d {
        turn: Turn3dInput,
    },
    /// Import CP (plan D16): a stored crease pattern and its order, landed
    /// as a new model (`io::jump`).
    CpJump(crate::io::CpJump),
    /// Adjust order: the parent's paper as it is, with a stored order
    /// (`io::reorder`).
    AdjustOrder(crate::io::AdjustOrder),
    /// Collapse: the parent's own creases with some letters changed, and a
    /// stored order (`io::collapse`).
    Collapse(crate::io::Collapse),
    // --- Compound folds (`crate::compound`), one block per family -----------
    /// A reverse fold (plan Phase 9): the tip on the moving side of the
    /// line, pushed inside its flaps or wrapped round them (`ops_reverse`).
    InsideReverse(crate::ops_reverse::AlongReverse),
    OutsideReverse(crate::ops_reverse::AlongReverse),
    /// A crimp and a tuck (plan Phase 11), folded by `ops_crimp_tuck`.
    Crimp(crate::ops_crimp_tuck::CrimpOp),
    Tuck(crate::ops_crimp_tuck::TuckOp),
    /// The vertex folds (plan Phase 11): `ops_squash_family`.
    Squash(crate::ops_squash_family::SquashOp),
    Petal(crate::ops_squash_family::PetalOp),
    RabbitEar(crate::ops_squash_family::RabbitEarOp),
    Swivel(crate::ops_squash_family::SwivelOp),
    /// Sinks (plan Phase 11, `ops_sinks`).
    OpenSink(crate::ops_sinks::SinkOp),
    ClosedSink(crate::ops_sinks::SinkOp),
    Unsink(crate::ops_sinks::SinkOp),
}

impl Op {
    /// A valley or a mountain fold that lies flat.
    pub fn folded_flat(along: AlongLine, direction: Direction) -> Op {
        let op = PlainOp {
            along,
            angle: None,
            on: None,
            up: None,
        };
        match direction {
            Direction::Valley => Op::Valley(op),
            Direction::Mountain => Op::Mountain(op),
        }
    }

    /// The op's `kind`, as the document spells it.
    pub fn kind(&self) -> &'static str {
        match self {
            Op::Valley(_) => "valley",
            Op::Mountain(_) => "mountain",
            Op::Precrease(_) => "precrease",
            Op::Unfold(_) => "unfold",
            Op::Refold(_) => "refold",
            Op::Turn { .. } => "turn",
            Op::Rotate { .. } => "rotate",
            Op::Rotate3d { .. } => "rotate-3d",
            Op::CpJump(_) => "cp-jump",
            Op::AdjustOrder(_) => "adjust-order",
            Op::Collapse(_) => "collapse",
            Op::InsideReverse(_) => "inside-reverse",
            Op::OutsideReverse(_) => "outside-reverse",
            Op::Crimp(_) => "crimp",
            Op::Tuck(_) => "tuck",
            Op::Squash(_) => "squash",
            Op::Petal(_) => "petal",
            Op::RabbitEar(_) => "rabbit-ear",
            Op::Swivel(_) => "swivel",
            Op::OpenSink(_) => "open-sink",
            Op::ClosedSink(_) => "closed-sink",
            Op::Unsink(_) => "unsink",
        }
    }

    /// Material reference and viewing side captured when authoring on a standing step.
    pub fn working_plane(&self) -> Option<WorkingPlane> {
        use crate::ops_squash_family::SwivelOp;
        match self {
            Op::InsideReverse(op) | Op::OutsideReverse(op) => op.plane,
            Op::OpenSink(op) | Op::ClosedSink(op) | Op::Unsink(op) => op.plane,
            Op::Crimp(op) => op.plane,
            Op::Tuck(op) => op.plane,
            Op::Squash(op) => op.plane,
            Op::Petal(op) => op.plane,
            Op::RabbitEar(op) => op.plane,
            Op::Swivel(SwivelOp::Edge(op)) => op.plane,
            Op::Swivel(SwivelOp::Rays(op)) => op.plane,
            Op::Swivel(SwivelOp::ValleyMountain(op)) => op.plane,
            _ => None,
        }
    }

    /// Whether it is a compound fold (`crate::compound`): one that ends at a
    /// completion, whose choice it stores as `completion` (plan D6).
    pub fn is_compound(&self) -> bool {
        matches!(
            self,
            Op::InsideReverse(_)
                | Op::OutsideReverse(_)
                | Op::Crimp(_)
                | Op::Tuck(_)
                | Op::Squash(_)
                | Op::Petal(_)
                | Op::RabbitEar(_)
                | Op::Swivel(_)
                | Op::OpenSink(_)
                | Op::ClosedSink(_)
                | Op::Unsink(_)
        )
    }

    /// The choices it may store beside its own fields: an axiom line's root,
    /// a compound fold's completion, the openings of a reverse fold's or a
    /// crimp's flaps, a closed sink's pocket.
    pub fn takes(&self) -> Takes {
        let compound = |line: Option<&LineInput>| Takes {
            root: line.is_some_and(LineInput::is_axiom),
            completion: true,
            ..Takes::default()
        };
        match self {
            Op::Valley(p) | Op::Mountain(p) => Takes {
                root: p.along.line.is_axiom(),
                completion: matches!(p.along.landing, oristudio_fold::FoldLanding::Against { .. }),
                ..Takes::default()
            },
            Op::Precrease(p) => Takes {
                root: p.along.line.is_axiom(),
                ..Takes::default()
            },
            Op::Unfold(_)
            | Op::Refold(_)
            | Op::Turn { .. }
            | Op::Rotate { .. }
            | Op::Rotate3d { .. }
            | Op::CpJump(_)
            | Op::AdjustOrder(_)
            | Op::Collapse(_) => Takes::default(),
            Op::InsideReverse(r) | Op::OutsideReverse(r) => Takes {
                opening: true,
                ..compound(Some(&r.line))
            },
            Op::Crimp(crimp) => crimp.takes(),
            Op::Tuck(tuck) => tuck.takes(),
            Op::Squash(_) | Op::Petal(_) | Op::RabbitEar(_) | Op::Swivel(_) => compound(None),
            Op::OpenSink(sink) | Op::Unsink(sink) => compound(Some(&sink.line)),
            Op::ClosedSink(sink) => Takes {
                pocket: true,
                ..compound(Some(&sink.line))
            },
        }
    }
}

/// The choices an op may store beside its own fields (plan D6), by their
/// document keys: what [`Choices::unexpected`] lets through.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Takes {
    /// The root an axiom gave: an op whose (first) line is an axiom's.
    pub root: bool,
    /// The pairs a completion left free: every compound fold.
    pub completion: bool,
    /// The way each flap opens: the reverse folds and the crimp.
    pub opening: bool,
    /// The pocket a point sinks into: the closed sink.
    pub pocket: bool,
}

/// A fold along a line: the document's `FoldAlongLine`, plus the tools'
/// additions.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AlongLine {
    #[serde(default, skip_serializing_if = "is_default")]
    pub landing: oristudio_fold::FoldLanding,
    pub line: LineInput,
    /// Valley or mountain as seen in the parent's view: the precrease's.
    /// A valley or mountain op takes its direction from its kind.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub direction: Option<Direction>,
    #[serde(flatten)]
    pub motion: Motion,
}

/// A valley or mountain op (`FoldPlainOp`): a fold along a line, and the
/// fields that make it a 3D fold (`implementation-plans/fold-3d-folds.md`,
/// "Document and compatibility", D3 to D5), each absent on every fold of
/// flat paper made before them, which then folds as it always has. Not on
/// [`AlongLine`], which the precrease, the reverse folds and the sinks share.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlainOp {
    #[serde(flatten)]
    pub along: AlongLine,
    /// Degrees, 0 to 180, in Edit's unit of 1e-7°: how far the fold turns
    /// its moving paper (D3, the turn), 180 folding it flat. Along a crease
    /// (`line` `via: 'crease'`) it is the angle that crease ends at instead,
    /// 180 folded flat and 0 open, which replay resolves to a turn: how a
    /// fold that stands is changed. Absent: a turn of 180.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub angle: Option<f64>,
    /// A sheet point inside the step's reference face (D4): the op's letter
    /// is read on that face's front, and it folds in that face's plane.
    /// Absent: the letter as the viewer sees it, which only a flat parent
    /// has.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on: Option<Point>,
    /// Which side of the face at `on` faces the viewer when the fold leaves
    /// the paper flat but off the table, so its frame is re-based onto the
    /// paper that stayed still (D5).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub up: Option<PaperSide>,
}

/// A side of the paper (`FoldPaperSide`): which one a step's `up` turns to
/// the viewer (D5).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PaperSide {
    Front,
    Back,
}

impl From<PaperSide> for UpSide {
    fn from(side: PaperSide) -> UpSide {
        match side {
            PaperSide::Front => UpSide::Front,
            PaperSide::Back => UpSide::Back,
        }
    }
}

impl From<PaperSide> for oristudio_fold::steer::ViewSide {
    fn from(side: PaperSide) -> oristudio_fold::steer::ViewSide {
        match side {
            PaperSide::Front => oristudio_fold::steer::ViewSide::Front,
            PaperSide::Back => oristudio_fold::steer::ViewSide::Back,
        }
    }
}

/// A precrease (`FoldPrecreaseOp`): a fold along a line's fields and, for a
/// partial precrease, the stretch of the line it creases. Without `extent`
/// it is the whole line. With `on`, its direction is read on the front of
/// the face there (D4). With `layers: 'chosen'` it creases only the layers
/// its seed names and those the line joins to them
/// (`oristudio_fold::State::precrease_chosen`), which only flat paper has:
/// on a 3D parent it is refused (`crate::spatial::precrease`); without it,
/// every layer a fold of the seed carries.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PrecreaseOp {
    #[serde(flatten)]
    pub along: AlongLine,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extent: Option<ExtentInput>,
    /// A sheet point inside the reference face (D4, D6).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on: Option<Point>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layers: Option<PrecreaseLayers>,
}

/// Which layers a precrease creases (`FoldPrecreaseOp.layers`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PrecreaseLayers {
    /// The layers the seed names, and those the line joins to them.
    Chosen,
}

impl PrecreaseOp {
    /// Whether it creases only the layers its seed chooses.
    pub fn chosen(&self) -> bool {
        self.layers == Some(PrecreaseLayers::Chosen)
    }
}

/// `FoldPrecreaseExtent`: a segment between two points of the line, or a
/// pinch `length` long (sheet units) centred on one. Each point is a point
/// slot's input, a sheet point or a mark's (whose id rides along for the
/// sentence only); its image is projected onto the line (`oristudio_fold`'s
/// `Extent`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum ExtentInput {
    Segment { from: RefInput, to: RefInput },
    Pinch { at: RefInput, length: f64 },
}

/// A fold along an existing crease, named by a sheet point inside its sheet
/// segment in the parent (`FoldCreaseOp`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AlongCrease {
    pub crease: Point,
    pub direction: Direction,
    #[serde(flatten)]
    pub motion: Motion,
}

/// Which side moves, and what goes with it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Motion {
    /// A sheet point whose image lies on the moving side. The document
    /// stores it when neither the line (an axiom that carries a point) nor
    /// the seed implies the side, and when the step moves the other side
    /// than its axiom implies (Swap): it beats the axiom's side.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub moving: Option<Point>,
    /// The tools' alternative to `moving` for a model line: a side of it,
    /// relative to its normal as given. Never both.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side: Option<Side>,
    pub seed: SeedInput,
    #[serde(default, skip_serializing_if = "is_default")]
    pub placement: Placement,
    #[serde(default, skip_serializing_if = "is_default")]
    pub closure: ClosurePolicy,
}

impl Motion {
    /// The paper `seed` names, on the side of `moving` when that does not
    /// say which side it is on.
    pub fn new(moving: Option<Point>, seed: SeedInput) -> Motion {
        Motion {
            moving,
            side: None,
            seed,
            placement: Placement::default(),
            closure: ClosurePolicy::default(),
        }
    }
}

impl AlongLine {
    pub fn new(line: LineInput, motion: Motion) -> AlongLine {
        AlongLine {
            landing: oristudio_fold::FoldLanding::default(),
            line,
            direction: None,
            motion,
        }
    }
}

impl PrecreaseOp {
    /// The whole of its line, in every layer its motion takes.
    pub fn new(along: AlongLine, direction: Direction) -> PrecreaseOp {
        PrecreaseOp {
            along: AlongLine {
                direction: Some(direction),
                ..along
            },
            extent: None,
            on: None,
            layers: None,
        }
    }
}

/// Whether a field says what leaving it out does.
pub(crate) fn is_default<T: Default + PartialEq>(value: &T) -> bool {
    *value == T::default()
}

/// Where the fold line comes from (`FoldLineInput`, D14's line modes).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "via", rename_all = "snake_case")]
pub enum LineInput {
    /// Through the images of two sheet points.
    Free { through: [Point; 2] },
    /// Along the crease whose sheet segment holds this point.
    Crease { at: Point },
    /// An axiom on anchors, in the shared crate's input order
    /// (`AXIOM_SLOTS`); the root it gave is the step's `choices.root`.
    Axiom { axiom: u8, inputs: Vec<RefInput> },
    /// A line `n · p = d` in the parent's model frame: the tools'.
    Model { line: Line },
}

impl LineInput {
    /// Whether it is an axiom's, the one line that takes a stored root.
    pub fn is_axiom(&self) -> bool {
        matches!(self, LineInput::Axiom { .. })
    }
}

/// An axiom input (`FoldRef`): a sheet point, a mark's resolved sheet point,
/// or a line by two sheet points on it (an edge or a crease).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RefInput {
    Point {
        at: Point,
    },
    /// The mark's id rides along for the sentence and provenance only:
    /// replay reads `at`.
    Mark {
        at: Point,
        mark: String,
    },
    Edge {
        a: Point,
        b: Point,
    },
}

/// `FoldSeed`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "scope", rename_all = "snake_case")]
pub enum SeedInput {
    All,
    Depth { at: Point, layers: usize },
    Flaps { at: Vec<Point> },
}

impl SeedInput {
    /// The engine's seed.
    pub fn seed(&self) -> Seed {
        match self {
            SeedInput::All => Seed::All,
            SeedInput::Depth { at, layers } => Seed::Depth {
                at: *at,
                layers: *layers,
            },
            SeedInput::Flaps { at } => Seed::Flaps { at: at.clone() },
        }
    }
}

impl From<&Seed> for SeedInput {
    fn from(seed: &Seed) -> SeedInput {
        match seed {
            Seed::All => SeedInput::All,
            Seed::Depth { at, layers } => SeedInput::Depth {
                at: *at,
                layers: *layers,
            },
            Seed::Flaps { at } => SeedInput::Flaps { at: at.clone() },
        }
    }
}

/// How far, and which way, a rotate step turns the model (`TurnRotation`):
/// a part of a turn, or an exact angle — `amount: "degrees"` with its
/// `degrees`, more than 0 and at most 180, the way `direction` says.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Rotation {
    pub amount: RotationAmount,
    /// The exact angle, in degrees: present with `amount: "degrees"` only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub degrees: Option<f64>,
    pub direction: RotationDirection,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RotationAmount {
    Eighth,
    Quarter,
    Half,
    /// An exact angle, in the rotation's `degrees`.
    Degrees,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RotationDirection {
    Cw,
    Ccw,
}

impl Rotation {
    /// Radians, counter-clockwise on the display: the engine's sense. An
    /// exact angle that is not one — missing, not finite, outside (0, 180]
    /// — or degrees beside a preset is the caller's mistake: the document
    /// never writes either (`lib/steps/turn`'s `readTurnRotation`).
    pub fn angle(&self) -> Result<f64, BridgeError> {
        let turn = match (self.amount, self.degrees) {
            (RotationAmount::Eighth, None) => std::f64::consts::FRAC_PI_4,
            (RotationAmount::Quarter, None) => std::f64::consts::FRAC_PI_2,
            (RotationAmount::Half, None) => std::f64::consts::PI,
            (RotationAmount::Degrees, Some(degrees))
                if degrees.is_finite() && degrees > 0.0 && degrees <= 180.0 =>
            {
                degrees.to_radians()
            }
            (RotationAmount::Degrees, _) => {
                return Err(BridgeError::InvalidInput(
                    "an exact rotation needs its degrees: more than 0 and at most 180".to_string(),
                ));
            }
            (_, Some(_)) => {
                return Err(BridgeError::InvalidInput(
                    "a rotation by a part of a turn takes no degrees".to_string(),
                ));
            }
        };
        Ok(match self.direction {
            RotationDirection::Ccw => turn,
            RotationDirection::Cw => -turn,
        })
    }
}

/// A 3D turn's three angles (`FoldTurn3d`), in degrees, each more than −180
/// and at most 180, so a half turn has one spelling. Its own keys are
/// checked here, since [`crate::keys`] checks only an op's: a key a newer
/// build added is refused, never dropped.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Turn3dInput {
    pub front_back: f64,
    pub left_right: f64,
    pub spin: f64,
}

impl Turn3dInput {
    /// The engine's turn. An angle that is not finite, or lies outside
    /// (−180, 180], is the caller's mistake: the document never writes one
    /// (`foldSequenceFile.ts` locks such a step).
    pub fn turn(&self) -> Result<Turn3d, BridgeError> {
        Turn3d::new(self.front_back, self.left_right, self.spin).ok_or_else(|| {
            BridgeError::InvalidInput(
                "a 3D turn's angles are degrees, each more than -180 and at most 180".to_string(),
            )
        })
    }
}

/// `FoldChoices`, as the engine reads them: an axiom's `root`; a compound
/// fold's `opening`s (each flap's upper block by witnesses) and its
/// `completion` (the free pairs chosen, FOLD `faceOrders` over witnesses,
/// as `orderJson` stores Import CP's order: the engine's [`WitnessOrder`]);
/// a closed sink's `pocket`. A stored choice the op cannot use breaks its
/// step rather than being dropped.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Choices {
    /// The line the axiom's chosen root gave, in the parent's model frame.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub root: Option<Line>,
    /// The pairs a completion left free, as chosen (`FoldCompletionChoice`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completion: Option<WitnessOrder>,
    /// A closed sink's pocket: a sheet point on the face just above it and
    /// on the face just below it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pocket: Option<[Point; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opening: Option<Vec<StoredOpening>>,
}

impl Choices {
    /// The first choice present that an op takes none of ([`Op::takes`]),
    /// by its document key, in the order `root`, `completion`, `pocket`,
    /// `opening`. Every op is checked by this one rule before anything
    /// resolves (`resolve::check_choices`). An empty list is no choice, as
    /// the document reads it, and so is a completion that orders nothing.
    pub fn unexpected(&self, takes: Takes) -> Option<&'static str> {
        if self.root.is_some() && !takes.root {
            Some("root")
        } else if !takes.completion && self.completion().is_some() {
            Some("completion")
        } else if self.pocket.is_some() && !takes.pocket {
            Some("pocket")
        } else if !takes.opening && !self.openings().is_empty() {
            Some("opening")
        } else {
            None
        }
    }

    /// The completion chosen, if one is stored.
    pub fn completion(&self) -> Option<&WitnessOrder> {
        self.completion.as_ref().filter(|c| !c.orders.is_empty())
    }

    /// The openings chosen.
    pub fn openings(&self) -> &[StoredOpening] {
        self.opening.as_deref().unwrap_or_default()
    }
}

// ---------------------------------------------------------------------------
// Outputs

/// What the bridge made of a request: the result, or a refusal.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Outcome<T> {
    Ok(T),
    Refused(Refusal),
}

impl<T> Outcome<T> {
    pub fn refused(self) -> Option<Refusal> {
        match self {
            Outcome::Ok(_) => None,
            Outcome::Refused(refusal) => Some(refusal),
        }
    }

    pub fn ok(self) -> Option<T> {
        match self {
            Outcome::Ok(value) => Some(value),
            Outcome::Refused(_) => None,
        }
    }
}

impl<T> From<Result<T, Refusal>> for Outcome<T> {
    fn from(result: Result<T, Refusal>) -> Outcome<T> {
        match result {
            Ok(value) => Outcome::Ok(value),
            Err(refusal) => Outcome::Refused(refusal),
        }
    }
}

/// A refusal on the wire: its body (`{ code, … }`), the fixes the engine
/// offers, and every face and vertex it names, so the UI can highlight them
/// without knowing each code's fields. The body is boxed: a refusal is the
/// rare answer, and every `Result` that may carry one stays small.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Refusal {
    pub refusal: Box<RefusalBody>,
    pub fixes: Vec<Fix>,
    pub faces: Vec<FaceId>,
    pub vertices: Vec<VertexId>,
    /// Every crease it names, ascending: a 3D state's or a 3D fold's (the
    /// crease that holds the paper, a hinge that would pass flat). Left out
    /// when none, so every other refusal reads as before.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub edges: Vec<EdgeId>,
}

impl Refusal {
    pub fn code(&self) -> &'static str {
        self.refusal.code()
    }

    fn of(refusal: RefusalBody) -> Refusal {
        Refusal {
            refusal: Box::new(refusal),
            fixes: Vec::new(),
            faces: Vec::new(),
            vertices: Vec::new(),
            edges: Vec::new(),
        }
    }
}

/// The refusal itself, tagged by `code`: the engine's, a line that does not
/// resolve, a 3D state's or a 3D fold's, or the bridge's own.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum RefusalBody {
    Engine(FoldRefusal),
    Return {
        code: &'static str,
    },
    /// The engine's `folded_image` without its `message`, which is a
    /// diagnostic sentence from the layer-order crate.
    FoldedImage {
        code: &'static str,
        faces: Vec<FaceId>,
    },
    /// An anchored fold's line or side that does not resolve
    /// (`oristudio_fold::LineRefusal`).
    Line(LineRefusal),
    /// A 3D state's or a 3D fold's own refusal
    /// (`oristudio_fold::SpatialRefusal`, [`crate::spatial::SpatialBody`]).
    Spatial(crate::spatial::SpatialBody),
    Bridge(BridgeRefusal),
}

impl RefusalBody {
    pub fn code(&self) -> &'static str {
        match self {
            RefusalBody::Engine(r) => r.code(),
            RefusalBody::Return { code } => code,
            RefusalBody::FoldedImage { code, .. } => code,
            RefusalBody::Line(r) => r.code(),
            RefusalBody::Spatial(r) => r.code(),
            RefusalBody::Bridge(r) => r.code(),
        }
    }
}

impl From<Refused> for Refusal {
    fn from(refused: Refused) -> Refusal {
        let faces = refused.refusal.faces();
        let vertices = refused.refusal.vertices();
        let refusal = match refused.refusal {
            FoldRefusal::FoldedImage { faces, .. } => RefusalBody::FoldedImage {
                code: "folded_image",
                faces,
            },
            other => RefusalBody::Engine(other),
        };
        Refusal {
            refusal: Box::new(refusal),
            fixes: refused.fixes.into_iter().map(Fix::from).collect(),
            faces,
            vertices,
            edges: Vec::new(),
        }
    }
}

/// A 3D state's or a 3D fold's refusal with its fixes: the flat engine's own
/// refusals as they always cross (the same code, fields and fixes, so a pick
/// on paper outside the plane reads as any pick on no layer does), and every
/// other with its own code ([`crate::spatial::SpatialBody`]), the faces and
/// creases it names, and the vertices a plane's own check names.
impl From<SpatialRefused> for Refusal {
    fn from(refused: SpatialRefused) -> Refusal {
        let SpatialRefused { refusal, fixes } = refused;
        let fixes: Vec<Fix> = fixes.into_iter().map(Fix::from).collect();
        let mut wire = match refusal {
            SpatialRefusal::Flat(flat) => Refusal::from(Refused {
                refusal: flat,
                fixes: Vec::new(),
            }),
            other => {
                let vertices = match &other {
                    SpatialRefusal::Plane { refusal, .. } => refusal.vertices(),
                    _ => Vec::new(),
                };
                Refusal {
                    faces: other.faces(),
                    vertices,
                    edges: other.edges(),
                    refusal: Box::new(RefusalBody::Spatial(crate::spatial::SpatialBody::of(
                        &other,
                    ))),
                    fixes: Vec::new(),
                }
            }
        };
        wire.fixes = fixes;
        wire
    }
}

impl From<SpatialRefusal> for Refusal {
    fn from(refusal: SpatialRefusal) -> Refusal {
        SpatialRefused::from(refusal).into()
    }
}

impl From<FoldRefusal> for Refusal {
    fn from(refusal: FoldRefusal) -> Refusal {
        Refused::from(refusal).into()
    }
}

impl From<LineRefusal> for Refusal {
    fn from(refusal: LineRefusal) -> Refusal {
        Refusal::of(RefusalBody::Line(refusal))
    }
}

impl From<BridgeRefusal> for Refusal {
    fn from(refusal: BridgeRefusal) -> Refusal {
        Refusal::of(RefusalBody::Bridge(refusal))
    }
}

/// A remedy offered with a refusal (plan D14): the engine's
/// `oristudio_fold::Fix`, with a sliver remedy's storable step.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "snake_case", tag = "fix")]
pub enum Fix {
    /// Include these flaps, which the closure would move anyway.
    IncludeFlaps { flaps: Vec<usize> },
    /// Choose these layers too, which the line joins to the chosen ones:
    /// one sheet point on each, to add to the seed's points.
    IncludeLayers { at: Vec<Point> },
    /// The same fold the other way is valid. For a fold that stands (an op
    /// along a crease whose `angle` names the angle that crease ends at),
    /// the other way turns the flap as far the other way from where it
    /// stands, to 2ρ − target: `to` is what the op then stores. Absent for
    /// a fold along a line, whose kind alone changes.
    OppositeDirection {
        #[serde(skip_serializing_if = "Option::is_none")]
        to: Option<CreaseTarget>,
    },
    /// Everything would move: pick one of these flaps to fold.
    PickFlap { flaps: Vec<Flap> },
    /// Fold along this line instead, with the same moving side: send it back
    /// as `{ via: 'model', line }` with `side` to preview it. A sliver
    /// remedy also names it as an axiom on anchors, the step to commit
    /// (plan D5); a near miss's landmark line has none.
    UseLine {
        line: Line,
        side: Side,
        #[serde(skip_serializing_if = "Option::is_none")]
        step: Option<Box<StoredStep>>,
    },
    /// The same reverse fold, or crimp, of the other kind is valid.
    OtherKind { kind: ReverseKind },
    /// The same tuck against this layer instead is valid: send its sheet
    /// point back as the tuck's `target`.
    TuckTarget { face: FaceId, at: Point },
    /// The same rabbit ear or swivel with this emergent ray (a direction in
    /// the parent's model frame) lands: store it as the op's `emergent` —
    /// a swivel by its edge's as its `ridge`.
    UseEmergent { direction: Point },
    /// The same point sinks the other way: closed, or open.
    OtherSink { kind: SinkKind },
    /// Precrease this model line through every layer first: the same fold
    /// then lands (a petal fold's H).
    PrecreaseFirst { line: Line },
    /// A 3D fold: the same fold by this turn (1e-7° units) lands, stopping
    /// where it meets paper standing on its line (plan D2). For a fold that
    /// stands, `to` is the angle its crease then ends at, what the op stores
    /// (the turn runs from where it stands toward the target); absent for a
    /// fold along a line, which stores the turn as its `angle`.
    StopAt {
        turn: u32,
        #[serde(skip_serializing_if = "Option::is_none")]
        to: Option<CreaseTarget>,
    },
}

/// What a fold that stands stores to end at an angle (`FoldPlainOp` along a
/// crease): its kind, the letter the crease ends with, and its `angle`, the
/// magnitude, in degrees spelled as the document spells them.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct CreaseTarget {
    pub kind: PlainKind,
    pub angle: f64,
}

/// A valley or mountain op's kind.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PlainKind {
    Valley,
    Mountain,
}

impl From<EngineFix> for Fix {
    fn from(fix: EngineFix) -> Fix {
        match fix {
            EngineFix::IncludeFlaps { flaps } => Fix::IncludeFlaps { flaps },
            EngineFix::IncludeLayers { at } => Fix::IncludeLayers { at },
            EngineFix::OppositeDirection => Fix::OppositeDirection { to: None },
            EngineFix::PickFlap { flaps } => Fix::PickFlap { flaps },
            EngineFix::UseLine { line, side } => Fix::UseLine {
                line,
                side,
                step: None,
            },
            EngineFix::OtherKind { kind } => Fix::OtherKind { kind },
            EngineFix::TuckTarget { face, at } => Fix::TuckTarget { face, at },
            EngineFix::UseEmergent { direction } => Fix::UseEmergent { direction },
            EngineFix::OtherSink { kind } => Fix::OtherSink { kind },
            EngineFix::PrecreaseFirst { line } => Fix::PrecreaseFirst { line },
            EngineFix::StopAt { turn } => Fix::StopAt { turn, to: None },
        }
    }
}

/// A step as the document stores it (`FoldStep`'s `op` and `choices`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StoredStep {
    pub op: Op,
    pub choices: Choices,
}

impl StoredStep {
    /// The step that folds `fold`, a fold along an axiom (what a sliver
    /// remedy names), as a precrease or not: its root is its choice. None for
    /// any other line, and for a tuck, which the document cannot store.
    pub fn of(fold: &AnchoredFold, precrease: bool) -> Option<StoredStep> {
        let FoldLine::Axiom { axiom, root } = &fold.line else {
            return None;
        };
        if fold.placement != Placement::OnTop {
            return None;
        }
        let line = LineInput::Axiom {
            axiom: axiom.number(),
            inputs: axiom_inputs(axiom),
        };
        let motion = Motion::new(fold.toward, SeedInput::from(&fold.seed));
        let along = AlongLine::new(line, motion);
        Some(StoredStep {
            op: if precrease {
                Op::Precrease(PrecreaseOp::new(along, fold.direction))
            } else {
                Op::folded_flat(along, fold.direction)
            },
            choices: Choices {
                root: Some(*root),
                ..Choices::default()
            },
        })
    }
}

/// An axiom's inputs as the document spells them, in the crate's slot
/// order (`AXIOM_SLOTS`): the inverse of `resolve::axiom_of`.
pub fn axiom_inputs(axiom: &Axiom) -> Vec<RefInput> {
    let p = |at: &Point| RefInput::Point { at: *at };
    let m = |s: &SheetSegment| RefInput::Edge { a: s.a, b: s.b };
    match axiom {
        Axiom::O1 { p: a, q } | Axiom::O2 { p: a, q } => vec![p(a), p(q)],
        Axiom::O3 { m1, m2 } => vec![m(m1), m(m2)],
        Axiom::O4 { p: a, m: l } => vec![p(a), m(l)],
        Axiom::O5 { pivot, p: a, m1 } => vec![p(pivot), p(a), m(m1)],
        Axiom::O6 { p1, m1, p2, m2 } => vec![p(p1), m(m1), p(p2), m(m2)],
        Axiom::O7 { p: a, m1, m2 } => vec![p(a), m(m1), m(m2)],
    }
}

/// What the bridge refuses before the engine sees the op: a crease that no
/// longer resolves in the parent, a stored choice the op cannot use, or a
/// stored import that no longer lands. A replay marks the step broken,
/// exactly as for an engine refusal; the codes never collide with the
/// engine's. (An op this build cannot read never reaches the bridge: the
/// document reader locks it.)
#[derive(Debug, Clone, PartialEq, Serialize, Error)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum BridgeRefusal {
    #[error("the op takes no {choice} choice")]
    UnexpectedChoice { choice: &'static str },
    #[error("a fold along an axiom needs the root it chose")]
    RootMissing,
    #[error("no crease passes through the sheet point {point:?}")]
    CreaseNotFound { point: Point },
    #[error("the crease through {point:?} is not flat, so it cannot be refolded")]
    CreaseNotFlat { point: Point },
    #[error("the crease through {point:?} is not folded, so it cannot be unfolded")]
    CreaseNotFolded { point: Point },
    /// The parent is 3D and the op needs flat paper
    /// (`implementation-plans/fold-3d-folds.md`, D6): a compound fold,
    /// Adjust order, Collapse, a whole or partial precrease, an unfold or a
    /// refold; a valley or mountain spelled for flat paper (no `on`), along
    /// an axiom, or tucked; or a call that has no 3D form yet. `op` is the
    /// op's kind, or the call's name.
    #[error("a {op} step needs flat paper, and this state is 3D")]
    PlacedParent { op: &'static str },
    /// A compound fold whose stored choices leave more than one result: a
    /// flap opens several ways (`opening`), a closed sink has several
    /// pockets (`pocket`) or more than one order fits (`completion`), and
    /// nothing stored names which (`crate::compound`).
    #[error("the step needs its {choice:?} chosen")]
    ChoiceNeeded {
        choice: crate::compound::NeededChoice,
    },
    /// A compound fold's stored choice no longer resolves (plan D6), and
    /// why: the engine's `Broken`, flattened beside the code.
    #[error("a stored choice no longer resolves: {broken}")]
    ChoiceBroken {
        #[serde(flatten)]
        broken: Broken,
    },
    /// A stored `cp-jump` that no longer lands, or an io call's refusal,
    /// under its own `import_*` or `fold_export_*` code (`io::IoRefusal`).
    #[serde(untagged)]
    #[error(transparent)]
    Io(crate::io::IoRefusal),
}

impl BridgeRefusal {
    /// The stable snake_case code.
    pub fn code(&self) -> &'static str {
        match self {
            BridgeRefusal::UnexpectedChoice { .. } => "unexpected_choice",
            BridgeRefusal::RootMissing => "root_missing",
            BridgeRefusal::CreaseNotFound { .. } => "crease_not_found",
            BridgeRefusal::CreaseNotFlat { .. } => "crease_not_flat",
            BridgeRefusal::CreaseNotFolded { .. } => "crease_not_folded",
            BridgeRefusal::PlacedParent { .. } => "placed_parent",
            BridgeRefusal::ChoiceNeeded { .. } => "choice_needed",
            BridgeRefusal::ChoiceBroken { .. } => "choice_broken",
            BridgeRefusal::Io(refusal) => refusal.code(),
        }
    }
}

/// A landed sheet.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SheetMade {
    /// The handle that names the state in later calls.
    pub state: u32,
    pub summary: Summary,
}

/// What a fold would move (D14 tier 2): the engine's `FoldAnalysis`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Analysed {
    pub analysis: oristudio_fold::FoldAnalysis,
    /// On a 3D parent (`crate::spatial::queries`): the plane the analysis is
    /// read in, whose frame its line is in, and the paper it carries off
    /// that plane. Absent on a flat parent, whose analysis is in its model
    /// frame.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spatial: Option<PlaneAnalysed>,
}

/// Where a 3D parent's analysis is read (`Analysed::spatial`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlaneAnalysed {
    /// The plane of the op's reference face, by its index among the
    /// state's planes.
    pub plane: usize,
    /// Its frame in the model frame: a point `[x, y]` of the analysis lies
    /// at `origin + x·u + y·v`.
    pub frame: oristudio_fold::spatial::PlaneFrame,
    /// The faces off the plane that move with the fold, in id order; every
    /// face that moves is in the analysis's `moving`.
    pub carried: Vec<FaceId>,
}

/// How a 3D parent's picture or section is drawn: the plane, its frame, the
/// side of the reference face it is seen from, and whether that turns the
/// plane over, so that a point `[x, y]` of the answer is the plane's point
/// `[−x, y]` (`SpatialState::plane_seen`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlaneSeen {
    pub plane: usize,
    pub frame: oristudio_fold::spatial::PlaneFrame,
    pub seen: PaperSide,
    pub flipped: bool,
}

/// A landed step: by `apply`, or by a compound family's own call, held alike.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Applied {
    pub state: u32,
    /// What a plain fold did; none for a turn, a rotation, an import, a
    /// compound fold or a 3D fold.
    pub report: Option<oristudio_fold::FoldReport>,
    /// What a compound fold did, tagged by its family, its motion's legs
    /// among it (`crate::compound`); absent for any other step.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub compound: Option<crate::compound::CompoundStepReport>,
    /// What a 3D fold did (`crate::spatial`): absent for any other step.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spatial: Option<oristudio_fold::SpatialFoldReport>,
    /// How the step moved the model frame when the paper that stayed still
    /// lay off the table and its plane became the table (D5): a 3D fold that
    /// lands flat, or an import after a 3D state. A camera follows it, so
    /// the picture does not jump. Absent for every other step.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rebase: Option<oristudio_fold::spatial::Pose>,
    pub summary: Summary,
}

/// A fold's picture on the state it starts from (plan D12, per step).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Acted {
    pub action: FoldActionGeometry,
    /// On a 3D parent: the plane it is drawn in and how it is seen; absent
    /// on a flat parent, whose picture is in its scene frame.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spatial: Option<PlaneSeen>,
}

/// The picture of the step that landed a state; none for a step that folds
/// nothing, or for the sheet.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StepActed {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spatial: Option<PlaneSeen>,
    pub action: Option<FoldActionGeometry>,
}

/// The cross-section at a fold line (plan D14): the engine's, and where a
/// bend joins two of its rows.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Sectioned {
    pub section: Section,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Section {
    #[serde(flatten)]
    pub section: CrossSection,
    /// Ascending by rows, then along the line.
    pub joins: Vec<SectionJoin>,
}

/// The distinct moving sets a depth seed can pick at a point.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DepthChosen {
    pub choices: Vec<DepthChoice>,
}

/// The layers a precrease's Layers section offers as one pick each: the
/// faces a precrease through chosen layers can only crease together
/// (`oristudio_fold::LayerGroup`), with the creases that join them drawn
/// where they lie.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LayerGrouped {
    pub groups: Vec<LayerGroupJoined>,
}

/// One group: its faces, ascending, and its joining creases.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LayerGroupJoined {
    pub faces: Vec<FaceId>,
    pub joins: Vec<LayerJoin>,
}

/// A crease that joins a group's faces on the line: in the state's scene
/// frame, where the folded pane draws it, and on the sheet.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LayerJoin {
    pub edge: EdgeId,
    pub from: ScenePoint,
    pub to: ScenePoint,
    pub sheet: [Point; 2],
}

/// A step's summary (plan D14): front-relative counts, the crease-pattern
/// diff and "Layers"; none for the flat sheet. An import's diff is empty: it
/// replaces the state before it rather than changing it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Summarised {
    pub summary: Option<StepSummary>,
}

/// The folds an axiom yields here, for the candidate chooser.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Candidates {
    pub candidates: Vec<AxiomCandidate>,
}

/// One plane's cross-section of a 3D state (`Bridge::plane_cross_section`):
/// a flat state's section, in the plane's frame as `spatial` says it is
/// seen.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlaneSectioned {
    pub section: Section,
    pub spatial: PlaneSeen,
}

/// An axiom's folds in one plane of a 3D state
/// (`Bridge::plane_axiom_candidates`): each line in the plane's frame,
/// which a step stores as its `root`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlaneCandidates {
    pub candidates: Vec<AxiomCandidate>,
    pub plane: usize,
    pub frame: oristudio_fold::spatial::PlaneFrame,
}

/// The face the viewer sees at a model-frame point, and the sheet point
/// there: where a mark made by a pick goes.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct TopVisible {
    pub face: FaceId,
    pub sheet: Point,
}

/// A state at a glance.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Summary {
    /// How many steps led here; the flat sheet is 0.
    pub step: u32,
    pub faces: usize,
    /// Ordered pairs of overlapping faces.
    pub pairs: usize,
    /// Front-relative, as stored and exported.
    pub creases: CreaseCounts,
    /// The view, with a 3D state's tilt only when it has one, as the scene
    /// carries it.
    pub view: HomeView,
    /// The largest disagreement between two images of one vertex.
    pub residual: f64,
    /// The sheet's outline, counter-clockwise, in sheet coordinates.
    pub sheet: Vec<Point>,
    /// How many crease marks (partial creases) the state has; left out when
    /// none, so every other summary reads as before.
    #[serde(skip_serializing_if = "is_zero")]
    pub crease_marks: usize,
    /// Whether the state is 3D (`implementation-plans/fold-3d-folds.md`): a
    /// crease is open, neither flat nor folded flat. Left out when flat, as
    /// `crease_marks` is, so every flat summary reads as before.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub spatial: bool,
    /// A 3D state's open creases among `creases`' mountains and valleys, and
    /// how many planes its paper lies in; left out when flat.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub open: Option<OpenCounts>,
}

fn is_zero(n: &usize) -> bool {
    *n == 0
}

/// A 3D state's open creases, front-relative, and its planes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct OpenCounts {
    pub mountain: usize,
    pub valley: usize,
    /// How many planes the paper lies in.
    pub planes: usize,
}

/// Creases by what they are now: `B | M | V | F`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct CreaseCounts {
    pub border: usize,
    pub mountain: usize,
    pub valley: usize,
    pub flat: usize,
}

/// Why a request could not even be asked. Thrown as a `{ code, message }`
/// envelope like every other bridge's errors: these are a caller's mistakes,
/// never something a stored step can do.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum BridgeError {
    #[error("{0}")]
    InvalidInput(String),
    #[error("no state {0}: it was released, or never made by this engine")]
    UnknownState(u32),
    #[error("state {state} was folded from state {parent}, which has been released")]
    ParentReleased { state: u32, parent: u32 },
    /// A query that has no answer for a 3D state yet, asked of one: the
    /// landmarks and the face seen at a point, which a 3D pane reads off
    /// its own picture of the paper (`implementation-plans/fold-3d-folds.md`,
    /// Phase 2), and the calls that need flat paper (D6) and answer no
    /// refusal. Coded `placed_parent`, as the refusal of an op that needs
    /// flat paper is.
    #[error("state {state} is 3D, and {call} needs flat paper")]
    Placed { state: u32, call: &'static str },
    /// A 3D state's scene that could not be built (`SceneError`): a defect,
    /// never the state's fault, under the scene error's own code.
    #[error("{message}")]
    Scene { code: &'static str, message: String },
    /// An engine fault met by a query that answers no refusal (a plane's
    /// landmarks, `spatial::precrease`): a defect, never the caller's
    /// mistake, under the engine refusal's own code (`internal`).
    #[error("{message}")]
    Engine { code: &'static str, message: String },
}

impl BridgeError {
    pub fn code(&self) -> &'static str {
        match self {
            BridgeError::InvalidInput(_) => "invalid_input",
            BridgeError::UnknownState(_) => "unknown_state",
            BridgeError::ParentReleased { .. } => "parent_released",
            BridgeError::Placed { .. } => "placed_parent",
            BridgeError::Scene { code, .. } | BridgeError::Engine { code, .. } => code,
        }
    }
}

impl From<oristudio_fold::spatial::SceneError> for BridgeError {
    fn from(error: oristudio_fold::spatial::SceneError) -> BridgeError {
        BridgeError::Scene {
            code: error.code(),
            message: error.to_string(),
        }
    }
}

/// A refused return: the flat state's gate and the 3D state's (a return to
/// a 3D step) each under its own refusal's code, with what it names; the
/// return's own refusals under theirs (`return_*`).
impl From<oristudio_fold::reversal::ReturnRefusal> for Refusal {
    fn from(value: oristudio_fold::reversal::ReturnRefusal) -> Self {
        match value {
            oristudio_fold::reversal::ReturnRefusal::State(reason) => reason.into(),
            oristudio_fold::reversal::ReturnRefusal::Spatial(reason) => reason.into(),
            other => Self::of(RefusalBody::Return { code: other.code() }),
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn op(value: Value) -> Op {
        serde_json::from_value(value.clone()).unwrap_or_else(|e| panic!("op {value}: {e}"))
    }

    fn choices(value: Value) -> Choices {
        serde_json::from_value(value.clone()).unwrap_or_else(|e| panic!("choices {value}: {e}"))
    }

    /// What the bridge writes of an op is what the document stores of it: the
    /// same keys, and none for what it does not say.
    #[test]
    fn every_op_is_written_as_it_is_read() {
        let free = json!({ "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] });
        let crease = json!({ "via": "crease", "at": [0.25, 0.75] });
        let axiom = json!({ "via": "axiom", "axiom": 5, "inputs": [
            { "kind": "point", "at": [0.0, 0.5] },
            { "kind": "edge", "a": [0.0, 0.0], "b": [1.0, 0.0] },
            { "kind": "mark", "at": [0.5, 0.5], "mark": "m1" }
        ] });
        let all = json!({ "scope": "all" });
        let depth = json!({ "scope": "depth", "at": [0.1, 0.5], "layers": 2 });
        let flaps = json!({ "scope": "flaps", "at": [[0.1, 0.5], [0.2, 0.5]] });
        let plane = json!({ "on": [0.2, 0.3], "seen": "back" });
        let one = json!({ "line": crease });
        let other = json!({ "line": axiom, "root": { "n": [1.0, 0.0], "d": 0.5 } });
        for op in [
            json!({ "kind": "valley", "line": free, "moving": [0.1, 0.5], "seed": all }),
            json!({ "kind": "valley", "line": { "via": "model", "line": { "n": [0.0, 1.0], "d": 0.5 } }, "side": "negative", "seed": all }),
            json!({ "kind": "mountain", "line": crease, "seed": depth, "angle": 90.0, "on": [0.1, 0.5], "up": "back" }),
            json!({ "kind": "mountain", "line": axiom, "seed": flaps, "landing": { "kind": "against", "targets": [[0.3, 0.3]] }, "closure": "refuse" }),
            json!({ "kind": "valley", "line": free, "seed": flaps, "placement": { "placement": "over", "at": [0.3, 0.3] } }),
            json!({ "kind": "precrease", "line": free, "direction": "valley", "seed": all, "moving": [0.1, 0.5], "on": [0.2, 0.2] }),
            json!({ "kind": "precrease", "line": free, "direction": "mountain", "seed": flaps, "layers": "chosen", "extent": { "kind": "pinch", "at": { "kind": "point", "at": [0.5, 0.5] }, "length": 0.1 } }),
            json!({ "kind": "unfold", "crease": [0.5, 0.5], "direction": "valley", "seed": all }),
            json!({ "kind": "refold", "crease": [0.5, 0.5], "direction": "mountain", "seed": flaps }),
            json!({ "kind": "turn", "axis": "horizontal" }),
            json!({ "kind": "rotate", "rotate": { "amount": "quarter", "direction": "cw" } }),
            json!({ "kind": "rotate", "rotate": { "amount": "degrees", "degrees": 30.0, "direction": "ccw" } }),
            json!({ "kind": "rotate-3d", "turn": { "frontBack": 10.0, "leftRight": 0.0, "spin": -5.0 } }),
            json!({ "kind": "cp-jump", "cpJson": "{}", "orderJson": "{}", "origin": "edit_folded_figure" }),
            json!({ "kind": "cp-jump", "cpJson": "{}", "orderJson": "{}", "origin": "cp", "turnDeg": 90.0, "turnedOver": true, "heldAt": [0.25, 0.75], "up": "back", "spatial": true }),
            json!({ "kind": "adjust-order", "orderJson": "{}" }),
            json!({ "kind": "collapse", "creases": [{ "a": [0.0, 0.0], "b": [1.0, 1.0], "to": "valley", "angle": 90.0 }], "orderJson": "{}" }),
            json!({ "kind": "collapse", "creases": [], "newCreases": [{ "a": [0.0, 0.0], "b": [1.0, 1.0], "to": "mountain" }], "newMarks": [{ "a": [0.0, 1.0], "b": [1.0, 0.0], "letter": "valley" }], "heldAt": [0.2, 0.5], "orderJson": "{}" }),
            json!({ "kind": "inside-reverse", "plane": plane, "line": free, "moving": [0.1, 0.5], "seed": all }),
            json!({ "kind": "outside-reverse", "line": crease, "seed": depth }),
            json!({ "kind": "crimp", "plane": plane, "line": free, "second": crease, "crimp": "outside", "seed": flaps }),
            json!({ "kind": "tuck", "plane": plane, "line": crease, "direction": "valley", "seed": flaps, "target": [0.2, 0.2], "additionalTargets": [[0.3, 0.3]] }),
            json!({ "kind": "squash", "flap": [0.2, 0.2], "direction": "valley" }),
            json!({ "kind": "squash", "plane": plane, "flap": [0.2, 0.2], "target": [0.0, 1.0], "direction": "mountain", "hinge": other, "opening": 2 }),
            json!({ "kind": "petal", "crease": [0.5, 0.5], "petal": [0.2, 0.2], "direction": "valley" }),
            json!({ "kind": "petal", "plane": plane, "ends": [[0.1, 0.5], [0.9, 0.5]], "petal": [0.2, 0.2], "direction": "mountain" }),
            json!({ "kind": "rabbit-ear", "plane": plane, "corners": [[0.0, 0.0], [1.0, 0.0], [0.5, 1.0]], "emergent": [0.0, 1.0], "seed": all, "stayer": [0.1, 0.1], "direction": "valley" }),
            json!({ "kind": "swivel", "plane": plane, "vertex": [0.5, 0.5], "toward": [[0.0, 0.0], [1.0, 0.0], [0.5, 1.0]], "emergent": [0.0, 1.0], "seed": flaps, "stayer": [0.1, 0.1], "direction": "valley" }),
            json!({ "kind": "swivel", "plane": plane, "via": "edge", "edge": [0.5, 0.0], "target": free, "direction": "valley", "pivot": [0.5, 0.5], "seed": all, "ridge": [0.0, 1.0] }),
            json!({ "kind": "swivel", "via": "edge", "edge": [0.5, 0.0], "target": crease, "direction": "valley", "fold": [0.5, 0.5], "swivel": "inside" }),
            json!({ "kind": "swivel", "via": "valley-mountain", "valley": one, "mountain": other }),
            json!({ "kind": "swivel", "plane": plane, "via": "valley-mountain", "valley": one, "mountain": other, "swivel": "inside", "valleyOn": "behind", "otherEnd": { "valley": other, "mountain": one, "valleyOn": "behind" } }),
            json!({ "kind": "open-sink", "line": free, "moving": [0.1, 0.5], "seed": all }),
            json!({ "kind": "closed-sink", "plane": plane, "line": crease, "seed": flaps }),
            json!({ "kind": "unsink", "line": axiom, "seed": depth }),
        ] {
            let read =
                crate::keys::op_from_json(op.clone()).unwrap_or_else(|e| panic!("{op}: {e}"));
            let written = serde_json::to_value(&read).unwrap_or_else(|e| panic!("{op}: {e}"));
            assert_eq!(written, op);
        }
        for stored in [
            json!({}),
            json!({
                "root": { "n": [1.0, 0.0], "d": 0.5 },
                "completion": { "faces": [[0.1, 0.1], [0.2, 0.2]], "orders": [[0, 1, 1]] },
                "pocket": [[0.1, 0.1], [0.2, 0.2]],
                "opening": [{ "upper": [[0.1, 0.1]] }]
            }),
        ] {
            let written = serde_json::to_value(choices(stored.clone()));
            assert_eq!(written.ok(), Some(stored));
        }
    }

    #[test]
    fn every_op_takes_its_own_choices_by_one_rule() {
        let free = json!({ "via": "free", "through": [[0.1, 0.5], [0.9, 0.5]] });
        let axiom = json!({
            "via": "axiom", "axiom": 1,
            "inputs": [{ "kind": "point", "at": [0.1, 0.1] }, { "kind": "point", "at": [0.9, 0.9] }]
        });
        let seed = json!({ "scope": "all" });
        let along =
            |kind: &str, line: &Value| op(json!({ "kind": kind, "line": line, "seed": seed }));
        let crimp = |line: &Value| {
            op(
                json!({ "kind": "crimp", "line": line, "second": free, "crimp": "inside", "seed": seed }),
            )
        };
        let tuck = |line: &Value| {
            op(json!({
                "kind": "tuck", "line": line, "direction": "valley", "seed": seed, "target": [0.2, 0.2]
            }))
        };
        let squash = op(json!({ "kind": "squash", "flap": [0.2, 0.2], "direction": "valley" }));
        let takes = |root, completion, opening, pocket| Takes {
            root,
            completion,
            opening,
            pocket,
        };
        for (op, want) in [
            (along("valley", &free), takes(false, false, false, false)),
            (along("valley", &axiom), takes(true, false, false, false)),
            (
                along("inside-reverse", &axiom),
                takes(true, true, true, false),
            ),
            (crimp(&axiom), takes(true, true, true, false)),
            (crimp(&free), takes(false, true, true, false)),
            (tuck(&axiom), takes(true, true, false, false)),
            (squash, takes(false, true, false, false)),
            (along("open-sink", &free), takes(false, true, false, false)),
            (along("closed-sink", &axiom), takes(true, true, false, true)),
            (along("unsink", &free), takes(false, true, false, false)),
        ] {
            assert_eq!(op.takes(), want, "{}", op.kind());
            assert_eq!(op.is_compound(), want.completion, "{}", op.kind());
        }
        // Several unexpected: the first by the rule's order.
        let every = choices(json!({
            "root": { "n": [1.0, 0.0], "d": 0.5 },
            "completion": { "faces": [[0.1, 0.1], [0.2, 0.2]], "orders": [[0, 1, 1]] },
            "pocket": [[0.1, 0.1], [0.2, 0.2]],
            "opening": [{ "upper": [[0.1, 0.1]] }]
        }));
        assert_eq!(every.unexpected(Takes::default()), Some("root"));
        assert_eq!(
            every.unexpected(takes(true, false, true, true)),
            Some("completion")
        );
        assert_eq!(
            every.unexpected(takes(true, true, true, false)),
            Some("pocket")
        );
        assert_eq!(
            every.unexpected(takes(true, true, false, true)),
            Some("opening")
        );
        assert_eq!(every.unexpected(takes(true, true, true, true)), None);
        // An empty list, or a completion that orders nothing, is no choice.
        let empty = choices(json!({ "opening": [], "completion": { "faces": [], "orders": [] } }));
        assert_eq!(empty.unexpected(Takes::default()), None);
    }

    /// A 3D refusal crosses under its own code, a flat one inside it as the
    /// flat refusal it is; a return's 3D gate refusal is its own, not
    /// `return_invalid_state`; the creases it names cross beside its faces,
    /// and a refusal naming none reads as before.
    #[test]
    fn a_3d_refusal_crosses_under_its_own_code() {
        use oristudio_fold::reversal::ReturnRefusal;

        let held = Refusal::from(SpatialRefusal::PaperHeld {
            edge: EdgeId(3),
            faces: [FaceId(4), FaceId(1)],
        });
        let wire = serde_json::to_value(&held).unwrap_or_default();
        assert_eq!(
            wire,
            json!({
                "refusal": { "code": "fold_paper_held", "edge": 3 },
                "fixes": [], "faces": [1, 4], "vertices": [], "edges": [3]
            })
        );
        let not_in_plane = Refusal::from(SpatialRefused::from(FoldRefusal::NotInPlane {
            point: [0.2, 0.3],
        }));
        assert_eq!(not_in_plane.code(), "not_in_plane");
        assert!(matches!(*not_in_plane.refusal, RefusalBody::Engine(_)));
        let flat_wire = serde_json::to_value(&not_in_plane).unwrap_or_default();
        assert!(flat_wire.get("edges").is_none(), "{flat_wire}");

        let needs_up = Refusal::from(ReturnRefusal::Spatial(SpatialRefusal::NeedsUp));
        assert_eq!(needs_up.code(), "needs_up");
        let flat_gate = Refusal::from(ReturnRefusal::State(FoldRefusal::NothingStays));
        assert_eq!(flat_gate.code(), "nothing_stays");
        assert_eq!(Refusal::from(ReturnRefusal::Pose).code(), "return_pose");

        // Every call that needs flat paper refuses or throws one code.
        assert_eq!(
            Refusal::from(BridgeRefusal::PlacedParent { op: "crimp" }).code(),
            "placed_parent"
        );
        let thrown = BridgeError::Placed {
            state: 4,
            call: "landmarks",
        };
        assert_eq!(thrown.code(), "placed_parent");
        let scene =
            BridgeError::from(oristudio_fold::spatial::SceneError::Undetermined { cells: 2 });
        assert_eq!(scene.code(), "scene_undetermined");
    }

    /// A plain op's 3D fields read beside its line, and none is today's op.
    #[test]
    fn a_plain_op_reads_its_3d_fields_beside_its_line() {
        let free = json!({ "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] });
        let seed = json!({ "scope": "all" });
        let Op::Valley(plain) = op(json!({
            "kind": "valley", "line": free, "seed": seed, "angle": 90.0, "on": [0.75, 0.5], "up": "back"
        })) else {
            panic!("not a valley");
        };
        assert_eq!(plain.angle, Some(90.0));
        assert_eq!(plain.on, Some([0.75, 0.5]));
        assert_eq!(plain.up, Some(PaperSide::Back));
        assert_eq!(plain.along.motion.seed, SeedInput::All);
        let Op::Mountain(today) = op(json!({ "kind": "mountain", "line": free, "seed": seed }))
        else {
            panic!("not a mountain");
        };
        assert_eq!((today.angle, today.on, today.up), (None, None, None));
        let Op::Precrease(precrease) = op(json!({
            "kind": "precrease", "line": free, "seed": seed, "direction": "valley", "on": [0.2, 0.2]
        })) else {
            panic!("not a precrease");
        };
        assert_eq!(precrease.on, Some([0.2, 0.2]));
    }
}
