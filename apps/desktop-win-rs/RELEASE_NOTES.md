# Kimi Code Desktop — Windows Rust 重构版 · Prism Sonata (`v1.8.1`)

基于 **Tauri v2 + WebView2 + 纯 Rust Windows 原生后端**重构并同步上游 **MoonshotAI/kimi-code `v1.8.1`（含 `main` 后续主干更新）** 的 Windows 桌面客户端（Release 可执行文件约 23 MiB，替代 250 MB+ Electron 运行时）。

### 本次 `v1.8.1` 更新

- **同步上游 `1.8.1` 与 `main` 主干**：合入 `kimi-code-desktop@1.8.1` 及后续 400+ 项上游修复与特性，`window.kimiDesktop` IPC 契约 **173/173** 全部对齐（`windowBridge` 31、`releaseBridge` 23、`systemBridge` 36、`browserBridge` 83）。
- **补齐上游新增桌面能力**：`saveFile` 另存为（50 MB 上限、文件名清洗）、`openRemoteInApp` 远程编辑器打开（VS Code / Insiders / Cursor / Zed）、`whenServerReachable` 服务可达性等待与 `openPrPreviewWindow`（WinRS 不支持 PR Preview 时优雅返回 `unavailable`）。
- **免安装 Node.js 的便携包**：打包流程只下载一次官方 Node.js v24.16.0 并缓存，将 `node.exe` 直接放入 ZIP 根目录；启动时优先使用 EXE 同目录的 `node.exe`。用户解压后即可运行，无需单独安装 Node.js（仅需 Windows 10/11 自带或已安装的 WebView2 Runtime）。
- **内置 `winrs-theme-pack` 主题技能**：便携包新增 `skills\winrs-theme-pack\`（`SKILL.md` + `references/` 校验脚本与规范），Sidecar 启动时自动把随包技能目录并入额外技能目录，任意项目内可直接使用 `/skill:winrs-theme-pack` 制作、校验、导出主题包，无需手动复制到用户技能目录。
- **保留全部 Fork 增强**：Codex 风格「帮我审批（Approve for me）」、「连接 WSL」、即时「关闭上游遥测」、可热加载 / 导入导出的 Theme Packs v1、真实内嵌 WebView2 子视图浏览器、Kimi 娘五态后端联动，以及 Prism Sonata 主题工坊。
- **修复便携版 Sidecar 启动失败**：Tauri 返回的 Windows verbatim 路径前缀（`\\?\`）会导致 Node.js v24 无法加载 `sidecar\kap-host.mjs`（`EISDIR: lstat 'C:'`），现已在启动前统一去除前缀；Sidecar 异常退出时也会把 stderr 摘要写入 `main.log`。
- **上游渲染层重构适配**：设置面板迁移到 `features/settings/panels/*`，权限菜单迁移到 `ComposerToolbar.vue`，Fork 增强已完整移植并保持行为一致。

### 验证与分发信息

- 校验通过：`sync:check` **173/173** IPC 契约（版本对齐 `1.8.1`）、WinRS TypeScript 类型检查、**320 项 Vitest**、**41 项 Rust 单元测试**、`clippy --all-targets -- -D warnings` 与仓库 lint 检查。
- 便携包 ZIP 内置 `kimi-code-win-rs.exe`、`node.exe`（Node.js v24.16.0）、`sidecar/kap-host.mjs` 与 `README.txt`，约 **55 MB**。
- 内置 `node.exe` 已通过脱离系统 `node` 的 Sidecar 启动冒烟测试（输出 `KIMI_WINRS_READY`）。

### 快速使用

1. 下载 `Kimi-Code-WinRS-v1.8.1-prism-sonata-win-x64.zip` 并解压到任意目录；
2. 保持 `kimi-code-win-rs.exe`、`node.exe` 与 `sidecar\kap-host.mjs` 的相对位置，无需安装 Node.js；
3. 双击 `kimi-code-win-rs.exe` 启动（按 `Alt + Shift + T` 随时打开 Prism Sonata 主题工坊）。

### 校验信息

下载后可用 `SHA256SUMS.txt` 校验压缩包完整性；更多说明见 `apps/desktop-win-rs/UPSTREAM_SYNC.md` 与 `apps/desktop-win-rs/guide/install.md`。
