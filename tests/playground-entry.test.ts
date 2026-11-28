import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  createPlaygroundEntry,
  ENTERING_CLASS,
  ENTRY_FALLBACK_MS,
  IMMEDIATE_CLASS,
} from '../src/ui/playground-entry';

function harness(reducedMotion = false) {
  const classes = new Set<string>();
  const timers = new Map<number, { callback: () => void; ms: number }>();
  let next = 1;
  const entry = createPlaygroundEntry({
    target: {
      classList: {
        add: (...names: string[]) => names.forEach((n) => classes.add(n)),
        remove: (...names: string[]) => names.forEach((n) => classes.delete(n)),
      },
    },
    reducedMotion,
    setTimer(callback, ms) {
      timers.set(next, { callback, ms });
      return next++;
    },
    clearTimer(handle) {
      timers.delete(handle as number);
    },
  });
  return { entry, classes, timers };
}

test('stage stays pending until its first successful material frame, then fades once', () => {
  const { entry, classes, timers } = harness();
  expect(entry.pending).toBe(true);
  expect(classes.has(ENTERING_CLASS)).toBe(true);
  expect([...timers.values()][0]?.ms).toBe(ENTRY_FALLBACK_MS);
  expect(entry.presented()).toBe(true);
  expect(entry.pending).toBe(false);
  expect(classes.has(ENTERING_CLASS)).toBe(false);
  expect(classes.has(IMMEDIATE_CLASS)).toBe(false);
  expect(timers.size).toBe(0);
  expect(entry.presented()).toBe(false);
});

test('failure ends the pending entry at once and cancels the safety bound', () => {
  const { entry, classes, timers } = harness();
  expect(entry.failed()).toBe(true);
  expect(classes.has(ENTERING_CLASS)).toBe(false);
  expect(classes.has(IMMEDIATE_CLASS)).toBe(true);
  expect(timers.size).toBe(0);
  expect(entry.presented()).toBe(false);
});

test('reduced motion reveals without a fade', () => {
  const { entry, classes } = harness(true);
  expect(classes.has(IMMEDIATE_CLASS)).toBe(true);
  entry.presented();
  expect(classes.has(ENTERING_CLASS)).toBe(false);
  expect(classes.has(IMMEDIATE_CLASS)).toBe(true);
});

test('persisted restore reveals immediately and never hides the stage again', () => {
  const pendingAway = harness();
  pendingAway.entry.restored();
  expect(pendingAway.classes.has(ENTERING_CLASS)).toBe(false);
  expect(pendingAway.classes.has(IMMEDIATE_CLASS)).toBe(true);

  const revealed = harness();
  revealed.entry.presented();
  expect(revealed.entry.restored()).toBe(false);
  expect(revealed.entry.failed()).toBe(false);
  expect(revealed.classes.has(ENTERING_CLASS)).toBe(false);
});

test('a frame that never arrives cannot hold the entry beyond its bound', () => {
  const { entry, classes, timers } = harness();
  [...timers.values()][0]!.callback();
  expect(entry.pending).toBe(false);
  expect(classes.has(ENTERING_CLASS)).toBe(false);
});

test('portfolio boot backdrop is painted by the document before any script', () => {
  const html = readFileSync('index.html', 'utf8');
  expect(html).toContain('<html lang="en" class="nacre-boot">');
  const style = html.indexOf('html.nacre-boot body');
  expect(style).toBeGreaterThan(0);
  expect(style).toBeLessThan(html.indexOf('<script'));
  expect(html).toMatch(/background: #030907/);
  expect(html).toContain('<meta name="theme-color" content="#030907" />');
  expect(readFileSync('src/ui/playground.css', 'utf8')).toMatch(
    /background: #030907/,
  );
  expect(html).not.toMatch(/requestFullscreen/);
});

test('back chevron leads the uncluttered header, before the brand', () => {
  const source = readFileSync('src/ui/playground.ts', 'utf8');
  const header = /<header class="playground-header">(.*?)<\/header>/.exec(
    source,
  )?.[1];
  expect(header).toBeDefined();
  expect(header!.indexOf('id="portfolio-return"')).toBe(
    header!.indexOf('<a ') + 3,
  );
  expect(header!.indexOf('portfolio-return')).toBeLessThan(
    header!.indexOf('playground-brand'),
  );
  expect(header).toContain('href="https://andreibautin.github.io/#nacre"');
  expect(header).not.toMatch(/target=/);
  const css = readFileSync('src/ui/theme.css', 'utf8');
  expect(css).toMatch(
    /\.portfolio-return \{[^}]*width: 44px;[^}]*height: 44px;/,
  );
});
