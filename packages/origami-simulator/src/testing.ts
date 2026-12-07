import type { FoldDocument } from './types.js';
import type { CameraUniforms } from './webgl/camera.js';

/** Where a vertex shader put a point: frame pixels (origin top-left) and NDC depth. */
export interface ShaderScreenPoint {
  x: number;
  y: number;
  /** NDC z after the divide: what the depth test compares, smaller is nearer. */
  depth: number;
}

/**
 * The mesh renderer's vertex projection run as JS, in float32, so a test can
 * hold the CPU's projection (`projectViewPoint`, and everything built on it)
 * to what the GPU draws. WebGL2 does not exist in Node; this is the shader's
 * arithmetic transcribed line for line, and `projectionParity.test.ts` pins
 * each transcribed line against the GLSL so the two cannot drift apart.
 *
 * - `pass: 'face'` is `FACE_VERT`: with `perspectiveDepth` (the spatial
 *   paper's renderer option) the homogeneous `gl_Position`, else `toNdc`.
 * - `pass: 'edge'` is `EDGE_VERT` at a ribbon's centre line: `toNdc` into
 *   pixels and back, before the ribbon's width, erode and near/far cut.
 *
 * `displacement` and `displacementScale` are the spread uniform (D17 of the
 * 3D folds plan): the shader places a vertex at `scale · displacement + rest`.
 * Test support only; nothing draws with it.
 */
export function shaderScreenPoint(
  rest: readonly [number, number, number],
  camera: CameraUniforms,
  options: {
    pass?: 'face' | 'edge';
    perspectiveDepth?: boolean;
    displacement?: readonly [number, number, number];
    displacementScale?: number;
  } = {}
): ShaderScreenPoint {
  const f = Math.fround;
  const scaleBy = f(options.displacementScale ?? 1);
  const displacement = options.displacement ?? [0, 0, 0];
  // fetchPosition: u_displacementScale * lastPosition + originalPosition.
  const world = [0, 1, 2].map((i) => f(f(scaleBy * f(displacement[i]!)) + f(rest[i]!)));
  // toView: u_view * (world - u_center), u_view uploaded transposed.
  const relative = [0, 1, 2].map((i) => f(world[i]! - f(camera.center[i]!)));
  const m = camera.rotation.map(f);
  const view = [0, 1, 2].map((row) =>
    f(
      f(f(m[row * 3]! * relative[0]!) + f(m[row * 3 + 1]! * relative[1]!)) +
        f(m[row * 3 + 2]! * relative[2]!)
    )
  ) as [number, number, number];
  const width = f(camera.width);
  const height = f(camera.height);
  const halfWidth = f(width * 0.5);
  const halfHeight = f(height * 0.5);
  const camDist = f(camera.camDist);
  const scale = f(camera.scale);
  const [px, py] = (camera.principal ?? [0, 0]).map(f) as [number, number];
  const shifted = px !== 0 || py !== 0;
  // principalNdc: vec2(u_principal.x, -u_principal.y) / (u_viewport * 0.5).
  const principalNdc = [f(px / halfWidth), f(-py / halfHeight)];
  // toNdc: view.x*persp*u_scale/(u_viewport.x*0.5), then the principal shift.
  const toNdc = (v: readonly number[]): [number, number] => {
    const persp = f(camDist / Math.max(f(camDist - v[2]!), f(0.001)));
    const ndc: [number, number] = [
      f(f(f(v[0]! * persp) * scale) / halfWidth),
      f(f(f(v[1]! * persp) * scale) / halfHeight),
    ];
    return shifted ? [f(ndc[0] + principalNdc[0]!), f(ndc[1] + principalNdc[1]!)] : ndc;
  };
  const near = f(camDist * f(0.1));
  const far = f(camDist + f(2 * f(camera.depthRange)));
  const depthA = f(f(far + near) / f(far - near));
  const depthB = f(f(f(2 * far) * near) / f(far - near));
  // toNdcDepth, both branches.
  const toNdcDepth = (depth: number, perspectiveDepth: boolean): number =>
    perspectiveDepth
      ? f(
          depthA -
            f(f(f(2 * far) * near) / f(f(far - near) * Math.max(f(camDist - depth), f(0.001))))
        )
      : Math.min(1, Math.max(-1, f(-depth / f(camera.depthRange))));
  const perspectiveDepth = options.perspectiveDepth ?? false;
  let ndc: [number, number];
  let depth: number;
  if ((options.pass ?? 'face') === 'edge') {
    // pxA = toNdc(viewA) * halfViewport; gl_Position = pxThis / halfViewport.
    const ndcA = toNdc(view);
    ndc = [f(f(ndcA[0] * halfWidth) / halfWidth), f(f(ndcA[1] * halfHeight) / halfHeight)];
    depth = toNdcDepth(view[2], perspectiveDepth);
  } else if (perspectiveDepth) {
    // gl_Position = vec4(clip, z, w), clip shifted by principalNdc · w.
    const w = f(camDist - view[2]);
    // view.xy * u_camDist * u_scale / (u_viewport * 0.5)
    let clip = [
      f(f(f(view[0] * camDist) * scale) / halfWidth),
      f(f(f(view[1] * camDist) * scale) / halfHeight),
    ];
    if (shifted)
      clip = [f(clip[0]! + f(principalNdc[0]! * w)), f(clip[1]! + f(principalNdc[1]! * w))];
    const z = f(f(depthA * w) - depthB);
    ndc = [f(clip[0]! / w), f(clip[1]! / w)];
    depth = f(z / w);
  } else {
    ndc = toNdc(view);
    depth = toNdcDepth(view[2], false);
  }
  // The viewport transform, then the crop's flip to a top-left origin.
  return {
    x: (ndc[0] + 1) * halfWidth,
    y: (1 - ndc[1]) * halfHeight,
    depth,
  };
}

export function makeBookFoldFixture(): FoldDocument {
  return {
    file_spec: 1.2,
    frame_classes: ['creasePattern'],
    vertices_coords: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    edges_vertices: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 2],
    ],
    edges_assignment: ['B', 'B', 'B', 'B', 'M'],
    edges_foldAngle: [null, null, null, null, -180],
    faces_vertices: [
      [0, 1, 2],
      [0, 2, 3],
    ],
  };
}

export function maxPositionDelta(a: Float32Array, b: Float32Array): number {
  let max = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    max = Math.max(max, Math.abs(a[i] - b[i]));
  }
  return max;
}

export * from './testingGl.js';
export * from './testingGlRaster.js';
