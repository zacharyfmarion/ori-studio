//! Collapse (`implementation-plans/fold-collapse-existing-creases.md`,
//! `implementation-plans/fold-collapse-new-creases.md`): the state folded
//! again along creases it has, and along new ones drawn on it.
//!
//! A Collapse is asked for three lists ([`CollapseNamed`]), every entry a
//! stretch of the sheet by its two ends:
//!
//! - **creases**: stretches of the parent's own creases, and what each
//!   becomes — a mountain, a valley, or open (flat) ([`CollapseCrease`]).
//!   Each is a crease the parent has, a folded crease or a flat one, an edge
//!   of the face graph or a crease mark beside it.
//! - **new creases**: folds the parent does not have, each with its letter
//!   from the sheet's front ([`CollapseNewCrease`]).
//! - **new marks**: flat lines the parent does not have, each with the
//!   letter it remembers, as a precrease's does ([`CollapseNewMark`]).
//!
//! A mountain or valley of either of the first two may fold short of flat:
//! its `angle`, in degrees (`implementation-plans/fold-collapse-fold-angles.md`,
//! D5). One with none folds flat, as every step before angles did, and is
//! spelled as one was. An angle must round, in Edit's 1e-7° unit, to
//! strictly between 0° and 180°, short of what Edit's flat snap reads as a
//! full fold, and a crease left open takes none: anything else does not
//! read, and an entry made in code with one is refused
//! (`collapse_angle_invalid`).
//!
//! It lands whatever those letters fold to. A Collapse with no entry in any
//! list is refused (`collapse_empty`).
//!
//! **New lines are stored as stretches of the sheet.** Which layers a line
//! drawn on the folded figure creases — the top one, or every one under it —
//! the tool works out when the line is drawn, through the figure on screen,
//! and sends the stretches that gives. So a replay folds exactly what was
//! drawn, and the engine reads no layers.
//!
//! It is Import CP of a crease pattern derived in place
//! ([`crate::import`]): the parent's own crease pattern
//! ([`CreasePatternInput::of_state`]) with the named creases' letters
//! changed and the new folds added, imported after the parent, so the
//! assignment folds flat the way an import does, its orders are an import's
//! ‹ n of m ›, and it lands where a saved Import CP of the same pattern
//! would land after the same parent: the view kept.
//!
//! **What holds still** ([`CollapseHold`],
//! `implementation-plans/fold-collapse-hold-still.md`). A step made since
//! Hold still stores a sheet point (`heldAt`), and the paper under it stays
//! where the parent has it ([`ImportTarget::Holding`]): the point picked
//! with the pin, or, by default, the point whose paper holding still leaves
//! the most of the sheet where it was ([`HeldPoint::MostPaper`]). A point on
//! the paper, never a face id, so a precrease put in above the step later
//! names the same paper. A step from before stores none, and its parent's
//! root continues ([`ImportTarget::After`]), as it always did.
//!
//! **What a step stores** is only what it changes — the three lists, every
//! entry by its sheet ends, never by an id that renumbers — and the order
//! chosen, by witnesses ([`WitnessOrder`], the step's `orderJson`): every
//! replay derives the pattern from the parent again, so an earlier step that
//! changes is followed rather than overwritten. Each list is stored merged
//! where one entry continues another with its letter and angle, in a fixed
//! order, every angle as Edit's unit gives it back.
//!
//! - **Naming a crease.** A stored stretch names the parts of the parent's
//!   creases and crease marks that lie along it; it must be covered, end to
//!   end, by those. One that leaves a gap (a line the parent does not have,
//!   or the border), or that names a crease two ways, is refused
//!   (`collapse_crease_missing`, `collapse_crease_twice`). A stretch may end
//!   inside a crease where another line meets it — crease marks that end on
//!   a diagonal let the diagonal fold one way on each side — and the crease
//!   is cut there; a cut nothing meets does not fold flat, and the vertex
//!   check below refuses it.
//! - **What a crease becomes.** Mountain and Valley fold it with that letter;
//!   Open leaves it flat, remembering the letter it had. A crease mark folded
//!   becomes a crease of the face graph, as Import CP makes one of a folded
//!   segment: it must then run from crease to crease.
//! - **A new fold** joins the derived pattern as a folded segment, so the
//!   vertex check below and the import judge it exactly as they judge the
//!   parent's creases. The import cuts it, and every line it meets, where it
//!   crosses another line or ends on one.
//! - **A new mark** is added after the import, beside the parent's marks:
//!   clipped to the sheet, less any part a crease or the paper's edge
//!   covers, as Import CP reads a mark ([`crate::crease_marks`]). It may
//!   cross creases: a mark is no edge.
//! - **No new line along an old one.** A new fold or mark that runs along a
//!   line the parent has — a crease, a crease mark, the paper's edge — for
//!   more than the minimum feature is refused (`collapse_new_line_on_line`):
//!   that part is the crease already there, which the tool sends in
//!   `creases`, so only a hand-edited file meets this. Two entries of one
//!   list that overlap with different letters, and a new mark along a new
//!   fold, name one line two ways (`collapse_crease_twice`).
//! - **Flat at every vertex.** Before anything is derived, every inside
//!   vertex the folded creases meet at is checked: one where a single folded
//!   crease ends with no other to meet it — a new fold drawn short of the
//!   paper's edge — first ([`VertexRule::Ends`]), then Maekawa's and
//!   Kawasaki's theorems. So an assignment that cannot fold flat is refused
//!   at the vertex that breaks it (`collapse_not_flat_at_vertex`), not as a
//!   face somewhere downstream. A vertex a fold short of flat meets is left
//!   to Edit's 3D gate, which the import runs: flat rules do not hold there.
//! - **Derived, then checked.** [`derive`] is every refusal before that
//!   check and the pattern derived; [`Collapsing::from_derived`] checks it
//!   and imports it. When this check or the import refuses, the bridge's
//!   opening runs Edit's own foldability check on the derived pattern, at
//!   the vertices the Collapse touches ([`CollapseDerived::touches`]), and
//!   hands the vertices it marks to that refusal
//!   (`implementation-plans/fold-collapse-foldability-markers.md`, D1, D2).
//!   Its marks never refuse a Collapse themselves: Edit's tolerance marks
//!   vertices of imported designs that fold flat. A replay runs this one
//!   alone.
//! - **Made at.** A crease the Collapse leaves as it was keeps the step its
//!   parent's was made at; one it changes, one a crease mark became, and
//!   every new fold and new mark is the Collapse's own. So the step's
//!   instruction is what it changed and added.
//!
//! A refusal that names an entry gives its list ([`CollapseList`]) and its
//! place there: as given for a coordinate that is not finite, as stored
//! (merged and ordered) otherwise.
//!
//! **Ori Studio original work**, not a port: Import CP's pattern, faces and
//! completion, with the pattern derived from the state.

#[cfg(feature = "kernel")]
use oristudio_cp::folding3d::Fold3dGivenOrder;
use oristudio_geometry::convex;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[cfg(feature = "kernel")]
use crate::complete::Deadline;
use crate::complete::{CompletionLimits, Completions};
use crate::crease_marks::CreaseMark;
#[cfg(feature = "kernel")]
use crate::import::Ordered3d;
use crate::import::hold::{HeldPieces, held_pieces};
use crate::import::{
    CreasePatternInput, HeldPoint, ImportKind, ImportRefusal, ImportSegment, ImportSpace,
    ImportTarget, Imported, ImportedPattern, Reading, degrees_of_units, open_units,
};
use crate::numerics::{MIN_FEATURE, TOL};
use crate::pattern::{CreaseKind, Letter};
#[cfg(feature = "kernel")]
use crate::spatial::SpatialState;
use crate::state::State;
use crate::witness::{Broken, WitnessOrder};

