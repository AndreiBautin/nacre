import { defineConfig } from 'vite';
import { execFileSync } from 'node:child_process';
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
