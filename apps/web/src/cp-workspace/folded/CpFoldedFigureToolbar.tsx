import { useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MenuContent } from '../../components/ui/Menu';
import { FloatingToolbar } from '../../components/ui/FloatingToolbar';
import { resolveCpViewportCanvas } from '../cpViewportCanvas';
import { Button } from '../../components/ui/Button';
import { IconButton } from '../../components/ui/IconButton';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../components/ui/Tooltip';
import { MenuIconButton } from '../../components/ui/MenuIconButton';
import { ContextMenuItems } from '../../components/ui/ContextMenu';
import type { ContextMenuItem } from '../../components/ui/contextMenuTypes';
import { useCanvasObjectAnchor } from '../canvasObjects/useCanvasObjectAnchor';
import { foldedFigureBox } from '../adapters/cpFoldedToScene';
import {
  buildFoldedFigureActions,
  type FoldedFigureActionDeps,
  type FoldedFigureCommand,
  type FoldedFigureNoteAction,
} from './foldedFigureActions';
import { foldedFigureActionIconNode } from './foldedFigureActionIcons';
import { choiceMenuItems, styleMenuItems } from './foldedFigureMenuItems';
import { foldedSolutionCursorVersion, subscribeFoldedSolutionCursor } from './foldedSolutionCursor';
import { useFoldedFigureSpreadReachVersion } from './foldedFigureSpreadReach';
import { useHeldFaceRow } from '../held/useHeldFaceRow';
import type { OristudioCpFoldedFigureEntry } from '../../engine/oristudioCpTypes';
import { ToolbarSeparator } from '../../components/ui/Toolbar';

/**
 * One verb as a button: its icon, named by its label, or — for a verb no
 * glyph says (Layer order…) — its word. While it cannot act, its tooltip says
 * why, when the catalog says (`ControlVerb.hint`). A verb that turns
 * something on and off (Hold still) is drawn pressed while it is on.
 */
function CommandButton({ action }: { action: FoldedFigureCommand }) {
  const icon = foldedFigureActionIconNode(action.icon);
  const why = action.disabled ? action.hint : undefined;
  if (icon === null) return <WordButton action={action} why={why} />;
  return (
    <IconButton
      size="sm"
      variant="toolbar"
      aria-label={action.label}
      title={why ?? action.label}
      disabled={action.disabled}
      isActive={action.pressed}
      aria-pressed={action.pressed}
      onClick={action.run}
    >
      {icon}
    </IconButton>
  );
}

/**
 * A verb drawn as its word, in the bar's own control: `Button` small and
 * secondary, as the toolbar variant of `IconButton` is. Refused rather than
 * disabled while it cannot act, so its tooltip still says why on a hover or a
 * focus, and a press does nothing.
 */
