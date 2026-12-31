import ssh2 from 'ssh2';
const { Server, utils } = ssh2;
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
        session.on('window-change', () => {});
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
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

export { createLoopbackSsh, makeHostKey };
