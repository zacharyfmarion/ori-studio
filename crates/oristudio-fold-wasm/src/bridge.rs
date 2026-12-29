//! The bridge's engine, without wasm-bindgen: landed states held by handle,
//! and the coarse calls a replay, the tools and the panes make on them.
//!
//! A state never crosses the boundary. Each landed one stays here under a
//! `u32` handle until the caller releases it, so a step costs one call however
//! large the state is, and a replay's cache holds handles rather than copies.
//! Handles start at 1 and are never reused while this engine lives; a worker
//! that is terminated and respawned starts a fresh engine, which knows none
//! of the old ones (`unknown_state`).
//!
//! A held state remembers the step that landed it — its parent's handle and,
//! for a fold, the fold — so the step's summary and its picture are asked of
//! the child alone, computed when asked rather than on every step a replay
//! lands, while the parent is still held. An import replaces the state rather
//! than changing it, so nothing is asked of the state before it but how the
//! paper gets from there (`crate::motion`). A compound fold, of any family, is held one way
//! (`crate::compound`), whether `apply` landed it or its family's own call.
//!
//! A held state is flat or 3D (`implementation-plans/fold-3d-folds.md`):
//! [`Bridge::state`] answers a [`StateRef`] of either kind, so every call
//! says which it takes. A call that needs flat paper refuses a 3D state as
//! `placed_parent` (D6), a refusal where its answer is an outcome and thrown
//! where it is a plain value; the rest answer for both. `crate::spatial` has
//! the routing.

use std::collections::HashMap;

use oristudio_fold::reversal::{StateRef, restore, restore_pose};
use oristudio_fold::spatial::{Pose, StatePoses, poses};
use oristudio_fold::{
    ActionKind, AnchoredRefused, CreaseDiff, CreaseKind, FoldAnalysis, FoldParent, Folded, Letter,
    Normalised, Sheet, Side, SpatialFolded, SpatialState, State, StepSummary,
};
use oristudio_geometry::Line;

use crate::canonical::{canonical_keys, spatial_canonical_keys};
use crate::compound::{CompoundLanded, asks_its_own};
use crate::joins::section_joins;
use crate::partial::{chosen_depth_choices, chosen_layer_groups, mark, special};
use crate::resolve::{
    Rejection, Resolved, axiom_of, check_choices, finite_point, model_line, resolve,
};
use crate::spatial::placements::land_placed;
use crate::spatial::{FlatPlan, flat_plan, letter_of, placed_parent};
use crate::wire::{
    Acted, Analysed, Applied, BridgeError, Candidates, Choices, CreaseCounts, DepthChosen, Fix,
    LayerGroupJoined, LayerGrouped, LayerJoin, LineInput, Op, OpenCounts, Outcome, Paper, Point,
    Refusal, Section, Sectioned, SheetMade, StepActed, StoredStep, Summarised, Summary, TopVisible,
};

/// Every landed state the caller still holds.
#[derive(Debug, Default)]
pub struct Bridge {
    states: HashMap<u32, Held>,
    last: u32,
    pub(crate) placements: Option<crate::order_selection::PlacementSession>,
}

/// A held state and the step that landed it.
#[derive(Debug)]
pub(crate) enum Held {
    /// Flat paper that no step landed: the sheet a sequence starts from, or
    /// a crease pattern read as a diagram's step has it (`crate::recognise`).
    Given(State),
    /// A turn or a rotation of `parent`, flat or 3D: the same paper seen
    /// another way; for a 3D state, its home camera turned.
    View { state: Normalised, parent: u32 },
    /// A fold of a flat `parent`, with its report.
    Fold {
        folded: Box<Folded>,
        parent: u32,
        kind: ActionKind,
    },
    /// A 3D fold of `parent` (`crate::spatial`): of a flat parent short of a
    /// full turn, or of a 3D parent. What it lands is normalised, so it is
    /// flat again when no crease is left open.
    Spatial {
        folded: Box<SpatialFolded>,
        parent: u32,
    },
    /// A compound fold worked on one plane, with its diagram in that plane's frame.
    PlacedCompound {
        folded: Box<crate::spatial::compound::LandedCompound>,
        parent: u32,
    },
    /// An imported crease pattern (a `cp-jump`, plan D16), landed after a
    /// state it replaces; after a 3D state, with the re-base that brought the
    /// paper that stayed to the table (D5). Flat, or 3D for a pattern with
    /// creases folded short of flat (`implementation-plans/fold-3d-folds.md`,
    /// Import CP of a pattern with fold angles); a flat one's own `rebase` is
    /// always none, the jump's being `rebase` here.
    Jump {
        state: Normalised,
        rebase: Option<Pose>,
        parent: u32,
    },
    /// A return to an earlier step's pose (Unfold to step), flat or 3D.
    Returned { state: Normalised, parent: u32 },
    /// A compound fold of `parent`, any family's (`crate::compound`): its
    /// step's summary and picture are its own to give, against `parent`
    /// when it needs it.
    Compound {
        landed: Box<dyn CompoundLanded>,
        parent: u32,
    },
}

/// The state if it is flat.
fn flat(state: StateRef<'_>) -> Option<&State> {
    match state {
        StateRef::Flat(state) => Some(state),
        StateRef::Spatial(_) => None,
    }
}

/// A normalised state, borrowed as either kind.
pub(crate) fn shape(state: &Normalised) -> StateRef<'_> {
    match state {
        Normalised::Flat { state, .. } => StateRef::Flat(state),
        Normalised::Spatial(state) => StateRef::Spatial(state),
    }
}

