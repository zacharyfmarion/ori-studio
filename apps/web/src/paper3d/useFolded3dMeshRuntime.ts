import { useCallback, useEffect, useRef, useState } from 'react';
import { transfer } from 'comlink';
import type { CameraUniforms, OrbitView, RenderSettings } from '@treemaker/origami-simulator';
import {
  releaseSimulatorClient,
  retainSimulatorClient,
  type SimulatorClient,
} from '../store/workspaceStore/simulatorRuntime';
import {
  beginCameraMessage,
  endCameraMessage,
  recordSimulatorProbe,
} from '../simulator/simulatorPerfProbe';
import { MAX_BITMAP_RENDER_EDGE, fitRenderWithin } from '../simulator/simulatorLimits';
import { useSimulatorPerfLog } from '../simulator/useSimulatorPerfLog';
import { folded3dMeshPayload } from './folded3dWindow';
import type { Folded3dMesh } from './folded3dMesh';
import type { SpatialFaceFills } from './spatialFaceFills';

/**
 * Drives one 3D folded figure's mesh in the simulator worker.
 *
 * A sibling of `useSimulatorRuntime`, deliberately not a generalisation of it.
 * That hook is solver-shaped end to end — a rAF tick loop, a convergence flag,
 * an in-flight guard, recycled position buffers, a fold percent, a playhead, a
 * material — and a folded figure uses none of it, because its geometry is
 * final. Threading a `kind` through every branch of a 628-line hook whose every
 * branch is currently exercised would be the highest-risk, lowest-value way to
 * share four lines of worker plumbing. What the two genuinely share is the
 * reference-counted worker client, and that is what is shared.
 *
 * There is no tick loop here at all: a frame is produced only when something
 * asks for one — a camera change, a colour change, or the window being resized
 * by the crease-pattern camera. A camera asked again with nothing changed
 * draws nothing (`setCamera`): the frame on screen already shows it.
 */

/** What a frame is asked at: `setCamera`'s arguments. */
interface CameraAsked {
  view: OrbitView;
  width: number;
  height: number;
  principal?: readonly [number, number];
}

/** Numbers, or lists of them, the same value for value: what the worker draws from, compared as it reads it. */
function sameNumbers(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((value, k) => Object.is(value, b[k]))
  );
}

/** Whether two cameras ask the very same frame: every number of the view, the size and the principal point. */
function sameAsked(a: CameraAsked, b: CameraAsked): boolean {
  if (
    !sameNumbers(a.width, b.width) ||
    !sameNumbers(a.height, b.height) ||
    !sameNumbers(a.principal, b.principal)
  )
    return false;
  const views = [
    a.view as unknown as Record<string, unknown>,
    b.view as unknown as Record<string, unknown>,
  ] as const;
  return [...new Set([...Object.keys(views[0]), ...Object.keys(views[1])])].every((key) =>
    sameNumbers(views[0][key], views[1][key])
  );
}

/**
 * Whether a frame is the whole of the one asked: as large as the worker draws
 * that request, which is its own size (floored, at least a pixel) unless an
 * edge is past `MAX_BITMAP_RENDER_EDGE`, where every frame of it is scaled to
 * the cap (`fitRenderWithin`) and asking again draws the same. Smaller than
 * that, the browser gave the worker a smaller drawing buffer than it sized (it
 * may, silently): the frame is not trusted to stand for its camera, and the
 * same camera draws again. Read from the bitmap itself, before it is handed
 * over and closed.
 */
function drawnWhole(bitmap: ImageBitmap, asked: CameraAsked): boolean {
  const largest = fitRenderWithin(asked, {
    width: MAX_BITMAP_RENDER_EDGE,
    height: MAX_BITMAP_RENDER_EDGE,
  });
  return bitmap.width === largest.width && bitmap.height === largest.height;
}

/**
 * Render-target edge a window opens at, in device pixels. Replaced by the real
 * size as soon as the viewport's ResizeObserver reports one. Matches the inline
 * simulation's, because it sizes the same shared canvas.
 */
const INITIAL_RENDER_EDGE = 512;

