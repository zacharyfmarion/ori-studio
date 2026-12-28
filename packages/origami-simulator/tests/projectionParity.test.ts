import { describe, expect, it } from 'vitest';
import {
  cameraUniforms,
  projectViewPoint,
  toViewSpace,
  type CameraUniforms,
} from '../src/webgl/camera.js';
import {
  EDGE_VERT,
  FACE_VERT,
  SEEN_EDGE_VERT,
  SIMULATED_FACE_VERT,
} from '../src/webgl/meshRenderer.js';
import { LOOK_VERT } from '../src/webgl/seenPaper.js';
import { shaderScreenPoint } from '../src/testing.js';

/**
 * The CPU projection and the GPU's, held to one another.
 *
 * Everything that answers "where is this drawn" on the CPU — picks, overlays,
 * the vector picture, the canvas-2D fallback — goes through
 * `projectViewPoint`, and the GPU draws through the vertex shaders. WebGL2
 * does not exist in Node, so the shaders' projection is run as JS
 * (`shaderScreenPoint`, in float32) and the lines it transcribes are pinned
 * here against the GLSL: a change to either side that the other does not make
 * fails one of the two halves.
 */
describe('the vertex shaders say what shaderScreenPoint transcribes', () => {
  it('projects through the view, the perspective divide and the principal shift', () => {
    for (const stage of [FACE_VERT, SIMULATED_FACE_VERT, EDGE_VERT, SEEN_EDGE_VERT, LOOK_VERT]) {
      expect(stage).toContain('return u_view * (world - u_center);');
      expect(stage).toContain('float persp = u_camDist / max(u_camDist - view.z, 0.001);');
      expect(stage).toContain('view.x*persp*u_scale/(u_viewport.x*0.5),');
      expect(stage).toContain('view.y*persp*u_scale/(u_viewport.y*0.5)');
      expect(stage).toContain('return vec2(u_principal.x, -u_principal.y) / (u_viewport * 0.5);');
      expect(stage).toContain('return u_principal == vec2(0.0) ? ndc : ndc + principalNdc();');
      expect(stage).toContain(
        'return (far + near) / (far - near) - 2.0 * far * near / ((far - near) * max(u_camDist - depth, 0.001));'
      );
      expect(stage).toContain('return clamp(-depth/u_depthRange, -1.0, 1.0);');
      expect(stage).toContain(
        'return u_displacementScale * texelFetch(u_lastPosition, texel, 0).xyz + texelFetch(u_originalPosition, texel, 0).xyz;'
      );
    }
  });

  it('places a face vertex homogeneously under perspective depth, shifted by w', () => {
    for (const stage of [FACE_VERT, SIMULATED_FACE_VERT]) {
      expect(stage).toContain('gl_Position = vec4(toNdc(view), toNdcDepth(view.z), 1.0);');
      expect(stage).toContain('float w = u_camDist - view.z;');
      expect(stage).toContain('vec2 clip = view.xy * u_camDist * u_scale / (u_viewport * 0.5);');
      expect(stage).toContain('if (u_principal != vec2(0.0)) clip += principalNdc() * w;');
      expect(stage).toContain(
        'gl_Position = vec4(clip, (far + near) / (far - near) * w - 2.0 * far * near / (far - near), w);'
      );
    }
  });

  it('places a crease ribbon from toNdc in pixels', () => {
    for (const stage of [EDGE_VERT, SEEN_EDGE_VERT]) {
      expect(stage).toContain('vec2 pxA = toNdc(viewA) * halfViewport;');
      expect(stage).toContain(
        'gl_Position = vec4((pxThis + offsetPx) / halfViewport, depth, 1.0);'
      );
    }
  });

  it('looks at a frame’s paper where the frame has it', () => {
    expect(LOOK_VERT).toContain('gl_Position = vec4(toNdc(view), toNdcDepth(view.z), 1.0);');
  });
});

