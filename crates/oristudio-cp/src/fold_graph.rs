use crate::folding::HeldFaceFound;
use crate::folding::quad_tree::{BBox, Comparator, QuadTree};
use crate::geometry::{
    Epsilon, LineColor, LineSegment, Point, Polygon, angle, equal, find_line_symmetry_point,
};
use crate::model::CreasePatternModel;
use std::collections::{BTreeMap, BTreeSet, HashMap};

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct GraphLine {
    pub begin: usize,
    pub end: usize,
    pub color: LineColor,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct FoldGraph {
    pub segments: Vec<LineSegment>,
    pub points: Vec<Point>,
    pub lines: Vec<GraphLine>,
    pub faces: Vec<Vec<usize>>,
    pub include_faces: bool,
    /// Per line, the lowest and highest face index having that line on its
    /// border — Oriedita's `lineInFaceBorder_min` / `_max` arrays, built once by
    /// `PointSet.findLineInFaceBorder()`
    /// (`third_party/oriedita/.../crease_pattern/PointSet.java:454-490`) and
    /// read through `lineInFaceBorder_min_lookup` (`:494`).
    ///
    /// Derived purely from `lines` and `faces`, and only ever written by
    /// [`FoldGraph::calculate_faces`], which is the sole writer of `faces`
    /// (`:251`). Empty whenever `faces` is, so an uncalculated graph answers
    /// `None` for every line exactly as the scan it replaces did.
    ///
    /// Also empty after a failed Euler gate, even where the faces survive it —
    /// the folded overlay keeps them ([`FoldGraph::from_subface_segments`]).
    /// That is upstream's state too: `findLineInFaceBorder()` is the one step
    /// `calculateFaces` skips on that path, so every lookup reads 0.
    line_face_borders: Vec<Option<(usize, usize)>>,
}

/// What [`FoldGraph::calculate_faces`] does with the faces it traced when the
/// Euler gate fails.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FailedGate {
    /// Clear them, which makes the gate a refusal. Every arrangement but the
    /// folded overlay: the sheet, whose refusal a fold reports as unresolved
    /// faces; the FOLD exporter, which writes faces only on a passed gate; and
    /// `folding3d::cells`, which reads the verdict per component.
    DiscardFaces,
    /// Keep them, which makes the gate upstream's warning. The folded overlay
    /// only; see [`FoldGraph::from_subface_segments`].
    KeepFaces,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct FacePositions {
    pub starting_face: usize,
    pub face_position: Vec<usize>,
    pub next_face: Vec<Option<usize>>,
    pub associated_line: Vec<Option<usize>>,
}

/// A fold graph the spanning walk cannot describe.
///
/// **Ori Studio native — no Oriedita counterpart.** Upstream's
/// `WireFrame_Worker.getFacePositions()` has no exit for this at all: its
/// `while (remaining_facesTotal > 0)` loop keeps re-scanning an empty frontier
/// until the thread is interrupted. We already diverged by breaking out of the
/// loop; that traded a hang for a *wrong answer*, because every face the walk
/// never reached keeps `associated_line: None`, and [`FoldGraph::fold_movement`]
/// then returns those faces' points unmoved — an unfolded slab inside an
/// otherwise folded figure, with no error anywhere. See PORTING.md.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FoldGraphError {
    /// The dual graph of faces is not connected: no walk from the starting face
    /// reaches `unreached` of them.
    ///
    /// The Euler gate in [`FoldGraph::calculate_faces`] catches the small cases
    /// (two disjoint squares score `euler == 2` and are rejected outright), but
    /// its tolerance is `0.005 * faces.len()`, so from ~200 faces up a
    /// disconnected line set passes the gate and reaches the walk.
    DisconnectedFaces { reached: usize, unreached: usize },
    /// The user stopped the fold part-way through the walk.
    ///
    /// Distinct from every other arm on purpose: this one is not a statement
    /// about the crease pattern, and `From<FoldingEstimateError> for EngineError`
    /// must not classify it as one. See [`crate::cancel`].
    Cancelled,
}

impl From<crate::cancel::Cancelled> for FoldGraphError {
    fn from(_: crate::cancel::Cancelled) -> Self {
        Self::Cancelled
    }
}

impl std::fmt::Display for FoldGraphError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Cancelled => write!(f, "the fold was cancelled"),
            Self::DisconnectedFaces { reached, unreached } => write!(
                f,
                "the fold graph is disconnected: the walk reached {reached} faces \
                 and could not reach {unreached}"
            ),
        }
    }
}

impl std::error::Error for FoldGraphError {}

impl FoldGraph {
    pub(crate) fn from_model_for_export(model: &CreasePatternModel) -> Self {
        let segments = if model.line_segments.is_empty() {
            vec![LineSegment::with_color(
                Point::new(0.0, 0.0),
                Point::new(0.0, 0.0),
                LineColor::Black0,
            )]
        } else {
            model.line_segments.clone()
        };
        let mut graph = Self::from_sheet_segments(&segments);
        if !graph.include_faces {
            graph.calculate_faces_per_component();
        }
        graph
    }

    /// Faces for a document holding several disconnected crease patterns.
    ///
    /// **Ori Studio native — a deliberate divergence, in the exporter only.**
    /// Upstream's `FoldExporter.toFoldSave` writes faces only when
    /// `calculateFaces()` returns true, and that ends in the Euler gate
    /// (`PointSet.java:428-441`), whose comment reads any non-1 as rounding
    /// damage. But `F - E + V == 1` counts the bounded faces of *one* connected
    /// arrangement — k components score k — so a document holding two crease
    /// patterns scores 2, and its faces never reach the file.
    ///
    /// Note what upstream does **not** do, because it is easy to overstate this
    /// gate: it does not refuse the document, and Oriedita's canvas holds
    /// disjoint patterns perfectly well. `calculateFaces` returns early on that
    /// path with `faces[]` and `numFaces` intact — it skips only
    /// `findLineInFaceBorder()` — and `WireFrame_Worker.setLineSegmentSet`
    /// (`:213`) calls it while discarding the boolean. The faces exist; the gate
    /// is a trust signal that exactly one caller acts on, and that caller is the
    /// FOLD exporter. What upstream *cannot* do with several patterns is fold
    /// them: `getFacePositions` walks a dual graph it assumes is connected.
    ///
    /// So run the same gate once per component instead of once per document.
    /// Each component is a single connected arrangement, which is what the gate
    /// assumes, and [`Self::calculate_faces`] is called unmodified — this
    /// composes around the port rather than editing it, exactly as
    /// `folding3d::cells` already does. Nothing here runs for a
    /// single-component document, so the folding paths and the FOLD-export
    /// oracle see byte-identical output. See PORTING.md.
    ///
    /// All-or-nothing: one component failing its own gate refuses the whole
    /// document. A partial face set would break the contract every caller
    /// actually relies on — that a present `faces_vertices` means the
    /// arrangement was judged trustworthy, not merely that some of it was.
    fn calculate_faces_per_component(&mut self) {
        let components = self.line_components();
        // One component already had its verdict, and it was no.
        if components.len() < 2 {
            return;
        }

        let mut faces = Vec::<Vec<usize>>::new();
        for component in &components {
            let segments: Vec<LineSegment> = component
                .iter()
                .filter_map(|&line| self.segments.get(line).cloned())
                .collect();
            let part = Self::from_sheet_segments(&segments);
            if !part.include_faces {
                return;
            }
            let to_global = self.local_points_of(component);
            for face in &part.faces {
                faces.push(
                    face.iter()
                        .filter_map(|&point| to_global.get(point).copied())
                        .collect(),
                );
            }
        }

        let mut incidence = vec![Vec::<usize>::new(); self.points.len()];
        for (index, face) in faces.iter().enumerate() {
            for &point in face {
                if let Some(entries) = incidence.get_mut(point) {
                    entries.push(index);
                }
            }
        }

        self.faces = faces;
        self.include_faces = true;
        self.line_face_borders = self.line_face_borders_from_incidence(&incidence);
    }

    /// This graph's point ids for a component's sub-graph, indexed by the id
    /// that sub-graph gave them.
    ///
    /// Derived by replay rather than by looking the coordinates up again.
    /// [`Self::from_segments`] assigns ids in order of first appearance while
    /// walking `segment.a` then `segment.b`, so doing the same walk over the
    /// component's lines — which already carry *this* graph's ids — reproduces
    /// that numbering exactly. Two vertex merges that disagreed would corrupt
    /// the faces silently, and this cannot disagree because it is not a second
    /// merge.
    ///
    /// Restricting to a subsequence also preserves the relative order of any
    /// two points, which is what keeps the merge's lowest-id-wins tie-break
    /// picking the same representative in both graphs.
    fn local_points_of(&self, component: &[usize]) -> Vec<usize> {
        let mut to_global = Vec::new();
        let mut seen = HashMap::new();
        for &line_index in component {
            let Some(line) = self.lines.get(line_index) else {
                continue;
            };
            for global in [line.begin, line.end] {
                seen.entry(global).or_insert_with(|| {
                    to_global.push(global);
                    to_global.len() - 1
                });
            }
        }
        to_global
    }

    /// Line indices grouped into sets that share no endpoint, keyed by the
    /// group's representative so the order is deterministic.
    ///
    /// Endpoints are compared through this graph's own vertex merge, so
    /// "shares an endpoint" means what the arrangement thinks it means.
    pub(crate) fn line_components(&self) -> Vec<Vec<usize>> {
        let mut parent: Vec<usize> = (0..self.points.len()).collect();
        for line in &self.lines {
            let (a, b) = (root(&mut parent, line.begin), root(&mut parent, line.end));
            if a != b {
                parent[a.max(b)] = a.min(b);
            }
        }
        let mut groups: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
        for (index, line) in self.lines.iter().enumerate() {
            groups
                .entry(root(&mut parent, line.begin))
                .or_default()
                .push(index);
        }
        groups.into_values().collect()
    }

    /// The arrangement of a **sheet** — segments the user drew, where a bounded
    /// region enclosed by border is a hole in the paper rather than paper.
    ///
    /// Opt-in, and deliberately not the default. Several arrangements in this
    /// crate are *derived* rather than drawn: `folding3d::cells` synthesises one
    /// per plane with every segment coloured `Black0` because colour is
    /// meaningless there, and the flat folder builds one over the folded image's
    /// subfaces. Their bounded regions are cells and subfaces, not paper, and
    /// dropping the enclosed ones silently removes real work — measured, an
    /// unconditional filter turned `spikes_small` from `Folded` into
    /// `NoLayerOrder { OverlapWithoutCell }`.
    ///
    /// So the sheet path names itself. A site that should use this and does not
    /// keeps today's behaviour (a hole folded as paper, which is a loud parity
    /// abort); a derived site that used it by accident would lose cells quietly.
    /// Opting in is the direction whose mistakes are visible.
    pub(crate) fn from_sheet_segments(segments: &[LineSegment]) -> Self {
        let mut graph = Self::from_segments(segments, true);
        if graph.include_faces {
            graph.drop_hole_faces();
        }
        graph
    }

