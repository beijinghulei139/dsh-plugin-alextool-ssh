# Alextool SSH

在 DeepSeek Harness 内运行的本地 SSH 工作台：把服务器收进一个列表，不离开 Harness 就能打开交互式终端；账号密码只保存在本机。

本项目移植自 MiniMax Code 社区插件 **Minimax SSH**（作者 hulei，MIT）的 1.1.18 版本，保留其界面、十套配色、加密存储、加密备份、服务器分类、主机指纹固定、SFTP 上传和 Linux 资源采样实现，只把宿主适配从 MiniMax Mini App 换成 DeepSeek Harness 的 Host 路由与 Client 主面板。

## 在 DSH 中的位置

- 安装后，左侧导航栏会出现 **Alextool SSH** 入口，点击后进入完整工作台。
- 工作台自带服务器侧栏、欢迎页、终端工作区、备份/分类/编辑弹窗；不占用 DSH 的右侧终端。
- 主面板通过 DSH 的 `main` keyed slot 渲染，侧栏入口通过 `sidebar.panellist` 注册。
- 插件详情标题为 **Alextool SSH**；界面本身仅提供简体中文。

## 功能

- **服务器管理**：添加、编辑、删除服务器（最多 200 台），按名称、IP 或账号搜索；每张卡片显示名称、地址和上次连接时间。
- **服务器分类**：自定义分类（最多 50 个，名称最长 40 个字符），默认分类「未分类」可改名不可删除；分类卡片进入后查看服务器，可移动服务器，只有空分类可删除；搜索跨全部服务器。
- **地址掩码**：侧栏卡片、QUICK CONNECT、最近连接和已连接终端标题栏默认隐藏 IP 与端口；每处小眼睛只显示当前这一条，刷新或切换服务器后重置。掩码只是界面显示，不是安全边界。
- **交互式终端**：xterm.js 6.0.0 + FitAddon 0.11.0，6000 行本地回滚，字号 13.5px；支持中文输入法、终端底部整行命令栏、随窗口调整 PTY 尺寸、复制选区（Ctrl+Shift+C）、清空、重连和断开。
- **SFTP 上传**：连接后点击上传文件/文件夹，或把文件、文件夹拖入终端区域，上传到服务器当前目录；文件夹保留相对目录结构并自动创建缺失父目录；同名文件弹窗确认，可勾选“后续不再询问”；单个文件上限 512 MB，内容流式写入；空文件夹跳过。
- **实时资源占用**：连接期间按 Linux `/proc/stat` 与 `/proc/meminfo` 显示整机 CPU 与内存百分比，连接后约 1.2 秒首次采样、之后每 4 秒更新；不可用时显示“资源占用不可用”。
- **本地加密保存**：密码经 AES-256-GCM 加密后写入本地 SQLite；页面、日志和 API 不返回已保存密码；编辑时密码留空沿用原密码。
- **加密备份与恢复**：用主密码经 scrypt（N=32768、r=8、p=1、16 字节随机 salt）派生密钥，将服务器列表（含密码与主机指纹）加密为单个 JSON 文件；支持合并导入（同 id 覆盖、其余保留）和替换当前列表，解密和校验先于写入并在同一事务内完成。备份格式沿用参考实现。
- **主机密钥固定**：首次连接成功后记录 SHA-256 主机指纹；之后不一致时在认证前拒绝；修改主机或端口会清除指纹，也可在编辑弹窗中勾选“清除已保存的主机指纹”。
- **最近连接**：保留最近 20 条连接记录（名称、地址快照、时间、已删除标记），可清空。
- **十套护眼配色**：极光绿、云白、霞光橙、同温层蓝、南极星蓝、星灰、曙光金、云初黄、银河紫、深空黑；页面与终端同步切换并持久化。

## 安装与使用

### 从 GitHub Release 安装（推荐）

当前版本通过 GitHub Release 预构建包分发，**未发布到 npm**，无需 npm 账号。在 DSH 的 **Plugins（插件）** 页面点击 **Add plugin（添加插件）**，填入预构建包地址：

```text
https://github.com/beijinghulei139/dsh-plugin-alextool-ssh/releases/download/v1.0.0/dsh-plugin-alextool-ssh-1.0.0.tgz
```

或使用命令行：

```sh
dsh plugin --profile web add https://github.com/beijinghulei139/dsh-plugin-alextool-ssh/releases/download/v1.0.0/dsh-plugin-alextool-ssh-1.0.0.tgz
```

请把 `web` 换成实际使用的 profile；DSH 桌面端建议直接在 **Plugins** 页面安装，因为桌面端使用自己的 profile。

### 从 GitHub 源码安装

```sh
dsh plugin --profile web add github:beijinghulei139/dsh-plugin-alextool-ssh
```

仓库已包含构建好的 `client.js` 和 `server.mjs`，没有 `prepare`/`postinstall` 脚本，无需允许构建脚本。