type Point = [f64; 2];

/// What a crease becomes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CollapseTo {
    Mountain,
    Valley,
    /// Flat, remembering the letter it had.
    Open,
}

impl CollapseTo {
    fn letter(self) -> Option<Letter> {
        match self {
            CollapseTo::Mountain => Some(Letter::Mountain),
            CollapseTo::Valley => Some(Letter::Valley),
            CollapseTo::Open => None,
        }
    }
}

/// One stretch of the parent's creases and what it becomes: `a` and `b` in
/// sheet coordinates (see the module docs), and how far a mountain or valley
/// folds when short of flat.
///
/// Read with its angle checked ([`angle_is_valid`]): an angle that is not
/// one a Collapse takes, an angle on `open`, or a key it does not know is
/// the caller's mistake, and the entry does not read.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "CreaseEntry")]
pub struct CollapseCrease {
    pub a: Point,
    pub b: Point,
    pub to: CollapseTo,
    /// Degrees, in Edit's 1e-7° unit, strictly between 0° and 180°, for a
    /// fold short of flat (`implementation-plans/fold-collapse-fold-angles.md`,
    /// D5); none folds flat, as every step before angles did. Written only
    /// when some, so an entry with none keeps its bytes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub angle: Option<f64>,
}

/// A new fold a Collapse adds: `a` and `b` in sheet coordinates, its letter
/// from the sheet's front, and how far it folds when short of flat, as
/// [`CollapseCrease::angle`]. Read with its angle checked, as a crease is.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "NewCreaseEntry")]
pub struct CollapseNewCrease {
    pub a: Point,
    pub b: Point,
    pub to: Letter,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub angle: Option<f64>,
}

/// [`CollapseCrease`] as it is spelled, before its angle is checked.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CreaseEntry {
    a: Point,
    b: Point,
    to: CollapseTo,
    #[serde(default)]
    angle: Option<f64>,
}

impl TryFrom<CreaseEntry> for CollapseCrease {
    type Error = String;

    fn try_from(entry: CreaseEntry) -> Result<CollapseCrease, String> {
        let crease = CollapseCrease {
            a: entry.a,
            b: entry.b,
            to: entry.to,
            angle: entry.angle,
        };
        if crease.to == CollapseTo::Open && crease.angle.is_some() {
            return Err("a crease left open takes no angle".to_string());
        }
        angle_is_valid(crease.angle)
            .then_some(crease)
            .ok_or_else(angle_message)
    }
}

/// [`CollapseNewCrease`] as it is spelled, before its angle is checked.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewCreaseEntry {
    a: Point,
    b: Point,
    to: Letter,
    #[serde(default)]
    angle: Option<f64>,
}

impl TryFrom<NewCreaseEntry> for CollapseNewCrease {
    type Error = String;

    fn try_from(entry: NewCreaseEntry) -> Result<CollapseNewCrease, String> {
        let crease = CollapseNewCrease {
            a: entry.a,
            b: entry.b,
            to: entry.to,
            angle: entry.angle,
        };
        angle_is_valid(crease.angle)
            .then_some(crease)
            .ok_or_else(angle_message)
    }
}

/// Whether an entry's angle is one a Collapse takes: none, or a number of
/// degrees that rounds, in Edit's 1e-7° unit, to strictly between 0° and
/// 180°, short of what Edit's flat snap reads as a full fold.
fn angle_is_valid(angle: Option<f64>) -> bool {
    angle.is_none_or(|degrees| open_units(degrees).is_some())
}

fn angle_message() -> String {
    "an angle is a number of degrees strictly between 0 and 180, short of flat".to_string()
}

/// A new flat line a Collapse adds: `a` and `b` in sheet coordinates, and
/// the letter it remembers, as a precrease's does.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CollapseNewMark {
    pub a: Point,
    pub b: Point,
    pub letter: Letter,
}

/// What a Collapse is asked for (see the module docs): the parent's creases
/// it changes, and the new lines it adds. Spelled as the bridge's request
/// is, `{ creases, newCreases, newMarks }`, every list given.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CollapseNamed {
    pub creases: Vec<CollapseCrease>,
    pub new_creases: Vec<CollapseNewCrease>,
    pub new_marks: Vec<CollapseNewMark>,
}

impl CollapseNamed {
    /// Only creases the parent has: a Collapse that adds no line.
    pub fn existing(creases: &[CollapseCrease]) -> CollapseNamed {
        CollapseNamed {
            creases: creases.to_vec(),
            ..CollapseNamed::default()
        }
    }

    fn is_empty(&self) -> bool {
        self.creases.is_empty() && self.new_creases.is_empty() && self.new_marks.is_empty()
    }
}

/// Which of a Collapse's lists a refused entry is in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CollapseList {
    Creases,
    NewCreases,
    NewMarks,
}

/// Which rule a vertex breaks.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum VertexRule {
    /// A folded crease ends at an inside vertex, and no other folded crease
    /// meets it there: paper folded along it cannot lie flat around its end.
    Ends,
    /// Mountains and valleys at an inside vertex differ by other than two.
    Maekawa,
    /// The alternate angles between the folded creases do not sum to a half
    /// turn.
    Kawasaki,
}

/// What a Collapse refuses before its pattern is imported. Points are sheet
/// points; an entry is named by its list and its place there (see the
/// module docs).
#[derive(Debug, Clone, PartialEq, Serialize, Error)]
#[serde(tag = "code")]
pub enum CollapseRefusal {
    /// Nothing named and nothing added.
    #[serde(rename = "collapse_empty")]
    #[error("the collapse names no crease and adds no line")]
    Empty,
    #[serde(rename = "collapse_not_finite")]
    #[error("{list:?} entry {index} has a coordinate that is not finite")]
    NotFinite { list: CollapseList, index: usize },
    /// An entry's angle is not one a Collapse takes ([`CollapseCrease::angle`]):
    /// not strictly between 0° and 180° once rounded to Edit's unit, read as
    /// flat by Edit's flat snap, or given to a crease left open. Only an
    /// entry made in code meets this; the bridge's reading refuses such an
    /// entry as the caller's mistake. By its place as given.
    #[serde(rename = "collapse_angle_invalid")]
    #[error("{list:?} entry {index} has an angle a collapse does not take")]
    AngleInvalid { list: CollapseList, index: usize },
    /// A stretch that is not the parent's creases end to end: a gap, or an
    /// end inside a crease. `point` is where.
    #[serde(rename = "collapse_crease_missing")]
    #[error("crease {index} is not the state's creases at {point:?}")]
    CreaseMissing { index: usize, point: Point },
    /// Two entries name one line two ways: two stretches of `creases` one
    /// crease, two entries of a new list with different letters, or a new
    /// mark a new fold (its list is `newMarks`).
    #[serde(rename = "collapse_crease_twice")]
    #[error("{list:?} entry {index} names a line another names otherwise, at {point:?}")]
    CreaseTwice {
        list: CollapseList,
        index: usize,
        point: Point,
    },
    /// The folded creases at an inside vertex cannot fold flat.
    #[serde(rename = "collapse_not_flat_at_vertex")]
    #[error("the creases at {point:?} break {rule:?}")]
    NotFlatAtVertex { rule: VertexRule, point: Point },
    /// A new fold or mark runs along a crease, a crease mark or the paper's
    /// edge for more than the minimum feature; `point` is that part's
    /// middle.
    #[serde(rename = "collapse_new_line_on_line")]
    #[error("{list:?} entry {index} runs along a line the state has, at {point:?}")]
    NewLineOnLine {
        list: CollapseList,
        index: usize,
        point: Point,
    },
}