    /// The folded figure's subdivided arrangement: every folded crease laid over
    /// the others, whose faces are the subfaces the layer search, the
    /// transparent view and the paper view are built on. Oriedita
    /// `FoldedFigure.folding_estimated_03()` →
    /// `wireFrameWorker_foldedSubdivided.setLineSegmentSet(bb_worker.get())`.
    ///
    /// The Euler gate fails here on folds that are sound. These segments are
    /// folded coordinates, where layers that should land on one point disagree
    /// by rounding — measured 1e-10 to 1.7e-7 on user files — and
    /// `divide_intersections` splits a crease where another ends on it only
    /// when that end lies within [`Epsilon::SWEET_DISTANCE`] (1e-12). A
    /// junction it misses leaves the crease unsplit, so a vertex sits on it
    /// without being on it, and the trace comes out a few faces off. Whether
    /// that happens depends on where the sheet sits and which face the fold
    /// starts from, so the same pattern folds cleanly at one placement and not
    /// at the next.
    ///
    /// Two answers, in order:
    ///
    /// 1. **Seal the missed junctions** ([`split_at_missed_junctions`]) and
    ///    trace again, keeping the result only if it passes the gate. This is
    ///    Ori Studio native: it gives the arrangement upstream builds when the
    ///    rounding falls the other way, and with it the border index the paper
    ///    view hides covered edges with. A passing arrangement never gets here,
    ///    so every fold that worked before is untouched.
    /// 2. Otherwise **keep the faces anyway**, as upstream does:
    ///    `PointSet.calculateFaces` returns `false` with `faces[]` intact,
    ///    `WireFrame_Worker.setLineSegmentSet` (`:213`) drops the boolean, and
    ///    `folding_estimated_03` goes on to `configureSubFaces` regardless.
    ///    `include_faces` still reports the verdict, and the border index stays
    ///    empty as upstream's does — its paper drawer, like
    ///    `should_draw_paper_edge` and `shadow_regions`, then draws every line
    ///    and casts no shadow.
    pub(crate) fn from_subface_segments(segments: &[LineSegment]) -> Self {
        let traced = |segments: &[LineSegment]| {
            let mut graph = Self::from_segments(segments, false);
            graph.include_faces = graph.calculate_faces(FailedGate::KeepFaces);
            graph
        };
        let graph = traced(segments);
        if graph.include_faces {
            return graph;
        }
        match split_at_missed_junctions(segments) {
            Some(sealed) => {
                let sealed = traced(&sealed);
                if sealed.include_faces { sealed } else { graph }
            }
            None => graph,
        }
    }

    /// The arrangement of one component of a 3D figure's overlay, sealed as
    /// [`Self::from_subface_segments`] seals the flat one when its gate fails.
    ///
    /// Unlike the flat path there is no upstream to follow past that, so an
    /// arrangement sealing cannot fix keeps no faces and the caller refuses it:
    /// a layer order read off a wrong arrangement would be invented.
    pub(crate) fn from_cell_segments(segments: &[LineSegment]) -> Self {
        let graph = Self::from_segments(segments, true);
        if graph.include_faces {
            return graph;
        }
        match split_at_missed_junctions(segments) {
            Some(sealed) => Self::from_segments(&sealed, true),
            None => graph,
        }
    }

    pub(crate) fn from_segments(segments: &[LineSegment], calculate_faces: bool) -> Self {
        let mut points = VertexIndex::with_capacity(segments.len() * 2);
        let mut lines = Vec::with_capacity(segments.len());
        for segment in segments {
            let begin = points.index_of(segment.a);
            let end = points.index_of(segment.b);
            lines.push(GraphLine {
                begin,
                end,
                color: segment.color,
            });
        }

        let mut graph = Self {
            segments: segments.to_vec(),
            points: points.into_points(),
            lines,
            faces: Vec::new(),
            include_faces: false,
            line_face_borders: Vec::new(),
        };

        if calculate_faces {
            graph.include_faces = graph.calculate_faces(FailedGate::DiscardFaces);
        }

        graph
    }

    pub(crate) fn edges_vertices(&self) -> Vec<[usize; 2]> {
        self.lines
            .iter()
            .map(|line| [line.begin, line.end])
            .collect()
    }

    pub(crate) fn faces_edges(&self) -> Vec<Vec<usize>> {
        self.faces
            .iter()
            .map(|face| self.face_edges(face))
            .collect()
    }

    /// The lowest and highest face index carrying `line_index` on its border.
    ///
    /// An array read. It used to be a scan over every face, run from inside the
    /// equivalence-condition loops (`folding.rs:4210`, `:4243`, `:4253`), which
    /// made condition generation `O(lines x candidates x faces)` — the dominant
    /// cost of a large fold. Upstream never paid it: `PointSet` precomputes the
    /// same answer once and looks it up (`PointSet.java:454-494`).
    pub(crate) fn line_face_border(&self, line_index: usize) -> Option<(usize, usize)> {
        self.line_face_borders.get(line_index).copied().flatten()
    }

    pub(crate) fn folded_points(&self, positions: &FacePositions) -> Vec<Point> {
        let mut folded = self.points.clone();
        for (point_index, target) in folded.iter_mut().enumerate() {
            let mut x = 0.0;
            let mut y = 0.0;
            let mut total = 0usize;
            for face_index in self.faces_containing_point(point_index) {
                let moved = self.fold_movement(point_index, face_index, positions);
                x += moved.x;
                y += moved.y;
                total += 1;
            }

            if total == 0 {
                *target = Point::new(f64::NAN, f64::NAN);
            } else {
                *target = Point::new(x / total as f64, y / total as f64);
            }
        }
        folded
    }

    /// Oriedita `WireFrame_Worker.getFacePositions()`: the spanning walk over the
    /// dual graph of faces, recording each face's depth, its parent, and the
    /// crease it folds across.
    ///
    /// Fallible where upstream is not — see [`FoldGraphError`].
    pub(crate) fn face_positions(
        &self,
        starting_face: i32,
    ) -> Result<FacePositions, FoldGraphError> {
        let starting_face = self.resolve_starting_face(starting_face);
        let mut face_position = vec![0; self.faces.len()];
        let mut next_face = vec![None; self.faces.len()];
        let mut associated_line = vec![None; self.faces.len()];

        if self.faces.is_empty() {
            return Ok(FacePositions {
                starting_face,
                face_position,
                next_face,
                associated_line,
            });
        }

        face_position[starting_face] = 1;
        let mut remaining_faces = self.faces.len().saturating_sub(1);
        let mut depth = 1usize;
        let mut current_round = BTreeSet::new();
        current_round.insert(starting_face);

        while remaining_faces > 0 {
            let mut next_round = BTreeSet::new();
            for face in &current_round {
                // Site 10. The body below is a scan over every face, so one
                // round is F*k work — poll per face in the round, not per round.
                crate::cancel::check()?;
                for candidate in 0..self.faces.len() {
                    if face_position[candidate] != 0 {
                        continue;
                    }
                    if let Some(line) = self.find_adjacent_line(*face, candidate) {
                        next_round.insert(candidate);
                        face_position[candidate] = depth + 1;
                        next_face[candidate] = Some(*face);
                        associated_line[candidate] = Some(line);
                        remaining_faces -= 1;
                    }
                }
            }

            if next_round.is_empty() {
                // Nothing new is reachable and faces remain. Upstream would spin
                // here forever; breaking out would hand back an unfolded slab.
                return Err(FoldGraphError::DisconnectedFaces {
                    reached: self.faces.len() - remaining_faces,
                    unreached: remaining_faces,
                });
            }

            current_round = next_round;
            depth += 1;
        }

        Ok(FacePositions {
            starting_face,
            face_position,
            next_face,
            associated_line,
        })
    }

    fn calculate_faces(&mut self, on_failure: FailedGate) -> bool {
        let point_linking = self.point_linking();
        let mut face_point_map = vec![Vec::<usize>::new(); self.points.len()];
        let mut faces = Vec::<Vec<usize>>::new();

        // Self-loops take no part in the arrangement, in either term of the
        // Euler check below.
        //
        // **Ori Studio native — a deliberate divergence.** Upstream
        // `PointSet.calculateFaces` walks every line and counts every line, with
        // no degenerate guard; it also treats a non-1 Euler as a warning it hopes
        // never fires ("something wrong caused by the rounding error"), while we
        // read it as a refusal. Under that reading a self-loop is not a warning
        // but a document-wide loss, so it has to be excluded here.
        //
        // A line becomes a self-loop when its two endpoints weld to one point,
        // which is to say when it is shorter than `Epsilon::POINT` — a crease
        // whose own endpoints the engine cannot tell apart. It bounds no face,
        // so tracing it fabricates one that walks into itself (`[2, 4, 4, 3]` in
        // the test below) and counting it inflates `E`. Either alone is enough to
        // put a sound pattern outside the gate's tolerance and discard every face
        // it has. See PORTING.md.
        //
        // Deliberately *not* removed from `self.lines`: callers address segments
        // by index — `exact_solve_input_from_fold` places by edge position,
        // resting on `from_segments` emitting one line per input segment — so a
        // renumbering here would silently misplace geometry elsewhere.
        let degenerate = self
            .lines
            .iter()
            .filter(|line| line.begin == line.end)
            .count();

        for line in &self.lines {
            let begin = line.begin;
            let end = line.end;
            if begin == end {
                continue;
            }

            let forward = self.face_request(begin, end, &point_linking);
            if self.should_add_face(&forward, begin, &faces, &face_point_map) {
                add_face(forward, &mut faces, &mut face_point_map);
            }

            let reverse = self.face_request(end, begin, &point_linking);
            if self.should_add_face(&reverse, begin, &faces, &face_point_map) {
                add_face(reverse, &mut faces, &mut face_point_map);
            }
        }

        let edges = self.lines.len() - degenerate;
        let euler = faces.len() as isize - edges as isize + self.points.len() as isize;
        let include_faces = euler == 1 || (euler - 1).abs() as f64 <= 0.005 * faces.len() as f64;
        // Upstream keeps the faces here whatever the verdict.
        // `PointSet.calculateFaces` returns early with `faces[]` and `numFaces`
        // intact, skipping only `findLineInFaceBorder()`, so a caller that
        // ignores the boolean — `WireFrame_Worker.setLineSegmentSet` does —
        // still gets them. The folded overlay follows it. Every other
        // arrangement clears them: parity for the FOLD exporter, which acts on
        // the verdict upstream too, and for the sheet the gap PORTING.md records.
        let keep_faces = include_faces || on_failure == FailedGate::KeepFaces;
        self.faces = if keep_faces { faces } else { Vec::new() };
        // On a passed gate only, whichever arrangement this is: the border index
        // is the step upstream skips on a failed one.
        self.line_face_borders = if include_faces {
            self.line_face_borders_from_incidence(&face_point_map)
        } else {
            Vec::new()
        };
        include_faces
    }

