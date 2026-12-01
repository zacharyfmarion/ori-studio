//! A 3D figure folded with a layer order it is given rather than searched
//! for (`folding3d::given`, `Fold3dSession::with_given_order`), through its
//! own command, `folded_figure_fold_3d_with_order`.
//!
//! The Fold workspace's own sends are tested where they are made
//! (`oristudio-fold`'s `tests/spatial_send.rs`, Fold's order read back from
//! Edit's figure over the random campaign). What this file pins is the
//! kernel's side, with no Fold in it:
//!
//! - **The search's own order, given back, draws the search's figure:** on
//!   every committed 3D fixture, the first solution of Edit's search, written
//!   as witnesses and sides, folds to the same faces, cells and stacks, with
//!   the order kept on the snapshot and no next solution.
//! - **The search's own cells, given back, are the figure's cells:** Edit's
//!   arrangement pulled back onto the unfolded paper, as a sender gives its
//!   own, stacks the same cells the same way with none traced; the same cells
//!   cut into triangles are drawn as those triangles, so the figure stacks
//!   what it is given; a cell that does not fit is refused, naming it.
//! - **The door's guards are the 3D fold's:** an all-classic selection is
//!   `fold_is_flat`, an empty one `invalid_input`, an order that does not fit
//!   `fold_3d_given_order`; a refusal is a result.
//! - **Edit's own 3D fold is untouched:** its snapshot carries no given order.
//! - **What the figure keeps is bounded and compact:** the snapshot carries
//!   the order as one compact JSON string, and an order past
//!   `GIVEN_ORDER_MAX_BYTES` is `fold_3d_given_order_too_large`.
//! - **An order across two planes is refused**, naming the order.

use oristudio_cp::folding::FoldedFigureModel;
use oristudio_cp::folding3d::{
    FOLDED_3D_CELL_ATTR_STRIDE, Fold3dGivenOrder, Fold3dTolerances, GIVEN_ORDER_MAX_BYTES,
    GivenOrderError, Placement3d, PlaneIndex, cell_index, census_placement, given_ordering,
    order_placement,
};
use oristudio_cp::session::{CP_ENGINE_COMMANDS, CpSession, Fold3dFoldResult};
use std::path::{Path, PathBuf};

const COMMITTED: &[&str] = &[
    "hinge_90",
    "hole_vertex_90",
    "box_90",
    "spikes_small",
    "spikes_large",
];

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn fixture(name: &str) -> String {
    let path: PathBuf = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .join(format!("tests/fixtures/fold-angle-3d/{name}.fold"));
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("read {}: {e}", path.display()))
}

fn loaded(session: &mut CpSession, name: &str) -> (u32, Vec<usize>) {
    let document = session
        .load_fold(&fixture(name), name)
        .unwrap_or_else(|e| panic!("{name}: {}", e.message));
    let count = session
        .document_snapshot(document)
        .unwrap_or_else(|e| panic!("{}", e.message))
        .crease_pattern
        .line_segments
        .len();
    (document, (1..=count).collect())
}

/// An interior point of a ring: the centroid of a triangle of three of its
/// consecutive corners that turns the ring's way, nudged nowhere else.
fn witness(ring: &[[f64; 2]]) -> [f64; 2] {
    let area: f64 = (0..ring.len())
        .map(|i| {
            let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
            a[0] * b[1] - b[0] * a[1]
        })
        .sum();
    let n = ring.len();
    for i in 0..n {
        let (a, b, c) = (ring[i], ring[(i + 1) % n], ring[(i + 2) % n]);
        let turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if turn * area > 0.0 {
            return [(a[0] + b[0] + c[0]) / 3.0, (a[1] + b[1] + c[1]) / 3.0];
        }
    }
    ring[0]
}