impl Held {
    /// The state its step was made from, or the one an import replaced; none
    /// where no step landed it.
    pub(crate) fn made_from(&self) -> Option<u32> {
        match self {
            Held::Given(_) => None,
            Held::View { parent, .. }
            | Held::Jump { parent, .. }
            | Held::Fold { parent, .. }
            | Held::Spatial { parent, .. }
            | Held::PlacedCompound { parent, .. }
            | Held::Returned { parent, .. }
            | Held::Compound { parent, .. } => Some(*parent),
        }
    }

    /// The held state, flat or 3D.
    fn state(&self) -> StateRef<'_> {
        match self {
            Held::Given(state) => StateRef::Flat(state),
            Held::PlacedCompound { folded, .. } => StateRef::Spatial(&folded.state),
            Held::View { state, .. } | Held::Returned { state, .. } | Held::Jump { state, .. } => {
                shape(state)
            }
            Held::Fold { folded, .. } => StateRef::Flat(&folded.state),
            Held::Spatial { folded, .. } => shape(&folded.state),
            Held::Compound { landed, .. } => StateRef::Flat(landed.state()),
        }
    }
}

impl Bridge {
    pub fn new() -> Bridge {
        Bridge::default()
    }

    /// The flat sheet a sequence starts from.
    pub fn sheet(&mut self, paper: &Paper) -> Outcome<SheetMade> {
        let made = Sheet::new(&paper.shape.sheet_shape())
            .and_then(|sheet| State::flat(sheet, paper.start_side));
        match made {
            Ok(state) => {
                let summary = flat_summary(&state);
                Outcome::Ok(SheetMade {
                    state: self.hold(Held::Given(state)),
                    summary,
                })
            }
            Err(refusal) => Outcome::Refused(refusal.into()),
        }
    }

    /// What a fold along a line would move, without folding (D14 tier 2):
    /// the moving set, the flaps, which the seed picked and which the
    /// closure added. A turn or a rotation moves no paper and is not asked.
    /// On flat paper a 3D fold moves what the same fold folded flat would;
    /// on a 3D parent it is the 3D fold's, in the plane of the op's
    /// reference face, with that plane and the paper it carries
    /// (`crate::spatial::queries`).
    pub fn analyse(
        &self,
        state: u32,
        op: &Op,
        choices: &Choices,
    ) -> Result<Outcome<Analysed>, BridgeError> {
        let parent = match self.state(state)? {
            StateRef::Flat(parent) => parent,
            StateRef::Spatial(parent) => {
                return Ok(settle(crate::spatial::queries::placed_analysis(
                    parent, op, choices,
                ))?
                .into());
            }
        };
        // A partial precrease, or one through chosen layers, answers with
        // what it would crease (`partial`).
        if let Some(special) = special(op)? {
            return Ok(mark(parent, op, choices, &special)?
                .map(|folded| Analysed {
                    analysis: folded.report.analysis,
                    spatial: None,
                })
                .into());
        }
        Ok(analysis(parent, op, choices)?
            .map(|(analysis, _)| Analysed {
                analysis,
                spatial: None,
            })
            .into())
    }

    /// The picture of a fold the op would make (plan D12, per step): its
    /// line with visible and hidden spans, the faces that move and the
    /// arrow's grip, on `state` and in its scene frame, before anything
    /// lands. A 3D fold of flat paper is pictured on it as the same fold
    /// folded flat is; on a 3D parent, in the plane of the op's reference
    /// face, seen from that face's front, the side its letter is read on
    /// (D4; [`Bridge::plane_action`] for either side).
    pub fn action(
        &self,
        state: u32,
        op: &Op,
        choices: &Choices,
    ) -> Result<Outcome<Acted>, BridgeError> {
        let parent = match self.state(state)? {
            StateRef::Flat(parent) => parent,
            StateRef::Spatial(parent) => {
                return Ok(settle(crate::spatial::queries::placed_action(
                    parent,
                    op,
                    choices,
                    crate::wire::PaperSide::Front,
                ))?
                .into());
            }
        };
        // A partial precrease pictures its extent only, one through chosen
        // layers those layers only (`partial`).
        if let Some(special) = special(op)? {
            return Ok(mark(parent, op, choices, &special)?
                .and_then(|folded| {
                    folded
                        .action(parent, ActionKind::Precrease)
                        .map_err(Refusal::from)
                })
                .map(|action| Acted {
                    action,
                    spatial: None,
                })
                .into());
        }
        let action = match settle(resolve(parent, op, choices))? {
            // A compound fold pictures itself: a reverse fold's push, a
            // crimp's pleat, a vertex fold along the crease that tells it.
            Ok(Resolved::Compound(compound)) => {
                compound.action(parent).ok_or_else(|| asks_its_own(op))?
            }
            resolved => analysis_of(parent, op, resolved)?.and_then(|(analysis, kind)| {
                parent
                    .fold_action(&analysis, kind, None)
                    .map_err(Refusal::from)
            }),
        };
        Ok(action
            .map(|action| Acted {
                action,
                spatial: None,
            })
            .into())
    }

