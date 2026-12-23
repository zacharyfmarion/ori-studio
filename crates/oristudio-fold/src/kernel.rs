//! The one conversion to the CP kernel's model (plan D10), behind the `kernel`
//! feature.
//!
//! Fold owns its crease pattern: stable ids, faces with their lineage, an F
//! crease that remembers its letter, the step that made each crease. The
//! kernel's [`CreasePatternModel`] holds none of that, so the boundary is
//! crossed once, here, and everything bound for Edit's world goes through it:
//! Send to Edit (FOLD text into the existing import chokepoint), the kernel's
//! `.cp` / `.ori` / `.orh` and FOLD writers, the root frame of the FOLD
//! sequence export, and the Oriedita oracle.
//!
//! | Fold | Kernel |
//! |---|---|
//! | B | `Black0` |
//! | M | `Red1` |
//! | V | `Blue2` |
//! | F remembering X | `None`, with the direction hint X |
//! | a crease mark (a partial crease) | `Cyan3`, an auxiliary line |
//!
//! A crease mark ends inside the paper, which Edit's checks take for an
//! error in a crease, so it goes over as the auxiliary line Edit's
//! "precreases as auxiliary lines" would make of it: in both Send to Edit
//! variants, and in the FOLD export's crease-pattern frame. Its letter stays
//! in Fold, as an aux line has none. Import CP reads it back as a guide line,
//! as it reads every aux colour. Send to Edit, flat or 3D, draws each mark in
//! through the kernel's own insertion path, so it is divided wherever it
//! crosses another line (`fold_cp_to_edit_model`, `spatial_cp_to_edit_model`);
//! the FOLD export's frame writes it whole.
//!
//! A 3D state reaches Edit's 3D fold through the second spelling here,
//! `gate_segments`: its creases with their fold angles, a flat crease as a
//! coloured one at 0° rather than an unassigned line (`crate::spatial`).
//!
//! Send to Edit of a 3D state is the third, `spatial_cp_to_model` (its marks
//! divided, `spatial_cp_to_edit_model`): the flat spelling with every crease
//! folded short of 180° at its magnitude, so a precrease still arrives as an
//! auxiliary line. Its layer order goes with it
//! (`spatial_send_order`), every face named by a witness, for Edit's 3D figure
//! to draw rather than search for. The FOLD export's root is the same
//! spelling when its path ends on a 3D state, so Edit opens the file as it
//! opens the send, but for its marks, which the export writes whole for a
//! flat state too.
//!
//! Lossless means lossless for everything the kernel can hold — segments,
//! colours, hints — through the kernel's own FOLD writer and reader. Ids,
//! lineage, `made_at` and the layer order stay in Fold; Edit has nowhere to put
//! them. Oriedita folds only the folding colours (Edit filters
//! `is_folding_line` first), so the precreases, written as `None`, take no part
//! in its fold.
//!
//! # Placement
//!
//! The kernel's FOLD reader re-places every crease pattern it reads
//! (`normalize_imported_fold_lines`, Oriedita's import rule): the bounding
//! box's upper-left corner goes to (−200, −200) and its height to 400 model
//! units, y down. [`KernelFrame`] puts the sheet exactly there, so on a square
//! it is Oriedita's default paper and in general the re-placement is the
//! identity. Placed anywhere else, a pattern would come back moved and scaled.
//!
//! The identity is still evaluated, as `(c + 200) − 200` on each coordinate,
//! and it rounds the y coordinate of about one point in five (measured on a
//! million random points). [`KernelFrame::to_model`] applies that rounding
//! once; it is idempotent, so every coordinate it leaves is one the reader
//! maps to itself and the kernel's FOLD writer and reader return the model to
//! the bit. So does FOLD *text*: `serde_json` prints each coordinate as the
//! shortest string that reads back to it, and the workspace enables its
//! `float_roundtrip` feature (root `Cargo.toml`), which parses that string to
//! the same `f64`. `tests/kernel.rs` asserts both round trips exactly.

use std::collections::BTreeMap;

use oristudio_cp::folding3d::{Fold3dGivenOrder, GIVEN_ORDER_MAX_BYTES};
use oristudio_cp::geometry::{
    FoldDirection, FoldMagnitude, LineColor, LineSegment, Point as KernelPoint,
};
use oristudio_cp::model::CreasePatternModel;
use oristudio_cp::operations::arrangement::add_line_segment_like_worker;
use oristudio_cp::{CommandDiagnostic, check_camv_diagnostics};
use oristudio_geometry::{Frame, convex};

use crate::collapse::CollapseDerived;
use crate::crease_marks::CreaseMark;
use crate::import::{ImportKind, ImportSegment, Reading};
use crate::pattern::{Crease, CreaseKind, EdgeId, FaceId, Letter, VertexId};
use crate::sheet::Sheet;
use crate::spatial::{FoldAngle, SpatialParts, SpatialState};
use crate::state::State;

type Point = [f64; 2];

/// Where the kernel's FOLD reader puts a pattern's upper-left corner, on both
/// axes, in model units.
const READER_ANCHOR: f64 = -200.0;

/// Where a sheet sits in the kernel's model space: its bounding box's top edge
/// on y = −200, its bottom edge on y = 200 and its left edge on x = −200, the
/// placement the kernel's FOLD reader gives every pattern (see the module
/// docs).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct KernelFrame {
    /// The lower-left corner of the sheet's bounding box, in sheet
    /// coordinates.
    corner: Point,
    /// The bounding box's height in sheet coordinates: what becomes 400 model
    /// units.
    height: f64,
}

