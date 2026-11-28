import './playground.css';
import { portfolioHref } from './portfolio';
import { materialScenes } from '../application/materials';
import { cameraBasis, pointOnPlane, pointerRay } from '../core/camera';
import type { Camera, Vec3 } from '../core/project';
import {
  bindFullscreenControl,
  bindMaterialShortcuts,
} from './playground-controls';
import {
  createPlaygroundFailure,
  guardSimulationCommands,
} from './playground-failure';
import { createPlaygroundEntry } from './playground-entry';
import { createMaterialPointer } from './playground-input';
import { MaterialRenderer } from '../platform/material-renderer';
import { runtime } from '../platform/runtime';
import { createLogger } from '../platform/logger';
import { environment, parseConfig } from '../platform/config';

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) throw new Error('Missing application mount.');
root.innerHTML = `<main class="playground" aria-label="NACRE material playground">
  <canvas id="material-stage" aria-label="Interactive material. Drag to shape it. Right-drag to orbit. Scroll to zoom."></canvas>
  <header class="playground-header"><a id="portfolio-return" class="portfolio-return" href="https://andreibautin.github.io/#nacre" aria-label="Return to NACRE in the portfolio" title="Back to portfolio"></a><a class="playground-brand" href="./?playground=1">NACRE</a><div class="playground-edition">INTERACTIVE MATERIALS</div></header>
  <div class="playground-actions"><button id="material-reset" aria-label="Reset material" title="Reset">↺</button><button id="material-pause" aria-label="Pause simulation" title="Pause">Ⅱ</button><button id="material-particles" aria-label="Show simulation particles" aria-pressed="false" title="Show particles (P)"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="8" r="1.4"/><circle cx="16" cy="5" r="1.4"/><circle cx="12" cy="13" r="1.4"/><circle cx="18" cy="18" r="1.4"/><circle cx="5" cy="18" r="1.4"/></svg></button><button id="material-fullscreen" aria-label="Enter fullscreen" title="Fullscreen">⛶</button></div>
  <div class="playground-caption"><h1 id="material-name"></h1><p id="material-hint"></p></div>
  <nav class="material-dock" aria-label="Materials">${materialScenes.map((scene, index) => `<button data-material="${scene.id}" aria-label="${scene.name}" title="${scene.name} (${(index + 1) % 10})" aria-pressed="false" style="--swatch:${scene.color}"><img src="/materials/${scene.id}.png" alt="" width="72" height="54" draggable="false"><span>${scene.id === 'magnetic-particles' ? 'MAGNETIC' : scene.id === 'liquid-metal' ? 'METAL' : scene.name}</span></button>`).join('')}</nav>
  <div class="playground-status" id="material-status" role="status">CONNECTING TO GPU</div>
  <a class="playground-help" href="./?studio=legacy">SCULPTURE ARCHIVE ↗</a>
  <div class="playground-error" id="material-error" role="alert" hidden></div>
</main>`;
root
  .querySelector<HTMLAnchorElement>('#portfolio-return')
  ?.setAttribute('href', portfolioHref(window.location));
