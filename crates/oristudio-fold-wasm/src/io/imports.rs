//! Import CP's two calls (plan D16): open a file — load it, import it,
//! complete its order — and pick one of the orders, landing the step. Or,
//! with several orders, open it onto the Layer order dialog
//! ([`Imports::layer_opening`]) and land the order its Apply chose
//! ([`Imports::pick_layer_order`], `implementation-plans/layer-order-dialog.md`
//! row H10).
//!
//! An opened import is held under its own handle, like a state, until it is
//! released: the completion can be the costly part, and a picker previews
//! one order after another from it.
//!
//! **An empty target is the flat sheet it adopts.** Importing into a
//! sequence with no steps adopts the pattern's sheet (a square, a rectangle
//! or a polygon); the caller then stores that paper, and every later replay
//! lands the step after the flat sheet of it. So the import is made after
//! exactly that sheet — the engine's `ImportTarget::Empty` only finds which
//! it is — and a pick lands the step from a sheet of it, as the replay will.
//!
//! **A held spot** (`Target`'s `held`, `implementation-plans/hold-still-face.md`
//! build decision 12) chooses the face that holds still when the pattern
//! lands on the flat sheet — an empty sequence, or after the state of its
//! sheet: the engine holds the face under it (`ImportTarget::Holding`), and
//! the op keeps the point it held, in the sheet frame (`CpJump::held_at`), so
//! every replay holds that face again. A pattern that lands in 3D holds it
//! the same way.
//!
//! **The Layer order dialog's Hold still pin** (the same plan, P8–P10)
//! picks that face for an import there. Its opening folds the dialog's
//! source from the face the import holds and offers the pin
//! ([`LayerOpening::held`]); its Apply after a pick lands in one call
//! ([`Imports::pick_layer_order`] with the moved pin): the import made again
//! holding the face picked and turned as the dialog left it, the order seeded
//! as the dialog chose it. A refusal leaves the import as it was. Edit's
//! sheet is not changed.
//!
//! **A pattern with creases folded short of flat lands in 3D**
//! (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with fold
//! angles): its order is found as it opens — the one the file carries, the
//! only one, or the first Edit's own search finds within
//! [`SEARCH_3D_BUDGET_MS`] that the 3D state's gate accepts — so it is held
//! with that one order, ‹ 1 of 1 ›, and its pick lands a `spatial` jump. The
//! search runs in the engine's worker, never on the page. A Collapse with a
//! crease folded short of flat is held the same way, and its pick lands a
//! `collapse` step ([`Imports::open_collapse`]).
//!
//! **Layers that did not move stay as they were**
//! (`implementation-plans/fold-keep-still-layers.md`): after a step, the
//! first order a flat import lists, and the one a 3D import is held with,
//! keep them, when an order does. A Collapse lists only those that do.

use std::borrow::Cow;
use std::collections::HashMap;

use oristudio_cp::CreasePatternDocument;
use oristudio_cp::folding::{
    FoldedFigureModel, folded_paper_scene_with_order, rehold_from_segments,
};
use oristudio_cp::folding3d::Fold3dGivenOrder;
use oristudio_cp::geometry::Point;
use oristudio_cp::session::{CpSession, EngineError, FoldSource};
use oristudio_fold::collapse::derive;
use oristudio_fold::complete::{Completions, Deadline};
use oristudio_fold::reversal::StateRef;
use oristudio_fold::steer::{ImportedFaces, ImportedLook, LayerSource, ViewSide};
use oristudio_fold::{
    Check, ChoiceCount, CollapseHold, CollapseNamed, Collapsing, CompletionRefusal,
    CompletionSession, CreasePatternInput, FaceId, FixedKind, FixedPair, HeldPoint, ImportKind,
    ImportRefusal, ImportTarget, Imported, ImportedPattern, Sheet, StartSide, State,
    collapse_flat_findings,
};
use oristudio_geometry::convex;
use oristudio_layer_order::LayerOrder;

use super::jump;
use super::kernel::{carried_orders, cp_json, input_of_cp_json, load, model_of_cp_json};
use super::wire::{
    AdoptedPaper, CheckWireLimits, Checked, Collapse, ComponentCount, CpFile, CpJump, CpOrigin,
    HeldMove, IoCallError, IoRefusal, JumpOp, Landed, LayerHold, LayerOpening, Limits, Opened,
    OpenedHeld, OpenedSpatial, SessionOpened, SheetFound, Target,
};
use crate::bridge::Bridge;
use crate::wire::{Choices, Op, Outcome, Paper, PaperSide};

/// What Edit's own layer-order search may spend on a pattern that lands in
/// 3D and carries no order, in milliseconds: past it the import is refused
/// as `import_3d_no_order` (`gave_up`). Edit's search answered most sampled
/// states at once and gave up on 6 of 4,089 only after 16–25 s
/// (`implementation-plans/fold-3d-folds.md`, D11), so this bounds the rare
/// one rather than the common one. Never read on replay, which searches for
/// nothing.
pub const SEARCH_3D_BUDGET_MS: f64 = 10_000.0;

/// When a search for a 3D order begun now must stop
/// ([`SEARCH_3D_BUDGET_MS`]).
fn search_deadline() -> Deadline {
    Deadline {
        now_ms: crate::ops_crimp_tuck::clock::now_ms,
        at_ms: crate::ops_crimp_tuck::clock::now_ms() + SEARCH_3D_BUDGET_MS,
    }
}

/// Every opened import the caller still holds. Handles start at 1 and are
/// never reused while this store lives.
#[derive(Debug, Default)]
pub struct Imports {
    held: HashMap<u32, Held>,
    /// Imports that land in 3D, under handles from the same count.
    spatial: HashMap<u32, HeldSpatial>,
    last: u32,
}

/// An opened import that lands in 3D: its one order, found as it opened, in
/// the op its step stores — a file's `spatial` jump, which keeps the point
/// it holds still when a held spot chose its root (`CpJump::held_at`,
/// `ImportedSpatial::held`), or a Collapse, which keeps its own
/// (`Collapse::held_at`). Nothing about it changes once it is held.
#[derive(Debug)]
struct HeldSpatial {
    placed: Placed,
    stored: JumpOp,
}

/// A file's pattern as it opened: flat, with its orders completed, or in 3D
/// with its one order.
enum Opening {
    Flat(String, Box<ImportedPattern>, Placed, Completions),
    Spatial(HeldSpatial, oristudio_fold::ImportSummary, OpenedSpatial),
}

#[derive(Debug)]
struct Held {
    placed: Placed,
    source: Source,
    pattern: ImportedPattern,
    completions: Completions,
    /// What the completion may spend: the open's, or the last search's.
    limits: Limits,
    /// Opened by [`Imports::open_session`].
    session: Option<Checking>,
    /// Opened by [`Imports::layer_opening`].
    layer: Option<LayerLink>,
    /// How [`Imports::turn`] has turned the import's view from the target's:
    /// what every step it lands stores.
    view: Viewed,
}

/// How an import's view is turned from the view of the step it lands after
/// (which an import keeps, plan D16), as its step stores it: turned over side
/// to side first, as a Turn over step turns it (`CpJump::turned_over`), then
/// turned clockwise on screen as the step is then seen (`CpJump::turn_deg`).
/// The Layer order dialog's Side and Rotate on the import
/// ([`Imports::turn`]); the default, no turn, for every other import.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
struct Viewed {
    /// Degrees clockwise on screen, in (−180, 180].
    turn_deg: f64,
    turned_over: bool,
}

impl Viewed {
    /// This view turned over side to side as well, or back: seen from the
    /// other side the same turn of the paper reads the other way round.
    fn turned_over(self) -> Viewed {
        Viewed {
            turn_deg: stored_turn(-self.turn_deg),
            turned_over: !self.turned_over,
        }
    }

