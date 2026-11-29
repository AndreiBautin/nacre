import type { RenderTarget } from './gpu';
import { knifeShader } from './knife-shader';

const TILT_LIMIT = 0.65;

/** Shaded blade on a shared device. The canvas stays transparent around the metal. */
export class KnifeRenderer {
  private readonly device: GPUDevice;
  private readonly target: RenderTarget;
  private readonly format: GPUTextureFormat;
  private readonly pipeline: GPURenderPipeline;
  private readonly uniform: GPUBuffer;
  private readonly bind: GPUBindGroup;
  private readonly bytes = new Float32Array(4);
  private disposed = false;

  constructor(
    device: GPUDevice,
    target: RenderTarget,
    format: GPUTextureFormat,
  ) {
    this.device = device;
    this.target = target;
    this.format = format;
    const module = device.createShaderModule({
      code: knifeShader,
      label: 'nacre-knife',
    });
    this.pipeline = device.createRenderPipeline({
      label: 'nacre-knife',
      layout: 'auto',
      vertex: { module, entryPoint: 'vertex' },
      fragment: {
        module,
        entryPoint: 'fragment',
        targets: [
          {
            format,
            blend: {
              color: {
                srcFactor: 'one',
                dstFactor: 'one-minus-src-alpha',
                operation: 'add',
              },
              alpha: {
                srcFactor: 'one',
                dstFactor: 'one-minus-src-alpha',
                operation: 'add',
              },
            },
          },
        ],
      },
      primitive: { topology: 'triangle-list' },
    });
    this.uniform = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.bind = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.uniform } }],
    });
  }

  /** Configures the canvas context. Does not request an adapter or a device. */
  static forCanvas(
    device: GPUDevice,
    canvas: HTMLCanvasElement,
  ): KnifeRenderer {
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('Could not create the knife canvas.');
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({
      device,
      format,
      alphaMode: 'premultiplied',
    });
    const target: RenderTarget = {
      get width() {
        return canvas.width;
      },
      get height() {
        return canvas.height;
      },
      getCurrentTexture: () => context.getCurrentTexture(),
    };
    return new KnifeRenderer(device, target, format);
  }

  draw(tilt: number, cutting: boolean): void {
    if (this.disposed) return;
    const finite = Number.isFinite(tilt) ? tilt : 0;
    this.bytes[0] = this.target.width;
    this.bytes[1] = this.target.height;
    this.bytes[2] = Math.min(TILT_LIMIT, Math.max(-TILT_LIMIT, finite));
    this.bytes[3] = cutting ? 1 : 0;
    this.device.queue.writeBuffer(this.uniform, 0, this.bytes);
    const encoder = this.device.createCommandEncoder({ label: 'nacre-knife' });
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.target.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
        },
      ],
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bind);
    pass.draw(3);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.uniform.destroy();
  }
}
