import { cameraBasis } from '../core/camera';
import { FIELD_SIZE } from '../core/simulation';
import {
  MATERIALS,
  safeDt,
  type Camera,
  type Material,
  type Tool,
  type Vec3,
} from '../core/project';
import {
  densityShader,
  gridShader,
  renderShader,
  simulationShader,
  volumeShader,
} from './shaders';

type Brush = {
  point: Vec3;
  delta: Vec3;
  radius: number;
  strength: number;
  active: boolean;
  tool: Tool;
};
export type RenderSettings = {
  camera: Camera;
  material: Material;
  gravity: boolean;
  light: number;
  time?: number;
  slimeIdle?: boolean;
  surface?: {
    color: readonly [number, number, number];
    roughness: number;
    metalness: number;
    transmission: number;
    mixed?: { iceHeat: number; firedClay: number };
  };
};
export interface RenderTarget {
  width: number;
  height: number;
  getCurrentTexture(): GPUTexture;
}
export class FluidGPU {
  readonly device: GPUDevice;
  private target: RenderTarget;
  private format: GPUTextureFormat;
  private buffers: [GPUBuffer, GPUBuffer];
  private elasticRest: GPUBuffer;
  private side = 0;
  private uniform: GPUBuffer;
  private heads: GPUBuffer;
  private links: GPUBuffer;
  private field: GPUBuffer;
  private texture: GPUTexture;
  private sampler: GPUSampler;
  private grid: GPUComputePipeline;
  private simulation: GPUComputePipeline;
  private density: GPUComputePipeline;
  private volume: GPUComputePipeline;
  private render: GPURenderPipeline;
  private params = new Float32Array(44);
  count = 0;
  brush: Brush = {
    point: [0, 0, 0],
    delta: [0, 0, 0],
    radius: 0.5,
    strength: 1,
    active: false,
    tool: 'pull',
  };
  private wholeFreeze = 0;
  private dirtyVolume = true;
  private bindings: {
    grid: GPUBindGroup;
    simulation: GPUBindGroup;
    density: GPUBindGroup;
  }[] = [];
  private volumeBind: GPUBindGroup;
  private renderBind: GPUBindGroup;