impl CollapseRefusal {
    pub fn code(&self) -> &'static str {
        match self {
            CollapseRefusal::Empty => "collapse_empty",
            CollapseRefusal::NotFinite { .. } => "collapse_not_finite",
            CollapseRefusal::AngleInvalid { .. } => "collapse_angle_invalid",
            CollapseRefusal::CreaseMissing { .. } => "collapse_crease_missing",
            CollapseRefusal::CreaseTwice { .. } => "collapse_crease_twice",
            CollapseRefusal::NotFlatAtVertex { .. } => "collapse_not_flat_at_vertex",
            CollapseRefusal::NewLineOnLine { .. } => "collapse_new_line_on_line",
        }
    }
}

/// Why a Collapse does not land: its own refusal, or the import's.
#[derive(Debug, Clone, PartialEq, Error)]
pub enum CollapseError {
    #[error(transparent)]
    Refused(CollapseRefusal),
    #[error(transparent)]
    Import(ImportRefusal),
}

impl From<CollapseRefusal> for CollapseError {
    fn from(refusal: CollapseRefusal) -> CollapseError {
        CollapseError::Refused(refusal)
    }
}

impl From<ImportRefusal> for CollapseError {
    fn from(refusal: ImportRefusal) -> CollapseError {
        CollapseError::Import(refusal)
    }
}

/// What a Collapse holds still (see the module docs).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum CollapseHold {
    /// The parent's root continues, as after any import: a step saved
    /// before Hold still, which stores no point.
    Root,
    /// The paper under this sheet point stays where the parent has it: the
    /// point picked, or the one a step stores. A point off the sheet holds
    /// nothing, and the root continues.
    At(Point),
    /// The paper whose holding still leaves the most of the sheet where the
    /// parent has it: the tool's default, whose point a step then stores
    /// ([`Collapsing::held`]).
    MostPaper,
}

impl CollapseHold {
    /// A stored step's: its point, or the root for none.
    pub fn stored(held_at: Option<Point>) -> CollapseHold {
        held_at.map_or(CollapseHold::Root, CollapseHold::At)
    }
}

/// A Collapse's pattern derived from its parent, before its vertices are
/// checked ([`derive`]): the lists as a step stores them, and the crease
/// pattern they make of the parent's, with the new folds kept apart.
///
/// The parent's own lines meet only at their ends: its creases are the
/// edges of convex faces. A crease mark the Collapse folds, and a new fold,
/// may cross them, and the import cuts both where they do. They are kept
/// apart for Edit's check, which finds a vertex only where lines end: it
/// draws these in as Edit draws a line, cutting what they cross, and the
/// parent's as they are (`oristudio_fold::kernel::collapse_flat_findings`).
/// The pieces of the parent's creases whose letters the stretches change are
/// kept too, so that the vertices the Collapse touches are known
/// ([`CollapseDerived::touches`]).
#[derive(Debug, Clone, PartialEq)]
pub struct CollapseDerived {
    named: CollapseNamed,
    lines: Vec<ImportSegment>,
    folded_marks: Vec<ImportSegment>,
    changed: Vec<ImportSegment>,
}

impl CollapseDerived {
    /// The lists as a step stores them: each merged where one entry
    /// continues another with the same letter, in a fixed order.
    pub fn named(&self) -> &CollapseNamed {
        &self.named
    }

    /// The parent's lines as Import CP reads a state back
    /// ([`CreasePatternInput::of_state`]), in sheet coordinates, with the
    /// stretches' creases changed: its edges, in id order, each cut where a
    /// stretch ends inside it, then its crease marks. The edges meet only at
    /// their ends.
    pub fn lines(&self) -> &[ImportSegment] {
        &self.lines
    }

    /// The parts of the parent's crease marks the stretches fold, each a
    /// folded segment of its own, in sheet coordinates: lines that may cross
    /// the parent's.
    pub fn folded_marks(&self) -> &[ImportSegment] {
        &self.folded_marks
    }

    /// The new folds as folded segments, in sheet coordinates, each at its
    /// angle when short of flat: lines that may cross the parent's, or end
    /// on them.
    pub fn new_folds(&self) -> impl Iterator<Item = ImportSegment> + '_ {
        self.named.new_creases.iter().map(|c| ImportSegment {
            from: c.a,
            to: c.b,
            kind: folded_at(c.to, units(c.angle)),
        })
    }

    /// The pieces of [`Self::lines`] whose kind the stretches change, as
    /// they now are: a fold given the other letter or an angle short of
    /// flat, a flat crease folded, a fold left open. A stretch that names a
    /// crease with the letter it has, and no angle, changes nothing.
    pub fn changed(&self) -> &[ImportSegment] {
        &self.changed
    }

    /// Whether the Collapse changes what folds at the sheet point `p`: `p`
    /// lies, to the tolerance, on a line it folds anew (a crease mark it
    /// folds, a new fold) or on a piece of the parent's creases it changes
    /// ([`Self::changed`]). So does every vertex where it adds, takes away or
    /// re-letters a fold: the ends of what it changes, and every point a new
    /// fold or a folded mark passes through or ends on. Anywhere else the
    /// folds are the parent's, which folded flat.
    pub fn touches(&self, p: Point) -> bool {
        self.changed
            .iter()
            .chain(&self.folded_marks)
            .any(|s| Along::holds(s.from, s.to, p))
            || self
                .named
                .new_creases
                .iter()
                .any(|c| Along::holds(c.a, c.b, p))
    }

    /// The crease pattern the Collapse imports: the parent's lines, the
    /// crease marks it folds, then its new folds.
    pub fn input(&self) -> CreasePatternInput {
        CreasePatternInput {
            space: ImportSpace::Sheet,
            segments: self
                .lines
                .iter()
                .chain(&self.folded_marks)
                .cloned()
                .chain(self.new_folds())
                .collect(),
        }
    }
}

/// The refusals that come before a Collapse's vertex check, then the pattern
/// it derives from `parent` (see the module docs): nothing asked, a
/// coordinate that is not finite, a new line named two ways or run along a
/// line the parent has, and a stretch that is not the parent's creases.
/// [`Collapsing::holding`] is this, then [`Collapsing::from_derived`].
pub fn derive(parent: &State, named: &CollapseNamed) -> Result<CollapseDerived, CollapseRefusal> {
    if named.is_empty() {
        return Err(CollapseRefusal::Empty);
    }
    not_finite(&named.creases, CollapseList::Creases)?;
    not_finite(&named.new_creases, CollapseList::NewCreases)?;
    not_finite(&named.new_marks, CollapseList::NewMarks)?;
    angle_invalid(&named.creases, CollapseList::Creases)?;
    angle_invalid(&named.new_creases, CollapseList::NewCreases)?;
    let stored = CollapseNamed {
        creases: canonical(&named.creases),
        new_creases: canonical(&named.new_creases),
        new_marks: canonical(&named.new_marks),
    };
    named_twice(&stored.new_creases, CollapseList::NewCreases)?;
    named_twice(&stored.new_marks, CollapseList::NewMarks)?;
    let old = old_lines(parent);
    along_old_lines(&old, &stored.new_creases, CollapseList::NewCreases)?;
    along_old_lines(&old, &stored.new_marks, CollapseList::NewMarks)?;
    marks_on_new_folds(&stored)?;
    let Derived {
        lines,
        folded_marks,
        changed,
    } = derived_lines(parent, &stored.creases)?;
    Ok(CollapseDerived {
        named: stored,
        lines,
        folded_marks,
        changed,
    })
}

