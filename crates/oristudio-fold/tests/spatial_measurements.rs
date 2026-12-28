//! Measurements Phase 2 of the 3D folds builds on
//! (`implementation-plans/fold-3d-folds.md`, Phase 2: "A 3D scene of a deep
//! stack measured in wasm against the core's budgets; the 3D fold at the
//! face cap measured in wasm"; Risks, "The shared core's budgets"; "Scene
//! payload", "Cost on deep stacks"). Every test here is ignored and asserts
//! nothing about the numbers: each prints them, natively and in wasm.
//!
//! - **The 3D paper core's budgets.** Over every state the random 3D
//!   campaign checks a payload for (`spatial_fold_campaigns.rs`,
//!   `random_3d`: each chain's raised start, each 3D state made, each flat
//!   result read in 3D) and every state of the flat digest sample read in 3D
//!   (`spatial_scene.rs`, `pin_1_over_the_digest_sample`), the scene's
//!   render model is counted as the core counts it before it draws
//!   ([`Counts`], each count beside the TypeScript lines it is written down
//!   from), and judged against each budget. The census, the worst states and
//!   the scene's own cost are printed; then the deepest five flat states are
//!   folded again with one flap raised 90° ([`one_flap_raised`], the case the
//!   plan's Risks name first) and counted. With `ORI_SPATIAL_MEASURE_OUT` set
//!   to a file, the native run writes a sample of the states (their counts
//!   and render models, one JSON object a line); the wasm run logs the same
//!   records, each line starting `MEASURE `. `apps/web`'s
//!   `spatialBudgets.measure.test.ts` checks the counts against the core's
//!   own TypeScript and times its material build and the skins mesh on them.
//! - **The 3D fold at the face cap in wasm.** `spatial_fold_campaigns.rs`'s
//!   `the_3d_fold_with_the_motion_at_the_face_cap`, the same folds of the
//!   same 4,096-face grid state, timed the same way (the fastest of three),
//!   on the clock wasm has under Node; and each 3D state they make counted
//!   as above, its record written (`ORI_SPATIAL_FACE_CAP_OUT` natively,
//!   `MEASURE ` lines in wasm) for the same TypeScript check.
//!
//! The draws of the random 3D campaign and the face-cap state and folds are
//! copies of `spatial_fold_campaigns.rs`'s, which are private to that test
//! crate (a test crate's items cannot be shared but through a module both
//! declare). The copy of the campaign draws is held to the campaign by its
//! digest: [`random_3d`] hashes what `random_3d` there hashes, so the two
//! print the same digest exactly when they made the same states.
//!
//! Native:
//! `cargo test -p oristudio-fold --features kernel --release --test spatial_measurements -- --ignored --nocapture --test-threads=1`.
//! In wasm, V8 under Node:
//! `wasm-pack test --node --release crates/oristudio-fold --features kernel --test spatial_measurements -- --include-ignored --nocapture`.

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};

#[cfg(not(target_arch = "wasm32"))]
use std::time::Instant;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen_test::Instant;

use oristudio_cp::folding3d::{
    FOLDED_3D_CELL_ATTR_STRIDE, FOLDED_3D_FACE_ATTR_STRIDE, Folded3dRenderModel,
};
use oristudio_fold::random::{Op, Outcome, Rng, Sequence, Step};
use oristudio_fold::{
    EdgeId, FoldAngle, FoldParent, Letter, Normalised, Seed, Side, SpatialFold, SpatialFoldReport,
    SpatialParts, SpatialRefused, SpatialState, State, Turn, UpSide, WayReach,
};
use oristudio_geometry::{Line, convex};
use spatial_support::*;
use support::Point;
use thick::{add, dot, sub};

/// A line of the report: stderr natively, the console in wasm.
macro_rules! say {
    ($($t:tt)*) => {{
        #[cfg(target_arch = "wasm32")]
        wasm_bindgen_test::console_log!($($t)*);
        #[cfg(not(target_arch = "wasm32"))]
        eprintln!($($t)*);
    }};
}

fn ms_since(start: Instant) -> f64 {
    start.elapsed().as_secs_f64() * 1e3
}

// ---------------------------------------------------------------------------
// The core's budgets, written down from its TypeScript
// ---------------------------------------------------------------------------

/// Faces and material vertices (`folded3dMaterial.ts`,
/// `prepareSpatialMaterial`: `positions.length > 10_000 ||
/// model.face_count > 5_000` throws "Spatial material budget or schema").
const FACES: u64 = 5_000;
const POSITIONS: u64 = 10_000;
/// Distinct ordered pairs from the cell stacks, and the pairs the cell loop
/// visits, repeats included (`prepareSpatialMaterial`: `++pairs >
/// SPATIAL_ORDER_PAIRS` or `visits > SPATIAL_ORDER_VISITS` throws "Spatial
/// order budget").
const PAIRS: u64 = 250_000;
const PAIR_VISITS: u64 = 8_000_000;
/// The visibility mask's work (`packages/layer-spread/src/spatialVisibility.ts`,
/// `spatialVisibility`: `work > SPATIAL_MASK_BUDGET` throws "Spatial
/// visibility exceeds mask budget"), which `prepareSpatialMaterial` calls next.
const MASK_WORK: u64 = 250_000;
/// Distinct pairs of display layers, and the mask triangles one frame of the
/// GPU plans draws (`prepareSpatialMaterial`: `relations > SPATIAL_RELATIONS
/// || draws > SPATIAL_DRAWS` throws "Spatial draw budget", both counted by
/// `spatialDrawWork`).
const RELATIONS: u64 = 50_000;
const DRAWS: u64 = 2_000_000;
/// The skins mesh, the fallback (`folded3dMesh.ts`,
/// `FOLDED_3D_MESH_VERTEX_BUDGET`; `folded3dMesh` answers `too-large` past it).
const SKIN_VERTICES: u64 = 1_048_576;

/// What the 3D paper core counts of a render model before it draws it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct Counts {
    /// `model.face_count`.
    faces: u64,
    /// `material.positions.length`.
    positions: u64,
    cells: u64,
    /// The deepest cell stack.
    deepest: u64,
    /// The distinct ordered pairs the cell loop writes (`prepareSpatialMaterial`:
    /// for each `i` and each `j` after it, `[stack[j], stack[i]]`, each pair
    /// once): `plane.orders`' lengths, summed.
    pairs: u64,
    /// The pairs it visits to find them, repeats included: per cell whose
    /// stack holds `n > 1` faces, `n(n−1)/2`.
    pair_visits: u64,
    /// `spatialVisibility`'s `work`: the entries its display layers' lists
    /// of blockers hold. Each distinct pair of display layers an ordered pair
    /// stacks counts once (pairs in one layer skipped), as the upper layer's
    /// size on the front and the lower layer's on the back; each plane counts
    /// its larger side (`planeLayers`' `frontEntries` and `backEntries`).
    /// Display layers are `prepareSpatialMaterial`'s `groups`: faces joined
    /// across a material edge with exactly two incident faces, a fold angle
    /// under 1e-7° and one plane.
    mask_work: u64,
    /// The distinct pairs of display layers an order stacks
    /// (`spatialDrawWork`'s `relations`).
    relations: u64,
    /// Material triangles: a ring of `k` vertices is `k − 2` of them
    /// (`triangulateSpreadFace`: earcut, then every collinear vertex earcut
    /// dropped put back by splitting its triangle; flips keep the count).
    triangles: u64,
    /// The mask triangles one frame of the GPU plans draws, at the costlier
    /// side of every plane ([`frame_draws`], `spatialDrawWork`'s `draws`).
    draws: u64,
    /// The mask's face-by-face expansion, which the per-face plans worked
    /// in, for comparison: every face's blockers, and per blocker both
    /// faces' triangles (the draw budget's units before the plans worked a
    /// display layer at a time).
    face_relations: u64,
    face_draws: u64,
    /// The skins mesh's vertices (`folded3dMeshExtent`: every cell ring of
    /// three or more points once per stack slot, two per edge), aux pieces
    /// left out (none of these campaigns' states has a crease mark).
    skin_vertices: u64,
}

