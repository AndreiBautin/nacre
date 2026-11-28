import { cameraBasis } from '../core/camera';
import type { Camera } from '../core/project';
import type { MaterialFrame } from '../core/materials/types';
import { FluidGPU, type RenderTarget } from './gpu';
import { materialShader } from './material-shaders';

/** Shared stage, separate render paths for connected volumes and discrete matter. */
export class MaterialRenderer {
  readonly device: GPUDevice;
  private readonly target: RenderTarget;
  private readonly volume: FluidGPU;
  private readonly packed = new Float32Array(8192 * 8);
  private readonly normals = new Float32Array(8192 * 4);
  private readonly params = new Float32Array(20);
  private readonly particleBuffer: GPUBuffer;
  private readonly normalBuffer: GPUBuffer;
  private readonly uniform: GPUBuffer;
  private readonly indices: GPUBuffer;
  private readonly points: GPURenderPipeline;
  private readonly transparent: GPURenderPipeline;
  private readonly bubbles: GPURenderPipeline;
  private readonly mesh: GPURenderPipeline;
  private readonly background: GPURenderPipeline;
  private readonly bind: GPUBindGroup;
  private depth: GPUTexture | undefined;
  private width = 0;
  private height = 0;
  private volumeFrame: MaterialFrame | undefined;