### 从本地目录安装（开发）

在 DSH 的 **Plugins → Add plugin** 中填写本目录的绝对路径，或执行：

```sh
dsh plugin --profile web add /absolute/path/to/dsh-plugin-alextool-ssh
```

### 使用

1. 回到主界面，在左侧导航点击 **Alextool SSH**。
2. 点击 **添加服务器**，填写名称（可选）、IP 或主机名、端口（默认 22）、账号和密码，选择 **仅保存** 或 **保存并连接**。
3. 从分类卡片、QUICK CONNECT、最近连接或欢迎页的 **连接最近使用** 发起连接；在终端或底部命令栏输入命令。

> 本地修改插件文件后，可在 DSH 插件页对该行重新启用或重启 DSH 使改动生效。

## 数据与安全

| 项目 | 位置或行为 |
| --- | --- |
| 数据目录 | `$DSH_HOME/plugin-data/alextool-ssh`，默认 `~/.dsh/plugin-data/alextool-ssh`；可用环境变量 `ALEATOOL_SSH_DATA_DIR` 覆盖（主要用于测试） |
| SQLite | `ssh-terminal.sqlite`（WAL 模式附带 `-wal` / `-shm`），保存 servers、categories、connection_history、settings |
| 本地密钥 | `secret.key`，32 字节随机密钥，在支持的系统上权限为 `0600`；与数据库位于同一目录 |
| 导出备份 | 仅点击“导出加密备份”时生成，文件名为 `alextool-ssh-backup-YYYYMMDD-HHmm.json` |
| HTTP 路由 | 仅在 DSH 自己的已认证 WebServer 上注册 `/alextool-ssh` 前缀；所有 API 继承 DSH 的登录态与 Host/Origin 校验，不额外监听端口 |
| 网络请求 | Host 仅对已保存服务器的地址和端口发起出站 TCP 连接；无遥测、统计或更新请求 |
| 剪贴板 | 仅在终端内按 Ctrl+Shift+C 时写入当前选区；不读取系统剪贴板 |
| 页面存储 | `localStorage` 的 `ssh-terminal.theme` 与 `sessionStorage` 的 `ssh-terminal.active-session`；不含密码 |

**本地数据库没有主密码或锁定状态**：密钥与密文在同一数据目录，能读取该目录的人可以解密已保存的密码；请把该目录视为敏感数据。只有导出的备份文件由你输入的主密码保护，忘记主密码后备份无法恢复。

首次连接主机密钥直接信任、不弹确认；如在意首次连接安全，请自行核对主机指纹。主机或端口变更会清除旧指纹并在下次连接时重新信任。

## 运行要求与限制

- **DeepSeek Harness**：在 0.4.0-rc.2 上安装并启用；插件声明 `engines.dsh: ^0.4.0-rc.2`。
- **Node.js**：Host 使用 Node 内置 `node:sqlite`，要求 Node 24；DSH 0.4.0-rc.2 自带运行时满足要求。
- **SSH**：仅支持密码认证（包括需要密码的 `keyboard-interactive`），不支持私钥、证书、agent 转发或端口转发；不调用系统 `ssh` 命令。
- **CPU/内存**：仅适用于带 `/proc` 的 Linux 主机；其他主机终端仍可正常使用。
- **上传**：远端需允许 SFTP 子系统；不支持下载、目录浏览或断点续传；空文件夹不会创建；当前目录优先通过 Linux `/proc` 探测，失败时回退到已跟踪的 `cd` 或用户主目录。单个文件上限 512 MB，但上传仍受 DSH WebServer 或反向代理的请求超时限制。
- **单会话**：同一时间仅显示一个终端；连接另一台服务器会先断开当前会话。
- **备份自动同步**：不支持，需要手动导出和导入文件。
- **界面语言**：只有简体中文；插件详情的标题和描述提供中英文。
- **地址掩码**：只是界面显示层的便利功能，完整地址仍保存在本机。
- **参考实现差异**：本插件不再启动独立 HTTP 进程，而是把请求处理函数挂到 DSH WebServer；备份导入成功后直接刷新工作台状态，不整页刷新；响应式断点由视口媒体查询改为基于面板宽度的容器查询，避免 DSH 自带侧栏压缩主面板时误判布局；主题状态与默认 token 限定在 `.alextool-ssh-root`，不再写入 DSH 的 `<html>`；修正了 5 套主题中次要说明文字的对比度（静态背景上不低于 4.5:1），将配色弹层改为普通切换按钮组，并把卡片的主连接动作提前到键盘顺序首位；抽屉式侧栏与遮罩改为以 `.app-shell` 为定位基准，避开 DSH 顶栏与侧栏净空；插件卸载时主动断开活动 SSH 会话、释放终端并移除全局桥接对象；修复删除分类内最后一台服务器后不显示分类空状态提示的问题；品牌与“资料空间”等 MiniMax 文案改为 Alextool SSH / DeepSeek Harness；其余功能、校验、加密参数、上传限制、主机指纹和 API 形状沿用参考实现。