    /// Drop the traced faces that are holes in the sheet rather than paper.
    ///
    /// `calculate_faces` traces every positively-oriented bounded region — the
    /// only filter is `face_area(..) > 0.0`, which discards exactly one region,
    /// the unbounded face. That is faithful to Oriedita
    /// (`PointSet.isNonDegenerated`), whose sheet is always a disk, and it means
    /// a hole comes back **filled**. Its border segments then carry two traced
    /// faces each, so `line_face_border` reports them as joins,
    /// `initial_hierarchy_from_graph` reads them as creases, and the parity seed
    /// aborts on the odd cycle the hole face makes in the dual graph — blaming
    /// whichever crease the walk reached first. See
    /// `research/2026-08-31-holes-in-the-folding-pipeline.md`.
    ///
    /// The rule is Flat-Folder's, which this repo already ports for the other
    /// flat solver (`treemaker-flatfold`'s `normalize_fold`, from
    /// `third_party/flat-folder/src/io.js:277`): **a face whose every edge is a
    /// boundary edge is a hole.**
    ///
    /// # The added clause, and why it is not optional
    ///
    /// Upstream is safe with the bare rule because its input is FOLD, where `B`
    /// means paper boundary by definition and an interior divider would be `F`
    /// or `U`. Here `Black0` is a primary palette colour users draw with, and
    /// FOLD `C` (cut) and `J` (join) both import onto it as well. Under the bare
    /// rule a plain square split in half by one interior `Black0` line has *two*
    /// all-border faces and loses both — upstream's only guard is
    /// `FV.length > 1`, which does not stop that.
    ///
    /// So a ring edge must also **have a face on the other side**. That is
    /// `checks_spatial::interior_border_segments`' own predicate — a border
    /// segment with paper on both sides — lifted from one segment to a whole
    /// ring. A hole is enclosed by construction; each half of a divided square
    /// carries outer-boundary edges, which belong to one traced face because the
    /// unbounded face is never traced.
    ///
    /// Never removes *every* face: an all-`Black0` grid is a genuinely ambiguous
    /// document, and answering it with an empty arrangement is worse than
    /// answering it the way we do today.
    ///
    /// **After the Euler gate, never before.** `F - E + V == 1` counts every
    /// bounded region, and on paper with `h` holes the holes are exactly the `h`
    /// faces that make the arithmetic come out right — a subdivided annulus has
    /// `V - E + F_paper == 0`. Dropping them first would move the target to
    /// `1 - h`, which the 0.005 slack cannot absorb below ~200 faces, and the
    /// gate would refuse every holed sheet.
    fn drop_hole_faces(&mut self) {
        if self.faces.len() < 2 {
            return;
        }
        // A document with no crease at all is not a sheet this can read. The
        // rule asks which bounded regions are paper, and on an all-`Black0`
        // drawing every answer is as good as every other — measured, a 3x3 grid
        // of border lines loses its middle cell and still folds `Solved`, which
        // is a silent wrong answer rather than the documented ambiguity. Nothing
        // is being folded there in any case, so declining to reinterpret it
        // costs nothing and keeps the reading it has always had.
        //
        // A holed sheet with no crease is unaffected: its paper region is
        // annular, which a vertex ring cannot describe, so the Euler gate has
        // already refused the whole arrangement before this runs.
        if !self
            .lines
            .iter()
            .any(|line| line.color != LineColor::Black0)
        {
            return;
        }

        // A vertex pair is a border iff *every* line drawn on it is `Black0`. A
        // crease drawn over a border is a degenerate document either way, and
        // this is the reading that declines to drop rather than the one that
        // drops on a coincidence.
        let mut border_pair: HashMap<(usize, usize), bool> = HashMap::new();
        for line in &self.lines {
            let key = (line.begin.min(line.end), line.begin.max(line.end));
            let is_border = line.color == LineColor::Black0;
            border_pair
                .entry(key)
                .and_modify(|all| *all &= is_border)
                .or_insert(is_border);
        }

        let mut ring_faces: HashMap<(usize, usize), usize> = HashMap::new();
        for face in &self.faces {
            for index in 0..face.len() {
                let (a, b) = (face[index], face[(index + 1) % face.len()]);
                *ring_faces.entry((a.min(b), a.max(b))).or_default() += 1;
            }
        }

        let is_hole = |face: &Vec<usize>| {
            !face.is_empty()
                && (0..face.len()).all(|index| {
                    let (a, b) = (face[index], face[(index + 1) % face.len()]);
                    let key = (a.min(b), a.max(b));
                    border_pair.get(&key) == Some(&true)
                        && ring_faces.get(&key).copied().unwrap_or(0) >= 2
                })
        };

        let holes = self.faces.iter().filter(|face| is_hole(face)).count();
        if holes == 0 || holes == self.faces.len() {
            return;
        }

        // A hole cannot be load-bearing connectivity. If removing these faces
        // leaves the dual graph in more pieces than it was already in, they were
        // holding the sheet together, which is not something a hole does — so
        // whatever they are, this rule has misread them and must stand aside.
        //
        // Measured: a plus-shaped sheet whose centre square is drawn in border
        // colour has four arms that touch each other only at that square's
        // corners. Dropping it separated all four, and a document that folds on
        // its own terms became `fold_disconnected`. Counting components rather
        // than asserting one keeps this correct on a canvas holding two designs.
        let kept: Vec<&Vec<usize>> = self.faces.iter().filter(|face| !is_hole(face)).collect();
        if Self::dual_components(&kept)
            != Self::dual_components(&self.faces.iter().collect::<Vec<_>>())
        {
            return;
        }

        self.faces.retain(|face| !is_hole(face));
        // Face ids shifted, so the line/face index has to be rebuilt from the
        // reduced set rather than patched.
        let mut incidence = vec![Vec::<usize>::new(); self.points.len()];
        for (index, face) in self.faces.iter().enumerate() {
            for &point in face {
                if let Some(entries) = incidence.get_mut(point) {
                    entries.push(index);
                }
            }
        }
        self.line_face_borders = self.line_face_borders_from_incidence(&incidence);
    }

    /// Connected components of the dual graph of `faces`, where two faces are
    /// adjacent when they share a ring edge.
    ///
    /// Keyed on the undirected vertex pair, which is how [`FoldGraph::drop_hole_faces`]
    /// already reads a ring, so the two cannot disagree about what "shares an edge"
    /// means.
    fn dual_components(faces: &[&Vec<usize>]) -> usize {
        let mut edge_faces: HashMap<(usize, usize), Vec<usize>> = HashMap::new();
        for (index, face) in faces.iter().enumerate() {
            for slot in 0..face.len() {
                let (a, b) = (face[slot], face[(slot + 1) % face.len()]);
                edge_faces
                    .entry((a.min(b), a.max(b)))
                    .or_default()
                    .push(index);
            }
        }
        let mut parent: Vec<usize> = (0..faces.len()).collect();
        for sharing in edge_faces.values() {
            for pair in sharing.windows(2) {
                let (a, b) = (root(&mut parent, pair[0]), root(&mut parent, pair[1]));
                if a != b {
                    parent[a.max(b)] = a.min(b);
                }
            }
        }
        let mut seen = BTreeSet::new();
        for index in 0..faces.len() {
            seen.insert(root(&mut parent, index));
        }
        seen.len()
    }

    /// Oriedita `PointSet.findLineInFaceBorder()`: resolve every line's border
    /// faces in one pass, consulting only the faces incident to that line's
    /// `begin` point instead of all of them.
    ///
    /// `incidence[point]` is the face list [`Self::calculate_faces`] already
    /// accumulates while building the faces, so the index this needs costs
    /// nothing extra. Narrowing the scan to `begin` loses no answer: a face
    /// carrying the line on its border contains both of its endpoints, so it is
    /// always in that bucket — the same reasoning that lets upstream walk only
    /// `head[lines[i].getBegin()]` (`PointSet.java:474`).
    fn line_face_borders_from_incidence(
        &self,
        incidence: &[Vec<usize>],
    ) -> Vec<Option<(usize, usize)>> {
        self.lines
            .iter()
            .map(|line| {
                let mut min = usize::MAX;
                let mut max = 0usize;
                let mut found = false;
                for &face_index in incidence.get(line.begin)? {
                    let Some(face) = self.faces.get(face_index) else {
                        continue;
                    };
                    if face_contains_line(face, line.begin, line.end) {
                        min = min.min(face_index);
                        max = max.max(face_index);
                        found = true;
                    }
                }
                found.then_some((min, max))
            })
            .collect()
    }

    fn point_linking(&self) -> Vec<Vec<usize>> {
        let mut point_linking = vec![Vec::<usize>::new(); self.points.len()];
        for line in &self.lines {
            // A self-loop would enter its own vertex's neighbour list twice, and
            // `r_point` ranks that list by the angle *to* each neighbour — from
            // a point to itself, which has no direction. The degenerate
            // measurement scores a flat 215°, which is not a value the walk
            // ignores: it beats every turn sharper than that, so a walk merely
            // passing through the vertex is diverted into a ring that leaves and
            // re-enters the same point. Skipping the loop in `calculate_faces`
            // is only half the job without this. See PORTING.md.
            if line.begin == line.end {
                continue;
            }
            if line.begin < point_linking.len() && line.end < point_linking.len() {
                point_linking[line.begin].push(line.end);
                point_linking[line.end].push(line.begin);
            }
        }
        point_linking
    }

    fn face_request(&self, start: usize, end: usize, point_linking: &[Vec<usize>]) -> Vec<usize> {
        if start >= self.points.len() || end >= self.points.len() {
            return Vec::new();
        }

        let mut face = vec![start, end];
        let mut next = self.r_point(start, end, point_linking);
        let mut added_after_seed = false;

        loop {
            let Some(next_point) = next else {
                if added_after_seed {
                    // Oriedita `Face` stores a sentinel point id 0; after at
                    // least one added vertex, falling off a dangling branch
                    // still returns the partial face because that sentinel is
                    // "contained".
                    align_face(&mut face);
                    return face;
                }
                return Vec::new();
            };
            if face.contains(&next_point) {
                align_face(&mut face);
                return face;
            }

            face.push(next_point);
            added_after_seed = true;
            let count = face.len();
            next = self.r_point(face[count - 2], face[count - 1], point_linking);
        }
    }

    fn r_point(
        &self,
        previous: usize,
        current: usize,
        point_linking: &[Vec<usize>],
    ) -> Option<usize> {
        let linked_points = point_linking.get(current)?;
        if !point_linking
            .get(previous)
            .is_some_and(|linked| linked.contains(&current))
        {
            return None;
        }

        let mut result = None;
        let mut best_angle = 876.0;
        for candidate in linked_points {
            if *candidate == previous {
                continue;
            }
            let candidate_angle = angle((
                self.points[current],
                self.points[previous],
                self.points[current],
                self.points[*candidate],
            ));
            if candidate_angle <= best_angle {
                result = Some(*candidate);
                best_angle = candidate_angle;
            }
        }

        result
    }

    fn should_add_face(
        &self,
        face: &[usize],
        begin: usize,
        faces: &[Vec<usize>],
        face_point_map: &[Vec<usize>],
    ) -> bool {
        if face.is_empty()
            || face_area(face, &self.points) <= 0.0
            || face_point_map
                .get(begin)
                .is_some_and(|existing| existing.iter().any(|index| faces[*index] == face))
        {
            return false;
        }

        true
    }

    fn face_edges(&self, face: &[usize]) -> Vec<usize> {
        if face.is_empty() {
            return Vec::new();
        }

        let mut face_edges = Vec::with_capacity(face.len());
        let first = face[0];
        let last = face[face.len() - 1];
        face_edges.push(self.find_edge(first, last).unwrap_or(usize::MAX));
        for index in 1..face.len() {
            face_edges.push(
                self.find_edge(face[index], face[index - 1])
                    .unwrap_or(usize::MAX),
            );
        }
        face_edges
    }

    fn find_edge(&self, a: usize, b: usize) -> Option<usize> {
        self.lines.iter().position(|line| {
            (line.begin == a && line.end == b) || (line.begin == b && line.end == a)
        })
    }

    fn find_adjacent_line(&self, face: usize, other: usize) -> Option<usize> {
        let face_points = self.faces.get(face)?;
        let other_points = self.faces.get(other)?;
        for index in 0..face_points.len() {
            let a = face_points[index];
            let b = face_points[(index + 1) % face_points.len()];
            for other_index in 0..other_points.len() {
                let other_a = other_points[other_index];
                let other_b = other_points[(other_index + 1) % other_points.len()];
                if ((a == other_a && b == other_b) || (a == other_b && b == other_a))
                    && let Some(line) = self.find_edge(a, b)
                {
                    return Some(line);
                }
            }
        }
        None
    }

    fn resolve_starting_face(&self, starting_face: i32) -> usize {
        if self.faces.is_empty() {
            return 0;
        }

        if starting_face > self.faces.len() as i32 {
            return self.faces.len() - 1;
        }
        if starting_face >= 1 {
            return starting_face as usize - 1;
        }

        self.inside_face(Point::new(0.0, 0.0)).unwrap_or_default()
    }

    fn inside_face(&self, point: Point) -> Option<usize> {
        for (index, face) in self.faces.iter().enumerate() {
            let polygon = Polygon::new(face.iter().map(|point| self.points[*point]).collect());
            match polygon.inside(point) {
                crate::geometry::PolygonIntersection::Inside => return Some(index),
                crate::geometry::PolygonIntersection::Border => return None,
                _ => {}
            }
        }
        None
    }