    /// The distinct moving sets of the top 1, 2, … layers at the sheet point
    /// `at` (the bottom ones for a mountain), for a fold along the op's
    /// line: the depth picker's preview. The op's seed is replaced. On a 3D
    /// parent, the stack of the plane of the op's reference face, counted
    /// from the side the fold turns toward (`crate::spatial::queries`).
    pub fn depth_choices(
        &self,
        state: u32,
        op: &Op,
        choices: &Choices,
        at: Point,
    ) -> Result<Outcome<DepthChosen>, BridgeError> {
        let parent = match self.state(state)? {
            StateRef::Flat(parent) => parent,
            StateRef::Spatial(parent) => {
                return Ok(settle(crate::spatial::queries::placed_depth_choices(
                    parent, op, choices, at,
                ))?
                .into());
            }
        };
        finite_point("at", at)?;
        // A precrease through chosen layers: the layers each depth creases.
        if let Some(chosen) = chosen_depth_choices(parent, op, choices, at)? {
            return Ok(chosen.map(|choices| DepthChosen { choices }).into());
        }
        let plain = match settle(resolve(parent, op, choices))? {
            Ok(resolved) => resolved.plain(parent).ok_or_else(|| no_plain_fold(op))?,
            Err(refusal) => return Ok(Outcome::Refused(refusal)),
        };
        Ok(plain
            .map_err(Refusal::from)
            .and_then(|fold| parent.depth_choices(&fold, at).map_err(Refusal::from))
            .map(|choices| DepthChosen { choices })
            .into())
    }

    /// The layers a precrease along the op's line (within its extent) can
    /// only crease together, each group with the creases that join it, in
    /// `state`'s scene frame and on the sheet: what each pick of a
    /// precrease's Layers section creases. Its seed is not read. Only flat
    /// paper chooses layers, so a 3D state is refused (`placed_parent`).
    pub fn chosen_layer_groups(
        &self,
        state: u32,
        op: &Op,
        choices: &Choices,
    ) -> Result<Outcome<LayerGrouped>, BridgeError> {
        let parent = match self.flat_parent(state, "chosen_layer_groups")? {
            Ok(parent) => parent,
            Err(refusal) => return Ok(Outcome::Refused(refusal)),
        };
        let to_scene = parent.view().transform();
        let groups = chosen_layer_groups(parent, op, choices)?.map(|groups| LayerGrouped {
            groups: groups
                .into_iter()
                .map(|group| LayerGroupJoined {
                    joins: group
                        .joins
                        .iter()
                        .filter_map(|&edge| {
                            let crease = parent.creases().iter().find(|c| c.id == edge)?;
                            let [a, b] = crease.vertices;
                            let (from, to) = (parent.vertex_image(a)?, parent.vertex_image(b)?);
                            let vertices = &parent.parts().vertices;
                            let sheet = [vertices.get(a.0 as usize)?, vertices.get(b.0 as usize)?]
                                .map(|p| *p);
                            Some(LayerJoin {
                                edge,
                                from: to_scene.apply(from).into(),
                                to: to_scene.apply(to).into(),
                                sheet,
                            })
                        })
                        .collect(),
                    faces: group.faces,
                })
                .collect(),
        });
        Ok(groups.into())
    }

    /// The paper along a model-frame line on one side of it, as the layer
    /// picker shows it (plan D14), with where bends join its rows. `side` is
    /// relative to the normal as given. A 3D state has no one model-frame
    /// plane to read it in (`placed_parent`): its sections are a plane's,
    /// [`Bridge::plane_cross_section`]'s.
    pub fn cross_section(
        &self,
        state: u32,
        line: &Line,
        side: Side,
    ) -> Result<Outcome<Sectioned>, BridgeError> {
        let parent = match self.flat_parent(state, "cross_section")? {
            Ok(parent) => parent,
            Err(refusal) => return Ok(Outcome::Refused(refusal)),
        };
        let (line, flipped) = model_line(line)?;
        let side = if flipped { side.opposite() } else { side };
        Ok(parent
            .cross_section(&line, side)
            .map(|section| Sectioned {
                section: Section {
                    joins: section_joins(parent, &section),
                    section,
                },
            })
            .map_err(Refusal::from)
            .into())
    }

    /// The folds an axiom yields here, each with its root number, its line
    /// and the side it moves: the candidate chooser's (plan D14). `line` is
    /// the document's axiom line. A 3D state is refused (`placed_parent`):
    /// its axioms are a plane's, [`Bridge::plane_axiom_candidates`]'.
    pub fn axiom_candidates(
        &self,
        state: u32,
        line: &LineInput,
    ) -> Result<Outcome<Candidates>, BridgeError> {
        let parent = match self.flat_parent(state, "axiom_candidates")? {
            Ok(parent) => parent,
            Err(refusal) => return Ok(Outcome::Refused(refusal)),
        };
        let LineInput::Axiom { axiom, inputs } = line else {
            return Err(BridgeError::InvalidInput(
                "candidates are an axiom line's: give `{ via: 'axiom', axiom, inputs }`"
                    .to_string(),
            ));
        };
        let axiom = axiom_of(*axiom, inputs)?;
        Ok(parent
            .axiom_candidates(&axiom)
            .map(|candidates| Candidates { candidates })
            .map_err(Refusal::from)
            .into())
    }

    /// How far a valley or mountain op's located fold can turn each way, on
    /// a flat or a 3D state: the slider's whole range, its detent and what
    /// is in the way, one run of the motion check per way
    /// (`crate::spatial::reach`).
    pub fn reach(
        &self,
        state: u32,
        op: &Op,
        choices: &Choices,
    ) -> Result<Outcome<crate::spatial::reach::Reached>, BridgeError> {
        crate::spatial::reach::reach(self.state(state)?, op, choices)
    }

