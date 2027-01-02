import type { OrigamiModel } from '../model.js';
import type {
  FoldAssignment,
  FoldProfile,
  SimulatorDiagnostics,
  SimulatorOptions,
} from '../types.js';

// Assignment letter -> edge colour code the mesh renderer expects
// (0=B, 1=M, 2=V, 3=F). Unassigned/other creases fall through to the border
// colour, matching the canvas-2D renderer.
/**
 * Textures the shared force shader samples, in the unit order both integrators
 * bind and pass them. Verlet appends `u_lastLastPosition` after these.
 */
const FORCE_SHADER_SAMPLERS = [
  'u_lastPosition',
  'u_lastVelocity',
  'u_originalPosition',
  'u_externalForces',
  'u_mass',
  'u_meta',
  'u_beamMeta',
  'u_creaseMeta',
  'u_nodeCreaseMeta',
  'u_normals',
  'u_theta',
  'u_creaseGeo',
  'u_meta2',
  'u_nodeFaceMeta',
  'u_nominalTriangles',
] as const;

import {
  assertSolverShape,
  copyFixedNodeMask,
  type SolverBackend,
  type SolverShape,
} from '../solverBackend.js';
import {
  gripParameters,
  keptRestLength,
  PULL_MOVED_CREASE_RADIANS,
  PULL_YIELD_RADIANS,
  triangleAngles,
  validatedGrip,
  validatedRay,
  type CursorRay,
  type GripParameters,
  type PullGrip,
  type PullOutcome,
  type PullSummary,
} from '../pull.js';
import { GlCore } from './glCore.js';
import {
  NORMAL_CALC,
  THETA_CALC,
  CREASE_GEO_CALC,
  VELOCITY_CALC,
  VELOCITY_CALC_POSED,
  POSITION_CALC,
  POSITION_CALC_VERLET,
  POSITION_CALC_VERLET_POSED,
  VELOCITY_CALC_VERLET,
} from './passes.js';
import type { FoldedOrder } from '../foldedOrder.js';
import {
  DEFAULT_CREASE_DEPTH_BIAS,
  MeshRenderer,
  meshTopologyFor,
  perspectiveCreaseDepthBias,
  type MeshDrawOptions,
  type MeshTopology,
  type RenderSettings,
} from './meshRenderer.js';
import { sheetExtent, type CameraUniforms } from './camera.js';
import {
  packModel,
  packBeamMeta,
  packCreaseMeta,
  timeStepFor,
  type PackedModel,
  type SolverMaterial,
} from './packing.js';

/**
 * The programs that run the shared force shader: each integrator's, aiming at
 * the fold target, and its twin for paper in a pose. All of them carry the grip.
 */
const FORCE_PROGRAMS = [
  'velocityCalc',
  'positionCalcVerlet',
  'velocityCalcPosed',
  'positionCalcVerletPosed',
] as const;

/** The force program an integrator runs, given whether the paper is posed. */
function forceProgram(
  integration: 'euler' | 'verlet',
  posed: boolean
): (typeof FORCE_PROGRAMS)[number] {
  if (integration === 'verlet') return posed ? 'positionCalcVerletPosed' : 'positionCalcVerlet';
  return posed ? 'velocityCalcPosed' : 'velocityCalc';
}

/** A pull in progress; see `pull.ts`. */
interface GpuPull {
  grip: PullGrip;
  parameters: GripParameters;
  pressTheta: Float32Array;
  /** The pose's rest angles at the press, or null when there was no pose: what cancel restores. */
  pressRest: Float32Array | null;
}

/**
 * The GPU solver: a direct WebGL2 port of upstream's dynamic solver. All state
 * lives in float textures and every step is five fragment-shader passes over
 * them; the CPU only touches positions on readback.
 *
 * It is a {@link SolverBackend}, so it drops into the same worker as
 * ReferenceSolver and is selected by the backend ladder. Correctness is defined
 * by parity against ReferenceSolver and the upstream oracle -- see the browser
 * parity tests -- not by anything asserted here.
 *
 * Supports both integrators. Euler and Verlet share the force shader and differ
 * only in how they apply it; Verlet additionally keeps a second step of position
 * history (`u_lastLastPosition`).
 */
export class WebglSolver implements SolverBackend {
  readonly id = 'webgl2';
  private readonly gl: GlCore;
  private readonly packed: PackedModel;
  private readonly nodeCount: number;
  private material: SolverMaterial;
  private foldPercent: number;
  private dt: number;
  private currentStep = 0;
  private maxStrain = 0;
  private integrationType: 'euler' | 'verlet';