/// A Collapse's pattern after its parent, checked up to its layer order:
/// the import, flat or in 3D, and the lists it was asked for, as a step
/// stores them.
#[derive(Debug, Clone)]
pub struct Collapsing {
    imported: Imported,
    named: CollapseNamed,
    /// A 3D Collapse's flat twin: its derived pattern with every fold at
    /// 180°, whose flat orders its gate is offered when none keeps the
    /// parent's layers ([`Collapsing::ordered`], plan D6). None for a flat
    /// Collapse. Read only as an order is chosen, never on replay.
    #[cfg(feature = "kernel")]
    twin: Option<CreasePatternInput>,
}

/// What a Collapse lands: a flat state, as every Collapse did before
/// angles, or, with a crease folded short of flat, a 3D one
/// (`implementation-plans/fold-collapse-fold-angles.md`).
#[derive(Debug, Clone)]
pub enum CollapseLanded {
    Flat(State),
    #[cfg(feature = "kernel")]
    Spatial(SpatialState),
}

impl CollapseLanded {
    /// The state, when it lands flat.
    pub fn into_flat(self) -> Option<State> {
        match self {
            CollapseLanded::Flat(state) => Some(state),
            #[cfg(feature = "kernel")]
            CollapseLanded::Spatial(_) => None,
        }
    }
}

impl CollapseHold {
    /// The import's target after `parent` that holds this still.
    fn target(self, parent: &State) -> ImportTarget<'_> {
        match self {
            CollapseHold::Root => ImportTarget::After(parent),
            CollapseHold::At(p) => ImportTarget::Holding {
                after: parent,
                held: HeldPoint::Sheet(p),
            },
            CollapseHold::MostPaper => ImportTarget::Holding {
                after: parent,
                held: HeldPoint::MostPaper,
            },
        }
    }
}

impl Collapsing {
    /// The parent's crease pattern with `named`'s creases changed and its
    /// new lines added, imported after it with the parent's root continued:
    /// a step from before Hold still ([`CollapseHold::Root`]).
    pub fn new(parent: &State, named: &CollapseNamed) -> Result<Collapsing, CollapseError> {
        Collapsing::holding(parent, named, CollapseHold::Root)
    }

    /// The parent's crease pattern with `named`'s creases changed and its
    /// new lines added, imported after it, holding `hold` still (see the
    /// module docs): [`derive`], then [`Collapsing::from_derived`].
    pub fn holding(
        parent: &State,
        named: &CollapseNamed,
        hold: CollapseHold,
    ) -> Result<Collapsing, CollapseError> {
        Collapsing::from_derived(parent, derive(parent, named)?, hold)
    }

    /// The pattern [`derive`] derived from `parent` — the same parent —
    /// checked flat at every vertex no fold short of flat meets and imported
    /// after it, holding `hold` still: the rest of [`Collapsing::holding`],
    /// for a caller that looks at the derived pattern first (the bridge
    /// reads Edit's foldability findings on it,
    /// `oristudio_fold::kernel::collapse_flat_findings`). With a crease
    /// folded short of flat it is imported in 3D, through Edit's gate, as
    /// Import CP imports a pattern with angles, but for one thing (plan
    /// D15): the gate trusts every vertex the Collapse does not touch
    /// ([`CollapseDerived::touches`]), which its parent landed flat with
    /// ([`Imported::trusting`]).
    pub fn from_derived(
        parent: &State,
        derived: CollapseDerived,
        hold: CollapseHold,
    ) -> Result<Collapsing, CollapseError> {
        let input = derived.input();
        check_vertices(parent, &input)?;
        let untouched = |p: Point| !derived.touches(p);
        let mut imported = Imported::trusting(&input, hold.target(parent), &untouched)?;
        let step = parent.step() + 1;
        // A new fold lies along no crease of the parent's, so it is this
        // step's, as a crease it changed is.
        let kept = |a: Point, b: Point, kind: CreaseKind| {
            let middle = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
            match parent.crease_at(middle) {
                Some(before) if before.kind == kind => before.made_at,
                _ => step,
            }
        };
        let marks: Vec<CreaseMark> = derived
            .named
            .new_marks
            .iter()
            .map(|m| CreaseMark {
                a: m.a,
                b: m.b,
                letter: m.letter,
                made_at: step,
            })
            .collect();
        match &mut imported {
            Imported::Flat(pattern) => {
                pattern.retime(kept);
                pattern.add_marks(marks);
            }
            // The parent is flat, so a crease open part way is one the
            // Collapse changed: this step's.
            #[cfg(feature = "kernel")]
            Imported::Spatial(spatial) => {
                spatial.retime(|a, b, kind, open| match open {
                    Some(_) => step,
                    None => kept(a, b, kind),
                });
                spatial.add_marks(marks)?;
            }
        }
        #[cfg(feature = "kernel")]
        let twin = match imported {
            Imported::Flat(_) => None,
            Imported::Spatial(_) => Some(flat_twin(&input)),
        };
        Ok(Collapsing {
            imported,
            named: derived.named,
            #[cfg(feature = "kernel")]
            twin,
        })
    }

    /// A 3D Collapse ordered after `parent`, the state it was made after:
    ///
    /// 1. the layers `parent` has kept in the paper that moved as one, by the
    ///    first order of Edit's search that keeps them
    ///    ([`ImportedSpatial::kept`]);
    /// 2. stacked as the same Collapse folds flat (plan D6), where the gate
    ///    takes one of the flat twin's first orders ([`TWIN_ORDERS`]) for the
    ///    pairs it holds, carried as a FOLD file's are;
    /// 3. Edit's search stopped at `deadline`, when it takes none, or the
    ///    twin does not fold flat;
    /// 4. refused when none orders it ([`ImportRefusal::NoOrder3d`]).
    ///
    /// None for a flat Collapse, whose orders are its pattern's
    /// ([`Collapsing::flat`]).
    #[cfg(feature = "kernel")]
    pub fn ordered(
        &self,
        parent: &State,
        limits: &CompletionLimits,
        deadline: Option<Deadline>,
    ) -> Option<Result<Ordered3d, ImportRefusal>> {
        let Imported::Spatial(spatial) = &self.imported else {
            return None;
        };
        if let Some(kept) = spatial.kept(parent.into(), deadline) {
            return Some(Ok(kept));
        }
        let carried = self
            .twin
            .as_ref()
            .map(|twin| twin_orders(parent, twin, limits))
            .unwrap_or_default();
        Some(spatial.ordered(&carried, None, deadline))
    }

    /// The import the pattern is, flat or in 3D.
    pub fn imported(&self) -> &Imported {
        &self.imported
    }

    /// The flat import the pattern is — its summary, its orders, its states
    /// — when no crease folds short of flat.
    pub fn flat(&self) -> Option<&ImportedPattern> {
        match &self.imported {
            Imported::Flat(pattern) => Some(pattern),
            #[cfg(feature = "kernel")]
            Imported::Spatial(_) => None,
        }
    }

    /// The sheet point whose paper holds still, as a step stores it
    /// (`heldAt`): the one asked for, or the one the most paper chose. None
    /// with the root continued: [`CollapseHold::Root`], a point off the
    /// sheet, or the most paper asked of letters that do not fold.
    pub fn held(&self) -> Option<Point> {
        self.imported.held()
    }

