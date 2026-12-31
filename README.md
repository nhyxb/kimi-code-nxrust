# Kimi Code CLI & Windows Rust Desktop (Fork)

**[nxrust 使用指南](https://nhyxb.github.io/kimi-code-nxrust/)** · [下载 Windows 便携版](https://github.com/nhyxb/kimi-code-nxrust/releases/latest) · [Kimi Code 官方文档](https://moonshotai.github.io/kimi-code/zh/)

> **Windows Rust 重构版 (`desktop-win-rs`) · 已同步上游 `v1.9.0`**：本 Fork 在 `apps/desktop-win-rs/` 中使用 **Rust + Tauri v2 + WebView2 + 原生 Win32 API（DWM Mica/Acrylic、Job Object、ConPTY、截屏枚举）** 重构了 Kimi Code Desktop Windows 客户端，并深度定制了融入 Kimi 娘多场景交互的 **「Prism Sonata（棱镜奏鸣曲）」** 主题（双乐章 + 棱镜光谱折射 + 钢琴键微交互 + 星月五线谱动态画布 + 主题工坊 `Alt+Shift+T`）。
>
> **`v1.9.0` 更新**：
> - 同步上游 `kimi-code-desktop@1.9.0`（合并 121 个上游提交），`window.kimiDesktop` IPC 契约 **173/173** 全部对齐；「帮我审批」「连接 WSL」「关闭上游遥测」「子智能体管理」等 Fork 增强全部保留，并适配上游新版设置面板组件（`SettingsSection` / `SettingsRow` / `SettingsSubpage`）。
> - 自动继承上游 1.9.0 的 Prompt Prediction 转正（TUI / Web / 桌面默认开启）、设置界面新视觉、Changes 面板定位、浏览器快照与 overlay 模型更新、worktree 分组默认折叠等改进；KAP 契约摘要更新为 `859fb321…`（apiLevel 2）。
> - 继续内置免安装 Node.js v24.16.0 便携包与 `winrs-theme-pack` 主题技能（`skills/winrs-theme-pack/`）；发行标签与压缩包升级为 `v1.9.0`。
>
> **`v1.8.0` 起新增能力**：
> - **「帮我审批（Approve for me）」**：AI 模型审核工具与命令权限，审批模型默认继承当前会话模型（也可手动指定）；无法确认的操作会被直接拒绝并告知主智能体，由它尝试其他方案或稍后再向你请求授权。桌面端权限选择器与 **设置 → 智能体与会话** 均可开启并自动同步到已连接的 WSL / SSH 主机，CLI 支持 `kimi --approve-for-me`。
> - **「连接 WSL」**：列出本机 WSL 发行版，在设置中添加到主机列表即可生成 `wsl://` 主机（`wsl.exe --exec` 自动探测 `kimi` 路径），并在原生 ConPTY 终端中直连 WSL Linux Shell。
> - **子智能体管理**：桌面端新增「子智能体」页面，管理本机 `~/.kimi-code/agents/*.md` 自定义 Agent：启用/停用、新建/编辑/删除，可配置颜色标记、模型与思考强度、可用工具、系统提示词及是否注入 `AGENTS.md`。
> - **「关闭上游遥测」**：设置中一键即时生效，热停用后端、Electron/WinRS 壳与渲染层遥测上报，停止发送使用数据、崩溃诊断与云端配置探测。
> - **热加载 / 可导入导出的 Theme Packs**：主题包支持边改边生效，可导出为 `.kimi-theme.zip`，也支持导入 `.zip` / `.json`；规范见 [`THEME_PACKS.md`](./apps/desktop-win-rs/THEME_PACKS.md)。
> - **真实内嵌 WebView2 子视图浏览器**（`browser_webview.rs`）：基于 Tauri v2 多 WebView `add_child`、独立 `browser-profile` 数据隔离与 `ICoreWebView2` / CDP 提供导航、缩放、查找、打印、静音、自定义 UA 与设备/焦点模拟。
> - **Kimi 娘 5 态真实后端联动**：思考中 / 流式输出 / 等待审批 / 命令报错 / 任务完成，配套 5 张 `gpt-6-luna` 绘制的状态资产并支持主题包资产热覆盖。
>
> 详细文档、构建方式与更多截图见 **[`apps/desktop-win-rs/README.md`](./apps/desktop-win-rs/README.md)** · 上游同步指南见 **[`apps/desktop-win-rs/UPSTREAM_SYNC.md`](./apps/desktop-win-rs/UPSTREAM_SYNC.md)**。
>
> ![Kimi Code Windows Rust — Prism Sonata Theme](./apps/desktop-win-rs/docs/screenshots/prism-atelier-companion.png)

---

## Kimi Code CLI (Upstream)

[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE) [![Docs](https://img.shields.io/badge/docs-online-blue)](https://moonshotai.github.io/kimi-code/en/) <br>
[Documentation](https://moonshotai.github.io/kimi-code/en/) · [Issues](https://github.com/MoonshotAI/kimi-code/issues) · [中文](README.zh-CN.md)

![Demo of using Kimi Code](./docs/media/intro.gif)

## What is Kimi Code CLI

Kimi Code CLI is an AI coding agent that runs in your terminal — it can read and edit code, run shell commands, search files, fetch web pages, and choose the next step based on the feedback it receives. It works out of the box with Moonshot AI’s Kimi models and can also be configured to use other compatible providers.

## Install

Install with the official script. No Node.js required.

Reinstalling can overwrite the installer’s `.bak` file. If you need a rollback copy, save the old backup elsewhere before reinstalling and the new one **before running `kimi`**. In some versions, including 2.11.0 and 2.11.1, even `kimi --version` can delete it.

- **macOS 13.5+ or Linux with glibc 2.28+** (x64 or arm64):

```sh
curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash
```

- **Windows (PowerShell)**:

```powershell
irm https://code.kimi.com/kimi-code/install.ps1 | iex
```

> On Windows, install [Git for Windows](https://gitforwindows.org/) before first launch because Kimi Code CLI uses the bundled Git Bash as its shell environment. If Git Bash is installed in a custom location, set `KIMI_SHELL_PATH` to the absolute path of `bash.exe`.

Open a new terminal and check the version.

```sh
kimi --version
```

For npm install, upgrade, uninstall, see [Getting Started](https://moonshotai.github.io/kimi-code/en/guides/getting-started).

## Quick Start

Open a project and start the interactive UI:

```sh
cd your-project
kimi
```

On first launch, run `/login` inside Kimi Code CLI and choose either Kimi Code OAuth or a Moonshot AI Open Platform API key. After login, try your first task:

```
Take a look at this project and explain its main directories.
```

## Key Features

- **Single-binary distribution.** Install with one command: no Node.js setup, PATH gymnastics, or global module conflicts.
- **Blazing-fast startup.** The TUI is ready in milliseconds, so starting a session never feels heavy.
- **Purpose-built TUI.** A carefully tuned interface, optimized end to end for long, focused agent sessions.
- **Video input.** Drop a screen recording or demo clip into the chat and let the agent watch what is hard to describe in words — turn a reference clip into a LUT, a long video into a short, a screen recording into working code, and more.
- **AI-native MCP configuration.** Add, edit, and authenticate Model Context Protocol servers conversationally with `/mcp-config`, without hand-editing JSON.
- **Rich plugin ecosystem.** Install skills, MCP servers, and data sources from the marketplace or any GitHub repo, with each install's trust level surfaced up front.
- **Subagents for focused, parallel work.** Dispatch built-in `coder`, `explore`, and `plan` subagents in isolated contexts while keeping the main conversation clean.
- **Lifecycle hooks.** Run local commands at key points to gate risky tool calls, audit decisions, trigger desktop notifications, or connect to your own automation.
- **Editor & IDE integration (ACP).** Drive a Kimi Code CLI session straight from Zed, JetBrains, or any [Agent Client Protocol](https://agentclientprotocol.com/) client with `kimi acp`.

## Use it in your editor (ACP)

Kimi Code CLI speaks the [Agent Client Protocol](https://agentclientprotocol.com/), so ACP-compatible editors and IDEs (Zed, JetBrains, …) can drive a session over stdio. Log in once, then point your editor at the `kimi acp` subcommand — no extra login needed.

For Zed, add this to `~/.config/zed/settings.json`:

```json
{
  "agent_servers": {
    "Kimi Code CLI": {
      "type": "custom",
      "command": "kimi",
      "args": ["acp"],
      "env": {}
    }
  }
}
```

Then open a new conversation in Zed's Agent panel. See [Using in IDEs](https://moonshotai.github.io/kimi-code/en/customization/ides) for JetBrains setup and troubleshooting, and the [`kimi acp` reference](https://moonshotai.github.io/kimi-code/en/reference/kimi-acp) for the full capability matrix.

## Docs

- [Getting Started](https://moonshotai.github.io/kimi-code/en/guides/getting-started)
- [Interaction and approvals](https://moonshotai.github.io/kimi-code/en/guides/interaction)
- [Sessions](https://moonshotai.github.io/kimi-code/en/guides/sessions)
- [Using in IDEs (ACP)](https://moonshotai.github.io/kimi-code/en/customization/ides)
- [Configuration](https://moonshotai.github.io/kimi-code/en/configuration/config-files)
- [Command reference](https://moonshotai.github.io/kimi-code/en/reference/kimi-command)

## Develop

Requirements: Node.js ≥ 24.16.0, pnpm 10.33.0.

```sh
git clone https://github.com/MoonshotAI/kimi-code.git
cd kimi-code
pnpm install
```

```sh
pnpm dev:cli    # run the CLI in dev mode
pnpm test       # run tests
pnpm typecheck  # TypeScript check
pnpm lint       # oxlint
pnpm build      # build all packages
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full contribution guide.

## Community

- [Issues](https://github.com/MoonshotAI/kimi-code/issues)
- For security vulnerabilities, see [SECURITY.md](SECURITY.md).

## Acknowledgements

Our TUI is built on top of [`pi-tui`](https://github.com/earendil-works/pi-mono/tree/main/packages/tui). We thank the authors of `pi-tui` for their valuable work.

## License

Released under the [MIT License](LICENSE).