impl KernelFrame {
    /// Oriedita's default paper: the 400-unit square about the origin, y
    /// down. A square sheet maps onto it exactly; any other sheet is scaled
    /// so its height spans it, and a wide one runs past its right edge.
    pub const PAPER: Frame = Frame {
        origin: [-200.0, 200.0],
        x_axis: [1.0, 0.0],
        y_axis: [0.0, -1.0],
        width: 400.0,
        height: 400.0,
    };

    pub fn of(sheet: &Sheet) -> KernelFrame {
        let [x0, y0, _, y1] = convex::bounding_box(sheet.outline());
        KernelFrame {
            corner: [x0, y0],
            height: y1 - y0,
        }
    }

    /// A sheet point in the kernel's model space: [`Self::PAPER`]'s map of the
    /// point measured in bounding-box heights, on a value the kernel's FOLD
    /// reader maps to itself.
    ///
    /// Dividing by the height before [`Frame::unit_to_model`] multiplies is
    /// what puts the box's top edge on −200 exactly: multiplying by a scale of
    /// 400 / height and then by the height lands within an ulp of 400, and an
    /// ulp off is enough for the reader to rescale every point. A point
    /// rounding has left a hair outside the box is put on it, for the same
    /// reason.
    pub fn to_model(&self, p: Point) -> Point {
        let t = [
            ((p[0] - self.corner[0]) / self.height).max(0.0),
            ((p[1] - self.corner[1]) / self.height).clamp(0.0, 1.0),
        ];
        let [x, y] = Self::PAPER.unit_to_model(t);
        [on_reader_grid(x), on_reader_grid(y)]
    }

    /// A model-space point back in sheet coordinates.
    pub fn to_sheet(&self, p: Point) -> Point {
        let [tx, ty] = Self::PAPER.model_to_unit(p);
        [
            self.corner[0] + tx * self.height,
            self.corner[1] + ty * self.height,
        ]
    }

    /// [`Self::to_model`] as an affine map in 3D, without its rounding: a
    /// point of Fold's model frame (sheet units, y up) to the kernel's model
    /// space, `x ↦ k S x + b`, with `k` the paper's height over the sheet's,
    /// `S = diag(1, −1, 1)` and `b` the origin's image. z is scaled as x and
    /// y are and keeps its sign, as the 3D state reads Edit's placement
    /// (`crate::spatial`). Three rows of `[linear | translation]`.
    pub fn affine(&self) -> [[f64; 4]; 3] {
        let paper = Self::PAPER;
        let k = paper.longer() / self.height;
        let [x0, y0] = self.corner;
        let x = paper.x_axis.map(|a| a * k);
        let y = paper.y_axis.map(|a| a * k);
        [
            [x[0], y[0], 0.0, paper.origin[0] - x[0] * x0 - y[0] * y0],
            [x[1], y[1], 0.0, paper.origin[1] - x[1] * x0 - y[1] * y0],
            [0.0, 0.0, k, 0.0],
        ]
    }
}

/// The kernel's FOLD reader's re-placement of one coordinate that is already
/// where it puts patterns: a rotation by 0° at scale 1 about the anchor,
/// evaluated as the reader evaluates it (`point_rotate_scaled`).
fn on_reader_grid(c: f64) -> f64 {
    (c - READER_ANCHOR) + READER_ANCHOR
}

/// The state's crease pattern as a kernel model, one segment per crease in id
/// order, then one auxiliary line per crease mark, in [`KernelFrame`]
/// placement.
pub fn fold_cp_to_model(state: &State) -> CreasePatternModel {
    cp_model(
        state.sheet(),
        state.vertices(),
        state.creases(),
        state.crease_marks(),
        &BTreeMap::new(),
    )
}

/// A 3D state's crease pattern in Send to Edit's spelling
/// (`implementation-plans/fold-3d-folds.md`, "Downstream", "Send to Edit"):
/// [`fold_cp_to_model`]'s spelling, with every crease folded short of 180°
/// `Red1` / `Blue2` at its magnitude, which Edit folds in 3D. Its own entry
/// point: everything else bound for Edit — Adjust order, Collapse, Import CP's
/// reading — keeps the flat conversion; the FOLD export's root takes this one
/// for a path that ends on a 3D state (`fold_file`), and Send to Edit takes
/// it with its crease marks divided ([`spatial_cp_to_edit_model`]). A
/// precrease (a flat crease, at 0°) is unassigned remembering its letter, as
/// in a flat send, and a crease mark an auxiliary line.
pub fn spatial_cp_to_model(parts: &SpatialParts) -> CreasePatternModel {
    cp_model(
        &parts.sheet,
        &parts.vertices,
        &parts.creases,
        &parts.marks,
        &parts.open,
    )
}

