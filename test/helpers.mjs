import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { createRuntime } from '../server.mjs';

export async function startRuntime(overrides = {}) {
  const dataDir = overrides.dataDir ?? await mkdtemp(join(tmpdir(), 'alextool-ssh-test-'));
  const runtime = createRuntime({
    dataDir,
    logger: { info() {}, warn() {}, error() {} },
    ...overrides,
  });
  const server = createServer((req, res) => runtime.handle(req, res));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  const origin = 'http://127.0.0.1:' + port;
  const base = origin + '/alextool-ssh';
  return {
    dataDir,
    origin,
    base,
    runtime,
    async close() {
      await new Promise((resolve) => server.close(() => resolve()));
      runtime.dispose();
      if (!overrides.dataDir) await rm(dataDir, { recursive: true, force: true });
    },
  };
}

export async function json(response) {
  const text = await response.text();
  try { return JSON.parse(text); } catch { return text; }
}

export async function post(base, path, body) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}

export async function put(base, path, body) {
  return fetch(base + path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}
