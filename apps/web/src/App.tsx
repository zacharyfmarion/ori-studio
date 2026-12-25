import { selectSelection } from './store/workspaceStore/designTabs';
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Toaster } from 'sonner';
import { BpOptimizerModal } from './components/BpOptimizerModal';
import { CommandDialogModal } from './components/CommandDialogModal';
import { CpDetectImportModal } from './components/CpDetectImportModal';
import { GlobalErrorReporter } from './components/errors/GlobalErrorReporter';
import { OverlayErrorBoundary } from './components/errors/OverlayErrorBoundary';
import { GlobalToasts } from './components/GlobalToasts';
import { HelpModal } from './components/HelpModal';
import { SelectByIndexModal } from './components/SelectByIndexModal';
import { ShareLinkModal } from './cp-workspace/share/ShareLinkModal';
import { SettingsModal } from './components/SettingsModal';
import { PaperExportModal } from './components/paperExport/PaperExportModal';
import { DiagramExportModal } from './components/diagram/DiagramExportModal';
import { DiagramReferencesModal } from './components/diagram/DiagramReferencesBrowser';
import { DiagramFoldLinesQuestion } from './components/diagram/DiagramFoldLinesQuestion';
import { DiagramFoldModal } from './components/diagram/DiagramFoldModal';
import {
  FoldImportOverlay,
  FoldInsertOverlay,
  FoldVideoExportOverlay,
} from './components/fold/FoldGate';
import { CpEditorMount } from './components/cp-editor/CpEditorMount';
import { LayerOrderDialogMount } from './components/layer-order/LayerOrderDialogMount';
import { isLayerOrderDialogOpen } from './layer-order/dialog/layerOrderDialogGateway';
import { SheetLayer } from './components/SheetLayer';
import { TOAST_OFFSET, TOAST_OFFSET_ON_PHONE } from './components/ui/toastLift';
import { TooltipProvider } from './components/ui/Tooltip';
import { handleMenuAction } from './commands/menuActions';
import { useTauriOpenedFiles } from './hooks/useTauriOpenedFiles';
import { useWindowTitle } from './hooks/useWindowTitle';
import { installFocusOriginTracker } from './keyboard/focusOrigin';
import { installHeldModifierTracker } from './keyboard/heldModifiers';
import { installAppKeyboardListener } from './lib/appKeyboard';
import { registerWorkerFailureSink, workerErrorCode } from './lib/workerDiagnostics';
import { useTauriNativeMenu } from './menus/useTauriNativeMenu';
import { useUpdateCheck } from './hooks/useUpdateCheck';
import { UpdateCard } from './components/UpdateCard';
import { createOpenedPathFileService } from './platform/fileService';
import { getRuntimeSurface } from './platform/runtime';
import { confirmDiscardUnsavedWork, hasUnsavedWork } from './lib/unsavedWork';
import { currentPath, navigateTo } from './routing/appRouter';
import { currentWorkspacePath } from './routing/landing';
import { startWorkspaceUrlSync } from './routing/workspaceUrlSync';
import { useWelcomeDiscardGuard } from './routing/useWelcomeDiscardGuard';
import { sitePageForPath } from './site/sitePages';
import { useCommandDialogStore } from './store/commandDialogStore';
import { useShortcutStore } from './store/shortcutStore';
import { useThemeStore } from './store/themeStore';
import { useWorkspaceStore } from './store/workspaceStore';
import { ensureEngineBooted } from './store/workspaceStore/engineBoot';
import './styles/sonner.css';

/**
 * The workspace runtime: app-wide lifecycle (engine init, window title, close
 * guards, global keyboard, workspace↔URL sync) and the always-mounted overlays.
 * Loaded through `routing/workspaceGateway.ts` and mounted by `RootLayout` beside
 * the active route once loaded, which is what lets the landing page render
 * without it.
 */