/// The one body of both conversions: `open` holds the magnitude of every
/// folded crease short of 180°, and is empty for a flat state, whose model is
/// then the classic one.
fn cp_model(
    sheet: &Sheet,
    vertices: &[Point],
    creases: &[Crease],
    marks: &[CreaseMark],
    open: &BTreeMap<EdgeId, FoldAngle>,
) -> CreasePatternModel {
    let frame = KernelFrame::of(sheet);
    let place = |p: Point| {
        let [x, y] = frame.to_model(p);
        KernelPoint::new(x, y)
    };
    let points: Vec<KernelPoint> = vertices.iter().map(|&p| place(p)).collect();
    let mut model = CreasePatternModel::default();
    for crease in creases {
        // A state's creases name its own vertices (the gate checked).
        let [a, b] = crease.vertices.map(|v| points[v.index()]);
        let segment = kernel_segment(a, b, crease.kind);
        // Only a folded crease is ever open; `with_fold_magnitude` keeps a
        // full fold classic.
        model.add_line_segment(match open.get(&crease.id) {
            Some(angle) => segment.with_fold_magnitude(angle.magnitude()),
            None => segment,
        });
    }
    for mark in marks {
        model.add_line_segment(LineSegment::with_color(
            place(mark.a),
            place(mark.b),
            AUXILIARY,
        ));
    }
    model
}

/// A 3D state's layer order as Send to Edit hands it over, for Edit's 3D
/// figure to draw rather than search for (plan, "Send to Edit"; D11 as
/// amended): every pair the order holds, as FOLD `faceOrders` over the
/// state's faces, each named by its centroid placed as
/// [`spatial_cp_to_model`] places the creases, so a witness lies inside the
/// face Edit traces from them. A side belongs to the paper, so the triples
/// read the same against any placement Edit makes of the send
/// (`oristudio_cp::folding3d::given`).
///
/// With them go the state's own cells ([`SpatialState::sheet_cells`]), each
/// outline on the sheet placed as the creases are, which Edit's figure
/// stacks in place of tracing its own: where paper only touches, Edit's own
/// arrangement can leave a cell with no order though the pair was sent.
/// Cells that would take the order past what a figure keeps are left out
/// ([`within_budget`]), and so are cells the state cannot give
/// ([`without_cells`]): Edit's figure then traces its own, as every send did
/// before cells went with it. Faces are named in the order the pairs first
/// name them, then the cells; none when a pair names a face the state does
/// not hold.
pub fn spatial_send_order(state: &SpatialState) -> Option<Fold3dGivenOrder> {
    let parts = state.parts();
    let frame = KernelFrame::of(&parts.sheet);
    let witness = |id: FaceId| -> Option<Point> {
        let face = parts.faces.get(parts.face_position(id)?)?;
        let ring: Vec<Point> = face
            .ring
            .iter()
            .map(|v| parts.vertices.get(v.index()).copied())
            .collect::<Option<_>>()?;
        Some(frame.to_model(convex::centroid(&ring)?))
    };
    let mut named: BTreeMap<FaceId, u32> = BTreeMap::new();
    let mut faces = Vec::new();
    let mut index = |id: FaceId| -> Option<u32> {
        if let Some(&i) = named.get(&id) {
            return Some(i);
        }
        let i = u32::try_from(faces.len()).ok()?;
        faces.push(witness(id)?);
        named.insert(id, i);
        Some(i)
    };
    let mut orders = Vec::with_capacity(parts.order.len());
    for (pair, lo_on_hi_front) in parts.order.pairs() {
        let sign = if lo_on_hi_front { 1 } else { -1 };
        orders.push((index(pair.lo())?, index(pair.hi())?, sign));
    }
    let cells = state.sheet_cells().ok().and_then(|cells| {
        cells
            .iter()
            .map(|cell| {
                let named = cell
                    .faces
                    .iter()
                    .map(|&id| index(id))
                    .collect::<Option<Vec<u32>>>()?;
                let ring = cell.ring.iter().map(|&p| frame.to_model(p)).collect();
                Some((named, ring))
            })
            .collect::<Option<Vec<_>>>()
    });
    let order = Fold3dGivenOrder {
        faces,
        orders,
        cells: Vec::new(),
    };
    Some(match cells {
        Some(cells) => within_budget(Fold3dGivenOrder { cells, ..order }),
        // A cell the state cannot give leaves the pairs as they were.
        None => without_cells(order),
    })
}

/// The widest an `f64` is written in an order's text: `ryu`'s 24 bytes, a
/// sign, seventeen digits, a point and a three-digit negative exponent.
const WIDEST: f64 = -f64::MIN_POSITIVE;

/// The most `order`'s text can be wherever Edit's import moves it, which
/// adds an offset to every coordinate: its text with each coordinate at its
/// widest ([`WIDEST`]), the length Edit measures against its budget being
/// that of the moved order.
fn widest_len(order: &Fold3dGivenOrder) -> usize {
    let widest = |points: &[Point]| vec![[WIDEST; 2]; points.len()];
    Fold3dGivenOrder {
        faces: widest(&order.faces),
        orders: order.orders.clone(),
        cells: order
            .cells
            .iter()
            .map(|(faces, ring)| (faces.clone(), widest(ring)))
            .collect(),
    }
    .encoded_len()
}

/// `order`, or the same without its cells when they could take it past what
/// a figure keeps ([`GIVEN_ORDER_MAX_BYTES`]) wherever Edit's import puts it
/// ([`widest_len`]): Edit's figure then traces its own arrangement, as every
/// send did before cells went with it, rather than being refused as too
/// large to save.
fn within_budget(order: Fold3dGivenOrder) -> Fold3dGivenOrder {
    if order.cells.is_empty() || widest_len(&order) <= GIVEN_ORDER_MAX_BYTES {
        return order;
    }
    without_cells(order)
}