    fn faces_containing_point(&self, point: usize) -> impl Iterator<Item = usize> + '_ {
        self.faces
            .iter()
            .enumerate()
            .filter_map(move |(index, face)| face.contains(&point).then_some(index))
    }

    /// One face's own image of a point, before [`Self::folded_points`] averages
    /// it away.
    ///
    /// `pub(crate)` so [`crate::folding3d`] can be diffed against it face by
    /// face. That comparison is the only cross-check the 3D placement has
    /// against code someone else wrote — a half-turn about an in-sheet axis
    /// restricted to the sheet plane *is* this reflection — and it has to be
    /// made here rather than against `folded_points`, whose averaging is a
    /// different answer on any document the placement is not path-independent
    /// on.
    pub(crate) fn fold_movement(
        &self,
        point: usize,
        face: usize,
        positions: &FacePositions,
    ) -> Point {
        self.fold_point(self.points[point], face, positions)
    }

    /// Where `face` carries any point of it — the same reflection chain
    /// [`Self::fold_movement`] walks for a vertex, from the face back to the
    /// starting face across each crease the walk folded it over. A rigid
    /// flat fold moves a face as one piece, so this places an interior point
    /// (an auxiliary line's endpoint, say) exactly where the face's own
    /// vertices land.
    pub(crate) fn fold_point(&self, mut p: Point, face: usize, positions: &FacePositions) -> Point {
        let mut destination_face = face;
        while destination_face != positions.starting_face {
            let Some(line_index) = positions.associated_line[destination_face] else {
                break;
            };
            let line = self.lines[line_index];
            p = find_line_symmetry_point(self.points[line.begin], self.points[line.end], p);
            let Some(next_face) = positions.next_face[destination_face] else {
                break;
            };
            destination_face = next_face;
        }
        p
    }
}

// --- the held face -----------------------------------------------------------
//
// **Ori Studio native** (`implementation-plans/hold-still-face.md`, build
// decision 2). Oriedita's default starting face is the face `inside((0, 0))`,
// and face 1 whenever the origin lies on a crease; that port is
// [`FoldGraph::resolve_starting_face`] and stays as it is. The rule here is
// the one Fold's first Import CP already holds the paper by
// (`oristudio-fold`'s `import::root_face`), at the same point, so a sheet
// folded in Edit and the same sheet imported into Fold hold the same face.

/// How near a face's edge a point must come to touch the face, as a fraction
/// of the paper's longer side: Fold's `TOL` (`oristudio_geometry::tol::TOL`,
/// "1e-6 of the sheet", whose longer side is 1 there), so the two read a point
/// on a crease alike.
const HELD_FACE_TOLERANCE: f64 = 1e-6;

/// The face a fold holds still, as [`FoldGraph::held_face`] finds it.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct HeldFaceHit {
    /// 0-based, as `faces` numbers it.
    pub face: usize,
    /// Inside the face by more than the tolerance: the point the face was
    /// found under when it lies inside it, else the face's interior point.
    pub point: Point,
    pub found: HeldFaceFound,
}

/// The face under the middle of the paper ([`FoldGraph::face_at_middle`]).
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct MiddleFace {
    pub face: usize,
    /// The middle of the paper: its faces' area centroid.
    pub middle: Point,
    /// No face is under the middle (a sheet that bends round it, or a hole
    /// there), so `face` is the face nearest it.
    pub nearest: bool,
}

impl FoldGraph {
    /// Face `face`'s ring in crease-pattern coordinates; empty when there is
    /// no such face.
    pub(crate) fn face_ring(&self, face: usize) -> Vec<Point> {
        self.faces
            .get(face)
            .map(|ring| {
                ring.iter()
                    .filter_map(|&point| self.points.get(point).copied())
                    .collect()
            })
            .unwrap_or_default()
    }

    /// The face under `spot`: the one face holding it by more than the
    /// tolerance; otherwise, of the faces it touches (it lies on a crease, a
    /// vertex or the paper's edge), the first counter-clockwise from +x by
    /// the direction of its centroid, seen with y up as Fold sees the sheet.
    /// The choice depends on where the faces lie, never on how they are
    /// numbered. `None` when `spot` touches no face: off the paper, or in a
    /// hole.
    pub(crate) fn face_at(&self, spot: Point) -> Option<usize> {
        PaperFaces::of(self).face_at(spot)
    }

    /// The face under the middle of the paper ([`Self::face_at`]), or, when
    /// none is, the face nearest it (ties to the lower index). The middle is
    /// the area centroid of the faces: the middle of a square's or a
    /// rectangle's bounds, and for any convex sheet the point Fold's first
    /// Import CP holds (the flat sheet's witness, its outline's centroid).
    /// `None` only when no face has any area.
    pub(crate) fn face_at_middle(&self) -> Option<MiddleFace> {
        PaperFaces::of(self).face_at_middle()
    }

    /// A point inside face `face` by more than the tolerance, where a dot on
    /// it can sit: `near` when it is, else the face's centroid when that is
    /// (as it always is for a convex face), else the middle of the widest run
    /// across the face along a row.
    pub(crate) fn face_interior(&self, face: usize, near: Point) -> Point {
        PaperFaces::of(self).interior(face, near)
    }

    /// The face a fold holds still for `spot`: the face under it, or, when no
    /// spot is given or it is not on this paper, the face under the middle
    /// ([`Self::face_at_middle`]). `None` only when no face has any area.
    pub(crate) fn held_face(&self, spot: Option<Point>) -> Option<HeldFaceHit> {
        let under_spot = spot.and_then(|spot| Some((self.face_at(spot)?, spot)));
        let (face, at, found) = match under_spot {
            Some((face, spot)) => (face, spot, HeldFaceFound::Spot),
            None => {
                let middle = self.face_at_middle()?;
                let found = if middle.nearest {
                    HeldFaceFound::Nearest
                } else {
                    HeldFaceFound::Middle
                };
                (middle.face, middle.middle, found)
            }
        };
        Some(HeldFaceHit {
            face,
            point: self.face_interior(face, at),
            found,
        })
    }

    /// Whether face `face` lies on the other side of the paper from the face
    /// a fold from `starting_face` holds (resolved as the fold resolves it):
    /// Oriedita's face positions count the creases crossed from the starting
    /// face, which is 1, so the starting face's side is odd.
    pub(crate) fn across_the_paper(
        &self,
        starting_face: i32,
        face: usize,
    ) -> Result<bool, FoldGraphError> {
        let positions = self.face_positions(starting_face)?;
        Ok(positions
            .face_position
            .get(face)
            .is_some_and(|position| position % 2 == 0))
    }
}

/// The faces of a sheet as the held face reads them: their rings in
/// crease-pattern coordinates, and the tolerance a point is read against.
struct PaperFaces {
    rings: Vec<Vec<Point>>,
    tolerance: f64,
}

impl PaperFaces {
    fn of(graph: &FoldGraph) -> Self {
        let rings: Vec<Vec<Point>> = (0..graph.faces.len())
            .map(|face| graph.face_ring(face))
            .collect();
        let (mut min, mut max) = (
            Point::new(f64::INFINITY, f64::INFINITY),
            Point::new(f64::NEG_INFINITY, f64::NEG_INFINITY),
        );
        for point in rings.iter().flatten() {
            min = Point::new(min.x.min(point.x), min.y.min(point.y));
            max = Point::new(max.x.max(point.x), max.y.max(point.y));
        }
        let span = (max.x - min.x).max(max.y - min.y);
        let tolerance = if span.is_finite() {
            span * HELD_FACE_TOLERANCE
        } else {
            0.0
        };
        Self { rings, tolerance }
    }

    /// See [`FoldGraph::face_at`].
    fn face_at(&self, p: Point) -> Option<usize> {
        let mut inside = (0..self.rings.len()).filter(|&f| self.holds(f, p));
        if let (Some(face), None) = (inside.next(), inside.next()) {
            return Some(face);
        }
        let bearing = |f: usize| {
            ring_centroid(&self.rings[f])
                .map_or(f64::INFINITY, |(centroid, _)| bearing(p, centroid))
        };
        (0..self.rings.len())
            .filter(|&f| self.touches(f, p))
            .min_by(|&f, &g| bearing(f).total_cmp(&bearing(g)))
    }

    /// The area centroid of the faces; see [`FoldGraph::face_at_middle`].
    fn middle(&self) -> Option<Point> {
        let (mut area, mut x, mut y) = (0.0, 0.0, 0.0);
        for (centroid, face_area) in self.rings.iter().filter_map(|ring| ring_centroid(ring)) {
            area += face_area;
            x += centroid.x * face_area;
            y += centroid.y * face_area;
        }
        (area > 0.0 && area.is_finite()).then(|| Point::new(x / area, y / area))
    }

    /// See [`FoldGraph::face_at_middle`].
    fn face_at_middle(&self) -> Option<MiddleFace> {
        let middle = self.middle()?;
        if let Some(face) = self.face_at(middle) {
            return Some(MiddleFace {
                face,
                middle,
                nearest: false,
            });
        }
        let distance = |f: usize| ring_boundary_distance(&self.rings[f], middle);
        (0..self.rings.len())
            .filter(|&f| ring_centroid(&self.rings[f]).is_some())
            .min_by(|&f, &g| distance(f).total_cmp(&distance(g)))
            .map(|face| MiddleFace {
                face,
                middle,
                nearest: true,
            })
    }

    /// Whether face `f` holds `p` by more than the tolerance: Fold's
    /// `convex::contains_point(ring, p, TOL)` for a convex face, and the
    /// same reading of a face that is not convex.
    fn holds(&self, f: usize, p: Point) -> bool {
        let ring = &self.rings[f];
        ring.len() >= 3
            && ring_boundary_distance(ring, p) > self.tolerance
            && ring_contains(ring, p)
    }

    /// Whether `p` lies in face `f` or within the tolerance of its edge:
    /// Fold's `convex::contains_point(ring, p, -TOL)`.
    fn touches(&self, f: usize, p: Point) -> bool {
        let ring = &self.rings[f];
        ring_boundary_distance(ring, p) <= self.tolerance
            || (ring.len() >= 3 && ring_contains(ring, p))
    }

    /// See [`FoldGraph::face_interior`]: the rows tried are the centroid's,
    /// then [`INTERIOR_ROWS`] spread over the face's height.
    fn interior(&self, f: usize, near: Point) -> Point {
        if self.holds(f, near) {
            return near;
        }
        let ring = &self.rings[f];
        let Some((centroid, _)) = ring_centroid(ring) else {
            return near;
        };
        if self.holds(f, centroid) {
            return centroid;
        }
        let (top, bottom) = ring.iter().fold(
            (f64::INFINITY, f64::NEG_INFINITY),
            |(top, bottom), point| (top.min(point.y), bottom.max(point.y)),
        );
        let rows = std::iter::once(centroid.y).chain(
            (1..=INTERIOR_ROWS)
                .map(|k| top + (bottom - top) * k as f64 / (INTERIOR_ROWS + 1) as f64),
        );
        let mut best: Option<(f64, Point)> = None;
        for y in rows {
            let mut crossings: Vec<f64> = (0..ring.len())
                .filter_map(|i| {
                    let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
                    ((a.y > y) != (b.y > y)).then(|| a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y))
                })
                .collect();
            crossings.sort_by(f64::total_cmp);
            for run in crossings.chunks_exact(2) {
                let at = Point::new((run[0] + run[1]) / 2.0, y);
                let width = run[1] - run[0];
                if best.is_none_or(|(widest, _)| width > widest) && self.holds(f, at) {
                    best = Some((width, at));
                }
            }
        }
        best.map_or(centroid, |(_, at)| at)
    }
}

/// How many rows across a face [`PaperFaces::interior`] tries besides its
/// centroid's (the frontend's `ringInterior` tries as many).
const INTERIOR_ROWS: usize = 7;

/// The direction of `to` from `from`, counter-clockwise from +x in `[0, 2π)`,
/// seen with y up: crease-pattern coordinates are y-down, so their y is
/// turned over, which puts the bearing in the frame Fold's `root_face`
/// measures it in (Import CP reads a crease pattern as drawn, into its y-up
/// sheet frame).
fn bearing(from: Point, to: Point) -> f64 {
    (from.y - to.y)
        .atan2(to.x - from.x)
        .rem_euclid(std::f64::consts::TAU)
}

