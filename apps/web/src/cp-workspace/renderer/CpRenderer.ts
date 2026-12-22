import type { CpImage } from '../images/cpImage';
import type { CpSuppressionRegion } from '../annotations/suppressionRegion';
import type {
  FillGeometry,
  FoldedGeometry,
  InstanceRun,
  MarkerGeometry,
  PointGeometry,
  Rgba,
  StrokeGeometry,
  ViewTransform,
  Viewport,
  WedgeGeometry,
} from './types';

/**
 * Backend-agnostic seam for the crease-pattern edit surface. A concrete
 * implementation (currently {@link ./reglRenderer}) owns a GPU context and
 * knows nothing about React; the mounting component drives its lifecycle.
 *
 * Scene geometry is uploaded through the per-channel setters below and redrawn
 * cheaply each frame with a fresh camera via {@link CpRenderer.render}.
 */
export interface CpRenderer {
  /** Notify the renderer of a new drawing-buffer size (device pixels). */
  resize(viewport: Viewport): void;
  /**
   * Replace the crease-stroke buffer, leaving points and folded figures
   * untouched. Used to redraw the selected lines shifted during a move-drag
   * without re-uploading the rest of the scene each frame.
   */
  setStrokes(strokes: StrokeGeometry): void;
  /**
   * Replace only the point buffer (crease points, derived vertices, circles).
   * Used alongside {@link setStrokes} during a move-drag so the derived vertices
   * of the moved lines follow them without a full scene re-upload.
   */
  setPoints(points: PointGeometry): void;
  /**
   * Show `strokes` again after only the instances in `runs` changed: what a
   * move preview or a highlight does to the buffers it built, on each pointer
   * move. Uploads just those runs when `strokes` is the geometry last shown, and
   * all of it, as {@link setStrokes} does, when it is not.
   */
  updateStrokes(strokes: StrokeGeometry, runs: readonly InstanceRun[]): void;
  /** {@link updateStrokes} for the point buffer. */
  updatePoints(points: PointGeometry, runs: readonly InstanceRun[]): void;
  /**
   * Replace only the folded-figure buffers (fills + edge strokes), leaving creases
   * and points untouched. Used to preview a folded form being scaled during a
   * drag-to-scale gesture without a full scene re-upload each frame.
   */
  setFolded(folded: FoldedGeometry): void;
  /** Upload (or clear) the view-dependent grid geometry, drawn behind the scene. */
  setGrid(strokes: StrokeGeometry | null): void;
  /**
   * Set the reference-image layer (superset feature). Drawn above the grid and
   * below the creases. Textures are decoded from each image's `src` data URL and
   * cached by `src`, so transform-only changes never re-upload; the renderer
   * evicts textures no longer referenced. Loading is async — when a texture
   * finishes, the renderer invokes the `onAsyncLoad` callback supplied at
   * construction so the host can redraw.
   */
  setImages(images: readonly CpImage[]): void;
  /**
   * Set the check-suppression region layer (superset feature). Drawn between the
   * grid and the reference images, so a region reads as backdrop to both the
   * creases it quiets and any image being traced over — the whole reason it is a
   * GPU layer at all, since every DOM overlay sits above the canvas.
   *
   * Style is not per-region and is not passed here: the renderer resolves the
   * wash and border colours from the canvas's own theme custom properties as it
   * draws, so a theme switch needs no re-upload and no call-site wiring. Only
   * placement and per-region `opacity` come from this list.
   *
   * Cheap to call: no textures, no buffers, one draw per region. `hidden` is not
   * honoured because {@link CpSuppressionRegion} forbids it — a suppressor you
   * cannot see is the one state that design rules out.
   */
  setRegions(regions: readonly CpSuppressionRegion[]): void;
  /**
   * The paper itself, in model coordinates, drawn before anything else.
   *
   * The clear colour is the *ground* the sheet sits on; this is the sheet. The
   * two are different the moment the paper has a colour of its own — an origami
   * diagram draws the two faces differently (white side, colour side), and
   * tinting the whole canvas to say "you are looking at the back" claims the
   * table turned over as well. `null` clears it, which is the common case:
   * a sheet the same colour as its ground needs no quad.
   */
  setSheetFill(fill: FillGeometry | null): void;
  /**
   * Marks on the sheet, drawn over {@link setSheetFill} and under everything
   * else, the creases included: a tint that moves with the pointer while the
   * sheet's own fill stays put, so a hover re-uploads only its own few faces
   * and never veils a crease. `null` clears it.
   */
  setSheetMarks(fills: FillGeometry | null): void;
  /**
   * Imported `.fold` folded-form frames (fills + strokes in SVG user coordinates),
   * placed reference figures drawn with the folded figures. `null` clears them.
   */
  setImportedForms(folded: FoldedGeometry | null): void;
  /**
   * Upload (or clear, with `null`) additive preview strokes drawn on top of the
   * scene — a tool's in-progress candidate crease. Model coords + the frame's
   * stroke width, like the committed creases.
   */
  setPreview(strokes: StrokeGeometry | null): void;
  /**
   * Upload (or clear, with `null`) overlay point markers drawn on top of
   * everything — cursor decorations such as the snap-target indicator.
   */
  setOverlayPoints(points: PointGeometry | null): void;
  /**
   * Diagnostic overlays (CAMV / check-fix), drawn above the crease pattern in model
   * coordinates. Fills = sector wedges + frame region; markers = the fixed-size
   * shape markers. There is deliberately no per-crease channel: a diagnostic that
   * recoloured a crease was read as changing its *type*, since that is what colour
   * on a crease means everywhere else in this app.
   */
  setDiagnosticFills(fills: FillGeometry | null): void;
  setDiagnosticMarkers(markers: MarkerGeometry | null): void;
  /**
   * Big-little-big sector wedges (screen-scaled fills at a vertex), drawn under
   * the shape markers. `null` clears them.
   */
  setDiagnosticWedges(wedges: WedgeGeometry | null): void;
  /**
   * The Oriedita operation-frame outline (a dashed, screen-constant-width closed
   * loop in model coordinates), drawn above the crease pattern. `null` clears it.
   */
  setOverlayFrame(strokes: StrokeGeometry | null): void;
  /** Draw a single frame. Safe to call repeatedly. */
  render(frame: CpRenderFrame): void;
  /** Release all GPU resources. The renderer must not be used afterwards. */
  dispose(): void;
}