/// Edit's own placement of `document`'s folding lines, and its planes.
fn measured(session: &CpSession, document: u32, name: &str) -> (Placement3d, PlaneIndex) {
    let segments: Vec<_> = session
        .document_snapshot(document)
        .unwrap_or_else(|e| panic!("{}", e.message))
        .crease_pattern
        .line_segments
        .into_iter()
        .filter(|s| s.color.is_folding_line())
        .collect();
    let admission = oristudio_cp::folding3d::admit_with(&segments, 1, Fold3dTolerances::DEFAULT)
        .unwrap_or_else(|e| panic!("{name}: {e}"));
    let (index, _) = census_placement(&admission.placement, Fold3dTolerances::DEFAULT);
    (admission.placement, index)
}

/// A witness inside each of `placement`'s faces, in face order.
fn witnesses(placement: &Placement3d) -> Vec<[f64; 2]> {
    placement
        .rings
        .iter()
        .map(|ring| {
            let ring: Vec<[f64; 2]> = ring
                .iter()
                .map(|&v| [placement.points[v].x, placement.points[v].y])
                .collect();
            witness(&ring)
        })
        .collect()
}

/// The first solution of Edit's own search of `document`, as witnesses and
/// sides.
fn searched_order(session: &CpSession, document: u32, name: &str) -> Fold3dGivenOrder {
    let (placement, index) = measured(session, document, name);
    let (_, census) = census_placement(&placement, Fold3dTolerances::DEFAULT);
    let ordering = order_placement(&placement, &index, &census, Fold3dTolerances::DEFAULT)
        .unwrap_or_else(|e| panic!("{name}: {e}"));
    let orders = ordering
        .relations
        .iter()
        .map(|r| {
            let plane = index.plane_of[r.lower_face];
            let lower_up = dot(placement.face_normals[r.lower_face], index.planes[plane].up) > 0.0;
            // `upper` lies above `lower`: on `lower`'s front side exactly
            // when `lower`'s front looks up.
            let sign = if lower_up { 1 } else { -1 };
            (r.upper_face as u32, r.lower_face as u32, sign)
        })
        .collect();
    Fold3dGivenOrder {
        faces: witnesses(&placement),
        orders,
        cells: Vec::new(),
    }
}

/// `given` with Edit's own cells of `document`, as a sender would give its
/// own: each cell's faces by witness (a witness per face, in face order) and
/// its ring pulled back onto the unfolded paper of its first face.
fn with_own_cells(
    session: &CpSession,
    document: u32,
    name: &str,
    given: Fold3dGivenOrder,
) -> Fold3dGivenOrder {
    let (placement, index) = measured(session, document, name);
    let (_, census) = census_placement(&placement, Fold3dTolerances::DEFAULT);
    let arranged = cell_index(&index, &census, placement.span, Fold3dTolerances::DEFAULT)
        .unwrap_or_else(|e| panic!("{name}: {e:?}"));
    let cells = arranged
        .cells
        .iter()
        .map(|cell| {
            let plane = &index.planes[cell.plane];
            let back = placement.face_transforms[cell.faces[0]].inverse();
            let ring = cell
                .ring
                .iter()
                .map(|p| {
                    let at =
                        [0, 1, 2].map(|k| plane.origin[k] + plane.u[k] * p.x + plane.v[k] * p.y);
                    let [x, y, _] = back.apply(at);
                    [x, y]
                })
                .collect();
            (cell.faces.iter().map(|&f| f as u32).collect(), ring)
        })
        .collect();
    Fold3dGivenOrder { cells, ..given }
}

