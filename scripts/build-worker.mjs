import { build } from 'vite';
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

// Preserve the existing Vite application; bundle its real API separately.
await build({
  configFile: false,
  build: {
    ssr: 'src/server/worker.ts',
    outDir: 'dist/server',
    emptyOutDir: false,
    rollupOptions: { output: { entryFileNames: 'api.js' } },
  },
});
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};
const assets = {};
async function collect(directory, prefix = '') {
  for (const file of await readdir(directory, { withFileTypes: true })) {
    if (file.name === 'server' || file.name === '.openai') continue;
    const relative = `${prefix}/${file.name}`;
    if (file.isDirectory())
      await collect(path.join(directory, file.name), relative);
    else {
      const bytes = await readFile(path.join(directory, file.name));
      assets[relative] = [
        bytes.toString('base64'),
        types[path.extname(file.name)] ?? 'application/octet-stream',
        createHash('sha256').update(bytes).digest('hex').slice(0, 20),
      ];
    }
  }
}
await collect('dist');
await writeFile(
  'dist/server/assets.js',
  `export default ${JSON.stringify(assets)};\n`,
);
await writeFile(
  'dist/server/index.js',
  `import api from './api.js';
import assets from './assets.js';
import provenance from './provenance.js';
export default {async fetch(request) {
  const url = new URL(request.url);
  if(url.pathname.startsWith('/api/')) return api.fetch(request);
  if(url.pathname==='/molt-verification.json') return Response.json(provenance??{passed:false},{status:provenance?200:503,headers:{'Cache-Control':'no-store'}});
  if(request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed',{status:405});
  const file = assets[url.pathname === '/' ? '/index.html' : url.pathname];
  if(!file) return new Response('Not found',{status:404});
  const headers = {'Content-Type':file[1], 'ETag':'"'+file[2]+'"', 'X-Content-Type-Options':'nosniff', 'Cache-Control':url.pathname.startsWith('/assets/')?'public,max-age=31536000,immutable':'no-cache'};
  if(request.headers.get('If-None-Match')===headers.ETag) return new Response(null,{status:304,headers});
  const bytes=Uint8Array.from(atob(file[0]),char=>char.charCodeAt(0));
  return new Response(request.method==='HEAD'?null:bytes,{headers});
}};
`,
);
await writeFile('dist/server/provenance.js', 'export default null;\n');
await mkdir('dist/.openai', { recursive: true });
await writeFile(
  'dist/.openai/hosting.json',
  await readFile('.openai/hosting.json'),
);