    /// This view turned `by` degrees more, clockwise on screen as it is seen.
    fn turned(self, by: f64) -> Viewed {
        Viewed {
            turn_deg: stored_turn(self.turn_deg + by),
            ..self
        }
    }

    /// `look`, an import's look in this view, as it would be in the
    /// target's: with neither the turn nor the turn-over.
    fn undone(self, look: ImportedLook) -> ImportedLook {
        if self.turned_over {
            ImportedLook {
                side: other_side(look.side),
                turn_deg: wrap_turn(self.turn_deg - look.turn_deg),
            }
        } else {
            ImportedLook {
                side: look.side,
                turn_deg: wrap_turn(look.turn_deg - self.turn_deg),
            }
        }
    }
}

/// Show `pattern`, whose view is `view` from the target's, as the Layer
/// order dialog's folded pane showed it at Apply (`faces` read its look):
/// from the side the dialog opened on — turned over as it was then
/// (`opened_over`), which the dialog's turns are read from — turned to
/// `turn_deg` clockwise from that side's picture, as the dialog's Rotate
/// turns it ([`ImportedFaces::turn_to`]); then, when `side` is the other
/// side, turned over side to side, since the dialog draws the other side's
/// picture as this one turned and then mirrored. Answers the view the step
/// stores. `turn_deg` must be a number.
fn shown_as(
    faces: &ImportedFaces,
    pattern: &mut ImportedPattern,
    mut view: Viewed,
    opened_over: bool,
    turn_deg: f64,
    side: Option<ViewSide>,
) -> Viewed {
    if view.turned_over != opened_over {
        pattern.turn_over_view();
        view = view.turned_over();
    }
    view = view.turned(faces.turn_to(pattern, turn_deg));
    if side.is_some_and(|side| side != faces.look(pattern).side) {
        pattern.turn_over_view();
        view = view.turned_over();
    }
    view
}

fn other_side(side: ViewSide) -> ViewSide {
    match side {
        ViewSide::Front => ViewSide::Back,
        ViewSide::Back => ViewSide::Front,
    }
}

/// Where a held pattern came from, which is what its step stores: a crease
/// pattern file's text (a `cp-jump`), or the stretches a Collapse changed in
/// its parent's own pattern and the lines it added, as the engine stores
/// them (a `collapse`, [`super::collapse`]).
#[derive(Debug)]
enum Source {
    File {
        cp_json: String,
        origin: CpOrigin,
    },
    /// A Collapse: the lists as its step stores them, and the point whose
    /// paper it holds still (`heldAt`), when one is.
    Collapse {
        named: CollapseNamed,
        held_at: Option<[f64; 2]>,
    },
}

impl Source {
    /// The op that lands `pattern` with `order_json`, as the step stores it,
    /// and as `Bridge::apply` takes it: a file's holds the point the pattern
    /// held (`ImportedPattern::held`), so its replays hold the same face,
    /// how its view is turned over and turned from the target's, and after a
    /// 3D state the `up` its root lands by (plan D5).
    fn op(
        &self,
        pattern: &ImportedPattern,
        order_json: String,
        view: Viewed,
        up: Option<PaperSide>,
    ) -> (Op, JumpOp) {
        match self {
            Source::File { cp_json, origin } => {
                let jump = CpJump {
                    cp_json: cp_json.clone(),
                    order_json,
                    origin: *origin,
                    turn_deg: view.turn_deg,
                    turned_over: view.turned_over,
                    held_at: pattern.held(),
                    up,
                    spatial: false,
                };
                (Op::CpJump(jump.clone()), JumpOp::CpJump(jump))
            }
            Source::Collapse { named, held_at } => {
                let collapse = Collapse::of(named, *held_at, order_json);
                (Op::Collapse(collapse.clone()), JumpOp::Collapse(collapse))
            }
        }
    }
}

/// A held import opened onto the Layer order dialog's faces (row H10): the
/// digest of the source the dialog was given, and its faces matched with the
/// import's, so its Apply comes back exactly.
#[derive(Debug)]
struct LayerLink {
    digest: String,
    faces: ImportedFaces,
    /// Whether the import's view was turned over when the dialog opened on
    /// it: the side its look gave, which the dialog's turn is read from.
    opened_over: bool,
}

/// A held import's checking session and the order it shows.
#[derive(Debug)]
struct Checking {
    session: CompletionSession,
    shown: LayerOrder,
}

/// A target whose state, if it names one, is held: flat or 3D, with the
/// `up` an import after a 3D state lands its root by (plan D5, D6), and the
/// spot it holds still, as the wire names one (`Target`'s `held`).
#[derive(Debug, Clone, Copy)]
pub(crate) enum Parent<'a> {
    After(u32, StateRef<'a>, Option<PaperSide>, Option<[f64; 2]>),
    Empty(StartSide, Option<[f64; 2]>),
}

impl<'a> Parent<'a> {
    /// `target` with its state looked up: a handle not held is the caller's
    /// mistake, whatever the file holds.
    pub(crate) fn of(bridge: &'a Bridge, target: Target) -> Result<Parent<'a>, IoCallError> {
        Ok(match target {
            Target::After { state, up, held } => {
                Parent::After(state, bridge.state(state)?, up, held)
            }
            Target::Empty { start_side, held } => Parent::Empty(start_side, held),
        })
    }

    /// The state the import lands after, whose layers it keeps.
    fn previous(&self) -> Option<StateRef<'a>> {
        match self {
            Parent::After(_, previous, ..) => Some(*previous),
            Parent::Empty(..) => None,
        }
    }
}

/// Where a pattern was imported: after a held state (with the `up` its root
/// landed by after a 3D state), or after the flat sheet an empty sequence
/// adopts.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Placed {
    After(u32, Option<PaperSide>),
    Sheet {
        paper: AdoptedPaper,
        start: StartSide,
    },
}

impl Placed {
    fn adopted(&self) -> Option<AdoptedPaper> {
        match self {
            Placed::After(..) => None,
            Placed::Sheet { paper, .. } => Some(paper.clone()),
        }
    }

    /// The `up` the step stores: an import's after a 3D state.
    pub(crate) fn up(&self) -> Option<PaperSide> {
        match self {
            Placed::After(_, up) => *up,
            Placed::Sheet { .. } => None,
        }
    }
}

impl Imports {
    pub fn new() -> Imports {
        Imports::default()
    }

    /// Read `bytes` as `file` says, import the crease pattern against
    /// `target` and complete its order within `limits`.
    pub fn open(
        &mut self,
        bridge: &Bridge,
        file: CpFile,
        bytes: &[u8],
        target: Target,
        limits: &Limits,
    ) -> Result<Outcome<Opened>, IoCallError> {
        self.open_carrying(bridge, file, &[], bytes, target, limits)
    }