export default function App() {
  const { t } = useTranslation();
  const openProject = useWorkspaceStore((state) => state.openProject);
  const selectNone = useWorkspaceStore((state) => state.selectNone);
  const engineReady = useWorkspaceStore((state) => state.engineReady);
  const toasterTheme = useThemeStore((state) => state.currentTheme.type);

  useWelcomeDiscardGuard();

  useEffect(() => startWorkspaceUrlSync(), []);

  useTauriNativeMenu();
  useUpdateCheck();

  // Every device, once the runtime is mounted — which is only once the workspace is
  // in use or asked for. The landing page's first load boots nothing.
  useEffect(() => {
    void ensureEngineBooted();
  }, []);

  // Route worker deaths into the store's error envelope so they reach the same
  // toast as engine errors. The runtime modules that own the workers keep no
  // store dependency, hence the registered sink.
  useEffect(() => {
    registerWorkerFailureSink((failure) => {
      useWorkspaceStore.setState({
        error: { code: workerErrorCode(failure.worker), message: failure.message },
      });
    });
    return () => registerWorkerFailureSink(null);
  }, []);

  useWindowTitle();

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      // `beforeunload` cannot await a dialog — the browser owns this prompt —
      // so it shares the predicate but not the confirmation.
      if (!hasUnsavedWork()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | null = null;

    if (getRuntimeSurface() !== 'desktop') return undefined;
    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => {
        const appWindow = getCurrentWindow();
        return appWindow.onCloseRequested((event) => {
          if (!hasUnsavedWork()) return;
          event.preventDefault();
          void confirmDiscardUnsavedWork({
            title: t('dialogs:closeGuard.title', 'Discard unsaved changes?'),
            message: t(
              'dialogs:closeGuard.message',
              'Your current project has unsaved changes. Close Ori Studio and discard them?'
            ),
            confirmLabel: t('dialogs:closeGuard.discard', 'Discard'),
          }).then((confirmed) => {
            if (confirmed) void appWindow.destroy();
          });
        });
      })
      .then((dispose) => {
        unlisten = dispose;
      })
      .catch((error) => {
        console.warn('Failed to register Tauri close guard', error);
      });

    return () => {
      unlisten?.();
    };
  }, [t]);

  useEffect(() => {
    return installAppKeyboardListener(
      {
        // The reader owns the keyboard on a site page; nothing is mounted for a
        // shortcut to act on there. Asked of the router, not of focus.
        isReadingSitePage: () => {
          const path = currentPath();
          return path !== null && sitePageForPath(path) !== null;
        },
        // A Layer order dialog the Export dialog opened (it steps aside, still pending) owns
        // the keys: its Undo and Redo reach its history through the barrier route.
        isCommandDialogOpen: () =>
          useCommandDialogStore.getState().dialog !== null && !isLayerOrderDialogOpen(),
        getActiveEditingContext: () => useWorkspaceStore.getState().activeEditingContext,
        getSelection: () => selectSelection(useWorkspaceStore.getState()),
        handleMenuAction,
        selectNone,
        getShortcutOverrides: () => useShortcutStore.getState().overrides,
        getShortcutDefaultsSource: () => useShortcutStore.getState().defaultsSource,
      },
      document
    );
  }, [selectNone]);

  // Held modifiers are a separate input kind from chords -- a state surfaces
  // sample, not an event they handle -- so they track alongside the shortcut
  // dispatcher rather than through it.
  useEffect(() => installHeldModifierTracker(), []);
  // How focus arrived, for a surface that leaves a key to the focused control
  // only when the keyboard put focus there (Fold's Enter).
  useEffect(() => installFocusOriginTracker(), []);

  const handleOpenedFilePath = useCallback(
    async (path: string) => {
      const opened = await openProject(createOpenedPathFileService(path));
      if (!opened) return;
      navigateTo(currentWorkspacePath());
    },
    [openProject]
  );

  useTauriOpenedFiles(engineReady, handleOpenedFilePath);

  return (
    <TooltipProvider>
      {/* First the touch layout's sheets, then every modal: they share a
          z-index, so the later in the document is on top, and a dialog opened
          from a sheet — Replace from References… in the Settings sheet — has
          to be over it (`SheetLayer`). */}
      <SheetLayer />
      {/* Then the modals, the References browser first. It opens only from
          the Diagram under every other modal, but the native menu can open one
          over it — Export, Settings, About — and that one has to come later to
          be on top. */}
      <OverlayErrorBoundary id="diagram-references">
        <DiagramReferencesModal />
      </OverlayErrorBoundary>
      {/* The Fold browser: the same frame, from the Diagram only, under every other modal too. */}
      <OverlayErrorBoundary id="diagram-fold">
        <DiagramFoldModal />
      </OverlayErrorBoundary>
      {/* The crease pattern editor, from the Diagram and from Fold. What Fold asks to land the
          drawing, an insert's review or a layer order, comes up over it. */}
      <OverlayErrorBoundary id="cp-editor">
        <CpEditorMount />
      </OverlayErrorBoundary>
      {/* Fold's Import CP, under every other modal for the same reason. */}
      <OverlayErrorBoundary id="fold-import">
        <FoldImportOverlay />
      </OverlayErrorBoundary>
      {/* What an insert asks when its step has no window of its own: a turn, or Import CP,
          which steps aside while its insert runs. Over Fold only, so under every other modal. */}
      <OverlayErrorBoundary id="fold-insert">
        <FoldInsertOverlay />
      </OverlayErrorBoundary>
      {/* Layer order, from Edit's figures, the Diagram's steps and Pose, under
          every other modal for the same reason. Nothing until a host opens it
          (`layer-order/dialog/layerOrderDialogGateway.ts`). */}
      <OverlayErrorBoundary id="layer-order">
        <LayerOrderDialogMount />
      </OverlayErrorBoundary>
      {/* Whether to draw fold lines at all, over the Diagram only, once the crease pattern
          editor has closed. */}
      <OverlayErrorBoundary id="diagram-fold-lines">
        <DiagramFoldLinesQuestion />
      </OverlayErrorBoundary>
      <OverlayErrorBoundary id="help">
        <HelpModal />
      </OverlayErrorBoundary>
      <OverlayErrorBoundary id="select-by-index">
        <SelectByIndexModal />
        <ShareLinkModal />
      </OverlayErrorBoundary>
      <OverlayErrorBoundary id="cp-detect-import">
        <CpDetectImportModal />
      </OverlayErrorBoundary>
      <OverlayErrorBoundary id="bp-optimizer">
        <BpOptimizerModal />
      </OverlayErrorBoundary>
      {/* Before Settings: the two share a z-index, so a Settings window raised
          over an open export dialog — from the native menu — must come later
          in the document to be on top. */}
      <OverlayErrorBoundary id="paper-export">
        <PaperExportModal />
      </OverlayErrorBoundary>
      <OverlayErrorBoundary id="diagram-export">
        <DiagramExportModal />
      </OverlayErrorBoundary>
      <OverlayErrorBoundary id="fold-video-export">
        <FoldVideoExportOverlay />
      </OverlayErrorBoundary>
      <OverlayErrorBoundary id="settings">
        <SettingsModal />
      </OverlayErrorBoundary>
      <OverlayErrorBoundary id="command-dialog">
        <CommandDialogModal />
      </OverlayErrorBoundary>
      {/* Root-level, so it floats over the welcome screen as well as the
          workspace — the welcome screen is where the app opens, and where
          someone is most likely to be when an update lands. */}
      <OverlayErrorBoundary id="update-card">
        <UpdateCard />
      </OverlayErrorBoundary>
      <OverlayErrorBoundary id="global-toasts">
        <GlobalToasts />
        <GlobalErrorReporter />
      </OverlayErrorBoundary>
      <Toaster
        theme={toasterTheme}
        position="bottom-right"
        offset={TOAST_OFFSET}
        mobileOffset={TOAST_OFFSET_ON_PHONE}
        closeButton
        richColors
        visibleToasts={5}
        toastOptions={{ duration: 4000 }}
      />
    </TooltipProvider>
  );
}
