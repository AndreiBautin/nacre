import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';

const request = (path, method = 'GET') =>
  worker.fetch(new Request(`https://nacre.test${path}`, { method }));
const page = await request('/');
assert.equal(page.status, 200);
assert.match(page.headers.get('Content-Type'), /text\/html/);
const html = await page.text();
assert.match(html, /NACRE/);
const modulePath = html.match(/src="([^"]+\.js)"/)?.[1];
assert.ok(modulePath);
const script = await request(modulePath);
assert.equal(script.status, 200);
assert.match(script.headers.get('Content-Type'), /javascript/);
assert.match(script.headers.get('Cache-Control'), /immutable/);
const head = await request(modulePath, 'HEAD');
assert.equal(head.status, 200);
assert.equal(await head.text(), '');
assert.equal((await request('/missing-resource')).status, 404);
assert.equal((await request('/', 'POST')).status, 405);
const health = await request('/api/health');
assert.equal(health.status, 200);
assert.equal((await health.json()).service, 'nacre-physics');
const rejected = await worker.fetch(
  new Request('https://nacre.test/api/sculpt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  }),
);
assert.equal(rejected.status, 400);
assert.equal(rejected.headers.get('Cache-Control'), 'no-store');
assert.equal((await request('/molt-verification.json')).status, 503);
process.stdout.write(
  'Built Worker routes, assets, headers and actual API verified.\n',
);