impl Counts {
    /// The core's answer, in the order it checks: the error it throws, or
    /// `admitted`.
    fn verdict(&self) -> &'static str {
        if self.positions > POSITIONS || self.faces > FACES {
            "Spatial material budget or schema"
        } else if self.pairs > PAIRS || self.pair_visits > PAIR_VISITS {
            "Spatial order budget"
        } else if self.mask_work > MASK_WORK {
            "Spatial visibility exceeds mask budget"
        } else if self.relations > RELATIONS || self.draws > DRAWS {
            "Spatial draw budget"
        } else {
            "admitted"
        }
    }

    fn json(&self) -> serde_json::Value {
        serde_json::json!({
            "faces": self.faces,
            "positions": self.positions,
            "cells": self.cells,
            "deepest": self.deepest,
            "pairs": self.pairs,
            "pair_visits": self.pair_visits,
            "mask_work": self.mask_work,
            "relations": self.relations,
            "triangles": self.triangles,
            "draws": self.draws,
            "face_relations": self.face_relations,
            "face_draws": self.face_draws,
            "skin_vertices": self.skin_vertices,
        })
    }
}

/// [`Counts`] of a render model.
fn counts(model: &Folded3dRenderModel) -> Counts {
    let material = model
        .material
        .as_ref()
        .unwrap_or_else(|| panic!("a 3D state's render model carries its material"));
    let faces = material.faces.len();
    let plane = |f: usize| model.face_attr[FOLDED_3D_FACE_ATTR_STRIDE * f];
    let key = |a: usize, b: usize| if a < b { (a, b) } else { (b, a) };

    // `groups`: the display layers.
    let mut incidence: HashMap<(usize, usize), Vec<usize>> = HashMap::new();
    for (f, ring) in material.faces.iter().enumerate() {
        for (i, &a) in ring.iter().enumerate() {
            incidence
                .entry(key(a, ring[(i + 1) % ring.len()]))
                .or_default()
                .push(f);
        }
    }
    let mut parent: Vec<usize> = (0..faces).collect();
    let find = |parent: &[usize], mut f: usize| {
        while parent[f] != f {
            f = parent[f];
        }
        f
    };
    for (e, &[a, b]) in material.edges.iter().enumerate() {
        let Some(fs) = incidence.get(&key(a, b)) else {
            continue;
        };
        if fs.len() == 2
            && material.fold_degrees[e].is_some_and(|d| d.abs() < 1e-7)
            && plane(fs[0]) == plane(fs[1])
        {
            let (one, zero) = (find(&parent, fs[1]), find(&parent, fs[0]));
            parent[one] = zero;
        }
    }
    let group: Vec<usize> = (0..faces).map(|f| find(&parent, f)).collect();
    let mut size = vec![0u64; faces];
    let mut layer_triangles = vec![0u64; faces];
    let mut triangles = 0;
    for (f, ring) in material.faces.iter().enumerate() {
        let t = ring.len() as u64 - 2;
        size[group[f]] += 1;
        layer_triangles[group[f]] += t;
        triangles += t;
    }

    // The cell loop, each pair once, and the mask's pairs of display layers.
    let (mut pair_visits, mut deepest, mut skin) = (0u64, 0u64, 0u64);
    let mut written: HashSet<(u32, u32)> = HashSet::new();
    let mut layer_pairs: HashSet<(usize, usize)> = HashSet::new();
    for c in 0..model.cell_count as usize {
        let attr = &model.cell_attr[FOLDED_3D_CELL_ATTR_STRIDE * c..];
        let (ring_len, start, len) = (attr[2] as usize, attr[3] as usize, attr[4] as usize);
        let stack = &model.cell_stack[start..start + len];
        deepest = deepest.max(len as u64);
        if ring_len >= 3 {
            skin += (ring_len * len) as u64;
        }
        // Top first: `stack[i]` lies above `stack[j]` for `i < j`.
        for (i, &above) in stack.iter().enumerate() {
            for &below in &stack[i + 1..] {
                pair_visits += 1;
                if !written.insert((below, above)) {
                    continue;
                }
                let (lower, upper) = (group[below as usize], group[above as usize]);
                if lower != upper {
                    layer_pairs.insert((lower, upper));
                }
            }
        }
    }
    // Each pair of layers puts every face of one under every face of the
    // other, and no two pairs of layers share an entry. The mask holds a
    // pair once per layer, not once per face: per plane, the front's lists
    // gain the upper layer's faces and the back's the lower's.
    let (mut face_relations, mut face_draws) = (0u64, 0u64);
    let mut sides: HashMap<i32, (u64, u64)> = HashMap::new();
    for &(lower, upper) in &layer_pairs {
        face_relations += size[lower] * size[upper];
        face_draws += layer_triangles[lower] * size[upper] + size[lower] * layer_triangles[upper];
        let side = sides.entry(plane(lower)).or_default();
        side.0 += size[upper];
        side.1 += size[lower];
    }
    let mask_work = sides.values().map(|&(front, back)| front.max(back)).sum();
    let plane_of: Vec<i32> = (0..faces).map(plane).collect();
    Counts {
        faces: u64::from(model.face_count),
        positions: material.positions.len() as u64,
        cells: u64::from(model.cell_count),
        deepest,
        pairs: written.len() as u64,
        pair_visits,
        mask_work,
        relations: layer_pairs.len() as u64,
        triangles,
        draws: frame_draws(
            &material.faces,
            &plane_of,
            model.plane_count as usize,
            &group,
            &layer_pairs,
        ),
        face_relations,
        face_draws,
        skin_vertices: skin + 2 * u64::from(model.edge_count),
    }
}

/// One plane's display layers, as `spatialLayers` numbers them: in the order
/// their first faces come, each one's faces in face order, the layers an
/// order puts over each, and whether those pairs close a cycle.
struct PlaneLayers {
    members: Vec<Vec<usize>>,
    upper: Vec<BTreeSet<usize>>,
    cyclic: bool,
}

/// One side of a plane's draw schedule (`spatialDrawPlan.ts`'s
/// `sideSchedule`): each group's faces and mask, each mask's triangles and
/// display layers (sorted), and each face's mask.
struct SideSchedule {
    groups: Vec<(Vec<usize>, usize)>,
    mask_triangles: Vec<u64>,
    mask_layers: Vec<Vec<usize>>,
    mask_of_face: HashMap<usize, usize>,
}

/// `spatialLayerOrder`: each component of a plane's layers (the layers its
/// orders connect), in the order of its first layer; within one, Kahn's
/// sort of `upper` with ready layers in index order, bottom first, and a
/// cycle's layers, which the sort never reaches, after in index order.
fn layer_order(upper: &[BTreeSet<usize>]) -> Vec<Vec<usize>> {
    fn find(root: &mut [usize], mut layer: usize) -> usize {
        while root[layer] != layer {
            root[layer] = root[root[layer]];
            layer = root[layer];
        }
        layer
    }
    let mut root: Vec<usize> = (0..upper.len()).collect();
    for (layer, ups) in upper.iter().enumerate() {
        for &up in ups {
            let (a, b) = (find(&mut root, layer), find(&mut root, up));
            if a != b {
                root[a.max(b)] = a.min(b);
            }
        }
    }
    let mut component_of_root: HashMap<usize, usize> = HashMap::new();
    let mut members: Vec<Vec<usize>> = Vec::new();
    for layer in 0..upper.len() {
        let r = find(&mut root, layer);
        let c = *component_of_root.entry(r).or_insert_with(|| {
            members.push(Vec::new());
            members.len() - 1
        });
        members[c].push(layer);
    }
    let mut indegree = vec![0usize; upper.len()];
    for ups in upper {
        for &up in ups {
            indegree[up] += 1;
        }
    }
    members
        .into_iter()
        .map(|own| {
            let mut ready: Vec<usize> = own.iter().copied().filter(|&l| indegree[l] == 0).collect();
            let mut i = 0;
            while i < ready.len() {
                for &up in &upper[ready[i]] {
                    indegree[up] -= 1;
                    if indegree[up] == 0 {
                        ready.push(up);
                    }
                }
                i += 1;
            }
            if ready.len() < own.len() {
                let placed: HashSet<usize> = ready.iter().copied().collect();
                ready.extend(own.iter().copied().filter(|l| !placed.contains(l)));
            }
            ready
        })
        .collect()
}