/// `order` without its cells, and without the witnesses only they named,
/// which are named after the pairs'.
fn without_cells(mut order: Fold3dGivenOrder) -> Fold3dGivenOrder {
    let paired = order
        .orders
        .iter()
        .map(|&(f, g, _)| f.max(g) as usize + 1)
        .max()
        .unwrap_or(0);
    order.cells.clear();
    order.faces.truncate(paired);
    order
}

/// [`fold_cp_to_model`] as Edit should receive it: every crease mark drawn
/// into the pattern through the kernel's own insertion path
/// (`add_line_segment_like_worker`, Oriedita's `addLineSegment`), so it is
/// divided wherever it crosses or touches another line.
///
/// A crease mark lives beside the face graph, never in it, so nothing on the
/// Fold side splits it where it crosses a crease or another mark. Edit does
/// not split it either: its import (add) divides the added lines only
/// against the lines already there, never among themselves. Left whole, a
/// mark arrives in Edit as an auxiliary line passing straight through every
/// crossing with no vertex there, which is not a pattern Edit could have
/// drawn. Inserting it the way Edit inserts a drawn auxiliary line gives the
/// pattern Edit would hold: a mark is split at every crossing, and two marks
/// split each other; a crease an auxiliary line crosses keeps its vertices,
/// as in Oriedita.
///
/// The creases themselves are already a planar graph (the faces are convex
/// and share their edges), so they go in unchanged and in id order.
pub fn fold_cp_to_edit_model(state: &State) -> CreasePatternModel {
    with_marks_drawn(fold_cp_to_model(state), state.creases().len())
}

/// [`spatial_cp_to_model`] as Edit should receive it: what Send to Edit of a
/// 3D state hands over, its crease marks divided exactly as
/// [`fold_cp_to_edit_model`] divides a flat state's. An auxiliary line never
/// divides a crease, so every crease goes over whole, an open one at its
/// magnitude, and the order's witnesses and cells ([`spatial_send_order`])
/// still name the faces Edit traces from the folding lines.
pub fn spatial_cp_to_edit_model(parts: &SpatialParts) -> CreasePatternModel {
    with_marks_drawn(spatial_cp_to_model(parts), parts.creases.len())
}

/// `model`, whose first `creases` segments are its creases and the rest its
/// crease marks, with each mark drawn in again, in order, through the
/// kernel's insertion path for a drawn line.
fn with_marks_drawn(mut model: CreasePatternModel, creases: usize) -> CreasePatternModel {
    let marks = model.line_segments.split_off(creases);
    for mark in &marks {
        add_line_segment_like_worker(&mut model, mark);
    }
    model
}

/// What a crease mark is in Edit: the auxiliary line Edit's "precreases as
/// auxiliary lines" also turns a precrease into.
pub const AUXILIARY: LineColor = LineColor::Cyan3;

/// Edit's foldability check (`CheckCamv`, [`check_camv_diagnostics`]) on a
/// pattern, in sheet coordinates: what Edit marks if the pattern is drawn
/// there, its points and segments brought back to the sheet
/// (`implementation-plans/fold-collapse-foldability-markers.md`).
///
/// What Edit is given is the paper's border and the folds, nothing else:
///
/// | Segment | In the check |
/// |---|---|
/// | B | `Black0`, its paper's edge |
/// | M, V, or a letter at a full fold | `Red1` / `Blue2`, classic |
/// | a letter short of flat | `Red1` / `Blue2` at its magnitude |
/// | a precrease, a crease mark, a guide | left out |
///
/// A precrease does not fold. Drawn unassigned, it would send its vertices
/// to Edit's 3D check, which marks them undecided; drawn as an auxiliary
/// line it would be ignored anyway. Left out, a fold that ends on one ends
/// alone, as it does when the paper folds, and a vertex of precreases alone
/// is no vertex. A fold short of flat is drawn as Edit holds one, so Edit
/// checks each vertex it meets in 3D, for closure and for paper passing
/// through itself (`implementation-plans/fold-collapse-fold-angles.md`, D9),
/// and every other vertex flat, as before. Every line it is given is set, so
/// Edit has nothing undecided to report.
///
/// `lines` are drawn as they are, so they must meet only at their ends, as
/// a state's lines do ([`crate::CreasePatternInput::of_state`]); `drawn`
/// are drawn after them, in order, through Edit's own insertion path for a
/// drawn line, which divides them and what they cross at every crossing
/// and wherever one ends on another. Both lie on the sheet. The points of
/// the paper's border should be among their ends.
///
/// The findings are Edit's entries, each `point` and every segment's ends
/// in sheet coordinates (y up), in the order Edit gives them; none when
/// Edit marks nothing.
pub fn flat_findings(
    sheet: &Sheet,
    lines: &[ImportSegment],
    drawn: &[ImportSegment],
) -> Vec<CommandDiagnostic> {
    let frame = KernelFrame::of(sheet);
    let place = |p: Point| {
        let [x, y] = frame.to_model(p);
        KernelPoint::new(x, y)
    };
    let segment = |s: &ImportSegment| {
        let (color, magnitude) = checked_line(s.kind)?;
        Some(
            LineSegment::with_color(place(s.from), place(s.to), color)
                .with_fold_magnitude(magnitude),
        )
    };
    let mut model = CreasePatternModel::default();
    for line in lines.iter().filter_map(segment) {
        model.add_line_segment(line);
    }
    for line in drawn.iter().filter_map(segment) {
        add_line_segment_like_worker(&mut model, &line);
    }
    check_camv_diagnostics(&model)
        .entries
        .into_iter()
        .map(|entry| on_the_sheet(&frame, entry))
        .collect()
}