    /// [`Imports::open`], with the layer orders the file carries beside its
    /// creases (`given`, witnesses in the file's coordinates: Edit's 3D
    /// figures of a Send to Edit). A pattern that lands in 3D takes the first
    /// that its gate accepts, after the file's own `faceOrders`; otherwise
    /// one that keeps the layers of the step before, or any that Edit's
    /// search finds, within [`SEARCH_3D_BUDGET_MS`]. A flat pattern reads
    /// none of them.
    pub fn open_carrying(
        &mut self,
        bridge: &Bridge,
        file: CpFile,
        given: &[Fold3dGivenOrder],
        bytes: &[u8],
        target: Target,
        limits: &Limits,
    ) -> Result<Outcome<Opened>, IoCallError> {
        let parent = Parent::of(bridge, target)?;
        let opened = (|| -> Result<_, IoRefusal> {
            let cp_json = cp_json(&load(file.format, bytes)?)?;
            // The stored text, read back: what every replay will import.
            let input = input_of_cp_json(&cp_json)?;
            let (imported, placed) = import_any(&input, parent)?;
            let previous = parent.previous();
            Ok(match imported {
                Imported::Flat(pattern) => {
                    let limits = limits.completion();
                    let completions = match previous {
                        Some(previous) => pattern.complete_after(previous, &limits)?,
                        None => pattern.complete(&limits)?,
                    };
                    Opening::Flat(cp_json, pattern, placed, completions)
                }
                Imported::Spatial(pattern) => {
                    let carried = carried_orders(file.format, bytes, given);
                    let ordered = pattern.ordered(&carried, previous, Some(search_deadline()))?;
                    let jump = CpJump {
                        cp_json,
                        order_json: jump::spatial_order_json(&ordered.state)?,
                        origin: file.origin(),
                        turn_deg: 0.0,
                        turned_over: false,
                        held_at: pattern.held(),
                        up: placed.up(),
                        spatial: true,
                    };
                    Opening::Spatial(
                        HeldSpatial {
                            placed,
                            stored: JumpOp::CpJump(jump),
                        },
                        pattern.summary().clone(),
                        OpenedSpatial {
                            order: ordered.source,
                            others: ordered.others,
                        },
                    )
                }
            })
        })();
        let opening = match opened {
            Ok(opening) => opening,
            Err(refusal) => return Ok(Outcome::Refused(refusal.into())),
        };
        Ok(Outcome::Ok(match opening {
            Opening::Flat(cp_json, pattern, placed, completions) => {
                let source = Source::File {
                    cp_json,
                    origin: file.origin(),
                };
                self.hold_opened(placed, source, *pattern, completions, limits)
            }
            Opening::Spatial(held, summary, spatial) => {
                let paper = held.placed.adopted();
                let import = self.hold_spatial(held);
                Opened {
                    import,
                    summary,
                    paper,
                    count: ChoiceCount {
                        orders: 1,
                        exact: true,
                    },
                    components: Vec::new(),
                    nodes: 0,
                    others: false,
                    spatial: Some(spatial),
                    held: None,
                }
            }
        }))
    }

    /// Collapse (`implementation-plans/fold-collapse-existing-creases.md`,
    /// `implementation-plans/fold-collapse-new-creases.md`): the held state's
    /// own crease pattern with `named`'s creases changed and its new lines
    /// added, imported after it and its order completed within `limits`,
    /// held as an import is. The paper under `held` holds still, or with
    /// none the paper that keeps the most of the sheet where it was
    /// (`implementation-plans/fold-collapse-hold-still.md`); the answer says
    /// which, and the pieces of paper that move as one. Its picks land
    /// `collapse` steps, which store the lists, the point held and the order
    /// ([`super::collapse`]).
    ///
    /// The engine's own check at each vertex and the import decide whether
    /// it opens. When either refuses, the pattern it derives goes through
    /// Edit's foldability check, and the refusal carries every vertex Edit
    /// marks among those the Collapse touches ([`IoRefusal::Marked`]), so the
    /// tool marks them as Edit would
    /// (`implementation-plans/fold-collapse-foldability-markers.md`, D1,
    /// D2). What Edit marks never refuses a Collapse itself: Edit's
    /// tolerance marks vertices of imported designs that fold flat. A replay
    /// ([`super::collapse`]) runs the engine's own check alone.
    ///
    /// **A crease folded short of flat** (an entry's `angle`,
    /// `implementation-plans/fold-collapse-fold-angles.md`) lands it in 3D,
    /// through Edit's 3D gate, as Import CP lands a pattern with angles:
    /// held with its one order, ‹ 1 of 1 ›, and the answer's `spatial` says
    /// where that came from — the parent's layers kept (`kept`), the same
    /// Collapse folded flat (`carried`, D6), no stacking at all, or Edit's
    /// search within [`SEARCH_3D_BUDGET_MS`] (`searched`). Edit's marks then
    /// include its 3D findings at the vertices a fold short of flat meets
    /// (D9).
    ///
    /// With `keep_order` a flat one lists only the orders that leave the
    /// parent's layers as they are ([`Collapsing::kept_orders`]), and says
    /// whether it has `others`; or all of them, when none does
    /// (`implementation-plans/fold-keep-still-layers.md`).
    pub fn open_collapse(
        &mut self,
        bridge: &Bridge,
        state: u32,
        named: &CollapseNamed,
        limits: &Limits,
        held: Option<[f64; 2]>,
        keep_order: bool,
    ) -> Result<Outcome<Opened>, IoCallError> {
        // A Collapse changes a flat state's own creases (plan D6).
        let parent = match bridge.flat_parent(state, "collapse")? {
            Ok(parent) => parent,
            Err(refusal) => return Ok(Outcome::Refused(refusal)),
        };
        let hold = held.map_or(CollapseHold::MostPaper, CollapseHold::At);
        let opened = (|| -> Result<_, IoRefusal> {
            let derived = derive(parent, named)?;
            let decided = (|| -> Result<_, IoRefusal> {
                let collapsing = Collapsing::from_derived(parent, derived.clone(), hold)?;
                let landing = match collapsing.flat() {
                    Some(pattern) => {
                        let limits = limits.completion();
                        let (completions, others) = if !keep_order {
                            (pattern.complete(&limits)?, false)
                        } else if let Some(kept) = collapsing.kept_orders(parent, &limits) {
                            let others = pattern.has_others(&kept, &limits);
                            (kept, others)
                        } else {
                            (pattern.complete_nearest(parent.into(), &limits)?, false)
                        };
                        CollapseLanding::Flat(Box::new(pattern.clone()), completions, others)
                    }
                    None => {
                        let ordered = collapsing
                            .ordered(parent, &limits.completion(), Some(search_deadline()))
                            .ok_or_else(|| internal("a 3D Collapse has no 3D order"))??;
                        CollapseLanding::Spatial(
                            jump::spatial_order_json(&ordered.state)?,
                            OpenedSpatial {
                                order: ordered.source,
                                others: ordered.others,
                            },
                        )
                    }
                };
                Ok((collapsing, landing))
            })();
            // What Edit marks goes with a refusal alone, so it is read only then.
            decided.map_err(|refusal| refusal.marked(collapse_flat_findings(parent, &derived)))
        })();
        let (collapsing, landing) = match opened {
            Ok(opened) => opened,
            Err(refusal) => return Ok(Outcome::Refused(refusal.into())),
        };
        let held_at = collapsing.held();
        let reported = collapsing.pieces(parent).and_then(|pieces| {
            // With no point held, the parent's root continues: its paper.
            let at = held_at.or_else(|| parent.face_witness(parent.root()))?;
            Some(OpenedHeld {
                at,
                pieces: pieces.pieces,
                piece: pieces.held,
                root: pieces.root,
            })
        });
        let named = collapsing.named();
        let placed = Placed::After(state, None);
        let opened = match landing {
            CollapseLanding::Flat(pattern, completions, others) => {
                let source = Source::Collapse {
                    named: named.clone(),
                    held_at,
                };
                Opened {
                    others,
                    ..self.hold_opened(placed, source, *pattern, completions, limits)
                }
            }
            CollapseLanding::Spatial(order_json, spatial) => {
                let stored = JumpOp::Collapse(Collapse::of(named, held_at, order_json));
                Opened {
                    import: self.hold_spatial(HeldSpatial { placed, stored }),
                    summary: collapsing.imported().summary().clone(),
                    paper: None,
                    count: ChoiceCount {
                        orders: 1,
                        exact: true,
                    },
                    components: Vec::new(),
                    nodes: 0,
                    others: false,
                    spatial: Some(spatial),
                    held: None,
                }
            }
        };
        Ok(Outcome::Ok(Opened {
            held: reported,
            ..opened
        }))
    }