/// `sideSchedule`: masks by distinct blocker layers; a face joins the last
/// group if it has the face's mask, or its own layer's latest group if no
/// group after that one holds a layer it may not pass (its own, or one no
/// order relates to it); else it opens a group. Faces come in the plane's
/// face order, which in a material is ascending.
fn side_schedule(
    layers: &PlaneLayers,
    blockers: &[Vec<usize>],
    layer_of: &[usize],
    triangles: &[u64],
) -> SideSchedule {
    let mut mask_ids: HashMap<Vec<usize>, usize> = HashMap::new();
    let mut mask_triangles: Vec<u64> = Vec::new();
    let mut mask_layers: Vec<Vec<usize>> = Vec::new();
    let mask_of: Vec<usize> = blockers
        .iter()
        .map(|ups| {
            let mut sorted = ups.clone();
            sorted.sort_unstable();
            let next = mask_triangles.len();
            *mask_ids.entry(sorted.clone()).or_insert_with(|| {
                mask_triangles.push(
                    ups.iter()
                        .flat_map(|&up| &layers.members[up])
                        .map(|&f| triangles[f])
                        .sum(),
                );
                mask_layers.push(sorted);
                next
            })
        })
        .collect();
    let related = |a: usize, b: usize| layers.upper[a].contains(&b) || layers.upper[b].contains(&a);
    let mut order: Vec<usize> = layers.members.iter().flatten().copied().collect();
    order.sort_unstable();

    let mut groups: Vec<(Vec<usize>, usize)> = Vec::new();
    let mut group_layers: Vec<HashSet<usize>> = Vec::new();
    let mut remaining: Vec<usize> = layers.members.iter().map(Vec::len).collect();
    let mut latest: HashMap<usize, usize> = HashMap::new();
    let mut blocked: HashSet<usize> = HashSet::new();
    let mut mask_of_face = HashMap::new();
    for face in order {
        let layer = layer_of[face];
        let mask = mask_of[layer];
        mask_of_face.insert(face, mask);
        let own = latest.get(&layer).copied();
        let group = match groups.len().checked_sub(1) {
            Some(last) if groups[last].1 == mask => last,
            _ => match own {
                Some(g) if !blocked.contains(&layer) && groups[g].1 == mask => g,
                _ => {
                    groups.push((Vec::new(), mask));
                    group_layers.push(HashSet::new());
                    groups.len() - 1
                }
            },
        };
        groups[group].0.push(face);
        if group_layers[group].insert(layer) {
            for (&open, &at) in &latest {
                if at < group && (open == layer || !related(open, layer)) {
                    blocked.insert(open);
                }
            }
        }
        if latest.get(&layer) != Some(&group) {
            latest.insert(layer, group);
            blocked.remove(&layer);
        }
        remaining[layer] -= 1;
        if remaining[layer] == 0 {
            latest.remove(&layer);
            blocked.remove(&layer);
        }
    }
    SideSchedule {
        groups,
        mask_triangles,
        mask_layers,
        mask_of_face,
    }
}

/// `spatialRankFields.ts`'s band: the ranks one rank field tells apart.
const RANK_BAND: usize = 30;

/// A rank field as the count sees it: the triangles a load draws, and its
/// draws (a call each: the band's layers, and one for every layer over it).
struct RankField {
    triangles: u64,
    draws: u64,
}

/// `spatialMaskRuns`: the index runs a mask takes on the GPU, which lays a
/// plane's layers out whole in [`layer_order`] (`position`, each layer's
/// place there): one per run of layers next to each other.
fn mask_runs(mask: &[usize], position: &[usize]) -> u64 {
    let mut at: Vec<usize> = mask.iter().map(|&l| position[l]).collect();
    at.sort_unstable();
    at.iter()
        .enumerate()
        .filter(|&(i, &p)| i == 0 || p != at[i - 1] + 1)
        .count() as u64
}

/// `spatialRankFields`, for counting: per side, each mask's rank field (an
/// index into `fields`), or `None`, and its index runs. A mask may test a
/// field when its layers are exactly the top ones of their component in that
/// side's order (on the back, turned over): ranked at or over
/// `s = n − |mask|`. Its field is the component's band of ranks from
/// `30 ⌊(s − 1) / 30⌋` up, drawing every layer from there to the top. A
/// cyclic plane has none.
fn rank_fields(
    plane: &PlaneLayers,
    sides: &[SideSchedule; 2],
    triangles: &[u64],
    fields: &mut Vec<RankField>,
) -> PlaneRanks {
    let components = layer_order(&plane.upper);
    let mut component = vec![0usize; plane.upper.len()];
    let mut position = vec![0usize; plane.upper.len()];
    for (i, &layer) in components.iter().flatten().enumerate() {
        position[layer] = i;
    }
    for (c, own) in components.iter().enumerate() {
        for &layer in own {
            component[layer] = c;
        }
    }
    let runs = [0, 1].map(|s| {
        sides[s]
            .mask_layers
            .iter()
            .map(|mask| mask_runs(mask, &position))
            .collect()
    });
    if plane.cyclic {
        let tests = [0, 1].map(|s| vec![None; sides[s].mask_layers.len()]);
        return PlaneRanks { tests, runs };
    }
    let layer_triangles: Vec<u64> = plane
        .members
        .iter()
        .map(|faces| faces.iter().map(|&f| triangles[f]).sum())
        .collect();
    let tests = [0, 1].map(|s| {
        let ordered: Vec<Vec<usize>> = components
            .iter()
            .map(|own| {
                if s == 0 {
                    own.clone()
                } else {
                    own.iter().rev().copied().collect()
                }
            })
            .collect();
        let mut rank = vec![0usize; plane.upper.len()];
        for own in &ordered {
            for (r, &layer) in own.iter().enumerate() {
                rank[layer] = r;
            }
        }
        let mut field_of: HashMap<(usize, usize), usize> = HashMap::new();
        sides[s]
            .mask_layers
            .iter()
            .map(|mask| {
                let &first = mask.first()?;
                let c = component[first];
                let own = &ordered[c];
                let s0 = own.len() - mask.len();
                if mask.iter().any(|&l| component[l] != c || rank[l] < s0) {
                    return None;
                }
                let foot = (s0 - 1) / RANK_BAND * RANK_BAND;
                Some(*field_of.entry((c, foot)).or_insert_with(|| {
                    fields.push(RankField {
                        triangles: own[foot..].iter().map(|&l| layer_triangles[l]).sum(),
                        draws: ((own.len() - foot).min(RANK_BAND)
                            + usize::from(own.len() > foot + RANK_BAND))
                            as u64,
                    });
                    fields.len() - 1
                }))
            })
            .collect()
    });
    PlaneRanks { tests, runs }
}

/// A plane's masks as the ink sees them, per side: each mask's rank field,
/// if it may test one, and its index runs.
struct PlaneRanks {
    tests: [Vec<Option<usize>>; 2],
    runs: [Vec<u64>; 2],
}

/// What one owner's runs of creases cost on each side of its plane
/// (`spatialInkRank.ts`'s `SpatialInkOwnerWork`): its masks' triangles and
/// index runs, and the field it may test instead.
struct OwnerWork {
    plane: usize,
    masks: [u64; 2],
    runs: [u64; 2],
    fields: [Option<usize>; 2],
}

/// `spatialInkSchedule`, for counting: the mask triangles the ink draws per
/// plane and side. A run with one owner that may test a field on a side
/// belongs to that plane and side's window of runs testing the same field,
/// which loads it once if that draws fewer triangles than their masks and no
/// more calls (a clear and its draws, against a clear and a call per index
/// run of each run's mask); a run that may load a field on either side of
/// another plane ends every other plane's windows, and one of the same plane
/// testing another field on that side ends that side's. Every other run
/// draws its owners' masks.
fn ink_schedule(
    runs: &[Vec<usize>],
    owners: &[OwnerWork],
    fields: &[RankField],
    plane_count: usize,
) -> Vec<[u64; 2]> {
    struct Window {
        field: usize,
        masks: u64,
        calls: u64,
        at: usize,
    }
    let cost = |w: &Window| {
        let load = &fields[w.field];
        // A clear and its draws, no more calls than the window's masks take.
        if load.triangles < w.masks && load.draws < w.calls {
            load.triangles
        } else {
            w.masks
        }
    };
    let mut ink = vec![[0u64; 2]; plane_count];
    let mut open: HashMap<(usize, usize), Window> = HashMap::new();
    let (mut loading, mut streak_plane, mut streak_start) = (0usize, usize::MAX, 0usize);
    for run in runs {
        let only = (run.len() == 1).then(|| &owners[run[0]]);
        let Some(o) = only.filter(|o| o.fields.iter().any(Option::is_some)) else {
            for &owner in run {
                let o = &owners[owner];
                ink[o.plane][0] += o.masks[0];
                ink[o.plane][1] += o.masks[1];
            }
            continue;
        };
        if o.plane != streak_plane {
            streak_plane = o.plane;
            streak_start = loading;
        }
        let at = loading;
        loading += 1;
        for (side, (&field, (&masks, &runs))) in
            o.fields.iter().zip(o.masks.iter().zip(&o.runs)).enumerate()
        {
            let Some(field) = field else {
                ink[o.plane][side] += masks;
                continue;
            };
            let key = (o.plane, side);
            let extends = open
                .get(&key)
                .is_some_and(|w| w.field == field && w.at >= streak_start);
            if extends {
                let w = open.get_mut(&key).expect("an open window");
                w.masks += masks;
                w.calls += 1 + runs;
                w.at = at;
            } else {
                if let Some(w) = open.remove(&key) {
                    ink[o.plane][side] += cost(&w);
                }
                let calls = 1 + runs;
                open.insert(
                    key,
                    Window {
                        field,
                        masks,
                        calls,
                        at,
                    },
                );
            }
        }
    }
    for ((plane, side), w) in &open {
        ink[*plane][*side] += cost(w);
    }
    ink
}