/// A ring's area centroid and its area, whichever way it winds; `None` for a
/// ring with no area. Taken about its first point, so a ring far from the
/// origin keeps its precision (as Fold's `convex::centroid` does).
fn ring_centroid(ring: &[Point]) -> Option<(Point, f64)> {
    let origin = *ring.first()?;
    let (mut twice_area, mut x, mut y) = (0.0, 0.0, 0.0);
    for (index, a) in ring.iter().enumerate() {
        let b = ring[(index + 1) % ring.len()];
        let (ax, ay) = (a.x - origin.x, a.y - origin.y);
        let (bx, by) = (b.x - origin.x, b.y - origin.y);
        let cross = ax * by - bx * ay;
        twice_area += cross;
        x += (ax + bx) * cross;
        y += (ay + by) * cross;
    }
    if twice_area == 0.0 || !twice_area.is_finite() {
        return None;
    }
    Some((
        Point::new(
            origin.x + x / (3.0 * twice_area),
            origin.y + y / (3.0 * twice_area),
        ),
        twice_area.abs() / 2.0,
    ))
}

/// Whether `p` lies inside `ring` by the even-odd rule. Read only for points
/// off its boundary, where the crossing count is exact.
fn ring_contains(ring: &[Point], p: Point) -> bool {
    let mut inside = false;
    for (index, a) in ring.iter().enumerate() {
        let b = ring[(index + 1) % ring.len()];
        if (a.y > p.y) != (b.y > p.y) && p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y) {
            inside = !inside;
        }
    }
    inside
}

/// The distance from `p` to the nearest point of `ring`'s edges; infinite for
/// an empty ring.
fn ring_boundary_distance(ring: &[Point], p: Point) -> f64 {
    ring.iter()
        .enumerate()
        .map(|(index, &a)| segment_distance(p, a, ring[(index + 1) % ring.len()]))
        .fold(f64::INFINITY, f64::min)
}