    /// The paper that moves as one, piece by piece, against `parent` — the
    /// state the Collapse was made after — with the piece held still and the
    /// piece the parent's root is on ([`HeldPieces`]): what the tool lights
    /// while the pin is pressed. In 3D by the poses Edit's gate placed, so a
    /// crease opened part way parts the paper on its two sides. None when
    /// either is in no piece.
    pub fn pieces(&self, parent: &State) -> Option<HeldPieces> {
        match &self.imported {
            Imported::Flat(pattern) => {
                let unordered = pattern.unordered();
                let parts = unordered.parts();
                held_pieces(
                    parent,
                    &parts.faces,
                    &parts.vertices,
                    parts.root,
                    &unordered.geometry().isometries,
                )
            }
            #[cfg(feature = "kernel")]
            Imported::Spatial(spatial) => {
                let parts = spatial.parts();
                held_pieces(
                    parent,
                    &parts.faces,
                    &parts.vertices,
                    parts.root,
                    spatial.poses(),
                )
            }
        }
    }

    /// The orders of [`Collapsing::flat`]'s pattern that leave `parent`'s
    /// layers as they are in the paper this moves as one
    /// ([`ImportedPattern::kept`]). None when there are none to leave or no
    /// order does, and in 3D.
    pub fn kept_orders(&self, parent: &State, limits: &CompletionLimits) -> Option<Completions> {
        self.flat()?.kept(parent.into(), limits)
    }

    /// The lists as a step stores them: each merged where one entry
    /// continues another with the same letter, in a fixed order.
    pub fn named(&self) -> &CollapseNamed {
        &self.named
    }

    /// The stretches of the parent's creases, as a step stores them.
    pub fn creases(&self) -> &[CollapseCrease] {
        &self.named.creases
    }

    /// The new folds, as a step stores them.
    pub fn new_creases(&self) -> &[CollapseNewCrease] {
        &self.named.new_creases
    }

    /// The new marks, as a step stores them.
    pub fn new_marks(&self) -> &[CollapseNewMark] {
        &self.named.new_marks
    }

    /// Replay a stored order (plan D6). Flat, its witnesses and the letters
    /// must decide one order; in 3D, as Import CP replays a 3D pattern
    /// (`ImportedSpatial::replay`), with no search: every witness in one
    /// face, and the gate holding the sides.
    pub fn replay(
        &self,
        stored: &WitnessOrder,
        limits: &CompletionLimits,
    ) -> Result<CollapseLanded, Broken> {
        match &self.imported {
            Imported::Flat(pattern) => pattern.replay(stored, limits).map(CollapseLanded::Flat),
            #[cfg(feature = "kernel")]
            Imported::Spatial(spatial) => spatial.replay(stored).map(CollapseLanded::Spatial),
        }
    }
}

/// The state a stored Collapse lands after `parent`, flat or in 3D, holding
/// still the paper under the point it stores (`held_at`), or with the
/// parent's root continued for a step that stores none.
pub fn collapse(
    parent: &State,
    named: &CollapseNamed,
    held_at: Option<Point>,
    stored: &WitnessOrder,
    limits: &CompletionLimits,
) -> Result<Result<CollapseLanded, Broken>, CollapseError> {
    Ok(Collapsing::holding(parent, named, CollapseHold::stored(held_at))?.replay(stored, limits))
}

// ---------------------------------------------------------------------------
// The stretches

/// An entry of one of a Collapse's lists: a stretch of the sheet, and what
/// it is — for a fold, its letter and how far it folds.
trait Entry: Copy {
    type What: Copy + PartialEq;
    fn ends(&self) -> [Point; 2];
    fn what(&self) -> Self::What;
    fn with_ends(&self, a: Point, b: Point) -> Self;
    /// Whether its angle is one it takes ([`angle_is_valid`]).
    fn angle_ok(&self) -> bool {
        true
    }
    /// The entry with its angle as Edit's unit gives it back: what a step
    /// stores, so two spellings of one angle store one.
    fn canonical_angle(&self) -> Self {
        *self
    }
}

/// An angle as Edit's unit gives it back ([`open_units`]): the degrees of its
/// magnitude. One that is not an angle a Collapse takes is left as given.
fn canonical_degrees(angle: Option<f64>) -> Option<f64> {
    angle.map(|degrees| open_units(degrees).map_or(degrees, degrees_of_units))
}

/// An angle's magnitude in 1e-7° units: none folds flat.
fn units(angle: Option<f64>) -> Option<u32> {
    angle.and_then(open_units)
}

impl Entry for CollapseCrease {
    type What = (CollapseTo, Option<u32>);
    fn ends(&self) -> [Point; 2] {
        [self.a, self.b]
    }
    fn what(&self) -> (CollapseTo, Option<u32>) {
        (self.to, units(self.angle))
    }
    fn with_ends(&self, a: Point, b: Point) -> CollapseCrease {
        CollapseCrease { a, b, ..*self }
    }
    fn angle_ok(&self) -> bool {
        !(self.to == CollapseTo::Open && self.angle.is_some()) && angle_is_valid(self.angle)
    }
    fn canonical_angle(&self) -> CollapseCrease {
        CollapseCrease {
            angle: canonical_degrees(self.angle),
            ..*self
        }
    }
}

impl Entry for CollapseNewCrease {
    type What = (Letter, Option<u32>);
    fn ends(&self) -> [Point; 2] {
        [self.a, self.b]
    }
    fn what(&self) -> (Letter, Option<u32>) {
        (self.to, units(self.angle))
    }
    fn with_ends(&self, a: Point, b: Point) -> CollapseNewCrease {
        CollapseNewCrease { a, b, ..*self }
    }
    fn angle_ok(&self) -> bool {
        angle_is_valid(self.angle)
    }
    fn canonical_angle(&self) -> CollapseNewCrease {
        CollapseNewCrease {
            angle: canonical_degrees(self.angle),
            ..*self
        }
    }
}

impl Entry for CollapseNewMark {
    type What = Letter;
    fn ends(&self) -> [Point; 2] {
        [self.a, self.b]
    }
    fn what(&self) -> Letter {
        self.letter
    }
    fn with_ends(&self, a: Point, b: Point) -> CollapseNewMark {
        CollapseNewMark { a, b, ..*self }
    }
}

/// Refuse the first entry of `list` with a coordinate that is not finite,
/// by its place as given.
fn not_finite<E: Entry>(entries: &[E], list: CollapseList) -> Result<(), CollapseRefusal> {
    match entries
        .iter()
        .position(|e| e.ends().iter().flatten().any(|v| !v.is_finite()))
    {
        Some(index) => Err(CollapseRefusal::NotFinite { list, index }),
        None => Ok(()),
    }
}

/// Refuse the first entry of `list` with an angle it does not take, by its
/// place as given.
fn angle_invalid<E: Entry>(entries: &[E], list: CollapseList) -> Result<(), CollapseRefusal> {
    match entries.iter().position(|e| !e.angle_ok()) {
        Some(index) => Err(CollapseRefusal::AngleInvalid { list, index }),
        None => Ok(()),
    }
}

/// A stretch's line: its start, unit direction and length.
struct Along {
    a: Point,
    d: Point,
    length: f64,
}