  private constructor(
    target: RenderTarget,
    device: GPUDevice,
    format: GPUTextureFormat,
  ) {
    this.target = target;
    this.device = device;
    this.format = format;
    const buffer = (size: number, usage: number): GPUBuffer =>
      device.createBuffer({ size, usage });
    const usage =
      GPUBufferUsage.STORAGE |
      GPUBufferUsage.COPY_DST |
      GPUBufferUsage.COPY_SRC;
    this.buffers = [buffer(4096 * 32, usage), buffer(4096 * 32, usage)];
    this.elasticRest = buffer(4096 * 32, usage);
    this.uniform = buffer(
      176,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    );
    this.heads = buffer(
      4096 * 4,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    this.links = buffer(4096 * 4, GPUBufferUsage.STORAGE);
    this.field = buffer(
      FIELD_SIZE ** 3 * 16,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    this.texture = device.createTexture({
      size: [FIELD_SIZE, FIELD_SIZE, FIELD_SIZE],
      dimension: '3d',
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    });
    const compute = (code: string, label: string): GPUComputePipeline =>
      device.createComputePipeline({
        label,
        layout: 'auto',
        compute: {
          module: device.createShaderModule({ code, label }),
          entryPoint: 'main',
        },
      });
    this.grid = compute(gridShader, 'neighbor-grid');
    this.simulation = compute(simulationShader, 'fluid-solver');
    this.density = compute(densityShader, 'density-splat');
    this.volume = compute(volumeShader, 'density-volume');
    const shader = device.createShaderModule({
      code: renderShader,
      label: 'liquid-surface',
    });
    this.render = device.createRenderPipeline({
      label: 'liquid-surface',
      layout: 'auto',
      vertex: { module: shader, entryPoint: 'vertex' },
      fragment: {
        module: shader,
        entryPoint: 'fragment',
        targets: [{ format }],
      },
      primitive: { topology: 'triangle-list' },
    });
    const group = (
      pipeline: GPUComputePipeline | GPURenderPipeline,
      resources: (GPUBuffer | GPUTextureView | GPUSampler)[],
    ): GPUBindGroup =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: resources.map((resource, binding) => ({
          binding,
          resource: 'size' in resource ? { buffer: resource } : resource,
        })),
      });
    this.bindings = this.buffers.map((src, i) => ({
      grid: group(this.grid, [this.uniform, src, this.heads, this.links]),
      simulation: group(this.simulation, [
        this.uniform,
        src,
        this.buffers[1 - i]!,
        this.heads,
        this.links,
        this.elasticRest,
      ]),
      density: group(this.density, [this.uniform, src, this.field]),
    }));
    this.volumeBind = group(this.volume, [
      this.field,
      this.texture.createView(),
    ]);
    this.renderBind = group(this.render, [
      this.uniform,
      this.texture.createView(),
      this.sampler,
    ]);
  }
  static async create(
    canvas: HTMLCanvasElement,
    onFailure: (message: string) => void,
  ): Promise<FluidGPU> {
    if (!navigator.gpu)
      throw new Error(
        'NACRE needs WebGPU. Open this studio in a current desktop Chrome or Edge browser.',
      );
    const adapter = await navigator.gpu.requestAdapter({
      powerPreference: 'high-performance',
    });
    if (!adapter)
      throw new Error(
        'The browser could not access your GPU. Try another desktop browser or close a GPU-heavy application.',
      );
    const device = await adapter.requestDevice();
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('Could not create the sculpture canvas.');
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: 'opaque' });
    const target: RenderTarget = {
      get width() {
        return canvas.width;
      },
      set width(value: number) {
        canvas.width = value;
      },
      get height() {
        return canvas.height;
      },
      set height(value: number) {
        canvas.height = value;
      },
      getCurrentTexture: () => context.getCurrentTexture(),
    };
    const engine = await FluidGPU.forTarget(device, target, format);
    device.addEventListener('uncapturederror', (event) =>
      onFailure(`GPU error: ${event.error.message}`),
    );
    void device.lost.then(() =>
      onFailure(
        'The GPU connection was interrupted. Reload to restore your last saved project.',
      ),
    );
    return engine;
  }
  static async forTarget(
    device: GPUDevice,
    target: RenderTarget,
    format: GPUTextureFormat,
  ): Promise<FluidGPU> {
    for (const [label, code] of Object.entries({
      gridShader,
      simulationShader,
      densityShader,
      volumeShader,
      renderShader,
    })) {
      const info = await device
        .createShaderModule({ code, label })
        .getCompilationInfo();
      const errors = info.messages.filter(
        (message) => message.type === 'error',
      );
      if (errors.length)
        throw new Error(
          `${label}: ${errors.map((e) => `${e.lineNum}: ${e.message}`).join('; ')}`,
        );
    }
    device.pushErrorScope('validation');
    const engine = new FluidGPU(target, device, format);
    const error = await device.popErrorScope();
    if (error) throw new Error(`Renderer setup failed: ${error.message}`);
    return engine;
  }
  load(particles: Float32Array): void {
    this.count = particles.length / 8;
    if (this.count < 1 || this.count > 4096)
      throw new Error('Invalid particle budget.');
    for (const buffer of this.buffers)
      this.device.queue.writeBuffer(
        buffer,
        0,
        particles as Float32Array<ArrayBuffer>,
      );
    this.side = 0;
    this.device.queue.writeBuffer(
      this.elasticRest,
      0,
      particles as Float32Array<ArrayBuffer>,
    );
    this.dirtyVolume = true;
  }
  rebaseElastic(): void {
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(
      this.buffers[this.side]!,
      0,
      this.elasticRest,
      0,
      this.count * 32,
    );
    this.device.queue.submit([encoder.finish()]);
  }
  freezeAll(frozen: boolean): void {
    this.wholeFreeze = frozen ? 1 : -1;
  }
  resize(width: number, height: number): void {
    if (this.target.width !== width || this.target.height !== height) {
      this.target.width = width;
      this.target.height = height;
    }
  }
  draw(
    settings: RenderSettings,
    dt: number,
    simulate: boolean,
    output?: GPUTexture,
  ): void {
    const b = cameraBasis(settings.camera);
    const p = this.params;
    p.set(
      [
        this.count,
        simulate ? safeDt(dt) : 0,
        settings.gravity ? 1 : 0,
        ['orbit', 'pull', 'divide', 'freeze', 'thaw'].indexOf(this.brush.tool),
      ],
      0,
    );
    p.set([...this.brush.point, this.brush.radius], 4);
    p.set([...this.brush.delta, this.brush.strength], 8);
    p.set(
      [
        this.brush.active ? 1 : 0,
        this.wholeFreeze,
        settings.surface?.mixed?.iceHeat ??
          (settings.material === 'slime' && settings.slimeIdle !== false
            ? 1
            : 0),
        settings.surface?.mixed?.firedClay ?? 0,
      ],
      12,
    );
    p.set([...b.eye, settings.light], 16);
    p.set(
      [
        ...b.forward,
        (output?.width ?? this.target.width) /
          (output?.height ?? this.target.height),
      ],
      20,
    );
    p.set([...b.right, MATERIALS.indexOf(settings.material)], 24);
    p.set([...b.up, settings.time ?? 0], 28);
    p.set(
      [
        output ? 1 : 0,
        0,
        output?.width ?? this.target.width,
        output?.height ?? this.target.height,
      ],
      32,
    );
    p.set(
      [
        ...(settings.surface?.color ?? [0, 0, 0]),
        settings.surface?.roughness ?? 0,
      ],
      36,
    );
    p.set(
      [
        settings.surface?.metalness ?? 0,
        settings.surface?.transmission ?? 0,
        settings.surface ? 1 : 0,
        settings.surface?.mixed ? 1 : 0,
      ],
      40,
    );
    this.device.queue.writeBuffer(this.uniform, 0, p);
    const encoder = this.device.createCommandEncoder();
    const dispatch = (
      pipeline: GPUComputePipeline,
      bind: GPUBindGroup,
      x: number,
      y = 1,
      z = 1,
    ): void => {
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bind);
      pass.dispatchWorkgroups(x, y, z);
      pass.end();
    };
    const group = this.bindings[this.side]!;
    if (simulate || this.brush.active || this.wholeFreeze !== 0) {
      encoder.clearBuffer(this.heads);
      dispatch(this.grid, group.grid, Math.ceil(this.count / 64));
      dispatch(this.simulation, group.simulation, Math.ceil(this.count / 64));
      this.side = 1 - this.side;
      this.dirtyVolume = true;
    }
    if (this.dirtyVolume) {
      encoder.clearBuffer(this.field);
      dispatch(
        this.density,
        this.bindings[this.side]!.density,
        Math.ceil(this.count / 64),
      );
      dispatch(
        this.volume,
        this.volumeBind,
        FIELD_SIZE / 4,
        FIELD_SIZE / 4,
        FIELD_SIZE / 4,
      );
      this.dirtyVolume = false;
    }
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: (output ?? this.target.getCurrentTexture()).createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0.03, g: 0.03, b: 0.03, a: 1 },
        },
      ],
    });
    pass.setPipeline(this.render);
    pass.setBindGroup(0, this.renderBind);
    pass.draw(3);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
    this.brush.delta = [0, 0, 0];
    this.wholeFreeze = 0;
  }
  async capture(
    settings: RenderSettings,
    width: number,
    height: number,
  ): Promise<Uint8ClampedArray<ArrayBuffer>> {
    const limit = this.device.limits.maxTextureDimension2D;
    if (width < 1 || height < 1 || width > limit || height > limit)
      throw new Error('This GPU cannot export that image size.');
    const output = this.device.createTexture({
      size: [width, height],
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
    const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
    const read = this.device.createBuffer({
      size: bytesPerRow * height,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
      this.draw(settings, 0, false, output);
      const encoder = this.device.createCommandEncoder();
      encoder.copyTextureToBuffer(
        { texture: output },
        { buffer: read, bytesPerRow },
        [width, height],
      );
      this.device.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const raw = new Uint8Array(read.getMappedRange());
      const pixels = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++)
        pixels.set(
          raw.subarray(y * bytesPerRow, y * bytesPerRow + width * 4),
          y * width * 4,
        );
      if (this.format.startsWith('bgra'))
        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i]!;
          pixels[i] = pixels[i + 2]!;
          pixels[i + 2] = r;
        }
      read.unmap();
      return pixels;
    } finally {
      read.destroy();
      output.destroy();
    }
  }
  async readParticles(): Promise<Float32Array> {
    const size = this.count * 32;
    const read = this.device.createBuffer({
      size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.buffers[this.side]!, 0, read, 0, size);
    this.device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const result = new Float32Array(read.getMappedRange().slice(0));
    read.unmap();
    read.destroy();
    return result;
  }
}
