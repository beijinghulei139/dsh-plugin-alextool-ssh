# Notices

## Reference implementation

Alextool SSH is adapted from the **Minimax SSH** community plugin for MiniMax Code (version 1.1.18), by hulei.

- Copyright (c) 2026 hulei
- License: MIT (see `LICENSE`)
- Source files adapted: `miniapp/node/server.mjs` (server runtime, bundled `ssh2`, SQLite vault, encrypted backup, SSH/SFTP session manager, metrics, current-directory probe), `miniapp/client/app.js`, `app.css`, `xterm.css`, and `index.html`.

Modifications for DeepSeek Harness:

- The standalone Mini App HTTP server is converted into an embeddable `createRuntime()` handler mounted on DSH's authenticated WebServer at the `/alextool-ssh` prefix.
- The client is wrapped as a DSH Client module registering the `main` keyed slot and `sidebar.panellist` entry; CSS selectors are scoped under `.alextool-ssh-root`.
- API paths are namespaced under `/alextool-ssh/api/`; backup import refreshes the workbench instead of reloading the page.
- Branding and MiniMax-specific wording are adapted to Alextool SSH / DeepSeek Harness. The encrypted backup envelope identifiers (`minimax-ssh-vault`, AAD, etc.) are intentionally kept for format compatibility.
- Runtime data lives under `$DSH_HOME/plugin-data/alextool-ssh`.

## Bundled third-party components

### xterm.js 6.0.0 and @xterm/addon-fit 0.11.0

Bundled inside `client.js` by the reference implementation.

- xterm.js: Copyright (c) 2014 The xterm.js authors; Copyright (c) 2012-2013, Christopher Jeffrey
- @xterm/addon-fit: Copyright (c) 2017 The xterm.js authors
- License: MIT (the MIT permission text below applies to these components as well)
- Source: https://github.com/xtermjs/xterm.js

### ssh2 2.0.0

Bundled inside `server.mjs` by the reference implementation.

- Copyright Brian White. All rights reserved.
- License: MIT (full text below)
- Source: https://github.com/mscdex/ssh2

```text
Copyright Brian White. All rights reserved.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to
deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or
sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
IN THE SOFTWARE.
```

## Test-only dependencies

`jsdom` and `ssh2` are declared as devDependencies for tests; they are not required to install or run the plugin. The runtime copies of `ssh2` and xterm.js are bundled in the generated Host and Client files.