    /// One step from the state `state`, landing a new one under a new
    /// handle. The parent stays held. See `crate::spatial` for what a
    /// valley or mountain short of flat, and every op on a 3D parent, does.
    pub fn apply(
        &mut self,
        state: u32,
        op: &Op,
        choices: &Choices,
    ) -> Result<Outcome<Applied>, BridgeError> {
        let landed = match self.state(state)? {
            StateRef::Flat(parent) => apply_flat(parent, state, op, choices)?,
            StateRef::Spatial(parent) => apply_placed(parent, state, op, choices)?,
        };
        Ok(match landed {
            Ok(held) => Outcome::Ok(self.hold_step(held)),
            Err(refusal) => Outcome::Refused(refusal),
        })
    }

    /// Restore a recorded target pose with the physical creases of the
    /// supplied history. Any of the states may be 3D (plan D6): a flat
    /// target lands flat, a 3D one through the 3D state's gate; when every
    /// state is flat it is today's return, byte for byte.
    pub fn return_to(
        &mut self,
        current: u32,
        target: u32,
        history: &[u32],
    ) -> Result<Outcome<Applied>, BridgeError> {
        let history = history
            .iter()
            .map(|&s| self.state(s))
            .collect::<Result<Vec<_>, _>>()?;
        let (now, goal) = (self.state(current)?, self.state(target)?);
        let all_flat = history
            .iter()
            .map(|&state| flat(state))
            .collect::<Option<Vec<&State>>>();
        let result = match (flat(now), flat(goal), all_flat) {
            (Some(now), Some(goal), Some(history)) => {
                restore_pose(now, goal, &history).map(|returned| Normalised::Flat {
                    state: returned.state,
                    rebase: None,
                })
            }
            _ => restore(now, goal, &history).map(|restored| restored.state),
        };
        Ok(match result {
            Ok(state) => Outcome::Ok(self.hold_step(Held::Returned {
                state,
                parent: current,
            })),
            Err(refusal) => Outcome::Refused(refusal.into()),
        })
    }

    /// Hold a compound fold of the held state `parent` that its family's own
    /// call landed — a crimp's or a tuck's order, a vertex fold's pick — as
    /// `apply` would have: its handle and its step as `apply` returns it.
    pub(crate) fn hold_compound(
        &mut self,
        landed: Box<dyn CompoundLanded>,
        parent: u32,
    ) -> Applied {
        self.hold_step(Held::Compound { landed, parent })
    }

    pub(crate) fn hold_placed_compound(
        &mut self,
        parent: u32,
        folded: crate::spatial::compound::LandedCompound,
    ) -> Applied {
        self.hold_step(Held::PlacedCompound {
            folded: Box::new(folded),
            parent,
        })
    }

    /// Hold a landed step: its handle, what it did and its state at a
    /// glance, as `apply` returns them.
    pub(crate) fn hold_step(&mut self, held: Held) -> Applied {
        let summary = summary(held.state());
        let (report, compound, spatial, rebase) = match &held {
            Held::Fold { folded, .. } => (Some(folded.report.clone()), None, None, None),
            Held::Compound { landed, .. } => (None, Some(landed.report()), None, None),
            Held::Spatial { folded, .. } => {
                let rebase = match &folded.state {
                    Normalised::Flat { rebase, .. } => *rebase,
                    Normalised::Spatial(_) => None,
                };
                (None, None, Some(folded.report.clone()), rebase)
            }
            Held::Jump { rebase, .. } => (None, None, None, *rebase),
            Held::PlacedCompound { folded, .. } => (None, Some(folded.report.clone()), None, None),
            Held::Given(_) | Held::View { .. } | Held::Returned { .. } => (None, None, None, None),
        };
        Applied {
            state: self.hold(held),
            report,
            compound,
            spatial,
            rebase,
            summary,
        }
    }

    pub fn summary(&self, state: u32) -> Result<Summary, BridgeError> {
        self.state(state).map(summary)
    }

    /// The summary of the step that landed `state` (plan D14): its
    /// front-relative counts, the crease-pattern diff from its parent and,
    /// for a fold, "Layers". None where no step landed it. The parent of a fold, a
    /// turn or a rotation must still be held, and of a compound fold that
    /// did not keep its summary as it landed; an import's summary is the
    /// pattern it brings ([`imported`]), which needs none. A 3D fold of a
    /// 3D parent has no "Layers" yet: its cross-section is a plane's.
    pub fn step_summary(&self, state: u32) -> Result<Outcome<Summarised>, BridgeError> {
        let summary = match self.held(state)? {
            Held::Given(_) => Ok(None),
            Held::PlacedCompound { folded, parent } => Ok(Some(StepSummary::between(
                self.parent(state, *parent)?,
                StateRef::Spatial(&folded.state),
                None,
            ))),
            Held::View {
                state: child,
                parent,
            }
            | Held::Returned {
                state: child,
                parent,
            } => Ok(Some(StepSummary::between(
                self.parent(state, *parent)?,
                shape(child),
                None,
            ))),
            Held::Fold { folded, parent, .. } => folded
                .summary(self.flat_parent_of(state, *parent)?)
                .map(Some)
                .map_err(Refusal::from),
            Held::Spatial { folded, parent } => {
                let parent = self.parent(state, *parent)?;
                let layers = match parent {
                    StateRef::Flat(flat) => {
                        let analysis = &folded.report.fold.analysis;
                        flat.cross_section(&analysis.line, analysis.side)
                            .map(|section| Some(section.layers))
                            .map_err(Refusal::from)
                    }
                    StateRef::Spatial(_) => Ok(None),
                };
                layers
                    .map(|layers| Some(StepSummary::between(parent, shape(&folded.state), layers)))
            }
            Held::Compound { landed, parent } => landed
                .summary(self.flat_parent_of(state, *parent))?
                .map(Some),
            Held::Jump { state: child, .. } => Ok(Some(imported(shape(child)))),
        };
        Ok(summary.map(|summary| Summarised { summary }).into())
    }