/// [`Counts::draws`], written down from `spatialDrawWork`: per plane and
/// side, each draw group masks once with its blockers' triangles, and the
/// runs of creases (the ring edges in face order, each face's followed by
/// one of its own where its aux pieces would draw, a hinge drawn once with
/// an owner per incident face, `spatialInkOwnership`) are masked as
/// [`ink_schedule`] has them: by their owners' masks, or by a window's one
/// load of a rank field ([`rank_fields`]). An owner on a cyclic plane is
/// charged that plane's survivor coverage. The sum takes each plane's
/// costlier side.
fn frame_draws(
    rings: &[Vec<usize>],
    plane_of: &[i32],
    plane_count: usize,
    group: &[usize],
    layer_pairs: &HashSet<(usize, usize)>,
) -> u64 {
    let faces = rings.len();
    let triangles: Vec<u64> = rings.iter().map(|r| r.len() as u64 - 2).collect();
    let mut layer_of = vec![usize::MAX; faces];
    let mut planes: Vec<PlaneLayers> = (0..plane_count)
        .map(|_| PlaneLayers {
            members: Vec::new(),
            upper: Vec::new(),
            cyclic: false,
        })
        .collect();
    let mut layer_of_root: HashMap<usize, usize> = HashMap::new();
    for f in 0..faces {
        let plane = &mut planes[plane_of[f] as usize];
        let layer = *layer_of_root.entry(group[f]).or_insert_with(|| {
            plane.members.push(Vec::new());
            plane.upper.push(BTreeSet::new());
            plane.members.len() - 1
        });
        plane.members[layer].push(f);
        layer_of[f] = layer;
    }
    for &(lower, upper) in layer_pairs {
        planes[plane_of[lower] as usize].upper[layer_of[lower]].insert(layer_of[upper]);
    }
    for plane in &mut planes {
        let mut indegree = vec![0usize; plane.upper.len()];
        for ups in &plane.upper {
            for &u in ups {
                indegree[u] += 1;
            }
        }
        let mut ready: Vec<usize> = (0..indegree.len()).filter(|&l| indegree[l] == 0).collect();
        let mut i = 0;
        while i < ready.len() {
            for &u in &plane.upper[ready[i]] {
                indegree[u] -= 1;
                if indegree[u] == 0 {
                    ready.push(u);
                }
            }
            i += 1;
        }
        plane.cyclic = ready.len() != plane.upper.len();
    }

    // Each plane's two sides, their coverage, and each face's owner.
    let schedules: Vec<[SideSchedule; 2]> = planes
        .iter()
        .map(|plane| {
            let mut lower = vec![Vec::new(); plane.upper.len()];
            for (l, ups) in plane.upper.iter().enumerate() {
                for &u in ups {
                    lower[u].push(l);
                }
            }
            let upper: Vec<Vec<usize>> = plane
                .upper
                .iter()
                .map(|s| s.iter().copied().collect())
                .collect();
            [
                side_schedule(plane, &upper, &layer_of, &triangles),
                side_schedule(plane, &lower, &layer_of, &triangles),
            ]
        })
        .collect();
    let fill: Vec<[u64; 2]> = schedules
        .iter()
        .map(|sides| {
            sides
                .each_ref()
                .map(|s| s.groups.iter().map(|&(_, m)| s.mask_triangles[m]).sum())
        })
        .collect();
    let mut fields: Vec<RankField> = Vec::new();
    let ranks: Vec<PlaneRanks> = planes
        .iter()
        .zip(&schedules)
        .map(|(plane, sides)| rank_fields(plane, sides, &triangles, &mut fields))
        .collect();
    let coverage: Vec<[u64; 2]> = schedules
        .iter()
        .map(|sides| {
            sides.each_ref().map(|s| {
                s.groups
                    .iter()
                    .map(|(members, m)| {
                        s.mask_triangles[*m] + members.iter().map(|&f| triangles[f]).sum::<u64>()
                    })
                    .sum()
            })
        })
        .collect();
    let mut owner_ids: HashMap<(usize, usize, usize), usize> = HashMap::new();
    let mut owners: Vec<OwnerWork> = Vec::new();
    let owner_of: Vec<usize> = (0..faces)
        .map(|f| {
            let p = plane_of[f] as usize;
            let masks = [0, 1].map(|s| schedules[p][s].mask_of_face[&f]);
            *owner_ids.entry((p, masks[0], masks[1])).or_insert_with(|| {
                let cyclic = planes[p].cyclic;
                owners.push(OwnerWork {
                    plane: p,
                    masks: [0, 1].map(|s| {
                        schedules[p][s].mask_triangles[masks[s]]
                            + if cyclic { coverage[p][s] } else { 0 }
                    }),
                    runs: [0, 1].map(|s| ranks[p].runs[s][masks[s]]),
                    fields: [0, 1].map(|s| ranks[p].tests[s][masks[s]]),
                });
                owners.len() - 1
            })
        })
        .collect();

    // The ring edges as the mesh writes them, each face's followed by one
    // where its aux pieces would be (vertices of their own, so owned by the
    // face alone), their owners, and their runs.
    let key = |a: usize, b: usize| if a < b { (a, b) } else { (b, a) };
    let mut edges: Vec<((usize, usize), usize)> = Vec::new();
    for (f, ring) in rings.iter().enumerate() {
        for (i, &a) in ring.iter().enumerate() {
            edges.push((key(a, ring[(i + 1) % ring.len()]), f));
        }
        edges.push(((usize::MAX - 2 * f - 1, usize::MAX - 2 * f), f));
    }
    let mut incident: HashMap<(usize, usize), Vec<usize>> = HashMap::new();
    for &(k, f) in &edges {
        let fs = incident.entry(k).or_default();
        if !fs.contains(&f) {
            fs.push(f);
        }
    }
    let mut seen: HashSet<(usize, usize)> = HashSet::new();
    let rows: Vec<Option<Vec<usize>>> = edges
        .iter()
        .map(|&(k, f)| {
            let fs = &incident[&k];
            if !fs.iter().any(|&g| plane_of[g] != plane_of[f]) {
                Some(vec![f])
            } else if seen.insert(k) {
                Some(fs.clone())
            } else {
                None
            }
        })
        .collect();
    let mut runs: Vec<(usize, Vec<usize>)> = Vec::new();
    for (e, row) in rows.iter().enumerate() {
        let Some(row) = row else { continue };
        let row: Vec<usize> = row.iter().map(|&f| owner_of[f]).collect();
        match runs.last_mut() {
            Some((end, owners)) if *end + 1 == e && *owners == row => *end = e,
            _ => runs.push((e, row)),
        }
    }
    let runs: Vec<Vec<usize>> = runs.into_iter().map(|(_, owners)| owners).collect();
    let ink = ink_schedule(&runs, &owners, &fields, plane_count);
    fill.iter()
        .zip(&ink)
        .map(|(fill, ink)| (fill[0] + ink[0]).max(fill[1] + ink[1]))
        .sum()
}

// ---------------------------------------------------------------------------
// The states
// ---------------------------------------------------------------------------

/// A state counted: which campaign, where it was made, how, and its counts.
#[derive(Debug, Clone)]
struct Measured {
    campaign: &'static str,
    label: String,
    how: String,
    counts: Counts,
    scene_ms: f64,
    /// A flat digest-sample state's seed, sequence and step.
    flat_at: Option<(u64, u64, usize)>,
}

