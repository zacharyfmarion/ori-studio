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
//! **A pattern with creases folded short of flat lands in 3D**
//! (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with fold
//! angles): its order is found as it opens — the one the file carries, the
//! only one, or the first Edit's own search finds within
//! [`SEARCH_3D_BUDGET_MS`] that the 3D state's gate accepts — so it is held
//! with that one order, ‹ 1 of 1 ›, and its pick lands a `spatial` jump. The
//! search runs in the engine's worker, never on the page.

use std::collections::HashMap;

use oristudio_cp::CreasePatternDocument;
use oristudio_cp::folding::{FoldedFigureModel, folded_paper_scene_with_order};
use oristudio_cp::folding3d::Fold3dGivenOrder;
use oristudio_cp::session::{CpSession, EngineError, FoldSource};
use oristudio_fold::complete::{Completions, Deadline};
use oristudio_fold::reversal::StateRef;
use oristudio_fold::steer::{ImportedFaces, ImportedLook, LayerSource};
use oristudio_fold::{
    Check, ChoiceCount, CollapseCrease, Collapsing, CompletionRefusal, CompletionSession,
    CreasePatternInput, FaceId, FixedKind, FixedPair, ImportRefusal, ImportTarget, Imported,
    ImportedPattern, Sheet, StartSide, State,
};
use oristudio_layer_order::LayerOrder;

