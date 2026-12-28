//! The CP kernel at the bridge's edge (plan D1, D10): its loaders read a file
//! into its model, D10's inverse maps the model to Import CP's input, and a
//! step's `cpJson` is the model as the kernel's FOLD writer writes it.
//!
//! D10's inverse, segment by segment:
//!
//! | Kernel | Import CP |
//! |---|---|
//! | `Black0` | border |
//! | `Red1`, `Blue2` | M, V |
//! | `None` with the direction hint X | a precrease remembering X |
//! | `None` without a hint | folded, its letter decided by the completion |
//! | `Cyan3` / F | flat crease mark, including partial lines |
//! | every other colour, and the model's aux lines | a guide, never a crease |
//!
//! A mountain or valley folded part-way (`fold_magnitude` short of 180°) is
//! read with its angle, `ImportKind::Folded`
//! (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with fold
//! angles): at 0° a precrease remembering its letter, strictly between 0 and
//! 180° a crease that lands the pattern as a 3D state. A crease with no
//! magnitude, or at 180°, is read by its colour as it always was. Only the
//! FOLD reader gives a magnitude: `.cp`, `.ori` and `.orh` carry none.
//! Circles, points and texts are not part of a crease pattern Fold can fold.

use oristudio_cp::folding3d::Fold3dGivenOrder;
use oristudio_cp::geometry::{
    FoldDirection, FoldMagnitude, LineColor, LineSegment, Point, angle, point_rotate_scaled,
};
use oristudio_cp::io::IoError;
use oristudio_cp::io::cp::import_cp_str;
use oristudio_cp::io::fold::{
    export_fold_document, import_fold_document, import_fold_file_document_json,
    import_fold_file_json,
};
use oristudio_cp::io::orh::import_orh_bytes;
use oristudio_cp::io::ori::import_ori_json;
use oristudio_cp::model::{CreasePatternModel, has_non_classic_creases};
use oristudio_fold::{
    CreasePatternInput, ImportKind, ImportRefusal, ImportSegment, ImportSpace, Letter,
};
use treemaker_fold::FoldDocument;

use super::wire::{CpFormat, IoRefusal, StoredField};

/// The kernel's FOLD key for an unassigned crease's remembered direction
/// (`oristudio_cp::io::fold`'s `ORISTUDIO_EDGES_FOLD_DIRECTION_HINT`): the
/// one extension a `cpJson` keeps.
const DIRECTION_HINT_KEY: &str = "oristudio:edges_fold_direction_hint";

/// `file_creator` of a `cpJson`.
const CP_JSON_CREATOR: &str = "Ori Studio (Fold)";

/// A file's crease pattern through the kernel's loader for its format. Text
/// formats are read as UTF-8 (a leading byte-order mark is skipped); `.orh`
/// tries Oriedita's charsets in Oriedita's order. A `.fold` file opens to
/// the frame Edit opens it to.
pub fn load(format: CpFormat, bytes: &[u8]) -> Result<CreasePatternModel, IoRefusal> {
    let unreadable = || IoRefusal::Unreadable { format };
    let text = || {
        std::str::from_utf8(bytes)
            .map(|text| text.strip_prefix('\u{feff}').unwrap_or(text))
            .map_err(|_| unreadable())
    };
    let loaded = match format {
        CpFormat::Cp => import_cp_str(text()?),
        CpFormat::Fold => import_fold_file_document_json(text()?).map(|d| d.crease_pattern),
        CpFormat::Ori => import_ori_json(text()?).map(|d| d.crease_pattern),
        CpFormat::Orh => import_orh_bytes(bytes).map(|d| d.crease_pattern),
    };
    loaded.map_err(|error| match error {
        IoError::FoldedForm { .. } => IoRefusal::FoldedForm,
        _ => unreadable(),
    })
}

/// D10's inverse: the model's segments as Import CP's input, in the kernel's
/// y-down model space (see the module docs).
pub fn input_of_model(model: &CreasePatternModel) -> CreasePatternInput {
    let segment = |s: &LineSegment, kind: ImportKind| ImportSegment {
        from: [s.a.x, s.a.y],
        to: [s.b.x, s.b.y],
        kind,
    };
    let segments = model
        .line_segments
        .iter()
        .map(|s| segment(s, kind_of(s)))
        .chain(
            model
                .aux_line_segments
                .iter()
                .map(|s| segment(s, ImportKind::Aux)),
        )
        .collect();
    CreasePatternInput {
        space: ImportSpace::Model,
        segments,
    }
}