/// The ops a flat sequence landed or viewed up to `steps`, in a phrase.
fn flat_history(state: &State, ops: &[&'static str]) -> String {
    let outline = state.sheet().outline().len();
    let mut tally: BTreeMap<&str, usize> = BTreeMap::new();
    for op in ops {
        *tally.entry(op).or_default() += 1;
    }
    let ops: Vec<String> = tally.iter().map(|(op, n)| format!("{op} ×{n}")).collect();
    format!(
        "a {outline}-cornered sheet; {}; {} faces flat",
        ops.join(", "),
        state.faces().len()
    )
}

fn op_name(op: &Op) -> &'static str {
    match op {
        Op::Fold(_) => "fold",
        Op::Precrease(_) => "precrease",
        Op::TurnOver => "turn over",
        Op::Rotate(_) => "rotate",
    }
}

/// Every state of the flat digest sample (seeds 2 to 5, `sequences`
/// sequences each, 12 steps, at most 160 faces: the states
/// `pin_1_over_the_digest_sample` reads in 3D), read in 3D.
fn flat_in_3d(
    sequences: u64,
    mut each: impl FnMut((u64, u64, usize), String, String, &SpatialState),
) {
    for seed in 2..6u64 {
        for sequence in 0..sequences {
            let drawn = flat_sequence(seed, sequence);
            let mut ops = Vec::new();
            for (step, drawn) in drawn.enumerate() {
                let state = match &drawn.outcome {
                    Outcome::Landed(folded) => &folded.state,
                    Outcome::Viewed(state) => state,
                    Outcome::Refused(_) => continue,
                };
                ops.push(op_name(&drawn.op));
                let label = format!("seed {seed}, sequence {sequence}, step {step}");
                let as_3d = SpatialState::make(SpatialParts::from_state(state))
                    .unwrap_or_else(|e| panic!("{label}: Edit's gate refuses it: {e}"));
                each(
                    (seed, sequence, step),
                    label,
                    flat_history(state, &ops),
                    &as_3d,
                );
            }
        }
    }
}

/// The digest campaign's `sequence` of `seed`: 12 steps, at most 160 faces.
fn flat_sequence(seed: u64, sequence: u64) -> Sequence {
    let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
    Sequence::new(named, 12, 160).unwrap_or_else(|e| panic!("{e}"))
}

/// The plan's first case (Risks, "The shared core's budgets": "a deep flat
/// model with one flap raised"): up to three 3D states of `flat`, each with
/// one flap raised 90°, the fold drawn as the flat campaign draws its folds
/// (`random::plain_fold`, from a generator of its own) and kept when its
/// seed is a depth seed, cut to the one layer on top there.
fn one_flap_raised(flat: &State) -> Vec<(String, SpatialState)> {
    let mut rng = Rng::new(0x0f1a_9000);
    let mut raised = Vec::new();
    for _ in 0..60 {
        if raised.len() == 3 {
            break;
        }
        let Some(op) = oristudio_fold::random::plain_fold(flat, &mut rng) else {
            continue;
        };
        let Seed::Depth { at, .. } = op.seed else {
            continue;
        };
        let op = op.with_seed(Seed::Depth { at, layers: 1 });
        let Some(raise) = SpatialFold::from_plain(flat, &op, turn(90.0)) else {
            continue;
        };
        let Ok(landed) = FoldParent::Flat(flat).fold(&raise) else {
            continue;
        };
        if let Normalised::Spatial(state) = landed.state {
            let how = format!(
                "the top layer at the sheet point ({:.3}, {:.3}) raised 90°, {} faces moving",
                at[0],
                at[1],
                landed.report.fold.analysis.moving.len()
            );
            raised.push((how, state));
        }
    }
    raised
}

/// Every step of the digest campaign's first `sequences` sequences per seed,
/// in order, with its seed and sequence (`spatial_fold_campaigns.rs`,
/// `campaign`).
fn campaign(sequences: u64, mut each: impl FnMut(u64, u64, &Step)) {
    for seed in 2..6u64 {
        for sequence in 0..sequences {
            let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
            let drawn = Sequence::new(named, 12, 160).unwrap_or_else(|e| panic!("{e}"));
            for step in drawn {
                each(seed, sequence, &step);
            }
        }
    }
}

/// The random 3D campaign's states (`spatial_fold_campaigns.rs`,
/// `random_3d`, the same draws in the same order with none of its checks):
/// each chain's raised start, each 3D state made and each flat result read
/// in 3D. Returns the campaign's digest, which `random_3d` prints.
fn random_3d(sequences: u64, mut each: impl FnMut(String, String, &SpatialState)) -> u64 {
    let mut hasher = DefaultHasher::new();
    let mut rng = Rng::new(0x3d_3d_3d);
    campaign(sequences, |seed, sequence, step| {
        let (Op::Fold(op), Outcome::Landed(_)) = (&step.op, &step.outcome) else {
            return;
        };
        if !rng.chance(0.25) {
            return;
        }
        let by = drawn_turn(&mut rng, 1.0, 179.0);
        let Some(raise) = SpatialFold::from_plain(&step.parent, op, by) else {
            return;
        };
        let Ok(landed) = FoldParent::Flat(&step.parent).fold(&raise) else {
            return;
        };
        let Normalised::Spatial(mut state) = landed.state else {
            return;
        };
        let at = format!(
            "seed {seed}, sequence {sequence}, step {}",
            step.parent.step() + 1
        );
        let mut how = format!(
            "the flat state before step {} ({} faces) with that step's fold raised {:.2}°",
            step.parent.step() + 1,
            step.parent.faces().len(),
            by.degrees()
        );
        each(format!("{at} raised"), how.clone(), &state);
        let mut depth = 0;
        for draw in 1..=8 {
            if depth == 3 {
                break;
            }
            let Some(Drawn { kind, op }) = drawn_fold(&state, &mut rng) else {
                continue;
            };
            let turned = op.as_ref().map_or(0.0, |op| op.turn.degrees());
            let outcome = op.and_then(|op| {
                format!("{op:?}").hash(&mut hasher);
                FoldParent::Spatial(&state).fold(&op)
            });
            match outcome {
                Ok(landed) => {
                    depth += 1;
                    format!("{:?}", landed.report).hash(&mut hasher);
                    how = format!("{how}; then a {kind} fold by {turned:.2}°");
                    match landed.state {
                        Normalised::Spatial(next) => {
                            format!("{:?}", next.parts()).hash(&mut hasher);
                            each(format!("{at} draw {draw}"), how.clone(), &next);
                            state = next;
                        }
                        Normalised::Flat {
                            state: flat,
                            rebase,
                        } => {
                            format!("{:?} {rebase:?}", flat.parts()).hash(&mut hasher);
                            let as_3d = SpatialState::make(SpatialParts::from_state(&flat))
                                .unwrap_or_else(|e| panic!("{at}: Edit's gate refuses it: {e}"));
                            each(
                                format!("{at} draw {draw}, flat"),
                                format!("{how}, landing flat"),
                                &as_3d,
                            );
                            break;
                        }
                    }
                }
                Err(refused) => {
                    format!("{refused:?}").hash(&mut hasher);
                }
            }
        }
    });
    hasher.finish()
}

/// A turn of `degrees` drawn uniformly in `[least, most]`, to the unit.
fn drawn_turn(rng: &mut Rng, least: f64, most: f64) -> Turn {
    turn(least + (most - least) * rng.next_f64())
}

/// A drawn fold of a 3D state (`spatial_fold_campaigns.rs`, `Drawn`).
struct Drawn {
    kind: &'static str,
    op: Result<SpatialFold, SpatialRefused>,
}