    /// The picture of the step that landed `state` (plan D12, per step), on
    /// its parent with the landed state's cover at the arrow's head. None for
    /// paper no step landed, a turn, a rotation or an import. A pictured step's
    /// parent must still be held. A 3D fold of flat paper is pictured on it
    /// with its line and arrow, as the same fold folded flat is (plan
    /// "Downstream"); one of a 3D parent has no flat picture (none).
    pub fn step_action(&self, state: u32) -> Result<Outcome<StepActed>, BridgeError> {
        let action = match self.held(state)? {
            Held::PlacedCompound { folded, .. } => {
                return Ok(Outcome::Ok(folded.picture.clone()));
            }
            Held::Given(_) | Held::View { .. } | Held::Jump { .. } | Held::Returned { .. } => {
                Ok(None)
            }
            Held::Fold {
                folded,
                parent,
                kind,
            } => folded
                .action(self.flat_parent_of(state, *parent)?, *kind)
                .map(Some)
                .map_err(Refusal::from),
            Held::Spatial { folded, parent } => match self.parent(state, *parent)? {
                StateRef::Flat(flat) => flat
                    .fold_action(&folded.report.fold.analysis, ActionKind::Fold, None)
                    .map(Some)
                    .map_err(Refusal::from),
                StateRef::Spatial(_) => Ok(None),
            },
            Held::Compound { landed, parent } => landed
                .action(self.flat_parent_of(state, *parent))?
                .transpose(),
        };
        Ok(action
            .map(|action| StepActed {
                action,
                spatial: None,
            })
            .into())
    }

    /// The state's scene (plan D12): a flat state's, or a 3D state's with its
    /// `spatial` block and every flat field empty ("Scene payload"). A 3D
    /// scene that cannot be built is thrown under its `SceneError`'s code.
    pub fn scene(&self, state: u32) -> Result<oristudio_fold::FoldScene, BridgeError> {
        match self.state(state)? {
            StateRef::Flat(state) => Ok(state.scene()),
            StateRef::Spatial(state) => state.scene().map_err(BridgeError::from),
        }
    }

    /// The state's poses (`oristudio_fold::spatial::poses`): every face's
    /// pose in Fold's model frame, its plane and its isometry there, the
    /// planes' frames, the order as sides and every crease's signed angle,
    /// what a comparison of states reads (Repeat). Flat and 3D states alike,
    /// read from what each holds, so only a handle not held fails.
    pub fn poses(&self, state: u32) -> Result<StatePoses, BridgeError> {
        self.state(state).map(poses)
    }

    /// The state's landmarks with their provenance and visibility, with
    /// Divide-line `marks` (sheet points) among its points. A 3D state's are
    /// a plane's, read off its picture (Phase 2): asked of one, thrown as
    /// `placed_parent`.
    pub fn landmarks(
        &self,
        state: u32,
        marks: &[Point],
    ) -> Result<oristudio_fold::Landmarks, BridgeError> {
        for &mark in marks {
            finite_point("mark", mark)?;
        }
        self.flat_query(state, "landmarks")
            .map(|s| s.landmarks(marks))
    }

    /// The face the viewer sees at a model-frame point, and the sheet point
    /// there; none off the paper or on a crease. A 3D pane picks off its own
    /// picture (Phase 2): asked of a 3D state, thrown as `placed_parent`.
    pub fn top_visible_at(&self, state: u32, at: Point) -> Result<Option<TopVisible>, BridgeError> {
        finite_point("at", at)?;
        Ok(self
            .flat_query(state, "top_visible_at")?
            .top_visible_at(at)
            .map(|(face, sheet)| TopVisible { face, sheet }))
    }

    /// The keys of the state's `fs1` fingerprint ([`canonical_keys`]; a 3D
    /// state's, [`spatial_canonical_keys`]).
    pub fn canonical_keys(&self, state: u32) -> Result<Vec<String>, BridgeError> {
        self.state(state).map(|state| match state {
            StateRef::Flat(state) => canonical_keys(state),
            StateRef::Spatial(state) => spatial_canonical_keys(state),
        })
    }

    /// The pinch length the tools offer on the state's sheet
    /// (`oristudio_fold::default_pinch_length`); a step stores the length
    /// it was made with.
    pub fn default_pinch_length(&self, state: u32) -> Result<f64, BridgeError> {
        self.state(state)
            .map(|s| oristudio_fold::default_pinch_length(s.sheet()))
    }

    /// Let a state go; whether it was held.
    pub fn release(&mut self, state: u32) -> bool {
        if self.placements.as_ref().is_some_and(|s| s.parent == state) {
            self.placements = None;
        }
        self.states.remove(&state).is_some()
    }

    /// Let every state go.
    pub fn clear(&mut self) {
        self.placements = None;
        self.states.clear();
    }

