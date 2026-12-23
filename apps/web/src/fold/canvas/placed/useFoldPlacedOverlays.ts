import { useCallback, useMemo, useState } from 'react';
import type { Rgba } from '../../../cp-workspace/renderer/types';
import type { Point } from '../../../lib/geometry';
import { modelCentroid } from '../../../paper3d/folded3dModelReader';
import type { SpatialFaceFills } from '../../../paper3d/spatialFaceFills';
import type { FoldEngineRefused, FoldPlacedScene } from '../../engine/foldEngineWire';
import type { FoldStepBuild } from '../../tools/foldStepBuilder';
import { lineThrough } from '../foldCanvasGeometry';
import { foldRefusalOnShow } from '../foldHeldPreview';
import { foldHoverEcho, foldHoverRetaken } from '../foldPaneOverlays';
import type { FoldHit, FoldPaneId, FoldPick } from '../foldPicking';
import type { FoldCanvasInks } from '../useFoldCanvasInks';
import type { FoldToolPreview } from '../useFoldToolPreview';
import { foldKernelFrame } from './foldPlacedCamera';
import {
  foldPlacedDimFills,
  foldPlacedHeldLines,
  foldPlacedLocatedLine,
  foldPlacedLocatedLines,
  foldPlacedMovingClip,
  foldPlacedRefusedFills,
  foldPlacedToolFills,
  type FoldPlacedRegionTint,
  type FoldPlacedToolTint,
} from './foldPlacedOverlays';
import type { FoldPlacedPicks } from './useFoldPlacedPicking';

/** The creases a refused fold names as holding its paper, on one pane, and their ink. */
export interface FoldPlacedHeld {
  lines: readonly (readonly [Point, Point])[];
  ink: Rgba;
}

/** What the folded pane draws of a tool on a 3D state, beside the picks its map places. */
export interface FoldPlacedOverlays {
  /**
   * The located line across the picked plane's paper, face by face where the
   * frame on screen drew it (on spread paper, each layer's own); null for
   * none, or on a flat state.
   */
  located: readonly (readonly [Point, Point])[] | null;
  /** Refused ink for the located line, when the engine refuses the fold ("Held paper"). */
  locatedInk: Rgba | null;
  /**
   * On the picture's mesh, so they turn with it and lie on spread paper: the
   * tool's tint (what moves, the flap under the pointer, a tuck's targets),
   * paper of other planes than the first pick's dimmed, and the faces a
   * refused fold names in refused ink over that. On either drawer: the
   * main-thread picture cuts its faces where a fill is clipped.
   */
  faceFills: SpatialFaceFills | null;
  /** The creases a refused fold names as holding its paper, marked on each pane; null for none, or on a flat state. */
  held: Readonly<Record<FoldPaneId, FoldPlacedHeld>> | null;
  /** The point a click on the crease-pattern pane would take, placed on the 3D picture through its face; null on a flat state. */
  echo: FoldPick | null;
  /** The picks so far as that click would leave them (`foldHoverRetaken`); null on a flat state, and for a target on the first pick's plane. */
  retaken: readonly FoldPick[] | null;
  /** The crease-pattern pane's hover, for the echo. */
  onCreaseHover: (hit: FoldHit | null) => void;
}

/**
 * The tool's overlays on a 3D state (`foldPlacedOverlays.ts`): the tool's tint
 * as fills on the mesh — what moves cut at the fold line, carried paper whole,
 * the flap under the pointer, a tuck's targets, the paper a click picks among
 * by region (Collapse's held still) — with the planes no pick may
 * be made on dimmed once a pick is in (a refused line's last pick may be made
 * again: `FoldPlacedPicks.retakePlanes`), and a refused fold's faces inked; the located
 * line on the paper as drawn; a refused fold's held creases marked on both
 * panes ("Held paper"); and the crease-pattern pane's hover echoed on the 3D
 * model. On a flat state, nothing changes.
 */