/// [`flat_findings`] on the pattern a Collapse derives from `parent`
/// ([`crate::collapse::derive`]), at the vertices the Collapse touches
/// (`implementation-plans/fold-collapse-foldability-markers.md`, D2): what
/// Edit would mark there were the Collapse's pattern drawn in Edit; none
/// when it marks nothing.
///
/// Edit is given the whole pattern, as it would hold it: the parent's lines
/// with the Collapse's creases changed as they are, then the crease marks it
/// folds and its new folds drawn in, as Edit draws them, so each crossing of
/// a new fold or a folded mark is a vertex. Its findings are kept where the
/// Collapse adds, takes away, re-letters or opens a fold
/// ([`CollapseDerived::touches`]); at one where a fold is left short of
/// flat they are Edit's 3D findings. Every other vertex folds as the parent
/// does, flat, so a finding there is Edit's tolerance against the
/// coordinates of an imported design: Check4 judges Kawasaki's theorem to
/// 1e-6°, and such designs land with vertices off by up to 1.6e-5°.
pub fn collapse_flat_findings(parent: &State, derived: &CollapseDerived) -> Vec<CommandDiagnostic> {
    let drawn: Vec<ImportSegment> = derived
        .folded_marks()
        .iter()
        .cloned()
        .chain(derived.new_folds())
        .collect();
    flat_findings(parent.sheet(), derived.lines(), &drawn)
        .into_iter()
        .filter(|finding| finding.point.is_some_and(|p| derived.touches([p.x, p.y])))
        .collect()
}

/// How a segment is drawn for [`flat_findings`]: its colour, and for a fold
/// short of flat its magnitude; none for one it leaves out. The one place
/// that decides what Edit is given.
fn checked_line(kind: ImportKind) -> Option<(LineColor, Option<FoldMagnitude>)> {
    let fold = |letter, magnitude| Some((direction(letter).line_color(), magnitude));
    match kind {
        ImportKind::Border => Some((LineColor::Black0, None)),
        ImportKind::Mountain => fold(Letter::Mountain, None),
        ImportKind::Valley => fold(Letter::Valley, None),
        ImportKind::Folded { letter, magnitude } => match Reading::of(magnitude) {
            Reading::Full => fold(letter, None),
            Reading::Open(units) => fold(letter, FoldMagnitude::from_transport(units)),
            // At 0° it is a precrease remembering its letter.
            Reading::Flat => None,
        },
        ImportKind::Unassigned { .. } | ImportKind::CreaseMark { .. } | ImportKind::Aux => None,
    }
}

/// One of Edit's entries with its point and segments back in sheet
/// coordinates.
fn on_the_sheet(frame: &KernelFrame, mut entry: CommandDiagnostic) -> CommandDiagnostic {
    let back = |p: KernelPoint| {
        let [x, y] = frame.to_sheet([p.x, p.y]);
        KernelPoint::new(x, y)
    };
    let segment_back = |s: &LineSegment| s.with_coordinates(back(s.a), back(s.b));
    entry.point = entry.point.map(back);
    entry.segments = entry.segments.iter().map(segment_back).collect();
    for blb in &mut entry.big_little_big {
        blb.segment = segment_back(&blb.segment);
    }
    entry
}

/// A crease pattern with a fold angle on every crease as Edit's 3D fold
/// reads it, for the 3D state's gate (`crate::spatial`, plan "How the state
/// reaches Edit's gate"): one segment per crease, in the order given, in
/// [`KernelFrame`] placement, so segment `k` is crease `k`.
///
/// | Fold | Edit's 3D fold |
/// |---|---|
/// | B | `Black0` |
/// | M or V at 180° | `Red1` / `Blue2`, classic (±180°) |
/// | M or V open at `m` | `Red1` / `Blue2` at magnitude `m` |
/// | F remembering X | X's colour at `FoldMagnitude::FLAT` (0°) |
///
/// The last row is where this differs from [`fold_cp_to_model`]: Edit's 3D
/// fold folds folding colours only, so an unassigned line would merge the
/// two faces beside it, and Fold's faces could not be matched one to one.
/// `FoldMagnitude::FLAT` is Edit's own spelling of a crease that does not
/// fold. Crease marks are auxiliary lines, which the fold ignores, so they
/// are left out. None when a crease names a vertex that is not there.
pub fn gate_segments(
    sheet: &Sheet,
    vertices: &[Point],
    creases: &[Crease],
    open: &BTreeMap<EdgeId, FoldAngle>,
) -> Option<Vec<LineSegment>> {
    let frame = KernelFrame::of(sheet);
    let place = |v: VertexId| {
        let [x, y] = frame.to_model(*vertices.get(v.index())?);
        Some(KernelPoint::new(x, y))
    };
    creases
        .iter()
        .map(|crease| {
            let [a, b] = [place(crease.vertices[0])?, place(crease.vertices[1])?];
            Some(match crease.kind {
                CreaseKind::Border => LineSegment::with_color(a, b, LineColor::Black0),
                CreaseKind::Folded(letter) => {
                    let segment = LineSegment::with_color(a, b, direction(letter).line_color());
                    match open.get(&crease.id) {
                        Some(angle) => segment.with_fold_magnitude(angle.magnitude()),
                        None => segment,
                    }
                }
                CreaseKind::Flat(letter) => {
                    LineSegment::with_color(a, b, direction(letter).line_color())
                        .with_fold_magnitude(Some(FoldMagnitude::FLAT))
                }
            })
        })
        .collect()
}