fn kind_of(segment: &LineSegment) -> ImportKind {
    // A part-way fold keeps its angle; a full one is read by its colour.
    let folded = |letter: Letter, plain: ImportKind| match segment.fold_magnitude {
        Some(magnitude) if !magnitude.is_full() => ImportKind::Folded {
            letter,
            magnitude: FoldMagnitude::to_transport(Some(magnitude)),
        },
        _ => plain,
    };
    match segment.color {
        LineColor::Black0 => ImportKind::Border,
        LineColor::Red1 => folded(Letter::Mountain, ImportKind::Mountain),
        LineColor::Blue2 => folded(Letter::Valley, ImportKind::Valley),
        // Cyan/F carries no remembered M/V direction. Use Valley as the
        // memory convention; a later M/V action supplies its own direction.
        LineColor::Cyan3 => ImportKind::CreaseMark {
            letter: Letter::Valley,
        },
        LineColor::None => ImportKind::Unassigned {
            hint: segment
                .fold_direction_hint
                .map(|direction| match direction {
                    FoldDirection::Mountain => Letter::Mountain,
                    FoldDirection::Valley => Letter::Valley,
                }),
        },
        _ => ImportKind::Aux,
    }
}

/// Whether a segment is part of the folded state a `cpJson` stores: the
/// border and the creases. Guides are reported once, when the pattern is
/// imported, and are not stored with the step.
fn is_crease(segment: &LineSegment) -> bool {
    matches!(
        segment.color,
        LineColor::Black0 | LineColor::Red1 | LineColor::Blue2 | LineColor::Cyan3 | LineColor::None
    )
}

/// The step's `cpJson`: the model's border and creases through the kernel's
/// FOLD writer, compact. What the kernel's FOLD reader would not use for
/// them is left out — faces, the colour, grid and version extensions, and
/// the fold angles of a pattern whose creases all fold flat — and the
/// direction hints are kept, so a precrease comes back remembering its
/// letter. A pattern with a crease folded part-way keeps every angle
/// (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with
/// fold angles), which the reader gives back to the unit; every other
/// pattern's text is what it always was.
pub fn cp_json(model: &CreasePatternModel) -> Result<String, IoRefusal> {
    let creases = CreasePatternModel {
        line_segments: model
            .line_segments
            .iter()
            .filter(|s| is_crease(s))
            .cloned()
            .collect(),
        ..CreasePatternModel::default()
    };
    let mut fold = export_fold_document(&creases, None);
    if !has_non_classic_creases(&creases) {
        fold.edges_fold_angle.clear();
    }
    fold.edges_faces.clear();
    fold.faces_vertices.clear();
    fold.faces_edges.clear();
    fold.extra.retain(|key, _| key == DIRECTION_HINT_KEY);
    fold.file_creator = Some(CP_JSON_CREATOR.to_string());
    serde_json::to_string(&fold).map_err(|error| {
        IoRefusal::Import(ImportRefusal::Internal {
            message: error.to_string(),
        })
    })
}