/// The distance from `p` to the segment `a b`.
fn segment_distance(p: Point, a: Point, b: Point) -> f64 {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let length_squared = dx * dx + dy * dy;
    let t = if length_squared > 0.0 {
        (((p.x - a.x) * dx + (p.y - a.y) * dy) / length_squared).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (a.x + t * dx - p.x).hypot(a.y + t * dy - p.y)
}

fn face_contains_line(face: &[usize], begin: usize, end: usize) -> bool {
    if face.is_empty() {
        return false;
    }

    for index in 0..face.len() {
        let a = face[index];
        let b = face[(index + 1) % face.len()];
        if (a == begin && b == end) || (a == end && b == begin) {
            return true;
        }
    }

    false
}

/// Side of one bucket in [`VertexIndex`], in paper units.
///
/// Four times [`Epsilon::POINT`], so a candidate within the merge radius is
/// never more than one bucket away on either axis and the `-1..=1` sweep below
/// is exhaustive with three decimal orders of slack against the rounding in
/// `coordinate / CELL`.
const VERTEX_BUCKET: f64 = Epsilon::POINT * 4.0;

/// The arrangement's point set, plus a uniform grid over it.
///
/// **An index, not a change of rule.** [`Self::index_of`] returns the same
/// answer as the linear `points.iter().position(|p| equal(*p, point))` it
/// replaces — the *lowest* index within [`Epsilon::POINT`] of `point`, and a
/// fresh index when there is none — because the bucket sweep is a superset of
/// the candidates and the minimum is taken over it. `points_dedup_exactly_as_a_linear_scan_does`
/// asserts that against the scan itself.
///
/// It exists because the scan is quadratic and every arrangement pays it.
/// `CheckCamv` runs on the 120 ms debounced post-edit path and, on a document
/// carrying a non-classic crease, reaches `interior_border_segments`, which
/// builds a full arrangement: measured on the corpus's 9,162-segment
/// `ALL-combined.fold`, that one build was 42 ms of a 53 ms check against 5.5 ms
/// for Oriedita's `check4` alone. The work is wanted; paying `O(n^2)` for it is
/// not.
pub(crate) struct VertexIndex {
    points: Vec<Point>,
    buckets: HashMap<(i64, i64), Vec<usize>>,
}

impl VertexIndex {
    pub(crate) fn with_capacity(capacity: usize) -> Self {
        Self {
            points: Vec::with_capacity(capacity),
            buckets: HashMap::with_capacity(capacity),
        }
    }

    /// Bucket coordinates. A non-finite coordinate saturates, which is harmless:
    /// `equal` is false against a NaN either way, so such a point is pushed as
    /// its own vertex exactly as the linear scan pushed it.
    fn bucket(point: Point) -> (i64, i64) {
        (
            (point.x / VERTEX_BUCKET).floor() as i64,
            (point.y / VERTEX_BUCKET).floor() as i64,
        )
    }

    pub(crate) fn index_of(&mut self, point: Point) -> usize {
        let (bx, by) = Self::bucket(point);
        let mut found: Option<usize> = None;
        for dx in -1..=1 {
            for dy in -1..=1 {
                // Saturating, because a coordinate far enough out (or not finite
                // at all) saturates the cast. Such points then share one bucket
                // and are separated by `equal` as they always were.
                let neighbour = (bx.saturating_add(dx), by.saturating_add(dy));
                let Some(bucket) = self.buckets.get(&neighbour) else {
                    continue;
                };
                for &candidate in bucket {
                    if equal(self.points[candidate], point) {
                        found = Some(found.map_or(candidate, |best| best.min(candidate)));
                    }
                }
            }
        }
        if let Some(index) = found {
            return index;
        }

        let index = self.points.len();
        self.points.push(point);
        self.buckets.entry((bx, by)).or_default().push(index);
        index
    }

    pub(crate) fn into_points(self) -> Vec<Point> {
        self.points
    }
}

/// How near a crease's interior a vertex has to be to count as a junction on
/// it: `rhit`, the radius `determine_line_segment_intersection_sweet` already
/// uses to call an end at a crossing a T. The junctions it misses are its own
/// Ts with the crossing a rounding error past the bar's end, so this is the
/// classifier's own notion of "on", without its 1e-12 inside test.
const MISSED_JUNCTION_RADIUS: f64 = Epsilon::UNKNOWN_001;

/// The overlay with every crease split at each vertex that lies on its
/// interior — within [`MISSED_JUNCTION_RADIUS`] of it and clear of its ends —
/// or `None` when no vertex does.
///
/// **Ori Studio native**, for [`FoldGraph::from_subface_segments`] and
/// [`FoldGraph::from_cell_segments`] only. A
/// vertex is whatever [`VertexIndex`] welds the segment ends into, so a cut
/// lands exactly on the point the graph will build, and the arrangement
/// traces as if `divide_intersections` had found the junction. Candidates come
/// from the segments' bounding boxes through the ported [`QuadTree`], so the
/// pass costs a query per vertex rather than a scan of every segment.
fn split_at_missed_junctions(segments: &[LineSegment]) -> Option<Vec<LineSegment>> {
    let mut index = VertexIndex::with_capacity(segments.len() * 2);
    let ends: Vec<(usize, usize)> = segments
        .iter()
        .map(|segment| (index.index_of(segment.a), index.index_of(segment.b)))
        .collect();
    let points = index.into_points();
    let boxes = segments
        .iter()
        .map(|segment| BBox::from_segment(segment.a, segment.b))
        .collect();
    let tree = QuadTree::new(boxes, &points, Comparator::Expand);

    let mut cuts: Vec<Vec<(f64, usize)>> = vec![Vec::new(); segments.len()];
    for (vertex, &point) in points.iter().enumerate() {
        let near = BBox {
            l: point.x - MISSED_JUNCTION_RADIUS,
            r: point.x + MISSED_JUNCTION_RADIUS,
            b: point.y - MISSED_JUNCTION_RADIUS,
            t: point.y + MISSED_JUNCTION_RADIUS,
        };
        for candidate in tree.collect_rectangle(near) {
            let (begin, end) = ends[candidate];
            if vertex == begin || vertex == end {
                continue;
            }
            let segment = &segments[candidate];
            let (dx, dy) = (segment.b.x - segment.a.x, segment.b.y - segment.a.y);
            let length = (dx * dx + dy * dy).sqrt();
            if length == 0.0 {
                continue;
            }
            let along = ((point.x - segment.a.x) * dx + (point.y - segment.a.y) * dy) / length;
            let across =
                ((point.x - segment.a.x) * dy - (point.y - segment.a.y) * dx).abs() / length;
            // Clear of both ends by more than the weld, or the cut would be a
            // sliver the graph folds back into the end it started from.
            if across < MISSED_JUNCTION_RADIUS
                && along > Epsilon::POINT
                && along < length - Epsilon::POINT
            {
                cuts[candidate].push((along, vertex));
            }
        }
    }
    if cuts.iter().all(Vec::is_empty) {
        return None;
    }

    // A piece can land on a segment that already runs between the same two
    // vertices — a stacked crease that did end at the junction — and a second
    // edge between one pair of vertices is not an arrangement the trace can
    // read. Keep the first, as `remove_line_segment_set_duplicates` does.
    let mut sealed = Vec::with_capacity(segments.len());
    let mut seen = std::collections::HashSet::new();
    let mut keep = |segment: LineSegment, from: usize, to: usize| {
        if from != to && seen.insert((from.min(to), from.max(to))) {
            sealed.push(segment);
        }
    };
    for ((segment, mut at), &(begin, end)) in segments.iter().zip(cuts).zip(&ends) {
        at.sort_by(|left, right| left.0.total_cmp(&right.0));
        let (mut from, mut from_vertex) = (segment.a, begin);
        for (_, vertex) in at {
            keep(
                segment.with_coordinates(from, points[vertex]),
                from_vertex,
                vertex,
            );
            (from, from_vertex) = (points[vertex], vertex);
        }
        keep(segment.with_coordinates(from, segment.b), from_vertex, end);
    }
    Some(sealed)
}

/// Rotate the ring so its lowest point id comes first.
///
/// The `remove(0)`/`push` loop this replaces stopped after the smallest `k` with
/// `face[k] == minimum`, which is exactly `position`, and cost `O(n^2)` getting
/// there. Duplicate ids do not separate the two forms: both stop at the first
/// slot holding the minimum.
/// Union-find root with path halving, for [`FoldGraph::line_components`] and
/// the face-level unions in `folding3d::cells`.
pub(crate) fn root(parent: &mut [usize], mut node: usize) -> usize {
    while parent[node] != node {
        parent[node] = parent[parent[node]];
        node = parent[node];
    }
    node
}

fn align_face(face: &mut [usize]) {
    let Some(minimum) = face.iter().copied().min() else {
        return;
    };
    let Some(at) = face.iter().position(|point| *point == minimum) else {
        return;
    };
    face.rotate_left(at);
}

fn add_face(face: Vec<usize>, faces: &mut Vec<Vec<usize>>, face_point_map: &mut [Vec<usize>]) {
    let face_index = faces.len();
    for point in &face {
        if let Some(entries) = face_point_map.get_mut(*point) {
            entries.push(face_index);
        }
    }
    faces.push(face);
}

fn face_area(face: &[usize], points: &[Point]) -> f64 {
    let vertices = face
        .iter()
        .filter_map(|index| points.get(*index).copied())
        .collect::<Vec<_>>();
    Polygon::new(vertices).calculate_area()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geometry::LineColor;

    /// The all-faces scan [`FoldGraph::line_face_border`] replaces, kept as the
    /// reference the cache is checked against.
    fn scanned_line_face_border(graph: &FoldGraph, line_index: usize) -> Option<(usize, usize)> {
        let line = graph.lines.get(line_index)?;
        let mut min = usize::MAX;
        let mut max = 0usize;
        let mut found = false;
        for (face_index, face) in graph.faces.iter().enumerate() {
            if face_contains_line(face, line.begin, line.end) {
                min = min.min(face_index);
                max = max.max(face_index);
                found = true;
            }
        }
        found.then_some((min, max))
    }

    fn assert_line_face_borders_match_scan(segments: &[LineSegment]) {
        let graph = FoldGraph::from_segments(segments, true);
        // Guard the guard: a graph whose faces were rejected answers `None`
        // everywhere, which would make the comparison below vacuous.
        assert!(graph.include_faces, "fixture produced no faces");
        assert!(!graph.faces.is_empty(), "fixture produced no faces");
        for line_index in 0..graph.lines.len() {
            assert_eq!(
                graph.line_face_border(line_index),
                scanned_line_face_border(&graph, line_index),
                "line {line_index} disagrees with the all-faces scan"
            );
        }
    }

    /// An `n` x `n` grid emitted one cell edge at a time.
    ///
    /// Full-length crossing lines would not do: `from_segments` takes its points
    /// from segment *endpoints*, so undivided crossings contribute no vertex and
    /// the graph comes back with no faces at all. Callers in `folding.rs` reach
    /// the graph only after `divide_intersections`; this is the same shape.
    ///
    /// Border on the perimeter and creases inside, because that is what a sheet
    /// is. An all-`Black0` grid — which this used to be — is a document in which
    /// every interior cell is enclosed by border on all four sides, so
    /// [`FoldGraph::without_hole_faces`] reads the interior as holes and the
    /// fixture quietly shrinks from `n²` faces to its perimeter ring. That
    /// ambiguity is real and covered by its own test below; it has no business
    /// thinning the arrangement these tests are about.
    fn grid_segments(n: usize) -> Vec<LineSegment> {
        let step = 400.0 / n as f64;
        let at = |i: usize| i as f64 * step;
        let color = |i: usize| {
            if i == 0 || i == n {
                LineColor::Black0
            } else {
                LineColor::Blue2
            }
        };
        let mut segments = Vec::new();
        for i in 0..=n {
            for j in 0..n {
                segments.push(LineSegment::with_color(
                    Point::new(at(i), at(j)),
                    Point::new(at(i), at(j + 1)),
                    color(i),
                ));
                segments.push(LineSegment::with_color(
                    Point::new(at(j), at(i)),
                    Point::new(at(j + 1), at(i)),
                    color(i),
                ));
            }
        }
        segments
    }

    /// A square sheet with a rectangular hole cut out of it, and one crease from
    /// the hole to the outer boundary so the paper region is simply connected.
    fn holed_sheet() -> Vec<LineSegment> {
        let border = |ax: f64, ay: f64, bx: f64, by: f64| {
            LineSegment::with_color(Point::new(ax, ay), Point::new(bx, by), LineColor::Black0)
        };
        let mut segments = vec![
            border(-200.0, -200.0, 50.0, -200.0),
            border(50.0, -200.0, 200.0, -200.0),
            border(200.0, -200.0, 200.0, 200.0),
            border(200.0, 200.0, 50.0, 200.0),
            border(50.0, 200.0, -200.0, 200.0),
            border(-200.0, 200.0, -200.0, -200.0),
            border(50.0, -50.0, 100.0, -50.0),
            border(100.0, -50.0, 100.0, 50.0),
            border(100.0, 50.0, 50.0, 50.0),
            border(50.0, 50.0, 50.0, -50.0),
        ];
        for (ax, ay, bx, by) in [(50.0, -200.0, 50.0, -50.0), (50.0, 50.0, 50.0, 200.0)] {
            segments.push(LineSegment::with_color(
                Point::new(ax, ay),
                Point::new(bx, by),
                LineColor::Blue2,
            ));
        }
        segments
    }

    /// The reported bug: the hole was traced as paper, so its border segments
    /// carried two faces each and read as creases.
    #[test]
    fn a_hole_in_the_sheet_is_not_traced_as_paper() {
        let graph = FoldGraph::from_sheet_segments(&holed_sheet());
        assert!(graph.include_faces, "the arrangement traces");
        assert_eq!(
            graph.faces.len(),
            2,
            "two paper faces either side of the fold line, and no filled hole"
        );

        // The point of dropping it: every border segment now belongs to one
        // traced face, so `initial_hierarchy_from_graph` skips them all.
        for (index, line) in graph.lines.iter().enumerate() {
            if line.color != LineColor::Black0 {
                continue;
            }
            let border = graph.line_face_border(index);
            assert!(
                border.is_none_or(|(first, second)| first == second),
                "border line {index} still looks like a join: {border:?}"
            );
        }
    }

    /// The clause this repo adds to Flat-Folder's rule. Both halves of a divided
    /// square have every edge in `Black0`, and upstream's unclaused filter — its
    /// only guard is `FV.length > 1` — would drop both and leave nothing.
    #[test]
    fn a_square_split_by_an_interior_border_keeps_both_halves() {
        let border = |ax: f64, ay: f64, bx: f64, by: f64| {
            LineSegment::with_color(Point::new(ax, ay), Point::new(bx, by), LineColor::Black0)
        };
        let segments = vec![
            border(0.0, 0.0, 100.0, 0.0),
            border(100.0, 0.0, 200.0, 0.0),
            border(200.0, 0.0, 200.0, 200.0),
            border(200.0, 200.0, 100.0, 200.0),
            border(100.0, 200.0, 0.0, 200.0),
            border(0.0, 200.0, 0.0, 0.0),
            border(100.0, 0.0, 100.0, 200.0),
        ];

        let graph = FoldGraph::from_sheet_segments(&segments);
        assert_eq!(
            graph.faces.len(),
            2,
            "neither half is enclosed — each carries outer-boundary edges"
        );
    }

    /// A document drawn entirely in border colour is genuinely ambiguous: every
    /// interior cell is enclosed by border on all four sides, and nothing local
    /// distinguishes "hole" from "separate piece".
    ///
    /// So the filter declines to answer, and this pins that. It used to drop the
    /// enclosed cell and still fold `Solved` — a silent wrong answer, and a
    /// worse failure than the ambiguity it came from. Nothing is being folded on
    /// a document with no crease anyway, so keeping the reading it has always
    /// had costs nothing.
    #[test]
    fn an_all_border_grid_is_left_alone() {
        let step = 100.0;
        let at = |i: usize| i as f64 * step;
        let mut segments = Vec::new();
        for i in 0..=3 {
            for j in 0..3 {
                segments.push(LineSegment::with_color(
                    Point::new(at(i), at(j)),
                    Point::new(at(i), at(j + 1)),
                    LineColor::Black0,
                ));
                segments.push(LineSegment::with_color(
                    Point::new(at(j), at(i)),
                    Point::new(at(j + 1), at(i)),
                    LineColor::Black0,
                ));
            }
        }

        let graph = FoldGraph::from_sheet_segments(&segments);
        assert_eq!(
            graph.faces.len(),
            9,
            "no crease, so no reading of which cells are paper — all nine stay"
        );
    }

    /// A hole cannot be the thing holding the sheet together.
    ///
    /// A plus-shaped sheet whose centre square is drawn in border colour has
    /// four arms that touch each other only at that square's corners, so the
    /// centre is a cut vertex of the dual graph. It is enclosed and all-border,
    /// which is everything the rule looks at — and dropping it separated all
    /// four arms, turning a document that folds into `fold_disconnected`.
    #[test]
    fn a_drop_that_would_fragment_the_sheet_is_declined() {
        let border = |ax: f64, ay: f64, bx: f64, by: f64| {
            LineSegment::with_color(Point::new(ax, ay), Point::new(bx, by), LineColor::Black0)
        };
        let mut segments: Vec<LineSegment> = [
            // The plus outline.
            ((-50.0, -150.0), (50.0, -150.0)),
            ((50.0, -150.0), (50.0, -50.0)),
            ((50.0, -50.0), (150.0, -50.0)),
            ((150.0, -50.0), (150.0, 50.0)),
            ((150.0, 50.0), (50.0, 50.0)),
            ((50.0, 50.0), (50.0, 150.0)),
            ((50.0, 150.0), (-50.0, 150.0)),
            ((-50.0, 150.0), (-50.0, 50.0)),
            ((-50.0, 50.0), (-150.0, 50.0)),
            ((-150.0, 50.0), (-150.0, -50.0)),
            ((-150.0, -50.0), (-50.0, -50.0)),
            ((-50.0, -50.0), (-50.0, -150.0)),
            // The centre square, every edge with paper on both sides.
            ((-50.0, -50.0), (50.0, -50.0)),
            ((50.0, -50.0), (50.0, 50.0)),
            ((50.0, 50.0), (-50.0, 50.0)),
            ((-50.0, 50.0), (-50.0, -50.0)),
        ]
        .iter()
        .map(|((ax, ay), (bx, by))| border(*ax, *ay, *bx, *by))
        .collect();
        for ((ax, ay), (bx, by)) in [
            ((-50.0, -150.0), (50.0, -50.0)),
            ((50.0, -50.0), (150.0, 50.0)),
            ((50.0, 150.0), (-50.0, 50.0)),
            ((-50.0, 50.0), (-150.0, -50.0)),
        ] {
            segments.push(LineSegment::with_color(
                Point::new(ax, ay),
                Point::new(bx, by),
                LineColor::Red1,
            ));
        }

        let graph = FoldGraph::from_sheet_segments(&segments);
        assert_eq!(
            graph.faces.len(),
            9,
            "the centre is enclosed and all-border, but the four arms reach each \
             other only through it"
        );
        assert!(
            graph.face_positions(1).is_ok(),
            "and so the walk still reaches every face"
        );
    }

    /// A document with no border lines at all — the common case — must be
    /// untouched. No face can be all-border, so the filter is a no-op.
    #[test]
    fn a_document_with_no_border_lines_is_untouched() {
        let creases: Vec<LineSegment> = grid_segments(4)
            .into_iter()
            .map(|segment| segment.with_line_color(LineColor::Blue2))
            .collect();
        let graph = FoldGraph::from_sheet_segments(&creases);
        assert_eq!(graph.faces.len(), 16);
    }

    /// The cache is only a faster way to compute the scan, so it must agree with
    /// it line for line — including the `None`s, which are what the callers in
    /// `folding.rs` branch on.
    #[test]
    fn line_face_border_matches_the_all_faces_scan() {
        assert_line_face_borders_match_scan(&grid_segments(1));
        assert_line_face_borders_match_scan(&grid_segments(4));
        assert_line_face_borders_match_scan(&grid_segments(9));
    }

    /// A graph built without faces has no borders to report, and must say so
    /// rather than index into an empty cache.
    #[test]
    fn line_face_border_is_empty_without_faces() {
        let graph = FoldGraph::from_segments(&grid_segments(2), false);
        assert!(graph.faces.is_empty());
        for line_index in 0..graph.lines.len() {
            assert_eq!(graph.line_face_border(line_index), None);
        }
        assert_eq!(graph.line_face_border(usize::MAX), None);
    }

    /// The linear scan [`VertexIndex`] replaces, kept as the reference.
    fn scanned_points(segments: &[LineSegment]) -> Vec<Point> {
        let mut points: Vec<Point> = Vec::new();
        let mut push = |point: Point| {
            if points
                .iter()
                .position(|candidate| equal(*candidate, point))
                .is_none()
            {
                points.push(point);
            }
        };
        for segment in segments {
            push(segment.a);
            push(segment.b);
        }
        points
    }

    /// Deterministic points clustered around the merge radius.
    ///
    /// The interesting inputs are not "far apart" or "identical" — both forms
    /// agree trivially on those. They are points a hair either side of
    /// `Epsilon::POINT` from each other, and points that straddle a bucket
    /// boundary, which is the only place a grid can differ from a scan.
    fn near_coincident_segments() -> Vec<LineSegment> {
        let mut state: u64 = 0x2545_F491_4F6C_DD1D;
        let mut next = || {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            (state >> 11) as f64 / (1u64 << 53) as f64
        };
        // Snap onto a lattice whose pitch is the merge radius, then jitter by up
        // to twice it: every pair is within a bucket or two of a merge decision.
        let pitch = Epsilon::POINT;
        let mut segments = Vec::new();
        for _ in 0..600 {
            let mut point = || {
                let cell_x = (next() * 12.0).floor();
                let cell_y = (next() * 12.0).floor();
                Point::new(
                    cell_x * pitch + (next() - 0.5) * 2.0 * pitch,
                    cell_y * pitch + (next() - 0.5) * 2.0 * pitch,
                )
            };
            segments.push(LineSegment::with_color(point(), point(), LineColor::Red1));
        }
        segments
    }

    #[test]
    fn points_dedup_exactly_as_a_linear_scan_does() {
        let segments = near_coincident_segments();
        let graph = FoldGraph::from_segments(&segments, false);
        assert_eq!(
            graph.points,
            scanned_points(&segments),
            "the grid must return the same vertex, in the same order, as the scan"
        );
        assert!(
            graph.points.len() > 60,
            "the generator has to actually merge some and keep others; got {}",
            graph.points.len()
        );
    }

    /// The whole arrangement, not just the point list: a differing vertex id
    /// would move every face.
    #[test]
    fn the_arrangement_is_unchanged_on_a_grid_with_shared_vertices() {
        let mut segments = Vec::new();
        for i in 0..=8 {
            let t = f64::from(i) * 25.0;
            segments.push(LineSegment::with_color(
                Point::new(t, 0.0),
                Point::new(t, 200.0),
                LineColor::Red1,
            ));
            segments.push(LineSegment::with_color(
                Point::new(0.0, t),
                Point::new(200.0, t),
                LineColor::Blue2,
            ));
        }
        let graph = FoldGraph::from_segments(&segments, true);
        assert_eq!(graph.points, scanned_points(&segments));
        assert_eq!(
            graph.lines.len(),
            segments.len(),
            "one graph line per segment, in order"
        );
    }

    /// `align_face` rotates to the first slot holding the minimum, duplicates or
    /// not — the property the `remove(0)` loop had.
    #[test]
    fn a_face_ring_is_rotated_to_its_lowest_point_id() {
        let mut ring = vec![7, 3, 9, 3, 5];
        align_face(&mut ring);
        assert_eq!(ring, vec![3, 9, 3, 5, 7]);

        let mut already = vec![1, 4, 2];
        align_face(&mut already);
        assert_eq!(already, vec![1, 4, 2]);

        let mut empty: Vec<usize> = Vec::new();
        align_face(&mut empty);
        assert!(empty.is_empty());
    }

    /// A crease shorter than the vertex-weld radius must not cost the pattern
    /// its faces.
    ///
    /// From `source_save_issue.osf` by way of its share link: the web planarizer
    /// cut two creases a few 1e-5 short of the vertex they end on, and each
    /// leftover tail arrived as its own crease. `Epsilon::POINT` is 2.5e-4, so
    /// `VertexIndex` welds such a tail's two endpoints into one graph vertex and
    /// the crease becomes a **self-loop**. Folding then refused with
    /// `fold_faces_unresolved` on a pattern that is otherwise sound.
    ///
    /// Tracing the loop itself fabricates a ring that steps into its own vertex
    /// (`[2, 4, 4, 3]`), and counting it inflates `E`. Either alone puts a sound
    /// pattern outside the gate's tolerance. Two placements, because the loop's
    /// vertex being busy or not changes which faces the walk was building when it
    /// met it.
    #[test]
    fn a_sub_tolerance_crease_does_not_discard_every_face() {
        let seg = |ax: f64, ay: f64, bx: f64, by: f64, color| {
            LineSegment::with_color(Point::new(ax, ay), Point::new(bx, by), color)
        };
        // A square with both diagonals: four border edges, four half-diagonals,
        // four triangles.
        let sound = vec![
            seg(-200.0, -200.0, 200.0, -200.0, LineColor::Black0),
            seg(200.0, -200.0, 200.0, 200.0, LineColor::Black0),
            seg(200.0, 200.0, -200.0, 200.0, LineColor::Black0),
            seg(-200.0, 200.0, -200.0, -200.0, LineColor::Black0),
            seg(-200.0, -200.0, 0.0, 0.0, LineColor::Red1),
            seg(0.0, 0.0, 200.0, 200.0, LineColor::Red1),
            seg(200.0, -200.0, 0.0, 0.0, LineColor::Blue2),
            seg(0.0, 0.0, -200.0, 200.0, LineColor::Blue2),
        ];
        let baseline = FoldGraph::from_segments(&sound, true);
        assert!(baseline.include_faces);
        assert_eq!(baseline.faces.len(), 4);

        // A tail an order of magnitude under `Epsilon::POINT`, hung off each of
        // the two vertices in turn.
        let tail = Epsilon::POINT / 10.0;
        for (where_, x, y) in [("centre", 0.0, 0.0), ("corner", -200.0, -200.0)] {
            let mut with_tail = sound.clone();
            with_tail.push(seg(x, y, x + tail, y + tail, LineColor::Red1));

            let graph = FoldGraph::from_segments(&with_tail, true);
            assert_eq!(
                graph.points.len(),
                baseline.points.len(),
                "{where_}: the tail's endpoints weld, so it adds no vertex"
            );
            assert!(
                graph.include_faces,
                "{where_}: one sub-tolerance crease must not clear the arrangement"
            );
            assert_eq!(
                graph.faces, baseline.faces,
                "{where_}: and must not change it either"
            );

            // The self-loop is still line 8 of 9: dropping it from the
            // arrangement must not renumber the lines, because callers address
            // segments by index (`exact_solve_input_from_fold` places by edge
            // position).
            assert_eq!(graph.lines.len(), with_tail.len());
            assert_eq!(
                graph.line_face_border(8),
                None,
                "{where_}: a self-loop borders nothing"
            );
        }
    }

    /// A self-loop never reaches a vertex's neighbour list.
    ///
    /// The second half of the same defect, and the half that kept the reported
    /// share link broken after the first was fixed. `r_point` ranks a vertex's
    /// neighbours by the angle *to* each of them; a self-loop offers the vertex
    /// itself, which has no direction, and the degenerate measurement scores a
    /// flat 215°. That is not a value the walk ignores — it beats every turn
    /// sharper than 215°, so wherever the arrangement has one, a walk merely
    /// passing through is diverted into a ring that leaves and re-enters the same
    /// point.
    ///
    /// Asserted on the structure rather than through a face count: whether a
    /// given pattern has a sharp enough turn next to its self-loop is incidental,
    /// and a fixture chosen to have one would be pinning the arithmetic of
    /// `angle` rather than the rule. The rule is that a point is not its own
    /// neighbour.
    #[test]
    fn a_self_loop_is_not_a_neighbour_of_its_own_vertex() {
        let seg = |ax: f64, ay: f64, bx: f64, by: f64, color| {
            LineSegment::with_color(Point::new(ax, ay), Point::new(bx, by), color)
        };
        let tail = Epsilon::POINT / 10.0;
        let segments = vec![
            seg(-200.0, -200.0, 200.0, -200.0, LineColor::Black0),
            seg(200.0, -200.0, 200.0, 200.0, LineColor::Black0),
            seg(200.0, 200.0, -200.0, 200.0, LineColor::Black0),
            seg(-200.0, 200.0, -200.0, -200.0, LineColor::Black0),
            seg(-200.0, -200.0, 0.0, 0.0, LineColor::Red1),
            seg(0.0, 0.0, 200.0, 200.0, LineColor::Red1),
            seg(0.0, 0.0, tail, tail, LineColor::Red1),
        ];
        let graph = FoldGraph::from_segments(&segments, true);
        let linking = graph.point_linking();

        let centre = graph
            .points
            .iter()
            .position(|point| equal(*point, Point::new(0.0, 0.0)))
            .expect("the tail welds onto the centre");
        assert!(
            !linking[centre].contains(&centre),
            "the centre is listed as its own neighbour: {:?}",
            linking[centre]
        );
        for (index, neighbours) in linking.iter().enumerate() {
            assert!(
                !neighbours.contains(&index),
                "point {index} is listed as its own neighbour"
            );
        }
    }

    /// A square cut by a mountain and a valley that cross at its centre, as a
    /// folded overlay arrives at [`FoldGraph::from_subface_segments`]: `sound`
    /// splits both creases at the crossing; `near_miss` is what
    /// `divide_intersections` leaves when it misses the junction — the valley's
    /// halves meet 1e-9 off the mountain, so they weld into one vertex the
    /// mountain passes without being split at.
    fn crossing_overlay(near_miss: bool) -> Vec<LineSegment> {
        let seg = |ax: f64, ay: f64, bx: f64, by: f64, color| {
            LineSegment::with_color(Point::new(ax, ay), Point::new(bx, by), color)
        };
        let mut segments = vec![
            seg(-200.0, -200.0, 0.0, -200.0, LineColor::Black0),
            seg(0.0, -200.0, 200.0, -200.0, LineColor::Black0),
            seg(200.0, -200.0, 200.0, 0.0, LineColor::Black0),
            seg(200.0, 0.0, 200.0, 200.0, LineColor::Black0),
            seg(200.0, 200.0, 0.0, 200.0, LineColor::Black0),
            seg(0.0, 200.0, -200.0, 200.0, LineColor::Black0),
            seg(-200.0, 200.0, -200.0, 0.0, LineColor::Black0),
            seg(-200.0, 0.0, -200.0, -200.0, LineColor::Black0),
        ];
        if near_miss {
            let junction = 1e-9;
            segments.extend([
                seg(-200.0, 0.0, 200.0, 0.0, LineColor::Red1),
                seg(0.0, 200.0, 0.0, junction, LineColor::Blue2),
                seg(0.0, junction, 0.0, -200.0, LineColor::Blue2),
            ]);
        } else {
            segments.extend([
                seg(-200.0, 0.0, 0.0, 0.0, LineColor::Red1),
                seg(0.0, 0.0, 200.0, 0.0, LineColor::Red1),
                seg(0.0, 200.0, 0.0, 0.0, LineColor::Blue2),
                seg(0.0, 0.0, 0.0, -200.0, LineColor::Blue2),
            ]);
        }
        segments
    }

    /// The folded overlay seals a junction `divide_intersections` missed and
    /// traces what the sound overlay traces: the same four faces, past the
    /// gate, with the border index the paper view hides covered edges by.
    /// Every other arrangement still refuses the same geometry.
    #[test]
    fn the_folded_overlay_seals_a_missed_junction() {
        let segments = crossing_overlay(true);

        let refused = FoldGraph::from_segments(&segments, true);
        assert!(
            !refused.include_faces,
            "the unsplit crossing fails the gate"
        );
        assert!(refused.faces.is_empty(), "and a refusing build clears it");

        let overlay = FoldGraph::from_subface_segments(&segments);
        let sound = FoldGraph::from_segments(&crossing_overlay(false), true);
        assert!(overlay.include_faces, "the sealed overlay passes the gate");
        assert_eq!(overlay.faces.len(), sound.faces.len());
        assert_eq!(overlay.lines.len(), sound.lines.len());
        for line in 0..overlay.lines.len() {
            assert!(
                overlay.line_face_border(line).is_some(),
                "line {line} borders a face"
            );
        }
    }

    /// When sealing cannot get the overlay past the gate — two creases crossing
    /// where no vertex is, which no junction explains — the overlay keeps what
    /// it traced, as upstream's `PointSet.calculateFaces` does, and leaves the
    /// border index empty, as upstream skips `findLineInFaceBorder()`.
    #[test]
    fn the_folded_overlay_keeps_its_faces_when_sealing_cannot_pass_the_gate() {
        let seg = |ax: f64, ay: f64, bx: f64, by: f64, color| {
            LineSegment::with_color(Point::new(ax, ay), Point::new(bx, by), color)
        };
        let segments = vec![
            seg(-200.0, -200.0, 200.0, -200.0, LineColor::Black0),
            seg(200.0, -200.0, 200.0, 200.0, LineColor::Black0),
            seg(200.0, 200.0, -200.0, 200.0, LineColor::Black0),
            seg(-200.0, 200.0, -200.0, -200.0, LineColor::Black0),
            seg(-200.0, -200.0, 200.0, 200.0, LineColor::Red1),
            seg(200.0, -200.0, -200.0, 200.0, LineColor::Blue2),
        ];

        let refused = FoldGraph::from_segments(&segments, true);
        assert!(
            !refused.include_faces,
            "the unsplit crossing fails the gate"
        );
        assert!(refused.faces.is_empty(), "and a refusing build clears it");

        let overlay = FoldGraph::from_subface_segments(&segments);
        assert!(
            !overlay.include_faces,
            "the overlay still reports the failed verdict"
        );
        assert!(
            !overlay.faces.is_empty(),
            "but keeps the faces it traced, which the subfaces are built from"
        );
        for line in 0..overlay.lines.len() {
            assert_eq!(
                overlay.line_face_border(line),
                None,
                "line {line}: the border index is built only on a passed gate"
            );
        }
    }

    /// On a passed gate the overlay is the arrangement every other build makes.
    #[test]
    fn the_folded_overlay_is_the_usual_arrangement_on_a_passed_gate() {
        let segments = crossing_overlay(false);
        let usual = FoldGraph::from_segments(&segments, true);
        assert!(usual.include_faces);
        assert_eq!(usual.faces.len(), 4);
        assert_eq!(FoldGraph::from_subface_segments(&segments), usual);
    }

    // --- the held face -------------------------------------------------------

    /// `segments` scaled by `scale`, then moved by `(dx, dy)`.
    fn placed(segments: Vec<LineSegment>, scale: f64, dx: f64, dy: f64) -> Vec<LineSegment> {
        let at = |p: Point| Point::new(p.x * scale + dx, p.y * scale + dy);
        segments
            .into_iter()
            .map(|segment| {
                let (a, b) = (at(segment.a), at(segment.b));
                segment.with_coordinates(a, b)
            })
            .collect()
    }

    /// The one face whose ring holds `(x, y)`: names a face by where it lies.
    fn face_holding(graph: &FoldGraph, x: f64, y: f64) -> usize {
        let p = Point::new(x, y);
        let holding: Vec<usize> = (0..graph.faces.len())
            .filter(|&face| ring_contains(&graph.face_ring(face), p))
            .collect();
        assert_eq!(holding.len(), 1, "({x}, {y}) is in faces {holding:?}");
        holding[0]
    }

    /// A square −200..200 with a hole `2 hx` by `2 hy` around its middle, and
    /// one crease either side of the hole's left edge, from the hole to the
    /// paper's edge, so the paper is two faces: a rectangle on the left, and
    /// a face that bends round the hole on the right.
    fn holed_around_the_middle(hx: f64, hy: f64) -> Vec<LineSegment> {
        let line = |ax: f64, ay: f64, bx: f64, by: f64, color| {
            LineSegment::with_color(Point::new(ax, ay), Point::new(bx, by), color)
        };
        let border = LineColor::Black0;
        vec![
            line(-200.0, -200.0, -hx, -200.0, border),
            line(-hx, -200.0, 200.0, -200.0, border),
            line(200.0, -200.0, 200.0, 200.0, border),
            line(200.0, 200.0, -hx, 200.0, border),
            line(-hx, 200.0, -200.0, 200.0, border),
            line(-200.0, 200.0, -200.0, -200.0, border),
            line(-hx, -hy, hx, -hy, border),
            line(hx, -hy, hx, hy, border),
            line(hx, hy, -hx, hy, border),
            line(-hx, hy, -hx, -hy, border),
            line(-hx, -200.0, -hx, -hy, LineColor::Blue2),
            line(-hx, hy, -hx, 200.0, LineColor::Blue2),
        ]
    }

    #[test]
    fn a_point_inside_a_face_is_held_by_that_face() {
        let graph = FoldGraph::from_sheet_segments(&grid_segments(3));
        let centre = face_holding(&graph, 200.0, 200.0);
        assert_eq!(graph.face_at(Point::new(200.0, 200.0)), Some(centre));
        assert_eq!(graph.face_at(Point::new(150.0, 250.0)), Some(centre));

        let middle = graph.face_at_middle().expect("faces");
        assert_eq!(middle.face, centre);
        assert!(!middle.nearest);
        assert!((middle.middle.x - 200.0).abs() < 1e-9 && (middle.middle.y - 200.0).abs() < 1e-9);
    }

    /// Where the middle lies inside a face, the held face is the one
    /// Oriedita's own default finds, `inside(0, 0)`, for a sheet at the
    /// origin.
    #[test]
    fn a_middle_inside_a_face_is_oriedita_s_default_for_a_sheet_at_the_origin() {
        let graph = FoldGraph::from_sheet_segments(&placed(grid_segments(3), 1.0, -200.0, -200.0));
        let middle = graph.face_at_middle().expect("faces");
        assert!(!middle.nearest);
        assert_eq!(middle.face, graph.resolve_starting_face(0));
    }

    /// On a crease, the face whose centroid is first counter-clockwise from
    /// +x, seen with y up: above on screen beats below (90° against 270°),
    /// and right beats left (0° against 180°).
    #[test]
    fn a_point_on_a_crease_is_held_by_the_face_first_counter_clockwise_from_x() {
        let graph = FoldGraph::from_sheet_segments(&grid_segments(2));
        assert_eq!(
            graph.face_at(Point::new(100.0, 200.0)),
            Some(face_holding(&graph, 100.0, 100.0)),
            "the horizontal crease: the face above it on screen"
        );
        assert_eq!(
            graph.face_at(Point::new(200.0, 100.0)),
            Some(face_holding(&graph, 300.0, 100.0)),
            "the vertical crease: the face to its right"
        );
    }

    /// At a vertex of four faces, the one at 45°: right of it and above it
    /// on screen. The grid's middle is that vertex.
    #[test]
    fn a_vertex_is_held_by_the_face_first_counter_clockwise_from_x() {
        let graph = FoldGraph::from_sheet_segments(&grid_segments(2));
        let up_right = face_holding(&graph, 300.0, 100.0);
        assert_eq!(graph.face_at(Point::new(200.0, 200.0)), Some(up_right));
        let middle = graph.face_at_middle().expect("faces");
        assert_eq!(middle.face, up_right);
        assert!(!middle.nearest, "a vertex touches its faces");
    }

    /// The paper's edge is touched by the one face inside it; a corner too.
    #[test]
    fn a_point_on_the_paper_edge_is_held_by_the_face_inside_it() {
        let graph = FoldGraph::from_sheet_segments(&grid_segments(2));
        let corner_cell = face_holding(&graph, 100.0, 100.0);
        assert_eq!(graph.face_at(Point::new(0.0, 100.0)), Some(corner_cell));
        assert_eq!(graph.face_at(Point::new(0.0, 0.0)), Some(corner_cell));
        assert_eq!(
            graph.face_at(Point::new(0.0, 200.0)),
            Some(corner_cell),
            "where a crease meets the edge, the face above it on screen"
        );
    }

    #[test]
    fn a_point_off_the_paper_is_held_by_no_face() {
        let graph = FoldGraph::from_sheet_segments(&grid_segments(2));
        assert_eq!(graph.face_at(Point::new(-50.0, -50.0)), None);
        assert_eq!(graph.face_at(Point::new(500.0, 200.0)), None);
        assert_eq!(graph.face_at(Point::new(f64::NAN, 200.0)), None);
        assert!(graph.face_at_middle().is_some(), "the middle is unaffected");
    }

    /// The paper's middle can fall in a hole. Then no face is under it, and
    /// the face nearest it holds: here the one bending round the hole, whose
    /// edge passes 30 from the middle (the other's passes 50).
    #[test]
    fn a_middle_in_a_hole_is_held_by_the_nearest_face() {
        let graph = FoldGraph::from_sheet_segments(&holed_around_the_middle(50.0, 30.0));
        assert_eq!(graph.faces.len(), 2, "the hole is no face");
        let around = face_holding(&graph, 100.0, 0.0);
        assert_eq!(graph.face_at(Point::new(0.0, 0.0)), None, "in the hole");

        let middle = graph.face_at_middle().expect("faces");
        assert!(middle.nearest);
        assert_eq!(middle.face, around);
        assert!(middle.middle.x.abs() < 1e-9 && middle.middle.y.abs() < 1e-9);

        let held = graph.held_face(None).expect("faces");
        assert_eq!(held.face, around);
        assert_eq!(held.found, HeldFaceFound::Nearest);
        assert_eq!(graph.face_at(held.point), Some(around));
    }

    /// A face that bends round a hole can have its centroid in the hole; the
    /// point a dot sits on is then found along a row across the face.
    #[test]
    fn the_point_inside_a_face_whose_centroid_is_outside_it() {
        let graph = FoldGraph::from_sheet_segments(&holed_around_the_middle(150.0, 150.0));
        let around = face_holding(&graph, 175.0, 0.0);
        let ring = graph.face_ring(around);
        let (centroid, _) = ring_centroid(&ring).expect("area");
        assert_eq!(graph.face_at(centroid), None, "the centroid is in the hole");

        let point = graph.face_interior(around, centroid);
        assert_eq!(graph.face_at(point), Some(around));
        let paper = PaperFaces::of(&graph);
        assert!(
            paper.holds(around, point),
            "inside by more than the tolerance"
        );
    }

    /// The tolerance is a fraction of the paper, so a unit sheet reads its
    /// creases and vertices as the 400 sheet does, and a point a hundred
    /// thousandth of the sheet off a crease is off it.
    #[test]
    fn a_unit_sheet_reads_creases_and_vertices_alike() {
        let graph =
            FoldGraph::from_sheet_segments(&placed(grid_segments(2), 1.0 / 400.0, 0.0, 0.0));
        assert_eq!(
            graph.face_at(Point::new(0.25, 0.5)),
            Some(face_holding(&graph, 0.25, 0.25))
        );
        assert_eq!(
            graph.face_at(Point::new(0.5, 0.5)),
            Some(face_holding(&graph, 0.75, 0.25))
        );
        assert_eq!(
            graph.face_at(Point::new(0.25, 0.5 + 1e-5)),
            Some(face_holding(&graph, 0.25, 0.75)),
            "off the crease, below it on screen"
        );
    }

    /// Whatever a point lies on, the point held is inside the face held, so
    /// it names that face again.
    #[test]
    fn the_point_held_lies_inside_the_face_held() {
        let graph = FoldGraph::from_sheet_segments(&grid_segments(2));
        let paper = PaperFaces::of(&graph);
        for spot in [
            Point::new(130.0, 70.0),
            Point::new(100.0, 200.0),
            Point::new(200.0, 200.0),
            Point::new(0.0, 0.0),
            Point::new(400.0, 300.0),
        ] {
            let held = graph.held_face(Some(spot)).expect("faces");
            assert_eq!(held.found, HeldFaceFound::Spot, "{spot:?}");
            assert_eq!(Some(held.face), graph.face_at(spot), "{spot:?}");
            assert!(
                paper.holds(held.face, held.point),
                "{spot:?}: {:?}",
                held.point
            );
            if paper.holds(held.face, spot) {
                assert_eq!(held.point, spot, "a spot inside the face is the point");
            }
        }
        let off = graph
            .held_face(Some(Point::new(-10.0, 0.0)))
            .expect("faces");
        assert_eq!(
            off.found,
            HeldFaceFound::Middle,
            "off the paper: the middle"
        );
    }

    /// Each crease crossed turns the paper over: on a 2 × 2 grid, the faces
    /// beside the one held are across the paper from it, the one diagonally
    /// opposite is not.
    #[test]
    fn faces_across_the_paper_alternate_with_each_crease() {
        let graph = FoldGraph::from_sheet_segments(&grid_segments(2));
        let held = face_holding(&graph, 100.0, 100.0);
        let starting_face = i32::try_from(held + 1).expect("small");
        for (x, y, across) in [
            (100.0, 100.0, false),
            (300.0, 100.0, true),
            (100.0, 300.0, true),
            (300.0, 300.0, false),
        ] {
            assert_eq!(
                graph.across_the_paper(starting_face, face_holding(&graph, x, y)),
                Ok(across),
                "({x}, {y})"
            );
        }
    }
}