    /// How many states are held.
    pub fn len(&self) -> usize {
        self.states.len()
    }

    pub fn is_empty(&self) -> bool {
        self.states.is_empty()
    }

    /// The state held at `state`, flat or 3D.
    pub fn state(&self, state: u32) -> Result<StateRef<'_>, BridgeError> {
        self.held(state).map(Held::state)
    }

    /// The flat state held at `state`; a 3D one is the caller's mistake,
    /// thrown as `placed_parent`: for the calls and tests that read a flat
    /// state's own API.
    pub fn flat_state(&self, state: u32) -> Result<&State, BridgeError> {
        self.flat_query(state, "flat_state")
    }

    /// The flat state held at `state`, for a call whose answer is an
    /// outcome and that needs flat paper: a 3D state is refused as
    /// `placed_parent`, naming `op` (D6). A handle not held is thrown.
    pub(crate) fn flat_parent(
        &self,
        state: u32,
        op: &'static str,
    ) -> Result<Result<&State, Refusal>, BridgeError> {
        Ok(match self.state(state)? {
            StateRef::Flat(parent) => Ok(parent),
            StateRef::Spatial(_) => Err(crate::wire::BridgeRefusal::PlacedParent { op }.into()),
        })
    }

    /// The flat state held at `state`, for a call whose answer is a plain
    /// value and that needs flat paper: a 3D state is thrown as
    /// `placed_parent`, naming `call`.
    pub(crate) fn flat_query(&self, state: u32, call: &'static str) -> Result<&State, BridgeError> {
        match self.state(state)? {
            StateRef::Flat(parent) => Ok(parent),
            StateRef::Spatial(_) => Err(BridgeError::Placed { state, call }),
        }
    }

    pub(crate) fn held(&self, state: u32) -> Result<&Held, BridgeError> {
        self.states
            .get(&state)
            .ok_or(BridgeError::UnknownState(state))
    }

    pub(crate) fn parent(&self, state: u32, parent: u32) -> Result<StateRef<'_>, BridgeError> {
        self.state(parent)
            .map_err(|_| BridgeError::ParentReleased { state, parent })
    }

    /// The flat parent of a step only flat paper takes (a flat fold, a
    /// compound fold): always flat, since such a step refuses a 3D parent.
    fn flat_parent_of(&self, state: u32, parent: u32) -> Result<&State, BridgeError> {
        match self.parent(state, parent)? {
            StateRef::Flat(parent) => Ok(parent),
            StateRef::Spatial(_) => Err(BridgeError::Placed {
                state: parent,
                call: "a flat step's parent",
            }),
        }
    }

    pub(crate) fn hold(&mut self, held: Held) -> u32 {
        // Wrapping (which no session reaches) skips 0 and every handle still
        // held, so a live handle never names a second state.
        loop {
            self.last = self.last.wrapping_add(1);
            if self.last != 0 && !self.states.contains_key(&self.last) {
                break;
            }
        }
        self.states.insert(self.last, held);
        self.last
    }
}

/// One step from the flat `parent`, held at `handle` (see `crate::spatial`
/// for a valley or mountain short of flat).
fn apply_flat(
    parent: &State,
    handle: u32,
    op: &Op,
    choices: &Choices,
) -> Result<Result<Held, Refusal>, BridgeError> {
    let fold = |folded: Folded, kind| Held::Fold {
        folded: Box::new(folded),
        parent: handle,
        kind,
    };
    // A partial precrease lands crease marks, one through chosen layers
    // creases them alone; each is held as a fold (`partial`).
    if let Some(special) = special(op)? {
        return Ok(
            mark(parent, op, choices, &special)?.map(|folded| fold(folded, ActionKind::Precrease))
        );
    }
    // An import that lands in 3D (a `spatial` jump); a flat one is resolved
    // as it always was.
    if let Op::CpJump(jump) = op
        && jump.spatial
    {
        return Ok(settle(check_choices(op.takes(), choices))?
            .and_then(|()| land_jump(StateRef::Flat(parent), handle, jump)));
    }
    // A valley or mountain: today's fold, or a 3D one short of flat.
    if let (Op::Valley(plain) | Op::Mountain(plain), Some(letter)) = (op, letter_of(op)) {
        let plan = check_choices(op.takes(), choices)
            .and_then(|()| flat_plan(parent, plain, letter, choices));
        return Ok(match settle(plan)? {
            Ok(FlatPlan {
                turned: Some((spatial, anchored)),
                ..
            }) => crate::spatial::fold(
                FoldParent::Flat(parent),
                StateRef::Flat(parent),
                plain,
                letter,
                &spatial,
            )
            .and_then(|folded| {
                // What the axiom carries must still move (`anchored`).
                if let Some(anchored) = &anchored {
                    parent
                        .check_resolved_movers(anchored, &folded.report.fold.analysis.moving)
                        .map_err(Refusal::from)?;
                }
                Ok(Held::Spatial {
                    folded: Box::new(folded),
                    parent: handle,
                })
            }),
            Ok(FlatPlan { resolved, .. }) => land_flat(parent, handle, Ok(resolved)),
            Err(refusal) => Err(refusal),
        });
    }
    Ok(land_flat(
        parent,
        handle,
        settle(resolve(parent, op, choices))?,
    ))
}