use super::jump;
use super::kernel::{carried_orders, cp_json, input_of_cp_json, load, model_of_cp_json};
use super::wire::{
    AdoptedPaper, CheckWireLimits, Checked, Collapse, ComponentCount, CpFile, CpJump, CpOrigin,
    IoCallError, IoRefusal, JumpOp, Landed, LayerOpening, Limits, Opened, OpenedSpatial,
    SessionOpened, SheetFound, Target,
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

/// Every opened import the caller still holds. Handles start at 1 and are
/// never reused while this store lives.
#[derive(Debug, Default)]
pub struct Imports {
    held: HashMap<u32, Held>,
    /// Imports that land in 3D, under handles from the same count.
    spatial: HashMap<u32, HeldSpatial>,
    last: u32,
}

/// An opened import that lands in 3D: its one order, found as it opened, as
/// the `cp-jump` it lands stores it.
#[derive(Debug)]
struct HeldSpatial {
    placed: Placed,
    cp_json: String,
    origin: CpOrigin,
    order_json: String,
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
    /// How far [`Imports::turn`] has turned the import's view, degrees
    /// clockwise on screen from the target's, in (−180, 180]: what every
    /// step it lands stores (`CpJump::turn_deg`).
    turn_deg: f64,
}

/// Where a held pattern came from, which is what its step stores: a crease
/// pattern file's text (a `cp-jump`), or the stretches a Collapse changed in
/// its parent's own pattern (a `collapse`, [`super::collapse`]).
#[derive(Debug)]
enum Source {
    File { cp_json: String, origin: CpOrigin },
    Collapse { creases: Vec<CollapseCrease> },
}

impl Source {
    /// The op that lands the pattern with `order_json`, as the step stores
    /// it, and as `Bridge::apply` takes it: after a 3D state, with the `up`
    /// its root lands by (plan D5).
    fn op(&self, order_json: String, turn_deg: f64, up: Option<PaperSide>) -> (Op, JumpOp) {
        match self {
            Source::File { cp_json, origin } => {
                let jump = CpJump {
                    cp_json: cp_json.clone(),
                    order_json,
                    origin: *origin,
                    turn_deg,
                    up,
                    spatial: false,
                };
                (Op::CpJump(jump.clone()), JumpOp::CpJump(jump))
            }
            Source::Collapse { creases } => {
                let collapse = Collapse {
                    creases: creases.clone(),
                    order_json,
                };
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
}

/// A held import's checking session and the order it shows.
#[derive(Debug)]
struct Checking {
    session: CompletionSession,
    shown: LayerOrder,
}

/// A target whose state, if it names one, is held: flat or 3D, with the
/// `up` an import after a 3D state lands its root by (plan D5, D6).
#[derive(Debug, Clone, Copy)]
pub(crate) enum Parent<'a> {
    After(u32, StateRef<'a>, Option<PaperSide>),
    Empty(StartSide),
}

impl Parent<'_> {
    /// `target` with its state looked up: a handle not held is the caller's
    /// mistake, whatever the file holds.
    pub(crate) fn of(bridge: &Bridge, target: Target) -> Result<Parent<'_>, IoCallError> {
        Ok(match target {
            Target::After { state, up } => Parent::After(state, bridge.state(state)?, up),
            Target::Empty { start_side } => Parent::Empty(start_side),
        })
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
    /// Edit's search, within [`SEARCH_3D_BUDGET_MS`]. A flat pattern reads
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
            Ok(match imported {
                Imported::Flat(pattern) => {
                    let completions = pattern.complete(&limits.completion())?;
                    Opening::Flat(cp_json, pattern, placed, completions)
                }
                Imported::Spatial(pattern) => {
                    let carried = carried_orders(file.format, bytes, given);
                    let deadline = Deadline {
                        now_ms: crate::ops_crimp_tuck::clock::now_ms,
                        at_ms: crate::ops_crimp_tuck::clock::now_ms() + SEARCH_3D_BUDGET_MS,
                    };
                    let ordered = pattern.ordered(&carried, Some(deadline))?;
                    let order_json = jump::spatial_order_json(&ordered.state)?;
                    let summary = pattern.summary().clone();
                    Opening::Spatial(
                        HeldSpatial {
                            placed,
                            cp_json,
                            origin: file.origin(),
                            order_json,
                        },
                        summary,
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
                    spatial: Some(spatial),
                }
            }
        }))
    }

    /// Collapse (`implementation-plans/fold-collapse-existing-creases.md`):
    /// the held state's own crease pattern with `creases` changed, imported
    /// after it and its order completed within `limits`, held as an import
    /// is. Its picks land `collapse` steps, which store the stretches and the
    /// order and nothing else ([`super::collapse`]).
    pub fn open_collapse(
        &mut self,
        bridge: &Bridge,
        state: u32,
        creases: &[CollapseCrease],
        limits: &Limits,
    ) -> Result<Outcome<Opened>, IoCallError> {
        // A Collapse changes a flat state's own creases (plan D6).
        let parent = match bridge.flat_parent(state, "collapse")? {
            Ok(parent) => parent,
            Err(refusal) => return Ok(Outcome::Refused(refusal)),
        };
        let opened = (|| -> Result<_, IoRefusal> {
            let collapsing = Collapsing::new(parent, creases)?;
            let completions = collapsing.pattern().complete(&limits.completion())?;
            Ok((collapsing, completions))
        })();
        let (collapsing, completions) = match opened {
            Ok(opened) => opened,
            Err(refusal) => return Ok(Outcome::Refused(refusal.into())),
        };
        let source = Source::Collapse {
            creases: collapsing.creases().to_vec(),
        };
        Ok(Outcome::Ok(self.hold_opened(
            Placed::After(state, None),
            source,
            collapsing.pattern().clone(),
            completions,
            limits,
        )))
    }

    /// The op that lands the order `choice` picks of a held Collapse, as its
    /// step stores it, landing nothing: the tool previews and commits it as
    /// it does any step. Not a Collapse, or a choice that names no order, is
    /// the caller's mistake.
    pub fn collapse_op(
        &self,
        import: u32,
        choice: &[usize],
    ) -> Result<Outcome<Collapse>, IoCallError> {
        let held = self.flat(import)?;
        if !matches!(held.source, Source::Collapse { .. }) {
            return Err(IoCallError::invalid(format!(
                "import {import} is no Collapse"
            )));
        }
        let order = held
            .completions
            .order(choice)
            .ok_or_else(|| IoCallError::invalid(format!("choice {choice:?} names no order")))?;
        let stored = held
            .pattern
            .state(order)
            .map_err(IoRefusal::from)
            .and_then(|state| jump::order_json(&state));
        Ok(match stored {
            Ok(order_json) => match held.source.op(order_json, 0.0, None).1 {
                JumpOp::Collapse(collapse) => Outcome::Ok(collapse),
                JumpOp::CpJump(_) => {
                    return Err(IoCallError::invalid(format!(
                        "import {import} is no Collapse"
                    )));
                }
            },
            Err(refusal) => Outcome::Refused(refusal.into()),
        })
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
            turn_deg: 0.0,
        });
        Opened {
            import,
            summary,
            paper,
            count,
            components,
            nodes,
            spatial: None,
        }
    }

    /// Expand a held search and locate the previously displayed local order by
    /// its actual relations, never by a potentially shifted enumeration index.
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
        let completions = match held.pattern.complete(&limits.completion()) {
            Ok(value) => value,
            Err(error) => return Ok(Outcome::Refused(IoRefusal::from(error).into())),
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
            spatial: None,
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
            if !choice.is_empty() {
                return Err(IoCallError::invalid(format!(
                    "import {import} lands in 3D with one order: pick it with no choice, not {choice:?}"
                )));
            }
            let jump = CpJump {
                cp_json: held.cp_json.clone(),
                order_json: held.order_json.clone(),
                origin: held.origin,
                turn_deg: 0.0,
                up: held.placed.up(),
                spatial: true,
            };
            return land_op(bridge, held.placed.clone(), jump);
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
                let (op, stored) = held.source.op(order_json, held.turn_deg, held.placed.up());
                land_held_op(bridge, held.placed.clone(), op, stored)
            }
            Err(refusal) => Ok(Outcome::Refused(refusal.into())),
        }
    }

    /// Turn a held import opened onto the Layer order dialog
    /// ([`Imports::layer_opening`]) so that Fold shows it turned `turn_deg`,
    /// clockwise on screen, from Oriedita's picture of the side it shows: the
    /// dialog's Rotate, in its opening's `look` terms, which the import's
    /// look reads back. Every step it lands after this stores the turn
    /// (`CpJump::turn_deg`), so the imported step is drawn turned, with no
    /// rotate step after it. Answers the look it has now. Not opened onto
    /// the dialog, or a turn that is not a number, is the caller's mistake.
    pub fn turn(&mut self, import: u32, turn_deg: f64) -> Result<ImportedLook, IoCallError> {
        let held = self.flat_mut(import)?;
        if !turn_deg.is_finite() {
            return Err(IoCallError::invalid("the turn must be a number of degrees"));
        }
        let link = held.layer.as_ref().ok_or_else(|| {
            IoCallError::invalid(format!(
                "import {import} is not open in the Layer order dialog: open it first"
            ))
        })?;
        let by = link.faces.turn_to(&mut held.pattern, turn_deg);
        // Stored to a millionth of a degree, so a turn of whole steps stores whole degrees.
        held.turn_deg = shorter_turn(((held.turn_deg + by) * 1e6).round() / 1e6);
        Ok(link.faces.look(&held.pattern))
    }

    /// Open a held import onto the Layer order dialog (row H10): the fold the
    /// dialog analyses — the stored crease pattern as Edit folds it whole —
    /// and the order `choice` picks drawn over its faces, which the dialog
    /// opens on, with how Fold shows the state. The import remembers the
    /// match of its faces with the dialog's until it is opened again or
    /// released, for [`Imports::pick_layer_order`].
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
        // ‹ n of m ›, and its step never turns.
        let Source::File { cp_json, .. } = &held.source else {
            return Ok(Outcome::Refused(
                IoRefusal::LayerUnavailable { reason: "collapse" }.into(),
            ));
        };
        let opened = (|| -> Result<_, &'static str> {
            let source = edit_fold_source(cp_json)?;
            let layer = LayerSource::from_oriedita(&source).map_err(|refusal| refusal.code())?;
            let faces = ImportedFaces::of(&layer, &held.pattern).map_err(|_| "faces_differ")?;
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
            Ok((source, faces, shown, look))
        })();
        Ok(match opened {
            Ok((source, faces, shown, look)) => {
                held.layer = Some(LayerLink {
                    digest: source.digest.clone(),
                    faces,
                });
                Outcome::Ok(LayerOpening {
                    source,
                    shown,
                    look,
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
    pub fn pick_layer_order(
        &self,
        bridge: &mut Bridge,
        import: u32,
        digest: &str,
        relations: &[u32],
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
        let jump = held
            .pattern
            .oriedita_face_seeds(link.faces.start(), &mapped)
            // Within what the import was opened with (or its last search), as its own picks are.
            .and_then(|seeds| held.pattern.decided_by(&seeds, &held.limits.completion()))
            .map_err(IoRefusal::from)
            .and_then(|state| jump::order_json(&state));
        match jump {
            Ok(order_json) => {
                let (op, stored) = held.source.op(order_json, held.turn_deg, held.placed.up());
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
        "import {import} lands in 3D with its one order: only a pick or a release takes it"
    ))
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
        Parent::After(handle, StateRef::Flat(state), _) => {
            let pattern = Imported::new(input, ImportTarget::After(state))?;
            Ok((pattern, Placed::After(handle, None)))
        }
        // After a 3D state its root keeps its place and its plane becomes
        // the table, by `up` when it lies off it (plan D5, D6).
        Parent::After(handle, StateRef::Spatial(state), up) => {
            let target = ImportTarget::AfterSpatial {
                state,
                up: up.map(Into::into),
            };
            let pattern = Imported::new(input, target)?;
            Ok((pattern, Placed::After(handle, up)))
        }
        Parent::Empty(start) => {
            // The sheet the sequence adopts, then the import after the flat
            // sheet of it (see the module docs).
            let found = Imported::new(input, ImportTarget::Empty { start })?;
            let shape = &found.summary().shape;
            let paper = AdoptedPaper::of(shape)
                .ok_or_else(|| internal("an import adopted a regular polygon by its sides"))?;
            let flat = Sheet::new(shape)
                .and_then(|sheet| State::flat(sheet, start))
                .map_err(|refusal| internal(&refusal.to_string()))?;
            let pattern = Imported::new(input, ImportTarget::After(&flat))?;
            Ok((pattern, Placed::Sheet { paper, start }))
        }
    }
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

/// The face Edit's Fold starts from when no other is chosen.
const EDIT_STARTING_FACE: i32 = 1;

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
