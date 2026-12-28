import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLayoutStore } from '../store/layoutStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { stepById } from './document/diagramDocument';
import { resetDiagramPaneRevealForTests, useDiagramPaneReveal } from './useDiagramPaneReveal';
import { useZoomControls } from './zoom/useZoomControls';
import { ZOOM_FRAME_ID } from './zoom/zoomModel';

/** Runs after the gesture at once, or, while `held` is a list, once the test lets the gesture end. */
const gesture = vi.hoisted(() => ({ held: null as (() => void)[] | null }));
vi.mock('../lib/pointerGesture', () => ({
  runAfterPointerGesture: (run: () => void) => (gesture.held ? gesture.held.push(run) : run()),
}));
const pointer = vi.hoisted(() => ({ coarse: false }));
vi.mock('../platform/pointerSurface', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform/pointerSurface')>()),
  isCoarsePointerSurface: () => pointer.coarse,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * A dock with the Step, Page and Layers tabs in one group; `shown` is the one
 * on top. A tab put on top — by a reveal, or by the user's press — is the
 * group's change, which it tells its listeners of, as dockview does.
 */
let shown = 'diagram-step';
const listeners = new Set<() => void>();
const group = {
  get activePanel() {
    return { id: shown };
  },
  api: {
    onDidActivePanelChange: (listener: () => void) => {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
  },
};
function show(id: string) {
  if (shown === id) return;
  shown = id;
  for (const listener of [...listeners]) listener();
}
const activatePanel = vi.fn(show);
const panels = Object.fromEntries(
  ['diagram-step', 'diagram-page', 'diagram-layers'].map((id) => [
    id,
    {
      id,
      group,
      api: {
        get isVisible() {
          return shown === id;
        },
      },
    },
  ])
);

function Probe() {
  useDiagramPaneReveal();
  return null;
}

/** The frame's Pick on step `stepId`, bound as Annotate's Step pane and Layers' frame row bind it. */
function FramePick({ stepId }: { stepId: string }) {
  const step = useWorkspaceStore((state) => stepById(state.diagram!, stepId)!);
  const { pick } = useZoomControls(step, { kind: 'frame' });
  return <button type="button" data-frame-pick="" onClick={pick} />;
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  gesture.held = null;
  shown = 'diagram-step';
  listeners.clear();
  activatePanel.mockClear();
  pointer.coarse = false;
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  useLayoutStore.setState({
    activatePanel,
    dockviewApi: { getPanel: (id: string) => panels[id] } as never,
  });
  host = document.createElement('div');
  root = createRoot(host);
  act(() => root.render(<Probe />));
});
afterEach(() => {
  act(() => root.unmount());
  resetDiagramPaneRevealForTests();
});

const state = () => useWorkspaceStore.getState();

/** A step with a picture and two marks, open in Annotate. */
function annotating() {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" viewBox="0 0 40 30"/>';
  act(() => {
    state().addDiagramPictures([
      { id: 'asset-1', kind: 'svg', svg, widthPx: 40, heightPx: 30, bytes: svg.length },
    ]);
  });
  const stepId = state().diagramSelectedStepId!;
  act(() => {
    state().editDiagramAnnotations(stepId, 'Add annotation', () => [
      { id: 'a-1', kind: 'valley-arrow', from: [0.1, 0.2], to: [0.5, 0.2], bend: 0.1 },
      { id: 'a-2', kind: 'circle', from: [0.5, 0.5], to: [0.5, 0.5] },
    ]);
    state().openDiagramStep(stepId, 'annotate');
  });
  activatePanel.mockClear();
  return stepId;
}

/** Step `stepId` enlarged, its frame drawn, and nothing selected on it. */
function enlarged(stepId: string) {
  act(() =>
    useWorkspaceStore.setState({
      diagram: {
        ...state().diagram!,
        steps: state().diagram!.steps.map((entry) =>
          entry.id === stepId && !('kind' in entry)
            ? {
                ...entry,
                zoom: {
                  from: 'area',
                  shape: 'circle' as const,
                  frame: { centre: [0.5, 0.4] as [number, number], radius: 0.2 },
                },
              }
            : entry
        ),
      },
    })
  );
  act(() => state().selectDiagramAnnotation(null));
  return stepId;
}

/** A press on the frame's Pick: a click, whose deferred work runs once the pointer is up, or a key, which defers nothing here. */
function pressPick(by: 'click' | 'key') {
  const press = () =>
    act(() => host.querySelector<HTMLButtonElement>('[data-frame-pick]')!.click());
  if (by === 'key') {
    press();
    return;
  }
  gesture.held = [];
  press();
  const deferred = gesture.held;
  gesture.held = null;
  act(() => deferred.forEach((run) => run()));
}

describe('useDiagramPaneReveal', () => {
  it('brings Page forward on switching to Pages, and Step back on switching to Steps', () => {
    act(() => state().setDiagramView('pages'));
    expect(shown).toBe('diagram-page');
    act(() => state().setDiagramView('steps'));
    expect(shown).toBe('diagram-step');
  });

  it('brings Step forward when a different step is selected, and leaves the user’s tab otherwise', () => {
    const [first, second] = [state().addDiagramStep()!, state().addDiagramStep()!];
    act(() => state().selectDiagramStep(null));
    shown = 'diagram-page';
    act(() => state().setDiagramStepText(first, 'An edit is not a selection.'));
    expect(shown).toBe('diagram-page');
    act(() => state().selectDiagramStep(second));
    expect(shown).toBe('diagram-step');
    // Deselecting brings nothing forward.
    shown = 'diagram-page';
    act(() => state().selectDiagramStep(null));
    expect(shown).toBe('diagram-page');
  });

  it('never brings a tab forward on touch, where the panes are a drawer', () => {
    pointer.coarse = true;
    act(() => state().setDiagramView('pages'));
    annotating();
    act(() => state().selectDiagramAnnotation('a-1'));
    expect(activatePanel).not.toHaveBeenCalled();
  });

  describe('Layers', () => {
    it('comes forward when a mark is selected, stays for the next, and gives Step back when it is let go', () => {
      annotating();
      act(() => state().selectDiagramAnnotation('a-1'));
      expect(shown).toBe('diagram-layers');
      act(() => state().selectDiagramAnnotation('a-2'));
      expect(shown).toBe('diagram-layers');
      expect(activatePanel).toHaveBeenCalledTimes(1);
      act(() => state().selectDiagramAnnotation(null));
      expect(shown).toBe('diagram-step');
    });

    it('gives back whichever tab it covered: Page, from where the reader was', () => {
      annotating();
      show('diagram-page');
      act(() => state().selectDiagramAnnotation('a-1'));
      expect(shown).toBe('diagram-layers');
      act(() => state().selectDiagramAnnotation(null));
      expect(shown).toBe('diagram-page');
    });

    it('leaves a tab the user chose: Layers picked by hand stays when the mark is let go', () => {
      annotating();
      show('diagram-layers');
      act(() => state().selectDiagramAnnotation('a-1'));
      act(() => state().selectDiagramAnnotation(null));
      expect(shown).toBe('diagram-layers');
      expect(activatePanel).not.toHaveBeenCalled();
    });

    it('leaves a tab the user changed to while a mark was selected', () => {
      annotating();
      act(() => state().selectDiagramAnnotation('a-1'));
      expect(shown).toBe('diagram-layers');
      show('diagram-page');
      act(() => state().selectDiagramAnnotation(null));
      expect(shown).toBe('diagram-page');
    });

    describe('stays in front of the rest once what was selected went from there (multi-select D5)', () => {
      const plain = { toggle: false, range: false };
      const selectBoth = () => {
        annotating();
        act(() => state().selectDiagramAnnotations(['a-1', 'a-2']));
        expect(shown).toBe('diagram-layers');
      };
      const remove = (...ids: string[]) =>
        act(() => {
          state().editDiagramAnnotations(state().diagramSelectedStepId!, 'Delete', (marks) =>
            marks.filter(({ id }) => !ids.includes(id))
          );
        });

      it('deleted: one mark, or several at once, whatever is left', () => {
        annotating();
        act(() => state().selectDiagramAnnotation('a-1'));
        remove('a-1');
        expect(state().diagramSelectedAnnotationId).toBeNull();
        expect(shown).toBe('diagram-layers');
        // The next one selected and deleted there: still in front.
        act(() => state().selectDiagramAnnotation('a-2'));
        remove('a-2');
        expect(shown).toBe('diagram-layers');
      });

      it('let go by a press on its own row in the list', () => {
        annotating();
        act(() => state().pressDiagramLayer('a-1', plain));
        expect(shown).toBe('diagram-layers');
        act(() => state().pressDiagramLayer('a-1', plain));
        expect(state().diagramSelectedAnnotationId).toBeNull();
        expect(shown).toBe('diagram-layers');
      });

      it('and gives the tab back once the canvas is pressed, Escape lets go, or the step is left', () => {
        selectBoth();
        remove('a-1', 'a-2');
        expect(shown).toBe('diagram-layers');
        // A press on empty canvas, and Escape: nothing selected, said again.
        act(() => state().selectDiagramAnnotation(null));
        expect(shown).toBe('diagram-step');

        selectBothAgain();
        remove('a-1', 'a-2');
        act(() => state().closeDiagramStep());
        expect(shown).toBe('diagram-step');
      });

      it('but not for a tab the user changed to since', () => {
        selectBoth();
        remove('a-1', 'a-2');
        show('diagram-page');
        act(() => state().selectDiagramAnnotation(null));
        expect(shown).toBe('diagram-page');
      });

      it('nor when the canvas lets several go, which gives the tab back as one does', () => {
        selectBoth();
        act(() => state().selectDiagramAnnotation(null));
        expect(shown).toBe('diagram-step');
      });

      it('nor when an undo takes the mark back that was selected', () => {
        useWorkspaceStore.setState({ activePanelId: 'diagram' });
        const stepId = annotating();
        act(() => {
          state().editDiagramAnnotations(
            stepId,
            'Add annotation',
            (marks) => [...marks, { id: 'a-3', kind: 'star', from: [0.3, 0.3], to: [0.3, 0.3] }],
            { select: 'a-3' }
          );
        });
        expect(shown).toBe('diagram-layers');
        act(() => void state().undo());
        expect(state().diagramSelectedAnnotationId).toBeNull();
        expect(shown).toBe('diagram-step');
      });

      function selectBothAgain() {
        act(() => {
          state().editDiagramAnnotations(state().diagramSelectedStepId!, 'Add', () => [
            { id: 'a-1', kind: 'star', from: [0.1, 0.2], to: [0.1, 0.2] },
            { id: 'a-2', kind: 'circle', from: [0.5, 0.5], to: [0.5, 0.5] },
          ]);
          state().selectDiagramAnnotations(['a-1', 'a-2']);
        });
        expect(shown).toBe('diagram-layers');
      }
    });

    it('comes forward for an enlarged step’s frame, a layer of its step though no mark (Revision 2)', () => {
      enlarged(annotating());
      show('diagram-step');
      act(() => state().selectDiagramAnnotation('zoom-frame'));
      expect(state().diagramSelectedAnnotationId).toBe('zoom-frame');
      expect(shown).toBe('diagram-layers');
      act(() => state().selectDiagramAnnotation(null));
      expect(shown).toBe('diagram-step');
    });

    it('stays forward when one gesture selects another step and a mark on it: a Go to verb in Layers (Revision 2)', () => {
      const stepId = annotating();
      const other = state().addDiagramStep()!;
      act(() => state().openDiagramStep(other, 'annotate'));
      act(() => state().selectDiagramAnnotation(null));
      show('diagram-layers');
      // One press: the step, then the mark on it, and the gesture's deferred work after both.
      gesture.held = [];
      act(() => {
        state().selectDiagramStep(stepId);
        state().selectDiagramAnnotation('a-1');
      });
      const deferred = gesture.held;
      gesture.held = null;
      act(() => deferred.forEach((run) => run()));
      expect(state().diagramSelectedAnnotationId).toBe('a-1');
      expect(shown).toBe('diagram-layers');
    });

    it.each(['click', 'key'] as const)(
      'stays back for the frame the Step pane’s Pick selects, by %s: the pick is the canvas’s, and the Step pane keeps its Pick (review of #436)',
      (by) => {
        const stepId = enlarged(annotating());
        act(() =>
          root.render(
            <>
              <Probe />
              <FramePick stepId={stepId} />
            </>
          )
        );
        show('diagram-step');
        activatePanel.mockClear();
        pressPick(by);
        expect(state().diagramAnchorPick).toEqual({ stepId, target: ZOOM_FRAME_ID });
        expect(state().diagramSelectedAnnotationId).toBe(ZOOM_FRAME_ID);
        expect(shown).toBe('diagram-step');
        // The pick put down (Escape, or a face picked), then the frame let go: the Step pane all through.
        act(() => state().setDiagramAnchorPick(null));
        act(() => state().selectDiagramAnnotation(null));
        expect(shown).toBe('diagram-step');
        expect(activatePanel).not.toHaveBeenCalled();
      }
    );

    it('gives Step back after Layers’ own Pick, as for any frame it came forward for', () => {
      const stepId = enlarged(annotating());
      act(() =>
        root.render(
          <>
            <Probe />
            <FramePick stepId={stepId} />
          </>
        )
      );
      show('diagram-step');
      // The frame selected on the canvas brings Layers; its row's Pick is pressed there.
      act(() => state().selectDiagramAnnotation(ZOOM_FRAME_ID));
      expect(shown).toBe('diagram-layers');
      pressPick('click');
      expect(state().diagramAnchorPick).toEqual({ stepId, target: ZOOM_FRAME_ID });
      expect(shown).toBe('diagram-layers');
      act(() => state().setDiagramAnchorPick(null));
      act(() => state().selectDiagramAnnotation(null));
      expect(shown).toBe('diagram-step');
    });

    describe('in the Pages view, where it holds the page’s steps (Zach, 2026-10-12)', () => {
      /** Three steps and a turn, on the Pages view with Page on top and nothing selected. */
      function onPages() {
        const ids = [
          state().addDiagramStep()!,
          state().addDiagramStep()!,
          state().addDiagramStep()!,
        ];
        let turn = '';
        act(() => {
          turn = state().insertDiagramTurn(
            { kind: 'turn-over', axis: 'vertical' },
            { stepId: ids[0]!, where: 'after' }
          )!;
          state().selectDiagramStep(null);
          state().setDiagramView('pages');
        });
        expect(shown).toBe('diagram-page');
        activatePanel.mockClear();
        return { ids, turn };
      }

      it('comes forward for a step selected, not Step, stays for its part and the next step, and gives Page back when it is let go', () => {
        const { ids } = onPages();
        act(() => {
          state().selectDiagramStep(ids[0]!);
          state().selectDiagramPagesPart('frame');
        });
        expect(shown).toBe('diagram-layers');
        act(() => state().selectDiagramPagesPart('picture'));
        act(() => {
          state().selectDiagramStep(ids[1]!);
          state().selectDiagramPagesPart('frame');
        });
        expect(shown).toBe('diagram-layers');
        expect(activatePanel).toHaveBeenCalledTimes(1);
        // A press on the paper lets it go.
        act(() => state().selectDiagramStep(null));
        expect(shown).toBe('diagram-page');
      });

      it('gives back whichever tab it covered: Step, from where the reader was', () => {
        const { ids } = onPages();
        show('diagram-step');
        act(() => state().selectDiagramStep(ids[2]!));
        expect(shown).toBe('diagram-layers');
        act(() => state().selectDiagramStep(null));
        expect(shown).toBe('diagram-step');
      });

      it('comes forward again for a part chosen after the user picked another tab, as for another mark', () => {
        const { ids } = onPages();
        act(() => {
          state().selectDiagramStep(ids[0]!);
          state().selectDiagramPagesPart('frame');
        });
        show('diagram-page');
        act(() => state().selectDiagramPagesPart('number'));
        expect(shown).toBe('diagram-layers');
      });

      it('comes forward for the step selected before the switch once a press on the page selects its frame', () => {
        const ids = [state().addDiagramStep()!, state().addDiagramStep()!];
        act(() => state().selectDiagramStep(ids[1]!));
        act(() => state().setDiagramView('pages'));
        expect(shown).toBe('diagram-page');
        act(() => state().selectDiagramPagesPart('frame'));
        expect(shown).toBe('diagram-layers');
      });

      it('leaves a turn selected to Step, whose it is', () => {
        const { turn } = onPages();
        act(() => state().selectDiagramStep(turn));
        expect(shown).toBe('diagram-step');
      });

      it('brings Step for a step opened from the pages, as one opened from the Steps view has it', () => {
        const { ids } = onPages();
        act(() => {
          state().selectDiagramStep(ids[0]!);
          state().selectDiagramPagesPart('frame');
        });
        expect(shown).toBe('diagram-layers');
        act(() => state().openDiagramStep(ids[0]!, 'pose'));
        expect(shown).toBe('diagram-step');
      });
    });

    it('comes forward for a mark that is its subject only: one selected out of Annotate is not', () => {
      const stepId = annotating();
      act(() => state().closeDiagramStep());
      act(() => {
        state().selectDiagramStep(stepId);
        state().selectDiagramAnnotation('a-1');
      });
      expect(state().diagramSelectedAnnotationId).toBe('a-1');
      expect(shown).toBe('diagram-step');
    });
  });
});