/// A `cp-jump` landed after `parent`, flat or in 3D, with the re-base a 3D
/// parent's root took to the table (`crate::io::jump`).
fn land_jump(parent: StateRef<'_>, handle: u32, jump: &crate::io::CpJump) -> Result<Held, Refusal> {
    crate::io::jump::land_after(parent, jump)
        .map(|(state, rebase)| Held::Jump {
            state,
            rebase,
            parent: handle,
        })
        .map_err(|refusal| crate::wire::BridgeRefusal::Io(refusal).into())
}

/// Today's landing of an op resolved on the flat `parent`, held at
/// `handle`.
fn land_flat(
    parent: &State,
    handle: u32,
    resolved: Result<Resolved, Refusal>,
) -> Result<Held, Refusal> {
    let fold = |folded: Folded, kind| Held::Fold {
        folded: Box::new(folded),
        parent: handle,
        kind,
    };
    match resolved {
        Ok(Resolved::Anchored {
            fold: anchored,
            kind,
        }) => match kind {
            ActionKind::Fold => parent.fold_anchored(&anchored),
            ActionKind::Precrease => parent.precrease_anchored(&anchored),
        }
        .map(|folded| fold(folded, kind))
        .map_err(|refused| anchored_refusal(refused, kind)),
        Ok(Resolved::Plain { fold: plain, kind }) => match kind {
            ActionKind::Fold => parent.fold(&plain),
            ActionKind::Precrease => parent.precrease(&plain),
        }
        .map(|folded| fold(folded, kind))
        .map_err(Refusal::from),
        Ok(Resolved::View(landed)) => Ok(Held::View {
            state: Normalised::Flat {
                state: landed,
                rebase: None,
            },
            parent: handle,
        }),
        Ok(Resolved::SpatialView(landed)) => Ok(Held::View {
            state: Normalised::Spatial(landed),
            parent: handle,
        }),
        Ok(Resolved::Jump(landed)) => Ok(Held::Jump {
            state: Normalised::Flat {
                state: landed,
                rebase: None,
            },
            rebase: None,
            parent: handle,
        }),
        // Every compound family lands through the seam.
        Ok(Resolved::Compound(compound)) => compound.apply(parent).map(|landed| Held::Compound {
            landed,
            parent: handle,
        }),
        Err(refusal) => Err(refusal),
    }
}

/// One step from the 3D `parent`, held at `handle` (`crate::spatial`): a
/// valley or mountain folds in 3D; a precrease creases the plane of its
/// reference face; a compound fold lands through its placed seam; Turn over
/// and Rotate turn the home camera, and a 3D turn tilts it; Import CP lands
/// after it; Unfold to, Refold, Adjust order and Collapse need flat paper (D6).
fn apply_placed(
    parent: &SpatialState,
    handle: u32,
    op: &Op,
    choices: &Choices,
) -> Result<Result<Held, Refusal>, BridgeError> {
    // The one choice rule every op shares, first, as `resolve` checks it.
    if let Err(refusal) = settle(check_choices(op.takes(), choices))? {
        return Ok(Err(refusal));
    }
    let view = |state: SpatialState| {
        Ok(Held::View {
            state: Normalised::Spatial(state),
            parent: handle,
        })
    };
    Ok(match op {
        Op::Valley(plain) | Op::Mountain(plain) => {
            let letter = if matches!(op, Op::Valley(_)) {
                Letter::Valley
            } else {
                Letter::Mountain
            };
            settle(land_placed(parent, plain, letter, choices))?.map(|folded| Held::Spatial {
                folded: Box::new(folded),
                parent: handle,
            })
        }
        // On the plane of its reference face (`crate::spatial`).
        Op::Precrease(_) => {
            settle(crate::spatial::placed_precrease(parent, op, choices))?.map(|folded| {
                Held::Spatial {
                    folded: Box::new(folded),
                    parent: handle,
                }
            })
        }
        Op::InsideReverse(_)
        | Op::OutsideReverse(_)
        | Op::Crimp(_)
        | Op::Tuck(_)
        | Op::Petal(_)
        | Op::RabbitEar(_)
        | Op::Swivel(_)
        | Op::OpenSink(_)
        | Op::ClosedSink(_)
        | Op::Unsink(_)
        | Op::Squash(_) => settle(
            crate::spatial::compound::PlacedCompound::new(parent, op, choices)
                .and_then(|s| s.land()),
        )?
        .map(|folded| Held::PlacedCompound {
            folded: Box::new(folded),
            parent: handle,
        }),
        Op::Turn { axis } => view(parent.turn_over_about(*axis)),
        Op::Rotate { rotate } => view(parent.rotate(rotate.angle()?)),
        Op::Rotate3d { turn } => match parent.turned_3d(turn.turn()?) {
            Ok(state) => view(state),
            Err(refusal) => Err(refusal.into()),
        },
        Op::CpJump(jump) => land_jump(StateRef::Spatial(parent), handle, jump),
        Op::Unfold(_) | Op::Refold(_) | Op::AdjustOrder(_) | Op::Collapse(_) => {
            Err(placed_parent(op))
        }
    })
}

/// What the op's fold would move, and whether it folds or precreases.
fn analysis(
    parent: &State,
    op: &Op,
    choices: &Choices,
) -> Result<Result<(FoldAnalysis, ActionKind), Refusal>, BridgeError> {
    analysis_of(parent, op, settle(resolve(parent, op, choices))?)
}