/// The layer orders a crease-pattern file carries for a pattern that lands
/// in 3D (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern
/// with fold angles), witnesses in the input's coordinates: where the
/// kernel's reader put the file's creases. Only a FOLD file carries one, on
/// the frame the reader reads when that is its root:
///
/// - its own `faceOrders` over its `faces_vertices`, each face named by its
///   centroid (a triple whose sign is 0, "not known", says nothing). FOLD
///   signs `[f, g, s]` against g's normal, by the right-hand rule of g's
///   ring as the file winds it: a ring counter-clockwise in the file's
///   coordinates faces the paper's front, as Edit's 3D placement winds its
///   faces (`oristudio_cp::folding3d::Placement3d::rings`) and its FOLD
///   writer signs them, so a triple over a clockwise ring is turned to say
///   the same of the front;
/// - `given`, `faceOrders` over witnesses in the file's coordinates, signed
///   against the front (Edit's 3D figures, given Fold's order by a Send to
///   Edit, which the app hands over with Edit's crease pattern).
///
/// Each witness is placed as the reader places the creases
/// (`normalize_imported_fold_lines`: the box's upper-left corner to
/// (−200, −200), its height to 400). Anything else carries none.
pub fn carried_orders(
    format: CpFormat,
    bytes: &[u8],
    given: &[Fold3dGivenOrder],
) -> Vec<Fold3dGivenOrder> {
    if format != CpFormat::Fold {
        return Vec::new();
    }
    let Some(fold) = std::str::from_utf8(bytes)
        .ok()
        .map(|text| text.strip_prefix('\u{feff}').unwrap_or(text))
        .and_then(|text| import_fold_file_json(text).ok())
    else {
        return Vec::new();
    };
    if fold.vertices_coords.is_empty() || fold.edges_vertices.is_empty() {
        return Vec::new();
    }
    let Some(place) = reader_placement(&fold) else {
        return Vec::new();
    };
    let point = |v: usize| -> Option<[f64; 2]> {
        let coords = fold.vertices_coords.get(v)?;
        Some([*coords.first()?, *coords.get(1)?])
    };
    let mut orders = Vec::with_capacity(given.len() + 1);
    if !fold.face_orders.is_empty() && !fold.faces_vertices.is_empty() {
        // Each face's witness, and whether its ring faces the front.
        let faces: Option<Vec<([f64; 2], bool)>> = fold
            .faces_vertices
            .iter()
            .map(|ring| {
                let mut polygon: Vec<[f64; 2]> =
                    ring.iter().map(|&v| point(v)).collect::<Option<_>>()?;
                let front = oristudio_geometry::convex::signed_area(&polygon) >= 0.0;
                if !front {
                    polygon.reverse();
                }
                let witness = oristudio_geometry::convex::centroid(&polygon).map(&place)?;
                Some((witness, front))
            })
            .collect();
        let triples = faces.as_ref().and_then(|faces| {
            fold.face_orders
                .iter()
                .filter(|[_, _, s]| *s != 0)
                .map(|&[f, g, s]| {
                    let g = usize::try_from(g).ok()?;
                    let on_normal: i8 = if s > 0 { 1 } else { -1 };
                    // g's normal is its front, or its back.
                    let facing: i8 = if faces.get(g)?.1 { 1 } else { -1 };
                    let on_front = on_normal * facing;
                    Some((u32::try_from(f).ok()?, u32::try_from(g).ok()?, on_front))
                })
                .collect::<Option<Vec<(u32, u32, i8)>>>()
        });
        if let (Some(faces), Some(orders_of_file)) = (faces, triples) {
            orders.push(Fold3dGivenOrder {
                faces: faces.into_iter().map(|(witness, _)| witness).collect(),
                orders: orders_of_file,
                cells: Vec::new(),
            });
        }
    }
    // A given order's cells only tell Edit's figure what to stack; Fold's
    // gate orders the pairs itself, so they are not carried.
    orders.extend(given.iter().map(|order| Fold3dGivenOrder {
        faces: order.faces.iter().map(|&p| place(p)).collect(),
        orders: order.orders.clone(),
        cells: Vec::new(),
    }));
    orders
}

/// Where the kernel's FOLD reader puts a point of `fold`'s coordinates
/// (`oristudio_cp::io::fold`'s `normalize_imported_fold_lines`, evaluated as
/// it evaluates it, over the same box: every edge's ends, with Oriedita's
/// starting values). None for a frame with an edge that names no vertex.
fn reader_placement(fold: &treemaker_fold::FoldDocument) -> Option<impl Fn([f64; 2]) -> [f64; 2]> {
    let (mut min_x, mut min_y, mut max_y) = (f64::MAX, f64::MAX, f64::from_bits(1));
    for edge in &fold.edges_vertices {
        for &v in edge {
            let coords = fold.vertices_coords.get(v)?;
            let (x, y) = (*coords.first()?, *coords.get(1)?);
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_y = max_y.max(y);
        }
    }
    let source_a = Point::new(min_x, min_y);
    let source_b = Point::new(min_x, max_y);
    let target_a = Point::new(-200.0, -200.0);
    let target_b = Point::new(-200.0, 200.0);
    let rotation = angle((source_a, source_b, target_a, target_b));
    let scale = target_a.distance(target_b) / source_a.distance(source_b);
    let delta = Point::new(target_a.x - source_a.x, target_a.y - source_a.y);
    Some(move |[x, y]: [f64; 2]| {
        let placed =
            point_rotate_scaled(source_a, Point::new(x, y), rotation, scale).move_by(delta);
        [placed.x, placed.y]
    })
}