  private readonly positionScratch: Float32Array;
  private readonly diagnostics: SimulatorDiagnostics;
  private readonly originalPositions: Float32Array;
  private readonly edgeRestLengths: Float32Array;
  private readonly topology: MeshTopology;
  private meshRenderer: MeshRenderer | null = null;
  /** Held until the renderer exists; see {@link setHighlightTriangles}. */
  private highlightTriangles: ArrayLike<number> | null = null;
  /** Held until the renderer exists; see {@link setEmphasisTriangles}. */
  private emphasisTriangles: ArrayLike<number> | null = null;
  /** The same, for {@link setFoldedOrder}. */
  private foldedOrder: FoldedOrder | null = null;
  private readonly edgesVertices: [number, number][];
  private readonly shortestRestLength: number;
  /** Creases aim at the rest angles thetaCalc carries, not the fold target. */
  private poseActive = false;
  /** Each edge's rest length in a kept pose; null is the sheet's. */
  private poseLengths: Float32Array | null = null;
  /** Each face's kept rest angles, laid out as `u_nominalTriangles`; null is the sheet's. */
  private poseAngles: Float32Array | null = null;
  private pull: GpuPull | null = null;

  static isSupported(canvas: HTMLCanvasElement | OffscreenCanvas): boolean {
    const probe = GlCore.create(canvas);
    if (!probe) return false;
    probe.dispose();
    return true;
  }

  /** True once this solver's GL context has gone away; every result is stale. */
  get contextLost(): boolean {
    return this.gl.contextLost;
  }

  /**
   * What the default framebuffer *actually* is, which is not always what the
   * canvas was set to.
   *
   * A browser silently clamps the drawing buffer when it cannot back the size
   * asked for — observed at 5760 for a canvas set to 16384, with no error and
   * `isContextLost()` still false. Rendering past that point draws outside the
   * buffer and reads back nothing, so anything sizing a viewport or a readback
   * has to ask here rather than trusting `canvas.width`.
   */
  get drawingBufferSize(): { width: number; height: number } {
    return {
      width: this.gl.gl.drawingBufferWidth,
      height: this.gl.gl.drawingBufferHeight,
    };
  }

  /**
   * Notify when the context is lost. The session uses this to fail the run
   * rather than let a dead solver keep reporting a settled, motionless mesh.
   */
  onContextLost(handler: () => void): () => void {
    return this.gl.onContextLost(handler);
  }

  constructor(
    canvas: HTMLCanvasElement | OffscreenCanvas,
    model: OrigamiModel,
    options: SimulatorOptions = {}
  ) {
    const gl = GlCore.create(canvas);
    if (!gl) throw new Error('WebGL2 is not available for the GPU solver');
    this.gl = gl;
    this.nodeCount = model.prepared.vertexCount;
    this.diagnostics = {
      ...model.prepared.diagnostics,
      webglAvailable: true,
      usedCpuFallback: false,
    };
    this.originalPositions = model.originalPositions;
    this.edgeRestLengths = new Float32Array(
      model.prepared.edgesVertices.map((_, index) => model.edgeRestLength(index))
    );
    this.edgesVertices = model.prepared.edgesVertices;
    this.material = {
      axialStiffness: options.axialStiffness ?? 20,
      creaseStiffness: options.creaseStiffness ?? 0.7,
      panelStiffness: options.panelStiffness ?? 0.7,
      faceStiffness: options.faceStiffness ?? 0.2,
      damping: options.damping ?? 0.45,
      timeStepScale: options.timeStepScale ?? 1,
    };
    this.integrationType = options.integrationType === 'verlet' ? 'verlet' : 'euler';
    this.foldPercent = clampPercent(options.foldPercent ?? 0);
    this.packed = packModel(model, this.material);
    // After `packed`, which owns the texture dimension the render topology
    // quotes.
    this.topology = meshTopologyFor(model.prepared, this.packed.dims.textureDim);
    this.dt = timeStepFor(this.packed, this.material);
    this.positionScratch = new Float32Array(
      this.packed.dims.textureDim * this.packed.dims.textureDim * 4
    );
    this.shortestRestLength = this.packed.beamRestLength.reduce(
      (shortest, rest) => Math.min(shortest, rest),
      Infinity
    );

    this.buildTextures();
    this.buildPrograms();
    this.uploadMaterial();
  }

  step(count: number): void {
    for (let i = 0; i < count; i += 1) this.solveStep();
    this.currentStep += count;
  }

  setFoldPercent(percent: number): void {
    this.foldPercent = clampPercent(percent);
    this.gl.setUniform('velocityCalc', 'u_creasePercent', this.foldPercent / 100, '1f');
    this.gl.setUniform('positionCalcVerlet', 'u_creasePercent', this.foldPercent / 100, '1f');
  }

  setFoldProfile(_profile: FoldProfile | null): void {
    // Fold profiles are handled by backend selection (they fall back to the
    // reference solver); the GPU path only sees the uniform-target model.
  }

