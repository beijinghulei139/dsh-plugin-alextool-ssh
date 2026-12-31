# 提交到 DSH 社区插件市场

本目录中的 `beijinghulei139__dsh-plugin-alextool-ssh.yml` 是提交给 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 的收录条目。合并后条目会同步出现在：

- [awesome-dsh-plugin.com](https://awesome-dsh-plugin.com)
- [dsh-market](https://dshmarket.com)（DSH 内的社区插件市场）
- 用于 DSH **Discover** 的社区格式 1 索引

参考流程：[dsh-market 发布指南](https://dshmarket.com/zh/guides/publish-a-plugin/) 与 [awesome-dsh-plugin contributing.md](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md)。

## 前置条件

- GitHub 仓库已创建并推送：<https://github.com/beijinghulei139/dsh-plugin-alextool-ssh>
- 仓库已添加 `dsh-plugin` topic。
- 仓库创建已满 1 天（CI 自动检查）。
- 已创建 GitHub Release `v1.0.0` 并上传预构建包 `dsh-plugin-alextool-ssh-1.0.0.tgz`；条目中的 `tarball` 字段指向它，作为 npm 不可用时的回退安装来源。
- 建议发布 npm 包 `dsh-plugin-alextool-ssh`；发布后确认 registry 的 `latest` 和 tarball 可访问。没有 npm 包时，市场仍可通过 GitHub Release tarball 安装。
- 仓库根目录存在 `dsh.bundle` 声明（本仓库已有）。

## 提交步骤

1. Fork [awesome-dsh-plugin/awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)。
2. 在 fork 中新增文件：

   ```text
   data/plugins/beijinghulei139__dsh-plugin-alextool-ssh.yml
   ```

   内容与当前目录的 `submission/beijinghulei139__dsh-plugin-alextool-ssh.yml` 相同。

3. 不要手工编辑 README；合并后 CI 会自动重新生成。
4. 提交 PR，等待 CI 检查和维护者审核。

## 可选后续优化

- 添加 1–8 张真实截图：在仓库根目录放置 `screenshots.json`，列出相对路径或 GitHub 托管的 HTTPS 图片（例如 `screenshots/01-welcome.png`）。目前未自动生成截图。
- 如需更新条目或包版本，只修改自己的 YAML 文件并在发版后按需提 PR。