/// A stored `cpJson` back as the kernel's model, through its FOLD reader.
pub fn model_of_cp_json(cp_json: &str) -> Result<CreasePatternModel, IoRefusal> {
    let unreadable = || IoRefusal::StoredUnreadable {
        field: StoredField::CpJson,
    };
    let fold: FoldDocument = serde_json::from_str(cp_json).map_err(|_| unreadable())?;
    import_fold_document(&fold).map_err(|_| unreadable())
}

/// What an import of a stored `cpJson` reads: the model its FOLD reader
/// gives, through D10's inverse.
pub fn input_of_cp_json(cp_json: &str) -> Result<CreasePatternInput, IoRefusal> {
    model_of_cp_json(cp_json).map(|model| input_of_model(&model))
}

#[cfg(test)]
mod tests {
    use super::*;
    use oristudio_cp::geometry::Point;

    fn segment(a: [f64; 2], b: [f64; 2], color: LineColor) -> LineSegment {
        LineSegment::with_color(Point::new(a[0], a[1]), Point::new(b[0], b[1]), color)
    }

    /// The square with a valley diagonal, a mountain half-diagonal, a
    /// remembered mountain, an unknown crease and two guides.
    fn model() -> CreasePatternModel {
        let mut model = CreasePatternModel::default();
        let c = [
            [-200.0, -200.0],
            [200.0, -200.0],
            [200.0, 200.0],
            [-200.0, 200.0],
        ];
        for i in 0..4 {
            model.add_line_segment(segment(c[i], c[(i + 1) % 4], LineColor::Black0));
        }
        model.add_line_segment(segment(c[0], c[2], LineColor::Blue2));
        model.add_line_segment(segment([0.0, 0.0], c[1], LineColor::Red1));
        model.add_line_segment(segment([0.0, 0.0], c[3], LineColor::Red1).with_direction_kept());
        model.add_line_segment(segment([-200.0, 0.0], [200.0, 0.0], LineColor::None));
        model.add_line_segment(segment([0.0, -200.0], [0.0, 200.0], LineColor::Cyan3));
        model
            .aux_line_segments
            .push(segment(c[0], c[1], LineColor::Cyan3));
        model
    }

    #[test]
    fn colours_map_by_d10s_inverse() {
        let input = input_of_model(&model());
        assert_eq!(input.space, ImportSpace::Model);
        let kinds: Vec<ImportKind> = input.segments.iter().map(|s| s.kind).collect();
        let border = ImportKind::Border;
        assert_eq!(
            kinds,
            [
                border,
                border,
                border,
                border,
                ImportKind::Valley,
                ImportKind::Mountain,
                ImportKind::Unassigned {
                    hint: Some(Letter::Mountain)
                },
                ImportKind::Unassigned { hint: None },
                ImportKind::CreaseMark {
                    letter: Letter::Valley
                },
                ImportKind::Aux,
            ]
        );
    }

    #[test]
    fn a_cp_json_keeps_the_creases_and_their_hints_and_nothing_else() {
        let text = cp_json(&model()).unwrap_or_default();
        let fold: FoldDocument = serde_json::from_str(&text).unwrap_or_else(|e| panic!("{e}"));
        assert!(fold.faces_vertices.is_empty() && fold.edges_fold_angle.is_empty());
        assert_eq!(
            fold.extra.keys().collect::<Vec<_>>(),
            [DIRECTION_HINT_KEY],
            "{text}"
        );
        assert_eq!(fold.file_creator.as_deref(), Some(CP_JSON_CREATOR));
        assert!(!text.contains('\n'), "compact");

        // Read back: the guides are gone, every crease keeps its kind.
        let back = input_of_cp_json(&text).unwrap_or_else(|e| panic!("{e}"));
        let mut kinds: Vec<String> = back
            .segments
            .iter()
            .map(|s| format!("{:?}", s.kind))
            .collect();
        kinds.sort();
        kinds.dedup();
        assert_eq!(
            kinds,
            [
                "Border",
                "CreaseMark { letter: Valley }",
                "Mountain",
                "Unassigned { hint: None }",
                "Unassigned { hint: Some(Mountain) }",
                "Valley",
            ]
        );
    }

