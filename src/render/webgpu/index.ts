/// <reference types="@webgpu/types" />

import { type Backend, BLOOM_LEVELS, bloomSizes, cloudParams } from "../backend";
import { EVEN_RINGS, EVEN_SIDE } from "../even";
import { FIELD_SIZE } from "../field";
import { EVEN_AT, PARAMS } from "../params";
import BLOOM from "./shaders/bloom.wgsl";
import { BLUR, GATHER } from "./shaders/even.wgsl";
import LENS from "./shaders/lens.wgsl";
import SCENE from "./shaders/scene.wgsl";
import SPLAT from "./shaders/splat.wgsl";

// sparks go through a compute shader into an integer grid, no points drawn

const toHalf = (() => {
  const f32 = new Float32Array(1);
  const u32 = new Uint32Array(f32.buffer);
  return (value: number) => {
    f32[0] = value;
    const x = u32[0]!;
    const sign = (x >>> 16) & 0x8000;
    const exponent = ((x >>> 23) & 0xff) - 112;
    const mantissa = x & 0x7fffff;
    if (exponent <= 0) return exponent < -10 ? sign : sign | ((mantissa | 0x800000) >> (14 - exponent));
    if (exponent >= 31) return sign | 0x7c00;
    return sign | (exponent << 10) | (mantissa >> 13);
  };
})();