/** Everything needed to draw one frame (geometry comes from the setters above). */
export interface CpRenderFrame {
  /** Background colour the surface is cleared to before drawing. */
  clearColor: Rgba;
  /** Model → device-pixel transform for this frame. */
  view: ViewTransform;
  /** SVG user → device-pixel transform (for folded figures). */
  userView: ViewTransform;
  /** Crease stroke width in device pixels (constant screen size, zoom-independent). */
  strokeWidthPx: number;
  /**
   * Width unit for the folded channel's strokes, in device pixels; a segment
   * draws at this times its own `widthMul`. The crease-pattern canvas passes
   * device px per pt and gives each figure's segments its edge pen's width in
   * pt as the multiplier (`cpFoldedToScene`); a surface that draws creases on
   * a moving flap passes its crease width with multipliers of 1, so a crease
   * is the same weight on the flap as beside it (`ReferencesCpView`). Defaults
   * to one CSS pixel.
   */
  foldedStrokeWidthPx?: number;
  /** SVG user unit → device px (scales circle radii with zoom). */
  userScalePx: number;
  /**
   * CSS px → device px for diagnostic markers and cursor decorations. Shrinks
   * only partially as the view zooms out, so affordances stay readable.
   */
  markerScalePx: number;
  /**
   * CSS px → device px for crease points and vertices. Shrinks in lockstep with
   * the pattern, so a vertex stays the same fraction of the crease pattern at
   * every zoom instead of growing relative to it on a zoomed-out view.
   */
  pointScalePx: number;
  /** Outline width in device px for circle rings and cursor decorations. */
  constantOutlinePx: number;
  /** Diagnostic-marker outline width in device px; rides {@link markerScalePx}. */
  markerOutlinePx: number;
  /** Crease point/vertex outline width in device px; rides {@link pointScalePx}. */
  pointOutlinePx: number;
  /**
   * Opacity of the crease point/vertex layer, 0–1. Driven by the camera's zoom
   * ratio (not by any pixel size) so the layer fades out at the same point on
   * every display density.
   */
  pointOpacity: number;
}
