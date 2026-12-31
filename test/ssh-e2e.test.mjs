import test from 'node:test';
import assert from 'node:assert/strict';
import ssh2 from 'ssh2';
const { Server, utils } = ssh2;
import { startRuntime, json, post, put } from './helpers.mjs';

const { STATUS_CODE, OPEN_MODE } = utils.sftp;

function makeHostKey() {
  return utils.generateKeyPairSync('ed25519').private;
}

function createLoopbackSsh({ port = 0, hostKey = makeHostKey() } = {}) {
  const home = '/home/tester';
  const dirs = new Set(['/', '/home', home]);
  const files = new Map();
  const normalize = (p) => {
    const parts = [];
    for (const part of String(p).split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') parts.pop();
      else parts.push(part);
    }
    return '/' + parts.join('/');
  };
  const now = () => Math.floor(Date.now() / 1000);
  let metricsCount = 0;
  const windowChanges = [];
  const attrsFor = (p) => {
    const path = normalize(p);
    if (dirs.has(path)) return { mode: 0o040755, size: 0, uid: 501, gid: 20, atime: now(), mtime: now() };
    if (files.has(path)) {
      const data = files.get(path);
      return { mode: 0o100644, size: data.length, uid: 501, gid: 20, atime: now(), mtime: now() };
    }
    return null;
  };

  const server = new Server({ hostKeys: [hostKey] }, (client) => {
    client.on('authentication', (ctx) => {
      if (ctx.method === 'password' && ctx.username === 'tester' && ctx.password === 'ssh-test-password') {
        ctx.accept();
      } else {
        ctx.reject(['password']);
      }
    });
    client.on('ready', () => {
      client.on('session', (accept) => {
        const session = accept();
        session.on('pty', (acceptPty) => { acceptPty(); });
        session.on('window-change', (_accept, _reject, info) => { windowChanges.push(info); });
        session.on('shell', (acceptShell) => {
          const stream = acceptShell();
          stream.write('welcome\r\n');
          stream.on('data', (data) => {
            stream.write('echo:' + data.toString('utf8'));
          });
        });
        session.on('exec', (acceptExec, _reject, info) => {
          if (process.env.SSH_TEST_DEBUG) console.log('[ssh-server] exec', String(info.command).slice(0, 90));
          const stream = acceptExec();
          if (String(info.command).includes('mcssh-cwd-probe')) {
            stream.write(home + '\n');
          } else if (String(info.command).includes('/proc/stat')) {
            metricsCount += 1;
            const busy = 100 + metricsCount * 50;
            const idle = 700 + metricsCount * 100;
            stream.write('cpu  ' + busy + ' 0 ' + busy + ' ' + idle + ' 0 0 0 0 0 0\nMemTotal: 2048000 kB\nMemAvailable: 1024000 kB\n');
          }
          stream.exit(0);
          stream.end();
        });
        session.on('sftp', (acceptSftp) => {
          const sftp = acceptSftp();
          sftp.on('error', (error) => { if (process.env.SSH_TEST_DEBUG) console.log('[ssh-server] sftp error', error); });
          sftp.on('close', () => { if (process.env.SSH_TEST_DEBUG) console.log('[ssh-server] sftp closed'); });
          let nextHandle = 1;
          const handles = new Map();
          sftp.on('REALPATH', (reqid, p) => {
            const path = p === '.' ? home : normalize(p);
            sftp.name(reqid, [{ filename: path, longname: path, attrs: attrsFor(path) || {} }]);
          });
          sftp.on('STAT', (reqid, p) => {
            const attrs = attrsFor(p);
            if (!attrs) return sftp.status(reqid, STATUS_CODE.NO_SUCH_FILE);
            sftp.attrs(reqid, attrs);
          });
          sftp.on('LSTAT', (reqid, p) => {
            const attrs = attrsFor(p);
            if (!attrs) return sftp.status(reqid, STATUS_CODE.NO_SUCH_FILE);
            sftp.attrs(reqid, attrs);
          });
          sftp.on('MKDIR', (reqid, p) => {
            const path = normalize(p);
            if (dirs.has(path) || files.has(path)) return sftp.status(reqid, STATUS_CODE.FAILURE);
            dirs.add(path);
            sftp.status(reqid, STATUS_CODE.OK);
          });
          sftp.on('OPEN', (reqid, filename, flags) => {
            if (!(flags & OPEN_MODE.WRITE)) return sftp.status(reqid, STATUS_CODE.FAILURE);
            const path = normalize(filename);
            const id = nextHandle++;
            handles.set(id, { path, chunks: [] });
            const handle = Buffer.alloc(4);
            handle.writeUInt32BE(id, 0);
            sftp.handle(reqid, handle);
          });
          sftp.on('WRITE', (reqid, handle, offset, data) => {
            const entry = handles.get(handle.readUInt32BE(0));
            if (!entry) return sftp.status(reqid, STATUS_CODE.FAILURE);
            entry.chunks.push({ offset, data: Buffer.from(data) });
            sftp.status(reqid, STATUS_CODE.OK);
          });
          sftp.on('FSTAT', (reqid, handle) => {
            const entry = handles.get(handle.readUInt32BE(0));
            if (!entry) return sftp.status(reqid, STATUS_CODE.FAILURE);
            sftp.attrs(reqid, { mode: 0o100644, size: 0, uid: 501, gid: 20, atime: now(), mtime: now() });
          });
          sftp.on('CLOSE', (reqid, handle) => {
            const id = handle.readUInt32BE(0);
            const entry = handles.get(id);
            if (!entry) return sftp.status(reqid, STATUS_CODE.FAILURE);
            const size = entry.chunks.reduce((max, chunk) => Math.max(max, chunk.offset + chunk.data.length), 0);
            const data = Buffer.alloc(size);
            for (const chunk of entry.chunks) chunk.data.copy(data, chunk.offset);
            files.set(entry.path, data);
            handles.delete(id);
            sftp.status(reqid, STATUS_CODE.OK);
          });
          sftp.on('REMOVE', (reqid, p) => {
            const path = normalize(p);
            if (!files.delete(path)) return sftp.status(reqid, STATUS_CODE.NO_SUCH_FILE);
            sftp.status(reqid, STATUS_CODE.OK);
          });
        });
      });
    });
    client.on('error', (error) => { if (process.env.SSH_TEST_DEBUG) console.log('[ssh-server] client error', error); });
    client.on('close', () => { if (process.env.SSH_TEST_DEBUG) console.log('[ssh-server] client closed'); });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve({
        server,
        port: server.address().port,
        hostKey,
        dirs,
        files,
        windowChanges,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

async function openStream(base, sessionId) {
  const controller = new AbortController();
  const response = await fetch(base + '/api/sessions/' + encodeURIComponent(sessionId) + '/stream', { signal: controller.signal });
  assert.equal(response.status, 200);
  const events = [];
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const pump = (async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let at;
        while ((at = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, at).trim();
          buffer = buffer.slice(at + 1);
          if (line) events.push(JSON.parse(line));
        }
      }
    } catch {
      // The test aborts the stream when it ends.
    }
  })();
  return {
    events,
    async close() {
      controller.abort();
      await pump;
    },
  };
}

async function waitFor(predicate, message, timeoutMs = 6000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for ' + message);
}

test('SSH shell input, metrics, SFTP upload, and host-key pinning work end to end', { timeout: 20000 }, async () => {
  let ssh = await createLoopbackSsh();
  let changed = null;
  const app = await startRuntime();
  const streams = [];
  const step = (name) => { if (process.env.SSH_TEST_DEBUG) console.log('[ssh-test]', name); };
  try {
    const created = await post(app.base, '/api/servers', {
      name: '本地回环',
      host: '127.0.0.1',
      port: ssh.port,
      username: 'tester',
      password: 'ssh-test-password',
    });
    assert.equal(created.status, 201);
    const server = (await json(created)).server;

    const connectResponse = await post(app.base, '/api/servers/' + server.id + '/connect', { cols: 100, rows: 30 });
    assert.equal(connectResponse.status, 200);
    const sessionId = (await json(connectResponse)).session.sessionId;
    const stream = await openStream(app.base, sessionId);
    streams.push(stream);

    await waitFor(() => stream.events.some((event) => event.type === 'status' && event.state === 'connected'), 'SSH connection');
    step('connected');
    const resizeResponse = await post(app.base, '/api/sessions/' + sessionId + '/resize', { cols: 132, rows: 43 });
    assert.equal(resizeResponse.status, 204);
    await waitFor(() => ssh.windowChanges.some((change) => change.cols === 132 && change.rows === 43), 'PTY window resize');
    const resized = await json(await fetch(app.base + '/api/sessions/' + sessionId));
    assert.equal(resized.session.cols, 132);
    assert.equal(resized.session.rows, 43);
    const output = (type) => stream.events.filter((event) => event.type === type).map((event) => Buffer.from(event.data, 'base64').toString('utf8')).join('');

    const inputResponse = await post(app.base, '/api/sessions/' + sessionId + '/input', { text: 'hello 中文\r' });
    if (inputResponse.status !== 204 && process.env.SSH_TEST_DEBUG) {
      console.log('INPUT FAILED', inputResponse.status, await inputResponse.text());
      console.log('EVENTS BEFORE INPUT', JSON.stringify(stream.events.map((event) => ({ ...event, data: event.data ? Buffer.from(event.data, 'base64').toString('utf8') : undefined }))));
      console.log('SESSION', await (await fetch(app.base + '/api/sessions/' + sessionId)).text());
    }
    assert.equal(inputResponse.status, 204);
    try {
      await waitFor(() => output('data').includes('echo:hello 中文'), 'shell echo');
    step('shell echo');
    } catch (error) {
      if (process.env.SSH_TEST_DEBUG) console.log('EVENTS', JSON.stringify(stream.events.map((event) => ({ ...event, data: event.data ? Buffer.from(event.data, 'base64').toString('utf8') : undefined }))));
      throw error;
    }

    const cwd = await json(await fetch(app.base + '/api/sessions/' + sessionId + '/cwd'));
    assert.equal(cwd.cwd, '/home/tester');
    assert.equal(cwd.source, 'proc');
    step('cwd');

    try {
      await waitFor(() => stream.events.some((event) => event.type === 'metrics' && event.metrics.available && event.metrics.cpuPercent !== null), 'CPU metrics', 7000);
    } catch (error) {
      console.log('METRIC EVENTS', JSON.stringify(stream.events.filter((event) => event.type === 'metrics' || event.type === 'error' || event.type === 'status')));
      throw error;
    }
    const metric = stream.events.filter((event) => event.type === 'metrics' && event.metrics.available).at(-1).metrics;
    assert.ok(metric.memPercent > 40 && metric.memPercent < 60);
    assert.equal(metric.cpuPercent, 50);
    step('metrics');

    const nested = await fetch(app.base + '/api/sessions/' + sessionId + '/upload?dir=%2Fhome%2Ftester&path=' + encodeURIComponent('嵌套/目录/hello.txt'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: Buffer.from('你好，SSH 上传'),
    });
    assert.equal(nested.status, 200);
    assert.equal(ssh.files.get('/home/tester/嵌套/目录/hello.txt').toString('utf8'), '你好，SSH 上传');
    assert.ok(ssh.dirs.has('/home/tester/嵌套/目录'));
    step('nested upload');

    const duplicate = await fetch(app.base + '/api/sessions/' + sessionId + '/upload?dir=%2Fhome%2Ftester&name=hello.txt', {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.from('first'),
    });
    assert.equal(duplicate.status, 200);
    assert.equal(ssh.files.get('/home/tester/hello.txt').toString('utf8'), 'first');
    const conflict = await fetch(app.base + '/api/sessions/' + sessionId + '/upload?dir=%2Fhome%2Ftester&name=hello.txt', {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.from('second'),
    });
    assert.equal(conflict.status, 409);
    assert.equal((await json(conflict)).error.code, 'FILE_EXISTS');
    const overwritten = await fetch(app.base + '/api/sessions/' + sessionId + '/upload?dir=%2Fhome%2Ftester&name=hello.txt&overwrite=1', {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.from('second'),
    });
    assert.equal(overwritten.status, 200);
    assert.equal(ssh.files.get('/home/tester/hello.txt').toString('utf8'), 'second');
    step('overwrite');

    const cwdUpload = await fetch(app.base + '/api/sessions/' + sessionId + '/upload?name=probe.txt', {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.from('probe'),
    });
    assert.equal(cwdUpload.status, 200);
    assert.equal(ssh.files.get('/home/tester/probe.txt').toString('utf8'), 'probe');
    step('cwd upload');

    const pinned = (await json(await fetch(app.base + '/api/servers'))).servers.find((item) => item.id === server.id);
    assert.equal(pinned.hasFingerprint, true);

    await post(app.base, '/api/sessions/' + sessionId + '/disconnect', {});
    step('disconnect sent');
    await stream.close();
    step('stream closed');
    streams.pop();

    step('disconnect and swap host key');
    const port = ssh.port;
    await ssh.close();
    step('ssh server closed');
    ssh = null;
    changed = await createLoopbackSsh({ port });
    {
      const mismatchResponse = await post(app.base, '/api/servers/' + server.id + '/connect', { cols: 100, rows: 30 });
      assert.equal(mismatchResponse.status, 200);
      const mismatchId = (await json(mismatchResponse)).session.sessionId;
      const mismatchStream = await openStream(app.base, mismatchId);
      streams.push(mismatchStream);
      await waitFor(() => mismatchStream.events.some((event) => event.type === 'error' && event.code === 'HOST_KEY_MISMATCH'), 'host key mismatch');
      step('host key mismatch');
      await post(app.base, '/api/sessions/' + mismatchId + '/disconnect', {});
      await mismatchStream.close();
      streams.pop();

      const cleared = await put(app.base, '/api/servers/' + server.id, {
        name: server.name,
        host: server.host,
        port: server.port,
        username: server.username,
        clearFingerprint: true,
      });
      assert.equal(cleared.status, 200);
      assert.equal((await json(cleared)).server.hasFingerprint, false);
      step('fingerprint cleared');

      const reconnected = await post(app.base, '/api/servers/' + server.id + '/connect', { cols: 100, rows: 30 });
      assert.equal(reconnected.status, 200);
      const reconnectId = (await json(reconnected)).session.sessionId;
      const reconnectStream = await openStream(app.base, reconnectId);
      streams.push(reconnectStream);
      await waitFor(() => reconnectStream.events.some((event) => event.type === 'status' && event.state === 'connected'), 'reconnection after clearing fingerprint');
      step('reconnected');
      await post(app.base, '/api/sessions/' + reconnectId + '/disconnect', {});
      await reconnectStream.close();
      streams.pop();
    }
  } finally {
    for (const stream of streams) await stream.close();
    await app.close();
    if (changed) await changed.close();
    if (ssh) await ssh.close();
  }
});
