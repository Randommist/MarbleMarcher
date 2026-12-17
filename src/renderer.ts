import type { AntiAlias } from "./graphics";
import fxaa from "./fxaa.glsl?raw";
import sampling from "./sampling.glsl?raw";
import titleScene from "./title.glsl?raw";
import bridges from "./scene.glsl?raw";
import campaignScene from "./campaign.glsl?raw";
import { campaign } from "./level";

const scene =
  (campaign ? titleScene + "\n" + campaignScene : bridges) + "\n" + sampling;
function samples(aa: AntiAlias) {
  return aa === "ssaa4" ? 4 : aa === "ssaa2" ? 2 : 1;
}

export type API = "WebGL 2" | "WebGPU";
type RecordTime = (ms: number) => void;
export type Renderer = {
  api: API;
  canvas: HTMLCanvasElement;
  draw: (
    data: Float32Array<ArrayBuffer>,
    aa: AntiAlias,
    record?: RecordTime,
  ) => void;
};

// Only the common scalar/vector subset used in scene.glsl is supported.
// Translate function signatures, local declarations and constructors.
function toWGSL(source: string) {
  return source
    .replace(
      /^(float|vec[234]) (\w+)\(([^)]*)\) \{/gm,
      (_, type, name, args: string) =>
        `fn ${name}(${args.replace(/(\w+) (\w+)/g, "$2: $1")}) -> ${type} {`,
    )
    .replace(/\b(float|int|vec[234]) (\w+) =/g, "var $2: $1 =")
    .replace(/\bvec([234])\b/g, "vec$1f")
    .replace(/\bfloat\b/g, "f32")
    .replace(/\bint\b/g, "i32")
    .replace(/\bref\b/g, "reflected");
}

