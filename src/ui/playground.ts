import './playground.css';
import { materialScenes } from '../application/materials';
import { cameraBasis, pointOnPlane, pointerRay } from '../core/camera';
import type { Camera, Vec3 } from '../core/project';
import type { MaterialInteraction } from '../core/materials/types';
import { MaterialRenderer } from '../platform/material-renderer';
import { runtime } from '../platform/runtime';
import { createLogger } from '../platform/logger';
import { environment, parseConfig } from '../platform/config';

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) throw new Error('Missing application mount.');
root.innerHTML = `<main class="playground" aria-label="NACRE material playground">
  <canvas id="material-stage" aria-label="Interactive material. Drag to shape it. Right-drag to orbit. Scroll to zoom."></canvas>
  <header class="playground-header"><a class="playground-brand" href="./?playground=1">NACRE</a><div class="playground-edition">INTERACTIVE MATERIALS</div></header>
  <div class="playground-actions"><button id="material-reset" aria-label="Reset material" title="Reset">↺</button><button id="material-pause" aria-label="Pause simulation" title="Pause">Ⅱ</button><button id="material-particles" aria-label="Show simulation particles" aria-pressed="false" title="Show particles (P)"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="8" r="1.4"/><circle cx="16" cy="5" r="1.4"/><circle cx="12" cy="13" r="1.4"/><circle cx="18" cy="18" r="1.4"/><circle cx="5" cy="18" r="1.4"/></svg></button><button id="material-fullscreen" aria-label="Enter fullscreen" title="Fullscreen">⛶</button></div>
  <div class="playground-caption"><h1 id="material-name"></h1><p id="material-hint"></p></div>
  <nav class="material-dock" aria-label="Materials">${materialScenes.map((scene, index) => `<button data-material="${scene.id}" aria-label="${scene.name}" title="${scene.name} (${(index + 1) % 10})" aria-pressed="false" style="--swatch:${scene.color}"><img src="/materials/${scene.id}.png" alt="" width="72" height="54" draggable="false"><span>${scene.id === 'magnetic-particles' ? 'MAGNETIC' : scene.id === 'liquid-metal' ? 'METAL' : scene.name}</span></button>`).join('')}</nav>
  <div class="playground-status" id="material-status" role="status">CONNECTING TO GPU</div>
  <a class="playground-help" href="./?studio=legacy">SCULPTURE ARCHIVE ↗</a>
  <div class="playground-error" id="material-error" role="alert" hidden></div>
</main>`;
const element = <T extends HTMLElement>(id: string): T => {
  const result = document.getElementById(id);
  if (!result) throw new Error(`Missing control ${id}`);
  return result as T;
};
const canvas = element<HTMLCanvasElement>('material-stage');
const label = element('material-name');
const hint = element('material-hint');
const status = element('material-status');
const pause = element<HTMLButtonElement>('material-pause');
const { config, warnings } = parseConfig(environment);
const log = createLogger(config.logLevel);
for (const warning of warnings) log('warn', warning);
const budget = Math.min(2048, config.maxParticles);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let paused = reduced.matches;
let healthy = true;
let particleMode = false;
let needsDraw = true;
let geometryDirty = true;
let scene = materialScenes[0]!;
let engine = scene.create({ seed: 26, budget });
const camera: Camera = { yaw: 0.35, pitch: 0.23, distance: 6.4, targetY: -0.5 };
let interaction: MaterialInteraction | undefined;
const pendingEdges: MaterialInteraction[] = [];
function enqueueEdge(input: MaterialInteraction): void {
  if (pendingEdges.length >= 16) pendingEdges.shift();
  pendingEdges.push(input);
}
let dragging = false;
let orbiting = false;
let lastX = 0;
let lastY = 0;
let plane: Vec3 = [0, 0, 0];
let lastPoint: Vec3 = [0, 0, 0];
let lastFrame = 0;
let samples = 0;
let elapsed = 0;
function failure(message: string): void {
  healthy = false;
  const error = element('material-error');
  error.textContent = message;
  const reload = document.createElement('button');
  reload.textContent = 'Reload';
  reload.addEventListener('click', () => location.reload());
  error.append(reload);
  error.hidden = false;
  status.textContent = 'GPU DISCONNECTED';
  log('error', 'gpu_failure');
}
function pauseLabel(): void {
  needsDraw = true;
  pause.textContent = paused ? '▷' : 'Ⅱ';
  pause.setAttribute(
    'aria-label',
    paused ? 'Play simulation' : 'Pause simulation',
  );
  pause.title = paused ? 'Play' : 'Pause';
}
function select(id: string): void {
  const next =
    materialScenes.find((item) => item.id === id) ?? materialScenes[0];
  scene = next;
  needsDraw = true;
  geometryDirty = true;
  engine = scene.create({ seed: 26, budget });
  Object.assign(camera, {
    yaw: 0.35,
    pitch: 0.23,
    distance: scene.id === 'smoke' ? 7.1 : 6.4,
    targetY: scene.id === 'smoke' ? 0.3 : scene.id === 'silk' ? 0.35 : -0.5,
  });
  interaction = undefined;
  pendingEdges.length = 0;
  dragging = false;
  orbiting = false;
  plane = [0, 0, 0];
  lastPoint = [0, 0, 0];
  label.textContent = scene.name;
  hint.textContent = scene.hint;
  for (const button of root!.querySelectorAll<HTMLButtonElement>(
    '[data-material]',
  )) {
    const selected = button.dataset['material'] === next.id;
    button.setAttribute('aria-pressed', String(selected));
    if (selected)
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  const url = new URL(location.href);
  url.searchParams.set('playground', '1');
  url.searchParams.set('scene', next.id);
  history.replaceState(null, '', url);
}
for (const button of root.querySelectorAll<HTMLButtonElement>(
  '[data-material]',
))
  button.addEventListener('click', () =>
    select(button.dataset['material'] ?? 'slime'),
  );
element('material-reset').addEventListener('click', () => {
  engine.reset();
  needsDraw = true;
  geometryDirty = true;
  interaction = undefined;
  pendingEdges.length = 0;
});
pause.addEventListener('click', () => {
  paused = !paused;
  pauseLabel();
});
function toggleParticles(): void {
  particleMode = !particleMode;
  needsDraw = true;
  const button = element<HTMLButtonElement>('material-particles');
  button.setAttribute('aria-pressed', String(particleMode));
  button.setAttribute(
    'aria-label',
    particleMode ? 'Show material surface' : 'Show simulation particles',
  );
  button.title = particleMode ? 'Show surface (P)' : 'Show particles (P)';
}
element('material-particles').addEventListener('click', toggleParticles);
element('material-fullscreen').addEventListener('click', () => {
  void (
    document.fullscreenElement
      ? document.exitFullscreen()
      : root.requestFullscreen()
  ).catch(() => {
    status.textContent = 'FULLSCREEN UNAVAILABLE';
  });
});
function pointer(event: PointerEvent): Vec3 {
  const rect = canvas.getBoundingClientRect();
  const ray = pointerRay(
    camera,
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    1 - ((event.clientY - rect.top) / rect.height) * 2,
    rect.width / rect.height,
  );
  return pointOnPlane(
    ray.origin,
    ray.direction,
    plane,
    cameraBasis(camera).forward,
  );
}
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
canvas.addEventListener('pointerdown', (event) => {
  canvas.setPointerCapture(event.pointerId);
  lastX = event.clientX;
  lastY = event.clientY;
  if (event.button === 2) {
    orbiting = true;
    return;
  }
  dragging = true;
  const rect = canvas.getBoundingClientRect();
  const ray = pointerRay(
    camera,
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    1 - ((event.clientY - rect.top) / rect.height) * 2,
    rect.width / rect.height,
  );
  let best = Infinity;
  plane = [0, 0, 0];
  const data = engine.frame.positions;
  for (let i = 0; i < engine.frame.count; i++) {
    const p: Vec3 = [data[i * 3]!, data[i * 3 + 1]!, data[i * 3 + 2]!];
    const dx = p[0] - ray.origin[0];
    const dy = p[1] - ray.origin[1];
    const dz = p[2] - ray.origin[2];
    const t =
      dx * ray.direction[0] + dy * ray.direction[1] + dz * ray.direction[2];
    const d = Math.hypot(
      dx - ray.direction[0] * t,
      dy - ray.direction[1] * t,
      dz - ray.direction[2] * t,
    );
    if (t > 0 && t < best && d < Math.max(0.25, engine.frame.radii[i]!)) {
      best = t;
      plane = p;
    }
  }
  lastPoint = pointer(event);
  interaction = {
    point: lastPoint,
    delta: [0, 0, 0],
    radius: 0.65,
    strength: 1,
    mode: event.shiftKey ? 'secondary' : 'primary',
    phase: 'start',
  };
  enqueueEdge(interaction);
});
canvas.addEventListener('pointermove', (event) => {
  if (orbiting) {
    needsDraw = true;
    camera.yaw -= (event.clientX - lastX) * 0.006;
    camera.pitch = Math.max(
      -0.65,
      Math.min(1.15, camera.pitch + (event.clientY - lastY) * 0.006),
    );
  } else if (dragging || scene.hover) {
    const point = pointer(event);
    interaction = {
      point,
      delta: [
        point[0] - lastPoint[0],
        point[1] - lastPoint[1],
        point[2] - lastPoint[2],
      ],
      radius: 0.65,
      strength: 1,
      mode: event.shiftKey ? 'secondary' : 'primary',
      phase: 'move',
    };
    lastPoint = point;
  }
  lastX = event.clientX;
  lastY = event.clientY;
});
function release(event: PointerEvent): void {
  dragging = false;
  orbiting = false;
  if (canvas.hasPointerCapture(event.pointerId))
    canvas.releasePointerCapture(event.pointerId);
  if (interaction)
    interaction = { ...interaction, delta: [0, 0, 0], phase: 'end' };
  if (interaction) enqueueEdge(interaction);
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('lostpointercapture', () => {
  if (dragging && interaction) {
    interaction = { ...interaction, delta: [0, 0, 0], phase: 'end' };
    enqueueEdge(interaction);
  }
  dragging = false;
  orbiting = false;
});
canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    needsDraw = true;
    camera.distance = Math.max(
      4,
      Math.min(10, camera.distance + event.deltaY * 0.004),
    );
  },
  { passive: false },
);
window.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.code === 'KeyP') toggleParticles();
  if (/^[0-9]$/.test(event.key)) {
    const index = event.key === '0' ? 9 : Number(event.key) - 1;
    const next = materialScenes[index];
    if (next) select(next.id);
  }
  if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault();
    paused = !paused;
    pauseLabel();
  }
  if (event.code === 'KeyR') {
    engine.reset();
    needsDraw = true;
    geometryDirty = true;
    interaction = undefined;
    pendingEdges.length = 0;
  }
});
canvas.addEventListener('pointerleave', () => {
  if (!dragging && scene.hover && interaction) {
    interaction = { ...interaction, phase: 'end', delta: [0, 0, 0] };
    enqueueEdge(interaction);
  }
});
reduced.addEventListener('change', () => {
  if (reduced.matches) {
    paused = true;
    pauseLabel();
  }
});
select(new URL(location.href).searchParams.get('scene') ?? 'slime');
pauseLabel();
void MaterialRenderer.create(canvas, failure)
  .then((renderer) => {
    function frame(now: number): void {
      const actualDt = lastFrame
        ? Math.max(0, (now - lastFrame) / 1000)
        : 1 / 60;
      const dt = Math.min(actualDt, 1 / 30);
      lastFrame = now;
      if (healthy && !document.hidden) {
        const rect = canvas.getBoundingClientRect();
        const scale = Math.min(
          devicePixelRatio,
          1.5,
          Math.sqrt(1_000_000 / Math.max(1, rect.width * rect.height)),
        );
        const width = Math.max(1, Math.round(rect.width * scale));
        const height = Math.max(1, Math.round(rect.height * scale));
        if (canvas.width !== width) {
          canvas.width = width;
          needsDraw = true;
        }
        if (canvas.height !== height) {
          canvas.height = height;
          needsDraw = true;
        }
        try {
          if (!paused) {
            const inputs = pendingEdges.splice(0);
            if (inputs.length) {
              if (interaction && interaction !== inputs.at(-1))
                inputs.push(interaction);
              for (const input of inputs)
                engine.step(dt / inputs.length, input);
            } else engine.step(dt, interaction);
          }
          if (!paused || needsDraw) {
            renderer.draw(
              engine.frame,
              camera,
              particleMode,
              !paused || geometryDirty,
            );
            needsDraw = false;
            geometryDirty = false;
          }
          if (interaction)
            interaction =
              interaction.phase === 'end'
                ? undefined
                : { ...interaction, delta: [0, 0, 0], phase: 'move' };
          samples++;
          elapsed += actualDt;
          if (elapsed > 0.75) {
            status.textContent = `${engine.frame.count.toLocaleString()} PARTICLES · ${paused ? 'PAUSED' : `${Math.round(samples / elapsed)} FPS`}`;
            samples = 0;
            elapsed = 0;
          }
        } catch {
          failure('The material stage stopped. Reload to reconnect.');
        }
      }
      if (healthy) runtime.frame(frame);
    }
    runtime.frame(frame);
  })
  .catch(() =>
    failure(
      'WebGPU could not start. Try a current Chrome or Edge browser with hardware acceleration enabled.',
    ),
  );