    /// The op that lands the order `choice` picks of a held Collapse, as its
    /// step stores it, landing nothing: the tool previews and commits it as
    /// it does any step. One that lands in 3D has its one order, which no
    /// choice names. Not a Collapse, or a choice that names no order, is the
    /// caller's mistake.
    pub fn collapse_op(
        &self,
        import: u32,
        choice: &[usize],
    ) -> Result<Outcome<Collapse>, IoCallError> {
        if let Some(held) = self.spatial.get(&import) {
            no_choice(import, choice)?;
            return match &held.stored {
                JumpOp::Collapse(collapse) => Ok(Outcome::Ok(collapse.clone())),
                JumpOp::CpJump(_) => Err(no_collapse(import)),
            };
        }
        let stored = self
            .collapse_state(import, choice)?
            .and_then(|state| jump::order_json(&state));
        Ok(match stored {
            Ok(order_json) => Outcome::Ok(self.collapse_op_of(import, order_json)?),
            Err(refusal) => Outcome::Refused(refusal.into()),
        })
    }

    /// The state the order `choice` picks of a held flat Collapse lands, as
    /// its op lands it, or why that order lands nothing: what the Layer
    /// order dialog opens on for it ([`super::collapse_order`]). A 3D one, not
    /// a Collapse, or a choice that names no order, is the caller's mistake.
    pub(super) fn collapse_state(
        &self,
        import: u32,
        choice: &[usize],
    ) -> Result<Result<State, IoRefusal>, IoCallError> {
        let held = self.collapsing(import)?;
        let order = held
            .completions
            .order(choice)
            .ok_or_else(|| IoCallError::invalid(format!("choice {choice:?} names no order")))?;
        Ok(held.pattern.state(order).map_err(IoRefusal::from))
    }

    /// The op that lands a held flat Collapse with the order `order_json`
    /// stores, by witnesses over its paper, as its step stores it: its
    /// stretches, lines and held point, and that order. Nothing lands.
    pub(super) fn collapse_op_of(
        &self,
        import: u32,
        order_json: String,
    ) -> Result<Collapse, IoCallError> {
        let held = self.collapsing(import)?;
        match held
            .source
            .op(&held.pattern, order_json, Viewed::default(), None)
            .1
        {
            JumpOp::Collapse(collapse) => Ok(collapse),
            JumpOp::CpJump(_) => Err(no_collapse(import)),
        }
    }

    /// A held flat Collapse; anything else is the caller's mistake.
    fn collapsing(&self, import: u32) -> Result<&Held, IoCallError> {
        let held = self.flat(import)?;
        match held.source {
            Source::Collapse { .. } => Ok(held),
            Source::File { .. } => Err(no_collapse(import)),
        }
    }

    /// Hold an opened pattern and say what it is: its handle, summary and
    /// ‹ n of m ›.
    fn hold_opened(
        &mut self,
        placed: Placed,
        source: Source,
        pattern: ImportedPattern,
        completions: Completions,
        limits: &Limits,
    ) -> Opened {
        let summary = pattern.summary().clone();
        let count = completions.count();
        let components = completions
            .components()
            .iter()
            .map(|c| ComponentCount {
                pairs: c.pairs.iter().map(|pair| [pair.lo(), pair.hi()]).collect(),
                orders: c.orders.len(),
                truncated: c.truncated,
            })
            .collect();
        let nodes = completions.nodes();
        let paper = placed.adopted();
        let import = self.hold(Held {
            placed,
            source,
            pattern,
            completions,
            limits: *limits,
            session: None,
            layer: None,
            view: Viewed::default(),
        });
        Opened {
            import,
            summary,
            paper,
            count,
            components,
            nodes,
            others: false,
            spatial: None,
            held: None,
        }
    }

    /// Expand a held search and locate the previously displayed local order by
    /// its actual relations, never by a potentially shifted enumeration index.
    /// The order listed first stays first.
    pub fn search(
        &mut self,
        import: u32,
        choice: &[usize],
        limits: &Limits,
    ) -> Result<Outcome<super::wire::Searched>, IoCallError> {
        let held = self.flat_mut(import)?;
        let previous = held
            .completions
            .order(choice)
            .ok_or_else(|| IoCallError::invalid("invalid previous choice"))?;
        let first = held.completions.first();
        let completions = match held.pattern.complete(&limits.completion()) {
            Ok(value) => value,
            Err(error) => return Ok(Outcome::Refused(IoRefusal::from(error).into())),
        };
        let completions = match &first {
            Some(first) => completions.led_by(first),
            None => completions,
        };
        let choice = completions
            .choice_of(&previous)
            .ok_or_else(|| IoCallError::invalid("expanded search lost the previous order"))?;
        let opened = Opened {
            import,
            summary: held.pattern.summary().clone(),
            paper: held.placed.adopted(),
            count: completions.count(),
            nodes: completions.nodes(),
            components: completions
                .components()
                .iter()
                .map(|c| ComponentCount {
                    pairs: c.pairs.iter().map(|pair| [pair.lo(), pair.hi()]).collect(),
                    orders: c.orders.len(),
                    truncated: c.truncated,
                })
                .collect(),
            others: false,
            spatial: None,
            held: None,
        };
        held.completions = completions;
        held.limits = *limits;
        Ok(Outcome::Ok(super::wire::Searched { opened, choice }))
    }

    /// Land the order `choice` picks — one listed order per component, by
    /// index — as a step: the `cp-jump` op that stores it, and the state that
    /// op lands, held like any step's. A target state must still be held.
    pub fn pick(
        &self,
        bridge: &mut Bridge,
        import: u32,
        choice: &[usize],
    ) -> Result<Outcome<Landed>, IoCallError> {
        // A 3D import has its one order: no component to choose in.
        if let Some(held) = self.spatial.get(&import) {
            no_choice(import, choice)?;
            let op = held.stored.applied();
            return land_held_op(bridge, held.placed.clone(), op, held.stored.clone());
        }
        let held = self.flat(import)?;
        let order = held.completions.order(choice).ok_or_else(|| {
            let sizes: Vec<usize> = held
                .completions
                .components()
                .iter()
                .map(|c| c.orders.len())
                .collect();
            IoCallError::invalid(format!(
                "choice {choice:?} names no order: pick one index below each of {sizes:?}"
            ))
        })?;
        let jump = held
            .pattern
            .state(order)
            .map_err(IoRefusal::from)
            .and_then(|state| jump::order_json(&state));
        match jump {
            Ok(order_json) => {
                let (op, stored) =
                    held.source
                        .op(&held.pattern, order_json, held.view, held.placed.up());
                land_held_op(bridge, held.placed.clone(), op, stored)
            }
            Err(refusal) => Ok(Outcome::Refused(refusal.into())),
        }
    }

