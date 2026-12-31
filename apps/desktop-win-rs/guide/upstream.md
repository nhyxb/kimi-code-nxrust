# 上游同步机制

nxrust 由维护者合并 `MoonshotAI/kimi-code` 的更新。当前同步基线为上游 `1.9.0`，`window.kimiDesktop` 的 173 个 IPC 成员全部对齐；同步脚本只报告差异，不会自动合并代码，也不会升级已安装的客户端。桌面用户可在 [WinRS 发行页](https://github.com/nhyxb/kimi-code-nxrust/releases)查看可用版本。

## 为什么要单独检查桌面接口

WinRS 复用上游桌面界面，但用 Rust 实现窗口、终端和浏览器。界面通过 `window.kimiDesktop` 调用桌面功能。即使 Git 合并没有冲突，上游也可能已经改了调用方式。

`sync:check` 静态比较 `windowBridge`、`releaseBridge`、`systemBridge` 和 `browserBridge` 两端的成员名。缺少或多出成员时，脚本报告 `DRIFT` 并返回失败。版本不同只提示 `VERSION NOTICE`。

检查通过不代表参数、返回值或运行行为一致。维护者还要核对 Rust 命令注册和[跨包增强清单](https://github.com/nhyxb/kimi-code-nxrust/blob/main/apps/desktop-win-rs/UPSTREAM_SYNC.md)，尤其是 WSL 主机和自动审批。

## 维护者如何同步

在工作区干净的同步分支上，从仓库根目录执行。若还没有 `upstream` 远端，先运行 `git remote add upstream https://github.com/MoonshotAI/kimi-code.git`。

```sh
git fetch upstream
node apps/desktop-win-rs/tools/upstream-sync.mjs upstream/main
```

预览脚本列出上游触及的受监控路径。找不到 `upstream/main` 时，它只做本地检查，不能据此判断上游没有改动。

看完差异后合并，解决冲突并保留 nxrust 的跨包修改。然后在 Windows 构建环境中验证：

```sh
git merge --no-ff upstream/main
pnpm install --frozen-lockfile
node apps/desktop-win-rs/winrs.mjs sync:check
node apps/desktop-win-rs/winrs.mjs check:all
```

若出现 `DRIFT`，对照上游接口修改 `apps/desktop-win-rs/bridge/` 中的实现。需要新增原生命令时，在 `src-tauri/src/commands.rs` 实现，并在 `lib.rs` 注册。重新检查后，再按[构建说明](https://github.com/nhyxb/kimi-code-nxrust/blob/main/apps/desktop-win-rs/README.md)打包和试用。