impl Along {
    fn of(a: Point, b: Point) -> Option<Along> {
        let length = (b[0] - a[0]).hypot(b[1] - a[1]);
        (length > TOL).then(|| Along {
            a,
            d: [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
            length,
        })
    }

    fn off(&self, p: Point) -> f64 {
        ((p[0] - self.a[0]) * self.d[1] - (p[1] - self.a[1]) * self.d[0]).abs()
    }

    fn t(&self, p: Point) -> f64 {
        (p[0] - self.a[0]) * self.d[0] + (p[1] - self.a[1]) * self.d[1]
    }

    fn at(&self, t: f64) -> Point {
        [self.a[0] + self.d[0] * t, self.a[1] + self.d[1] * t]
    }

    /// Whether `p` lies on the stretch from `a` to `b`, ends included, to
    /// the tolerance. A stretch shorter than the tolerance has nothing on it.
    fn holds(a: Point, b: Point, p: Point) -> bool {
        Along::of(a, b).is_some_and(|line| {
            let t = line.t(p);
            line.off(p) <= TOL && t >= -TOL && t <= line.length + TOL
        })
    }

    /// Where a segment lies along the line, ascending; none off it.
    fn span(&self, p: Point, q: Point) -> Option<[f64; 2]> {
        if self.off(p) > TOL || self.off(q) > TOL {
            return None;
        }
        let (tp, tq) = (self.t(p), self.t(q));
        Some([tp.min(tq), tp.max(tq)])
    }
}

/// The entries merged where one continues another along one line with the
/// same letter and angle, each running from its lower end with its angle as
/// Edit's unit gives it back, sorted: one order for one set of picks,
/// whatever order they were picked in.
fn canonical<E: Entry>(entries: &[E]) -> Vec<E> {
    let lower = |e: &E| {
        let [a, b] = e.ends();
        let swap = a[0] > b[0] + TOL || ((a[0] - b[0]).abs() <= TOL && a[1] > b[1]);
        if swap { e.with_ends(b, a) } else { *e }
    };
    let mut out: Vec<E> = entries
        .iter()
        .map(|e| lower(&e.canonical_angle()))
        .collect();
    let mut merged = true;
    while merged {
        merged = false;
        'search: for i in 0..out.len() {
            for j in i + 1..out.len() {
                if out[i].what() != out[j].what() {
                    continue;
                }
                let ([ia, ib], [ja, jb]) = (out[i].ends(), out[j].ends());
                let Some(line) = Along::of(ia, ib) else {
                    continue;
                };
                let Some([s, e]) = line.span(ja, jb) else {
                    continue;
                };
                // Touching or overlapping along the line.
                if s > line.length + TOL || e < -TOL {
                    continue;
                }
                // The ends furthest apart along the line, as they were named:
                // a merge never moves a point.
                let ends = [ia, ib, ja, jb];
                let along = |p: &Point| line.t(*p);
                let first = ends
                    .iter()
                    .min_by(|p, q| along(p).total_cmp(&along(q)))
                    .copied()
                    .unwrap_or(ia);
                let last = ends
                    .iter()
                    .max_by(|p, q| along(p).total_cmp(&along(q)))
                    .copied()
                    .unwrap_or(ib);
                out[i] = lower(&out[i].with_ends(first, last));
                out.remove(j);
                merged = true;
                break 'search;
            }
        }
    }
    out.sort_by(|p, q| {
        let ([pa, pb], [qa, qb]) = (p.ends(), q.ends());
        pa[0]
            .total_cmp(&qa[0])
            .then(pa[1].total_cmp(&qa[1]))
            .then(pb[0].total_cmp(&qb[0]))
            .then(pb[1].total_cmp(&qb[1]))
    });
    out
}

/// The middle of the stretch where `q` runs along `p`, overlapping it by
/// more than the tolerance; none where it does not.
fn overlap(p: [Point; 2], q: [Point; 2]) -> Option<Point> {
    let line = Along::of(p[0], p[1])?;
    let [s, e] = line.span(q[0], q[1])?;
    let (lo, hi) = (s.max(0.0), e.min(line.length));
    (hi - lo > TOL).then(|| line.at((lo + hi) / 2.0))
}

/// Refuse an entry of a new list that overlaps an earlier one with another
/// letter: one line named two ways. [`canonical`] has merged the entries
/// that overlap with one letter.
fn named_twice<E: Entry>(entries: &[E], list: CollapseList) -> Result<(), CollapseRefusal> {
    for (index, entry) in entries.iter().enumerate() {
        let twice = entries[..index]
            .iter()
            .filter(|e| e.what() != entry.what())
            .find_map(|e| overlap(e.ends(), entry.ends()));
        if let Some(point) = twice {
            return Err(CollapseRefusal::CreaseTwice { list, index, point });
        }
    }
    Ok(())
}

/// Refuse a new mark along a new fold: one line, flat and folded.
fn marks_on_new_folds(named: &CollapseNamed) -> Result<(), CollapseRefusal> {
    for (index, mark) in named.new_marks.iter().enumerate() {
        let twice = named
            .new_creases
            .iter()
            .find_map(|fold| overlap(fold.ends(), mark.ends()));
        if let Some(point) = twice {
            return Err(CollapseRefusal::CreaseTwice {
                list: CollapseList::NewMarks,
                index,
                point,
            });
        }
    }
    Ok(())
}

/// Every line the parent has, by its sheet ends: its creases, the border
/// among them, and its crease marks.
fn old_lines(parent: &State) -> Vec<[Point; 2]> {
    parent
        .creases()
        .iter()
        .map(|c| c.vertices.map(|v| parent.vertices()[v.index()]))
        .chain(parent.crease_marks().iter().map(|m| [m.a, m.b]))
        .collect()
}

/// Refuse a new line that runs along the lines `old` for more than the
/// minimum feature: that part is a line the paper has, which `creases`
/// names. Shorter is left to the import, which cuts there as anywhere.
fn along_old_lines<E: Entry>(
    old: &[[Point; 2]],
    entries: &[E],
    list: CollapseList,
) -> Result<(), CollapseRefusal> {
    for (index, entry) in entries.iter().enumerate() {
        let [a, b] = entry.ends();
        let Some(line) = Along::of(a, b) else {
            continue;
        };
        let mut spans: Vec<[f64; 2]> = old
            .iter()
            .filter_map(|&[p, q]| {
                let [s, e] = line.span(p, q)?;
                let (lo, hi) = (s.max(0.0), e.min(line.length));
                (hi > lo).then_some([lo, hi])
            })
            .collect();
        if let Some([lo, hi]) = run_longer_than(&mut spans, MIN_FEATURE) {
            return Err(CollapseRefusal::NewLineOnLine {
                list,
                index,
                point: line.at((lo + hi) / 2.0),
            });
        }
    }
    Ok(())
}

/// The first run the spans make end to end, touching or overlapping to the
/// tolerance, that is longer than `min`.
fn run_longer_than(spans: &mut [[f64; 2]], min: f64) -> Option<[f64; 2]> {
    spans.sort_by(|p, q| p[0].total_cmp(&q[0]));
    let mut run: Option<[f64; 2]> = None;
    for &[lo, hi] in spans.iter() {
        run = match run {
            Some([start, end]) if lo <= end + TOL => Some([start, end.max(hi)]),
            Some([start, end]) if end - start > min => return Some([start, end]),
            _ => Some([lo, hi]),
        };
    }
    run.filter(|[start, end]| end - start > min)
}

/// What [`derived_lines`] makes of the parent's lines: [`CollapseDerived`]'s
/// three lists of segments.
struct Derived {
    lines: Vec<ImportSegment>,
    folded_marks: Vec<ImportSegment>,
    changed: Vec<ImportSegment>,
}