    /// Show a held import opened onto the Layer order dialog
    /// ([`Imports::layer_opening`]) as the dialog's folded pane showed it at
    /// Apply: turned `turn_deg`, clockwise on screen, from Oriedita's picture
    /// of the side it opened on (the dialog's Rotate, in its opening's `look`
    /// terms); then, when `side` is the other side of the dialog's fold,
    /// turned over side to side (the dialog's Side, whose other side the
    /// dialog draws as that picture mirrored). `None` is the side it opened
    /// on. The import's look reads it back. Every step it lands after this
    /// stores the turn and the turn-over (`CpJump::turn_deg`,
    /// `CpJump::turned_over`), so the imported step is drawn so, with no
    /// rotate or Turn over step after it. The same call again changes
    /// nothing. Answers the look it has now. Not opened onto the dialog, or a
    /// turn that is not a number, is the caller's mistake.
    pub fn turn(
        &mut self,
        import: u32,
        turn_deg: f64,
        side: Option<ViewSide>,
    ) -> Result<ImportedLook, IoCallError> {
        let held = self.flat_mut(import)?;
        if !turn_deg.is_finite() {
            return Err(IoCallError::invalid("the turn must be a number of degrees"));
        }
        let link = held.layer.as_ref().ok_or_else(|| {
            IoCallError::invalid(format!(
                "import {import} is not open in the Layer order dialog: open it first"
            ))
        })?;
        held.view = shown_as(
            &link.faces,
            &mut held.pattern,
            held.view,
            link.opened_over,
            turn_deg,
            side,
        );
        Ok(link.faces.look(&held.pattern))
    }

    /// Open a held import onto the Layer order dialog (row H10): the fold the
    /// dialog analyses — the stored crease pattern as Edit folds it whole —
    /// and the order `choice` picks drawn over its faces, which the dialog
    /// opens on, with how Fold shows the state. The import remembers the
    /// match of its faces with the dialog's until it is opened again or
    /// released, for [`Imports::pick_layer_order`].
    ///
    /// Where a pick can hold another face — a file's import landing on the
    /// flat sheet (`lands_on_the_sheet`) — the fold starts from the face the
    /// import holds (`opened_on_root`), so the dialog holds that face too,
    /// and the opening offers the Hold still pin ([`LayerOpening::held`],
    /// `implementation-plans/hold-still-face.md`, P8 and P9). When the fold
    /// cannot start there, the opening is as after a step: from Edit's first
    /// face, with no pin.
    ///
    /// Refused as `import_layer_unavailable` when Edit's fold of the creases
    /// is refused or traces other faces than the import; the import is then
    /// as it was, and its own chooser still works.
    pub fn layer_opening(
        &mut self,
        import: u32,
        choice: &[usize],
    ) -> Result<Outcome<LayerOpening>, IoCallError> {
        let held = self.flat_mut(import)?;
        let order = held
            .completions
            .order(choice)
            .ok_or_else(|| IoCallError::invalid(format!("choice {choice:?} names no order")))?;
        held.layer = None;
        // A Collapse keeps its parent's flat creases, which Edit folds into
        // other faces than the pattern's: its order is chosen in its own
        // ‹ n of m ›, or in the dialog opened as Adjust order opens a state
        // (`super::collapse_order`), and its step never turns.
        let Source::File { cp_json, .. } = &held.source else {
            return Ok(Outcome::Refused(
                IoRefusal::LayerUnavailable { reason: "collapse" }.into(),
            ));
        };
        let opened = (|| -> Result<_, &'static str> {
            let first = edit_fold_source(cp_json)?;
            let on_root = lands_on_the_sheet(&held.pattern)
                .then(|| opened_on_root(&first, &held.pattern))
                .flatten();
            let holds = on_root.is_some();
            let (source, layer, faces) = match on_root {
                Some(opened) => opened,
                None => {
                    let layer =
                        LayerSource::from_oriedita(&first).map_err(|refusal| refusal.code())?;
                    let faces =
                        ImportedFaces::of(&layer, &held.pattern).map_err(|_| "faces_differ")?;
                    (first, layer, faces)
                }
            };
            let relations = faces.oriedita_relations(&layer, &held.pattern, &order);
            let shown = folded_paper_scene_with_order(
                layer.render_inputs(),
                &relations,
                &source.aux_segments,
                &FoldedFigureModel::default(),
            )
            .map_err(|error| EngineError::from(error).code)?
            .ok_or("no_subfaces")?;
            let look = faces.look(&held.pattern);
            // Every face of the flat sheet lands where the sheet has it, so a
            // face held anew is seen as this one is, but for the dialog's Side
            // and Rotate.
            let rest = held.view.undone(look);
            let hold = holds.then(|| LayerHold {
                spot: held.pattern.held().map(|at| held.pattern.to_input(at)),
                rest_turn_deg: rest.turn_deg,
                rest_side: rest.side,
            });
            Ok((source, faces, shown, look, hold))
        })();
        Ok(match opened {
            Ok((source, faces, shown, look, hold)) => {
                held.layer = Some(LayerLink {
                    digest: source.digest.clone(),
                    faces,
                    opened_over: held.view.turned_over,
                });
                Outcome::Ok(LayerOpening {
                    source,
                    shown,
                    look,
                    held: hold,
                })
            }
            Err(reason) => Outcome::Refused(IoRefusal::LayerUnavailable { reason }.into()),
        })
    }

    /// Land the order the Layer order dialog's Apply chose (row H10):
    /// `relations`, flat `[upper, lower, …]` over the faces of the source
    /// [`Imports::layer_opening`] gave, whose digest is `digest`, in
    /// Oriedita's convention. They become the import's seeds, every pair as
    /// the dialog chose it, and with the letters they must decide every pair
    /// (`import_order_open` otherwise), within the limits the import was
    /// opened with; the step then lands as a pick's does, a `cp-jump` of the
    /// stored crease pattern and that order.
    ///
    /// With `moved`, the dialog's Hold still pin moved the face held
    /// (`implementation-plans/hold-still-face.md`, P10): the import is made
    /// again after the flat sheet holding the face under the pin's spot,
    /// which must be the face the dialog held, and shown from the dialog's
    /// side and turn in that face's terms (`rehold`); the relations seed it
    /// as they came, read from the opening's starting face, and the step
    /// keeps the spot (`CpJump::held_at`), the turn-over and the turn. Only
    /// an import whose opening could offer the pin takes it. A refusal, or a
    /// mistake, leaves the import as it was: its view, its match and its
    /// chooser.
    pub fn pick_layer_order(
        &self,
        bridge: &mut Bridge,
        import: u32,
        digest: &str,
        relations: &[u32],
        moved: Option<HeldMove>,
    ) -> Result<Outcome<Landed>, IoCallError> {
        let held = self.flat(import)?;
        let link = held.layer.as_ref().ok_or_else(|| {
            IoCallError::invalid(format!(
                "import {import} is not open in the Layer order dialog: open it first"
            ))
        })?;
        if link.digest != digest {
            return Err(IoCallError::invalid(format!(
                "the relations are over faces {digest}, not the {} this import opened on",
                link.digest
            )));
        }
        if !relations.len().is_multiple_of(2) {
            return Err(IoCallError::invalid(
                "relations must be [upper, lower] pairs",
            ));
        }
        let pairs: Vec<[usize; 2]> = relations
            .chunks_exact(2)
            .map(|pair| [pair[0] as usize, pair[1] as usize])
            .collect();
        let mapped = link.faces.to_imported(&pairs).ok_or_else(|| {
            IoCallError::invalid("a relation names a face the dialog's fold does not have")
        })?;
        let (pattern, view) = match moved {
            None => (Cow::Borrowed(&held.pattern), held.view),
            Some(moved) => match rehold(held, link, moved)? {
                Ok(Reheld { pattern, view }) => (Cow::Owned(pattern), view),
                Err(refusal) => return Ok(Outcome::Refused(refusal.into())),
            },
        };
        // The relations are read from the face the opening's fold starts
        // from, whichever face the pattern holds: its seeds say so.
        let jump = pattern
            .oriedita_face_seeds(link.faces.start(), &mapped)
            // Within what the import was opened with (or its last search), as its own picks are.
            .and_then(|seeds| pattern.decided_by(&seeds, &held.limits.completion()))
            .map_err(IoRefusal::from)
            .and_then(|state| jump::order_json(&state));
        match jump {
            Ok(order_json) => {
                let (op, stored) = held.source.op(&pattern, order_json, view, held.placed.up());
                land_held_op(bridge, held.placed.clone(), op, stored)
            }
            Err(refusal) => Ok(Outcome::Refused(refusal.into())),
        }
    }

    /// Open a checking session on a held import (the Layer order dialog):
    /// propagate its letters, find what they force and a first order, which
    /// becomes the order shown. A session already open is replaced.
    pub fn open_session(
        &mut self,
        import: u32,
        limits: &Limits,
    ) -> Result<Outcome<SessionOpened>, IoCallError> {
        let held = self.flat_mut(import)?;
        let session = match held.pattern.session(&limits.completion()) {
            Ok(session) => session,
            Err(refusal) => return Ok(Outcome::Refused(IoRefusal::from(refusal).into())),
        };
        let opened = SessionOpened {
            import,
            forced: session.forced_pairs().len(),
            nodes: session.nodes(),
        };
        held.session = Some(Checking {
            shown: session.first_order(),
            session,
        });
        Ok(Outcome::Ok(opened))
    }

    /// Whether the letters and `pairs` (each `[upper, lower]`) leave an
    /// order. The search prefers the order shown, and a fit becomes it.
    pub fn check(
        &mut self,
        import: u32,
        pairs: &[[FaceId; 2]],
        limits: &CheckWireLimits,
    ) -> Result<Checked, IoCallError> {
        let held = self.flat_mut(import)?;
        let Some(checking) = held.session.as_mut() else {
            return Err(IoCallError::invalid(format!(
                "import {import} has no session: open one first"
            )));
        };
        let fixed: Vec<FixedPair> = pairs
            .iter()
            .map(|&[upper, lower]| FixedPair {
                upper,
                lower,
                kind: FixedKind::Seed,
            })
            .collect();
        let check = checking
            .session
            .check(&fixed, Some(&checking.shown), &limits.check());
        Ok(match check {
            Ok(Check::Fits {
                order,
                forced,
                nodes,
                stage,
            }) => {
                let changed = order
                    .pairs()
                    .filter(|(pair, lo_above)| {
                        checking.shown.above(pair.lo(), pair.hi()) != *lo_above
                    })
                    .count();
                checking.shown = order;
                Checked::Fits {
                    nodes,
                    stage,
                    changed,
                    forced: forced.len(),
                }
            }
            Ok(Check::Forced { pair, traced }) => Checked::Forced { pair, traced },
            Ok(Check::Conflict {
                family,
                faces,
                traced,
            }) => Checked::Conflict {
                family,
                faces,
                traced,
            },
            Ok(Check::NoOrder {
                faces,
                traced,
                nodes,
            }) => Checked::NoOrder {
                faces,
                traced,
                nodes,
            },
            Ok(Check::Undecided { limit, nodes }) => Checked::Undecided { limit, nodes },
            Err(CompletionRefusal::FixedContradictory { pair }) => Checked::Contradictory {
                pair: [pair.lo(), pair.hi()],
            },
            Err(refusal) => return Err(IoCallError::invalid(refusal.to_string())),
        })
    }

    /// Let an import go; whether it was held.
    pub fn release(&mut self, import: u32) -> bool {
        self.held.remove(&import).is_some() || self.spatial.remove(&import).is_some()
    }

    /// Let every import go.
    pub fn clear(&mut self) {
        self.held.clear();
        self.spatial.clear();
    }

    /// How many imports are held.
    pub fn len(&self) -> usize {
        self.held.len() + self.spatial.len()
    }

    pub fn is_empty(&self) -> bool {
        self.held.is_empty() && self.spatial.is_empty()
    }

    /// A held import with orders to choose in: a 3D one, which has its one
    /// order, is the caller's mistake here.
    fn flat(&self, import: u32) -> Result<&Held, IoCallError> {
        if self.spatial.contains_key(&import) {
            return Err(lands_in_3d(import));
        }
        self.held
            .get(&import)
            .ok_or(IoCallError::UnknownImport(import))
    }

    /// [`Imports::flat`], to change.
    fn flat_mut(&mut self, import: u32) -> Result<&mut Held, IoCallError> {
        if self.spatial.contains_key(&import) {
            return Err(lands_in_3d(import));
        }
        self.held
            .get_mut(&import)
            .ok_or(IoCallError::UnknownImport(import))
    }

    fn hold(&mut self, held: Held) -> u32 {
        let handle = self.next_handle();
        self.held.insert(handle, held);
        handle
    }

    fn hold_spatial(&mut self, held: HeldSpatial) -> u32 {
        let handle = self.next_handle();
        self.spatial.insert(handle, held);
        handle
    }

    fn next_handle(&mut self) -> u32 {
        // As `Bridge`'s handles: wrapping skips 0 and every handle held.
        loop {
            self.last = self.last.wrapping_add(1);
            if self.last != 0
                && !self.held.contains_key(&self.last)
                && !self.spatial.contains_key(&self.last)
            {
                break;
            }
        }
        self.last
    }
}