/// Each cell of a render model as its plane, its stack top first, and its
/// ring, sorted, so two models drawing the same cells compare equal whatever
/// order a near tie in area put them in.
fn cells_of(
    render: &oristudio_cp::folding3d::Folded3dRenderModel,
) -> Vec<(i32, Vec<u32>, Vec<[f64; 3]>)> {
    let mut cells: Vec<_> = (0..render.cell_count as usize)
        .map(|c| {
            let attr = &render.cell_attr[c * FOLDED_3D_CELL_ATTR_STRIDE..];
            let (ring_start, ring_len) = (attr[1] as usize, attr[2] as usize);
            let (stack_start, stack_len) = (attr[3] as usize, attr[4] as usize);
            let ring: Vec<[f64; 3]> = (ring_start..ring_start + ring_len)
                .map(|p| [0, 1, 2].map(|k| render.cell_points[3 * p + k]))
                .collect();
            (
                attr[0],
                render.cell_stack[stack_start..stack_start + stack_len].to_vec(),
                ring,
            )
        })
        .collect();
    cells.sort_by(|a, b| {
        (a.0, &a.1)
            .cmp(&(b.0, &b.1))
            .then_with(|| a.2[0][0].total_cmp(&b.2[0][0]))
    });
    cells
}

/// Edit's own cells given back with the search's order (as Fold gives its
/// own): the same cells, stacked the same, ring for ring to rounding, and
/// no arrangement traced, so nothing searched and nothing undetermined.
#[test]
fn the_searchs_own_cells_given_back_draw_the_searchs_cells() {
    let mut stacked = 0;
    for name in COMMITTED {
        let mut session = CpSession::new();
        let (document, lines) = loaded(&mut session, name);
        let Fold3dFoldResult::Placed {
            snapshot: searched_snapshot,
            render: searched,
            ..
        } = session
            .folded_figure_fold_3d(document, &lines, 1, FoldedFigureModel::default())
            .unwrap_or_else(|e| panic!("{name}: {}", e.message))
        else {
            panic!("{name} is admitted");
        };
        let given = with_own_cells(
            &session,
            document,
            name,
            searched_order(&session, document, name),
        );
        // A figure whose faces overlap nothing has no cell to give.
        if given.cells.is_empty() {
            continue;
        }
        stacked += 1;
        let Fold3dFoldResult::Placed {
            snapshot, render, ..
        } = session
            .folded_figure_fold_3d_with_order(
                document,
                &lines,
                1,
                given.clone(),
                FoldedFigureModel::default(),
            )
            .unwrap_or_else(|e| panic!("{name}: {}", e.message))
        else {
            panic!("{name} is admitted");
        };
        assert_eq!(
            snapshot.given_order.as_ref(),
            Some(&given),
            "{name}: the cells are kept"
        );
        assert_eq!(snapshot.verdict, searched_snapshot.verdict, "{name}");
        // No arrangement traced, so no stacks searched over.
        assert_eq!(snapshot.census.subface_count, 0, "{name}");
        assert_eq!(
            snapshot.census.cell_count, searched_snapshot.census.cell_count,
            "{name}"
        );
        assert_eq!(
            render.undetermined_cells, searched.undetermined_cells,
            "{name}"
        );
        assert_eq!(
            (&render.ring_points, &render.face_attr),
            (&searched.ring_points, &searched.face_attr),
            "{name}"
        );
        let (ours, theirs) = (cells_of(&render), cells_of(&searched));
        assert_eq!(ours.len(), theirs.len(), "{name}: as many cells");
        let tolerance = 1e-9 * searched.span.max(1.0);
        for ((plane, stack, ring), (their_plane, their_stack, their_ring)) in
            ours.iter().zip(&theirs)
        {
            assert_eq!((plane, stack), (their_plane, their_stack), "{name}");
            assert_eq!(ring.len(), their_ring.len(), "{name}");
            for (p, q) in ring.iter().zip(their_ring) {
                let gap = (0..3).map(|k| (p[k] - q[k]).abs()).fold(0.0, f64::max);
                assert!(gap <= tolerance, "{name}: a ring point {gap} off");
            }
        }
    }
    eprintln!(
        "{stacked} of {} fixtures have cells to give",
        COMMITTED.len()
    );
    assert!(stacked > 0, "no fixture has cells to give");
}