/// `spatial_fold_campaigns.rs`'s `drawn_fold`, draw for draw.
fn drawn_fold(state: &SpatialState, rng: &mut Rng) -> Option<Drawn> {
    let parts = state.parts();
    let open: Vec<EdgeId> = parts.open.keys().copied().collect();
    if rng.chance(0.2)
        && let Some(edge) = rng.pick(&open)
    {
        let crease = parts.creases.iter().find(|c| c.id == edge)?;
        let [a, b] = crease.vertices.map(|v| parts.vertices[v.0 as usize]);
        let mid = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
        let beside = rng.chance(0.5);
        let on = if beside {
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let length = dx.hypot(dy);
            let sign = if rng.chance(0.5) { 1.0 } else { -1.0 };
            let off = 1e-3 * sign / length;
            [mid[0] - dy * off, mid[1] + dx * off]
        } else {
            let planes: Vec<usize> = parts
                .faces
                .iter()
                .enumerate()
                .filter(|(_, face)| {
                    let n = face.ring.len();
                    (0..n).any(|i| {
                        let side = [face.ring[i], face.ring[(i + 1) % n]];
                        side == crease.vertices || side == [crease.vertices[1], crease.vertices[0]]
                    })
                })
                .map(|(f, _)| state.plane_of()[f])
                .collect();
            let near: Vec<usize> = (0..parts.faces.len())
                .filter(|&f| planes.contains(&state.plane_of()[f]))
                .collect();
            let f = rng.pick(&near)?;
            let ring: Vec<Point> = parts.faces[f]
                .ring
                .iter()
                .map(|v| parts.vertices[v.0 as usize])
                .collect();
            convex::centroid(&ring)?
        };
        let full = i64::from(FoldAngle::FULL_UNITS);
        let target = if rng.chance(0.2) {
            [-full, 0, full][rng.below(3)]
        } else {
            ((rng.next_f64() * 2.0 - 1.0) * full as f64).round() as i64
        };
        return Some(Drawn {
            kind: if beside {
                "stands beside"
            } else {
                "stands clicked"
            },
            op: FoldParent::Spatial(state)
                .crease_fold(on, mid, target)
                .map(|op| op.with_up(UpSide::Front)),
        });
    }
    let (kind, op) = if rng.chance(0.25) {
        ("through", drawn_through(state, rng)?)
    } else {
        ("line", drawn_line(state, rng)?)
    };
    let by = if rng.chance(0.3) {
        Turn::FULL
    } else {
        drawn_turn(rng, 1.0, 179.0)
    };
    Some(Drawn {
        kind,
        op: Ok(SpatialFold { turn: by, ..op }),
    })
}

/// `spatial_fold_campaigns.rs`'s `drawn_through`, draw for draw.
fn drawn_through(state: &SpatialState, rng: &mut Rng) -> Option<SpatialFold> {
    let parts = state.parts();
    let n = parts.faces.len();
    let (f, g) = (rng.below(n), rng.below(n));
    if state.plane_of()[f] == state.plane_of()[g] {
        return None;
    }
    let frame = state.plane_view_of(parts.faces[g].id)?.frame();
    let pose = state.poses()[f];
    let normal = pose.normal();
    let point = pose.apply2(parts.vertices[parts.faces[f].ring.first()?.0 as usize]);
    let (a, b) = (dot(normal, frame.u), dot(normal, frame.v));
    let length = a.hypot(b);
    if length < 1e-3 {
        return None;
    }
    let line = Line::new(
        [a / length, b / length],
        dot(normal, sub(point, frame.origin)) / length,
    )?;
    let ring: Vec<Point> = parts.faces[g]
        .ring
        .iter()
        .map(|v| parts.vertices[v.0 as usize])
        .collect();
    let on = convex::centroid(&ring)?;
    let side = if rng.chance(0.5) {
        Side::Positive
    } else {
        Side::Negative
    };
    let letter = if rng.chance(0.5) {
        Letter::Valley
    } else {
        Letter::Mountain
    };
    Some(
        SpatialFold::new(on, line, side, letter, Turn::FULL)
            .with_seed(Seed::All)
            .with_up(UpSide::Front),
    )
}

/// `spatial_fold_campaigns.rs`'s `drawn_line`, draw for draw.
fn drawn_line(state: &SpatialState, rng: &mut Rng) -> Option<SpatialFold> {
    let parts = state.parts();
    let f = rng.below(parts.faces.len());
    let view = state.plane_view_of(parts.faces[f].id)?;
    let images: Vec<Point> = view.vertex_images().iter().map(|&(_, p)| p).collect();
    let (a, b) = (rng.pick(&images)?, rng.pick(&images)?);
    if (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-2 {
        return None;
    }
    let line = Line::from_points(a, b)?;
    let ring: Vec<Point> = parts.faces[f]
        .ring
        .iter()
        .map(|v| parts.vertices[v.0 as usize])
        .collect();
    let on = convex::centroid(&ring)?;
    let side = if rng.chance(0.5) {
        Side::Positive
    } else {
        Side::Negative
    };
    let letter = if rng.chance(0.5) {
        Letter::Valley
    } else {
        Letter::Mountain
    };
    Some(
        SpatialFold::new(on, line, side, letter, Turn::FULL)
            .with_seed(Seed::All)
            .with_up(UpSide::Front),
    )
}

// ---------------------------------------------------------------------------
// The census
// ---------------------------------------------------------------------------

/// One record of the sample: a state's counts, the core's predicted answer
/// and its render model, for `spatialBudgets.measure.test.ts`.
fn record(measured: &Measured, model: &Folded3dRenderModel) -> String {
    serde_json::json!({
        "campaign": measured.campaign,
        "label": measured.label,
        "how": measured.how,
        "counts": measured.counts.json(),
        "verdict": measured.counts.verdict(),
        "render": model,
    })
    .to_string()
}

/// A state's scene timed (the fastest of three) and counted, printed, and its
/// record written to `sink`.
fn scene_record(
    campaign: &'static str,
    label: &str,
    how: String,
    state: &SpatialState,
    sink: &mut Sink,
) {
    let (scene_ms, scene_runs, scene) = fastest(|| state.scene());
    let block = match scene {
        Ok(scene) => scene.spatial,
        Err(e) => {
            say!("  {label}: the scene is refused as {}", e.code());
            return;
        }
    };
    let Some(block) = block else {
        say!("  {label}: the scene has no 3D block");
        return;
    };
    let counts = counts(&block.render);
    say!(
        "  {label}: {how}; the scene {scene_ms:.2} ms {scene_runs:.2?}; {counts:?}; {}",
        counts.verdict()
    );
    let measured = Measured {
        campaign,
        label: label.to_string(),
        how,
        counts,
        scene_ms,
        flat_at: None,
    };
    sink.write(&record(&measured, &block.render));
}

/// Where records go: natively a file, when the variable the sink is named by
/// names one; in wasm the console.
struct Sink {
    #[cfg(not(target_arch = "wasm32"))]
    file: Option<std::io::BufWriter<std::fs::File>>,
}

impl Sink {
    #[cfg(not(target_arch = "wasm32"))]
    fn new(variable: &str) -> Sink {
        let file = std::env::var_os(variable).map(|path| {
            std::io::BufWriter::new(
                std::fs::File::create(&path)
                    .unwrap_or_else(|e| panic!("{}: {e}", path.to_string_lossy())),
            )
        });
        Sink { file }
    }

    #[cfg(target_arch = "wasm32")]
    fn new(_variable: &str) -> Sink {
        Sink {}
    }

    fn write(&mut self, line: &str) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(file) = &mut self.file {
            use std::io::Write;
            writeln!(file, "{line}").unwrap_or_else(|e| panic!("{e}"));
        }
        #[cfg(target_arch = "wasm32")]
        wasm_bindgen_test::console_log!("MEASURE {line}");
    }
}

/// The sample: every how-many-th state, under [`NEAR`] ordered pairs and
/// mask work so that its lines stay short ...
const SAMPLE_EVERY: usize = 211;
/// ... every state the core refuses, and the [`WORST`] it admits nearest
/// its order and mask budgets: the counts' boundary.
const NEAR: u64 = 100_000;
/// How many of the worst are printed, and sampled at the boundary.
const WORST: usize = 5;

/// Whether state `index` with `counts` may be in the sample.
fn may_sample(index: usize, counts: &Counts) -> bool {
    let near = counts.pair_visits >= NEAR || counts.mask_work >= NEAR;
    index.is_multiple_of(SAMPLE_EVERY) || near || counts.verdict() != "admitted"
}

/// The [`WORST`] largest values seen so far, smallest first. A state whose
/// value enters them may be among the worst at the end, so its model is kept
/// even when it is not near a budget; ties go to the earlier state, as the
/// final sort's do.
#[derive(Default)]
struct Leaders(Vec<u64>);

impl Leaders {
    fn enters(&mut self, value: u64) -> bool {
        if self.0.len() == WORST && value <= self.0[0] {
            return false;
        }
        let at = self.0.partition_point(|&v| v < value);
        self.0.insert(at, value);
        if self.0.len() > WORST {
            self.0.remove(0);
        }
        true
    }
}