fn lands_in_3d(import: u32) -> IoCallError {
    IoCallError::invalid(format!(
        "import {import} lands in 3D with its one order: only a pick, a Collapse's op or a release takes it"
    ))
}

/// An import asked for as a Collapse that is a file's.
fn no_collapse(import: u32) -> IoCallError {
    IoCallError::invalid(format!("import {import} is no Collapse"))
}

/// A choice of an import that lands in 3D, which has its one order: none.
fn no_choice(import: u32, choice: &[usize]) -> Result<(), IoCallError> {
    if choice.is_empty() {
        Ok(())
    } else {
        Err(IoCallError::invalid(format!(
            "import {import} lands in 3D with one order: pick it with no choice, not {choice:?}"
        )))
    }
}

/// A Collapse opened, before it is held: flat with its orders completed and
/// whether it has others ([`Opened::others`]), or in 3D with its one order,
/// as its step stores it, and where that came from.
enum CollapseLanding {
    Flat(Box<ImportedPattern>, Completions, bool),
    Spatial(String, OpenedSpatial),
}

/// "Import starting sheet": the sheet the border of the crease pattern in
/// `bytes` outlines, for a sequence to start from — read as an import reads
/// it (the stored text, read back), but only its border: a pattern that does
/// not fold flat, or has too many faces, still gives its sheet. Refused with
/// the import's own codes for a file or a border that does not read, and the
/// sheet's (`sheet_not_convex`, …) for an outline the engine does not fold.
pub fn starting_sheet(file: CpFile, bytes: &[u8]) -> Outcome<SheetFound> {
    let found = (|| -> Result<_, IoRefusal> {
        let input = input_of_cp_json(&cp_json(&load(file.format, bytes)?)?)?;
        Ok(oristudio_fold::starting_sheet(&input)?)
    })();
    match found {
        Ok(Ok(sheet)) => Outcome::Ok(SheetFound { sheet }),
        Ok(Err(refusal)) => Outcome::Refused(refusal.into()),
        Err(refusal) => Outcome::Refused(refusal.into()),
    }
}

/// The pattern imported after `parent`, flat, and where it landed: for a
/// caller that makes flat states only, which refuses a pattern that folds
/// in 3D (`import_folds_in_3d`).
pub(crate) fn import(
    input: &CreasePatternInput,
    parent: Parent<'_>,
) -> Result<(ImportedPattern, Placed), IoRefusal> {
    match import_any(input, parent)? {
        (Imported::Flat(pattern), placed) => Ok((*pattern, placed)),
        (Imported::Spatial(_), _) => Err(IoRefusal::Import(ImportRefusal::FoldsIn3d)),
    }
}

