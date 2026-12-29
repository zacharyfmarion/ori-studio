import type {
  FoldVideoScope,
  FoldVideoSettings,
  FoldVideoSource,
} from '../fold/video/foldVideoSettings';
import {
  ANALYTICS_EVENTS,
  bucketCount,
  COUNT_BUCKETS,
  FOLD_VIDEO_ENCODE_MS_BUCKETS,
  type DiagramStyleChoiceName,
  type PaperExportLastSave,
} from './events';
import { track } from './runtime';

/** A saved video, as its window knows it. Its `pattern`: whether crease patterns show, not only whether they were asked for. */
export interface FoldVideoExportedEvent extends FoldVideoSettings {
  scope: FoldVideoScope;
  style: DiagramStyleChoiceName;
  /** Whether that is not the style the sequence or the diagram is kept in. */
  styleChanged: boolean;
  /** Whether the model was turned from the angle the window opens at. */
  turned: boolean;
  /** Whether any step it plays cuts to its result. */
  cuts: boolean;
  /** Of each step from or to a picture drawn from a crease pattern, whether it was made out how its paper gets there. */
  recognised: readonly boolean[];
  steps: number;
  /** How long the file took to make, not to save. */
  encodeMs: number;
}

/**
 * A Fold sequence or a diagram was saved as a video: its choices as enums, its
 * counts bucketed. Of a custom size, a custom speed and a color, only that it is
 * one; of a saved paper style, never its name.
 */
export function trackFoldVideoExported(
  workspace: FoldVideoSource,
  video: FoldVideoExportedEvent
): void {
  track(ANALYTICS_EVENTS.foldVideoExported, {
    workspace,
    scope: video.scope,
    size: video.size,
    resolution: video.size === 'custom' ? 'custom' : video.resolution,
    speed: video.speed,
    captions: video.captions ? 'on' : 'off',
    style: video.style,
    style_changed: video.styleChanged ? 'yes' : 'no',
    background: video.background === '#ffffff' ? 'white' : 'other',
    diagrams: video.diagrams ? 'on' : 'off',
    pattern: video.pattern ? 'on' : 'off',
    turned: video.turned ? 'yes' : 'no',
    cuts: video.cuts ? 'some' : 'none',
    recognised: recognisedOf(video.recognised),
    step_count_bucket: bucketCount(video.steps, COUNT_BUCKETS),
    encode_ms_bucket: bucketCount(video.encodeMs, FOLD_VIDEO_ENCODE_MS_BUCKETS),
  });
}

function recognisedOf(steps: readonly boolean[]): 'no_patterns' | 'none' | 'some' | 'all' {
  if (steps.length === 0) return 'no_patterns';
  if (steps.every(Boolean)) return 'all';
  return steps.some(Boolean) ? 'some' : 'none';
}

/** The video's window was closed without a file: on which steps, and how the last press of Export went. */
export function trackFoldVideoExportDismissed(
  workspace: FoldVideoSource,
  scope: FoldVideoScope,
  lastSave: PaperExportLastSave
): void {
  track(ANALYTICS_EVENTS.foldVideoExportDismissed, { workspace, scope, last_save: lastSave });
}

/** What the video's window was doing: reading the motion, drawing the steps' diagrams or the preview, making the file, saving it. */
export type FoldVideoStage = 'read' | 'diagrams' | 'draw' | 'encode' | 'save';

/** Something in the video's window failed: at which stage, never the message. */
export function trackFoldVideoExportFailed(
  workspace: FoldVideoSource,
  stage: FoldVideoStage
): void {
  track(ANALYTICS_EVENTS.foldVideoExportFailed, { workspace, stage });
}
