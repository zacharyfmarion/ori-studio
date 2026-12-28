import { act, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import {
  publishOpenLinkedPose,
  publishSimulatedOrderSwitch,
  useOpenLinkedPose,
  useSimulatedOrderSwitch,
  type SimulatedOrderSwitch,
} from './openLinkedPose';
import type { DiagramLinkedPose } from './useDiagramLinkedPose';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pose = (): DiagramLinkedPose => ({
  actions: [],
  toolbar: [],
  layerOrder: null,
  layerOrderEdit: null,
  editLayerOrder: async () => false,
  spatial: null,
  connected: null,
  connectedPreparing: false,
  connectedSpread: null,
  setPresentation: async () => {},
  onReveal: () => {},
  onCamera: () => {},
  registerLiveView: () => () => {},
  turn: null,
  showAs: async () => true,
  setSide: async () => true,
  setFlipCreases: async () => true,
  simulate: async () => {},
  wantsSave: () => false,
  spread: null,
  preview: null,
});

afterEach(() => publishOpenLinkedPose(null, null));

describe('the open step’s linked Pose', () => {
  it('reaches a surface asking for that step, and no other, until it is let go', () => {
    const seen: (DiagramLinkedPose | null)[] = [];
    function Probe({ stepId }: { stepId: string }) {
      seen.push(useOpenLinkedPose(stepId));
      return null;
    }
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(<Probe stepId="step-a" />));
    const open = pose();
    act(() => publishOpenLinkedPose('step-a', open));
    expect(seen.at(-1)).toBe(open);
    act(() => root.render(<Probe stepId="step-b" />));
    expect(seen.at(-1)).toBeNull();
    act(() => root.render(<Probe stepId="step-a" />));
    act(() => publishOpenLinkedPose(null, null));
    expect(seen.at(-1)).toBeNull();
    act(() => root.unmount());
  });
});

describe('the Folded layer order switch of the open simulated view', () => {
  it('reaches the step it is of alone, and outlives the one it took the place of', () => {
    let seen: SimulatedOrderSwitch | null = null;
    function Probe({ stepId }: { stepId: string }) {
      const control = useSimulatedOrderSwitch(stepId);
      useLayoutEffect(() => {
        seen = control;
      });
      return null;
    }
    const root = createRoot(document.createElement('div'));
    act(() => root.render(<Probe stepId="step-a" />));
    expect(seen).toBeNull();
    const control = (on: boolean): SimulatedOrderSwitch => ({ on, why: null, set: () => {} });
    const [off, on] = [control(false), control(true)];
    let release = () => {};
    act(() => void (release = publishSimulatedOrderSwitch('step-a', off)));
    expect(seen).toBe(off);
    let releaseNext = () => {};
    act(() => void (releaseNext = publishSimulatedOrderSwitch('step-a', on)));
    act(() => release());
    expect(seen).toBe(on);
    act(() => root.render(<Probe stepId="step-b" />));
    expect(seen).toBeNull();
    act(() => root.render(<Probe stepId="step-a" />));
    act(() => releaseNext());
    expect(seen).toBeNull();
    act(() => root.unmount());
  });
});