/// The parent's crease pattern as Import CP reads a state back
/// ([`CreasePatternInput::of_state`]), with every stretch's creases
/// changed: the edges along it in place — an edge a stretch ends inside is
/// cut there, where another line of the parent meets it, its two pieces
/// changed apart — and, second, the parts of crease marks it folds as folded
/// segments of their own (the marks stay; the creases own the stretch they
/// share). Third, the pieces of edges whose kind changed.
fn derived_lines(parent: &State, creases: &[CollapseCrease]) -> Result<Derived, CollapseRefusal> {
    let edges: Vec<(Point, Point, CreaseKind)> = parent
        .creases()
        .iter()
        .map(|c| {
            let [a, b] = c.vertices.map(|v| parent.vertices()[v.index()]);
            (a, b, c.kind)
        })
        .collect();
    let marks = parent.crease_marks();
    // Per edge, the parts of it the stretches name, along the edge from its
    // first end, and what each becomes: its letter and angle.
    type Becomes = (CollapseTo, Option<u32>);
    let mut named: Vec<Vec<([f64; 2], Becomes)>> = vec![Vec::new(); edges.len()];
    let mut folded_marks: Vec<ImportSegment> = Vec::new();
    for (index, crease) in creases.iter().enumerate() {
        let becomes = crease.what();
        let Some(line) = Along::of(crease.a, crease.b) else {
            return Err(CollapseRefusal::CreaseMissing {
                index,
                point: crease.a,
            });
        };
        let mut covered: Vec<[f64; 2]> = Vec::new();
        for (k, &(a, b, kind)) in edges.iter().enumerate() {
            let Some([s, e]) = line.span(a, b) else {
                continue;
            };
            let (lo, hi) = (s.max(0.0), e.min(line.length));
            if hi - lo <= TOL {
                continue;
            }
            // The border is no crease.
            if kind == CreaseKind::Border {
                return Err(CollapseRefusal::CreaseMissing {
                    index,
                    point: line.at((lo + hi) / 2.0),
                });
            }
            let Some(edge) = Along::of(a, b) else {
                continue;
            };
            let (u, v) = (edge.t(line.at(lo)), edge.t(line.at(hi)));
            let part = [u.min(v).max(0.0), u.max(v).min(edge.length)];
            if named[k]
                .iter()
                .any(|(p, other)| *other != becomes && p[0] < part[1] - TOL && part[0] < p[1] - TOL)
            {
                return Err(CollapseRefusal::CreaseTwice {
                    list: CollapseList::Creases,
                    index,
                    point: line.at((lo + hi) / 2.0),
                });
            }
            named[k].push((part, becomes));
            covered.push([lo, hi]);
        }
        for mark in marks {
            let Some([s, e]) = line.span(mark.a, mark.b) else {
                continue;
            };
            let (lo, hi) = (s.max(0.0), e.min(line.length));
            if hi - lo <= TOL {
                continue;
            }
            covered.push([lo, hi]);
            if let Some(letter) = crease.to.letter() {
                folded_marks.push(ImportSegment {
                    from: line.at(lo),
                    to: line.at(hi),
                    kind: folded_at(letter, becomes.1),
                });
            }
        }
        if let Some(gap) = first_gap(&mut covered, line.length) {
            return Err(CollapseRefusal::CreaseMissing {
                index,
                point: line.at(gap),
            });
        }
    }
    let of_state = CreasePatternInput::of_state(parent);
    let mut segments: Vec<ImportSegment> = Vec::with_capacity(of_state.segments.len());
    let mut changed: Vec<ImportSegment> = Vec::new();
    // `of_state` lists the edges first, in id order, then the marks.
    for (k, segment) in of_state.segments.into_iter().enumerate() {
        let parts = named.get(k).map(Vec::as_slice).unwrap_or_default();
        let edge = Along::of(segment.from, segment.to);
        let (Some(edge), false) = (edge, parts.is_empty()) else {
            segments.push(segment);
            continue;
        };
        // Cut at every end a stretch has inside the edge; each piece is what
        // the stretch over it makes it, or what it was.
        let mut cuts: Vec<f64> = vec![0.0, edge.length];
        for &(part, _) in parts {
            cuts.extend(part.iter().filter(|&&t| t > TOL && t < edge.length - TOL));
        }
        cuts.sort_by(f64::total_cmp);
        cuts.dedup_by(|p, q| (*p - *q).abs() <= TOL);
        for pair in cuts.windows(2) {
            let (lo, hi) = (pair[0], pair[1]);
            let middle = (lo + hi) / 2.0;
            let kind = parts
                .iter()
                .find(|(part, _)| part[0] < middle && middle < part[1])
                .map_or(segment.kind, |&(_, becomes)| {
                    changed_kind(segment.kind, becomes)
                });
            let piece = ImportSegment {
                from: edge.at(lo),
                to: edge.at(hi),
                kind,
            };
            if kind != segment.kind {
                changed.push(piece.clone());
            }
            segments.push(piece);
        }
    }
    Ok(Derived {
        lines: segments,
        folded_marks,
        changed,
    })
}

/// What a crease of `kind` becomes: folded with the letter given, at its
/// angle when short of flat, or, open, flat remembering the letter it had.
fn changed_kind(kind: ImportKind, (to, units): (CollapseTo, Option<u32>)) -> ImportKind {
    match (to.letter(), kind) {
        (Some(letter), _) => folded_at(letter, units),
        (None, ImportKind::Mountain) => ImportKind::Unassigned {
            hint: Some(Letter::Mountain),
        },
        (None, ImportKind::Valley) => ImportKind::Unassigned {
            hint: Some(Letter::Valley),
        },
        (None, kind) => kind,
    }
}

/// A fold of `letter`: flat with no angle, as every Collapse before angles
/// wrote it, otherwise at its magnitude in 1e-7° units, which Import CP reads
/// as a crease folded short of flat ([`ImportKind::Folded`]).
fn folded_at(letter: Letter, units: Option<u32>) -> ImportKind {
    match (units, letter) {
        (Some(magnitude), letter) => ImportKind::Folded { letter, magnitude },
        (None, Letter::Mountain) => ImportKind::Mountain,
        (None, Letter::Valley) => ImportKind::Valley,
    }
}

// ---------------------------------------------------------------------------
// A 3D Collapse's order (plan D6)

/// How many of the flat twin's orders a 3D Collapse offers its gate before
/// Edit's search: each one the gate refuses costs a run of it, and a
/// preview reruns on every click. The first is the order the same Collapse
/// lands flat; the rest differ only where the flat letters leave a choice.
#[cfg(feature = "kernel")]
pub const TWIN_ORDERS: usize = 16;

/// The derived pattern with every fold short of flat folded flat, its letter
/// kept: a 3D Collapse's flat twin. Paper on one side of an opened hinge
/// turns as one, so a pair it stacks in one plane in 3D lies on the same
/// side as it does flat.
#[cfg(feature = "kernel")]
fn flat_twin(input: &CreasePatternInput) -> CreasePatternInput {
    let segments = input
        .segments
        .iter()
        .map(|segment| match segment.kind {
            ImportKind::Folded { letter, magnitude }
                if matches!(Reading::of(magnitude), Reading::Open(_)) =>
            {
                ImportSegment {
                    kind: folded_at(letter, None),
                    ..segment.clone()
                }
            }
            _ => segment.clone(),
        })
        .collect();
    CreasePatternInput {
        space: input.space,
        segments,
    }
}