  setMaterial(options: Partial<SimulatorOptions>): void {
    this.material = {
      axialStiffness: options.axialStiffness ?? this.material.axialStiffness,
      creaseStiffness: options.creaseStiffness ?? this.material.creaseStiffness,
      panelStiffness: options.panelStiffness ?? this.material.panelStiffness,
      faceStiffness: options.faceStiffness ?? this.material.faceStiffness,
      damping: options.damping ?? this.material.damping,
      timeStepScale: options.timeStepScale ?? this.material.timeStepScale,
    };
    if (options.integrationType !== undefined) {
      const next = options.integrationType === 'verlet' ? 'verlet' : 'euler';
      // Verlet integrates from two steps of history, so switching mid-solve would
      // read a stale lastLastPosition as if it were the previous step. Seeding it
      // from the current position starts the new integrator at rest instead.
      if (next !== this.integrationType && next === 'verlet') this.seedVerletHistory();
      this.integrationType = next;
    }
    if (options.foldPercent !== undefined) this.setFoldPercent(options.foldPercent);
    this.dt = timeStepFor(this.packed, this.material);
    this.uploadMaterial();
  }

  /**
   * Make lastLastPosition equal lastPosition, i.e. zero implied Verlet velocity.
   * Costs a readback, but only runs when the integrator changes or a blow-up is
   * arrested -- never per step.
   */
  private seedVerletHistory(): void {
    this.gl.updateTexture('u_lastLastPosition', this.gl.readTexture('u_lastPosition'));
  }

  reset(): void {
    this.currentStep = 0;
    const zeros = new Float32Array(this.packed.dims.textureDim * this.packed.dims.textureDim * 4);
    this.gl.updateTexture('u_position', zeros);
    this.gl.updateTexture('u_lastPosition', zeros);
    this.gl.updateTexture('u_lastLastPosition', zeros);
    this.gl.updateTexture('u_velocity', zeros);
    this.gl.updateTexture('u_lastVelocity', zeros);
    this.gl.updateTexture('u_theta', this.packed.thetaInit);
    this.gl.updateTexture('u_lastTheta', this.packed.thetaInit);
    this.releasePose();
  }

  beginPull(grip: PullGrip): void {
    const valid = validatedGrip(grip, this.nodeCount);
    if (this.pull) this.endPull('cancel');
    const creases = this.packed.dims.creases;
    const thetas = this.gl.readTexture('u_lastTheta');
    const pullData = new Float32Array(
      this.packed.dims.textureDimCreases * this.packed.dims.textureDimCreases * 4
    );
    const pressTheta = new Float32Array(creases);
    const pressRest = this.poseActive ? new Float32Array(creases) : null;
    // The fold target exactly as velocityCalc forms it, in float32, so taking a
    // pose from it changes no crease's aim and a press moves nothing.
    const percent = Math.fround(this.foldPercent / 100);
    for (let crease = 0; crease < creases; crease += 1) {
      const theta = thetas[crease * 4]!;
      const rest = this.poseActive
        ? thetas[crease * 4 + 1]!
        : Math.fround(this.packed.creaseTargetRadians[crease]! * percent);
      if (pressRest) pressRest[crease] = rest;
      thetas[crease * 4 + 1] = rest;
      pullData[crease * 4] = theta - rest;
      pullData[crease * 4 + 1] = this.packed.creaseIsFlat[crease] ? 0 : 1;
      pressTheta[crease] = theta;
    }
    if (!this.poseActive) this.gl.updateTexture('u_lastTheta', thetas);
    this.gl.updateTexture('u_creasePull', pullData);
    this.pull = { grip: valid, parameters: this.gripParametersFor(valid), pressTheta, pressRest };
    this.setPose(true);
    this.uploadGrip();
  }

  movePull(ray: CursorRay): void {
    if (!this.pull) return;
    this.pull.grip = { ...this.pull.grip, ray: validatedRay(ray) };
    this.uploadGrip();
  }

  endPull(outcome: PullOutcome): PullSummary {
    const pull = this.pull;
    if (!pull) return { movedCreases: 0 };
    this.pull = null;
    this.uploadGrip();
    if (outcome === 'cancel') {
      if (pull.pressRest) this.writeRestAngles((_, crease) => pull.pressRest![crease]!);
      else this.setPose(false);
      return { movedCreases: 0 };
    }
    let movedCreases = 0;
    this.writeRestAngles((theta, crease) => {
      if (
        !this.packed.creaseIsFlat[crease] &&
        Math.abs(theta - pull.pressTheta[crease]!) > PULL_MOVED_CREASE_RADIANS
      ) {
        movedCreases += 1;
      }
      return theta;
    });
    this.keepInPlaneShape();
    return { movedCreases };
  }

  releasePose(): void {
    if (this.pull) {
      this.pull = null;
      this.uploadGrip();
    }
    this.setPose(false);
    if (this.poseLengths) {
      this.poseLengths = null;
      this.gl.updateTexture('u_beamMeta', packBeamMeta(this.packed, this.material));
    }
    if (this.poseAngles) {
      this.poseAngles = null;
      this.gl.updateTexture('u_nominalTriangles', this.packed.nominalTriangles);
    }
  }

  get posed(): boolean {
    return this.poseActive;
  }

  get pulling(): boolean {
    return this.pull !== null;
  }