/// The census over both campaigns, `sequences` per seed: printed, and the
/// sample written to `sink`.
fn census(sequences: u64, sink: &mut Sink) {
    let mut all: Vec<Measured> = Vec::new();
    let mut models: HashMap<usize, Folded3dRenderModel> = HashMap::new();
    let mut aux_pieces = 0usize;
    let mut scene_total = 0.0;
    let (mut pair_leaders, mut work_leaders) = (Leaders::default(), Leaders::default());
    let mut measure = |campaign: &'static str,
                       flat_at: Option<(u64, u64, usize)>,
                       label: String,
                       how: String,
                       state: &SpatialState| {
        let start = Instant::now();
        let scene = state
            .scene()
            .unwrap_or_else(|e| panic!("{label}: no scene ({}): {e}", e.code()));
        let scene_ms = ms_since(start);
        scene_total += scene_ms;
        let block = scene
            .spatial
            .unwrap_or_else(|| panic!("{label}: a 3D state's scene has its block"));
        aux_pieces += block.aux_lines.faces.len();
        let counts = counts(&block.render);
        let index = all.len();
        // `|`, not `||`: both leaders see every admitted state.
        let leads = counts.verdict() == "admitted"
            && (pair_leaders.enters(counts.pairs) | work_leaders.enters(counts.mask_work));
        if may_sample(index, &counts) || leads {
            models.insert(index, block.render);
        }
        all.push(Measured {
            campaign,
            label,
            how,
            counts,
            scene_ms,
            flat_at,
        });
    };
    let digest = random_3d(sequences, |label, how, state| {
        measure("3d", None, label, how, state);
    });
    flat_in_3d(sequences, |at, label, how, state| {
        measure("flat", Some(at), label, how, state);
    });
    let in_3d = all.iter().take_while(|m| m.campaign == "3d").count();

    say!(
        "{} states: {in_3d} of the random 3D campaign (digest {digest:016x}, which \
         random_3d_folds_on_3d_parents_on_the_campaign prints for the same sequences), {} \
         of the flat digest sample read in 3D; {aux_pieces} aux pieces in all",
        all.len(),
        all.len() - in_3d
    );
    for (campaign, range) in [("3d", 0..in_3d), ("flat", in_3d..all.len())] {
        let states = &all[range];
        if states.is_empty() {
            continue;
        }
        let over = |f: &dyn Fn(&Counts) -> bool| states.iter().filter(|m| f(&m.counts)).count();
        let most = |f: &dyn Fn(&Counts) -> u64| states.iter().map(|m| f(&m.counts)).max();
        let mut times: Vec<f64> = states.iter().map(|m| m.scene_ms).collect();
        times.sort_by(f64::total_cmp);
        let quantile = |q: f64| times[((times.len() - 1) as f64 * q).round() as usize];
        say!(
            "{campaign}: {} states; over the budgets: faces {} (most {:?}), positions {} \
             (most {:?}), ordered pairs {} (most {:?}), mask work {} (most {:?}), relations \
             {} (most {:?}), draws {} (most {:?}); skins over {} (most {:?}); the scene \
             natively or in wasm: {:.1} ms in all, median {:.3} ms, p99 {:.2} ms, worst {:.2} ms",
            states.len(),
            over(&|c| c.faces > FACES),
            most(&|c| c.faces),
            over(&|c| c.positions > POSITIONS),
            most(&|c| c.positions),
            over(&|c| c.pairs > PAIRS),
            most(&|c| c.pairs),
            over(&|c| c.mask_work > MASK_WORK),
            most(&|c| c.mask_work),
            over(&|c| c.relations > RELATIONS),
            most(&|c| c.relations),
            over(&|c| c.draws > DRAWS),
            most(&|c| c.draws),
            over(&|c| c.skin_vertices > SKIN_VERTICES),
            most(&|c| c.skin_vertices),
            states.iter().map(|m| m.scene_ms).sum::<f64>(),
            quantile(0.5),
            quantile(0.99),
            quantile(1.0),
        );
        let mut verdicts: BTreeMap<&str, usize> = BTreeMap::new();
        for m in states {
            *verdicts.entry(m.counts.verdict()).or_default() += 1;
        }
        let admitted_scene = states
            .iter()
            .filter(|m| m.counts.verdict() == "admitted")
            .map(|m| m.scene_ms)
            .fold(0.0, f64::max);
        say!(
            "{campaign}: the core's answers: {verdicts:?}; the slowest scene of a state it \
             admits: {admitted_scene:.2} ms"
        );
    }
    say!("the scene in all: {scene_total:.1} ms");

    let mut by_pairs: Vec<usize> = (0..all.len()).collect();
    by_pairs.sort_by(|&a, &b| all[b].counts.pairs.cmp(&all[a].counts.pairs));
    let mut by_work: Vec<usize> = (0..all.len()).collect();
    by_work.sort_by(|&a, &b| all[b].counts.mask_work.cmp(&all[a].counts.mask_work));
    let mut by_draws: Vec<usize> = (0..all.len()).collect();
    by_draws.sort_by(|&a, &b| all[b].counts.draws.cmp(&all[a].counts.draws));
    let mut by_time: Vec<usize> = (0..all.len()).collect();
    by_time.sort_by(|&a, &b| all[b].scene_ms.total_cmp(&all[a].scene_ms));
    let of_3d: Vec<usize> = by_pairs.iter().copied().filter(|&i| i < in_3d).collect();
    let refused_3d: Vec<usize> = (0..in_3d)
        .filter(|&i| all[i].counts.verdict() != "admitted")
        .collect();
    for (what, order) in [
        ("ordered pairs", &by_pairs),
        ("ordered pairs in the random 3D campaign", &of_3d),
        ("mask work", &by_work),
        ("draws", &by_draws),
        ("scene time", &by_time),
        (
            "(every refused state of the random 3D campaign)",
            &refused_3d,
        ),
    ] {
        say!("the worst {WORST} by {what}:");
        for &i in order.iter().take(WORST) {
            let m = &all[i];
            say!(
                "  [{}] {} {}: {}; {:?}; {}; scene {:.2} ms",
                i,
                m.campaign,
                m.label,
                m.how,
                m.counts,
                m.counts.verdict(),
                m.scene_ms
            );
        }
    }

    // The sample (see `SAMPLE_EVERY` and `NEAR`).
    let admitted = |i: &&usize| all[**i].counts.verdict() == "admitted";
    let mut sample: Vec<usize> = (0..all.len())
        .filter(|&i| {
            let c = &all[i].counts;
            let refused = c.verdict() != "admitted";
            (i.is_multiple_of(SAMPLE_EVERY) && c.pairs < NEAR && c.mask_work < NEAR) || refused
        })
        .collect();
    sample.extend(by_pairs.iter().filter(admitted).take(WORST).copied());
    sample.extend(by_work.iter().filter(admitted).take(WORST).copied());
    sample.sort_unstable();
    sample.dedup();
    for &i in &sample {
        let model = models
            .get(&i)
            .unwrap_or_else(|| panic!("the model of state {i} was not kept"));
        sink.write(&record(&all[i], model));
    }
    say!("{} states in the sample", sample.len());

    say!("the deepest {WORST} flat states, one flap raised (each in the sample):");
    for &i in by_pairs.iter().take(WORST) {
        let Some((seed, sequence, step)) = all[i].flat_at else {
            continue;
        };
        let flat = flat_sequence(seed, sequence)
            .nth(step)
            .and_then(|drawn| drawn.state().cloned())
            .unwrap_or_else(|| panic!("{}: not rebuilt", all[i].label));
        let raised = one_flap_raised(&flat);
        if raised.is_empty() {
            say!("  {}: no drawn flap raised", all[i].label);
        }
        for (k, (how, state)) in raised.into_iter().enumerate() {
            let label = format!("{}, flap {} raised", all[i].label, k + 1);
            scene_record(
                "raised",
                &label,
                format!("{}; {how}", all[i].how),
                &state,
                sink,
            );
        }
    }
}

/// The census over the whole digest campaign, natively.
#[cfg(not(target_arch = "wasm32"))]
#[test]
#[ignore = "a measurement; run with --release --ignored --nocapture"]
fn the_campaigns_scenes_against_the_cores_budgets() {
    let mut sink = Sink::new("ORI_SPATIAL_MEASURE_OUT");
    census(400, &mut sink);
}

// ---------------------------------------------------------------------------
// The 3D fold at the face cap
// ---------------------------------------------------------------------------

