import { SCULPTURE_PRESETS } from '../core/project';
const icon = (paths: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
export const icons = {
  pull: icon(
    '<path d="M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4M17 8l4 4-4 4"/>',
  ),
  divide: icon('<path d="M9 3L4 8l5 5M15 11l5 5-5 5M4 8h10M10 16h10"/>'),
  freeze: icon(
    '<path d="M12 2v20M3.4 7l17.2 10M3.4 17L20.6 7M8 4l4 4 4-4M8 20l4-4 4 4M3 11l5-1-1-5M21 13l-5 1 1 5M3 13l5 1-1 5M21 11l-5-1 1-5"/>',
  ),
  thaw: icon(
    '<path d="M12 3C10 7 5 10 5 15a7 7 0 0014 0c0-5-5-8-7-12Z"/><path d="M9 15a3 3 0 003 3"/>',
  ),
  orbit: icon(
    '<circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="10" ry="5" transform="rotate(-35 12 12)"/>',
  ),
  undo: icon('<path d="M9 5L3 11l6 6M3 11h11a6 6 0 016 6v2"/>'),
  redo: icon('<path d="M15 5l6 6-6 6M21 11H10a6 6 0 00-6 6v2"/>'),
  capture: icon(
    '<path d="M4 7h4l2-3h4l2 3h4v13H4Z"/><circle cx="12" cy="13" r="4"/>',
  ),
  sound: icon(
    '<path d="M11 4L6 8H3v8h3l5 4ZM15 8a6 6 0 010 8M18 4a11 11 0 010 16"/>',
  ),
  help: icon(
    '<circle cx="12" cy="12" r="9"/><path d="M9.5 8.5a2.5 2.5 0 115 0c0 2-2.5 2-2.5 4M12 16h.01"/>',
  ),
  folder: icon('<path d="M3 7V4h6l3 3h9v13H3Z"/>'),
  download: icon('<path d="M12 3v12M7 10l5 5 5-5M4 16v5h16v-5"/>'),
  play: icon('<path d="M8 4l12 8-12 8Z"/>'),
  pause: icon('<path d="M8 5v14M16 5v14"/>'),
  fullscreen: icon('<path d="M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5"/>'),
  panels: icon(
    '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M8 4v16M16 4v16"/>',
  ),
};
const names: Record<string, string> = {
  fold: 'Ribbon',
  sentinel: 'Sentinel',
  bonsai: 'Bonsai',
  serpent: 'Serpent',
  phoenix: 'Phoenix',
  oracle: 'Oracle',
  knot: 'Impossible knot',
};
export function markup(): string {
  const tools = (
    [
      ['pull', 'Pull & stretch', '1'],
      ['divide', 'Split & merge', '2'],
      ['freeze', 'Freeze', '3'],
      ['thaw', 'Thaw', '4'],
      ['orbit', 'Orbit', '5'],
    ] as const
  )
    .map(
      ([id, label, key]) =>
        `<button class="tool ${id === 'pull' ? 'active' : ''}" data-tool="${id}" title="${label} (${key})" aria-pressed="${id === 'pull'}">${icons[id]}<span>${label}</span><kbd>${key}</kbd></button>`,
    )
    .join('');
  const presets = SCULPTURE_PRESETS.map(
    (key) =>
      `<button class="preset ${key === 'fold' ? 'selected' : ''}" data-preset="${key}" aria-pressed="${key === 'fold'}"><img src="/previews/${key}.png?v=settled-gel-1" alt="" draggable="false"><span>${names[key]}</span></button>`,
  ).join('');
  return `
  <header class="topbar">
    <a id="portfolio-return" class="portfolio-return" href="https://andreibautin.github.io/#nacre" aria-label="Return to NACRE in the portfolio" title="Back to portfolio"></a>
    <a class="brand" href="/" aria-label="Nacre sculpture studio home"><svg class="brand-mark" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><path d="M6 12C14 1 31 8 29 21S8 36 6 23 24 8 29 16M6 12C10 23 24 27 29 21M6 23C12 14 22 9 29 16"/></svg><span>NACRE<span class="brand-sub">Liquid sculpture studio</span></span></a>

    <div class="project-name"><input id="project-name" aria-label="Project name" value="Untitled sculpture" maxlength="80" spellcheck="false"><span>Personal studio</span></div>
    <div class="top-actions"><span id="save-status" class="save-status">Local workspace</span><button class="button subtle" id="projects">${icons.folder}<span>Projects</span></button><button class="button primary" id="save">Save sculpture</button></div>
  </header>
  <main class="studio">
    <div class="studio-head"><span class="eyebrow">SCULPTURE STUDIO</span><div class="workspace-indicator"><span class="live-dot"></span><span id="simulation-status">Ready to shape</span></div></div>
    <section class="viewport" aria-label="Interactive liquid sculpture viewport">
      <canvas id="sculpture" aria-label="3D sculpture. Choose a tool, then drag on the liquid. Right-drag to orbit and scroll to zoom." tabindex="0"></canvas>
      <div id="loading" class="loading"><div class="loading-orbit"></div><p>Loading studio</p></div>
      <div id="brush-cursor" class="brush-cursor" hidden></div>
      <div class="viewport-bottom"><div><span class="artwork-label" id="artwork-label">RIBBON / SLIME</span></div><button class="play-button" id="play" title="Play or pause simulation (Space)">${icons.play}<span>Play</span></button></div>
      <div id="gpu-error" class="error-panel" role="alert" hidden></div>
    </section>
    <aside class="tools-panel" aria-label="Sculpting tools"><div class="panel-heading">SCULPT</div><div class="tools">${tools}</div><div class="divider"></div><label class="range-label" for="brush-size">Brush size <output id="brush-size-output">50</output></label><input id="brush-size" type="range" min="20" max="110" value="50"><label class="range-label" for="brush-strength">Strength <output id="brush-strength-output">65</output></label><input id="brush-strength" type="range" min="10" max="100" value="65"><div class="history-buttons"><button class="icon-button" id="undo" title="Undo (Ctrl+Z)" aria-label="Undo" disabled>${icons.undo}</button><button class="icon-button" id="redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled>${icons.redo}</button><button class="text-button" id="reset">Reset form</button></div><p class="tool-hint" id="tool-hint">Grab the liquid and draw it into a new shape. Bring droplets together to merge.</p></aside>
    <aside class="finish-panel" aria-label="Material and environment"><div class="panel-heading">SURFACE</div><div class="materials">${['slime', 'mercury', 'aurora', 'chrome', 'gold', 'glass', 'pearl'].map((m) => `<button class="material ${m === 'slime' ? 'selected' : ''}" data-material="${m}" aria-pressed="${m === 'slime'}" title="${m}"><span class="swatch ${m}"></span><span>${m[0]!.toUpperCase() + m.slice(1)}</span></button>`).join('')}</div><div class="divider"></div><div class="panel-heading">ATMOSPHERE</div><label class="range-label" for="light">Studio light <output id="light-output">100%</output></label><input id="light" type="range" min="30" max="200" value="100"><div class="segmented" aria-label="Gravity mode"><button id="zero-gravity" class="selected" aria-pressed="true">Zero gravity</button><button id="tabletop" aria-pressed="false">Tabletop</button></div><p class="environment-hint" id="environment-hint">Zero gravity</p><div class="divider"></div><div class="freeze-controls"><button class="button subtle" id="freeze-all">${icons.freeze}<span>Freeze all</span></button><button class="text-button" id="thaw-all">Thaw all</button></div><button class="button capture" id="capture">${icons.capture}<span>Capture image</span><span class="small-tag">4K</span></button><button class="text-button backup" id="backup">${icons.download}Export project backup</button></aside>
    <section class="gallery" aria-label="Starting sculptures"><div class="gallery-caption"><span class="eyebrow">PRESETS</span><p>Starting sculptures</p></div><div class="preset-list">${presets}</div></section>
  </main>
  <footer class="statusbar"><div><span class="key-hint">DRAG</span> sculpt <span class="footer-divider">/</span> <span class="key-hint">RIGHT DRAG</span> orbit <span class="footer-divider">/</span> <span class="key-hint">SCROLL</span> zoom</div><div class="footer-actions"><span id="performance">GPU STUDIO</span><button id="sound" class="icon-button" title="Mute sound" aria-label="Mute sound" aria-pressed="false">${icons.sound}</button><button id="help" class="icon-button" title="Studio guide" aria-label="Studio guide">${icons.help}</button></div></footer>
  <div class="view-controls"><button class="button" id="toggle-overlays" aria-label="Hide controls" aria-pressed="false" title="Hide controls (H)">${icons.panels}<span>Hide controls</span></button><button class="button" id="fullscreen" title="Enter fullscreen (F)" aria-label="Enter fullscreen">${icons.fullscreen}<span>Fullscreen</span></button></div>
  <div id="toast" class="toast" role="status" hidden></div>
  <dialog id="projects-dialog"><div class="dialog-head"><div><span class="eyebrow">YOUR COLLECTION</span><h2>Saved sculptures</h2></div><button class="close-dialog icon-button" aria-label="Close projects">×</button></div><p class="dialog-intro">Saved in this browser. Export a backup to take a sculpture with you.</p><div id="project-list"></div><div class="dialog-footer"><button id="import" class="button subtle">Import project</button><button id="save-copy" class="button primary">Save a new copy</button></div><input id="import-file" type="file" accept=".nacre,.construct,.molt,.json" hidden></dialog>
  <dialog id="help-dialog"><div class="dialog-head"><div><span class="eyebrow">THE STUDIO GUIDE</span><h2>Studio guide</h2></div><button class="close-dialog icon-button" aria-label="Close guide">×</button></div><div class="guide"><p><strong>Start with a form.</strong> Choose a sculpture below. Slime slowly settles under its own weight. Drag it to stretch.</p><p><strong>Shape it.</strong> Drag directly on the liquid to pull. Split pushes the two sides of your brush apart. Pull pieces into contact to merge.</p><p><strong>Hold a moment.</strong> Paint with Freeze to pin a region in space. Thaw releases it. Frozen regions stay anchored in either gravity mode.</p><p><strong>Change your point of view.</strong> Right-drag (or use Orbit) to rotate. Scroll to zoom. Space pauses motion. Keys 1–5 choose tools. Ctrl+Z / Ctrl+Shift+Z undo and redo. F enters fullscreen; H hides or restores the floating controls.</p><p><strong>Keep your work.</strong> Save stores an editable sculpture in this browser. Export project backup creates a portable file. Capture image produces a clean 4K still.</p><p><strong>Made for the moment.</strong> The studio uses an artistic particle simulation, with adaptive rendering while you work. Glass uses real-time refraction approximations. Desktop Chrome or Edge with WebGPU is recommended.</p></div></dialog>`;
}
