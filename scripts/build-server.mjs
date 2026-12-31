import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const legacy = readFileSync(join(root, 'src/legacy/server.mjs'), 'utf8');

const marker = '// src/server/index.mjs';
const markerAt = legacy.lastIndexOf(marker);
if (markerAt === -1) throw new Error('reference server marker missing');
const prefix = legacy.slice(0, markerAt);

const utilsStart = legacy.indexOf('function safeDecode(value) {');
const listenStart = legacy.indexOf('function listen(server, host, port) {');
if (utilsStart === -1 || listenStart === -1 || listenStart <= utilsStart) throw new Error('reference server helpers missing');
const utils = legacy.slice(utilsStart, listenStart).trimEnd();

const routesStart = legacy.indexOf('    if (pathname === "/api/meta") {');
const routesEnd = legacy.indexOf('    throw new AppError("NOT_FOUND",', routesStart);
if (routesStart === -1 || routesEnd === -1 || routesEnd <= routesStart) throw new Error('reference server routes missing');
const routes = legacy.slice(routesStart, routesEnd).trimEnd();

const tail = `
// src/server/index.mjs
// Adapted from the MIT-licensed Minimax SSH runtime (Copyright (c) 2026 hulei).
// The reference Mini App HTTP server is turned into an embeddable request handler so
// DeepSeek Harness' authenticated WebServer can own the listener.
var APP_VERSION = "1.0.0";
var BODY_LIMIT_BYTES = 256 * 1024;
var ROUTE_PREFIX = "/alextool-ssh";

${utils}

function createRuntime(context) {
  if (!context || typeof context.dataDir !== "string" || !context.dataDir) {
    throw new Error("Alextool SSH: a local data directory is required");
  }
  const logger = context.logger ?? { info() {}, warn() {}, error() {} };
  const store = new Store(context.dataDir);
  const manager = new SessionManager({ store, logger });
  const routePrefix = context.routePrefix ?? ROUTE_PREFIX;

  const dispatch = async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    const url = new URL(req.url || "/", "http://alextool-ssh.local");
    if (url.pathname !== routePrefix && !url.pathname.startsWith(routePrefix + "/")) {
      throw new AppError("NOT_FOUND", "请求的资源不存在", 404);
    }
    const pathname = url.pathname.slice(routePrefix.length) || "/";
    const method = req.method || "GET";

${routes}

    throw new AppError("NOT_FOUND", "请求的资源不存在", 404);
  };

  const handle = async (req, res) => {
    try {
      await dispatch(req, res);
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error instanceof AppError) {
        sendJson(res, error.status, { error: { code: error.code, message: error.message } });
        return;
      }
      logger.error("ssh.request.failed", {
        code: error && error.code ? String(error.code) : "INTERNAL_ERROR",
        message: error && error.message ? String(error.message) : "unknown"
      });
      sendJson(res, 500, {
        error: { code: "INTERNAL_ERROR", message: "服务器内部错误，请稍后重试" }
      });
    }
  };

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    try {
      manager.dispose();
    } finally {
      store.close();
    }
  };

  return { handle, dispose, store, manager, routePrefix };
}

export { createRuntime, ROUTE_PREFIX, APP_VERSION };
`;

let output = prefix + tail;
output = output.replaceAll('Minimax SSH', 'Alextool SSH');
output = output.replaceAll('MiniMax Code', 'DeepSeek Harness');
writeFileSync(join(root, 'server.mjs'), output);
console.log('Built server.mjs (' + Buffer.byteLength(output) + ' bytes)');