export type Folded3dMeshStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * What a frame was drawn from besides its camera: the mesh the worker drew,
 * by identity, and the settings its message carried (the spread is one,
 * `displacementScale`). Two frames of one camera can differ in either, so a
 * caller that places something by the frame on screen (the floor at the
 * paper's lowest point) tells them apart by it.
 */
export interface Folded3dMeshFrameSource {
  mesh: Folded3dMesh;
  settings: RenderSettings | null;
}

export interface Folded3dMeshRuntime {
  status: Folded3dMeshStatus;
  /**
   * True when the worker reported a default framebuffer shallower than the layer
   * displacement was budgeted for. Surfaced rather than silently tolerated: at 16
   * bits a deep stack's layers collide, and the symptom is shimmer nobody can
   * attribute to anything.
   */
  shallowDepthBuffer: boolean;
  /**
   * Move the camera and redraw. No-op until the mesh is loaded.
   *
   * `principal` is where the eye's axis meets the frame, in these device
   * pixels from its centre (`CameraUniforms.principal`): a pane that pans
   * slides the picture with it and leaves the eye, and so the perspective,
   * where it was. Absent is the centre.
   *
   * A camera the frame on its way or on screen was asked at, every number
   * the same, with no settings or fills changed since and the same mesh,
   * draws nothing: the picture would be that frame's. A frame handed over
   * counts as on screen until {@link invalidate} says it is not. One that
   * fails, comes back without a picture or smaller than the worker draws
   * that camera never counts, and a camera dropped as the equal of one on
   * its way is sent after it when it does not. So anything else a frame is
   * drawn from must reach the worker as settings, fills or a mesh, or the
   * caller must invalidate and ask again: an unchanged camera draws nothing.
   */
  setCamera: (
    view: OrbitView,
    width: number,
    height: number,
    principal?: readonly [number, number]
  ) => void;
  /**
   * Say the last frame handed over is not on screen any more — the caller
   * dropped it, or cleared what it was drawn on — so the next camera draws
   * even when it is the same. Draws nothing itself.
   */
  invalidate: () => void;
  /** Change colours or style and redraw. */
  setRenderSettings: (settings: RenderSettings) => void;
  /**
   * Tint the mesh's faces from the next frame on (`SpatialFaceFills`: a
   * tool's moving set, paper a fold refuses; the material faces of a spatial
   * mesh, a skins mesh's by the same kernel faces), or none with null. Sent once
   * per change, not with every camera; kept across a reload. The faces are
   * the current mesh's, so set them with the mesh they name.
   */
  setFaceFills: (fills: SpatialFaceFills | null) => void;
}

export function useFolded3dMeshRuntime(options: {
  /** The mesh to draw, or null while there is nothing to draw. */
  mesh: Folded3dMesh | null;
  /**
   * Called with each rendered frame. Ownership of the bitmap transfers to the
   * caller. `camera` is the one it was drawn with, in the bitmap's pixels: an
   * overlay or a CPU pick on this picture (`pickSpatialMesh`) projects through
   * it, so they answer for the frame on screen rather than the newest request.
   * `drawn` is the mesh and settings it was drawn from.
   */
  onFrame: (bitmap: ImageBitmap, camera: CameraUniforms, drawn: Folded3dMeshFrameSource) => void;
}): Folded3dMeshRuntime {
  const { mesh, onFrame } = options;
  const [status, setStatus] = useState<Folded3dMeshStatus>('idle');
  const [shallowDepthBuffer, setShallowDepthBuffer] = useState(false);
  /**
   * Bumped to reload a mesh the worker no longer has. The cap should make this
   * unreachable, so it is a recovery path rather than a routine one — but unlike
   * a solver session, a mesh costs nothing to rebuild, which is exactly why
   * evicting one is safe in the first place.
   */
  const [reloadNonce, setReloadNonce] = useState(0);

  const clientRef = useRef<SimulatorClient | null>(null);
  const tokenRef = useRef<number | undefined>(undefined);
  /** The mesh the worker holds under `tokenRef`'s token: what its frames are drawn from. */
  const loadedRef = useRef<Folded3dMesh | null>(null);
  const generationRef = useRef(0);
  const busyRef = useRef<object | null>(null);
  const dirtyRef = useRef(false);
  const onFrameRef = useRef(onFrame);
  useEffect(() => {
    onFrameRef.current = onFrame;
  }, [onFrame]);
  // The last camera and settings pushed, so a reload after an eviction comes
  // back looking the way the window looked rather than at the defaults.
  const cameraRef = useRef<CameraAsked | null>(null);
  const settingsRef = useRef<RenderSettings | null>(null);
  // Whether settings were pushed since the last message carried them.
  const settingsPendingRef = useRef(false);
  // The fills, and whether the worker's mesh has them yet. Sent only when they
  // change: a camera frame is the hot path and a fill list can name every face.
  const fillsRef = useRef<SpatialFaceFills | null>(null);
  const fillsPendingRef = useRef(false);
  // The camera of the last message sent for this mesh while its frame is on
  // its way or on screen: null once none is (none sent yet, a reply failed or
  // came back without the whole picture, or the caller said it is gone).
  const sentRef = useRef<CameraAsked | null>(null);
  // Whether a camera equal to the one in flight was dropped while it was
  // (`setCamera`). Sent, it would have drawn once more after that frame.
  const coalescedRef = useRef(false);
  /**
   * A frame of `camera`, the message in flight, that did not reach the screen
   * whole: the same camera draws again, and a camera dropped as its equal while
   * it was on its way is sent after it, as it would have been had it not been
   * dropped. Once only: the next message clears `coalescedRef`, so a worker
   * that keeps failing is asked again once, not for ever.
   */
  const forget = useCallback((camera: CameraAsked | null) => {
    if (camera && sentRef.current === camera) sentRef.current = null;
    if (coalescedRef.current) dirtyRef.current = true;
  }, []);
  // One mesh load in flight, and the newest waiting behind it (`start` of the
  // load effect that asked for it): see that effect. The gate holds the load's
  // own token, so a load abandoned with its client cannot keep it shut.
  const loadingRef = useRef<object | null>(null);
  const nextLoadRef = useRef<(() => void) | null>(null);

  // A mounted runtime is what "someone is drawing with the simulator" means, so
  // the worker's lifetime hangs off it exactly as it does for a simulation.
  useEffect(() => {
    clientRef.current = retainSimulatorClient();
    return () => {
      const token = tokenRef.current;
      const client = clientRef.current;
      if (token !== undefined && client) {
        void client.releaseFolded3dMesh(token).catch(() => undefined);
      }
      tokenRef.current = undefined;
      clientRef.current = null;
      // A load sent through this client is abandoned with it: once let go, the
      // worker may be terminated, and a call to a terminated worker never
      // answers (Comlink waits for a reply), so a load waiting behind one would
      // wait for ever. StrictMode runs this cleanup and the effect again on a
      // view it mounts, refs kept: the next client's load must start at once.
      loadingRef.current = null;
      nextLoadRef.current = null;
      releaseSimulatorClient();
    };
  }, []);

  /**
   * One frame in flight, with camera/settings overwritten by the newest input.
   * Present each completed frame of this mesh even when another view is waiting:
   * rejecting it on every pointermove starves presentation when input is faster
   * than rendering. The trailing send always uses the final absolute view.
   * Both camera and settings use this pump, so a slider cannot build a second
   * queue or race an orbit reply. A generation change still rejects old meshes.
   */
  const flush = useCallback(
    function send(): void {
      const client = clientRef.current,
        token = tokenRef.current,
        loaded = loadedRef.current;
      const camera = cameraRef.current,
        settings = settingsRef.current;
      if (
        !client ||
        token === undefined ||
        !loaded ||
        busyRef.current ||
        !dirtyRef.current ||
        (!camera && !settings)
      )
        return;
      const generation = generationRef.current;
      const request = {};
      busyRef.current = request;
      dirtyRef.current = false;
      // Fills ride along only when they changed; absent keeps the worker's.
      const fills: [] | [SpatialFaceFills | null] = fillsPendingRef.current
        ? [fillsRef.current]
        : [];
      fillsPendingRef.current = false;
      // Settings ride along with every message.
      settingsPendingRef.current = false;
      sentRef.current = camera;
      coalescedRef.current = false;
      // Whether a reply is still this mesh's: one for a mesh since replaced is not.
      const current = () => generationRef.current === generation && tokenRef.current === token;
      const started = beginCameraMessage();
      void (
        camera
          ? client.setFolded3dMeshCamera(token, camera, settings ?? undefined, ...fills)
          : client.setFolded3dMeshRenderSettings(token, settings!, ...fills)
      )
        .then((frame) => {
          if (!current()) {
            frame?.bitmap?.close();
            return;
          }
          if (!frame) {
            // A missing token means eviction. Reload using the latest view.
            tokenRef.current = undefined;
            setStatus('loading');
            setReloadNonce((nonce) => nonce + 1);
            return;
          }
          const { bitmap } = frame;
          // Measured before it is handed over: the caller closes it.
          const whole = bitmap !== null && (camera === null || drawnWhole(bitmap, camera));
          if (bitmap) onFrameRef.current(bitmap, frame.camera, { mesh: loaded, settings });
          // No picture, or not the whole of it: the same camera must draw again.
          if (!whole) forget(camera);
        })
        .catch(() => {
          if (current()) forget(camera);
        })
        .finally(() => {
          endCameraMessage(started);
          // A previous mesh must not release the new mesh's in-flight guard.
          if (busyRef.current !== request) return;
          busyRef.current = null;
          send();
        });
      recordSimulatorProbe('cameraDispatch', performance.now() - started);
    },
    [forget]
  );

  /**
   * Load each mesh it is given, one load in flight and only the newest mesh
   * waiting behind it, as `flush` keeps one frame: a mesh asked for while
   * another loads waits, and one that waits when a newer comes is never
   * loaded. A fold-angle slider makes a mesh a frame, and each load plans,
   * compiles and uploads in the worker, so loads started on every change
   * would queue there, the superseded ones finishing only to be released.
   */
  useEffect(() => {
    if (!mesh) {
      setStatus('idle');
      return;
    }
    let cancelled = false;
    const generation = ++generationRef.current;
    setStatus('loading');
    const load = async () => {
      const client = clientRef.current;
      if (cancelled || !client) return;
      try {
        // The same private canvas every inline simulation renders into, grown to
        // whichever window has asked for the most pixels. Requested before the
        // load because the mesh's GL context comes from it.
        await client.attachBitmapOutput(INITIAL_RENDER_EDGE, INITIAL_RENDER_EDGE);
        // Buffers are copied by `folded3dMeshPayload` and then transferred, so
        // the mesh itself survives to be uploaded again after an eviction.
        const { payload, transferables } = folded3dMeshPayload(mesh);
        const info = await client.loadFolded3dMesh(transfer(payload, transferables));
        if (cancelled) {
          if (info) void client.releaseFolded3dMesh(info.token).catch(() => undefined);
          return;
        }
        if (!info) {
          // No GPU, or the context could not be had. A real answer: the caller
          // keeps drawing this figure the way it does today.
          setStatus('error');
          return;
        }
        tokenRef.current = info.token;
        loadedRef.current = mesh;
        // A mesh just loaded has no fills, and no frame: the current ones go with its first.
        fillsPendingRef.current = fillsRef.current !== null;
        sentRef.current = null;
        setShallowDepthBuffer(info.shallowDepthBuffer);
        setStatus('ready');
        // Draw immediately at whatever the window already knows, so a reload
        // does not blank the picture until the next camera move.
        dirtyRef.current = true;
        flush();
      } catch {
        if (!cancelled) setStatus('error');
      }
    };
    const start = () => {
      // The gate is this load's: once its client lets it go (the client
      // effect), its end neither reopens the gate nor starts the next load.
      const gate = {};
      loadingRef.current = gate;
      void load().finally(() => {
        if (loadingRef.current !== gate) return;
        loadingRef.current = null;
        const next = nextLoadRef.current;
        nextLoadRef.current = null;
        next?.();
      });
    };
    if (loadingRef.current) nextLoadRef.current = start;
    else start();
    return () => {
      cancelled = true;
      if (nextLoadRef.current === start) nextLoadRef.current = null;
      generationRef.current = generation + 1;
      busyRef.current = null;
      dirtyRef.current = false;
      sentRef.current = null;
      coalescedRef.current = false;
      const token = tokenRef.current;
      tokenRef.current = undefined;
      if (token !== undefined) {
        void clientRef.current?.releaseFolded3dMesh(token).catch(() => undefined);
      }
    };
  }, [mesh, reloadNonce, flush]);

  const setCamera = useCallback(
    (view: OrbitView, width: number, height: number, principal?: readonly [number, number]) => {
      const camera: CameraAsked = principal
        ? { view, width, height, principal }
        : { view, width, height };
      cameraRef.current = camera;
      // The frame on its way or on screen was asked at this camera, and nothing
      // else has changed since: it is this frame's picture. A camera waiting
      // behind it is dropped with it. One still on its way may yet fail, or
      // come back short: then this camera is sent after it (`forget`).
      const sent = sentRef.current;
      if (
        sent &&
        !settingsPendingRef.current &&
        !fillsPendingRef.current &&
        sameAsked(sent, camera)
      ) {
        dirtyRef.current = false;
        if (busyRef.current) coalescedRef.current = true;
        return;
      }
      dirtyRef.current = true;
      flush();
    },
    [flush]
  );

  const setRenderSettings = useCallback(
    (settings: RenderSettings) => {
      settingsRef.current = settings;
      settingsPendingRef.current = true;
      dirtyRef.current = true;
      flush();
    },
    [flush]
  );

  const invalidate = useCallback(() => {
    sentRef.current = null;
  }, []);

  const setFaceFills = useCallback(
    (fills: SpatialFaceFills | null) => {
      if (fills === fillsRef.current) return;
      fillsRef.current = fills;
      fillsPendingRef.current = true;
      dirtyRef.current = true;
      flush();
    },
    [flush]
  );

  // A folded figure draws into the same shared buffer as every simulation, so
  // it is subject to the same costs and belongs in the same readout. Without
  // this, a page showing only folded figures logged nothing while doing exactly
  // the work under investigation. The poller is shared, so mounting many
  // figures still produces one line per second.
  useSimulatorPerfLog();

  return {
    status,
    shallowDepthBuffer,
    setCamera,
    invalidate,
    setRenderSettings,
    setFaceFills,
  };
}