describe('the CPU projects where the GPU draws', () => {
  const views = [
    { yaw: 0, pitch: 0, zoom: 1 },
    { yaw: Math.PI / 4, pitch: -0.955, zoom: 1 },
    { yaw: 0.7, pitch: 0.38, zoom: 1.6 },
    { yaw: -2.1, pitch: -0.9, zoom: 0.5, roll: 0.4 },
  ];
  const frames: { width: number; height: number; principal?: [number, number] }[] = [
    { width: 512, height: 512 },
    { width: 640, height: 360 },
    { width: 300, height: 700, principal: [41.25, -93.5] },
    { width: 1024, height: 768, principal: [-380, 210] },
  ];
  const points: [number, number, number][] = [
    [0, 0, 0],
    [0.4, -0.2, 0.9],
    [-1.1, 0.6, -0.3],
    [0.05, 1.2, 0.7],
    [1.25, -1.25, 0.01],
  ];
  const cameras: CameraUniforms[] = views.flatMap((view) =>
    frames.map((frame) =>
      cameraUniforms(view, [0.1, -0.2, 0.05], 1.4, frame.width, frame.height, frame.principal)
    )
  );
  /** Float32 against float64 over frames up to 1024 px: well under a pixel's thousandth. */
  const PIXEL = 2e-3;

  for (const pass of ['face', 'edge'] as const) {
    for (const perspectiveDepth of [false, true]) {
      it(`agrees on the ${pass} pass ${perspectiveDepth ? 'with' : 'without'} perspective depth, principal point included`, () => {
        for (const camera of cameras) {
          for (const point of points) {
            const cpu = projectViewPoint(toViewSpace(point[0], point[1], point[2], camera), camera);
            const gpu = shaderScreenPoint(point, camera, { pass, perspectiveDepth });
            expect(Math.abs(gpu.x - cpu[0])).toBeLessThan(PIXEL);
            expect(Math.abs(gpu.y - cpu[1])).toBeLessThan(PIXEL);
          }
        }
      });
    }
  }

  it('orders depth as the CPU’s reciprocal eye distance does, affinely', () => {
    // The spatial queries order paper by 1 / (camDist − depth); the depth test
    // compares (f + n)/(f − n) − 2fn/((f − n)·w) with w = camDist − depth. One is
    // an affine function of the other, so the two agree on every order.
    for (const camera of cameras) {
      const near = camera.camDist * 0.1;
      const far = camera.camDist + 2 * camera.depthRange;
      for (const point of points) {
        const depth = toViewSpace(point[0], point[1], point[2], camera)[2];
        const reciprocal = 1 / (camera.camDist - depth);
        const gpu = shaderScreenPoint(point, camera, { perspectiveDepth: true });
        const affine = (far + near) / (far - near) - ((2 * far * near) / (far - near)) * reciprocal;
        expect(Math.abs(gpu.depth - affine)).toBeLessThan(1e-5);
      }
    }
  });

  it('places a spread vertex where the CPU places the posed one', () => {
    // D17: spread is a uniform on the same mesh. The shader adds
    // scale · displacement to the rest position; a CPU picture of the same
    // state poses the positions first and projects those.
    const displacement: [number, number, number] = [0.13, -0.07, 0.21];
    for (const camera of cameras) {
      for (const point of points) {
        for (const amount of [0, 0.35, 1]) {
          const posed = point.map((v, i) => Math.fround(v + amount * displacement[i]!)) as [
            number,
            number,
            number,
          ];
          const cpu = projectViewPoint(toViewSpace(posed[0], posed[1], posed[2], camera), camera);
          const gpu = shaderScreenPoint(point, camera, {
            perspectiveDepth: true,
            displacement,
            displacementScale: amount,
          });
          expect(Math.abs(gpu.x - cpu[0])).toBeLessThan(PIXEL);
          expect(Math.abs(gpu.y - cpu[1])).toBeLessThan(PIXEL);
        }
      }
    }
  });

  it('shifts the GPU picture by the principal point and nothing else', () => {
    for (const view of views) {
      const centred = cameraUniforms(view, [0, 0, 0], 1, 640, 480);
      const shifted = cameraUniforms(view, [0, 0, 0], 1, 640, 480, [-64, 30]);
      for (const point of points) {
        for (const perspectiveDepth of [false, true]) {
          const a = shaderScreenPoint(point, centred, { perspectiveDepth });
          const b = shaderScreenPoint(point, shifted, { perspectiveDepth });
          expect(b.x - a.x).toBeCloseTo(-64, 3);
          expect(b.y - a.y).toBeCloseTo(30, 3);
          expect(b.depth).toBe(a.depth);
        }
      }
    }
  });
});
