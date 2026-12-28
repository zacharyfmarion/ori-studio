import { describe, expect, it } from 'vitest';
import { cpCommandByOperation, type OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import { activeToolInput, type ActiveToolInput } from './activeToolInput';

const NO_INPUT: ActiveToolInput = {
  mode: null,
  stepKinds: [],
  lineCount: 0,
  dualMirror: false,
  converging: false,
  squareBisector: false,
  voronoi: false,
};

const input = (operationId: OristudioCpOperationId, selectedCircles = 0) =>
  activeToolInput(cpCommandByOperation(operationId)!, 'active', selectedCircles);

describe('activeToolInput', () => {
  it('takes nothing without a tool that is ready and in hand', () => {
    const line = cpCommandByOperation('DrawCreaseFree')!;
    expect(input('DrawCreaseFree').mode).toBe('drag-line');
    expect(activeToolInput(undefined, 'active', 0)).toEqual(NO_INPUT);
    expect(activeToolInput(line, 'idle', 0)).toEqual(NO_INPUT);
    expect(activeToolInput({ ...line, uiStatus: 'porting' }, 'active', 0)).toEqual(NO_INPUT);
  });

  it.each([
    ['SelectLasso', { mode: 'drag-path' }],
    ['CreaseSelect', { mode: 'drag-box' }],
    ['VertexMove', { mode: 'drag-vertex' }],
    ['VertexPin', { mode: 'pick-vertex' }],
    ['DrawCreaseAngleRestricted5', { mode: 'angle-drag' }],
    ['Text', { mode: 'text' }],
    ['LengthenCrease', { mode: 'lengthen' }],
    ['SymmetricDraw', { mode: 'sequence', dualMirror: true }],
    ['DrawCreaseAngleRestricted', { mode: 'sequence', converging: true }],
    ['SquareBisector', { mode: 'sequence', squareBisector: true }],
    ['VoronoiCreate', { mode: 'sequence', voronoi: true }],
    ['PerpendicularDraw', { mode: 'sequence', stepKinds: ['point', 'crease'] }],
    ['VertexSolveFoldAngles', { mode: 'line-entity', lineCount: 3 }],
    ['CircleChangeColor', {}],
  ] as const)('tells the canvas how %s is used', (operationId, expected) => {
    expect(input(operationId)).toEqual({ ...NO_INPUT, ...expected });
  });

  it('draws a tangent through a point only from a single circle', () => {
    expect(input('CircleDrawTangentLine', 1)).toEqual({
      ...NO_INPUT,
      mode: 'sequence',
      stepKinds: ['point'],
    });
    expect(input('CircleDrawTangentLine', 0)).toEqual(NO_INPUT);
    expect(input('CircleDrawTangentLine', 2)).toEqual(NO_INPUT);
  });
});