  /** Set every crease's rest angle, given its current angle and index. */
  private writeRestAngles(rest: (theta: number, crease: number) => number): void {
    const thetas = this.gl.readTexture('u_lastTheta');
    for (let crease = 0; crease < this.packed.dims.creases; crease += 1) {
      thetas[crease * 4 + 1] = rest(thetas[crease * 4]!, crease);
    }
    this.gl.updateTexture('u_lastTheta', thetas);
  }

  /**
   * The edge lengths and face angles of the shape as it is become the paper's
   * rest state. `positions` when the caller already has them, as a restore
   * does; otherwise they are read back.
   */
  private keepInPlaneShape(known?: Float32Array): void {
    const positions = known ?? new Float32Array(this.nodeCount * 3);
    if (!known) this.readPositions(positions);
    const point = (node: number): [number, number, number] => [
      positions[node * 3]!,
      positions[node * 3 + 1]!,
      positions[node * 3 + 2]!,
    ];
    const lengths = new Float32Array(this.edgesVertices.length);
    this.edgesVertices.forEach(([a, b], edge) => {
      const pa = point(a);
      const pb = point(b);
      const current = Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]);
      lengths[edge] = keptRestLength(current, Math.max(1e-6, this.edgeRestLengths[edge]!));
    });
    const angles = this.packed.nominalTriangles.slice();
    for (let face = 0; face < this.packed.dims.faces; face += 1) {
      const corners = this.packed.faceVertexIndices;
      const [a, b, c] = triangleAngles(
        point(corners[face * 4]!),
        point(corners[face * 4 + 1]!),
        point(corners[face * 4 + 2]!)
      );
      angles[face * 4] = a;
      angles[face * 4 + 1] = b;
      angles[face * 4 + 2] = c;
    }
    this.poseLengths = lengths;
    this.poseAngles = angles;
    this.gl.updateTexture('u_beamMeta', packBeamMeta(this.packed, this.material, lengths));
    this.gl.updateTexture('u_nominalTriangles', angles);
  }

  private setPose(posed: boolean): void {
    this.poseActive = posed;
    this.gl.setUniform('thetaCalc', 'u_posed', posed ? 1 : 0, '1i');
  }

  /** The grip's uniforms, or switch it off when there is no pull. */
  private uploadGrip(): void {
    const pull = this.pull;
    this.gl.setUniform('thetaCalc', 'u_pulling', pull ? 1 : 0, '1i');
    for (const program of FORCE_PROGRAMS) {
      this.gl.setUniform(program, 'u_gripActive', pull ? 1 : 0, '1i');
      if (!pull) continue;
      const { grip, parameters } = pull;
      this.gl.setUniform(program, 'u_gripNodes', [...grip.nodes], '3f');
      this.gl.setUniform(program, 'u_gripWeights', [...grip.weights], '3f');
      this.gl.setUniform(program, 'u_gripRayOrigin', [...grip.ray.origin], '3f');
      this.gl.setUniform(program, 'u_gripRayDir', [...grip.ray.direction], '3f');
      this.gl.setUniform(program, 'u_gripStiffness', parameters.stiffness, '1f');
      this.gl.setUniform(program, 'u_gripDamping', parameters.damping, '1f');
      this.gl.setUniform(program, 'u_gripMaxForce', parameters.maxForce, '1f');
      this.gl.setUniform(program, 'u_gripBias', parameters.bias, '1f');
    }
  }

  private gripParametersFor(grip: PullGrip): GripParameters {
    return gripParameters(this.material.axialStiffness, this.shortestRestLength, grip.weights);
  }

  setFixedNodes(mask: Uint8Array | null): void {
    const fixed = copyFixedNodeMask(mask, this.nodeCount);
    // Upstream's `updateFixed`: the flag rides in `u_mass.y`, which every
    // integrating pass already reads. Padding texels are never fixed — no pass
    // reads them as nodes.
    for (let i = 0; i < this.nodeCount; i += 1) {
      this.packed.mass[i * 4 + 1] = fixed?.[i] ? 1 : 0;
    }
    this.gl.updateTexture('u_mass', this.packed.mass);
  }

  arrestDynamics(): void {
    // Zero only the velocity textures; positions and crease angles are kept, so
    // the fold state survives -- we are draining kinetic energy, not resetting.
    const zeros = new Float32Array(this.packed.dims.textureDim * this.packed.dims.textureDim * 4);
    this.gl.updateTexture('u_velocity', zeros);
    this.gl.updateTexture('u_lastVelocity', zeros);
    // Verlet carries its velocity implicitly, as the gap between the last two
    // positions -- zeroing the velocity texture alone would not slow it at all.
    if (this.integrationType === 'verlet') this.seedVerletHistory();
  }

  readPositions(into: Float32Array): number {
    // The texture stores relative displacement; absolute = original + relative,
    // the same convention ReferenceSolver uses.
    const raw = this.gl.readTexture('u_lastPosition');
    const count = Math.min(into.length, this.nodeCount * 3);
    for (let i = 0; i < count / 3; i += 1) {
      into[i * 3] = (this.originalPositions[i * 3] ?? 0) + raw[i * 4]!;
      into[i * 3 + 1] = (this.originalPositions[i * 3 + 1] ?? 0) + raw[i * 4 + 1]!;
      into[i * 3 + 2] = (this.originalPositions[i * 3 + 2] ?? 0) + raw[i * 4 + 2]!;
    }
    return count;
  }

  readShape(into: SolverShape): void {
    assertSolverShape(into, this.nodeCount, this.packed.dims.creases);
    // Two readbacks, one per texture: the displacements the next step
    // integrates from, and the angles thetaCalc unwraps against.
    const offsets = this.gl.readTexture('u_lastPosition');
    for (let node = 0; node < this.nodeCount; node += 1) {
      into.offsets[node * 3] = offsets[node * 4]!;
      into.offsets[node * 3 + 1] = offsets[node * 4 + 1]!;
      into.offsets[node * 3 + 2] = offsets[node * 4 + 2]!;
    }
    const thetas = this.gl.readTexture('u_lastTheta');
    for (let crease = 0; crease < this.packed.dims.creases; crease += 1)
      into.theta[crease] = thetas[crease * 4]!;
  }

  writeShape(shape: SolverShape, keep: boolean): void {
    assertSolverShape(shape, this.nodeCount, this.packed.dims.creases);
    this.releasePose();
    const { textureDim } = this.packed.dims;
    // Every step of history at the shape, as the reference does: equal history
    // is a node at rest, under either integrator.
    const offsets = new Float32Array(textureDim * textureDim * 4);
    const positions = new Float32Array(this.nodeCount * 3);
    for (let node = 0; node < this.nodeCount; node += 1) {
      for (let axis = 0; axis < 3; axis += 1) {
        const offset = shape.offsets[node * 3 + axis]!;
        offsets[node * 4 + axis] = offset;
        positions[node * 3 + axis] = (this.originalPositions[node * 3 + axis] ?? 0) + offset;
      }
    }
    this.gl.updateTexture('u_position', offsets);
    this.gl.updateTexture('u_lastPosition', offsets);
    this.gl.updateTexture('u_lastLastPosition', offsets);
    const still = new Float32Array(textureDim * textureDim * 4);
    this.gl.updateTexture('u_velocity', still);
    this.gl.updateTexture('u_lastVelocity', still);
    // Channel 0 is the angle thetaCalc unwraps against, channel 1 a posed
    // crease's rest angle; 2 and 3 are the crease's faces, kept as packed.
    const thetas = this.packed.thetaInit.slice();
    for (let crease = 0; crease < this.packed.dims.creases; crease += 1) {
      thetas[crease * 4] = shape.theta[crease]!;
      thetas[crease * 4 + 1] = keep ? shape.theta[crease]! : 0;
    }
    this.gl.updateTexture('u_theta', thetas);
    this.gl.updateTexture('u_lastTheta', thetas);
    // Normals are recomputed from the positions as the first pass of every
    // step, so none are kept to write here.
    if (!keep) return;
    this.keepInPlaneShape(positions);
    this.setPose(true);
  }

  readColors(into: Float32Array): number {
    // Strain colouring is a CPU convenience for the renderer; recompute it from
    // the current positions rather than adding a GPU pass for it.
    this.readPositions(this.positionScratch.subarray(0, this.nodeCount * 3));
    into.fill(0.75);
    return Math.min(into.length, this.nodeCount * 3);
  }

  readStrain(into: Float32Array): number {
    // The same channel the face shader samples for its strain colouring:
    // velocityCalc stores each node's mean axial strain in the velocity alpha.
    // Reading it back stalls the pipeline, which is why nothing on the
    // interactive path calls this -- an export click can afford it.
    const raw = this.gl.readTexture('u_lastVelocity');
    const count = Math.min(into.length, this.nodeCount);
    for (let i = 0; i < count; i += 1) {
      into[i] = raw[i * 4 + 3]!;
    }
    return count;
  }

  readDiagnostics(): SimulatorDiagnostics {
    return { ...this.diagnostics, maxNodalStrain: this.maxStrain };
  }

  maxVelocity(): number {
    // The velocity texture's alpha channel holds each node's error term, which
    // velocityCalc computes as its mean axial (edge) strain -- so this one
    // readback yields both max velocity (for convergence) and max strain (for
    // the diagnostics readout), with no extra GPU stall.
    const raw = this.gl.readTexture('u_lastVelocity');
    let max = 0;
    let maxStrain = 0;
    // A NaN never satisfies `>`, so comparing naively would silently swallow it
    // and report a blown-up model as velocity 0 -- i.e. *converged*, leaving the
    // simulation stopped on an invisible NaN mesh. Track it explicitly instead so
    // the caller can see the instability.
    let nonFinite = false;
    for (let i = 0; i < this.nodeCount; i += 1) {
      for (let axis = 0; axis < 3; axis += 1) {
        const value = Math.abs(raw[i * 4 + axis]!);
        if (!Number.isFinite(value)) nonFinite = true;
        else if (value > max) max = value;
      }
      const strain = raw[i * 4 + 3]!;
      if (!Number.isFinite(strain)) nonFinite = true;
      else if (strain > maxStrain) maxStrain = strain;
    }
    this.maxStrain = nonFinite ? Number.NaN : maxStrain;
    return nonFinite ? Number.NaN : max;
  }

  get stepCount(): number {
    return this.currentStep;
  }

  get vertexCount(): number {
    return this.nodeCount;
  }

  /**
   * Draw the mesh straight from the position texture into `target` (null = the
   * context's own canvas). Zero readback: the vertex shader `texelFetch`es the
   * live positions, so nothing crosses to the CPU. The renderer shares this
   * solver's GL context, so it must be called on the same thread the solver
   * runs on.
   */
  render(
    camera: CameraUniforms,
    settings: RenderSettings,
    target: WebGLFramebuffer | null = null,
    options: MeshDrawOptions = {}
  ): void {
    const creaseDepthBias = perspectiveCreaseDepthBias(
      settings.creaseDepthBias ?? DEFAULT_CREASE_DEPTH_BIAS,
      camera
    );
    this.renderer().render(camera, { ...settings, creaseDepthBias }, target, options);
  }

  /**
   * The triangles a frame drawn with `highlight` tints — the pinned faces. Held
   * here as well as handed on, because the renderer is only built by the first
   * frame and the triangles can arrive before it.
   */
  setHighlightTriangles(triangles: ArrayLike<number> | null): void {
    this.highlightTriangles = triangles;
    this.meshRenderer?.setHighlightTriangles(triangles);
  }

  /**
   * The triangles a frame drawn with `highlight` draws over every layer — a pin
   * the user is pointing at. Held as the highlight is; see
   * {@link MeshRenderer.setEmphasisTriangles}.
   */
  setEmphasisTriangles(triangles: ArrayLike<number> | null): void {
    this.emphasisTriangles = triangles;
    this.meshRenderer?.setEmphasisTriangles(triangles);
  }

  /** Draw every frame in the order of the finished flat fold, or by depth alone for null. Held as the highlight is. */
  setFoldedOrder(order: FoldedOrder | null): void {
    this.foldedOrder = order;
    this.meshRenderer?.setFoldedOrder(order);
  }

  private renderer(): MeshRenderer {
    if (!this.meshRenderer) {
      // The sheet's extent is what the style's erode is a fraction of; the
      // rest positions are the unfolded sheet.
      this.meshRenderer = new MeshRenderer(this.gl, this.topology, {
        sheet: sheetExtent(this.originalPositions),
        simulated: true,
      });
      this.meshRenderer.setHighlightTriangles(this.highlightTriangles);
      this.meshRenderer.setEmphasisTriangles(this.emphasisTriangles);
      this.meshRenderer.setFoldedOrder(this.foldedOrder);
    }
    return this.meshRenderer;
  }

  /**
   * Render to an offscreen `width`×`height` RGBA8 buffer and read it back. For
   * headless use (tests, thumbnails) where there is no visible canvas — the
   * interactive path renders straight to the canvas via {@link render} with no
   * readback. Returns RGBA rows top-to-bottom.
   */
  renderToImage(
    camera: CameraUniforms,
    settings: RenderSettings,
    width: number,
    height: number,
    options: MeshDrawOptions = {}
  ): Uint8Array {
    const gl = this.gl.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, width, height);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('Offscreen render target is incomplete');
    }

    this.render({ ...camera, width, height }, settings, framebuffer, options);

    const pixels = new Uint8Array(width * height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteRenderbuffer(depth);
    gl.deleteTexture(texture);
    return pixels;
  }

  dispose(): void {
    this.meshRenderer?.dispose();
    this.gl.dispose();
  }

  private solveStep(): void {
    const gl = this.gl;

    // normalCalc over faces
    gl.step(
      'normalCalc',
      ['u_faceVertexIndices', 'u_lastPosition', 'u_originalPosition'],
      'u_normals'
    );
    // thetaCalc over creases (accumulator ping-pong)
    gl.step(
      'thetaCalc',
      [
        'u_normals',
        'u_lastTheta',
        'u_creaseVectors',
        'u_lastPosition',
        'u_originalPosition',
        'u_creasePull',
      ],
      'u_theta'
    );
    // updateCreaseGeo over creases
    gl.step(
      'updateCreaseGeo',
      ['u_lastPosition', 'u_originalPosition', 'u_creaseMeta2'],
      'u_creaseGeo'
    );
    if (this.integrationType === 'verlet') {
      // positionCalcVerlet integrates the force straight into position from two
      // steps of history; velocityCalcVerlet then derives velocity from how far it
      // moved. Same force shader as Euler, different final line.
      gl.step(
        forceProgram('verlet', this.poseActive),
        [...FORCE_SHADER_SAMPLERS, 'u_lastLastPosition'],
        'u_position'
      );
      gl.step('velocityCalcVerlet', ['u_position', 'u_lastPosition', 'u_mass'], 'u_velocity');
      // Age the history: this step's "last" becomes "lastLast", and the swap below
      // makes the new position "last". Matches upstream's swap order.
      gl.swap('u_lastPosition', 'u_lastLastPosition');
    } else {
      gl.step(forceProgram('euler', this.poseActive), [...FORCE_SHADER_SAMPLERS], 'u_velocity');
      gl.step('positionCalc', ['u_velocity', 'u_lastPosition', 'u_mass'], 'u_position');
    }

    gl.swap('u_theta', 'u_lastTheta');
    gl.swap('u_velocity', 'u_lastVelocity');
    gl.swap('u_position', 'u_lastPosition');
  }

  private buildTextures(): void {
    const gl = this.gl;
    const dims = this.packed.dims;
    const nodeSpec = { width: dims.textureDim, height: dims.textureDim };
    const creaseSpec = { width: dims.textureDimCreases, height: dims.textureDimCreases };
    const zeros = (size: number) => new Float32Array(size * size * 4);

    // Static
    gl.createTexture('u_originalPosition', { ...nodeSpec, data: this.packed.originalPosition });
    gl.createTexture('u_mass', { ...nodeSpec, data: this.packed.mass });
    gl.createTexture('u_externalForces', { ...nodeSpec, data: this.packed.externalForces });
    gl.createTexture('u_meta', { ...nodeSpec, data: this.packed.meta });
    gl.createTexture('u_meta2', { ...nodeSpec, data: this.packed.meta2 });
    gl.createTexture('u_nodeCreaseMeta', {
      width: dims.textureDimNodeCreases,
      height: dims.textureDimNodeCreases,
      data: this.packed.nodeCreaseMeta,
    });
    gl.createTexture('u_nodeFaceMeta', {
      width: dims.textureDimNodeFaces,
      height: dims.textureDimNodeFaces,
      data: this.packed.nodeFaceMeta,
    });
    gl.createTexture('u_faceVertexIndices', {
      width: dims.textureDimFaces,
      height: dims.textureDimFaces,
      data: this.packed.faceVertexIndices,
    });
    gl.createTexture('u_nominalTriangles', {
      width: dims.textureDimFaces,
      height: dims.textureDimFaces,
      data: this.packed.nominalTriangles,
    });
    gl.createTexture('u_creaseMeta2', { ...creaseSpec, data: this.packed.creaseMeta2 });
    gl.createTexture('u_creaseVectors', { ...creaseSpec, data: this.packed.creaseVectors });

    // Material-dependent (rebuilt on setMaterial)
    gl.createTexture('u_beamMeta', {
      width: dims.textureDimEdges,
      height: dims.textureDimEdges,
      data: packBeamMeta(this.packed, this.material),
    });
    gl.createTexture('u_creaseMeta', {
      ...creaseSpec,
      data: packCreaseMeta(this.packed, this.material),
    });

    // Ping-pong state
    gl.createTexture('u_position', { ...nodeSpec, data: zeros(dims.textureDim) });
    gl.createTexture('u_lastPosition', { ...nodeSpec, data: zeros(dims.textureDim) });
    // Verlet's second step of history. Allocated always; only the Verlet path reads it.
    gl.createTexture('u_lastLastPosition', { ...nodeSpec, data: zeros(dims.textureDim) });
    gl.createTexture('u_velocity', { ...nodeSpec, data: zeros(dims.textureDim) });
    gl.createTexture('u_lastVelocity', { ...nodeSpec, data: zeros(dims.textureDim) });
    gl.createTexture('u_normals', {
      width: dims.textureDimFaces,
      height: dims.textureDimFaces,
      data: zeros(dims.textureDimFaces),
    });
    gl.createTexture('u_creaseGeo', { ...creaseSpec, data: zeros(dims.textureDimCreases) });
    gl.createTexture('u_theta', { ...creaseSpec, data: this.packed.thetaInit });
    gl.createTexture('u_lastTheta', { ...creaseSpec, data: this.packed.thetaInit });
    // A pull's per-crease state, read only by thetaCalc; see `beginPull`.
    gl.createTexture('u_creasePull', { ...creaseSpec, data: zeros(dims.textureDimCreases) });
  }

  private buildPrograms(): void {
    const gl = this.gl;
    const dims = this.packed.dims;

    gl.createProgram('normalCalc', NORMAL_CALC);
    gl.createProgram('thetaCalc', THETA_CALC);
    gl.createProgram('updateCreaseGeo', CREASE_GEO_CALC);
    gl.createProgram('velocityCalc', VELOCITY_CALC);
    gl.createProgram('velocityCalcPosed', VELOCITY_CALC_POSED);
    gl.createProgram('positionCalc', POSITION_CALC);
    gl.createProgram('positionCalcVerlet', POSITION_CALC_VERLET);
    gl.createProgram('positionCalcVerletPosed', POSITION_CALC_VERLET_POSED);
    gl.createProgram('velocityCalcVerlet', VELOCITY_CALC_VERLET);

    // Bind every sampler to a texture unit, matching the input order in `step`.
    const bind = (program: string, samplers: string[]) =>
      samplers.forEach((name, unit) => gl.setUniform(program, name, unit, '1i'));

    bind('normalCalc', ['u_faceVertexIndices', 'u_lastPosition', 'u_originalPosition']);
    gl.setUniform('normalCalc', 'u_textureDim', [dims.textureDim, dims.textureDim], '2f');
    gl.setUniform(
      'normalCalc',
      'u_textureDimFaces',
      [dims.textureDimFaces, dims.textureDimFaces],
      '2f'
    );

    bind('thetaCalc', [
      'u_normals',
      'u_lastTheta',
      'u_creaseVectors',
      'u_lastPosition',
      'u_originalPosition',
      'u_creasePull',
    ]);
    gl.setUniform('thetaCalc', 'u_yield', PULL_YIELD_RADIANS, '1f');
    gl.setUniform('thetaCalc', 'u_textureDim', [dims.textureDim, dims.textureDim], '2f');
    gl.setUniform(
      'thetaCalc',
      'u_textureDimFaces',
      [dims.textureDimFaces, dims.textureDimFaces],
      '2f'
    );
    gl.setUniform(
      'thetaCalc',
      'u_textureDimCreases',
      [dims.textureDimCreases, dims.textureDimCreases],
      '2f'
    );

    bind('updateCreaseGeo', ['u_lastPosition', 'u_originalPosition', 'u_creaseMeta2']);
    gl.setUniform('updateCreaseGeo', 'u_textureDim', [dims.textureDim, dims.textureDim], '2f');
    gl.setUniform(
      'updateCreaseGeo',
      'u_textureDimCreases',
      [dims.textureDimCreases, dims.textureDimCreases],
      '2f'
    );

    // Euler's velocityCalc and Verlet's positionCalcVerlet share the force shader,
    // so they take the same inputs and dimension uniforms. Configure both from one
    // place; a program that drifted would compute a different force.
    for (const program of FORCE_PROGRAMS) {
      const samplers: string[] = [...FORCE_SHADER_SAMPLERS];
      // Verlet reads one extra texture; it must be the last unit so the shared
      // units line up with the step() input order below.
      if (program === 'positionCalcVerlet' || program === 'positionCalcVerletPosed')
        samplers.push('u_lastLastPosition');
      bind(program, samplers);
      gl.setUniform(program, 'u_textureDim', [dims.textureDim, dims.textureDim], '2f');
      gl.setUniform(
        program,
        'u_textureDimEdges',
        [dims.textureDimEdges, dims.textureDimEdges],
        '2f'
      );
      gl.setUniform(
        program,
        'u_textureDimFaces',
        [dims.textureDimFaces, dims.textureDimFaces],
        '2f'
      );
      gl.setUniform(
        program,
        'u_textureDimCreases',
        [dims.textureDimCreases, dims.textureDimCreases],
        '2f'
      );
      gl.setUniform(
        program,
        'u_textureDimNodeCreases',
        [dims.textureDimNodeCreases, dims.textureDimNodeCreases],
        '2f'
      );
      gl.setUniform(
        program,
        'u_textureDimNodeFaces',
        [dims.textureDimNodeFaces, dims.textureDimNodeFaces],
        '2f'
      );
      gl.setUniform(program, 'u_calcFaceStrain', 0, '1i');
    }

    bind('velocityCalcVerlet', ['u_position', 'u_lastPosition', 'u_mass']);
    gl.setUniform('velocityCalcVerlet', 'u_textureDim', [dims.textureDim, dims.textureDim], '2f');

    bind('positionCalc', ['u_velocity', 'u_lastPosition', 'u_mass']);
    gl.setUniform('positionCalc', 'u_textureDim', [dims.textureDim, dims.textureDim], '2f');
  }

  private uploadMaterial(): void {
    const gl = this.gl;
    gl.updateTexture('u_beamMeta', packBeamMeta(this.packed, this.material, this.poseLengths));
    gl.updateTexture('u_creaseMeta', packCreaseMeta(this.packed, this.material));
    if (this.pull) {
      this.pull.parameters = this.gripParametersFor(this.pull.grip);
      this.uploadGrip();
    }
    for (const program of FORCE_PROGRAMS) {
      gl.setUniform(program, 'u_dt', this.dt, '1f');
      gl.setUniform(program, 'u_axialStiffness', this.material.axialStiffness, '1f');
      gl.setUniform(program, 'u_faceStiffness', this.material.faceStiffness, '1f');
      gl.setUniform(program, 'u_creasePercent', this.foldPercent / 100, '1f');
    }
    gl.setUniform('positionCalc', 'u_dt', this.dt, '1f');
    gl.setUniform('velocityCalcVerlet', 'u_dt', this.dt, '1f');
  }
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 100 ? 100 : value;
}