/// The pattern imported after `parent`, flat or in 3D, and where it landed.
pub(crate) fn import_any(
    input: &CreasePatternInput,
    parent: Parent<'_>,
) -> Result<(Imported, Placed), IoRefusal> {
    match parent {
        Parent::After(handle, StateRef::Flat(state), _, held) => {
            let pattern = Imported::new(input, holding(input, state, held))?;
            Ok((pattern, Placed::After(handle, None)))
        }
        // After a 3D state its root keeps its place and its plane becomes
        // the table, by `up` when it lies off it (plan D5, D6). No held spot
        // is read: a 3D state is never the flat sheet a sequence starts from.
        Parent::After(handle, StateRef::Spatial(state), up, _) => {
            let target = ImportTarget::AfterSpatial {
                state,
                up: up.map(Into::into),
            };
            let pattern = Imported::new(input, target)?;
            Ok((pattern, Placed::After(handle, up)))
        }
        Parent::Empty(start, held) => {
            // The sheet the sequence adopts, then the import after the flat
            // sheet of it (see the module docs).
            let found = Imported::new(input, ImportTarget::Empty { start })?;
            let shape = &found.summary().shape;
            let paper = AdoptedPaper::of(shape)
                .ok_or_else(|| internal("an import adopted a regular polygon by its sides"))?;
            let flat = Sheet::new(shape)
                .and_then(|sheet| State::flat(sheet, start))
                .map_err(|refusal| internal(&refusal.to_string()))?;
            let pattern = Imported::new(input, holding(input, &flat, held))?;
            Ok((pattern, Placed::Sheet { paper, start }))
        }
    }
}

/// The engine's target for an import after `state` holding the spot `held`
/// names, if it names one on the paper ([`held_in_input`]) and `state` is
/// the flat sheet a sequence starts from (step 0). Edit's spot is for the
/// first step ([`Target`]): after a fold the model continues from it, as
/// every import after a step does
/// (`implementation-plans/fold-collapse-hold-still.md`, D5). A step stores
/// the point it held, and its replays hold it wherever the step lands
/// ([`super::jump::land_after`]).
fn holding<'a>(
    input: &CreasePatternInput,
    state: &'a State,
    held: Option<[f64; 2]>,
) -> ImportTarget<'a> {
    let first_step = state.step() == 0;
    match held
        .filter(|_| first_step)
        .and_then(|held| held_in_input(input, held))
    {
        Some(at) => ImportTarget::Holding {
            after: state,
            held: HeldPoint::Input(at),
        },
        None => ImportTarget::After(state),
    }
}

/// A held spot as the wire names it (`Target`'s `held`) — fractions of the
/// bounding box of the pattern's border, x from its least x and y from its
/// least y — as a point in the input's own coordinates. The caller measures
/// it on the pattern as it drew it, and the kernel's FOLD reader has since
/// moved and scaled that pattern into its own frame (`oristudio_cp::io::fold`):
/// the box moved and scaled with it, so the fractions still name the same
/// spot. None for a fraction that is no number, or a pattern with no border.
fn held_in_input(input: &CreasePatternInput, held: [f64; 2]) -> Option<[f64; 2]> {
    if !held.iter().all(|fraction| fraction.is_finite()) {
        return None;
    }
    let border: Vec<[f64; 2]> = input
        .segments
        .iter()
        .filter(|segment| segment.kind == ImportKind::Border)
        .flat_map(|segment| [segment.from, segment.to])
        .collect();
    if border.is_empty() {
        return None;
    }
    let [x0, y0, x1, y1] = convex::bounding_box(&border);
    let at = [x0 + held[0] * (x1 - x0), y0 + held[1] * (y1 - y0)];
    at.iter().all(|c| c.is_finite()).then_some(at)
}

/// A stored crease pattern as Edit folds it whole: every folding line of it,
/// from Edit's first face, through the CP kernel's own reading of a selection
/// (`CpSession::fold_source_of_selection`), so the Layer order dialog
/// analyses exactly what Edit would fold. Refused with the kernel's code.
pub(crate) fn edit_fold_source(cp_json: &str) -> Result<FoldSource, &'static str> {
    let model = model_of_cp_json(cp_json).map_err(|refusal| refusal.code())?;
    let lines: Vec<usize> = (1..=model.line_segments.len()).collect();
    let mut kernel = CpSession::new();
    let document = kernel.load_document(CreasePatternDocument {
        crease_pattern: model,
        ..CreasePatternDocument::default()
    });
    kernel
        .fold_source_of_selection(document, &lines, EDIT_STARTING_FACE)
        .map_err(|error| error.code)
}

/// The face the Layer order dialog's analysis of a crease pattern is first
/// folded from: the frame its relations are read in (`ImportedFaces::start`,
/// Oriedita's "upper is nearer a viewer of the starting face's front") and
/// its picture drawn in. An import on the flat sheet is then started from the
/// face it holds instead ([`opened_on_root`]), so the dialog holds that face
/// too; after a step, and for Adjust order, it stays this face, and the
/// dialog shows the state as Fold does all the same: its look
/// (`ImportedFaces::look`) turns and flips this face's picture into Fold's.
const EDIT_STARTING_FACE: i32 = 1;

/// Whether `pattern` lands on the flat sheet a sequence starts from — an
/// empty sequence's import, or one after its sheet's state — where a spot
/// chooses the face that holds still (`ImportTarget::Holding`). The flat
/// sheet is the only state of step 0, so an import after it is step 1; after
/// any other state its model continues from that state's.
fn lands_on_the_sheet(pattern: &ImportedPattern) -> bool {
    pattern.unordered().parts().step == 1
}

/// `first`, the dialog's fold of an import's creases from Edit's first face,
/// started instead from the face the import holds still, its root
/// (`implementation-plans/hold-still-face.md`, P9): from the CP kernel's face
/// under the root's witness, with that fold's digest (the digest hashes the
/// face a fold starts from), analysed, and matched with the import's faces,
/// the match starting at the root. So the dialog's held face is the face the
/// import holds, and every face of the flat sheet is seen alike from it. None
/// when the kernel cannot start the fold there or the match starts elsewhere.
fn opened_on_root(
    first: &FoldSource,
    pattern: &ImportedPattern,
) -> Option<(FoldSource, LayerSource, ImportedFaces)> {
    let unordered = pattern.unordered();
    let root = unordered.parts().root;
    // The centroid of a convex face: inside it, on no crease.
    let [x, y] = pattern.to_input(unordered.face_witness(root)?);
    let rehold = rehold_from_segments(
        &first.segments,
        first.starting_face_id,
        &first.digest,
        Some(Point::new(x, y)),
    )
    .ok()??;
    let source = FoldSource {
        starting_face_id: rehold.held.starting_face_id,
        digest: rehold.digest.to_string(),
        ..first.clone()
    };
    let layer = LayerSource::from_oriedita(&source).ok()?;
    let faces = ImportedFaces::of(&layer, pattern).ok()?;
    (faces.start() == root).then_some((source, layer, faces))
}

/// An import made again for a held pick ([`rehold`]): the pattern its order
/// is seeded on and its step lands, and how the step's view is turned.
struct Reheld {
    pattern: ImportedPattern,
    /// From the target's view, as the step stores it.
    view: Viewed,
}

