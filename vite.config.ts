import { defineConfig } from 'vite';
import { execFileSync } from 'node:child_process';
import { handleSculptRequest, MAX_REQUEST_BYTES } from './src/server/worker';
let commit = 'development';
try {
  commit = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
    encoding: 'utf8',
  }).trim();
} catch {
  /* A source archive may not contain Git metadata. */
}
export default defineConfig({
  plugins: [
    {
      name: 'nacre-local-api',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith('/api/')) return next();
          try {
            const chunks: Uint8Array[] = [];
            let size = 0;
            for await (const chunk of req) {
              const bytes =
                typeof chunk === 'string'
                  ? new TextEncoder().encode(chunk)
                  : (chunk as Uint8Array);
              size += bytes.byteLength;
              if (size > MAX_REQUEST_BYTES) {
                res.statusCode = 413;
                res.end('Request too large');
                return;
              }
              chunks.push(bytes);
            }
            const body = new Uint8Array(size);
            let offset = 0;
            for (const chunk of chunks) {
              body.set(chunk, offset);
              offset += chunk.byteLength;
            }
            const request = new Request(
              `http://${req.headers.host}${req.url}`,
              {
                method: req.method ?? 'GET',
                headers: {
                  'Content-Type': req.headers['content-type'] ?? '',
                  ...(req.headers.origin ? { Origin: req.headers.origin } : {}),
                },
                ...(size ? { body: new TextDecoder().decode(body) } : {}),
              },
            );
            const response = await handleSculptRequest(request);
            res.statusCode = response.status;
            response.headers.forEach((value, key) => res.setHeader(key, value));
            res.end(new Uint8Array(await response.arrayBuffer()));
          } catch {
            res.statusCode = 500;
            res.end('Simulation unavailable');
          }
        });
      },
    },
    {
      name: 'molt-build-provenance',
      transformIndexHtml() {
        return [
          {
            tag: 'meta',
            attrs: { name: 'molt-build', content: commit },
            injectTo: 'head',
          },
        ];
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 4386,
    strictPort: true,
    watch: { ignored: ['**/artifacts/**', '**/coverage/**'] },
  },
  preview: { host: '127.0.0.1', port: 4386, strictPort: true },
});