/// The figure stacks the cells it is given, not cells it traces: Edit's own
/// cells given back, each cut into a fan of triangles about its vertex
/// average, are drawn as those triangles, one cell each, stacking what the
/// cell they were cut from stacked.
#[test]
fn the_figure_stacks_the_cells_it_is_given() {
    let mut fanned_any = false;
    for name in COMMITTED {
        let mut session = CpSession::new();
        let (document, lines) = loaded(&mut session, name);
        let given = with_own_cells(
            &session,
            document,
            name,
            searched_order(&session, document, name),
        );
        if given.cells.is_empty() {
            continue;
        }
        let mut fold = |given: Fold3dGivenOrder| match session
            .folded_figure_fold_3d_with_order(
                document,
                &lines,
                1,
                given,
                FoldedFigureModel::default(),
            )
            .unwrap_or_else(|e| panic!("{name}: {}", e.message))
        {
            Fold3dFoldResult::Placed { render, .. } => render,
            _ => panic!("{name} is admitted"),
        };
        let whole = fold(given.clone());
        let fanned = Fold3dGivenOrder {
            cells: given
                .cells
                .iter()
                .flat_map(|(faces, ring)| {
                    let n = ring.len() as f64;
                    let at = ring
                        .iter()
                        .fold([0.0, 0.0], |[x, y], p| [x + p[0] / n, y + p[1] / n]);
                    (0..ring.len()).map(move |i| {
                        (faces.clone(), vec![at, ring[i], ring[(i + 1) % ring.len()]])
                    })
                })
                .collect(),
            ..given.clone()
        };
        let split = fold(fanned);
        let added: usize = given.cells.iter().map(|(_, ring)| ring.len() - 1).sum();
        assert_eq!(
            split.cell_count as usize,
            whole.cell_count as usize + added,
            "{name}: a cell per triangle given"
        );
        let stacks = |render: &oristudio_cp::folding3d::Folded3dRenderModel| {
            cells_of(render)
                .into_iter()
                .map(|(plane, stack, _)| (plane, stack))
                .collect::<std::collections::BTreeSet<_>>()
        };
        assert_eq!(stacks(&split), stacks(&whole), "{name}: the same stacks");
        assert_eq!(split.undetermined_cells, whole.undetermined_cells, "{name}");
        fanned_any = true;
    }
    assert!(fanned_any, "no fixture has cells to give");
}

/// A cell that does not fit the creases is refused as an order that does
/// not fit: a witness not given, no outline, faces in two planes.
#[test]
fn a_cell_that_does_not_fit_is_refused() {
    use oristudio_cp::folding3d::Fold3dSessionError;
    // The first fixture with cells to give.
    let (name, session, document, given) = COMMITTED
        .iter()
        .find_map(|&name| {
            let mut session = CpSession::new();
            let (document, _) = loaded(&mut session, name);
            let given = with_own_cells(
                &session,
                document,
                name,
                searched_order(&session, document, name),
            );
            (given.cells.len() >= 2).then_some((name, session, document, given))
        })
        .unwrap_or_else(|| panic!("a fixture with cells"));
    let segments: Vec<_> = session
        .document_snapshot(document)
        .unwrap_or_else(|e| panic!("{}", e.message))
        .crease_pattern
        .line_segments
        .into_iter()
        .filter(|s| s.color.is_folding_line())
        .collect();
    let (placement, index) = measured(&session, document, name);
    let fold =
        |given: Fold3dGivenOrder| match oristudio_cp::folding3d::Fold3dSession::with_given_order(
            &segments,
            1,
            FoldedFigureModel::default(),
            given,
        ) {
            Err(Fold3dSessionError::Given(error)) => Some(error),
            _ => None,
        };
    let mut astray = given.clone();
    astray.cells[0].0.push(99);
    assert_eq!(
        fold(astray),
        Some(GivenOrderError::CellWitness { cell: 0, index: 99 })
    );
    let mut flat = given.clone();
    flat.cells[1].1.truncate(2);
    assert_eq!(fold(flat), Some(GivenOrderError::CellShape { cell: 1 }));
    let mut empty = given.clone();
    empty.cells[0].0.clear();
    assert_eq!(fold(empty), Some(GivenOrderError::CellShape { cell: 0 }));
    // Two faces in two planes, in one cell.
    let (f, g) = (0..placement.rings.len())
        .flat_map(|f| (0..placement.rings.len()).map(move |g| (f, g)))
        .find(|&(f, g)| index.plane_of[f] != index.plane_of[g])
        .unwrap_or_else(|| panic!("{name} has two planes"));
    let mut across = given.clone();
    across.cells[0].0 = vec![f as u32, g as u32];
    assert_eq!(
        fold(across),
        Some(GivenOrderError::CellAcrossPlanes { cell: 0 })
    );
    // The cells as given fold.
    assert_eq!(fold(given), None);
}