    /// A mountain or valley Edit folds part way keeps its angle through the
    /// reading and the stored text; one at 180° is read by its colour, and a
    /// pattern with no part-way crease is stored with no angles, as always.
    #[test]
    fn part_way_folds_keep_their_angles_and_full_ones_their_colour() {
        let mut model = model();
        let full = cp_json(&model).unwrap_or_default();
        assert!(!full.contains("edges_foldAngle"), "{full}");
        let units =
            |degrees: f64| FoldMagnitude::to_transport(FoldMagnitude::from_degrees(degrees));
        // The valley diagonal raised to 90°, the mountain half-diagonal at 0°.
        model.line_segments[4] = model.line_segments[4]
            .clone()
            .with_fold_magnitude(FoldMagnitude::from_degrees(90.0));
        model.line_segments[5] = model.line_segments[5]
            .clone()
            .with_fold_magnitude(FoldMagnitude::from_degrees(0.0));
        let kinds: Vec<ImportKind> = input_of_model(&model)
            .segments
            .iter()
            .map(|s| s.kind)
            .collect();
        assert_eq!(
            kinds[4..6],
            [
                ImportKind::Folded {
                    letter: Letter::Valley,
                    magnitude: units(90.0)
                },
                ImportKind::Folded {
                    letter: Letter::Mountain,
                    magnitude: 0
                },
            ]
        );
        // Stored with its angles, and read back to the unit.
        let text = cp_json(&model).unwrap_or_default();
        assert!(text.contains("edges_foldAngle"), "{text}");
        let back = input_of_cp_json(&text).unwrap_or_else(|e| panic!("{e}"));
        let mut folded: Vec<ImportKind> = back
            .segments
            .iter()
            .map(|s| s.kind)
            .filter(|kind| matches!(kind, ImportKind::Folded { .. }))
            .collect();
        folded.sort_by_key(|kind| format!("{kind:?}"));
        assert_eq!(
            folded,
            [
                ImportKind::Folded {
                    letter: Letter::Mountain,
                    magnitude: 0
                },
                ImportKind::Folded {
                    letter: Letter::Valley,
                    magnitude: units(90.0)
                },
            ]
        );
        // At 180° exactly the crease is classic again: no angle is stored.
        model.line_segments[4] = model.line_segments[4]
            .clone()
            .with_fold_magnitude(FoldMagnitude::from_degrees(180.0));
        model.line_segments[5] = model.line_segments[5].clone().with_fold_magnitude(None);
        assert_eq!(cp_json(&model).unwrap_or_default(), full);
    }