## 开发与测试

```sh
npm install          # 安装测试依赖（jsdom、ssh2）；运行时依赖已内置于 server.mjs / client.js
npm run build        # 从 src/legacy 重新生成 server.mjs 与 client.js
npm test             # 后端 API、客户端初始化、本地 SSH 回环端到端测试
npm run check        # 语法检查 + 测试
```

- `src/legacy/` 保存从参考项目复制的服务器运行时、客户端脚本、样式、HTML 与静态资源，便于对照和重建。
- `scripts/build-server.mjs` 将参考运行时改成可嵌入的 `createRuntime()`，并保留其 bundled `ssh2` 与 SQLite 实现。
- `scripts/build-client.mjs` 把参考 UI 包装为 DSH Client 模块（`window.__ModuleLoader__.load`），把 CSS 限定在 `.alextool-ssh-root` 下，并注册 `main` 与 `sidebar.panellist`。
- `test/manifest.test.mjs`：插件清单、本地化文案、图标与 Host/Client 模块契约。
- `test/theme-contrast.test.mjs`：十套主题中次要文字、强调色与正文在静态背景上的 WCAG AA 对比度。
- `test/backend.test.mjs`：元数据、服务器/分类 CRUD、密码不回传、加密备份往返、Host 路由注册与释放。
- `test/client-init.test.mjs`：在 jsdom 中加载真实的 `client.js`，对接真实 Host 运行时，验证挂载、数据渲染、分类卡片、添加服务器弹窗、主题切换、卡片键盘顺序、卸载/重挂载与卸载时断开活动会话。
- `test/ssh-e2e.test.mjs`：使用 `ssh2` 搭建本地回环 SSH/SFTP 服务器，验证密码登录、PTY 输入与中文回显、PTY 窗口调整、CPU/内存采样、当前目录探测、SFTP 文件/目录上传、同名覆盖确认与拒绝、主机密钥固定及清除指纹后重连。
- `test/ui-server-features.test.mjs`：jsdom 模拟服务器表单新增/校验/编辑/搜索/掩码/删除，以及分类新增/重命名/移动/删除、跨分类搜索和移动端抽屉开关。
- `test/ui-backup.test.mjs`：jsdom 模拟加密备份导出（含口令校验与下载内容）、错误口令导入、合并导入、替换确认与替换导入。
- `test/ui-themes.test.mjs`：逐一模拟 10 套配色切换、持久化、配色图库切换和重新加载后的恢复。
- `test/ui-ssh-flow.test.mjs`：jsdom 模拟“保存并连接”、终端命令栏与原始键盘输入、中文回显、CPU/内存卡片、文件与文件夹上传、覆盖确认/后续不再询问、断开、历史记录、从历史重连、清空历史、认证失败提示与重试、密码留空保留、直接点击卡片连接和欢迎页快捷连接。
- `test/ui-harness.mjs`、`test/loopback-ssh.mjs`：UI 模拟与本地 SSH/SFTP 测试服务器辅助工具。

## 验证范围

- 已验证：在 DSH 0.4.0-rc.2 桌面环境中插件安装返回 `application: applied`、Host 行 `active`、数据目录创建成功；未认证访问 `/alextool-ssh/api/meta` 返回 `401`（受 DSH 认证保护），未知路径返回 `404`，说明 Host 路由已挂载；17 项自动化测试全部通过（见 `npm test`），包括 jsdom 功能模拟与本地 SSH/SFTP 端到端流程，无需屏幕录制。
- 受环境限制未完成：当前 DSH 窗口未授予屏幕录制权限，无法由自动化截图检查真实面板的像素级视觉效果；渲染逻辑、表单点击、文件选择、终端输入和上传等交互通过 jsdom 与真实运行时验证，布局已按 DSH 面板宽度改为容器查询。请在实际 DSH 窗口中点击左侧 **Alextool SSH** 做最终目视确认。

## 许可与致谢

- 参考项目：Minimax SSH（MiniMax Code 社区插件，作者 hulei，MIT）。原始许可与修改说明见 `LICENSE`、`NOTICE.md`。
- 插件市场收录信息：[beijinghulei139__dsh-plugin-alextool-ssh.yml](https://github.com/beijinghulei139/dsh-plugin-alextool-ssh/blob/main/submission/beijinghulei139__dsh-plugin-alextool-ssh.yml)；提交说明见 [submission/README.md](https://github.com/beijinghulei139/dsh-plugin-alextool-ssh/blob/main/submission/README.md)。
- 内置第三方组件：xterm.js 6.0.0、@xterm/addon-fit 0.11.0、ssh2 2.0.0，均为 MIT；详见 `NOTICE.md`。
