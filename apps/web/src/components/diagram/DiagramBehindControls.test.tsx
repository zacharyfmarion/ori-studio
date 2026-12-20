import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  withBehind,
  withBehindLayers,
  withBehindLook,
} from '../../diagram/annotate/annotationModel';
import type {
  DiagramBehindLook,
  KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramBehindControls } from './DiagramBehindControls';

/**
 * A mark's place in the folds (15e), and on a fold arrow how its stretches
 * behind a flap are drawn: the rows found by role and name as a person reads
 * them.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let looks: (DiagramBehindLook | null)[] = [];
let shown: KnownDiagramAnnotation | null = null;

beforeEach(() => {
  looks = [];
  shown = null;
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

/** The section over a mark that changes as its rows change it, as the store would. */
function Harness({ initial }: { initial: KnownDiagramAnnotation }) {
  const [annotation, setAnnotation] = useState(initial);
  const edit = (change: (was: KnownDiagramAnnotation) => KnownDiagramAnnotation) => {
    shown = change(annotation);
    setAnnotation(shown);
  };
  return (
    <DiagramBehindControls
      annotation={annotation}
      editable
      knowsFlaps
      onEnd={(end, behind) =>
        edit((was) =>
          withBehind(was, end, behind ? (was.behind?.from ?? was.behind?.to ?? 1) : null)
        )
      }
      onLayers={(layers) => edit((was) => withBehindLayers(was, layers))}
      onLook={(look) => {
        looks.push(look);
        edit((was) => withBehindLook(was, look));
      }}
    />
  );
}

function show(initial: KnownDiagramAnnotation) {
  shown = initial;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <Harness initial={initial} />
      </TooltipProvider>
    )
  );
}

const group = (name: string) =>
  host!.querySelector<HTMLElement>(`[role="group"][aria-label="${name}"]`);
const option = (groupName: string, label: string) =>
  [...group(groupName)!.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find(
    (button) => button.textContent === label
  )!;
const pressed = (groupName: string) =>
  [...group(groupName)!.querySelectorAll<HTMLButtonElement>('button[aria-pressed="true"]')].map(
    (button) => button.textContent
  );
const press = (groupName: string, label: string) => act(() => option(groupName, label).click());

const arrow = (kind: KnownDiagramAnnotation['kind']): KnownDiagramAnnotation => ({
  id: 'a-1',
  kind,
  from: [0.25, 0.5],
  to: [0.75, 0.5],
  bend: 0.125,
});

describe('the Behind row in the folds', () => {
  it.each(['valley-arrow', 'mountain-arrow', 'fold-unfold-arrow'] as const)(
    'shows on a %s once an end is behind, Dotted to begin with, and goes with the last end',
    (kind) => {
      show(arrow(kind));
      expect(group('Behind')).toBeNull();
      press('Tip', 'Behind');
      expect(pressed('Behind')).toEqual(['Dotted']);
      press('Tail', 'Behind');
      press('Tip', 'In Front');
      expect(group('Behind')).not.toBeNull();
      press('Tail', 'In Front');
      expect(group('Behind')).toBeNull();
    }
  );

  it('writes Hidden onto the arrow and takes it off for Dotted', () => {
    show(withBehind(arrow('valley-arrow'), 'to', 1));
    press('Behind', 'Hidden');
    expect(looks).toEqual(['hidden']);
    expect(shown!.behindLook).toBe('hidden');
    expect(pressed('Behind')).toEqual(['Hidden']);
    press('Behind', 'Dotted');
    expect(looks).toEqual(['hidden', null]);
    expect(Object.hasOwn(shown!, 'behindLook')).toBe(false);
    expect(pressed('Behind')).toEqual(['Dotted']);
  });

  it('drops Hidden with the last end brought back in front', () => {
    show(withBehindLook(withBehind(arrow('mountain-arrow'), 'to', 1), 'hidden'));
    expect(pressed('Behind')).toEqual(['Hidden']);
    press('Tip', 'In Front');
    expect(group('Behind')).toBeNull();
    expect(Object.hasOwn(shown!, 'behindLook')).toBe(false);
    // Behind again, it starts dotted.
    press('Tip', 'Behind');
    expect(pressed('Behind')).toEqual(['Dotted']);
  });

  it('is not on a pleat arrow or a line, whose stretches behind are dotted', () => {
    show(withBehind(arrow('pleat-arrow'), 'from', 1));
    expect(group('Tail')).not.toBeNull();
    expect(group('Behind')).toBeNull();
    act(() => root?.unmount());
    host?.remove();
    show(withBehind({ id: 'l-1', kind: 'valley-line', from: [0.2, 0.5], to: [0.8, 0.5] }, 'to', 1));
    expect(group('End')).not.toBeNull();
    expect(group('Behind')).toBeNull();
  });
});