/// [`analysis`] of an op already resolved.
fn analysis_of(
    parent: &State,
    op: &Op,
    resolved: Result<Resolved, Refusal>,
) -> Result<Result<(FoldAnalysis, ActionKind), Refusal>, BridgeError> {
    Ok(match resolved {
        Ok(Resolved::Anchored { fold, kind }) => parent
            .analyse_anchored(&fold)
            .map(|analysis| (analysis, kind))
            .map_err(|refused| anchored_refusal(refused, kind)),
        Ok(Resolved::Plain { fold, kind }) => parent
            .analyse_fold(&fold)
            .map(|analysis| (analysis, kind))
            .map_err(Refusal::from),
        // A compound fold along one line reads as a plain fold's; any other
        // family's question is its own (`compound_analysis`).
        Ok(Resolved::Compound(compound)) => compound
            .analysis(parent)
            .ok_or_else(|| asks_its_own(op))?
            .map(|analysis| (analysis, ActionKind::Fold)),
        Ok(Resolved::View(_) | Resolved::SpatialView(_) | Resolved::Jump(_)) => {
            return Err(no_plain_fold(op));
        }
        Err(refusal) => Err(refusal),
    })
}

/// An import's summary (plan D14, D16): the crease pattern it brings, by
/// letter. Its diff is empty and it has no layers: it replaces the state
/// before it rather than changing it, so none of its creases is a change to
/// that state's, and nothing folds along a line.
fn imported(state: StateRef<'_>) -> StepSummary {
    StepSummary {
        counts: state.crease_counts(),
        diff: CreaseDiff::default(),
        layers: None,
    }
}

/// The caller asked a plain fold's question of a step that is none: one that
/// moves no paper, or a compound fold whose question is its own.
fn no_plain_fold(op: &Op) -> BridgeError {
    if op.is_compound() {
        asks_its_own(op)
    } else {
        BridgeError::InvalidInput(format!(
            "a {} step moves no paper: there is nothing to analyse",
            op.kind()
        ))
    }
}

/// A refused anchored fold on the wire: each sliver remedy's `use_line` fix
/// carries the step that folds along it (plan D5).
fn anchored_refusal(refused: AnchoredRefused, kind: ActionKind) -> Refusal {
    match refused {
        AnchoredRefused::Line(line) => Refusal::from(line),
        AnchoredRefused::Fold { refused, remedies } => {
            let mut refusal = Refusal::from(refused);
            for fix in &mut refusal.fixes {
                let Fix::UseLine { line, side, step } = fix else {
                    continue;
                };
                *step = remedies
                    .iter()
                    .find(|r| r.line == *line && r.side == *side)
                    .and_then(|r| StoredStep::of(&r.fold, kind == ActionKind::Precrease))
                    .map(Box::new);
            }
            refusal
        }
    }
}

/// A resolved op, a refusal, or (thrown) the caller's mistake.
pub(crate) fn settle<T>(resolved: Result<T, Rejection>) -> Result<Result<T, Refusal>, BridgeError> {
    match resolved {
        Ok(value) => Ok(Ok(value)),
        Err(Rejection::Refused(refusal)) => Ok(Err(refusal)),
        Err(Rejection::Input(error)) => Err(error),
    }
}

/// A state at a glance, flat or 3D: a flat state's as it always was, and a
/// 3D state's with its `spatial` flag and open creases.
pub(crate) fn summary(state: StateRef<'_>) -> Summary {
    match state {
        StateRef::Flat(state) => flat_summary(state),
        StateRef::Spatial(state) => spatial_summary(state),
    }
}

/// A flat state at a glance.
pub(crate) fn flat_summary(state: &State) -> Summary {
    Summary {
        step: state.step(),
        faces: state.faces().len(),
        pairs: state.order().len(),
        creases: crease_counts(state.creases()),
        view: state.view().into(),
        residual: state.residual(),
        sheet: state.sheet().outline().to_vec(),
        crease_marks: state.crease_marks().len(),
        spatial: false,
        open: None,
    }
}

/// A 3D state at a glance: its pairs are the coplanar overlapping ones its
/// order holds, its residual the largest of its planes' walks.
fn spatial_summary(state: &SpatialState) -> Summary {
    let parts = state.parts();
    let mut open = OpenCounts {
        planes: state.planes().len(),
        ..OpenCounts::default()
    };
    for crease in &parts.creases {
        if !parts.open.contains_key(&crease.id) {
            continue;
        }
        match crease.kind {
            CreaseKind::Folded(Letter::Mountain) => open.mountain += 1,
            CreaseKind::Folded(Letter::Valley) => open.valley += 1,
            CreaseKind::Flat(_) | CreaseKind::Border => {}
        }
    }
    Summary {
        step: parts.step,
        faces: parts.faces.len(),
        pairs: parts.order.len(),
        creases: crease_counts(&parts.creases),
        view: parts.home_view(),
        residual: state
            .planes()
            .iter()
            .map(|plane| plane.residual())
            .fold(0.0, f64::max),
        sheet: parts.sheet.outline().to_vec(),
        crease_marks: parts.marks.len(),
        spatial: true,
        open: Some(open),
    }
}

/// Creases by what they are now: `B | M | V | F`.
fn crease_counts(creases: &[oristudio_fold::Crease]) -> CreaseCounts {
    let mut counts = CreaseCounts::default();
    for crease in creases {
        match crease.kind {
            CreaseKind::Border => counts.border += 1,
            CreaseKind::Folded(Letter::Mountain) => counts.mountain += 1,
            CreaseKind::Folded(Letter::Valley) => counts.valley += 1,
            CreaseKind::Flat(_) => counts.flat += 1,
        }
    }
    counts
}
