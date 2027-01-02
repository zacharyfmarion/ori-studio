//! Native crease-pattern (CP) engine commands — the desktop counterpart to the
//! `oristudio-cp-wasm` browser bridge. Both bridges are thin marshaling layers
//! over the same [`CpSession`]; on desktop it lives in Tauri managed state and
//! is reached via `invoke`, avoiding the wasm runtime penalty.
//!
//! Every command is `async` and runs the engine work on a blocking thread
//! (`spawn_blocking`), so a multi-second fold never blocks the UI/main thread —
//! matching how the browser runs the engine in a Web Worker. The `CpSession` is
//! serialized behind a `Mutex` (the engine is effectively single-threaded, like
//! the worker); the `Arc` lets each command move a handle onto its worker thread.
//!
//! See `implementation-plans/desktop-native-cp-engine-migration.md`. The command
//! set is kept in lockstep with the shared manifest
//! [`oristudio_cp::session::CP_ENGINE_COMMANDS`] by the parity test at the bottom.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use oristudio_cp::CreasePatternDocument;
use oristudio_cp::cancel::{CancelHandle, CancelSource, RunId};
use oristudio_cp::folding::{
    DisplayStyle, EstimationOrder, FoldedFigureModel, FoldedFigureRenderOptions,
    FoldedFigureRenderSnapshot, FoldedFigureSnapshot, FoldedPaperScene, HeldFace,
};
use oristudio_cp::folding3d::Fold3dGivenOrder;
use oristudio_cp::folding3d::aux_lines::Folded3dAuxLines;
use oristudio_cp::geometry::{LineSegment, Point};
use oristudio_cp::geometry_transport::CompactGeometry;
use oristudio_cp::line_selection::SelectedLines;
use oristudio_cp::session::{
    CpSession, DocumentSummary, EngineError, Fold3dFoldResult, Fold3dStepResult, FoldSource,
    FoldWithOrderResult, FoldedFigureBatchResult, FoldedFigureResult, HeldSource, OperationInfo,
    SelectionCommandResult, relations_from_flat_pairs,
};
use oristudio_cp::{CommandPreview, CommandResult, CreasePatternCommandPayload, OperationId};
use tauri::State;
use tauri::ipc::{InvokeBody, Request};

/// How many task sessions one page may hold at once: the crease pattern editor's,
/// a Pose's, and the short ones captures and imports open beside them.
const MAX_TASK_SESSIONS: usize = 8;