fn kernel_segment(a: KernelPoint, b: KernelPoint, kind: CreaseKind) -> LineSegment {
    match kind {
        CreaseKind::Border => LineSegment::with_color(a, b, LineColor::Black0),
        CreaseKind::Folded(letter) => LineSegment::with_color(a, b, direction(letter).line_color()),
        // The kernel keeps a remembered direction only on an unassigned
        // crease, and this is the constructor that puts it there.
        CreaseKind::Flat(letter) => {
            LineSegment::with_color(a, b, direction(letter).line_color()).with_direction_kept()
        }
    }
}

fn direction(letter: Letter) -> FoldDirection {
    match letter {
        Letter::Mountain => FoldDirection::Mountain,
        Letter::Valley => FoldDirection::Valley,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    // The crate's tests always have `random-sequences`: the crate is its own
    // dev-dependency with it.
    use crate::random::Rng;

    fn sheets() -> Vec<Sheet> {
        let built = [
            Ok(Sheet::square()),
            Sheet::rectangle(1.0, 2f64.sqrt()),
            Sheet::rectangle(2f64.sqrt(), 1.0),
            Sheet::rectangle(4.0, 3.0),
            Sheet::regular(3),
            Sheet::regular(5),
            Sheet::regular(6),
        ];
        built
            .into_iter()
            .map(|s| s.unwrap_or_else(|e| panic!("{e}")))
            .collect()
    }

    /// Cells that take a send's order past what a figure keeps go without
    /// it, with the witnesses only they named: Edit's figure traces its own
    /// arrangement rather than being refused. Within it, the order is kept
    /// whole.
    #[test]
    fn cells_past_the_budget_are_left_out_of_the_send() {
        let pairs = Fold3dGivenOrder {
            faces: vec![[0.0, 0.0], [1.0, 0.0], [2.0, 0.0]],
            orders: vec![(0, 2, 1), (1, 0, -1)],
            cells: Vec::new(),
        };
        let small = Fold3dGivenOrder {
            faces: [pairs.faces.clone(), vec![[3.0, 0.0]]].concat(),
            cells: vec![(vec![0, 3], vec![[0.0, 0.0], [1.0, 0.0], [1.0, 1.0]])],
            ..pairs.clone()
        };
        assert_eq!(within_budget(small.clone()), small);
        let ring: Vec<[f64; 2]> = (0..60_000)
            .map(|k| [f64::from(k) / 7.0, -f64::from(k) / 3.0])
            .collect();
        let large = Fold3dGivenOrder {
            cells: vec![(vec![0, 3], ring)],
            ..small
        };
        assert!(large.encoded_len() > GIVEN_ORDER_MAX_BYTES);
        assert_eq!(within_budget(large), pairs);
    }

    /// Edit measures the budget on the order its import moved, and a moved
    /// coordinate can be written longer than Fold wrote it: an order whose
    /// text fits as sent but would not fit moved goes without its cells,
    /// so Edit never refuses a send it was handed as too large.
    #[test]
    fn cells_that_fit_only_unmoved_are_left_out_of_the_send() {
        assert_eq!(
            serde_json::to_string(&WIDEST).map(|s| s.len()).ok(),
            Some(24)
        );
        let pairs = Fold3dGivenOrder {
            faces: vec![[0.0, 0.0], [1.0, 0.0]],
            orders: vec![(0, 1, 1)],
            cells: Vec::new(),
        };
        // Short coordinates: "[k.0,0.0]".
        let ring: Vec<[f64; 2]> = (0..60_000).map(|k| [f64::from(k % 10), 0.0]).collect();
        let order = Fold3dGivenOrder {
            cells: vec![(vec![0, 1], ring)],
            ..pairs.clone()
        };
        assert!(order.encoded_len() <= GIVEN_ORDER_MAX_BYTES);
        // Where an import puts it, the same order is past the budget.
        let moved = |p: &[f64; 2]| [p[0] + 650.123_456_789, p[1] - 37.987_654_321];
        let placed = Fold3dGivenOrder {
            faces: order.faces.iter().map(moved).collect(),
            orders: order.orders.clone(),
            cells: order
                .cells
                .iter()
                .map(|(faces, ring)| (faces.clone(), ring.iter().map(moved).collect()))
                .collect(),
        };
        assert!(placed.encoded_len() > GIVEN_ORDER_MAX_BYTES);
        assert!(widest_len(&order) >= placed.encoded_len());
        assert_eq!(within_budget(order), pairs);
    }

    #[test]
    fn the_paper_is_orieditas_default_square() {
        assert_eq!(
            Ok(KernelFrame::PAPER),
            Frame::axis_aligned([-200.0, -200.0, 200.0, 200.0])
        );
        let square = KernelFrame::of(&Sheet::square());
        assert_eq!(square.to_model([0.0, 0.0]), [-200.0, 200.0]);
        assert_eq!(square.to_model([1.0, 1.0]), [200.0, -200.0]);
        assert_eq!(square.to_model([0.25, 0.75]), [-100.0, -100.0]);
    }

    #[test]
    fn every_sheet_spans_the_readers_box_exactly() {
        for sheet in sheets() {
            let frame = KernelFrame::of(&sheet);
            let model: Vec<Point> = sheet.outline().iter().map(|&p| frame.to_model(p)).collect();
            let [x0, y0, x1, y1] = convex::bounding_box(&model);
            assert_eq!([x0, y0, y1], [-200.0, -200.0, 200.0], "{sheet:?}");
            let [sx0, sy0, sx1, sy1] = convex::bounding_box(sheet.outline());
            let aspect = (sx1 - sx0) / (sy1 - sy0);
            assert!(((x1 + 200.0) / 400.0 - aspect).abs() < 1e-12, "{sheet:?}");
        }
    }

    /// The reader's re-placement maps every converted coordinate to itself,
    /// and the inverse recovers the sheet point.
    #[test]
    fn converted_points_are_fixed_by_the_readers_rounding() {
        let mut rng = Rng::new(7);
        for sheet in sheets() {
            let frame = KernelFrame::of(&sheet);
            let [x0, y0, x1, y1] = convex::bounding_box(sheet.outline());
            for _ in 0..20_000 {
                let p = [
                    x0 + rng.next_f64() * (x1 - x0),
                    y0 + rng.next_f64() * (y1 - y0),
                ];
                let m = frame.to_model(p);
                assert_eq!(m.map(on_reader_grid), m, "{p:?}");
                let back = frame.to_sheet(m);
                assert!(
                    (back[0] - p[0]).abs() < 1e-14 && (back[1] - p[1]).abs() < 1e-14,
                    "{p:?} -> {m:?} -> {back:?}"
                );
            }
        }
    }

    /// Without the rounding, a plain map misses: the claim the rounding exists
    /// for.
    #[test]
    fn the_plain_frame_map_is_not_fixed() {
        let mut rng = Rng::new(11);
        let moved = (0..10_000)
            .filter(|_| {
                let [_, y] = KernelFrame::PAPER.unit_to_model([rng.next_f64(), rng.next_f64()]);
                on_reader_grid(y) != y
            })
            .count();
        assert!(moved > 1_000, "{moved}");
    }

    /// The affine map is `to_model` in the table's plane, to rounding, on
    /// every sheet, with y reversed and z scaled as x is.
    #[test]
    fn the_affine_map_is_to_model_in_3d() {
        let mut rng = Rng::new(13);
        for sheet in sheets() {
            let frame = KernelFrame::of(&sheet);
            let m = frame.affine();
            let [x0, y0, x1, y1] = convex::bounding_box(sheet.outline());
            let k = 400.0 / (y1 - y0);
            assert_eq!(m[0][..3], [k, 0.0, 0.0], "{sheet:?}");
            assert_eq!(m[1][..3], [0.0, -k, 0.0], "{sheet:?}");
            assert_eq!(m[2], [0.0, 0.0, k, 0.0], "{sheet:?}");
            for _ in 0..1_000 {
                let p = [
                    x0 + rng.next_f64() * (x1 - x0),
                    y0 + rng.next_f64() * (y1 - y0),
                ];
                let model = frame.to_model(p);
                for (row, want) in m[..2].iter().zip(model) {
                    let got = row[0] * p[0] + row[1] * p[1] + row[3];
                    assert!((got - want).abs() < 1e-12, "{p:?}: {got} for {want}");
                }
            }
        }
    }

    #[test]
    fn rounding_off_the_sheet_is_put_back_on_its_box() {
        let frame = KernelFrame::of(&Sheet::square());
        assert_eq!(frame.to_model([-1e-15, 1.0 + 1e-15]), [-200.0, -200.0]);
        assert_eq!(frame.to_model([0.5, -1e-15]), [0.0, 200.0]);
    }

    /// `fold_cp_to_model` as it was before the 3D send shared its body,
    /// verbatim: what every flat send wrote.
    fn flat_conversion_before_the_3d_send(state: &State) -> CreasePatternModel {
        let frame = KernelFrame::of(state.sheet());
        let place = |p: Point| {
            let [x, y] = frame.to_model(p);
            KernelPoint::new(x, y)
        };
        let points: Vec<KernelPoint> = state.vertices().iter().map(|&p| place(p)).collect();
        let mut model = CreasePatternModel::default();
        for crease in state.creases() {
            let [a, b] = crease.vertices.map(|v| points[v.index()]);
            model.add_line_segment(kernel_segment(a, b, crease.kind));
        }
        for mark in state.crease_marks() {
            model.add_line_segment(LineSegment::with_color(
                place(mark.a),
                place(mark.b),
                AUXILIARY,
            ));
        }
        model
    }

    /// The book (the right half valley-folded over the left) pinched across
    /// y = 0.5 at the left: a state with a crease mark.
    fn pinched_book() -> State {
        use crate::{Direction, Extent, PlainFold, Side, StartSide};
        use oristudio_geometry::Line;
        let line = |normal, c| Line::new(normal, c).unwrap_or_else(|| unreachable!());
        let square =
            State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        let half = PlainFold::new(line([1.0, 0.0], 0.5), Side::Positive, Direction::Valley);
        let book = square.fold(&half).unwrap_or_else(|e| panic!("{e}")).state;
        let across = line([0.0, 1.0], 0.5);
        let side = Side::of_point(&across, [0.25, 0.9]).unwrap_or_else(|| unreachable!());
        let pinch = Extent::Pinch {
            at: [0.75, 0.5],
            length: 0.1,
        };
        book.precrease_extent(&PlainFold::new(across, side, Direction::Valley), &pinch)
            .unwrap_or_else(|e| panic!("{e}"))
            .state
    }

    /// Flat sends stay byte for byte (plan, "Send to Edit"): the shared body
    /// writes every flat state's model as it was, and the same FOLD text, on
    /// random states of every sheet the generator draws and on a state with
    /// a crease mark.
    #[test]
    fn the_flat_conversion_is_what_it_was() {
        let mut rng = Rng::new(0x5e_4d);
        let pinched = pinched_book();
        assert!(
            !pinched.crease_marks().is_empty(),
            "the pinch leaves a mark"
        );
        let random =
            (0..200).map(|_| crate::random::folded(&mut rng).unwrap_or_else(|e| panic!("{e}")));
        for (n, state) in std::iter::once(pinched).chain(random).enumerate() {
            let before = flat_conversion_before_the_3d_send(&state);
            assert_eq!(fold_cp_to_model(&state), before, "state {n}");
            let bytes = |model: &CreasePatternModel| {
                oristudio_cp::io::fold::export_fold_json(model, None)
                    .unwrap_or_else(|e| panic!("{e}"))
            };
            assert_eq!(
                bytes(&fold_cp_to_model(&state)),
                bytes(&before),
                "state {n}"
            );
        }
    }

    #[test]
    fn kinds_map_to_colours_and_hints() {
        let (a, b) = (KernelPoint::new(0.0, 0.0), KernelPoint::new(1.0, 0.0));
        let cases = [
            (CreaseKind::Border, LineColor::Black0, None),
            (CreaseKind::Folded(Letter::Mountain), LineColor::Red1, None),
            (CreaseKind::Folded(Letter::Valley), LineColor::Blue2, None),
            (
                CreaseKind::Flat(Letter::Mountain),
                LineColor::None,
                Some(FoldDirection::Mountain),
            ),
            (
                CreaseKind::Flat(Letter::Valley),
                LineColor::None,
                Some(FoldDirection::Valley),
            ),
        ];
        for (kind, color, hint) in cases {
            let s = kernel_segment(a, b, kind);
            assert_eq!((s.color, s.fold_direction_hint), (color, hint), "{kind:?}");
            assert_eq!(s.fold_magnitude, None, "{kind:?}: a classic crease");
        }
    }

    /// The gate's spelling: a flat crease stays a folding line, at 0°, so
    /// Edit's 3D fold traces its two faces apart; an open crease carries its
    /// magnitude; a full fold stays classic.
    #[test]
    fn the_gate_spells_a_flat_crease_as_a_folding_line_at_zero() {
        use crate::pattern::{Crease, VertexId};
        let vertices = vec![[0.0, 0.0], [1.0, 0.0], [0.5, 0.0], [0.5, 1.0]];
        let crease = |id: u32, ends: [u32; 2], kind| Crease {
            id: EdgeId(id),
            vertices: ends.map(VertexId),
            kind,
            made_at: 1,
        };
        let creases = vec![
            crease(0, [0, 1], CreaseKind::Border),
            crease(1, [2, 3], CreaseKind::Folded(Letter::Valley)),
            crease(2, [2, 3], CreaseKind::Folded(Letter::Mountain)),
            crease(3, [2, 3], CreaseKind::Flat(Letter::Mountain)),
        ];
        let right = FoldAngle::from_degrees(90.0).unwrap_or_else(|| unreachable!());
        let open = BTreeMap::from([(EdgeId(2), right)]);
        let segments = gate_segments(&Sheet::square(), &vertices, &creases, &open)
            .unwrap_or_else(|| panic!("every vertex is there"));
        let spelled: Vec<(LineColor, Option<FoldMagnitude>, Option<FoldDirection>)> = segments
            .iter()
            .map(|s| (s.color, s.fold_magnitude, s.fold_direction_hint))
            .collect();
        assert_eq!(
            spelled,
            vec![
                (LineColor::Black0, None, None),
                (LineColor::Blue2, None, None),
                (LineColor::Red1, FoldMagnitude::from_degrees(90.0), None),
                (LineColor::Red1, Some(FoldMagnitude::FLAT), None),
            ]
        );
        assert!(segments[1..].iter().all(|s| s.color.is_folding_line()));
        // Placed as `fold_cp_to_model` places them.
        let frame = KernelFrame::of(&Sheet::square());
        let [x, y] = frame.to_model([0.5, 1.0]);
        assert_eq!((segments[3].b.x, segments[3].b.y), (x, y));
        // A crease that names a vertex that is not there spells nothing.
        let stray = [crease(4, [2, 9], CreaseKind::Folded(Letter::Valley))];
        assert_eq!(
            gate_segments(&Sheet::square(), &vertices, &stray, &open),
            None
        );
    }
}