    /// A FOLD file's own `faceOrders` are read on its root frame, each face
    /// named by its centroid where the reader puts it; a `.cp` file carries
    /// none, and an order of no sign says nothing.
    #[test]
    fn a_fold_files_face_orders_are_carried_where_the_reader_puts_its_creases() {
        // A 2 × 2 square of two faces, x = 0..1 and 1..2, the first above.
        let text = r#"{
            "vertices_coords": [[0,0],[1,0],[2,0],[2,2],[1,2],[0,2]],
            "edges_vertices": [[0,1],[1,2],[2,3],[3,4],[4,5],[5,0],[1,4]],
            "edges_assignment": ["B","B","B","B","B","B","V"],
            "faces_vertices": [[0,1,4,5],[1,2,3,4]],
            "faceOrders": [[0,1,1],[1,0,0]]
        }"#;
        let carried = carried_orders(CpFormat::Fold, text.as_bytes(), &[]);
        assert_eq!(carried.len(), 1);
        // The box (0..2 high) to 400 units from (−200, −200): ×200.
        let faces = &carried[0].faces;
        assert!(
            (faces[0][0] + 100.0).abs() < 1e-9 && (faces[0][1]).abs() < 1e-9,
            "{faces:?}"
        );
        assert!(
            (faces[1][0] - 100.0).abs() < 1e-9 && (faces[1][1]).abs() < 1e-9,
            "{faces:?}"
        );
        assert_eq!(carried[0].orders, vec![(0, 1, 1)]);
        // FOLD signs a triple against g's normal, by its ring's winding: the
        // second face wound clockwise faces the back, so the first lies on
        // its back side, whichever face is named first.
        let clockwise = text.replace("[1,2,3,4]]", "[4,3,2,1]]");
        let turned = carried_orders(CpFormat::Fold, clockwise.as_bytes(), &[]);
        assert_eq!(turned[0].faces, carried[0].faces);
        assert_eq!(turned[0].orders, vec![(0, 1, -1)]);
        let named_second = clockwise.replace("[[0,1,1],[1,0,0]]", "[[1,0,1]]");
        let turned = carried_orders(CpFormat::Fold, named_second.as_bytes(), &[]);
        assert_eq!(turned[0].orders, vec![(1, 0, 1)]);
        // Given orders are placed the same way.
        let given = Fold3dGivenOrder {
            faces: vec![[0.5, 1.0]],
            orders: Vec::new(),
            cells: Vec::new(),
        };
        let both = carried_orders(
            CpFormat::Fold,
            text.as_bytes(),
            std::slice::from_ref(&given),
        );
        assert_eq!(both.len(), 2);
        assert!(
            (both[1].faces[0][0] + 100.0).abs() < 1e-9,
            "{:?}",
            both[1].faces
        );
        assert!(carried_orders(CpFormat::Cp, b"1 0 0 1 1", &[given]).is_empty());
    }

    /// A carried order's witnesses are placed where the kernel's FOLD reader
    /// puts the file's creases: `reader_placement` repeats the reader's own
    /// normalisation, so it is held to the reader on every vertex of a
    /// pattern in a box of no special size or place, and a change to the
    /// reader fails here rather than moving witnesses off their faces.
    #[test]
    fn witnesses_are_placed_where_the_reader_puts_the_creases() {
        let text = r#"{
            "vertices_coords": [[3,-1],[11,-1],[11,5],[3,5],[7,-1],[7,5]],
            "edges_vertices": [[0,4],[4,1],[1,2],[2,5],[5,3],[3,0],[4,5],[0,5]],
            "edges_assignment": ["B","B","B","B","B","B","V","M"]
        }"#;
        let fold = import_fold_file_json(text).unwrap_or_else(|e| panic!("{e:?}"));
        let Some(place) = reader_placement(&fold) else {
            panic!("no placement");
        };
        let model = load(CpFormat::Fold, text.as_bytes()).unwrap_or_else(|e| panic!("{e:?}"));
        let key = |[x, y]: [f64; 2]| ((x * 1e6).round() as i64, (y * 1e6).round() as i64);
        let mut read: Vec<(i64, i64)> = model
            .line_segments
            .iter()
            .flat_map(|s| [key([s.a.x, s.a.y]), key([s.b.x, s.b.y])])
            .collect();
        read.sort_unstable();
        read.dedup();
        let mut placed: Vec<(i64, i64)> = fold
            .vertices_coords
            .iter()
            .map(|c| key(place([c[0], c[1]])))
            .collect();
        placed.sort_unstable();
        placed.dedup();
        assert_eq!(placed, read);
        // Not the identity: the box moved and scaled.
        assert_eq!(key(place([3.0, -1.0])), key([-200.0, -200.0]));
    }

    #[test]
    fn unreadable_files_and_stored_text_are_refusals() {
        assert_eq!(
            load(CpFormat::Cp, b"1 0 0").err(),
            Some(IoRefusal::Unreadable {
                format: CpFormat::Cp
            })
        );
        assert_eq!(
            load(CpFormat::Fold, &[0xff, 0xfe]).err(),
            Some(IoRefusal::Unreadable {
                format: CpFormat::Fold
            })
        );
        let folded = r#"{"vertices_coords":[[0,0],[1,0]],"edges_vertices":[[0,1]],"frame_classes":["foldedForm"]}"#;
        assert_eq!(
            load(CpFormat::Fold, folded.as_bytes()).err(),
            Some(IoRefusal::FoldedForm)
        );
        assert_eq!(
            model_of_cp_json("not json").err(),
            Some(IoRefusal::StoredUnreadable {
                field: StoredField::CpJson
            })
        );
        // A byte-order mark is not part of the file.
        let cp = "\u{feff}1 0 0 1 1\n";
        assert_eq!(
            load(CpFormat::Cp, cp.as_bytes()).map(|m| m.line_segments.len()),
            Ok(1)
        );
    }
}