/// `held` imported again after the flat sheet, holding the face under the
/// spot the Layer order dialog's pin moved to
/// (`implementation-plans/hold-still-face.md`, P10), and shown as the dialog
/// showed it, its turn and side in that face's terms
/// ([`ImportedFaces::held_by`]): the pattern is the import's own, face for
/// face (its faces are numbered by the same arrangement), with another root.
/// Nothing of `held` changes.
///
/// Thrown, as the caller's mistake: an import whose opening offers no pin (a
/// Collapse, or one after a step), a spot or a turn that is no number, a
/// face the dialog's fold does not have, or a spot off the paper. Refused as
/// `faces_differ` when the face under the spot is not the face the dialog
/// held, the one it previewed.
fn rehold(
    held: &Held,
    link: &LayerLink,
    moved: HeldMove,
) -> Result<Result<Reheld, IoRefusal>, IoCallError> {
    let Source::File { cp_json, .. } = &held.source else {
        return Err(IoCallError::invalid(
            "a Collapse's opening offers no pin: it holds its parent's face",
        ));
    };
    if !lands_on_the_sheet(&held.pattern) {
        return Err(IoCallError::invalid(
            "the import lands after a step, whose model it continues: its opening offers no pin",
        ));
    }
    if !(moved.spot.iter().all(|c| c.is_finite()) && moved.turn_deg.is_finite()) {
        return Err(IoCallError::invalid(
            "the held spot and the turn must be numbers",
        ));
    }
    // The face the dialog held, as the import numbers its faces.
    let face = moved
        .starting_face_id
        .checked_sub(1)
        .and_then(|face| link.faces.imported_face(FaceId(face)))
        .ok_or_else(|| {
            IoCallError::invalid("the face held must be a face of the dialog's fold, from 1")
        })?;
    // The view an import keeps from the sheet: turned over for a sequence
    // started from the back, before the dialog's Side turned it over.
    let start = if held.pattern.unordered().parts().view.flipped != held.view.turned_over {
        StartSide::Back
    } else {
        StartSide::Front
    };
    let made = (|| -> Result<ImportedPattern, IoRefusal> {
        let input = input_of_cp_json(cp_json)?;
        let flat = State::flat(held.pattern.sheet().clone(), start)
            .map_err(|refusal| internal(&refusal.to_string()))?;
        let target = ImportTarget::Holding {
            after: &flat,
            held: HeldPoint::Input(moved.spot),
        };
        ImportedPattern::new(&input, target).map_err(IoRefusal::from)
    })();
    let mut pattern = match made {
        Ok(pattern) => pattern,
        Err(refusal) => return Ok(Err(refusal)),
    };
    if pattern.held().is_none() {
        return Err(IoCallError::invalid(format!(
            "the held spot {:?} is not on the paper",
            moved.spot
        )));
    }
    let root = pattern.unordered().parts().root;
    let Some(faces) = link.faces.held_by(root).filter(|_| root == face) else {
        return Ok(Err(IoRefusal::LayerUnavailable {
            reason: "faces_differ",
        }));
    };
    // Made from the target's view, which shows the rest side the turn is read from.
    let view = shown_as(
        &faces,
        &mut pattern,
        Viewed::default(),
        false,
        moved.turn_deg,
        moved.side.map(ViewSide::from),
    );
    Ok(Ok(Reheld { pattern, view }))
}

/// A turn as a step stores it (`CpJump::turn_deg`): the shorter way round,
/// to a millionth of a degree, so a turn of whole steps stores whole degrees.
fn stored_turn(degrees: f64) -> f64 {
    shorter_turn((degrees * 1e6).round() / 1e6)
}

/// A turn in degrees, the shorter way round: in (−180, 180], with a hair
/// either side of none as none.
fn shorter_turn(degrees: f64) -> f64 {
    let wrapped = degrees.rem_euclid(360.0);
    let shorter = if wrapped > 180.0 {
        wrapped - 360.0
    } else {
        wrapped
    };
    if shorter.abs() < 1e-9 { 0.0 } else { shorter }
}

/// An angle in degrees in [0, 360), as a look reads one, with a hair either
/// side of a whole turn as none.
fn wrap_turn(degrees: f64) -> f64 {
    let wrapped = degrees.rem_euclid(360.0);
    if wrapped < 1e-9 || 360.0 - wrapped < 1e-9 {
        0.0
    } else {
        wrapped
    }
}

fn internal(message: &str) -> IoRefusal {
    IoRefusal::Import(ImportRefusal::Internal {
        message: message.to_string(),
    })
}

/// Land `jump` where its import was made, through `Bridge::apply` — the
/// replay's own path — and return it with the state.
pub(crate) fn land_op(
    bridge: &mut Bridge,
    placed: Placed,
    jump: CpJump,
) -> Result<Outcome<Landed>, IoCallError> {
    let op = Op::CpJump(jump.clone());
    land_held_op(bridge, placed, op, JumpOp::CpJump(jump))
}

/// Land `op` where its pattern was made, through `Bridge::apply`, and return
/// it with the state as `stored`, the step's own spelling of it.
fn land_held_op(
    bridge: &mut Bridge,
    placed: Placed,
    op: Op,
    stored: JumpOp,
) -> Result<Outcome<Landed>, IoCallError> {
    let (parent, sheet) = match placed {
        Placed::After(state, _) => (state, None),
        Placed::Sheet { ref paper, start } => {
            let made = bridge.sheet(&Paper {
                shape: paper.paper_shape(),
                start_side: start,
            });
            match made {
                Outcome::Ok(made) => (made.state, Some(made.state)),
                Outcome::Refused(refusal) => return Ok(Outcome::Refused(refusal)),
            }
        }
    };
    let applied = bridge.apply(parent, &op, &Choices::default());
    if let Some(sheet) = sheet {
        bridge.release(sheet);
    }
    Ok(match applied? {
        Outcome::Ok(applied) => Outcome::Ok(Landed {
            state: applied.state,
            summary: applied.summary,
            op: stored,
            rebase: applied.rebase,
        }),
        Outcome::Refused(refusal) => Outcome::Refused(refusal),
    })
}

#[cfg(test)]
mod tests {
    use oristudio_fold::{ImportSegment, ImportSpace};

    use super::*;

    /// A 4 × 2 border from (10, −20), and a crease beyond it that no border
    /// box takes in.
    fn input() -> CreasePatternInput {
        let corners = [[10.0, -20.0], [14.0, -20.0], [14.0, -18.0], [10.0, -18.0]];
        let mut segments: Vec<ImportSegment> = (0..4)
            .map(|i| ImportSegment {
                from: corners[i],
                to: corners[(i + 1) % 4],
                kind: ImportKind::Border,
            })
            .collect();
        segments.push(ImportSegment {
            from: [0.0, 0.0],
            to: [100.0, 100.0],
            kind: ImportKind::Valley,
        });
        CreasePatternInput {
            space: ImportSpace::Model,
            segments,
        }
    }

    #[test]
    fn a_held_spot_is_measured_on_the_border_box_in_the_inputs_own_coordinates() {
        let input = input();
        assert_eq!(held_in_input(&input, [0.0, 0.0]), Some([10.0, -20.0]));
        assert_eq!(held_in_input(&input, [0.25, 0.5]), Some([11.0, -19.0]));
        assert_eq!(held_in_input(&input, [1.0, 1.0]), Some([14.0, -18.0]));
        // Off the box is off the paper, for the engine to hold the middle.
        assert_eq!(held_in_input(&input, [2.0, 0.5]), Some([18.0, -19.0]));
        // No number, or no border to measure on: no spot.
        assert_eq!(held_in_input(&input, [f64::NAN, 0.5]), None);
        assert_eq!(held_in_input(&input, [0.5, f64::INFINITY]), None);
        let borderless = CreasePatternInput {
            space: ImportSpace::Model,
            segments: input
                .segments
                .into_iter()
                .filter(|segment| segment.kind != ImportKind::Border)
                .collect(),
        };
        assert_eq!(held_in_input(&borderless, [0.5, 0.5]), None);
    }
}
