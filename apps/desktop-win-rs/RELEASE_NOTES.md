# Kimi Code Desktop — Windows Rust 重构版 · Prism Sonata (`v1.9.0`)

基于 **Tauri v2 + WebView2 + 纯 Rust Windows 原生后端**重构并同步上游 **MoonshotAI/kimi-code `kimi-code-desktop@1.9.0`（合并 121 个上游提交）** 的 Windows 桌面客户端（Release 可执行文件约 23 MiB，替代 250 MB+ Electron 运行时）。

### 本次 `v1.9.0` 更新

- **同步上游 `1.9.0`**：合入 `kimi-code-desktop@1.9.0` 发布与 121 个主干提交，`window.kimiDesktop` IPC 契约 **173/173** 全部对齐（`windowBridge` 31、`releaseBridge` 23、`systemBridge` 36、`browserBridge` 83），所有 Win-RS 版本标识统一为 `1.9.0`。
- **上游 1.9.0 亮点自动继承**：Prompt Prediction 转正（TUI / Web / 桌面默认开启，其余客户端默认关闭）、设置面板新视觉组件、Changes 面板定位到回合文件摘要、工作树分组默认折叠、浏览器快照新增长页分段提示（`partialScanNotice`）与模型菜单折叠（`fold`）、扩展管理与 MCP 测试埋点、SSH 远端 `kimi` 路径自动发现与缓存。
- **Fork 增强适配新设置组件**：设置面板改用 `SettingsSection` / `SettingsRow` / `SettingsSubpage` 后，「连接 WSL」（HostsPanel）、「帮我审批」（AgentPanel）、「关闭上游遥测」（GeneralPanel）全部按新结构重放并保留；Sidebar 子智能体入口、mappers 契约测试与 KAP 特性映射同步更新。
- **WSL 传输与上游远端探测融合**：WSL 主机继续通过 `wsl.exe --exec bash -lc` 走自身自动发现；SSH 主机获得上游单次批量探测、版本择优与未命中缓存。
- **KAP 契约与测试基线**：契约摘要更新为 `859fb321…`（apiLevel 2），`kap.json` 保留 Fork K193–K197；`UNDECLARED_READS` 登记 WinRS 契约测试读取的 4 个 `apps/desktop/src/shared/*` 输入。
- **保留全部 Fork 增强**：「帮我审批（Approve for me）」、「连接 WSL」、即时「关闭上游遥测」、子智能体管理、可热加载 / 导入导出的 Theme Packs v1、真实内嵌 WebView2 子视图浏览器、Kimi 娘五态后端联动、Prism Sonata 主题工坊，以及免安装 Node.js v24.16.0 便携包与内置 `winrs-theme-pack` 主题技能。
- **评估后未移植**：Electron 主进程 utility process（#7474）不适用于 Win-RS，继续由自身 Sidecar 承载引擎；#7476 的 Windows 单进程查找编辑器与未命中缓存针对 Electron 的 `reg query` 探测，Win-RS `openRemoteInApp` 不查编辑器且 Rust `open_in.rs` 无子进程查询，故跳过。

### 验证与分发信息

- 校验通过：`sync:check` **173/173** IPC 契约（版本对齐 `1.9.0`）、WinRS TypeScript 类型检查、**320 项 Vitest**、**41 项 Rust 单元测试**、`clippy --all-targets -- -D warnings`、`pnpm lint`（26 项检查）与 `UNDECLARED_READS` 校验；Sidecar + Renderer 前端构建与 Rust 二进制构建通过。
- 便携包 ZIP 内置 `kimi-code-win-rs.exe`、`node.exe`（Node.js v24.16.0）、`sidecar/kap-host.mjs` 与 `README.txt`，约 **55 MB**。
- 便携包结构与内置 `node.exe` 启动逻辑沿用 1.8.1 已通过的冒烟验证（输出 `KIMI_WINRS_READY`）；本次同步未重新生成 ZIP。

### 快速使用

1. 下载 `Kimi-Code-WinRS-v1.9.0-prism-sonata-win-x64.zip` 并解压到任意目录；
2. 保持 `kimi-code-win-rs.exe`、`node.exe` 与 `sidecar\kap-host.mjs` 的相对位置，无需安装 Node.js；
3. 双击 `kimi-code-win-rs.exe` 启动（按 `Alt + Shift + T` 随时打开 Prism Sonata 主题工坊）。

### 校验信息

下载后可用 `SHA256SUMS.txt` 校验压缩包完整性；更多说明见 `apps/desktop-win-rs/UPSTREAM_SYNC.md` 与 `apps/desktop-win-rs/guide/install.md`。