/// Managed engine state — one [`CpSession`] behind a `Mutex`, shared via `Arc` so
/// each command can move a handle onto its `spawn_blocking` worker thread.
///
/// The slot is replaced, never the session inside it, once a command panics: the
/// commands still waiting on the old session then fail with it, rather than run
/// on whatever the page opens in the new one.
pub struct CpEngine {
    main: Mutex<Arc<Mutex<CpSession>>>,
    tasks: Mutex<HashMap<u32, TaskSession>>,
    next_id: AtomicU32,
}
#[derive(Clone)]
struct TaskSession {
    engine: Arc<Mutex<CpSession>>,
    cancel: Arc<FoldCancel>,
}
impl CpEngine {
    fn task(&self, id: u32) -> Result<TaskSession, EngineError> {
        self.tasks
            .lock()
            .map_err(|_| EngineError::new("engine_poisoned", "Session registry unavailable"))?
            .get(&id)
            .cloned()
            .ok_or_else(|| EngineError::new("invalid_session", "CP task session has ended"))
    }
    fn engine(&self, id: Option<u32>) -> Result<Arc<Mutex<CpSession>>, EngineError> {
        match id {
            Some(id) => Ok(self.task(id)?.engine),
            None => Ok(Arc::clone(
                &self.main.lock().unwrap_or_else(PoisonError::into_inner),
            )),
        }
    }
    /// Start the main session over if `crashed` is still it. A task session is
    /// left to the page, which closes the one that crashed.
    fn replace_crashed(&self, crashed: &Arc<Mutex<CpSession>>) {
        let mut main = self.main.lock().unwrap_or_else(PoisonError::into_inner);
        if Arc::ptr_eq(&main, crashed) {
            *main = Arc::new(Mutex::new(CpSession::new()));
        }
    }
    fn open_task(&self) -> Result<u32, EngineError> {
        let mut tasks = self
            .tasks
            .lock()
            .map_err(|_| EngineError::new("engine_poisoned", "Session registry unavailable"))?;
        if tasks.len() >= MAX_TASK_SESSIONS {
            return Err(EngineError::new(
                "session_limit",
                "Too many background CP tasks",
            ));
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        if id == 0 {
            return Err(EngineError::new(
                "session_limit",
                "CP session identifiers exhausted",
            ));
        }
        tasks.insert(
            id,
            TaskSession {
                engine: Arc::new(Mutex::new(CpSession::new())),
                cancel: Arc::default(),
            },
        );
        Ok(id)
    }
    fn close_task(&self, id: u32) -> Result<(), EngineError> {
        self.tasks
            .lock()
            .map_err(|_| EngineError::new("engine_poisoned", "Session registry unavailable"))?
            .remove(&id);
        Ok(())
    }
    /// End every task session: they belong to the page that opened them.
    ///
    /// A page that goes away mid-task — a reload, which the error boundaries
    /// offer — never closes its own, and the registry outlives it. Left there,
    /// they fill it, and every import after that fails with
    /// `session_limit` until the app restarts. A fold still running in one keeps
    /// its engine until it finishes; its result goes nowhere.
    pub fn end_page_sessions(&self) {
        if let Ok(mut tasks) = self.tasks.lock() {
            tasks.clear();
        }
    }
}
pub fn new_state() -> CpEngine {
    CpEngine {
        main: Mutex::new(Arc::new(Mutex::new(CpSession::new()))),
        tasks: Mutex::new(HashMap::new()),
        next_id: AtomicU32::new(1),
    }
}
/// Lifecycle commands do not enter the engine command manifest: they own sessions, not documents.
#[tauri::command]
pub fn cp_create_session(state: State<'_, CpEngine>) -> Result<u32, EngineError> {
    state.open_task()
}
#[tauri::command]
pub fn cp_close_session(state: State<'_, CpEngine>, session_id: u32) -> Result<(), EngineError> {
    state.close_task(session_id)
}

/// Which fold the user has asked to stop, or 0 for none.
///
/// Managed **beside** the engine rather than inside it, and that separation is
/// the whole design: [`run`] holds the `CpSession` mutex for a fold's entire
/// duration, so a cancel that touched the session would queue behind the fold it
/// is trying to stop and arrive only once the stop was pointless.
///
/// It is also process-lifetime state fed by webview-lifetime ids, and those two
/// are only safe together because the frontend clears it where it mints its
/// first id — see [`FoldCancel::request`] and `run_id_zero_returns_the_flag_to_rest`.
#[derive(Default)]
pub struct FoldCancel(AtomicU32);

impl CancelSource for FoldCancel {
    fn cancelled_run(&self) -> u32 {
        self.0.load(Ordering::Relaxed)
    }
}

impl FoldCancel {
    /// Record which run the user asked to stop; `0` returns the flag to rest.
    ///
    /// Split out of the command so it can be exercised without a Tauri `State`,
    /// which is the only reason the clearing behaviour has a test at all.
    fn request(&self, run_id: u32) {
        self.0.store(run_id, Ordering::Relaxed);
    }
}

/// Managed cancel state — shared via `Arc` so a fold can carry a reader onto its
/// `spawn_blocking` thread while the command that writes it stays on the main one.
pub type FoldCancelState = Arc<FoldCancel>;

pub fn new_cancel_state() -> FoldCancelState {
    FoldCancelState::default()
}

/// Stop the named fold.
///
/// **Synchronous on purpose**, so Tauri answers it inline instead of routing it
/// through `spawn_blocking` — a queued async command would sit behind the ~40 CP
/// commands already parked on `engine.lock()` for the fold's duration. It is also
/// the reason this command is absent from
/// [`CP_ENGINE_COMMANDS`](oristudio_cp::session::CP_ENGINE_COMMANDS): it maps to
/// no `CpSession` operation and deliberately never takes the lock.
///
/// `store`, not `fetch_max`: the kernel matches the run id exactly, so stopping
/// the visible fold cannot collaterally kill a lower-numbered background one.
#[tauri::command]
pub fn cp_fold_cancel(
    state: State<'_, FoldCancelState>,
    engine: State<'_, CpEngine>,
    session_id: Option<u32>,
    run_id: u32,
) -> Result<(), EngineError> {
    if let Some(id) = session_id {
        engine.task(id)?.cancel.request(run_id);
    } else {
        state.request(run_id);
    }
    Ok(())
}

/// Run engine work off the UI thread: clone the `Arc`, then lock and run the
/// closure on a blocking thread. The main thread stays free while the work runs.
async fn run<T, F>(
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
    f: F,
) -> Result<T, EngineError>
where
    F: FnOnce(&mut CpSession) -> Result<T, EngineError> + Send + 'static,
    T: Send + 'static,
{
    let engine = state.engine(session_id)?;
    run_on(&state, engine, f).await
}

/// Lock `engine` on a blocking thread and run `f` there. An `f` that panics takes
/// that session with it, and the next command gets a new one.
async fn run_on<T, F>(
    state: &CpEngine,
    engine: Arc<Mutex<CpSession>>,
    f: F,
) -> Result<T, EngineError>
where
    F: FnOnce(&mut CpSession) -> Result<T, EngineError> + Send + 'static,
    T: Send + 'static,
{
    let running = Arc::clone(&engine);
    tauri::async_runtime::spawn_blocking(move || {
        let mut session = running
            .lock()
            .map_err(|_| EngineError::new("engine_poisoned", "CP engine state is unavailable"))?;
        f(&mut session)
    })
    .await
    .map_err(|_| {
        state.replace_crashed(&engine);
        EngineError::new("engine_task", "CP engine task did not complete")
    })?
}

/// [`run`] with a cancel binding installed on the blocking thread.
///
/// Every fold command uses this and none uses [`run`] — the test at the bottom of
/// this file enforces that, because a fold left on `run` compiles, passes every
/// check, and silently ignores Stop forever.
///
/// The binding is installed inside the closure, i.e. on the thread that actually
/// folds, and covers the rayon regions the kernel enters from there (its
/// `flat_map_conditions` bridge re-installs it per worker item). A `run_id` of 0
/// binds nothing, which is what an uncancellable background fold passes.
async fn run_cancellable<T, F>(
    state: State<'_, CpEngine>,
    cancel: State<'_, FoldCancelState>,
    run_id: u32,
    session_id: Option<u32>,
    f: F,
) -> Result<T, EngineError>
where
    F: FnOnce(&mut CpSession) -> Result<T, EngineError> + Send + 'static,
    T: Send + 'static,
{
    let engine = state.engine(session_id)?;
    let source: Arc<dyn CancelSource> = match session_id {
        Some(id) => state.task(id)?.cancel,
        None => Arc::clone(cancel.inner()) as Arc<dyn CancelSource>,
    };
    run_on(&state, engine, move |session| {
        let _bound = oristudio_cp::cancel::bind(
            RunId::new(run_id).map(|run_id| CancelHandle::new(source, run_id)),
        );
        f(session)
    })
    .await
}

// --- operation catalog ------------------------------------------------------

#[tauri::command]
pub async fn cp_operation_descriptors(
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<Vec<OperationInfo>, EngineError> {
    run(state, session_id, |session| {
        Ok(session.operation_descriptors())
    })
    .await
}

// --- document loading / construction ----------------------------------------

#[tauri::command]
pub async fn cp_load_cp(
    text: String,
    title: String,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<u32, EngineError> {
    run(state, session_id, move |session| {
        session.load_cp(&text, &title)
    })
    .await
}

#[tauri::command]
pub async fn cp_load_fold(
    text: String,
    title: String,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<u32, EngineError> {
    run(state, session_id, move |session| {
        session.load_fold(&text, &title)
    })
    .await
}

#[tauri::command]
pub async fn cp_load_fold_file(
    text: String,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<u32, EngineError> {
    run(state, session_id, move |session| {
        session.load_fold_file(&text)
    })
    .await
}

#[tauri::command]
pub async fn cp_load_ori(
    text: String,
    accept_unknown_version: bool,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<u32, EngineError> {
    run(state, session_id, move |session| {
        session.load_ori(&text, accept_unknown_version)
    })
    .await
}

#[tauri::command]
pub async fn cp_load_orh(
    text: String,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<u32, EngineError> {
    run(state, session_id, move |session| session.load_orh(&text)).await
}

#[tauri::command]
pub async fn cp_load_document(
    document: CreasePatternDocument,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<u32, EngineError> {
    run(state, session_id, move |session| {
        Ok(session.load_document(document))
    })
    .await
}

// --- document lifecycle / read ----------------------------------------------

#[tauri::command]
pub async fn cp_restore_document(
    handle: u32,
    document: CreasePatternDocument,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<(), EngineError> {
    run(state, session_id, move |session| {
        session.restore_document(handle, document)
    })
    .await
}

#[tauri::command]
pub async fn cp_document_snapshot(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<CreasePatternDocument, EngineError> {
    run(state, session_id, move |session| {
        session.document_snapshot(handle)
    })
    .await
}

/// Returns the compact geometry as a single binary buffer (via `tauri::ipc::Response`,
/// so the frontend receives one `ArrayBuffer`) rather than JSON — this is the hot
/// per-selection/edit render path. The native client decodes it straight into
/// typed arrays. See `CompactGeometry::to_bytes`.
#[tauri::command]
pub async fn cp_document_geometry(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<tauri::ipc::Response, EngineError> {
    let bytes = run(state, session_id, move |session| {
        session
            .document_geometry(handle)?
            .to_bytes()
            .map_err(|error| EngineError::new("geometry_encode", error))
    })
    .await?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Restore a document in place from compact geometry: undo and redo. The
/// geometry is the request's raw body, in [`CompactGeometry::to_bytes`] layout
/// (the client writes it with `encodeCompactGeometryBytes`), so half a million
/// creases cross as one buffer instead of JSON arrays of every coordinate. A raw
/// body carries no arguments, so the handle and the task session, if any, are
/// the `x-handle` and `x-session-id` headers.
#[tauri::command]
pub async fn cp_restore_from_compact(
    request: Request<'_>,
    state: State<'_, CpEngine>,
) -> Result<(), EngineError> {
    let handle = u32_header(&request, "x-handle")?
        .ok_or_else(|| EngineError::new("invalid_input", "request has no x-handle header"))?;
    let session_id = u32_header(&request, "x-session-id")?;
    let geometry = match request.body() {
        InvokeBody::Raw(bytes) => CompactGeometry::from_bytes(bytes)
            .map_err(|error| EngineError::new("invalid_input", error))?,
        InvokeBody::Json(_) => {
            return Err(EngineError::new(
                "invalid_input",
                "expected compact geometry as a binary request body",
            ));
        }
    };
    run(state, session_id, move |session| {
        session.restore_from_compact(handle, &geometry)
    })
    .await
}

/// A request header holding a number, or `None` when the request has none.
fn u32_header(request: &Request<'_>, name: &str) -> Result<Option<u32>, EngineError> {
    let Some(value) = request.headers().get(name) else {
        return Ok(None);
    };
    value
        .to_str()
        .ok()
        .and_then(|text| text.parse().ok())
        .map(Some)
        .ok_or_else(|| EngineError::new("invalid_input", format!("{name} is not a number")))
}

/// The document's sheets as one binary buffer (see `CompactSheetIndex::to_bytes`):
/// a sheet per line for half a million lines is an `ArrayBuffer`, not JSON.
#[tauri::command]
pub async fn cp_sheet_index(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<tauri::ipc::Response, EngineError> {
    let bytes = run(state, session_id, move |session| {
        Ok(session.sheet_index(handle)?.to_bytes())
    })
    .await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn cp_document_summary(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<DocumentSummary, EngineError> {
    run(state, session_id, move |session| {
        session.document_summary(handle)
    })
    .await
}

#[tauri::command]
pub async fn cp_free_document(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<(), EngineError> {
    run(state, session_id, move |session| {
        session.free_document(handle)
    })
    .await
}

// --- editing commands -------------------------------------------------------

#[tauri::command]
pub async fn cp_execute_command(
    handle: u32,
    operation: OperationId,
    payload: CreasePatternCommandPayload,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<CommandResult, EngineError> {
    run(state, session_id, move |session| {
        session.execute_command(handle, operation, payload)
    })
    .await
}

#[tauri::command]
pub async fn cp_preview_command(
    handle: u32,
    operation: OperationId,
    payload: CreasePatternCommandPayload,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<CommandPreview, EngineError> {
    run(state, session_id, move |session| {
        session.preview_command(handle, operation, payload)
    })
    .await
}

#[tauri::command]
pub async fn cp_execute_selection_command(
    handle: u32,
    operation: OperationId,
    payload: CreasePatternCommandPayload,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<SelectionCommandResult, EngineError> {
    run(state, session_id, move |session| {
        session.execute_selection_command(handle, operation, payload)
    })
    .await
}

#[tauri::command]
pub async fn cp_set_selected_lines(
    handle: u32,
    lines: SelectedLines,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<SelectedLines, EngineError> {
    run(state, session_id, move |session| {
        session.set_selected_lines(handle, &lines)
    })
    .await
}

#[tauri::command]
pub async fn cp_insert_line_segments(
    handle: u32,
    segments: Vec<LineSegment>,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<u32, EngineError> {
    run(state, session_id, move |session| {
        session.insert_line_segments(handle, &segments)
    })
    .await
}

#[tauri::command]
pub async fn cp_deselect_all(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<u32, EngineError> {
    run(state, session_id, move |session| {
        session.deselect_all(handle)
    })
    .await
}

#[tauri::command]
pub async fn cp_import_add(
    handle: u32,
    imported_handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<u32, EngineError> {
    run(state, session_id, move |session| {
        session.import_add(handle, imported_handle)
    })
    .await
}

#[tauri::command]
pub async fn cp_replace_line_segments(
    handle: u32,
    line_ids: Vec<usize>,
    segments: Vec<LineSegment>,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<u32, EngineError> {
    run(state, session_id, move |session| {
        session.replace_line_segments(handle, &line_ids, &segments)
    })
    .await
}

// --- export -----------------------------------------------------------------

#[tauri::command]
pub async fn cp_export_cp(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<String, EngineError> {
    run(state, session_id, move |session| session.export_cp(handle)).await
}

#[tauri::command]
pub async fn cp_export_fold(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<String, EngineError> {
    run(state, session_id, move |session| {
        session.export_fold(handle)
    })
    .await
}

/// One sheet's lines (1-based ids) as compact FOLD JSON; see
/// `CpSession::export_fold_lines`.
#[tauri::command]
pub async fn cp_export_fold_lines(
    handle: u32,
    line_ids: Vec<usize>,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<String, EngineError> {
    run(state, session_id, move |session| {
        session.export_fold_lines(handle, &line_ids)
    })
    .await
}

/// `folded_handles` names the 3D folded figures to write as `foldedForm`
/// frames. Empty is the ordinary case and means "the pattern only".
#[tauri::command]
pub async fn cp_export_fold_file(
    handle: u32,
    folded_handles: Vec<u32>,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<String, EngineError> {
    run(state, session_id, move |session| {
        session.export_fold_file(handle, &folded_handles)
    })
    .await
}

#[tauri::command]
pub async fn cp_export_ori(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<String, EngineError> {
    run(state, session_id, move |session| session.export_ori(handle)).await
}

#[tauri::command]
pub async fn cp_export_orh(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<String, EngineError> {
    run(state, session_id, move |session| session.export_orh(handle)).await
}

/// Encode a document as a base64url share payload for a URL fragment.
///
/// Desktop can *produce* a link even though it cannot open one: the frontend
/// runs under `createMemoryRouter`, so there is no URL to read back.
#[tauri::command]
pub async fn cp_export_share(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<String, EngineError> {
    run(state, session_id, move |session| {
        session.export_share(handle)
    })
    .await
}

#[tauri::command]
pub async fn cp_load_share(
    payload: String,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<u32, EngineError> {
    run(state, session_id, move |session| {
        session.load_share(&payload)
    })
    .await
}

#[tauri::command]
pub async fn cp_set_texts(
    handle: u32,
    coords: Vec<f64>,
    texts: Vec<String>,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<(), EngineError> {
    run(state, session_id, move |session| {
        session.set_texts(handle, &coords, texts)
    })
    .await
}

#[tauri::command]
pub async fn cp_place_circles(
    handle: u32,
    source_bounds: Vec<f64>,
    coords: Vec<f64>,
    radii: Vec<f64>,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<(), EngineError> {
    run(state, session_id, move |session| {
        session.place_circles(handle, &source_bounds, &coords, &radii)
    })
    .await
}

// --- folding ----------------------------------------------------------------
//
// Every command that runs a *search* takes a `run_id` and goes through
// [`run_cancellable`]; the duplicate commands below stay on [`run`], because they
// copy an existing figure rather than fold one. A `run_id` of 0 means "not
// cancellable", which is what every caller passed before this parameter existed.

#[tauri::command]
#[allow(clippy::too_many_arguments)] // Flat IPC arguments preserve the existing client contract.
pub async fn cp_folded_figure_fold(
    document_handle: u32,
    starting_face_id: i32,
    order: EstimationOrder,
    model: Option<FoldedFigureModel>,
    run_id: u32,
    state: State<'_, CpEngine>,
    cancel: State<'_, FoldCancelState>,
    session_id: Option<u32>,
) -> Result<FoldedFigureResult, EngineError> {
    run_cancellable(state, cancel, run_id, session_id, move |session| {
        session.folded_figure_fold(
            document_handle,
            starting_face_id,
            order,
            model.unwrap_or_default(),
        )
    })
    .await
}

// A command's parameter list *is* its IPC signature, and the last two are
// injected by Tauri rather than sent by the caller — grouping them into a struct
// to satisfy the lint would change the wire shape the frontend calls with.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn cp_folded_figure_fold_selected(
    document_handle: u32,
    selected_line_ids: Vec<usize>,
    starting_face_id: i32,
    order: EstimationOrder,
    model: Option<FoldedFigureModel>,
    run_id: u32,
    state: State<'_, CpEngine>,
    cancel: State<'_, FoldCancelState>,
    session_id: Option<u32>,
) -> Result<FoldedFigureResult, EngineError> {
    run_cancellable(state, cancel, run_id, session_id, move |session| {
        session.folded_figure_fold_selected(
            document_handle,
            &selected_line_ids,
            starting_face_id,
            order,
            model.unwrap_or_default(),
        )
    })
    .await
}

#[tauri::command]
pub async fn cp_folded_figure_snapshot(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<FoldedFigureSnapshot, EngineError> {
    run(state, session_id, move |session| {
        session.folded_figure_snapshot(handle)
    })
    .await
}

#[tauri::command]
pub async fn cp_folded_figure_render_snapshot(
    handle: u32,
    display_style: Option<DisplayStyle>,
    options: Option<FoldedFigureRenderOptions>,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<Option<FoldedFigureRenderSnapshot>, EngineError> {
    run(state, session_id, move |session| {
        session.folded_figure_render_snapshot(handle, display_style, options.unwrap_or_default())
    })
    .await
}

#[tauri::command]
pub async fn cp_folded_figure_paper_scene(
    handle: u32,
    document_handle: Option<u32>,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<Option<FoldedPaperScene>, EngineError> {
    run(state, session_id, move |session| {
        session.folded_figure_paper_scene(handle, document_handle)
    })
    .await
}

#[tauri::command]
pub async fn cp_folded_figure_set_model(
    handle: u32,
    model: FoldedFigureModel,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<FoldedFigureSnapshot, EngineError> {
    run(state, session_id, move |session| {
        session.folded_figure_set_model(handle, model)
    })
    .await
}

#[tauri::command]
pub async fn cp_folded_figure_duplicate(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<FoldedFigureResult, EngineError> {
    run(state, session_id, move |session| {
        session.folded_figure_duplicate(handle)
    })
    .await
}

#[tauri::command]
pub async fn cp_folded_figure_fold_another(
    handle: u32,
    run_id: u32,
    state: State<'_, CpEngine>,
    cancel: State<'_, FoldCancelState>,
    session_id: Option<u32>,
) -> Result<FoldedFigureSnapshot, EngineError> {
    run_cancellable(state, cancel, run_id, session_id, move |session| {
        session.folded_figure_fold_another(handle)
    })
    .await
}

#[tauri::command]
pub async fn cp_folded_figure_fold_to_case(
    handle: u32,
    objective: u32,
    initial_order: EstimationOrder,
    run_id: u32,
    state: State<'_, CpEngine>,
    cancel: State<'_, FoldCancelState>,
    session_id: Option<u32>,
) -> Result<FoldedFigureBatchResult, EngineError> {
    run_cancellable(state, cancel, run_id, session_id, move |session| {
        session.folded_figure_fold_to_case(handle, objective as usize, initial_order)
    })
    .await
}

// --- layer order (the Layer order dialog's host entries) ---------------------

#[tauri::command]
pub async fn cp_folded_figure_source(
    handle: u32,
    document_handle: Option<u32>,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<FoldSource, EngineError> {
    run(state, session_id, move |session| {
        session.folded_figure_source(handle, document_handle)
    })
    .await
}

/// Builds the fold graph of the selection, never folds it: not a search, so
/// not cancellable.
#[tauri::command]
pub async fn cp_fold_source_of_selection(
    document_handle: u32,
    selected_line_ids: Vec<usize>,
    starting_face_id: i32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<FoldSource, EngineError> {
    run(state, session_id, move |session| {
        session.fold_source_of_selection(document_handle, &selected_line_ids, starting_face_id)
    })
    .await
}

/// Which face folding the selection holds still, under `spot` or the middle
/// of the paper. Builds the fold graph, never folds: not cancellable.
#[tauri::command]
pub async fn cp_starting_face_at(
    document_handle: u32,
    selected_line_ids: Vec<usize>,
    spot: Option<Point>,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<Option<HeldFace>, EngineError> {
    run(state, session_id, move |session| {
        session.starting_face_at(document_handle, &selected_line_ids, spot)
    })
    .await
}

/// `source` held still by the face under `spot`, re-based with its digest.
/// Builds the fold graph, never folds: not cancellable.
#[tauri::command]
pub async fn cp_fold_source_held_at(
    source: FoldSource,
    spot: Option<Point>,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<Option<HeldSource>, EngineError> {
    run(state, session_id, move |session| {
        session.fold_source_held_at(&source, spot)
    })
    .await
}

/// `relations` is the flat `[upper, lower, …]` pair list the browser bridge
/// takes as a `Uint32Array`.
#[tauri::command]
#[allow(clippy::too_many_arguments)] // Flat IPC arguments, as for every fold command.
pub async fn cp_folded_figure_fold_with_order(
    source: FoldSource,
    relations: Vec<u32>,
    model: Option<FoldedFigureModel>,
    run_id: u32,
    state: State<'_, CpEngine>,
    cancel: State<'_, FoldCancelState>,
    session_id: Option<u32>,
) -> Result<FoldWithOrderResult, EngineError> {
    run_cancellable(state, cancel, run_id, session_id, move |session| {
        let relations = relations_from_flat_pairs(&relations)?;
        session.folded_figure_fold_with_order(&source, &relations, model.unwrap_or_default())
    })
    .await
}

#[tauri::command]
pub async fn cp_folded_figure_digest(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<String, EngineError> {
    run(state, session_id, move |session| {
        session.folded_figure_digest(handle)
    })
    .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)] // Flat IPC arguments preserve the existing client contract.
pub async fn cp_folded_figure_fold_3d(
    document_handle: u32,
    selected_line_ids: Vec<usize>,
    starting_face_id: i32,
    model: Option<FoldedFigureModel>,
    run_id: u32,
    state: State<'_, CpEngine>,
    cancel: State<'_, FoldCancelState>,
    session_id: Option<u32>,
) -> Result<Fold3dFoldResult, EngineError> {
    run_cancellable(state, cancel, run_id, session_id, move |session| {
        session.folded_figure_fold_3d(
            document_handle,
            &selected_line_ids,
            starting_face_id,
            model.unwrap_or_default(),
        )
    })
    .await
}

/// [`cp_folded_figure_fold_3d`] with the layer order the creases came with,
/// drawn rather than searched for.
#[tauri::command]
#[allow(clippy::too_many_arguments)] // Flat IPC arguments, as for every fold command.
pub async fn cp_folded_figure_fold_3d_with_order(
    document_handle: u32,
    selected_line_ids: Vec<usize>,
    starting_face_id: i32,
    order: Fold3dGivenOrder,
    model: Option<FoldedFigureModel>,
    run_id: u32,
    state: State<'_, CpEngine>,
    cancel: State<'_, FoldCancelState>,
    session_id: Option<u32>,
) -> Result<Fold3dFoldResult, EngineError> {
    run_cancellable(state, cancel, run_id, session_id, move |session| {
        session.folded_figure_fold_3d_with_order(
            document_handle,
            &selected_line_ids,
            starting_face_id,
            order,
            model.unwrap_or_default(),
        )
    })
    .await
}

#[tauri::command]
pub async fn cp_folded_figure_3d_fold_another(
    handle: u32,
    run_id: u32,
    state: State<'_, CpEngine>,
    cancel: State<'_, FoldCancelState>,
    session_id: Option<u32>,
) -> Result<Fold3dStepResult, EngineError> {
    run_cancellable(state, cancel, run_id, session_id, move |session| {
        session.folded_figure_3d_fold_another(handle)
    })
    .await
}

#[tauri::command]
pub async fn cp_folded_figure_3d_duplicate(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<Fold3dFoldResult, EngineError> {
    run(state, session_id, move |session| {
        session.folded_figure_3d_duplicate(handle)
    })
    .await
}

#[tauri::command]
pub async fn cp_folded_figure_3d_aux_lines(
    handle: u32,
    document_handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<Folded3dAuxLines, EngineError> {
    run(state, session_id, move |session| {
        session.folded_figure_3d_aux_lines(handle, document_handle)
    })
    .await
}

#[tauri::command]
pub async fn cp_free_folded_figure(
    handle: u32,
    state: State<'_, CpEngine>,
    session_id: Option<u32>,
) -> Result<(), EngineError> {
    run(state, session_id, move |session| {
        session.free_folded_figure(handle)
    })
    .await
}

/// The native command names (in shared-manifest order), mirroring the
/// `generate_handler!` registration in `lib.rs`. Each name is `cp_` + the
/// corresponding [`CP_ENGINE_COMMANDS`](oristudio_cp::session::CP_ENGINE_COMMANDS)
/// entry; the parity test asserts they stay in lockstep. Test-only — the real
/// registration is the explicit `generate_handler!` list.
#[cfg(test)]
const NATIVE_CP_COMMAND_NAMES: &[&str] = &[
    "cp_operation_descriptors",
    "cp_load_cp",
    "cp_load_fold",
    "cp_load_fold_file",
    "cp_load_ori",
    "cp_load_orh",
    "cp_load_document",
    "cp_restore_document",
    "cp_document_snapshot",
    "cp_document_geometry",
    "cp_restore_from_compact",
    "cp_document_summary",
    "cp_sheet_index",
    "cp_free_document",
    "cp_execute_command",
    "cp_preview_command",
    "cp_execute_selection_command",
    "cp_set_selected_lines",
    "cp_insert_line_segments",
    "cp_deselect_all",
    "cp_import_add",
    "cp_replace_line_segments",
    "cp_export_cp",
    "cp_export_fold",
    "cp_export_fold_lines",
    "cp_export_fold_file",
    "cp_export_ori",
    "cp_export_orh",
    "cp_export_share",
    "cp_load_share",
    "cp_set_texts",
    "cp_place_circles",
    "cp_folded_figure_fold",
    "cp_folded_figure_fold_selected",
    "cp_folded_figure_snapshot",
    "cp_folded_figure_render_snapshot",
    "cp_folded_figure_paper_scene",
    "cp_folded_figure_set_model",
    "cp_folded_figure_duplicate",
    "cp_folded_figure_fold_another",
    "cp_folded_figure_fold_to_case",
    "cp_folded_figure_source",
    "cp_fold_source_of_selection",
    "cp_starting_face_at",
    "cp_fold_source_held_at",
    "cp_folded_figure_fold_with_order",
    "cp_folded_figure_digest",
    "cp_folded_figure_fold_3d",
    "cp_folded_figure_fold_3d_with_order",
    "cp_folded_figure_3d_fold_another",
    "cp_folded_figure_3d_duplicate",
    "cp_folded_figure_3d_aux_lines",
    "cp_free_folded_figure",
];

/// The eight commands that run a layer-ordering search, or fold with an order
/// given over the same cancellable arrangement, and so must be cancellable.
/// Named here rather than inferred, because [`run_cancellable`] can be written
/// and never called: that compiles, passes every check in the repo, and leaves
/// desktop Stop silently doing nothing forever.
#[cfg(test)]
const CANCELLABLE_FOLD_COMMANDS: &[&str] = &[
    "cp_folded_figure_fold",
    "cp_folded_figure_fold_selected",
    "cp_folded_figure_fold_another",
    "cp_folded_figure_fold_to_case",
    "cp_folded_figure_fold_with_order",
    "cp_folded_figure_fold_3d",
    "cp_folded_figure_fold_3d_with_order",
    "cp_folded_figure_3d_fold_another",
];

#[cfg(test)]
mod tests {
    use super::{
        CANCELLABLE_FOLD_COMMANDS, FoldCancel, MAX_TASK_SESSIONS, NATIVE_CP_COMMAND_NAMES,
        new_cancel_state, new_state, run_on,
    };
    use oristudio_cp::cancel::{CancelSource, RunId};
    use oristudio_cp::session::{CP_ENGINE_COMMANDS, CpSession};
    use std::sync::atomic::Ordering;
    use std::sync::{Arc, Mutex};

    const SQUARE_CP: &str =
        "2 0.0 0.0 1.0 0.0\n2 1.0 0.0 1.0 1.0\n2 1.0 1.0 0.0 1.0\n2 0.0 1.0 0.0 0.0\n";

    /// Parity: every native command is `cp_` + a shared-manifest entry, in the
    /// same order, and nothing is added or dropped on one side only.
    #[test]
    fn native_commands_match_the_shared_manifest() {
        let stripped: Vec<&str> = NATIVE_CP_COMMAND_NAMES
            .iter()
            .map(|name| name.strip_prefix("cp_").expect("cp_ prefix"))
            .collect();
        assert_eq!(
            stripped, CP_ENGINE_COMMANDS,
            "native Tauri command set drifted from oristudio_cp::session::CP_ENGINE_COMMANDS"
        );
    }

    /// `cp_fold_cancel` is the one native CP command deliberately outside the
    /// shared manifest, and this states it so a future reader does not "fix" the
    /// omission. The manifest documents itself as the list of commands that map
    /// to a `CpSession` operation and take the engine mutex; cancel's entire
    /// design point is that it does neither, and it has no wasm twin — the web
    /// transport is an `Atomics.store` into shared memory, not a command.
    #[test]
    fn the_cancel_command_is_deliberately_outside_the_manifest() {
        assert!(
            !CP_ENGINE_COMMANDS.contains(&"fold_cancel"),
            "cp_fold_cancel maps to no CpSession operation and must not enter the manifest"
        );
        assert!(!NATIVE_CP_COMMAND_NAMES.contains(&"cp_fold_cancel"));
    }

    /// Every fold command must reach the engine through `run_cancellable`, never
    /// through `run` — nothing else forces it, and a fold left on `run` ignores
    /// Stop while every check stays green.
    #[test]
    fn every_fold_command_binds_a_cancel_token() {
        let source = include_str!("cp_engine.rs");
        for command in CANCELLABLE_FOLD_COMMANDS {
            let signature = format!("pub async fn {command}(");
            let start = source
                .find(&signature)
                .unwrap_or_else(|| panic!("{command} is not defined in this file"));
            let body = &source[start..];
            let body = &body[..body.find("\n#[tauri::command]").unwrap_or(body.len())];
            assert!(
                body.contains("run_cancellable(state, cancel, run_id,"),
                "{command} does not bind a run id — desktop Stop cannot reach it"
            );
            assert!(
                !body.contains("    run(state"),
                "{command} still calls run(), which holds the engine mutex uncancellably"
            );
        }
    }

    /// The cancel flag is an exact id, never a watermark: a Stop on one run must
    /// leave every other live run alone, including a lower-numbered background
    /// one. `store` is what makes that true; `fetch_max` would not.
    #[test]
    fn the_cancel_state_records_the_exact_run() {
        let state = new_cancel_state();
        assert_eq!(state.cancelled_run(), 0, "nothing is cancelled at rest");

        state.0.store(7, Ordering::Relaxed);
        assert_eq!(state.cancelled_run(), 7);

        // A later Stop replaces the earlier one rather than accumulating.
        state.0.store(3, Ordering::Relaxed);
        assert_eq!(state.cancelled_run(), 3);

        assert_eq!(FoldCancel::default().cancelled_run(), 0);
    }

    /// Run id 0 is how the frontend hands this flag back its "nothing is
    /// cancelled" state, and it must actually be inert.
    ///
    /// This flag lives for the whole Tauri **process**; the run-id counter that
    /// feeds it lives in the webview's JS module state and restarts at 1 on every
    /// reload — and reload is a shipped recovery path (the error boundaries offer
    /// it). Without a clear, a Stop on run 3 followed by a reload leaves the flag
    /// naming 3 while the counter walks back up to it, and the third fold
    /// afterwards is cancelled from birth: no figure, no error, not even the
    /// "Folding stopped" toast, because nothing on the frontend asked for it. The
    /// clear is issued where the counter begins — `installFoldCancellation`, in
    /// the `oristudio-cp` connector — so the two halves share one lifetime.
    #[test]
    fn run_id_zero_returns_the_flag_to_rest() {
        let state = new_cancel_state();
        state.0.store(3, Ordering::Relaxed);
        assert_eq!(state.cancelled_run(), 3);

        state.request(0);
        assert_eq!(
            state.cancelled_run(),
            0,
            "a stale id survived the clear, and would cancel a later fold that reuses it"
        );
        // And a cleared flag cancels nothing: `RunId::new(0)` is `None`, so a
        // fold bound to 0 has no binding at all.
        assert!(RunId::new(0).is_none());
    }

    /// A command that panics ends its session for good: the lock is poisoned. The
    /// next command gets a new one, and one that was already waiting on the old
    /// session must not run on what the page has opened in the new one since.
    #[test]
    fn a_panic_replaces_the_session_for_the_next_command() {
        let state = new_state();
        let before = state.engine(None).unwrap();
        let load = |session: &mut CpSession| session.load_cp(SQUARE_CP, "edit");
        let on = |engine: &Arc<Mutex<CpSession>>| {
            tauri::async_runtime::block_on(run_on(&state, Arc::clone(engine), load))
        };
        let handle = on(&before).expect("the session answers");

        let crashed: Result<(), _> = tauri::async_runtime::block_on(run_on(
            &state,
            Arc::clone(&before),
            |_: &mut CpSession| panic!("the kernel panicked"),
        ));
        assert_eq!(crashed.unwrap_err().code, "engine_task");

        let after = state.engine(None).unwrap();
        assert!(after.lock().unwrap().document_summary(handle).is_err());
        assert_eq!(on(&after).expect("the new session answers"), handle);

        assert_eq!(on(&before).unwrap_err().code, "engine_poisoned");
        assert!(Arc::ptr_eq(&after, &state.engine(None).unwrap()));
    }

    #[test]
    fn task_handles_and_cancellation_are_isolated_from_edit() {
        let state = new_state();
        let task = super::TaskSession {
            engine: std::sync::Arc::new(std::sync::Mutex::new(
                oristudio_cp::session::CpSession::new(),
            )),
            cancel: std::sync::Arc::default(),
        };
        state.tasks.lock().unwrap().insert(1, task.clone());
        let main_handle = state
            .engine(None)
            .unwrap()
            .lock()
            .unwrap()
            .load_cp(SQUARE_CP, "edit")
            .unwrap();
        let task_handle = task
            .engine
            .lock()
            .unwrap()
            .load_cp(SQUARE_CP, "import")
            .unwrap();
        assert_eq!(main_handle, task_handle, "arenas deliberately reuse ids");
        task.cancel.request(7);
        let interactive = new_cancel_state();
        assert_eq!(interactive.cancelled_run(), 0);
        assert_eq!(
            state
                .engine(Some(1))
                .unwrap()
                .lock()
                .unwrap()
                .document_summary(task_handle)
                .unwrap()
                .title
                .as_deref(),
            Some("import")
        );
        state.tasks.lock().unwrap().remove(&1);
        assert!(state.engine(Some(1)).is_err());
        assert_eq!(
            state
                .engine(None)
                .unwrap()
                .lock()
                .unwrap()
                .document_summary(main_handle)
                .unwrap()
                .title
                .as_deref(),
            Some("edit")
        );
    }

    /// A reload mid-import leaves its sessions open; the next page must not
    /// inherit them, or a few reloads leave no room for another import.
    #[test]
    fn a_new_page_ends_the_task_sessions_the_last_one_left_open() {
        let state = new_state();
        for _ in 0..MAX_TASK_SESSIONS {
            state.open_task().unwrap();
        }
        let edit = state
            .engine(None)
            .unwrap()
            .lock()
            .unwrap()
            .load_cp(SQUARE_CP, "edit")
            .unwrap();

        state.end_page_sessions();

        assert!(state.tasks.lock().unwrap().is_empty());
        assert!(state.engine(Some(1)).is_err());
        // Edit's own session is not a task, and keeps its document.
        assert!(
            state
                .engine(None)
                .unwrap()
                .lock()
                .unwrap()
                .document_summary(edit)
                .is_ok()
        );
        assert!(state.open_task().is_ok(), "the next page has room again");
    }

    /// The editor holds one session for as long as it is open, with captures and
    /// imports beside it: eight fit, and closing one makes room for another.
    #[test]
    fn eight_task_sessions_fit_and_a_closed_one_makes_room() {
        let state = new_state();
        let ids: Vec<u32> = (0..8).map(|_| state.open_task().unwrap()).collect();
        let distinct: std::collections::HashSet<_> = ids.iter().collect();
        assert_eq!(distinct.len(), 8);

        assert_eq!(state.open_task().unwrap_err().code, "session_limit");

        state.close_task(ids[0]).unwrap();
        assert!(state.engine(Some(ids[0])).is_err());
        let next = state.open_task().expect("the closed session's place");
        assert!(
            !ids.contains(&next),
            "a closed session's id is never reused"
        );
    }

    /// A command actually round-trips through the managed session state.
    #[test]
    fn load_and_summary_through_state() {
        let state = new_state();
        let handle = {
            let main = state.engine(None).unwrap();
            let mut session = main.lock().unwrap();
            session.load_cp(SQUARE_CP, "square").expect("load cp")
        };
        let summary = state
            .engine(None)
            .unwrap()
            .lock()
            .unwrap()
            .document_summary(handle)
            .expect("summary");
        assert_eq!(summary.line_segments, 4);
        assert_eq!(summary.title.as_deref(), Some("square"));
    }

    /// A selection answers with the selected lines, which the desktop client
    /// reads as JSON: the field names are the contract with
    /// `oristudioCpNativeClient.ts`.
    #[test]
    fn a_selection_serializes_as_the_selected_lines() {
        let state = new_state();
        let main = state.engine(None).unwrap();
        let mut session = main.lock().unwrap();
        let handle = session.load_cp(SQUARE_CP, "square").expect("load cp");
        let outcome = session
            .execute_selection_command(
                handle,
                oristudio_cp::OperationId::CreaseSelect,
                oristudio_cp::CreasePatternCommandPayload {
                    points: vec![
                        oristudio_cp::geometry::Point::new(-1.0, -1.0),
                        oristudio_cp::geometry::Point::new(2.0, 2.0),
                    ],
                    ..Default::default()
                },
            )
            .expect("box select");
        let json = serde_json::to_value(&outcome).expect("serialize");
        assert_eq!(json["result"]["operation"], "CreaseSelect");
        assert_eq!(
            json["before"],
            serde_json::json!({ "ids": [], "values": [] })
        );
        assert_eq!(
            json["after"],
            serde_json::json!({ "ids": [1, 2, 3, 4], "values": [2, 2, 2, 2] })
        );
        let lines: super::SelectedLines =
            serde_json::from_value(serde_json::json!({ "ids": [2], "values": [2] }))
                .expect("deserialize");
        let replaced = session.set_selected_lines(handle, &lines).expect("set");
        assert_eq!(replaced.ids, vec![1, 2, 3, 4]);
    }
}