#[test]
fn the_searchs_own_order_given_back_draws_the_searchs_figure() {
    assert!(CP_ENGINE_COMMANDS.contains(&"folded_figure_fold_3d_with_order"));
    let mut ordered = 0;
    for name in COMMITTED {
        let mut session = CpSession::new();
        let (document, lines) = loaded(&mut session, name);
        let Fold3dFoldResult::Placed {
            handle,
            snapshot: searched_snapshot,
            render: searched,
        } = session
            .folded_figure_fold_3d(document, &lines, 1, FoldedFigureModel::default())
            .unwrap_or_else(|e| panic!("{name}: {}", e.message))
        else {
            panic!("{name} is admitted");
        };
        assert_eq!(searched_snapshot.given_order, None, "{name}");

        // The search's first solution as witnesses and sides.
        let given = searched_order(&session, document, name);
        ordered += usize::from(!given.orders.is_empty());

        let Fold3dFoldResult::Placed {
            handle: again,
            snapshot,
            render,
        } = session
            .folded_figure_fold_3d_with_order(
                document,
                &lines,
                1,
                given.clone(),
                FoldedFigureModel::default(),
            )
            .unwrap_or_else(|e| panic!("{name}: {}", e.message))
        else {
            panic!("{name} is admitted");
        };
        assert_ne!(again, handle, "{name}: a figure of its own");
        assert_eq!(snapshot.given_order.as_ref(), Some(&given), "{name}");
        assert_eq!(
            (
                snapshot.discovered_fold_cases,
                snapshot.current_fold_case,
                snapshot.has_next_solution
            ),
            (1, 1, false),
            "{name}"
        );
        assert_eq!(snapshot.verdict, searched_snapshot.verdict, "{name}");
        assert_eq!(
            (
                &render.ring_points,
                &render.face_attr,
                &render.cell_attr,
                &render.cell_stack,
                render.undetermined_cells
            ),
            (
                &searched.ring_points,
                &searched.face_attr,
                &searched.cell_attr,
                &searched.cell_stack,
                searched.undetermined_cells
            ),
            "{name}: the given order draws the search's figure"
        );
        // Another solution stays where it is: the given order is the only one.
        let step = session
            .folded_figure_3d_fold_another(again)
            .unwrap_or_else(|e| panic!("{name}: {}", e.message));
        assert!(!step.advanced, "{name}");
        assert_eq!(step.snapshot.given_order.as_ref(), Some(&given), "{name}");
        assert_eq!(step.render.cell_stack, render.cell_stack, "{name}");
        // A duplicate keeps it.
        let Fold3dFoldResult::Placed { snapshot, .. } = session
            .folded_figure_3d_duplicate(again)
            .unwrap_or_else(|e| panic!("{name}: {}", e.message))
        else {
            panic!("{name}: a duplicate places");
        };
        assert_eq!(snapshot.given_order.as_ref(), Some(&given), "{name}");
    }
    eprintln!(
        "{ordered} of {} fixtures have pairs to order",
        COMMITTED.len()
    );
}