const entry = createPlaygroundEntry({
  target: root.querySelector<HTMLElement>('.playground')!,
  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  setTimer: (callback, ms) => window.setTimeout(callback, ms),
  clearTimer: (handle) => window.clearTimeout(handle as number),
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) entry.restored();
});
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
const pointers = createMaterialPointer();
const simulationControls: HTMLButtonElement[] = [
  element('material-reset'),
  pause,
  element('material-particles'),
  ...root.querySelectorAll<HTMLButtonElement>('[data-material]'),
];
const stageFailure = createPlaygroundFailure({
  status,
  controls: simulationControls,
  releaseHeld() {
    releaseCapture(pointers.end());
  },
  presentError(message, onReload) {
    const error = element('material-error');
    error.textContent = message;
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.textContent = 'Reload';
    reload.addEventListener('click', onReload);
    error.append(reload);
    error.hidden = false;
  },
  reload() {
    location.reload();
  },
});
let plane: Vec3 = [0, 0, 0];
let lastFrame = 0;
let samples = 0;
let elapsed = 0;
function failure(message: string): void {
  healthy = false;
  entry.failed();
  if (stageFailure.enter(message)) log('error', 'gpu_failure');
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
  if (!stageFailure.acceptSolverCommand()) return;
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
  releaseCapture(pointers.discard());
  pointers.hover = next.hover;
  plane = [0, 0, 0];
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
element('material-reset').addEventListener('click', () => resetMaterial());
pause.addEventListener('click', () => {
  if (!stageFailure.acceptSolverCommand()) return;
  paused = !paused;
  pauseLabel();
});
function toggleParticles(): void {
  if (!stageFailure.acceptSolverCommand()) return;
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
bindFullscreenControl(element('material-fullscreen'), document, root, () => {
  stageFailure.writeStatus('FULLSCREEN UNAVAILABLE');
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
function releaseCapture(pointerId: number | undefined): void {
  if (pointerId === undefined) return;
  if (canvas.hasPointerCapture(pointerId))
    canvas.releasePointerCapture(pointerId);
}
canvas.addEventListener('pointerdown', (event) => {
  if (!stageFailure.acceptSolverCommand()) return;
  if (!pointers.acceptsDown(event.pointerId, event.button)) return;
  if (event.button === 0) {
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
  }
  const result = pointers.down({
    pointerId: event.pointerId,
    button: event.button,
    shiftKey: event.shiftKey,
    clientX: event.clientX,
    clientY: event.clientY,
    point: event.button === 0 ? pointer(event) : [0, 0, 0],
  });
  if (result.capture) canvas.setPointerCapture(result.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (!stageFailure.acceptSolverCommand()) return;
  const kind = pointers.moveKind(event.pointerId);
  if (kind === 'ignore') return;
  if (kind === 'orbit') {
    const delta = pointers.orbitMove(event.clientX, event.clientY);
    needsDraw = true;
    camera.yaw -= delta.dx * 0.006;
    camera.pitch = Math.max(
      -0.65,
      Math.min(1.15, camera.pitch + delta.dy * 0.006),
    );
    return;
  }
  pointers.contactMove({
    pointerId: event.pointerId,
    button: event.button,
    shiftKey: event.shiftKey,
    clientX: event.clientX,
    clientY: event.clientY,
    point: pointer(event),
  });
});
function release(event: PointerEvent): void {
  releaseCapture(pointers.end(event.pointerId));
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('lostpointercapture', (event) => {
  releaseCapture(pointers.end(event.pointerId));
});
canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    if (!stageFailure.acceptSolverCommand()) return;
    needsDraw = true;
    camera.distance = Math.max(
      4,
      Math.min(10, camera.distance + event.deltaY * 0.004),
    );
  },
  { passive: false },
);
function resetMaterial(): void {
  if (!stageFailure.acceptSolverCommand()) return;
  engine.reset();
  needsDraw = true;
  geometryDirty = true;
  releaseCapture(pointers.discard());
}
bindMaterialShortcuts(
  window,
  guardSimulationCommands(stageFailure, {
    selectIndex(index) {
      const next = materialScenes[index];
      if (next) select(next.id);
    },
    reset: resetMaterial,
    toggleParticles,
    togglePause() {
      paused = !paused;
      pauseLabel();
    },
  }),
);
canvas.addEventListener('pointerleave', () => {
  pointers.leave();
});
window.addEventListener('blur', () => {
  releaseCapture(pointers.end());
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseCapture(pointers.hide());
  else pointers.show();
});
reduced.addEventListener('change', () => {
  if (!stageFailure.acceptSolverCommand()) return;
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
          const gesture = pointers.frame(paused);
          if (gesture.run) {
            if (gesture.steps.length) {
              for (const input of gesture.steps)
                engine.step(dt / gesture.steps.length, input);
            } else engine.step(dt);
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
            entry.presented();
          }
          samples++;
          elapsed += actualDt;
          if (elapsed > 0.75) {
            stageFailure.writeStatus(
              `${engine.frame.count.toLocaleString()} PARTICLES · ${paused ? 'PAUSED' : `${Math.round(samples / elapsed)} FPS`}`,
            );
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