export function useFoldPlacedOverlays(input: {
  /** The pane is 3D (`FoldStateView.placed`). */
  placed: boolean;
  scene: FoldPlacedScene | null;
  /** The picks on a 3D state: their plane's index and map, and the planes a pick may be made on, whose paper is not dimmed. */
  picks: FoldPlacedPicks;
  /** The located fold as shown (`foldShownPreview`): its lines, what it moves and why it is refused. */
  preview: Pick<FoldToolPreview, 'analysis' | 'section' | 'tuck' | 'pleatLines'> & {
    build: FoldStepBuild;
    /** Why the fold on the panes is refused — the last seed's held over while this one's answer is asked for; null when it is not. */
    refused: FoldEngineRefused | null;
    /** A refused line whose retake is answered (`FoldToolPreview.retaken`): its refusal is the window's, inked on no pane. */
    retaken?: { refused: FoldEngineRefused | null } | null;
  };
  /** The flap of the section under the pointer, lit over what moves; null for none. */
  hoveredFlap: number | null;
  squashWalls?: readonly number[] | null;
  /** The paper a click picks among by region, the one picked and the one under the pointer; null for none. */
  regions?: FoldPlacedRegionTint | null;
  inks: FoldCanvasInks | null;
}): FoldPlacedOverlays {
  const { placed, scene, picks, preview, hoveredFlap, squashWalls, inks } = input;
  const regions = input.regions ?? null;
  const { build, refused, analysis, section, tuck } = preview;
  // A refusal on show, its last pick may be made again: the planes it may be made on
  // are lit, and stay lit while a retake's answer is asked for (`foldRefusalOnShow`).
  const planes = foldRefusalOnShow(preview) ? picks.retakePlanes : picks.planes;
  const index = placed ? picks.index : null;
  const map = placed ? (picks.picking?.map ?? null) : null;
  const sceneLine = build.status === 'built' ? build.sceneLine : null;
  const pleatLines = preview.pleatLines;
  const located = useMemo(() => {
    if (!index) return null;
    const lines = pleatLines
      ? [pleatLines.first, pleatLines.second].map((span) => span && lineThrough(...span))
      : [sceneLine];
    const drawn = lines.flatMap((line) => {
      if (!line) return [];
      const pieces = map ? foldPlacedLocatedLines(index, map, line) : null;
      if (pieces) return pieces;
      const across = foldPlacedLocatedLine(index, line);
      return across ? [across] : [];
    });
    return drawn.length ? drawn : null;
  }, [index, map, sceneLine, pleatLines]);
  const accent = inks?.accent ?? null;
  const ground = inks?.ground ?? null;
  const danger = placed && refused && inks ? inks.danger : null;

  // What moves, as the flat painter lights it: nothing while the fold is refused.
  const moving = useMemo(() => {
    if (!analysis || refused) return null;
    const hovered = hoveredFlap === null ? [] : (section?.flaps[hoveredFlap]?.faces ?? []);
    return {
      line: analysis.line,
      sign: analysis.side === 'positive' ? (1 as const) : (-1 as const),
      faces: analysis.moving,
      hovered,
    };
  }, [analysis, refused, hoveredFlap, section]);
  // The picked plane and its frame: the same for every frame the camera settles on, so the fills are too.
  const pickedPlane = index?.placed?.plane ?? null;
  const frame = index?.placed?.frame ?? null;
  const tint = useMemo<FoldPlacedToolTint | null>(() => {
    if (!placed || !scene) return null;
    const clip =
      moving && frame
        ? foldPlacedMovingClip(frame, moving.line, moving.sign, {
            kernel: foldKernelFrame(scene.spatial),
            centroid: modelCentroid(scene.spatial.render),
          })
        : null;
    return {
      walls: refused ? null : squashWalls,
      moving:
        moving && pickedPlane !== null
          ? { faces: moving.faces, hovered: moving.hovered, plane: pickedPlane, clip }
          : null,
      targets: tuck
        ? {
            listed: tuck.targets.map((target) => target.face),
            taken: [
              ...(tuck.target ? [tuck.target.face] : []),
              ...(tuck.additional?.map((target) => target.face) ?? []),
            ],
          }
        : null,
      regions,
    };
  }, [placed, scene, pickedPlane, frame, moving, tuck, squashWalls, refused, regions]);

  const faceFills = useMemo(() => {
    if (!placed) return null;
    const fills = [
      ...(foldPlacedDimFills(scene, planes, ground) ?? []),
      ...(scene && tint && accent ? foldPlacedToolFills(scene, tint, accent) : []),
      ...(foldPlacedRefusedFills(scene, refused?.faces, danger) ?? []),
    ];
    return fills.length > 0 ? fills : null;
  }, [placed, scene, planes, ground, tint, accent, refused, danger]);

  const spreadMap = picks.map;
  const held = useMemo(() => {
    if (!danger) return null;
    const lines = foldPlacedHeldLines(scene, refused?.edges, spreadMap);
    if (lines.folded.length === 0 && lines.creasePattern.length === 0) return null;
    return {
      folded: { lines: lines.folded, ink: danger },
      'crease-pattern': { lines: lines.creasePattern, ink: danger },
    };
  }, [danger, scene, refused, spreadMap]);
  const [echo, setEcho] = useState<FoldPick | null>(null);
  const [retaken, setRetaken] = useState<readonly FoldPick[] | null>(null);
  const onCreaseHover = useCallback((hit: FoldHit | null) => {
    setEcho((was) => foldHoverEcho(hit, was));
    setRetaken((was) => foldHoverRetaken(hit, was));
  }, []);
  return {
    located,
    locatedInk: danger,
    faceFills,
    held,
    echo: placed ? echo : null,
    retaken: placed ? retaken : null,
    onCreaseHover,
  };
}