#[test]
fn the_door_keeps_the_3d_folds_guards() {
    let mut session = CpSession::new();
    let (document, lines) = loaded(&mut session, "hinge_90");
    let empty = Fold3dGivenOrder {
        faces: Vec::new(),
        orders: Vec::new(),
        cells: Vec::new(),
    };
    let code = |result: Result<Fold3dFoldResult, oristudio_cp::session::EngineError>| {
        result.err().map(|e| e.code)
    };
    assert_eq!(
        code(session.folded_figure_fold_3d_with_order(
            document,
            &[],
            1,
            empty.clone(),
            FoldedFigureModel::default()
        )),
        Some("invalid_input")
    );
    // A witness off the paper: the order does not describe these creases.
    let astray = Fold3dGivenOrder {
        faces: vec![[9_000.0, 9_000.0], [-9_000.0, 9_000.0]],
        orders: vec![(0, 1, 1)],
        cells: Vec::new(),
    };
    assert_eq!(
        code(session.folded_figure_fold_3d_with_order(
            document,
            &lines,
            1,
            astray,
            FoldedFigureModel::default()
        )),
        Some("fold_3d_given_order")
    );
    // No order at all on paper that stacks nowhere: placed.
    assert!(matches!(
        session.folded_figure_fold_3d_with_order(
            document,
            &lines,
            1,
            empty.clone(),
            FoldedFigureModel::default()
        ),
        Ok(Fold3dFoldResult::Placed { .. })
    ));
    // An all-classic pattern is the flat folder's.
    let flat = session
        .load_cp(
            "1 -200 -200 200 -200\n1 200 -200 200 200\n1 200 200 -200 200\n1 -200 200 -200 -200\n3 0 -200 0 200\n",
            "book",
        )
        .unwrap_or_else(|e| panic!("{}", e.message));
    assert_eq!(
        code(session.folded_figure_fold_3d_with_order(
            flat,
            &[1, 2, 3, 4, 5],
            1,
            empty,
            FoldedFigureModel::default()
        )),
        Some("fold_is_flat")
    );
}