  private constructor(
    device: GPUDevice,
    target: RenderTarget,
    format: GPUTextureFormat,
    volume: FluidGPU,
  ) {
    this.device = device;
    this.target = target;
    this.volume = volume;
    this.particleBuffer = device.createBuffer({
      size: this.packed.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.normalBuffer = device.createBuffer({
      size: this.normals.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.uniform = device.createBuffer({
      size: 80,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.indices = device.createBuffer({
      size: 8192 * 6 * 4,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    const layout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform' },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: 'read-only-storage' },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: 'read-only-storage' },
        },
      ],
    });
    const pipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [layout],
    });
    const module = device.createShaderModule({ code: materialShader });
    const make = (
      vertex: string,
      fragment: string,
      blend: boolean,
      depthWrite: boolean,
    ): GPURenderPipeline =>
      device.createRenderPipeline({
        layout: pipelineLayout,
        vertex: { module, entryPoint: vertex },
        fragment: {
          module,
          entryPoint: fragment,
          targets: [
            {
              format,
              ...(blend
                ? {
                    blend: {
                      color: {
                        srcFactor: 'src-alpha' as const,
                        dstFactor: 'one-minus-src-alpha' as const,
                      },
                      alpha: {
                        srcFactor: 'one' as const,
                        dstFactor: 'one-minus-src-alpha' as const,
                      },
                    },
                  }
                : {}),
            },
          ],
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: {
          format: 'depth24plus',
          depthWriteEnabled: depthWrite,
          depthCompare: 'less-equal',
        },
      });
    this.points = make('pointVertex', 'pointFragment', false, true);
    this.transparent = make('pointVertex', 'pointFragment', true, false);
    this.bubbles = make('pointVertex', 'pointFragment', true, true);
    this.mesh = make('meshVertex', 'meshFragment', false, true);
    this.background = make(
      'backgroundVertex',
      'backgroundFragment',
      false,
      true,
    );
    this.bind = device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: { buffer: this.uniform } },
        { binding: 1, resource: { buffer: this.particleBuffer } },
        { binding: 2, resource: { buffer: this.normalBuffer } },
      ],
    });
  }

  static async forTarget(
    device: GPUDevice,
    target: RenderTarget,
    format: GPUTextureFormat,
  ): Promise<MaterialRenderer> {
    const info = await device
      .createShaderModule({ code: materialShader })
      .getCompilationInfo();
    const errors = info.messages.filter((message) => message.type === 'error');
    if (errors.length)
      throw new Error(errors.map((error) => error.message).join('; '));
    const volume = await FluidGPU.forTarget(device, target, format);
    device.pushErrorScope('validation');
    const renderer = new MaterialRenderer(device, target, format, volume);
    const error = await device.popErrorScope();
    if (error) throw new Error(error.message);
    return renderer;
  }

  static async create(
    canvas: HTMLCanvasElement,
    onFailure: (message: string) => void,
  ): Promise<MaterialRenderer> {
    if (!navigator.gpu)
      throw new Error('NACRE needs WebGPU in Chrome or Edge.');
    const adapter = await navigator.gpu.requestAdapter({
      powerPreference: 'high-performance',
    });
    if (!adapter) throw new Error('Your browser could not access the GPU.');
    const device = await adapter.requestDevice();
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('Could not open the material stage.');
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: 'opaque' });
    device.addEventListener('uncapturederror', (event) =>
      onFailure(event.error.message),
    );
    void device.lost.then(() =>
      onFailure('GPU connection lost. Reload to reconnect.'),
    );
    return MaterialRenderer.forTarget(
      device,
      {
        get width() {
          return canvas.width;
        },
        get height() {
          return canvas.height;
        },
        getCurrentTexture: () => context.getCurrentTexture(),
      },
      format,
    );
  }

  draw(
    frame: MaterialFrame,
    camera: Camera,
    particleMode = false,
    geometryChanged = true,
  ): void {
    const count = frame.count;
    if (
      !Number.isInteger(count) ||
      count < 1 ||
      count > 8192 ||
      frame.positions.length < count * 3 ||
      frame.colors.length < count * 3 ||
      frame.radii.length < count
    )
      throw new Error('Invalid material frame.');
    const { eye, forward, right, up } = cameraBasis(camera);
    if (!particleMode && frame.style === 'volume' && count <= 4096) {
      if (geometryChanged || this.volumeFrame !== frame) {
        for (let i = 0; i < count; i++) {
          const p = i * 3;
          this.packed.set(
            [
              frame.positions[p]!,
              frame.positions[p + 1]!,
              frame.positions[p + 2]!,
              0,
              frame.materialIndices?.[i] ?? 0,
              0,
              0,
              frame.radii[i]!,
            ],
            i * 8,
          );
        }
        this.volume.load(this.packed.subarray(0, count * 8));
        this.volumeFrame = frame;
      }
      this.volume.draw(
        {
          camera,
          material: 'chrome',
          gravity: false,
          light: 1,
          surface: {
            color: [frame.colors[0]!, frame.colors[1]!, frame.colors[2]!],
            roughness: frame.roughness,
            metalness: frame.metalness,
            transmission: frame.transmission,
            ...(frame.materialIndices
              ? {
                  mixed: {
                    iceHeat: frame.temperatures?.[0] ?? 0.4,
                    firedClay: frame.firedClay?.some((value) => value > 0.5)
                      ? 1
                      : 0,
                  },
                }
              : {}),
          },
        },
        0,
        false,
      );
      return;
    }
    for (let i = 0; i < count; i++) {
      const p = i * 3;
      this.packed.set(
        [
          frame.positions[p]!,
          frame.positions[p + 1]!,
          frame.positions[p + 2]!,
          Math.max(
            0.006,
            Math.min(0.65, frame.radii[i]! * (particleMode ? 0.18 : 1)),
          ),
          frame.colors[p]!,
          frame.colors[p + 1]!,
          frame.colors[p + 2]!,
          1,
        ],
        i * 8,
      );
    }
    const style = particleMode
      ? 4
      : frame.style === 'bubbles'
        ? 2
        : frame.style === 'vapor'
          ? 3
          : 0;
    this.params.set([
      ...eye,
      frame.transmission,
      ...forward,
      this.target.width / this.target.height,
      ...right,
      frame.roughness,
      ...up,
      frame.metalness,
      style,
      frame.opacity,
      this.target.width,
      this.target.height,
    ]);
    this.device.queue.writeBuffer(this.uniform, 0, this.params);
    this.device.queue.writeBuffer(
      this.particleBuffer,
      0,
      this.packed.subarray(0, count * 8),
    );
    if (!particleMode && frame.indices && frame.indices.length) {
      this.accumulateNormals(count, frame.indices);
      this.device.queue.writeBuffer(
        this.normalBuffer,
        0,
        this.normals.subarray(0, count * 4),
      );
    }
    if (
      !this.depth ||
      this.width !== this.target.width ||
      this.height !== this.target.height
    ) {
      this.depth?.destroy();
      this.width = this.target.width;
      this.height = this.target.height;
      this.depth = this.device.createTexture({
        size: [this.width, this.height],
        format: 'depth24plus',
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
    }
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.target.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
      depthStencilAttachment: {
        view: this.depth.createView(),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    });
    pass.setBindGroup(0, this.bind);
    pass.setPipeline(this.background);
    pass.draw(3);
    if (!particleMode && frame.indices && frame.indices.length) {
      if (
        frame.indices.length > 8192 * 6 ||
        frame.indices.some((index) => index >= count)
      )
        throw new Error('Invalid material triangles.');
      this.device.queue.writeBuffer(
        this.indices,
        0,
        frame.indices as Uint32Array<ArrayBuffer>,
      );
      pass.setPipeline(this.mesh);
      pass.setIndexBuffer(this.indices, 'uint32');
      pass.drawIndexed(frame.indices.length);
    } else {
      pass.setPipeline(
        style === 2
          ? this.bubbles
          : style === 3
            ? this.transparent
            : this.points,
      );
      pass.draw(6, count);
    }
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  /** Indexed vertex normals for smooth opaque meshes. Spikes keep face normals. */
  private accumulateNormals(count: number, indices: Uint32Array): void {
    this.normals.fill(0, 0, count * 4);
    const packed = this.packed;
    for (let triangle = 0; triangle < indices.length; triangle += 3) {
      const ia = indices[triangle] ?? 0;
      const ib = indices[triangle + 1] ?? 0;
      const ic = indices[triangle + 2] ?? 0;
      const ax = packed[ia * 8] ?? 0;
      const ay = packed[ia * 8 + 1] ?? 0;
      const az = packed[ia * 8 + 2] ?? 0;
      const bx = packed[ib * 8] ?? 0;
      const by = packed[ib * 8 + 1] ?? 0;
      const bz = packed[ib * 8 + 2] ?? 0;
      const cx = packed[ic * 8] ?? 0;
      const cy = packed[ic * 8 + 1] ?? 0;
      const cz = packed[ic * 8 + 2] ?? 0;
      const abx = bx - ax;
      const aby = by - ay;
      const abz = bz - az;
      const acx = cx - ax;
      const acy = cy - ay;
      const acz = cz - az;
      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;
      for (const index of [ia, ib, ic]) {
        this.normals[index * 4] = (this.normals[index * 4] ?? 0) + nx;
        this.normals[index * 4 + 1] = (this.normals[index * 4 + 1] ?? 0) + ny;
        this.normals[index * 4 + 2] = (this.normals[index * 4 + 2] ?? 0) + nz;
      }
    }
    for (let index = 0; index < count; index += 1) {
      const x = this.normals[index * 4] ?? 0;
      const y = this.normals[index * 4 + 1] ?? 0;
      const z = this.normals[index * 4 + 2] ?? 0;
      const length = Math.hypot(x, y, z);
      if (length < 1e-8) {
        this.normals[index * 4] = 0;
        this.normals[index * 4 + 1] = 1;
        this.normals[index * 4 + 2] = 0;
      } else {
        this.normals[index * 4] = x / length;
        this.normals[index * 4 + 1] = y / length;
        this.normals[index * 4 + 2] = z / length;
      }
    }
  }
}
