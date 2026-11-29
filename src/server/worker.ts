import {
  parseSculpture,
  testSculpture,
  type ForcePreset,
  type SculptAction,
} from '../core/physical-sculpture';
import { applySculptTool, parseSculptTool } from '../core/sculpt-tools';

const actions: readonly SculptAction[] = [
  'drop',
  'launch',
  'crush',
  'slice',
  'heat',
  'freeze',
];
const presets: readonly ForcePreset[] = ['gentle', 'hard', 'extreme'];
export const MAX_REQUEST_BYTES = 900_000;
const json = (body: unknown, status = 200): Response =>
  Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });

/** Bounded stateless computation; browser snapshots never become server records. */
export async function handleSculptRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === '/api/health' && request.method === 'GET')
    return json({ service: 'nacre-physics', version: 1 });
  if (url.pathname !== '/api/sculpt') return json({ error: 'Not found' }, 404);
  if (request.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin)
    return json({ error: 'Origin not allowed' }, 403);
  if (!request.headers.get('Content-Type')?.startsWith('application/json'))
    return json({ error: 'Expected JSON' }, 415);
  if (Number(request.headers.get('Content-Length')) > MAX_REQUEST_BYTES)
    return json({ error: 'Sculpture too large' }, 413);
  const reader = request.body?.getReader();
  if (!reader) return json({ error: 'Missing sculpture' }, 400);
  let length = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.byteLength;
      if (length > MAX_REQUEST_BYTES) {
        await reader.cancel();
        return json({ error: 'Sculpture too large' }, 413);
      }
      chunks.push(next.value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!value || typeof value !== 'object')
      return json({ error: 'Invalid action' }, 400);
    const input = value as Record<string, unknown>;
    const sculpture = parseSculpture(input['sculpture']);
    if (!sculpture || !presets.includes(input['preset'] as ForcePreset))
      return json({ error: 'Invalid sculpture or action' }, 400);
    if ('tool' in input) {
      const tool = parseSculptTool(input['tool']);
      if (!tool) return json({ error: 'Invalid tool' }, 400);
      applySculptTool(sculpture, tool, input['preset'] as ForcePreset);
    } else if (!actions.includes(input['action'] as SculptAction))
      return json({ error: 'Invalid sculpture or action' }, 400);
    else
      testSculpture(
        sculpture,
        input['action'] as SculptAction,
        input['preset'] as ForcePreset,
      );
    if (!parseSculpture(sculpture))
      return json({ error: 'Simulation could not complete' }, 422);
    return json({ sculpture });
  } catch {
    return json({ error: 'Invalid sculpture' }, 400);
  } finally {
    reader.releaseLock();
  }
}
export default { fetch: handleSculptRequest };