/// `spatial_fold_campaigns.rs`'s `face_cap_grid`, op for op: the square
/// precreased on an `n × n` grid and both diagonal families through its
/// points (4n² faces), folded in half twice and along a diagonal.
fn face_cap_grid(n: usize) -> State {
    use oristudio_fold::{Direction, PlainFold};
    let mut state = square();
    let step = 1.0 / n as f64;
    let precrease = |state: State, line: Option<Line>| match line {
        Some(line) => state
            .precrease(&PlainFold::new(line, Side::Positive, Direction::Valley))
            .map_or(state.clone(), |folded| folded.state),
        None => state,
    };
    for k in 1..n {
        let t = k as f64 * step;
        state = precrease(state, Line::from_point_direction([t, 0.0], [0.0, 1.0]));
        state = precrease(state, Line::from_point_direction([0.0, t], [1.0, 0.0]));
    }
    let span = n as i64 - 1;
    for k in -span..=span {
        let t = k as f64 * step;
        state = precrease(state, Line::from_point_direction([t, 0.0], [1.0, 1.0]));
    }
    for k in 1..=(2 * span + 1) {
        let t = k as f64 * step;
        state = precrease(state, Line::from_point_direction([t, 0.0], [1.0, -1.0]));
    }
    for (point, direction, letter) in [
        ([0.5, 0.0], [0.0, 1.0], Direction::Valley),
        ([0.0, 0.5], [1.0, 0.0], Direction::Mountain),
        ([0.0, 0.0], [1.0, 1.0], Direction::Valley),
    ] {
        let Some(line) = Line::from_point_direction(point, direction) else {
            continue;
        };
        if let Ok(folded) = state.fold(&PlainFold::new(line, Side::Positive, letter)) {
            state = folded.state;
        }
    }
    state
}

/// The fastest of three runs of `f`, in milliseconds, every run's time, and
/// its last result.
fn fastest<T>(mut f: impl FnMut() -> T) -> (f64, [f64; 3], T) {
    let mut runs = [0.0; 3];
    let mut last = None;
    for run in &mut runs {
        let start = Instant::now();
        let out = f();
        *run = ms_since(start);
        last = Some(out);
    }
    let best = runs.iter().copied().fold(f64::INFINITY, f64::min);
    (best, runs, last.unwrap_or_else(|| unreachable!()))
}

/// `spatial_fold_campaigns.rs`'s `parallel_folds`, fold for fold.
fn parallel_folds(
    state: &SpatialState,
    report: &SpatialFoldReport,
    by: Turn,
) -> Vec<(String, SpatialFold)> {
    let mut folds = Vec::new();
    for (k, view) in state.planes().iter().enumerate() {
        let frame = view.frame();
        let p = frame.to_2d(report.pivot);
        let q = frame.to_2d(add(report.pivot, report.axis));
        let d = [q[0] - p[0], q[1] - p[1]];
        if (d[0].hypot(d[1]) - 1.0).abs() > 1e-9 {
            continue;
        }
        let n = [-d[1], d[0]];
        let c = n[0] * p[0] + n[1] * p[1];
        let Some(far) = view
            .vertex_images()
            .iter()
            .map(|&(_, x)| n[0] * x[0] + n[1] * x[1] - c)
            .max_by(|a, b| a.abs().total_cmp(&b.abs()))
        else {
            continue;
        };
        let Some(line) = Line::new(n, c + far / 2.0) else {
            continue;
        };
        let Some(on) = view.members().first().and_then(|&f| {
            let ring: Vec<Point> = state.parts().faces[f]
                .ring
                .iter()
                .map(|v| state.parts().vertices[v.0 as usize])
                .collect();
            convex::centroid(&ring)
        }) else {
            continue;
        };
        let (far_side, near_side) = if far > 0.0 {
            (Side::Positive, Side::Negative)
        } else {
            (Side::Negative, Side::Positive)
        };
        let plane = if frame.is_table() {
            "the table"
        } else {
            "the standing flap"
        };
        for (what, side) in [("far", far_side), ("near", near_side)] {
            folds.push((
                format!("plane {k} ({plane}), the {what} side"),
                SpatialFold::new(on, line, side, Letter::Valley, by).with_up(UpSide::Front),
            ));
        }
    }
    folds
}

/// The reach one way, read for the timing (`spatial_fold_campaigns.rs`,
/// `reading`).
fn reading(way: &Result<WayReach, SpatialRefused>) -> String {
    let degrees = |units: u32| f64::from(units) / f64::from(FoldAngle::UNITS_PER_DEGREE);
    match way {
        Ok(way) => match &way.stop {
            Some(stop) => format!(
                "crossing at {:.4}° of {}°",
                stop.angle.to_degrees(),
                degrees(way.extent)
            ),
            None => format!("clear through {}°", degrees(way.extent)),
        },
        Err(e) => e.code().to_string(),
    }
}

fn outcome<T>(folded: &Result<T, SpatialRefused>) -> String {
    folded
        .as_ref()
        .map_or_else(|e| e.code().to_string(), |_| "made".to_string())
}

/// The face-cap timing (`the_3d_fold_with_the_motion_at_the_face_cap`): the
/// raise of a flap of every layer by 90° on the 4,096-face grid state, then
/// each fold parallel to the hinge on the state it makes, each timed as the
/// reach and as the whole fold, the fastest of three (and every run).
fn face_cap() {
    let start = Instant::now();
    let flat = face_cap_grid(32);
    say!(
        "the grid state: {} faces, built in {:.0} ms",
        flat.faces().len(),
        ms_since(start)
    );
    let inside = flat
        .faces()
        .first()
        .and_then(|face| {
            let ring: Vec<Point> = face
                .ring
                .iter()
                .map(|v| flat.vertices()[v.0 as usize])
                .collect();
            convex::centroid(&ring)
        })
        .unwrap_or_else(|| unreachable!());
    let raise = SpatialFold::new(
        inside,
        support::x_eq(0.125),
        Side::Negative,
        Letter::Valley,
        turn(90.0),
    )
    .with_up(UpSide::Front);
    let parent = FoldParent::Flat(&flat);
    let (reach_ms, reach_runs, reach) = fastest(|| parent.reach(&raise));
    let (fold_ms, fold_runs, landed) = fastest(|| parent.fold(&raise));
    say!(
        "a flat parent's raise: reach {reach_ms:.2} ms {reach_runs:.2?} (valley {}), \
         fold {fold_ms:.2} ms {fold_runs:.2?} ({})",
        reading(&reach.valley),
        outcome(&landed)
    );
    let Ok(made) = landed else {
        return;
    };
    let Normalised::Spatial(raised) = made.state else {
        say!("the raise landed flat");
        return;
    };
    say!(
        "the raised state: {} faces, {} planes",
        raised.parts().faces.len(),
        raised.planes().len()
    );
    let mut sink = Sink::new("ORI_SPATIAL_FACE_CAP_OUT");
    let how = "the face-cap grid state with a flap of every layer raised 90°";
    scene_record(
        "face cap",
        "the raised state",
        how.to_string(),
        &raised,
        &mut sink,
    );
    let parent = FoldParent::Spatial(&raised);
    for (label, op) in parallel_folds(&raised, &made.report, turn(60.0)) {
        let (reach_ms, reach_runs, reach) = fastest(|| parent.reach(&op));
        let (fold_ms, fold_runs, folded) = fastest(|| parent.fold(&op));
        let moved = folded
            .as_ref()
            .map_or(0, |folded| folded.report.fold.analysis.moving.len());
        say!(
            "{label}: reach {reach_ms:.2} ms {reach_runs:.2?} (valley {}; mountain {}), \
             fold {fold_ms:.2} ms {fold_runs:.2?} ({}, {moved} parent faces moved)",
            reading(&reach.valley),
            reading(&reach.mountain),
            outcome(&folded)
        );
        if let Ok(oristudio_fold::SpatialFolded {
            state: Normalised::Spatial(next),
            ..
        }) = &folded
        {
            let how = format!("{how}, then {label} folded by 60°");
            scene_record("face cap", &label, how, next, &mut sink);
        }
    }
}

/// The face-cap timing natively, beside the wasm run's, on the same
/// machine at the same time.
#[cfg(not(target_arch = "wasm32"))]
#[test]
#[ignore = "a timing; run with --release --ignored --nocapture --test-threads=1"]
fn the_3d_fold_at_the_face_cap_natively() {
    face_cap();
}

/// Both measurements in wasm, V8 under Node.
#[cfg(target_arch = "wasm32")]
mod in_wasm {
    use wasm_bindgen_test::wasm_bindgen_test;

    #[wasm_bindgen_test]
    #[ignore = "a timing; run with --include-ignored --nocapture"]
    fn the_3d_fold_at_the_face_cap_in_wasm() {
        super::face_cap();
    }

    #[wasm_bindgen_test]
    #[ignore = "a measurement; run with --include-ignored --nocapture"]
    fn the_campaigns_scenes_against_the_cores_budgets_in_wasm() {
        let mut sink = super::Sink::new("ORI_SPATIAL_MEASURE_OUT");
        super::census(400, &mut sink);
    }
}