export async function webgpu(lost: () => void): Promise<Renderer> {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error("Нет доступного адаптера WebGPU");
  const timed = adapter.features.has("timestamp-query");
  const device = await adapter.requestDevice({
    requiredFeatures: timed ? ["timestamp-query"] : [],
  });
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("webgpu");
  if (!ctx) throw Error("Нет контекста WebGPU");
  const format = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: "opaque" });
  const vertex = `
    @vertex fn vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
      return vec4f(f32((i << 1u) & 2u)*2.-1., f32(i & 2u)*2.-1., 0., 1.);
    }`;
  const module = device.createShaderModule({
    code: `
    struct Params {
      screen: vec4f, eye: vec4f, aim: vec4f, detail: vec4f,
      ball: vec4f,
      ${
        campaign
          ? "goal: vec4f, rotation: vec4f, shiftScale: vec4f, pigment: vec4f, cameraUp: vec4f"
          : "course: vec4f, spin: vec4f, spans: array<vec4f,5>, reefs: array<vec4f,4>"
      }
    }
    @group(0) @binding(0) var<uniform> u: Params;
    ${vertex}
    ${toWGSL(scene)}
    @fragment fn fragment(@builtin(position) p: vec4f) -> @location(0) vec4f {
      return vec4f(pixelColor(vec2f(p.x, u.screen.y - p.y)), 1.0);
    }
  `,
  });
  const pipeline = await device.createRenderPipelineAsync({
    layout: "auto",
    vertex: { module, entryPoint: "vertex" },
    fragment: { module, entryPoint: "fragment", targets: [{ format }] },
  });
  const postModule = device.createShaderModule({
    code: `
    ${vertex}
    @group(0) @binding(0) var source: texture_2d<f32>;
    @group(0) @binding(1) var linearSampler: sampler;
    fn readColor(uv: vec2f) -> vec3f {
      return textureSampleLevel(source, linearSampler, uv, 0.0).rgb;
    }
    ${toWGSL(fxaa)}
    @fragment fn fragment(@builtin(position) p: vec4f) -> @location(0) vec4f {
      let px = vec2f(1.0) / vec2f(textureDimensions(source));
      return vec4f(smoothEdges(p.xy*px, px),1.0);
    }
  `,
  });
  const post = await device.createRenderPipelineAsync({
    layout: "auto",
    vertex: { module: postModule, entryPoint: "vertex" },
    fragment: {
      module: postModule,
      entryPoint: "fragment",
      targets: [{ format }],
    },
  });
  const sampler = device.createSampler({
    minFilter: "linear",
    magFilter: "linear",
  });
  let target:
    | { texture: GPUTexture; view: GPUTextureView; group: GPUBindGroup }
    | undefined;
  function postTarget(enabled: boolean) {
    if (
      target &&
      (!enabled ||
        target.texture.width !== canvas.width ||
        target.texture.height !== canvas.height)
    ) {
      target.texture.destroy();
      target = undefined;
    }
    if (enabled && !target) {
      const texture = device.createTexture({
        size: [canvas.width, canvas.height],
        format,
        usage:
          GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      const view = texture.createView();
      target = {
        texture,
        view,
        group: device.createBindGroup({
          layout: post.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: view },
            { binding: 1, resource: sampler },
          ],
        }),
      };
    }
    return target;
  }
  const buffer = device.createBuffer({
    size: 256,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer } }],
  });
  const timer = timed
    ? {
        querySet: device.createQuerySet({ type: "timestamp", count: 2 }),
        resolve: device.createBuffer({
          size: 16,
          usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
        }),
        result: device.createBuffer({
          size: 16,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        }),
      }
    : null;
  device.lost.then(lost);
  return {
    api: "WebGPU",
    canvas,
    draw(data, aa, record) {
      data[7] = samples(aa);
      device.queue.writeBuffer(buffer, 0, data);
      const encoder = device.createCommandEncoder();
      const sample =
        record && timer?.result.mapState === "unmapped" ? timer : null;
      const output = ctx.getCurrentTexture().createView();
      const intermediate = postTarget(aa === "fxaa");
      const pass = encoder.beginRenderPass({
        timestampWrites: sample
          ? {
              querySet: sample.querySet,
              beginningOfPassWriteIndex: 0,
              endOfPassWriteIndex: intermediate ? undefined : 1,
            }
          : undefined,
        colorAttachments: [
          {
            view: intermediate?.view ?? output,
            loadOp: "clear",
            storeOp: "store",
          },
        ],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
      if (intermediate) {
        const resolve = encoder.beginRenderPass({
          timestampWrites: sample
            ? { querySet: sample.querySet, endOfPassWriteIndex: 1 }
            : undefined,
          colorAttachments: [
            { view: output, loadOp: "clear", storeOp: "store" },
          ],
        });
        resolve.setPipeline(post);
        resolve.setBindGroup(0, intermediate.group);
        resolve.draw(3);
        resolve.end();
      }
      if (sample) {
        encoder.resolveQuerySet(sample.querySet, 0, 2, sample.resolve, 0);
        encoder.copyBufferToBuffer(sample.resolve, 0, sample.result, 0, 16);
      }
      device.queue.submit([encoder.finish()]);
      if (sample && record) {
        sample.result.mapAsync(GPUMapMode.READ).then(
          () => {
            const values = new BigUint64Array(sample.result.getMappedRange());
            const delta = Number(values[1] - values[0]);
            sample.result.unmap();
            if (delta > 0) record(delta / 1e6);
          },
          () => {
            /* Device loss also cancels pending reads. */
          },
        );
      }
    },
  };
}

export function webgl(lost: () => void): Renderer {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
  });
  if (!gl) throw Error("Нет контекста WebGL 2");
  function compile(gl: WebGL2RenderingContext, fragment: string) {
    const program = gl.createProgram()!;
    for (const [type, source] of [
      [
        gl.VERTEX_SHADER,
        `#version 300 es
      void main() {
        gl_Position = vec4(float((gl_VertexID << 1) & 2)*2.-1., float(gl_VertexID & 2)*2.-1., 0., 1.);
      }`,
      ],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(shader)!);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program)!);
    return program;
  }
  const program = compile(
    gl,
    `#version 300 es
      precision highp float;
      layout(std140) uniform Params {
        vec4 screen; vec4 eye; vec4 aim; vec4 detail; vec4 ball;
        ${
          campaign
            ? "vec4 goal; vec4 rotation; vec4 shiftScale; vec4 pigment; vec4 cameraUp;"
            : "vec4 course; vec4 spin; vec4 spans[5]; vec4 reefs[4];"
        }
      } u;
      out vec4 color;
      ${scene}
      void main() { color = vec4(pixelColor(gl_FragCoord.xy), 1.0); }`,
  );
  const post = compile(
    gl,
    `#version 300 es
    precision highp float;
    uniform highp sampler2D source;
    out vec4 color;
    vec3 readColor(vec2 uv) {return textureLod(source,uv,0.0).rgb;}
    ${fxaa}
    void main(){
      vec2 px=1.0/vec2(textureSize(source,0));
      color=vec4(smoothEdges(gl_FragCoord.xy*px,px),1.0);
    }`,
  );
  const fbo = gl.createFramebuffer();
  let texture: WebGLTexture | null = null;
  let w = 0,
    h = 0;
  function bindTarget(context: WebGL2RenderingContext, enabled: boolean) {
    if (!enabled) {
      if (texture) {
        context.bindFramebuffer(context.FRAMEBUFFER, fbo);
        context.framebufferTexture2D(
          context.FRAMEBUFFER,
          context.COLOR_ATTACHMENT0,
          context.TEXTURE_2D,
          null,
          0,
        );
        context.bindFramebuffer(context.FRAMEBUFFER, null);
        context.deleteTexture(texture);
      }
      texture = null;
      return;
    }
    context.bindFramebuffer(context.FRAMEBUFFER, fbo);
    if (texture && w === canvas.width && h === canvas.height) return;
    if (!texture) texture = context.createTexture();
    w = canvas.width;
    h = canvas.height;
    context.bindTexture(context.TEXTURE_2D, texture);
    context.texParameteri(
      context.TEXTURE_2D,
      context.TEXTURE_MIN_FILTER,
      context.LINEAR,
    );
    context.texParameteri(
      context.TEXTURE_2D,
      context.TEXTURE_WRAP_S,
      context.CLAMP_TO_EDGE,
    );
    context.texParameteri(
      context.TEXTURE_2D,
      context.TEXTURE_WRAP_T,
      context.CLAMP_TO_EDGE,
    );
    context.texImage2D(
      context.TEXTURE_2D,
      0,
      context.RGBA8,
      w,
      h,
      0,
      context.RGBA,
      context.UNSIGNED_BYTE,
      null,
    );
    context.framebufferTexture2D(
      context.FRAMEBUFFER,
      context.COLOR_ATTACHMENT0,
      context.TEXTURE_2D,
      texture,
      0,
    );
    context.bindTexture(context.TEXTURE_2D, null);
  }
  gl.useProgram(program);
  // Both APIs pack the scene as a consecutive array of vec4 uniforms.
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
  gl.bufferData(gl.UNIFORM_BUFFER, 256, gl.DYNAMIC_DRAW);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, buffer);
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  let pending: { query: WebGLQuery; record: RecordTime } | null = null;
  canvas.addEventListener("webglcontextlost", lost);
  return {
    api: "WebGL 2",
    canvas,
    draw(data, aa, record) {
      data[7] = samples(aa);
      if (
        timer &&
        pending &&
        gl.getQueryParameter(pending.query, gl.QUERY_RESULT_AVAILABLE)
      ) {
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
          const ns = gl.getQueryParameter(pending.query, gl.QUERY_RESULT);
          if (ns > 0) pending.record(ns / 1e6);
        }
        gl.deleteQuery(pending.query);
        pending = null;
      }
      bindTarget(gl, aa === "fxaa");
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, data);
      const query = timer && record && !pending ? gl.createQuery() : null;
      if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (aa === "fxaa") {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.useProgram(post);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.useProgram(program);
      }
      if (query && record) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        pending = { query, record };
      }
    },
  };
}
