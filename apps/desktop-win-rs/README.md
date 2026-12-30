# Kimi Code Desktop — Windows Rust 重构版 · Prism Sonata

**[nxrust 使用指南](https://nhyxb.github.io/kimi-code-nxrust/)** · [下载 Windows 便携版](https://github.com/nhyxb/kimi-code-nxrust/releases/latest) · [Kimi Code 官方文档](https://moonshotai.github.io/kimi-code/zh/)

<p align="center">
  <img src="./src-tauri/icons/128x128@2x.png" alt="Kimi Code WinRS Prism Sonata Icon" width="108" />
</p>

<p align="center">
  <strong>基于 Tauri v2 + 纯 Rust Windows 原生后端重构的 Kimi Code Desktop（<code>v1.8.1</code>）</strong><br/>
  同步上游 <code>v1.8.1</code> · 「帮我审批」· 「连接 WSL」· 即时「关闭上游遥测」· 子智能体管理 · 内置 Node.js 免安装便携包<br/>
  真实 WebView2 子视图浏览器 · 可热加载导入导出主题包（Prism Sonata）· Kimi 娘后端五态实时联动
</p>

---

## 实机界面预览

### 夜曲 · Nocturne（暗色主乐章）
午夜星蓝画布、银月圆环中的 Kimi 娘轻执银长笛半身星绘、星轨五线谱与四角星芒动态背景、立体钢琴键帽 `<kbd>`、顶部 7 键微型钢琴韵律条 & Win11 自定义窗口控制集群、右下角 Q 版 Kimi 娘琴键探头陪伴挂件：

![Prism Sonata Nocturne Welcome](./docs/screenshots/prism-nocturne-welcome.png)

### Prism Sonata 主题工坊 & 交互陪伴（`Alt + Shift + T`）
点击右上角星光头像呼出玻璃拟态主题工坊，实时调节乐章模式、Kimi 娘陪伴融入档位、Win11 DWM 原生材质（Mica / Mica Alt / Acrylic / Solid）、星月五线谱氛围强度、面板玻璃不透明度、棱镜光谱折射边线与 Web Audio 泛音轻音效；点击右下角 Q 版 Kimi 娘触发轻弹跳动画、星月寄语气泡与音符互动：

![Prism Sonata Atelier & Kimi Companion](./docs/screenshots/prism-atelier-companion.png)

### 月光 · Moonlight（亮色乐章）
清透月光瓷白画布、银雕圆镜相框迎宾星绘、淡蓝五线谱星轨与深靛蓝墨色文字，随时可一键切换或回归上游原版 `Classic` 主题：

![Prism Sonata Moonlight Light Theme](./docs/screenshots/prism-moonlight-theme.png)

---

## 核心特性

### 1. 纯 Rust Windows 原生桌面壳（替代 Electron 45）
- **极简自包含体积**：Release 构建（启用 `custom-protocol` 静态内嵌全量前端与 10 套内置主题包资产 + LTO + `opt-level = "s"` + `strip`）的 `kimi-code-win-rs.exe` 约 **23 MiB（23.9 MB）**（对比 Electron 250 MB+ 运行时缩减 >90%），复用系统自带 WebView2。
- **免安装 Node.js 的便携发行**（`tools/package-release.mjs`）：`node apps/desktop-win-rs/winrs.mjs package` 在打包时只下载一次官方 Node.js v24.16.0（缓存到 `dist/.cache/node/`），将 `node.exe` 直接放入 ZIP 根目录；运行期 `server.rs` 按 `KIMI_NODE_BIN` → EXE 同目录 `node.exe`（兼容 `node/node.exe`、`sidecar/node.exe`）→ `PATH` 中的 `node` 顺序解析，解压后即可直接启动，无需系统安装 Node.js。
- **Win11 DWM 原生质感**（`src-tauri/src/win32/dwm.rs`）：原生圆角（`DWMWCP_ROUND`）、沉浸式暗色模式、实时切换 `Mica` / `Mica Alt` / `Acrylic` / `Solid` 背景材质与 1px 自定义窗口边框着色。
- **Win32 Job Object 后端进程树监管**（`src-tauri/src/win32/job_object.rs`、`src-tauri/src/server.rs`、`sidecar/kap-host.ts`）：封装上游 `@moonshot-ai/kap-server` + `agent-core-v2` 为无外部依赖的单文件 Sidecar，退出或异常时由 Windows 内核级回收全部子进程；每次启动生成 32 字节随机密钥，通过标准 REST Bearer 与 WebSocket 子协议鉴权。
- **纯 Rust Windows ConPTY 原生终端**（`src-tauri/src/terminal.rs`、`src-tauri/src/win32/process_inspect.rs`）：使用 `portable-pty` 替代 `node-pty`，自动探测 PowerShell 7 / WindowsPowerShell / `cmd.exe` / OpenSSH，并通过 Win32 Toolhelp 进程快照实现终端活跃状态检测。
- **真实内嵌 WebView2 子视图浏览器**（`src-tauri/src/browser_webview.rs`、`src-tauri/src/browser_compat.rs`）：基于 Tauri v2 多 WebView `add_child` 创建独立子视图，直接对接 `ICoreWebView2` 完成前进/后退/刷新、17 档缩放（25%–500%）、页内查找、打印、`ICoreWebView2_8::SetIsMuted` 静音、自定义 User-Agent、设备模拟、可见性与遮挡同步、窗口边界跟随，并持久化历史、站点权限与搜索/自动播放偏好。
- **「连接 WSL」**（`src-tauri/src/terminal.rs` + `packages/kap-server` 主机桥）：通过 `wsl --list --verbose`（兼容 UTF-16LE 输出）列出本机 WSL 发行版，在设置中选择即可添加 `wsl://<distro>`（可选 `wsl://<user>@<distro>`）主机；后端经 `wsl.exe` 直接执行，并在 `~/.kimi-code/bin`、`PATH`、nvm/fnm/volta/全局 npm 目录中自动发现 `kimi` 可执行文件，终端侧以原生 ConPTY 拉起 `wsl.exe` 直连 Linux Shell。
- **桌面端集成增强**：权限选择器与「设置 → 智能体与会话」提供「帮我审批（Approve for me）」（默认继承当前会话模型，也可指定专用审批模型，CLI 对应 `--approve-for-me`）；无法确认的操作会直接拒绝并告知主智能体，由它尝试其他方案或稍后再向你请求授权。同时提供「关闭上游遥测」即时开关，运行时同步停用后端 / 桌面壳 / 渲染层的遥测上报。
- **子智能体管理**（侧边栏「子智能体」→`/subagents`）：管理 `~/.kimi-code/agents/*.md` 中的用户级自定义 Agent 配置，支持搜索、启用/停用开关、删除，以及编辑名称、颜色标记、模型与思考强度、描述、可用工具、系统提示词与「注入 AGENTS.md」；保存后自动刷新已加载工作区。接口为 `/api/v1/agent-profiles`。
- **纯 Rust Win32 系统能力**：窗口枚举与 GDI 屏幕捕获（`win32/window_enum.rs`）、本地编辑器/终端/浏览器探测与启动（`win32/open_in.rs`，支持 VS Code / Insiders / Cursor / Zed 的远程打开 URL 构造）、`SetThreadExecutionState` 防休眠（`win32/power.rs`）、任务栏像素角标与闪烁（`win32/taskbar.rs`）、中英双语托盘与自定义标题栏原生弹出菜单（`shell_ui.rs`）、深链接运行时注册与路径穿越拦截（`deep_link.rs`）、异步全局快捷键与截屏回调、环境变量白名单与 ZIP 诊断归档（`commands.rs`）。

### 2. 深度定制主题：Prism Sonata（棱镜奏鸣曲）
基于参考图提炼**午夜星蓝、月光银白、新月黑曜三棱镜光谱折射、钢琴黑白键、银质长笛机械工艺与星轨五线谱**，并通过 `codex cli (gpt-6-luna)` 的图生图模式忠实还原 Kimi 娘人设重新绘制多场景定制资产（不硬贴原图）：
- **双乐章 + 原版一键切换**：`夜曲 Nocturne`、`月光 Moonlight`、`跟随明暗 Auto`、`原版 Classic`，完整覆写含 Diff、代码高亮、Scrim、终端 ANSI 在内的全部语义 Token。
- **Kimi 娘 5 态真实后端联动**（主题工坊支持 `完整陪伴` / `仅迎宾` / `极简器物` 三档持久化切换）：
  - 新建会话星月半身星绘（`theme/assets/kimi-girl-welcome.png`），开聊后自然隐退；
  - 右下角可交互 Q 版琴键探头陪伴挂件（空闲态 `theme/assets/kimi-girl-chibi-peek.png`），由 `theme/backendStateTracker.ts` 将后端事件归并为 **思考中 / 流式输出 / 等待审批 / 命令报错 / 任务完成** 5 种状态，`theme/companionStage.ts` 切换对应的 `gpt-6-luna` 绘制状态资产（`kimi-girl-state-*.png`）；单击触发轻弹跳+寄语气泡+奏鸣曲音符，双击/右键一键呼出工坊；
  - 标题栏入口与工坊英雄卡星光圆环肖像（`theme/assets/kimi-girl-avatar.png`），极简模式自动切回几何三棱镜徽章。
- **可热加载、可导入导出的 Theme Pack 主题包**（`src-tauri/src/theme_packs.rs`、`theme/themePackRuntime.ts`、[`THEME_PACKS.md`](./THEME_PACKS.md)）：从 `1.8.0` 起主题以 `manifest.json` 标准化为 Theme Pack v1，Rust 侧监听主题目录变更（约 1 秒内推送 `prism:theme-packs-changed` / `prism:theme-pack-reloaded`）即时替换 CSS、Token、Kimi 娘状态资产与 Win11 DWM 边框色；可导出为 `.kimi-theme.zip`，并导入 `.kimi-theme.zip`、`.zip`、含 `manifest.json` 的目录或单文件 `.json`。内置主题包见 `theme/packs/prism-sonata/manifest.json`。
- **随包内置 `winrs-theme-pack` 主题技能**：便携 ZIP 自带 `skills/winrs-theme-pack/`（`SKILL.md` 与 `references/` 规范、示例、校验脚本），Sidecar 启动时通过 `KIMI_CODE_EXTRA_SKILL_DIRS` 自动注册为额外技能目录，在任意项目中使用 `/skill:winrs-theme-pack` 即可制作、校验、导出主题包，无需手动复制到用户技能目录。
- **棱镜光谱折射与琴键微交互**：输入框聚焦与 AI 流式响应时浮现物理七彩折射光环与标题栏流光丝带；活跃会话与标签带极细纵向/横向光谱衬线；`<kbd>` 键帽重塑为微浮雕琴键；标题栏集成 7 键微型钢琴韵律条与可选 Web Audio 泛音合成引擎；底层挂载失焦自动休眠、尊重 `prefers-reduced-motion` 的星月五线谱动态画布。

### 3. 零冲突上游同步架构
- 主体新代码收敛在 `apps/desktop-win-rs/`；仅在上游包中保留少量刻意跨包增强（同步手册中的「刻意增强清单」），未来合并上游时按该清单逐项保留。
- 内置 `oxc-parser` 静态契约守门脚本（`tools/upstream-sync-check.mjs`），当前已对齐上游 `1.8.1` 的 **173 个 `window.kimiDesktop` IPC 成员**（`windowBridge` 31、`releaseBridge` 23、`systemBridge` 36、`browserBridge` 83），并配套 **320 项 Vitest 契约/主题测试 + 41 项 Rust 单元测试**（当前实测）。
- 详见上游同步手册：[UPSTREAM_SYNC.md](./UPSTREAM_SYNC.md)。

---

## 快速开始

**最终用户**：下载 `Kimi-Code-WinRS-v1.8.1-prism-sonata-win-x64.zip`，解压后直接双击 `kimi-code-win-rs.exe` 即可。ZIP 已内置 `node.exe`（Node.js v24.16.0），无需单独安装 Node.js，只需系统自带 WebView2 Runtime（Windows 11 通常已包含）。

**构建者**前置要求：Windows 10/11、Node.js >= 24.16、pnpm 10、Rust toolchain（`x86_64-pc-windows-msvc`）与 VS Build Tools。

在仓库根目录执行（国内环境首次拉取 Rust crates 可设置 `KIMI_WINRS_USE_RSPROXY=1`）：

```bash
# 1. 安装仓库依赖
pnpm install --frozen-lockfile

# 2. 构建单文件 kap-host Sidecar 与注入 Prism Sonata 主题后的上游前端
node apps/desktop-win-rs/winrs.mjs build

# 3. 编译自包含 Windows Release 可执行文件
#    输出：apps/desktop-win-rs/src-tauri/target/release/kimi-code-win-rs.exe
node apps/desktop-win-rs/winrs.mjs build:rust:release

# 4. 打包便携 ZIP：自动构建三件套；Node.js 只下载一次并缓存，
#    把 node.exe 直接放进 ZIP 根目录，输出 ZIP / SHA256SUMS / RELEASE_NOTES
#    输出：apps/desktop-win-rs/dist/release-bundle/win-rs-v1.8.1-prism-sonata/
node apps/desktop-win-rs/winrs.mjs package

# 仅重新打包（复用已有构建产物与 Node 缓存，不重新下载 Node.js）
node apps/desktop-win-rs/winrs.mjs package:bundle

# 开发热更新模式（同时启动 Vite HMR + Sidecar + Rust 窗口）
node apps/desktop-win-rs/winrs.mjs dev

# 一键全量校验（173/173 IPC 契约 + tsc + 320 Vitest + 41 Rust 测试 + clippy）
node apps/desktop-win-rs/winrs.mjs check:all
```

---

## 目录结构

```text
apps/desktop-win-rs/
├── winrs.mjs                   # 统一构建/开发/测试/契约校验入口
├── tsdown.sidecar.config.ts    # 单文件 kap-host Sidecar 打包配置
├── sidecar/kap-host.ts         # 上游 @moonshot-ai/kap-server 启动封装
├── bridge/                     # 100% 对齐上游 173 成员的 Tauri Bridge 垫片
├── theme/                      # Prism Sonata 主题样式、五线谱画布、主题工坊、Kimi 娘陪伴与泛音音效
│   ├── backendStateTracker.ts  # 将后端事件归并为 5 态陪伴状态
│   ├── companionStage.ts       # Kimi 娘陪伴舞台与状态贴图切换
│   ├── themePackRuntime.ts     # 主题包 CSS / Token / 资产注入与热替换
│   ├── packs/prism-sonata/     # 内置主题包（manifest.json + styles + assets）
│   └── assets/                 # 原创图标、纹章与 Kimi 娘五态等定制资产
├── src-tauri/                  # Tauri v2 + 纯 Rust Windows 原生后端（DWM/JobObject/ConPTY/Win32）
│   └── src/
│       ├── browser_webview.rs  # 内嵌 WebView2 子视图浏览器
│       ├── theme_packs.rs      # 主题包解析、校验、导入导出与热重载快照
│       ├── terminal.rs         # ConPTY 终端与 wsl:// 主机直连
│       └── ...                 # DWM / Job Object / 托盘 / 深链接 / Win32 能力
├── tools/                      # 零侵入 Vite 注入器、上游契约同步与打包脚本（package-release.mjs）
├── tests/                      # Vitest 契约与深度主题自动化测试
├── docs/screenshots/           # 实机高清截图
├── RELEASE_NOTES.md            # 当前版本发行说明（打包时一并复制到发行目录）
├── THEME_PACKS.md              # 主题包规范、热加载与制作指南
└── UPSTREAM_SYNC.md            # 上游合并与契约同步操作手册
```