/// What the figure keeps (`folding3d::given`, "What a figure keeps"). On the
/// wire the snapshot's given order is one compact JSON string that reads
/// back to the order given, so a project file that pretty-prints the figure
/// writes it on one line. An order past `GIVEN_ORDER_MAX_BYTES` is refused
/// as `fold_3d_given_order_too_large`, and the same order within it is kept.
#[test]
fn the_figure_keeps_its_order_as_one_compact_string_within_a_budget() {
    let mut session = CpSession::new();
    let (name, document, lines, given) = COMMITTED
        .iter()
        .find_map(|&name| {
            let (document, lines) = loaded(&mut session, name);
            let given = searched_order(&session, document, name);
            (!given.orders.is_empty()).then_some((name, document, lines, given))
        })
        .unwrap_or_else(|| panic!("a committed fixture has pairs to order"));
    let fold = |session: &mut CpSession, order: &Fold3dGivenOrder| {
        session.folded_figure_fold_3d_with_order(
            document,
            &lines,
            1,
            order.clone(),
            FoldedFigureModel::default(),
        )
    };

    let Ok(Fold3dFoldResult::Placed { snapshot, .. }) = fold(&mut session, &given) else {
        panic!("{name} is placed with its own order");
    };
    let wire = serde_json::to_value(&snapshot).unwrap_or_else(|e| panic!("{e}"));
    let text = wire["given_order"].as_str().unwrap_or_else(|| {
        panic!(
            "{name}: the order is one string on the wire, not {}",
            wire["given_order"]
        )
    });
    assert_eq!(text.len(), given.encoded_len(), "{name}");
    assert!(!text.contains(char::is_whitespace), "{name}: compact");
    let read: Fold3dGivenOrder = serde_json::from_str(text).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(read, given, "{name}: the string reads back to the order");
    let back: oristudio_cp::folding3d::Fold3dSnapshot =
        serde_json::from_value(wire.clone()).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(back, *snapshot, "{name}: the snapshot reads back");
    let pretty = serde_json::to_string_pretty(&snapshot).unwrap_or_else(|e| panic!("{e}"));
    let order_lines: Vec<&str> = pretty
        .lines()
        .filter(|line| line.contains("given_order") || line.contains("orders"))
        .collect();
    assert_eq!(order_lines.len(), 1, "{name}: one line, {order_lines:?}");

    // The same order padded with its own first pair: within the budget it
    // is kept, one pair past it it is refused.
    let pair = given.orders[0];
    let per_pair = serde_json::to_string(&pair)
        .unwrap_or_else(|e| panic!("{e}"))
        .len()
        + 1;
    let mut padded = given.clone();
    let room = GIVEN_ORDER_MAX_BYTES - padded.encoded_len();
    padded
        .orders
        .extend(std::iter::repeat_n(pair, room / per_pair));
    assert!(padded.encoded_len() <= GIVEN_ORDER_MAX_BYTES);
    let Ok(Fold3dFoldResult::Placed { snapshot, .. }) = fold(&mut session, &padded) else {
        panic!("{name}: an order within the budget is kept");
    };
    assert_eq!(snapshot.given_order.as_ref(), Some(&padded), "{name}");
    padded.orders.push(pair);
    assert!(padded.encoded_len() > GIVEN_ORDER_MAX_BYTES);
    let refused = fold(&mut session, &padded).err();
    assert_eq!(
        refused.as_ref().map(|e| e.code),
        Some("fold_3d_given_order_too_large"),
        "{name}: {:?}",
        refused.map(|e| e.message)
    );
    let segments: Vec<_> = session
        .document_snapshot(document)
        .unwrap_or_else(|e| panic!("{}", e.message))
        .crease_pattern
        .line_segments
        .into_iter()
        .filter(|s| s.color.is_folding_line())
        .collect();
    assert!(matches!(
        oristudio_cp::folding3d::Fold3dSession::with_given_order(
            &segments,
            1,
            FoldedFigureModel::default(),
            padded.clone()
        ),
        Err(oristudio_cp::folding3d::Fold3dSessionError::Given(GivenOrderError::TooLarge {
            bytes,
            budget: GIVEN_ORDER_MAX_BYTES
        })) if bytes == padded.encoded_len()
    ));
}

/// An order that pairs faces lying in two planes describes no layer order of
/// these creases: refused, naming the order, and thrown by the door as
/// `fold_3d_given_order`.
#[test]
fn an_order_across_two_planes_is_refused() {
    let mut session = CpSession::new();
    let (document, lines) = loaded(&mut session, "hinge_90");
    let (placement, index) = measured(&session, document, "hinge_90");
    let faces = witnesses(&placement);
    let count = faces.len();
    let (f, g) = (0..count)
        .flat_map(|f| (0..count).map(move |g| (f, g)))
        .find(|&(f, g)| index.plane_of[f] != index.plane_of[g])
        .unwrap_or_else(|| panic!("the hinge stands in two planes"));
    // A pair of a face with itself first, which is left out, so the refusal
    // names the second.
    let given = Fold3dGivenOrder {
        faces,
        orders: vec![(f as u32, f as u32, 1), (f as u32, g as u32, 1)],
        cells: Vec::new(),
    };
    assert_eq!(
        given_ordering(&placement, &index, &given).err(),
        Some(GivenOrderError::AcrossPlanes { order: 1 })
    );
    assert_eq!(
        session
            .folded_figure_fold_3d_with_order(
                document,
                &lines,
                1,
                given,
                FoldedFigureModel::default()
            )
            .err()
            .map(|e| e.code),
        Some("fold_3d_given_order")
    );
}
