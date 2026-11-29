import './playground.css';
import { SculptHistory } from '../core/sculpt-history';
import {
  PhysicalSculpture,
  type SculptSnapshot,
} from '../core/physical-sculpture';
import { projectCutStroke } from '../core/cut-stroke';
import { createKnifePass } from '../core/progressive-knife';
import { createKnifeContact } from './knife-contact';
import { createPaintSave } from './paint-save';
import {
  createMaterialSculpture,
  type WorkspaceMaterial,
} from '../core/material-workspaces';
import {
  readMaterialSculpture,
  saveMaterialSculpture,
} from '../platform/storage';
import { portfolioHref } from './portfolio';
import {
  playgroundSceneAt,
  playgroundScenes,
  resolvePlaygroundScene,
} from './playground-scenes';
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
import { createMaterialPointer, type PointerSample } from './playground-input';
import { advanceSculptFrame } from './sculpt-frame';
import { MaterialRenderer } from '../platform/material-renderer';
import { runtime } from '../platform/runtime';
import { createLogger } from '../platform/logger';
import { environment, parseConfig } from '../platform/config';

type EquippedTool = 'move' | 'sculpt' | 'knife' | 'smooth';

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) throw new Error('Missing application mount.');
const materialHints: Readonly<Record<string, string>> = {
  slime: 'Stretch · Slice · Rejoin',
  clay: 'Shape \u00b7 Cut \u00b7 Smooth',
  ice: 'Carve \u00b7 Refine \u00b7 Polish',
};
root.innerHTML = `<main class="playground" aria-label="NACRE material playground">
  <canvas id="material-stage" aria-label="Interactive material. Drag to shape it. Right-drag to orbit. Scroll to zoom."></canvas>
  <header class="playground-header"><a id="portfolio-return" class="portfolio-return" href="https://andreibautin.github.io/#nacre" aria-label="Return to NACRE in the portfolio" title="Back to portfolio"></a><a class="playground-brand" href="./?playground=1">NACRE</a><div class="playground-edition">INTERACTIVE MATERIALS</div></header>
  <div class="playground-actions"><button id="material-reset" aria-label="Reset material" title="Reset">↺</button><button id="material-pause" aria-label="Pause simulation" title="Pause">Ⅱ</button><button id="material-particles" aria-label="Show simulation particles" aria-pressed="false" title="Show particles (P)"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="8" r="1.4"/><circle cx="16" cy="5" r="1.4"/><circle cx="12" cy="13" r="1.4"/><circle cx="18" cy="18" r="1.4"/><circle cx="5" cy="18" r="1.4"/></svg></button><button id="material-fullscreen" aria-label="Enter fullscreen" title="Fullscreen">⛶</button></div>
  <div class="playground-caption"><h1 id="material-name"></h1><p id="material-hint"></p></div>
  <section class="sculpt-tests" aria-label="Equip a tool"><div class="test-actions">${(['move', 'sculpt', 'knife', 'smooth'] as const).map((tool) => `<button data-tool="${tool}" aria-pressed="${tool === 'move'}">${{ move: 'Move', sculpt: 'Sculpt', knife: 'Knife', smooth: 'Smooth' }[tool]}</button>`).join('')}</div><div class="test-options"><button id="sculpt-undo" disabled>Undo</button></div><p id="test-status" role="status" aria-live="polite"></p></section>
  <nav class="material-dock" aria-label="Materials">${playgroundScenes.map((scene, index) => `<button type="button" data-material="${scene.id}" title="${scene.name} (${index + 1})" aria-pressed="false"><span>${scene.name}</span><small>${materialHints[scene.id]}</small></button>`).join('')}</nav>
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
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let paused = reduced.matches;
let healthy = true;
let particleMode = false;
let needsDraw = true;
let geometryDirty = true;
let material = resolvePlaygroundScene(
  new URL(location.href).searchParams.get('scene') ?? 'slime',
).id as WorkspaceMaterial;
let engine = new PhysicalSculpture(
  readMaterialSculpture(material) ?? createMaterialSculpture(material),
);
const workspaces = new Map<WorkspaceMaterial, SculptSnapshot>([
  [material, engine.state],
]);
const histories = new Map<WorkspaceMaterial, SculptHistory>();
let undo = new SculptHistory();
histories.set(material, undo);
let equipped: EquippedTool = 'move';
let toolStroke:
  | {
      id: number;
      from: { x: number; y: number };
      projection: SculptSnapshot;
      view: Camera;
      viewport: { left: number; top: number; width: number; height: number };
    }
  | undefined;
let brushSample: PointerSample | undefined;
let lastSaved = 0;
const testStatus = element('test-status');
const undoButton = element<HTMLButtonElement>('sculpt-undo');
const testButtons = [
  ...root.querySelectorAll<HTMLButtonElement>('[data-tool]'),
];
function cancelTools(): void {
  knifeContact.cancel();
  brushSample = undefined;
  const held = toolStroke?.id;
  toolStroke = undefined;
  releaseCapture(held);
  testButtons.forEach((button) => {
    button.disabled = !healthy;
  });
  undoButton.disabled = !healthy || undo.length === 0;
}
const cutSave = createPaintSave(
  (callback) => runtime.frame(callback),
  writeSculpture,
);
const knifeContact = createKnifeContact({
  create: createKnifePass,
  read: () => engine.state,
  remember(snapshot) {
    if (undo.remember(snapshot)) undoButton.disabled = false;
  },
  changed() {
    engine.changed = true;
    engine.sync();
    needsDraw = true;
    geometryDirty = true;
    testStatus.textContent = 'Keep sculpting, or Undo.';
  },
  save: () => cutSave.request(),
});
function writeSculpture(): void {
  workspaces.set(material, engine.state);
  if (!saveMaterialSculpture(material, engine.state))
    testStatus.textContent =
      'Browser save unavailable. Keep this page open to retain your sculpture.';
}
function persist(): void {
  cutSave.flush();
}
function checkpoint(): void {
  if (undo.remember(engine.state)) {
    undoButton.disabled = false;
  }
}
function adoptSculpture(snapshot: SculptSnapshot): void {
  knifeContact.cancel();
  const held = toolStroke?.id;
  toolStroke = undefined;
  releaseCapture(held);
  const filter = engine.brushMaterial;
  engine = new PhysicalSculpture(snapshot);
  engine.brushMaterial = filter;
  needsDraw = true;
  geometryDirty = true;
  releaseCapture(pointers.discard());
}
function replaceSculpture(snapshot: SculptSnapshot): void {
  adoptSculpture(snapshot);
  persist();
}
undoButton.addEventListener('click', () => {
  if (!stageFailure.acceptSolverCommand()) return;
  finishBrush();
  cancelTools();
  const previous = undo.restore();
  if (previous) {
    replaceSculpture(previous);
    testStatus.textContent = 'Restored previous sculpture.';
  }
  undoButton.disabled = undo.length === 0;
});
for (const button of testButtons)
  button.addEventListener('click', () => {
    if (!stageFailure.acceptSolverCommand()) return;
    finishBrush();
    cancelTools();
    engine.release();
    releaseCapture(pointers.discard());
    toolStroke = undefined;
    equipped = button.dataset['tool'] as EquippedTool;
    testButtons.forEach((entry) =>
      entry.setAttribute('aria-pressed', String(entry === button)),
    );
    hint.textContent = toolHint();
  });
function toolHint(): string {
  return equipped === 'move'
    ? 'Drag to move material · Right-drag to orbit'
    : equipped === 'sculpt'
      ? 'Brush to build up \u00b7 Shift to press inward'
      : equipped === 'knife'
        ? {
            slime: 'Drag through to stretch and part',
            clay: 'Drag steadily to slice through',
            ice: 'Drag to score and fracture',
          }[material]
        : 'Brush to soften bumps and blend the surface';
}
function aimKnife(point: { clientX: number; clientY: number }): void {
  if (!toolStroke) return;
  const tool = projectCutStroke(
    toolStroke.projection,
    toolStroke.view,
    toolStroke.viewport,
    toolStroke.from,
    { x: point.clientX, y: point.clientY },
  );
  if (tool?.kind === 'knife') knifeContact.update(tool);
}
function isBrush(): boolean {
  return equipped === 'sculpt' || equipped === 'smooth';
}
function markBrushChange(changed: boolean): void {
  if (!changed) return;
  needsDraw = true;
  geometryDirty = true;
  testStatus.textContent = 'Keep sculpting, or Undo.';
}
function applyBrushes(seconds: number): void {
  if (!isBrush()) return;
  markBrushChange(
    advanceSculptFrame(
      engine,
      pointers,
      equipped,
      true,
      seconds,
      cameraBasis(camera).forward,
    ),
  );
}
function finishBrush(pointerId?: number): void {
  if (!isBrush()) return;
  const held = pointers.end(pointerId);
  applyBrushes(1 / 60);
  brushSample = undefined;
  releaseCapture(held);
  engine.release();
}
const camera: Camera = { yaw: 0.35, pitch: 0.23, distance: 6.4, targetY: -0.5 };
const pointers = createMaterialPointer();
const simulationControls: HTMLButtonElement[] = [
  element('material-reset'),
  pause,
  element('material-particles'),
  ...root.querySelectorAll<HTMLButtonElement>('[data-material]'),
  ...testButtons,
  undoButton,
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
  cancelTools();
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
  const next = resolvePlaygroundScene(id);
  finishBrush();
  cancelTools();
  persist();
  material = next.id as WorkspaceMaterial;
  engine = new PhysicalSculpture(
    workspaces.get(material) ??
      readMaterialSculpture(material) ??
      createMaterialSculpture(material),
  );
  undo = histories.get(material) ?? new SculptHistory();
  histories.set(material, undo);
  undoButton.disabled = undo.length === 0;
  needsDraw = true;
  geometryDirty = true;
  engine.release();
  releaseCapture(pointers.discard());
  pointers.hover = next.hover;
  plane = [0, 0, 0];
  label.textContent = next.name.toUpperCase();
  hint.textContent = toolHint();
  for (const button of root!.querySelectorAll<HTMLButtonElement>(
    '[data-material]',
  )) {
    button.setAttribute(
      'aria-pressed',
      String(button.dataset['material'] === next.id),
    );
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
  if (toolStroke || pointers.ownerId !== undefined) return;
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
    if (equipped === 'knife') {
      engine.release();
      const projection = knifeContact.begin();
      if (!projection) return;
      toolStroke = {
        id: event.pointerId,
        from: { x: event.clientX, y: event.clientY },
        projection,
        view: { ...camera },
        viewport: {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        },
      };
      canvas.setPointerCapture(event.pointerId);
      return;
    }
    if (isBrush() && !Number.isFinite(best)) {
      testStatus.textContent = 'Aim at the material.';
      return;
    }
    checkpoint();
  }
  const sample: PointerSample = {
    pointerId: event.pointerId,
    button: event.button,
    shiftKey: event.shiftKey,
    clientX: event.clientX,
    clientY: event.clientY,
    point: event.button === 0 ? pointer(event) : [0, 0, 0],
  };
  const result = pointers.down(sample);
  if (result.capture && event.button === 0 && isBrush()) brushSample = sample;
  if (result.capture) canvas.setPointerCapture(result.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (!stageFailure.acceptSolverCommand()) return;
  if (toolStroke && event.pointerId !== toolStroke.id) return;
  if (toolStroke) {
    aimKnife(event);
    return;
  }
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
  const sample: PointerSample = {
    pointerId: event.pointerId,
    button: event.button,
    shiftKey: event.shiftKey,
    clientX: event.clientX,
    clientY: event.clientY,
    point: pointer(event),
  };
  if (isBrush()) brushSample = sample;
  pointers.contactMove(sample);
});
// Shift changes a held sculpting brush even without another mouse movement.
function sculptModifier(event: KeyboardEvent): void {
  if (
    event.key !== 'Shift' ||
    equipped !== 'sculpt' ||
    !pointers.dragging ||
    !brushSample ||
    !stageFailure.acceptSolverCommand()
  )
    return;
  brushSample = { ...brushSample, shiftKey: event.type === 'keydown' };
  pointers.contactMove(brushSample);
}
window.addEventListener('keydown', sculptModifier);
window.addEventListener('keyup', sculptModifier);
function release(event: PointerEvent): void {
  const stroke = toolStroke;
  if (stroke?.id === event.pointerId) {
    if (event.type === 'pointerup') {
      aimKnife(event);
      knifeContact.end();
    } else knifeContact.cancel();
    toolStroke = undefined;
    releaseCapture(stroke.id);
    return;
  }
  if (isBrush()) {
    if (pointers.ownerId !== event.pointerId) return;
    finishBrush(event.pointerId);
    cutSave.request();
    return;
  }
  releaseCapture(pointers.end(event.pointerId));
  engine.release();
  persist();
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('lostpointercapture', (event) => {
  if (isBrush() && pointers.ownerId === event.pointerId) {
    finishBrush(event.pointerId);
    cutSave.request();
    return;
  }
  if (toolStroke?.id === event.pointerId) {
    toolStroke = undefined;
    knifeContact.cancel();
  }
  releaseCapture(pointers.end(event.pointerId));
});
canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    if (
      !stageFailure.acceptSolverCommand() ||
      toolStroke ||
      (isBrush() && pointers.dragging)
    )
      return;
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
  cancelTools();
  checkpoint();
  replaceSculpture(createMaterialSculpture(material));
  needsDraw = true;
  geometryDirty = true;
  releaseCapture(pointers.discard());
}
bindMaterialShortcuts(
  window,
  guardSimulationCommands(stageFailure, {
    selectIndex(index) {
      const next = playgroundSceneAt(index);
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
  finishBrush();
  knifeContact.cancel();
  persist();
  const held = toolStroke?.id;
  toolStroke = undefined;
  releaseCapture(held);
  releaseCapture(pointers.end());
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    finishBrush();
    cancelTools();
    releaseCapture(pointers.hide());
    engine.release();
    persist();
  } else pointers.show();
});
reduced.addEventListener('change', () => {
  if (!stageFailure.acceptSolverCommand()) return;
  if (reduced.matches) {
    paused = true;
    pauseLabel();
  }
});
select(new URL(location.href).searchParams.get('scene') ?? 'slime');
window.addEventListener('pagehide', () => {
  finishBrush();
  persist();
  cancelTools();
});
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
          markBrushChange(
            advanceSculptFrame(
              engine,
              pointers,
              equipped,
              paused,
              dt,
              cameraBasis(camera).forward,
            ),
          );
          knifeContact.advance(dt);
          if (!paused || needsDraw) {
            renderer.draw(
              engine.frame,
              camera,
              particleMode,
              engine.changed || geometryDirty,
            );
            needsDraw = false;
            geometryDirty = false;
            entry.presented();
          }
          samples++;
          if (now - lastSaved > 3000 && !cutSave.pending) {
            persist();
            lastSaved = now;
          }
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