function WordButton({ action, why }: { action: FoldedFigureCommand; why: string | undefined }) {
  const button = (
    <Button
      size="sm"
      variant="secondary"
      aria-disabled={action.disabled || undefined}
      onClick={action.disabled ? undefined : action.run}
    >
      {action.label}
    </Button>
  );
  if (!why) return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{why}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A 3D verdict, as a chip.
 *
 * A button when the verdict offers something to do about it, a plain span
 * otherwise — rather than a disabled button, which would read as an action that
 * is temporarily unavailable rather than as a statement of fact.
 */
function NoticeChip({ action }: { action: FoldedFigureNoteAction }) {
  const { notice } = action;
  const content = (
    <>
      {foldedFigureActionIconNode(action.icon)}
      <span className="cp-folded-figure-toolbar__notice-label">{notice.label}</span>
    </>
  );
  if (!action.run) {
    return (
      <span className="cp-folded-figure-toolbar__notice" data-tone={notice.tone} title={notice.detail}>
        {content}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="cp-folded-figure-toolbar__notice"
      data-tone={notice.tone}
      title={`${notice.detail} — ${notice.action?.label ?? ''}`.trim()}
      onClick={action.run}
    >
      {content}
    </button>
  );
}

/**
 * An icon button that opens rows from the context-menu vocabulary.
 *
 * The rows are the same descriptors the right-click menu renders, through the
 * same renderer, so the Style menu here and the Style submenu there are one
 * definition — a colour row or a check row is written once.
 *
 * Non-modal, unlike the right-click menu. A modal menu blocks pointer events
 * everywhere outside it, so the press that dismisses it never reaches the
 * canvas — and a press on the canvas away from the figure is how the figure is
 * deselected. This menu floats over a selection; a press elsewhere should
 * dismiss it *and* do what it would have done, which is what the viewport
 * bar's own dropdown always did.
 */
function ToolbarMenu({
  label,
  icon,
  disabled,
  items,
}: {
  label: string;
  icon: ReactNode;
  disabled: boolean;
  items: ContextMenuItem[];
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <MenuIconButton label={label} icon={icon} disabled={disabled} />
      <MenuContent
        side="bottom"
        align="start"
        sideOffset={6}
        collisionPadding={8}
        loop
      >
        <ContextMenuItems items={items} />
      </MenuContent>
    </DropdownMenu.Root>
  );
}

/**
 * Floating actions for the selected folded figure: flip, hold still, style, another
 * solution, layer order, refold (when stale), export, duplicate, and delete. Hovers above the
 * figure via {@link FloatingToolbar}, mirroring {@link CpImageInspector}.
 *
 * Items come from {@link buildFoldedFigureActions}, which the right-click menu
 * also renders — so the two surfaces present the same verbs in the same order.
 *
 * Anchored in **`'user'`** space, unlike the image and crease-selection
 * toolbars: a folded figure is placed in SVG user coordinates, the space its
 * render primitives land in, while annotations live in crease-pattern model
 * space (see `TransformableCanvasObject.space`). The two coincide only when no
 * native Oriedita camera is active, so passing `'model'` here would leave the
 * pill drifting off the figure rather than failing outright.
 */
export function CpFoldedFigureToolbar({
  figure,
  container,
  deps,
}: {
  figure: OristudioCpFoldedFigureEntry;
  /** Element the canvas is positioned against — see {@link useCanvasObjectAnchor}. */
  container: HTMLElement | null;
  deps: Omit<FoldedFigureActionDeps, 't'>;
}) {
  const { t } = useTranslation();
  // A spread figure's box takes its spread in once it is drawn.
  const spreadReach = useFoldedFigureSpreadReachVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the reach is read through the box
  const box = useMemo(() => foldedFigureBox(figure), [figure, spreadReach]);
  // Subscribed in this small component (not the panel) so the toolbar tracks the
  // camera live; see useCanvasObjectAnchor.
  const anchorRect = useCanvasObjectAnchor(box, 'user', container);
  // A constrained figure's Another solution waits at its last solution, which
  // its solutions cursor learns without the figure changing.
  const cursorVersion = useSyncExternalStore(subscribeFoldedSolutionCursor, foldedSolutionCursorVersion);
  // Hold still waits on the figure's sheet and is pressed while its pick is
  // armed, both of which move without the figure changing.
  const held = useHeldFaceRow(figure);
  const actions = useMemo(
    () =>
      buildFoldedFigureActions(figure, {
        ...deps,
        t,
        heldFace: () => held.row,
        holdingStill: () => held.picking,
      }),
    // The cursor's version is read by the catalog through `foldedSolutionPlace`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [figure, deps, t, cursorVersion, held]
  );

  // A figure that draws nothing (still folding, errored, empty) has no box to
  // hang the toolbar off.
  if (!box) return null;

  return (
    <FloatingToolbar
      anchorRect={anchorRect}
      boundary={container}
      wheelTarget={resolveCpViewportCanvas}
      className="cp-folded-figure-toolbar"
      ariaLabel={t('panels:foldedFigureActions.label', 'Folded figure actions')}
    >
      {actions.map((action) => {
        switch (action.kind) {
          case 'separator':
            return <ToolbarSeparator key={action.id} />;
          case 'choice':
            return (
              <ToolbarMenu
                key={action.id}
                label={action.label}
                icon={foldedFigureActionIconNode(action.icon)}
                disabled={action.disabled}
                items={choiceMenuItems(action)}
              />
            );
          case 'group':
            return (
              <ToolbarMenu
                key={action.id}
                label={action.label}
                icon={foldedFigureActionIconNode(action.icon)}
                disabled={action.disabled}
                items={styleMenuItems(action, { keepOpen: true })}
              />
            );
          case 'note':
            return <NoticeChip key={action.id} action={action} />;
          case 'command':
            return <CommandButton key={action.id} action={action} />;
        }
      })}
    </FloatingToolbar>
  );
}