/// The flat twin's first [`TWIN_ORDERS`] orders after `parent`, each as an
/// order a source carries: every pair it decides, faces named by witnesses
/// in the input's coordinates. None when the twin does not fold flat, or
/// has no order: Edit's search orders the Collapse then.
#[cfg(feature = "kernel")]
fn twin_orders(
    parent: &State,
    twin: &CreasePatternInput,
    limits: &CompletionLimits,
) -> Vec<Fold3dGivenOrder> {
    let Ok(pattern) = ImportedPattern::new(twin, ImportTarget::After(parent)) else {
        return Vec::new();
    };
    let Ok(completions) = pattern.complete(limits) else {
        return Vec::new();
    };
    let forced = completions.forced_pairs();
    let (choices, _) = completions.picks(TWIN_ORDERS);
    choices
        .iter()
        .filter_map(|choice| {
            let mut pairs = forced.clone();
            pairs.extend(completions.chosen_pairs(choice)?);
            let witnessed = pattern.unordered().witness_order(&pairs)?;
            Some(Fold3dGivenOrder {
                faces: witnessed
                    .faces
                    .iter()
                    .map(|&p| pattern.to_input(p))
                    .collect(),
                orders: witnessed.orders,
                cells: Vec::new(),
            })
        })
        .collect()
}

/// The first point of `[0, length]` no span covers, by more than the
/// tolerance; none when they cover it end to end.
fn first_gap(spans: &mut [[f64; 2]], length: f64) -> Option<f64> {
    spans.sort_by(|p, q| p[0].total_cmp(&q[0]));
    let mut reached = 0.0_f64;
    for &[lo, hi] in spans.iter() {
        if lo > reached + TOL {
            return Some(reached);
        }
        reached = reached.max(hi);
    }
    (reached < length - TOL).then_some(reached)
}

// ---------------------------------------------------------------------------
// Flat at every vertex

/// A folded crease leaving a vertex: its direction and letter.
struct Ray {
    angle: f64,
    letter: Letter,
}

/// Refuse the first inside vertex where one folded crease ends alone, or
/// whose folded creases break Maekawa's or Kawasaki's theorem. The vertices
/// are the ends of every folded segment of the derived pattern and where two
/// of them cross; at each, a segment ending there leaves it once and one
/// passing through it twice. Flat creases are not folded, so a fold that
/// ends on one ends alone.
///
/// A vertex a fold short of flat passes through or ends at is left alone:
/// flat rules do not hold where paper stands open. Edit's 3D gate checks it
/// as the pattern is imported (`implementation-plans/fold-collapse-fold-angles.md`),
/// on every replay too.
fn check_vertices(parent: &State, input: &CreasePatternInput) -> Result<(), CollapseRefusal> {
    let mut segments: Vec<(Point, Point, Letter)> = Vec::new();
    let mut open: Vec<[Point; 2]> = Vec::new();
    for s in &input.segments {
        match s.kind {
            ImportKind::Mountain => segments.push((s.from, s.to, Letter::Mountain)),
            ImportKind::Valley => segments.push((s.from, s.to, Letter::Valley)),
            ImportKind::Folded { letter, magnitude } => match Reading::of(magnitude) {
                Reading::Full => segments.push((s.from, s.to, letter)),
                Reading::Open(_) => open.push([s.from, s.to]),
                Reading::Flat => {}
            },
            _ => {}
        }
    }
    let mut points: Vec<Point> = Vec::new();
    let push = |p: Point, points: &mut Vec<Point>| {
        if !points
            .iter()
            .any(|q| (q[0] - p[0]).hypot(q[1] - p[1]) <= TOL)
        {
            points.push(p);
        }
    };
    for &(a, b, _) in &segments {
        push(a, &mut points);
        push(b, &mut points);
    }
    for (i, &(a, b, _)) in segments.iter().enumerate() {
        for &(c, d, _) in &segments[i + 1..] {
            if let Some(p) = crossing(a, b, c, d) {
                push(p, &mut points);
            }
        }
    }
    let outline = parent.sheet().outline();
    points.sort_by(|p, q| p[0].total_cmp(&q[0]).then(p[1].total_cmp(&q[1])));
    for p in points {
        // Only an inside vertex: one on the sheet's edge folds any way.
        if !convex::contains_point(outline, p, TOL) {
            continue;
        }
        if open.iter().any(|&[a, b]| Along::holds(a, b, p)) {
            continue;
        }
        let mut rays: Vec<Ray> = Vec::new();
        for &(a, b, letter) in &segments {
            let Some(line) = Along::of(a, b) else {
                continue;
            };
            if line.off(p) > TOL {
                continue;
            }
            let t = line.t(p);
            if t < -TOL || t > line.length + TOL {
                continue;
            }
            let toward = |q: Point| Ray {
                angle: (q[1] - p[1]).atan2(q[0] - p[0]),
                letter,
            };
            if t > TOL {
                rays.push(toward(a));
            }
            if t < line.length - TOL {
                rays.push(toward(b));
            }
        }
        if rays.is_empty() {
            continue;
        }
        // Said apart from Maekawa's count, which it also breaks: the tool
        // tells a line drawn short of the paper's edge by it.
        if rays.len() == 1 {
            return Err(CollapseRefusal::NotFlatAtVertex {
                rule: VertexRule::Ends,
                point: p,
            });
        }
        let mountains = rays.iter().filter(|r| r.letter == Letter::Mountain).count();
        let valleys = rays.len() - mountains;
        if mountains.abs_diff(valleys) != 2 {
            return Err(CollapseRefusal::NotFlatAtVertex {
                rule: VertexRule::Maekawa,
                point: p,
            });
        }
        rays.sort_by(|r, s| r.angle.total_cmp(&s.angle));
        let tau = std::f64::consts::TAU;
        let alternate: f64 = (0..rays.len())
            .map(|k| {
                let next = rays[(k + 1) % rays.len()].angle;
                let sector = (next - rays[k].angle).rem_euclid(tau);
                if k % 2 == 0 { sector } else { -sector }
            })
            .sum();
        if alternate.abs() > ANGLE_TOL {
            return Err(CollapseRefusal::NotFlatAtVertex {
                rule: VertexRule::Kawasaki,
                point: p,
            });
        }
    }
    Ok(())
}

/// How far the alternate angles may sum from zero, in radians: a crease
/// pattern exact to [`TOL`] in a unit sheet is exact to far better.
const ANGLE_TOL: f64 = 1e-6;

/// Where two segments cross strictly inside both; none for parallel ones,
/// and where either ends (an end is a vertex already).
fn crossing(a: Point, b: Point, c: Point, d: Point) -> Option<Point> {
    let r = [b[0] - a[0], b[1] - a[1]];
    let s = [d[0] - c[0], d[1] - c[1]];
    let denom = r[0] * s[1] - r[1] * s[0];
    let scale = r[0].hypot(r[1]) * s[0].hypot(s[1]);
    if scale == 0.0 || denom.abs() <= 1e-12 * scale {
        return None;
    }
    let q = [c[0] - a[0], c[1] - a[1]];
    let t = (q[0] * s[1] - q[1] * s[0]) / denom;
    let u = (q[0] * r[1] - q[1] * r[0]) / denom;
    let (lr, ls) = (r[0].hypot(r[1]), s[0].hypot(s[1]));
    let inside = |v: f64, length: f64| v * length > TOL && (1.0 - v) * length > TOL;
    (inside(t, lr) && inside(u, ls)).then(|| [a[0] + r[0] * t, a[1] + r[1] * t])
}
