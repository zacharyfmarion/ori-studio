import { describe, expect, it } from 'vitest';
import type { OristudioCpCommandPayload } from '../../engine/oristudioCpTypes';
import {
  cpCommandByOperation,
  ORISTUDIO_CP_COMMANDS,
  type OristudioCpOperationId,
} from '../../lib/oristudioCpCommands';
import {
  DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS,
  type OristudioCpToolOptions,
} from '../../lib/oristudioCpToolSettings';
import { cpCommandPayloadDefaults } from './commandPayload';

const SNAPPING = { grid: 'Full', vertices: true } as const;

function payload(
  operationId: OristudioCpOperationId,
  {
    creaseAngle = 180,
    options,
  }: { creaseAngle?: number; options?: Partial<OristudioCpToolOptions> } = {}
): OristudioCpCommandPayload {
  return cpCommandPayloadDefaults(
    cpCommandByOperation(operationId)!,
    50,
    'Blue2',
    3.25,
    { ...DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS, ...options },
    SNAPPING,
    creaseAngle
  );
}

/** Every command that sends `field`, with any of the options that can add one set. */
function sentWith(field: keyof OristudioCpCommandPayload): OristudioCpOperationId[] {
  return ORISTUDIO_CP_COMMANDS.map(({ operationId }) => operationId)
    .filter((id) => field in payload(id, { creaseAngle: 90, options: { candidateIndex: 1 } }))
    .sort();
}

describe('cpCommandPayloadDefaults', () => {
  it('draws in the active line type and crease angle, and leaves out a full fold', () => {
    expect(payload('DrawCreaseFree', { creaseAngle: 90 })).toEqual({
      selection_distance: 3.25,
      line_color: 'Blue2',
      active_fold_magnitude_degrees: 90,
    });
    expect(payload('DrawCreaseFree')).not.toHaveProperty('active_fold_magnitude_degrees');
  });

  it('gives a base its line type but never an angle, since it folds flat', () => {
    expect(payload('DrawBirdBase', { creaseAngle: 90 })).toEqual({
      selection_distance: 3.25,
      line_color: 'Blue2',
    });
  });

  it('draws a square in Edge until its own option says the active line type', () => {
    expect(payload('SquareGenerate').line_color).toBe('Black0');
    expect(payload('SquareGenerate', { options: { squareLineType: 'active' } }).line_color).toBe(
      'Blue2'
    );
  });

  it('sends the reach with every command that takes something from the canvas', () => {
    expect(payload('CreaseMakeMountain')).toEqual({});
    expect(payload('SelectLasso').selection_distance).toBe(3.25);
    // The loop is closed in the kernel, whose own reach no hand-drawn path would meet.
    expect(payload('FlatFoldableCheck').boundary_close_distance).toBe(3.25);
  });

  it('sends a chosen candidate only once there is one', () => {
    expect(payload('Axiom5')).not.toHaveProperty('candidate_index');
    expect(payload('Axiom5', { options: { candidateIndex: 0 } }).candidate_index).toBe(0);
  });

  it('works the ratio out from what was typed', () => {
    expect(payload('LineSegmentRatioSet')).toMatchObject({ ratio_s: 1, ratio_t: Math.SQRT2 });
  });

  it.each([
    ['snap_candidates', ['DrawCreaseAngleRestricted5']],
    ['boundary_close_distance', ['FlatFoldableCheck']],
    [
      'grid_width',
      ['FishBoneDraw', 'FoldableLineDraw', 'FoldableLineInput', 'VertexMakeAngularlyFlatFoldable'],
    ],
    [
      'stop_on_auxiliary',
      ['FoldableLineDraw', 'VertexAddCreaseAdjustFold', 'VertexMakeAngularlyFlatFoldable'],
    ],
    [
      'angle_system_divider',
      [
        'AngleSystem',
        'DrawCreaseAngleRestricted',
        'DrawCreaseAngleRestricted3',
        'DrawCreaseAngleRestricted5',
      ],
    ],
    ['division_count', ['LineSegmentDivision']],
    ['ratio_s', ['LineSegmentRatioSet']],
    ['polygon_corners', ['PolygonSetNoCorners']],
    ['width', ['ParallelDrawWidth']],
    ['custom_circle_color', ['CircleChangeColor']],
    ['custom_line_type', ['DeleteLineTypeSelect', 'LineSegmentDelete']],
    ['custom_from_line_type', ['ReplaceLineTypeSelect']],
    ['fix_precision', ['FixInaccurate']],
  ] as const)('sends %s with these commands and no others', (field, operations) => {
    expect(sentWith(field)).toEqual(operations);
  });
});