export async function createWebGPU(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Backend> {
  const gpu = (globalThis.navigator as Navigator | undefined)?.gpu;
  if (!gpu) throw new Error("this browser, or this page's address, has no WebGPU");
  const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("no graphics card answered for WebGPU");
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
      maxBufferSize: adapter.limits.maxBufferSize,
    },
  });
  const context = canvas.getContext("webgpu") as GPUCanvasContext | null;
  if (!context) {
    device.destroy();
    throw new Error("this canvas cannot be drawn on with WebGPU");
  }
  let lost = false;
  let reason: string | undefined;
  device.lost.then((info) => {
    lost = true;
    reason ??= info.message || "the graphics card dropped WebGPU";
  });
  // a validation error means nothing draws: mark it lost so webgl takes over
  device.addEventListener("uncapturederror", (event) => {
    lost = true;
    reason ??= (event as GPUUncapturedErrorEvent).error.message;
  });
  const shown = gpu.getPreferredCanvasFormat();
  context.configure({ device, format: shown, alphaMode: "opaque" });

  const compile = async (name: string, code: string) => {
    const module = device.createShaderModule({ code });
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter((m) => m.type === "error");
    if (errors.length) throw new Error(`${name}: ${errors.map((m) => `${m.lineNum}: ${m.message}`).join("; ")}`);
    return module;
  };
  const [splatModule, sceneModule, bloomModule, lensModule, gatherModule, blurModule] = await Promise.all([
    compile("splat", SPLAT),
    compile("scene", SCENE),
    compile("bloom", BLOOM),
    compile("lens", LENS),
    compile("gather", GATHER),
    compile("blur", BLUR),
  ]);
  const light: GPUTextureFormat = "rgba16float";
  const strip: GPUPrimitiveState = { topology: "triangle-strip" };
  const coarsely = (module: GPUShaderModule, entryPoint: string) =>
    device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module, entryPoint: "corners" },
      fragment: { module, entryPoint, targets: [{ format: light }] },
      primitive: strip,
    });
  const [splat, scene, down, up, lens, gather, across, downward, ring] = await Promise.all([
    device.createComputePipelineAsync({ layout: "auto", compute: { module: splatModule, entryPoint: "splat" } }),
    device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module: sceneModule, entryPoint: "corners" },
      fragment: { module: sceneModule, entryPoint: "scene", targets: [{ format: light }] },
      primitive: strip,
    }),
    device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module: bloomModule, entryPoint: "corners" },
      fragment: { module: bloomModule, entryPoint: "down", targets: [{ format: light }] },
      primitive: strip,
    }),
    device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module: bloomModule, entryPoint: "corners" },
      fragment: {
        module: bloomModule,
        entryPoint: "up",
        targets: [
          {
            format: light,
            blend: {
              color: { srcFactor: "one", dstFactor: "one" },
              alpha: { srcFactor: "one", dstFactor: "one" },
            },
          },
        ],
      },
      primitive: strip,
    }),
    device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module: lensModule, entryPoint: "corners" },
      fragment: { module: lensModule, entryPoint: "lens", targets: [{ format: shown }] },
      primitive: strip,
    }),
    coarsely(gatherModule, "gather"),
    coarsely(blurModule, "across"),
    coarsely(blurModule, "downward"),
    coarsely(blurModule, "ring"),
  ]);

  const params = device.createBuffer({ size: PARAMS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const cloudBuffers = [0, 1, 2].map(() =>
    device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
  );
  const fieldTexture = device.createTexture({
    size: [FIELD_SIZE, FIELD_SIZE],
    format: "rg16float",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  const fieldView = fieldTexture.createView();
  const tiled = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "repeat",
    addressModeV: "repeat",
  });
  const smoothed = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const halves = new Uint16Array(FIELD_SIZE * FIELD_SIZE * 2);

  // fixed size, so kept on resize, see even.ts
  const small = (w: number, h: number) =>
    device.createTexture({
      size: [w, h],
      format: light,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  const evens = [small(EVEN_SIDE, EVEN_SIDE), small(EVEN_SIDE, EVEN_SIDE), small(EVEN_RINGS, 1)] as const;
  const [coarse, half, rings] = [evens[0].createView(), evens[1].createView(), evens[2].createView()];

  let sparkBuffer: GPUBuffer | null = null;
  let grid: GPUBuffer | null = null;
  let sceneTexture: GPUTexture | null = null;
  let levels: GPUTexture[] = [];
  let width = 0;
  let height = 0;
  // rebuilt when the buffers or textures change
  let groups: {
    splat: GPUBindGroup[];
    scene: GPUBindGroup;
    down: GPUBindGroup[];
    up: GPUBindGroup[];
    lens: GPUBindGroup;
    gather: GPUBindGroup;
    across: GPUBindGroup;
    downward: GPUBindGroup;
    ring: GPUBindGroup;
    views: GPUTextureView[];
    sceneView: GPUTextureView;
  } | null = null;

  const bind = () => {
    if (!sparkBuffer || !grid || !sceneTexture) return null;
    const sceneView = sceneTexture.createView();
    const views = levels.map((t) => t.createView());
    const sampled = (pipeline: GPURenderPipeline, view: GPUTextureView) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: view },
          { binding: 1, resource: smoothed },
        ],
      });
    return {
      sceneView,
      views,
      splat: cloudBuffers.map((cloud) =>
        device.createBindGroup({
          layout: splat.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: params } },
            { binding: 1, resource: { buffer: cloud } },
            { binding: 2, resource: { buffer: sparkBuffer! } },
            { binding: 3, resource: { buffer: grid! } },
            { binding: 4, resource: fieldView },
            { binding: 5, resource: tiled },
          ],
        }),
      ),
      scene: device.createBindGroup({
        layout: scene.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: params } },
          { binding: 1, resource: { buffer: grid } },
          { binding: 2, resource: fieldView },
          { binding: 3, resource: tiled },
        ],
      }),
      // level i from the one above (scene for the first), then back up
      down: views.map((_, i) => sampled(down, i === 0 ? sceneView : views[i - 1]!)),
      up: views.map((_, i) => sampled(up, views[Math.min(views.length - 1, i + 1)]!)),
      lens: device.createBindGroup({
        layout: lens.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: params } },
          { binding: 1, resource: sceneView },
          { binding: 2, resource: views[0]! },
          { binding: 3, resource: smoothed },
          { binding: 4, resource: coarse },
          { binding: 5, resource: rings },
        ],
      }),
      gather: device.createBindGroup({
        layout: gather.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: params } },
          { binding: 1, resource: sceneView },
          { binding: 2, resource: smoothed },
          { binding: 3, resource: fieldView },
          { binding: 4, resource: tiled },
        ],
      }),
      // no sampler, these two only load
      across: device.createBindGroup({
        layout: across.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: coarse }],
      }),
      downward: device.createBindGroup({
        layout: downward.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: half }],
      }),
      ring: sampled(ring, coarse),
    };
  };

  return {
    kind: "webgpu",
    get lost() {
      return lost;
    },
    get reason() {
      return reason;
    },
    setSparks(set) {
      sparkBuffer?.destroy();
      sparkBuffer = device.createBuffer({
        size: set.data.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(sparkBuffer, 0, set.data.buffer, set.data.byteOffset, set.data.byteLength);
      groups = null;
    },
    setFields(from, to) {
      for (let i = 0; i < FIELD_SIZE * FIELD_SIZE; i++) {
        halves[2 * i] = toHalf(from[i]!);
        halves[2 * i + 1] = toHalf(to[i]!);
      }
      device.queue.writeTexture({ texture: fieldTexture }, halves, { bytesPerRow: FIELD_SIZE * 4 }, [
        FIELD_SIZE,
        FIELD_SIZE,
      ]);
    },
    resize(w, h) {
      if (w === width && h === height) return;
      width = w;
      height = h;
      grid?.destroy();
      sceneTexture?.destroy();
      for (const level of levels) level.destroy();
      grid = device.createBuffer({ size: w * h * 12, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      const picture = (size: [number, number]) =>
        device.createTexture({
          size,
          format: light,
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
      sceneTexture = picture([w, h]);
      levels = bloomSizes(w, h).map(picture);
      groups = null;
    },
    draw(values, set) {
      if (lost || !grid) return;
      groups ??= bind();
      if (!groups) return;
      const g = groups;
      device.queue.writeBuffer(params, 0, values.buffer, values.byteOffset, PARAMS * 4);
      const encoder = device.createCommandEncoder();
      encoder.clearBuffer(grid);
      set.clouds.forEach((cloud, i) => {
        const raw = new ArrayBuffer(32);
        new Float32Array(raw, 0, 4).set(cloudParams(cloud));
        new Uint32Array(raw, 16, 4).set([cloud.first, cloud.count, 0, 0]);
        device.queue.writeBuffer(cloudBuffers[i]!, 0, raw);
        const pass = encoder.beginComputePass();
        pass.setPipeline(splat);
        pass.setBindGroup(0, g.splat[i]!);
        pass.dispatchWorkgroups(Math.ceil(cloud.count / 256));
        pass.end();
      });
      const fill = (
        view: GPUTextureView,
        pipeline: GPURenderPipeline,
        group: GPUBindGroup,
        loadOp: GPULoadOp = "clear",
      ) => {
        const pass = encoder.beginRenderPass({
          colorAttachments: [{ view, loadOp, storeOp: "store", clearValue: [0, 0, 0, 1] }],
        });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.draw(4);
        pass.end();
      };
      fill(g.sceneView, scene, g.scene);
      if (values[EVEN_AT]! > 0) {
        fill(coarse, gather, g.gather);
        fill(half, across, g.across);
        fill(coarse, downward, g.downward);
        fill(rings, ring, g.ring);
      }
      for (let i = 0; i < BLOOM_LEVELS; i++) fill(g.views[i]!, down, g.down[i]!);
      for (let i = BLOOM_LEVELS - 2; i >= 0; i--) fill(g.views[i]!, up, g.up[i]!, "load");
      fill(context.getCurrentTexture().createView(), lens, g.lens);
      device.queue.submit([encoder.finish()]);
    },
    destroy() {
      lost = true;
      sparkBuffer?.destroy();
      grid?.destroy();
      sceneTexture?.destroy();
      for (const level of levels) level.destroy();
      fieldTexture.destroy();
      for (const texture of evens) texture.destroy();
      context.unconfigure();
      device.destroy();
    },
  };
}
