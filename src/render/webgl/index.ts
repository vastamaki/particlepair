import { type Backend, BLOOM_LEVELS, bloomSizes, cloudParams } from "../backend";
import { EVEN_RINGS, EVEN_SIDE } from "../even";
import { FIELD_SIZE } from "../field";
import { EVEN_AT, RADIUS_AT } from "../params";
import { FLOATS } from "../sparks";
import DOWN_FS from "./shaders/bloom-down.frag.glsl";
import UP_FS from "./shaders/bloom-up.frag.glsl";
import { BLUR_FS, GATHER_FS, RING_FS } from "./shaders/even.frag.glsl";
import LENS_FS from "./shaders/lens.frag.glsl";
import QUAD_VS from "./shaders/quad.vert.glsl";
import SKY_FS from "./shaders/sky.frag.glsl";
import SPARK_FS from "./shaders/spark.frag.glsl";
import SPARK_VS from "./shaders/spark.vert.glsl";

interface Program {
  program: WebGLProgram;
  at(name: string): WebGLUniformLocation | null;
}
interface Target {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
}

export function createWebGL(canvas: HTMLCanvasElement | OffscreenCanvas): Backend {
  const context = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: false,
  }) as WebGL2RenderingContext | null;
  if (!context) throw new Error("this browser has no WebGL2");
  const gl = context;
  if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float"))
    throw new Error("this graphics card cannot draw into a picture kept in light");

  const build = (vs: string, fs: string): Program => {
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost())
        throw new Error(`shader: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(`program: ${gl.getProgramInfoLog(program)}`);
    const seen = new Map<string, WebGLUniformLocation | null>();
    return {
      program,
      at(name) {
        if (!seen.has(name)) seen.set(name, gl.getUniformLocation(program, name));
        return seen.get(name) ?? null;
      },
    };
  };
  const sparks = build(SPARK_VS, SPARK_FS);
  const sky = build(QUAD_VS, SKY_FS);
  const down = build(QUAD_VS, DOWN_FS);
  const up = build(QUAD_VS, UP_FS);
  const gather = build(QUAD_VS, GATHER_FS);
  const blur = build(QUAD_VS, BLUR_FS);
  const ring = build(QUAD_VS, RING_FS);
  const lens = build(QUAD_VS, LENS_FS);

  const quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const sparkArray = gl.createVertexArray();
  const sparkBuffer = gl.createBuffer();
  gl.bindVertexArray(sparkArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, sparkBuffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, FLOATS * 4, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, FLOATS * 4, 16);
  gl.bindVertexArray(null);

  const field = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, field);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  const both = new Float32Array(FIELD_SIZE * FIELD_SIZE * 2);

  const target = (): Target => ({
    texture: gl.createTexture(),
    framebuffer: gl.createFramebuffer(),
    width: 1,
    height: 1,
  });
  const size = (t: Target, w: number, h: number) => {
    t.width = w;
    t.height = h;
    gl.bindTexture(gl.TEXTURE_2D, t.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };
  const scene = target();
  const levels = Array.from({ length: BLOOM_LEVELS }, target);
  const coarse = target();
  const half = target();
  const rings = target();
  size(coarse, EVEN_SIDE, EVEN_SIDE);
  size(half, EVEN_SIDE, EVEN_SIDE);
  size(rings, EVEN_RINGS, 1);
  const most = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] as number;

  let lost = false;
  const onLost = (event: Event) => {
    event.preventDefault();
    lost = true;
  };
  canvas.addEventListener("webglcontextlost", onLost);

  const common = (p: Program, params: Float32Array) => {
    gl.useProgram(p.program);
    gl.uniform4fv(p.at("uP[0]"), params);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, field);
    gl.uniform1i(p.at("uField"), 1);
    gl.activeTexture(gl.TEXTURE0);
  };

  return {
    kind: "webgl",
    get lost() {
      return lost || gl.isContextLost();
    },
    setSparks(set) {
      gl.bindBuffer(gl.ARRAY_BUFFER, sparkBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, set.data, gl.STATIC_DRAW);
    },
    setFields(from, to) {
      for (let i = 0; i < FIELD_SIZE * FIELD_SIZE; i++) {
        both[2 * i] = from[i]!;
        both[2 * i + 1] = to[i]!;
      }
      gl.bindTexture(gl.TEXTURE_2D, field);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, FIELD_SIZE, FIELD_SIZE, 0, gl.RG, gl.FLOAT, both);
    },
    resize(width, height) {
      size(scene, width, height);
      bloomSizes(width, height).forEach(([w, h], i) => {
        size(levels[i]!, w, h);
      });
    },
    draw(params, set) {
      const width = scene.width;
      const height = scene.height;
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.framebuffer);
      gl.viewport(0, 0, width, height);
      gl.disable(gl.BLEND);
      common(sky, params);
      gl.bindVertexArray(quad);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      common(sparks, params);
      gl.bindVertexArray(sparkArray);
      for (const cloud of set.clouds) {
        const numbers = cloudParams(cloud);
        // wider than the card's max point size gets cut square: keep it round and raise the light
        const widest = 6 * 0.5 * 0.0152 * cloud.size * params[RADIUS_AT]! * 1.4;
        if (widest > most) numbers[1] *= (widest / most) ** 2;
        gl.uniform4fv(sparks.at("uCloud"), numbers);
        gl.drawArrays(gl.POINTS, cloud.first, cloud.count);
      }
      gl.disable(gl.BLEND);

      gl.bindVertexArray(quad);
      // drawn against meant light, see even.ts
      const into = (to: Target, from: Target) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.framebuffer);
        gl.viewport(0, 0, to.width, to.height);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, from.texture);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      };
      if (params[EVEN_AT]! > 0) {
        common(gather, params);
        gl.uniform1i(gather.at("uScene"), 0);
        into(coarse, scene);
        gl.useProgram(blur.program);
        gl.uniform1i(blur.at("uSrc"), 0);
        gl.uniform2i(blur.at("uAlong"), 1, 0);
        into(half, coarse);
        gl.uniform2i(blur.at("uAlong"), 0, 1);
        into(coarse, half);
        gl.useProgram(ring.program);
        gl.uniform1i(ring.at("uSrc"), 0);
        into(rings, coarse);
      }

      // bloom: down the levels, then back up
      gl.activeTexture(gl.TEXTURE0);
      gl.useProgram(down.program);
      gl.uniform1i(down.at("uSrc"), 0);
      let source = scene;
      for (const level of levels) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, level.framebuffer);
        gl.viewport(0, 0, level.width, level.height);
        gl.bindTexture(gl.TEXTURE_2D, source.texture);
        gl.uniform2f(down.at("uTexel"), 1 / source.width, 1 / source.height);
        gl.uniform2f(down.at("uSize"), level.width, level.height);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        source = level;
      }
      gl.useProgram(up.program);
      gl.uniform1i(up.at("uSrc"), 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = levels.length - 2; i >= 0; i--) {
        const level = levels[i]!;
        const from = levels[i + 1]!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, level.framebuffer);
        gl.viewport(0, 0, level.width, level.height);
        gl.bindTexture(gl.TEXTURE_2D, from.texture);
        gl.uniform2f(up.at("uTexel"), 1 / from.width, 1 / from.height);
        gl.uniform2f(up.at("uSize"), level.width, level.height);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.disable(gl.BLEND);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      common(lens, params);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, scene.texture);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, levels[0]!.texture);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, coarse.texture);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, rings.texture);
      gl.uniform1i(lens.at("uEven"), 3);
      gl.uniform1i(lens.at("uRing"), 4);
      gl.uniform1i(lens.at("uScene"), 0);
      gl.uniform1i(lens.at("uBloom"), 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
    },
    destroy() {
      canvas.removeEventListener("webglcontextlost", onLost);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
