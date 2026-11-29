import {
  parseSculpture,
  type ForcePreset,
  type SculptAction,
  type SculptSnapshot,
} from '../core/physical-sculpture';
import type { SculptTool } from '../core/sculpt-tools';

async function readSculpture(
  response: Response,
  sculpture: SculptSnapshot,
): Promise<SculptSnapshot> {
  if (!response.ok)
    throw new Error('The test could not run. Your sculpture is unchanged.');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Missing simulation response.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > 900_000) {
        await reader.cancel();
        throw new Error('Simulation response too large.');
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
  const result =
    data && typeof data === 'object' && 'sculpture' in data
      ? parseSculpture(data.sculpture)
      : undefined;
  if (
    !result ||
    result.materials.length !== sculpture.materials.length ||
    result.materials.some(
      (material, index) => material !== sculpture.materials[index],
    )
  )
    throw new Error('The test returned an invalid sculpture.');
  return result;
}

export async function requestSculptTool(
  sculpture: SculptSnapshot,
  tool: SculptTool,
  preset: ForcePreset,
  signal: AbortSignal,
): Promise<SculptSnapshot> {
  signal.throwIfAborted();
  const response = await fetch('./api/sculpt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sculpture, tool, preset }),
    signal,
  });
  return readSculpture(response, sculpture);
}

export async function requestSculptTest(
  sculpture: SculptSnapshot,
  action: SculptAction,
  preset: ForcePreset,
  signal: AbortSignal,
): Promise<SculptSnapshot> {
  signal.throwIfAborted();
  const response = await fetch('./api/sculpt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sculpture, action, preset }),
    signal,
  });
  return readSculpture(response, sculpture);
}
