import { markup, icons } from './markup';
import { portfolioHref } from './portfolio';
import { Studio } from '../application/studio';
import {
  cameraBasis,
  pickParticle,
  pointOnPlane,
  pointerRay,
} from '../core/camera';
import { advanceStroke } from '../core/gesture';
import {
  MAX_FILE_BYTES,
  isAnimatedMaterial,
  parseProject,
  type Material,
  type Preset,
  type Tool,
  type Vec3,
} from '../core/project';
import { FluidGPU } from '../platform/gpu';
import { BrowserStore, deleteProject } from '../platform/storage';
import { runtime } from '../platform/runtime';
import { parseConfig, environment } from '../platform/config';
import { createLogger } from '../platform/logger';
import { StudioAudio } from '../platform/audio';
import { encodeImage, thumbnailData } from '../platform/image';

document.querySelector<HTMLDivElement>('#app')!.innerHTML = markup();
document
  .querySelector<HTMLAnchorElement>('#portfolio-return')
  ?.setAttribute('href', portfolioHref(window.location));
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing studio control: ${id}`);
  return el as T;
};
const canvas = $<HTMLCanvasElement>('sculpture');
const { config, warnings } = parseConfig(environment);
const log = createLogger(config.logLevel);
for (const warning of warnings) log('warn', warning);
const audio = new StudioAudio();
let toastUntil = 0;
function toast(message: string, error = false): void {
  const dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
  if (dialog) {
    let feedback = dialog.querySelector<HTMLElement>('.dialog-feedback');
    if (!feedback) {
      feedback = document.createElement('p');
      feedback.className = 'dialog-feedback';
      dialog.querySelector('.dialog-head')?.after(feedback);
    }
    feedback.setAttribute('role', error ? 'alert' : 'status');
    feedback.classList.toggle('error', error);
    feedback.textContent = message;
  }
  const el = $('toast');
  el.textContent = message;
  el.classList.toggle('error', error);
  el.hidden = false;
  toastUntil = runtime.now() + 5000;
}
let healthy = true;
function failure(message: string): void {
  healthy = false;
  $('loading').hidden = true;
  const panel = $('gpu-error');
  panel.hidden = false;
  panel.replaceChildren();
  const text = document.createElement('p');
  text.textContent = message;
  panel.append(text);
  const button = document.createElement('button');
  button.className = 'button primary';
  button.textContent = 'Reload studio';
  button.onclick = () => location.reload();
  panel.append(button);
  log('error', 'gpu_failure');
}
const store = new BrowserStore();
let studio: Studio;
let tool: Tool = 'pull';
let sequence: Promise<void> = Promise.resolve();
let autoSaveAt = 0;
let recentFrame = 0;
let averageFrame = 16.67;
let frameCount = 0;
let resolution = 0.85;
let lastSceneFrame = 0;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let materialTime = 0;
function viewSettings() {
  return {
    ...studio.project,
    time: materialTime,
    slimeIdle: !reducedMotion.matches,
  };
}
let pointer:
  | {
      id: number;
      x: number;
      y: number;
      orbit: boolean;
      point: Vec3 | undefined;
      last: Vec3 | undefined;
      active: boolean;
      released: boolean;
      desired: Vec3 | undefined;
      tool: Tool;
    }
  | undefined;
const toolHints: Record<Tool, string> = {
  pull: 'Grab the liquid and draw it into a new shape. Bring droplets together to merge.',
  divide:
    'Hold on a connecting region to push its two sides apart. Pull droplets together to merge.',
  freeze:
    'Paint over the liquid to hold it in space. Everything around it can keep flowing.',
  thaw: 'Paint over a frozen area to release it back into motion.',
  orbit: 'Drag anywhere to turn your sculpture. Scroll to get closer.',
};

function update(): void {
  const p = studio.project;
  if (document.activeElement !== $('project-name'))
    $<HTMLInputElement>('project-name').value = p.name;
  document
    .querySelectorAll<HTMLButtonElement>('[data-material]')
    .forEach((b) => {
      const chosen = b.dataset['material'] === p.material;
      b.classList.toggle('selected', chosen);
      b.setAttribute('aria-pressed', String(chosen));
    });
  document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => {
    const chosen = b.dataset['preset'] === p.preset;
    b.classList.toggle('selected', chosen);
    b.setAttribute('aria-pressed', String(chosen));
  });
  for (const [id, selected] of [
    ['zero-gravity', !p.gravity],
    ['tabletop', p.gravity],
  ] as const) {
    $(id).classList.toggle('selected', selected);
    $(id).setAttribute('aria-pressed', String(selected));
  }
  $('environment-hint').textContent = p.gravity
    ? 'Tabletop gravity'
    : 'Zero gravity';
  $('artwork-label').textContent =
    `${p.preset === 'fold' ? 'RIBBON' : p.preset.toUpperCase()} / ${p.material.toUpperCase()}`;
  $('simulation-status').textContent = studio.running
    ? 'Liquid in motion'
    : 'Ready to shape';
  $('play').innerHTML = studio.running
    ? `${icons.pause}<span>Pause</span>`
    : `${icons.play}<span>Play</span>`;
  $<HTMLInputElement>('light').value = String(Math.round(p.light * 100));
  $('light-output').textContent = `${Math.round(p.light * 100)}%`;
  $<HTMLButtonElement>('undo').disabled = !studio.history.canUndo;
  $<HTMLButtonElement>('redo').disabled = !studio.history.canRedo;
}
function changed(): void {
  studio.touch();
  autoSaveAt = runtime.now() + 1800;
  $('save-status').textContent = 'Unsaved changes';
}
function perform(task: () => Promise<void>): void {
  sequence = sequence.then(async () => {
    if (!studio || !healthy) return;
    studio.locked = true;
    try {
      await task();
    } catch (error) {
      toast(
        error instanceof Error
          ? error.message
          : 'Something went wrong. Your open artwork is unchanged.',
        true,
      );
      log('warn', 'studio_command_failed');
    } finally {
      studio.locked = false;
      studio.dirty = true;
      update();
    }
  });
}
function selectTool(next: Tool): void {
  tool = next;
  studio.engine.brush.tool = next;
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => {
    const active = b.dataset['tool'] === tool;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  $('tool-hint').textContent = toolHints[tool];
  $('brush-cursor').className = `brush-cursor ${tool}`;
  canvas.style.cursor = tool === 'orbit' ? 'grab' : 'crosshair';
}
async function saveArtwork(copy: boolean, quiet: boolean): Promise<void> {
  const pixels = await studio.engine.capture(viewSettings(), 240, 160);
  studio.project.thumbnail = await thumbnailData(
    await encodeImage(pixels, 240, 160, 'image/jpeg'),
  );
  if (copy) await studio.saveCopy();
  else await studio.save();
  $('save-status').textContent = 'Saved in this browser';
  if (!quiet) {
    toast(
      copy ? 'Saved a new editable copy.' : 'Sculpture saved in this browser.',
    );
    audio.play('save');
  }
}
function save(quiet = false): void {
  perform(() => saveArtwork(false, quiet));
}
function saveCopy(): void {
  perform(() => saveArtwork(true, false));
}
function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function fileName(): string {
  return (
    studio.project.name
      .replace(/[^a-zA-Z0-9 _-]/g, '')
      .trim()
      .slice(0, 60) || 'Nacre sculpture'
  );
}
async function showProjects(): Promise<void> {
  $('projects-dialog').querySelector('.dialog-feedback')?.remove();
  const dialog = $<HTMLDialogElement>('projects-dialog');
  const projects = await store.list();
  const list = $('project-list');
  list.replaceChildren();
  if (projects.length === 0)
    list.innerHTML =
      '<p class="empty-projects">Your first sculpture is waiting to be saved.</p>';
  for (const p of projects) {
    const row = document.createElement('div');
    row.className = 'project-row';
    const info = document.createElement('div');
    info.className = 'project-info';
    const title = document.createElement('strong');
    title.textContent = p.name;
    const detail = document.createElement('small');
    detail.textContent = `${p.material} · ${p.particles.length / 8} particles · ${p.gravity ? 'tabletop' : 'zero gravity'}`;
    info.append(title, detail);
    const open = document.createElement('button');
    open.className = 'button subtle';
    open.textContent = 'Open';
    open.onclick = () =>
      perform(async () => {
        await studio.checkpoint();
        studio.restore(p);
        studio.unsaved = false;
        dialog.close();
        $('save-status').textContent = 'Restored from this browser';
        toast('Editable sculpture restored.');
      });
    const remove = document.createElement('button');
    remove.className = 'icon-button delete-project';
    remove.textContent = '×';
    remove.title = `Delete ${p.name}`;
    remove.setAttribute('aria-label', `Delete ${p.name}`);
    remove.onclick = () =>
      perform(async () => {
        await deleteProject(store, p, runtime.now());
        if (studio.project.id === p.id) {
          studio.project.id = runtime.id();
          studio.unsaved = true;
          autoSaveAt = 0;
          $('save-status').textContent = 'Removed from collection';
        }
        await showProjects();
        toast(
          'Removed from your collection. The open artwork is still editable.',
        );
      });
    if (p.thumbnail) {
      const image = document.createElement('img');
      image.src = p.thumbnail;
      image.alt = '';
      image.className = 'project-thumbnail';
      row.append(image);
    }
    row.append(info, open, remove);
    list.append(row);
  }
  if (!dialog.open) dialog.showModal();
}
function bindControls(): void {
  $('fullscreen').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      toast(
        'Fullscreen is unavailable in this browser window. The studio still fills the page.',
        true,
      );
    }
  };
  document.addEventListener('fullscreenchange', () => {
    const active = Boolean(document.fullscreenElement);
    const label = active ? 'Exit fullscreen' : 'Fullscreen';
    const button = $('fullscreen');
    button.innerHTML = `${icons.fullscreen}<span>${label}</span>`;
    button.setAttribute(
      'aria-label',
      active ? 'Exit fullscreen' : 'Enter fullscreen',
    );
    button.setAttribute('aria-pressed', String(active));
    button.title = `${label} (F)`;
    studio.dirty = true;
  });
  $('toggle-overlays').onclick = () => {
    const hidden = document.body.classList.toggle('controls-hidden');
    const label = hidden ? 'Show controls' : 'Hide controls';
    $('toggle-overlays').innerHTML = `${icons.panels}<span>${label}</span>`;
    $('toggle-overlays').setAttribute('aria-label', label);
    $('toggle-overlays').setAttribute('aria-pressed', String(hidden));
    $('toggle-overlays').title = `${label} (H)`;
    $('brush-cursor').hidden = true;
  };
  document
    .querySelectorAll<HTMLButtonElement>('[data-tool]')
    .forEach((b) => (b.onclick = () => selectTool(b.dataset['tool'] as Tool)));
  document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach(
    (b) =>
      (b.onclick = () =>
        perform(async () => {
          await studio.preset(b.dataset['preset'] as Preset);
          studio.running =
            studio.project.material === 'slime' && !reducedMotion.matches;
          changed();
        })),
  );
  document.querySelectorAll<HTMLButtonElement>('[data-material]').forEach(
    (b) =>
      (b.onclick = () =>
        perform(async () => {
          await studio.checkpoint();
          const previous = studio.project.material;
          studio.project.material = b.dataset['material'] as Material;
          if (studio.project.material === 'slime') {
            studio.engine.rebaseElastic();
            studio.running = !reducedMotion.matches;
          } else if (previous === 'slime') studio.running = false;
          changed();
        })),
  );
  for (const [id, property] of [
    ['brush-size', 'radius'],
    ['brush-strength', 'strength'],
  ] as const) {
    $<HTMLInputElement>(id).oninput = () => {
      const value = Number($<HTMLInputElement>(id).value);
      $(`${id}-output`).textContent = String(value);
      studio.engine.brush[property] =
        property === 'radius' ? value / 100 : value / 50;
      studio.dirty = true;
    };
  }
  studio.engine.brush.strength = 1.3;
  $<HTMLInputElement>('light').oninput = () => {
    studio.project.light = Number($<HTMLInputElement>('light').value) / 100;
    $('light-output').textContent =
      `${Math.round(studio.project.light * 100)}%`;
    changed();
  };
  $<HTMLInputElement>('project-name').onchange = () => {
    studio.project.name =
      $<HTMLInputElement>('project-name').value.trim() || 'Untitled sculpture';
    changed();
    update();
  };
  for (const [id, gravity] of [
    ['zero-gravity', false],
    ['tabletop', true],
  ] as const)
    $(id).onclick = () =>
      perform(async () => {
        await studio.checkpoint();
        studio.project.gravity = gravity;
        changed();
      });
  for (const [id, frozen] of [
    ['freeze-all', true],
    ['thaw-all', false],
  ] as const)
    $(id).onclick = () =>
      perform(async () => {
        await studio.checkpoint();
        studio.engine.freezeAll(frozen);
        studio.engine.draw(studio.project, 0, false);
        changed();
        audio.play('freeze');
        toast(
          frozen
            ? 'Form anchored. Thaw any area to release it.'
            : 'All regions released.',
        );
      });
  $('play').onclick = () => {
    studio.running = !studio.running;
    changed();
    update();
  };
  $('undo').onclick = () =>
    perform(async () => {
      if (await studio.undo()) changed();
    });
  $('redo').onclick = () =>
    perform(async () => {
      if (await studio.redo()) changed();
    });
  $('reset').onclick = () =>
    perform(async () => {
      await studio.preset(studio.project.preset);
      studio.running =
        studio.project.material === 'slime' && !reducedMotion.matches;
      changed();
      toast('Starting form restored. Undo brings your sculpture back.');
    });
  $('save').onclick = () => save();
  $('save-copy').onclick = () => {
    saveCopy();
    $<HTMLDialogElement>('projects-dialog').close();
  };
  $('projects').onclick = () => perform(showProjects);
  $('backup').onclick = () =>
    perform(async () => {
      const data = await studio.snapshot();
      download(
        new Blob([JSON.stringify(data)], { type: 'application/json' }),
        `${fileName()}.nacre`,
      );
      toast('Editable project backup exported.');
    });
  $('import').onclick = () => $<HTMLInputElement>('import-file').click();
  $<HTMLInputElement>('import-file').onchange = () => {
    const input = $<HTMLInputElement>('import-file');
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    perform(async () => {
      if (file.size > MAX_FILE_BYTES)
        throw new Error('Project file is too large (2 MB maximum).');
      const snapshot = parseProject(await file.text());
      await studio.checkpoint();
      studio.restore(snapshot);
      changed();
      $<HTMLDialogElement>('projects-dialog').close();
      toast('Project imported. Save to keep it in this browser.');
    });
  };
  $('sound').onclick = () => {
    audio.muted = !audio.muted;
    $('sound').style.opacity = audio.muted ? '.4' : '1';
    $('sound').setAttribute('aria-pressed', String(audio.muted));
    $('sound').setAttribute(
      'aria-label',
      audio.muted ? 'Enable sound' : 'Mute sound',
    );
    $('sound').title = audio.muted ? 'Enable sound' : 'Mute sound';
    if (!audio.muted) audio.play('touch');
  };
  $('help').onclick = () => $<HTMLDialogElement>('help-dialog').showModal();
  document
    .querySelectorAll<HTMLButtonElement>('.close-dialog')
    .forEach((b) => (b.onclick = () => b.closest('dialog')?.close()));
  document.querySelectorAll<HTMLDialogElement>('dialog').forEach(
    (dialog) =>
      (dialog.onclick = (e) => {
        if (e.target === dialog) {
          const r = dialog.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            dialog.close();
        }
      }),
  );
  $('capture').onclick = () =>
    perform(async () => {
      const button = $('capture');
      button.classList.add('busy');
      try {
        const pixels = await studio.engine.capture(viewSettings(), 3840, 2160);
        const blob = await encodeImage(pixels, 3840, 2160);
        download(blob, `${fileName()}.png`);
        toast('4K image captured — just your sculpture, no controls.');
        audio.play('save');
      } finally {
        studio.dirty = true;
        button.classList.remove('busy');
      }
    });
  document.addEventListener('keydown', (event) => {
    if (
      event.target instanceof HTMLInputElement ||
      document.querySelector('dialog[open]')
    )
      return;
    if (event.code === 'Space') {
      event.preventDefault();
      $('play').click();
    }
    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key.toLowerCase() === 'f') $('fullscreen').click();
      if (event.key.toLowerCase() === 'h') $('toggle-overlays').click();
    }
    const shortcut: Record<string, Tool> = {
      '1': 'pull',
      '2': 'divide',
      '3': 'freeze',
      '4': 'thaw',
      '5': 'orbit',
    };
    const selected = shortcut[event.key];
    if (selected) selectTool(selected);
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      $(event.shiftKey ? 'redo' : 'undo').click();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      save();
    }
  });
  bindPointer();
}
function rayAt(clientX: number, clientY: number) {
  const r = canvas.getBoundingClientRect();
  return pointerRay(
    viewSettings().camera,
    ((clientX - r.left) / r.width) * 2 - 1,
    1 - ((clientY - r.top) / r.height) * 2,
    r.width / r.height,
  );
}
function finishStroke(): void {
  const active = pointer?.active;
  pointer = undefined;
  studio.engine.brush.active = false;
  studio.engine.brush.delta = [0, 0, 0];
  studio.engine.brush.tool = tool;
  canvas.style.cursor = tool === 'orbit' ? 'grab' : 'crosshair';
  if (active) {
    changed();
    update();
  }
}
function bindPointer(): void {
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointerdown = (e) => {
    if (studio.locked || pointer) return;
    canvas.setPointerCapture(e.pointerId);
    pointer = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      orbit: e.button === 2 || e.altKey || tool === 'orbit',
      point: undefined,
      last: undefined,
      active: false,
      released: false,
      desired: undefined,
      tool,
    };
    if (pointer.orbit) {
      canvas.style.cursor = 'grabbing';
      return;
    }
    const current = pointer;
    perform(async () => {
      const data = await studio.engine.readParticles();
      if (pointer !== current) return;
      const ray = rayAt(e.clientX, e.clientY);
      const hit = pickParticle(data, ray.origin, ray.direction);
      if (!hit) {
        toast('Start your stroke directly on the liquid.');
        finishStroke();
        return;
      }
      await studio.checkpoint();
      if (pointer !== current) return;
      current.point = hit;
      current.last = hit;
      const latestRay = rayAt(current.x, current.y);
      current.desired = pointOnPlane(
        latestRay.origin,
        latestRay.direction,
        hit,
        cameraBasis(viewSettings().camera).forward,
      );
      current.active = true;
      studio.engine.brush.point = hit;
      studio.engine.brush.active = true;
      audio.play(tool === 'freeze' || tool === 'thaw' ? 'freeze' : 'touch');
    });
  };
  canvas.onpointermove = (e) => {
    const cursor = $('brush-cursor');
    const size =
      (studio.engine.brush.radius * canvas.clientHeight) /
      (studio.project.camera.distance * 0.4142);
    cursor.hidden = tool === 'orbit';
    cursor.style.left = `${e.clientX}px`;
    cursor.style.top = `${e.clientY}px`;
    cursor.style.width = `${size}px`;
    cursor.style.height = `${size}px`;
    if (!pointer || pointer.id !== e.pointerId) return;
    const dx = e.clientX - pointer.x,
      dy = e.clientY - pointer.y;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    if (studio.locked) return;
    if (pointer.orbit) {
      studio.project.camera.yaw =
        (studio.project.camera.yaw - dx * 0.006) % (2 * Math.PI);
      studio.project.camera.pitch = Math.max(
        -0.2,
        Math.min(1.15, studio.project.camera.pitch + dy * 0.005),
      );
      changed();
      return;
    }
    if (!pointer.point || !pointer.last || !pointer.active) return;
    const ray = rayAt(e.clientX, e.clientY);
    const point = pointOnPlane(
      ray.origin,
      ray.direction,
      pointer.point,
      cameraBasis(viewSettings().camera).forward,
    );
    pointer.desired = point;
    studio.dirty = true;
  };
  const release = (e: PointerEvent): void => {
    if (pointer?.id !== e.pointerId) return;
    if (pointer.orbit || e.type === 'pointercancel') {
      finishStroke();
      return;
    }
    if (pointer.released) return;
    if (e.type !== 'lostpointercapture') {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    }
    pointer.released = true;
  };
  canvas.onpointerup = release;
  canvas.onpointercancel = release;
  canvas.onlostpointercapture = release;
  canvas.onpointerleave = () => {
    $('brush-cursor').hidden = true;
  };
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (studio.locked) return;
      studio.project.camera.distance = Math.max(
        3,
        Math.min(
          12,
          studio.project.camera.distance * Math.exp(e.deltaY * 0.0008),
        ),
      );
      changed();
    },
    { passive: false },
  );
}
function animate(time: number): void {
  runtime.frame(animate);
  if (!studio) return;
  if (toastUntil && runtime.now() > toastUntil) {
    $('toast').hidden = true;
    toastUntil = 0;
  }
  if (document.hidden || studio.locked || !healthy) {
    recentFrame = time;
    return;
  }
  const elapsed = recentFrame ? time - recentFrame : 16.67;
  recentFrame = time;
  const dt = Math.min(elapsed / 1000, 1 / 60);
  let completedStroke = false;
  if (pointer?.active && pointer.last && pointer.desired) {
    const step = advanceStroke(
      pointer.last,
      pointer.desired,
      Math.min(0.14, studio.engine.brush.radius * 0.4),
    );
    studio.engine.brush.point = pointer.last;
    studio.engine.brush.delta = step.delta;
    studio.engine.brush.tool = pointer.tool;
    pointer.last = step.point;
    completedStroke = pointer.released && step.reached;
  }
  if (
    studio.running ||
    studio.engine.brush.active ||
    studio.dirty ||
    (!reducedMotion.matches &&
      isAnimatedMaterial(studio.project.material) &&
      time - lastSceneFrame >= 1000 / 30)
  ) {
    lastSceneFrame = time;
    materialTime = reducedMotion.matches ? 0 : time / 1000;
    if (studio.running) {
      averageFrame = averageFrame * 0.95 + elapsed * 0.05;
      if (frameCount % 90 === 0) {
        if (averageFrame > 26) resolution = Math.max(0.5, resolution - 0.08);
        else if (averageFrame < 18) resolution = Math.min(1, resolution + 0.03);
      }
    }
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio, 1.5) * resolution;
    studio.engine.resize(
      Math.max(1, Math.round(rect.width * ratio)),
      Math.max(1, Math.round(rect.height * ratio)),
    );
    studio.engine.draw(
      viewSettings(),
      dt,
      studio.running || studio.engine.brush.active,
    );
    studio.dirty = false;
    if (completedStroke) finishStroke();
    frameCount++;
    if (studio.running) {
      studio.unsaved = true;
      $('save-status').textContent = 'In motion · autosave';
      if (!autoSaveAt) autoSaveAt = runtime.now() + 5000;
    }
    if (frameCount % 30 === 0 || frameCount === 1)
      $('performance').textContent =
        `${studio.engine.count.toLocaleString()} PARTICLES · ${studio.running ? `${Math.round(1000 / averageFrame)} FPS` : studio.engine.brush.active ? 'SCULPTING' : 'PAUSED'}`;
  }
  if (autoSaveAt && runtime.now() > autoSaveAt && !pointer) {
    autoSaveAt = 0;
    save(true);
  }
}
async function initialize(): Promise<void> {
  try {
    const engine = await FluidGPU.create(canvas, failure);
    studio = new Studio(
      engine,
      { now: runtime.now, id: runtime.id, store },
      config.maxParticles,
    );
    bindControls();
    update();
    selectTool('pull');
    try {
      const projects = await store.list();
      if (projects[0]) {
        studio.restore(projects[0]);
        studio.unsaved = false;
        $('save-status').textContent = 'Restored last sculpture';
        update();
      }
    } catch {
      toast(
        'Browser saves are unavailable. Export a project backup to keep your work.',
        true,
      );
    }
    if (new URLSearchParams(location.search).get('material') === 'slime') {
      studio.project.material = 'slime';
      studio.project.gravity = true;
      studio.engine.rebaseElastic();
      changed();
    }
    studio.running =
      studio.project.material === 'slime' && !reducedMotion.matches;
    update();
    $('loading').hidden = true;
    new ResizeObserver(() => {
      studio.dirty = true;
    }).observe(canvas);
    runtime.frame(animate);
    log('info', 'studio_ready', { particles: engine.count });
  } catch (error) {
    failure(
      error instanceof Error ? error.message : 'The studio could not start.',
    );
  }
}
void initialize();
