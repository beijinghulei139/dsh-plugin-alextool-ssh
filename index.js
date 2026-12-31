/** Host half of Alextool SSH: owns the SQLite vault, SSH sessions, and authenticated HTTP API. */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createRuntime, ROUTE_PREFIX } from './server.mjs';

export const name = 'alextool-ssh';
export const inject = ['webServer'];

function resolveDataDir() {
  if (process.env.ALEATOOL_SSH_DATA_DIR) return process.env.ALEATOOL_SSH_DATA_DIR;
  const home = process.env.DSH_HOME || join(homedir(), '.dsh');
  return join(home, 'plugin-data', 'alextool-ssh');
}

function makeLogger(ctx) {
  const emit = (level, event, data) => {
    const suffix = data === undefined ? '' : ' ' + JSON.stringify(data);
    const message = `[alextool-ssh] ${event}${suffix}`;
    try {
      const method = ctx.logger && typeof ctx.logger[level] === 'function' ? ctx.logger[level] : console[level];
      method.call(ctx.logger || console, message);
    } catch {
      // Logging must never break an SSH or storage operation.
    }
  };
  return {
    info: (event, data) => emit('info', event, data),
    warn: (event, data) => emit('warn', event, data),
    error: (event, data) => emit('error', event, data),
  };
}

export function apply(ctx) {
  const dataDir = resolveDataDir();
  const runtime = createRuntime({ dataDir, logger: makeLogger(ctx), routePrefix: ROUTE_PREFIX });
  ctx.effect(() => {
    let removeRoute;
    try {
      removeRoute = ctx.webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        auth: 'required',
        handler: (req, res) => runtime.handle(req, res),
      });
    } catch (error) {
      runtime.dispose();
      throw error;
    }
    return () => {
      try {
        removeRoute();
      } finally {
        runtime.dispose();
      }
    };
  });
  ctx.logger.info(`[alextool-ssh] SSH workbench API mounted at ${ROUTE_PREFIX}; data directory: ${dataDir}`);
}
