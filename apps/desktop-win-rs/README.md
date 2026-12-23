# Kimi Code Desktop — Windows Rust 重构版 · Prism Sonata

<p align="center">
  <img src="./src-tauri/icons/128x128@2x.png" alt="Kimi Code WinRS Prism Sonata Icon" width="108" />
</p>

<p align="center">
  <strong>基于 Tauri v2 + 纯 Rust Windows 原生后端重构的 Kimi Code Desktop</strong><br/>
  零侵入复用上游 Vue 3 渲染器与 <code>@moonshot-ai/kap-server</code> · 深度定制「Prism Sonata（棱镜奏鸣曲）」主题与 Kimi 娘交互陪伴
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
- **极简自包含体积**：Release 构建（启用 `custom-protocol` 静态内嵌全量 6426 模块前端 + LTO + `opt-level = "s"` + `strip`）的 `kimi-code-win-rs.exe` 仅 **19 MB**（对比 Electron 250 MB+ 运行时缩减 >92%），复用系统自带 WebView2。
- **Win11 DWM 原生质感**（`src-tauri/src/win32/dwm.rs`）：原生圆角（`DWMWCP_ROUND`）、沉浸式暗色模式、实时切换 `Mica` / `Mica Alt` / `Acrylic` / `Solid` 背景材质与 1px 自定义窗口边框着色。
- **Win32 Job Object 后端进程树监管**（`src-tauri/src/win32/job_object.rs`、`src-tauri/src/server.rs`、`sidecar/kap-host.ts`）：封装上游 `@moonshot-ai/kap-server` + `agent-core-v2` 为无外部依赖的单文件 Sidecar，退出或异常时由 Windows 内核级回收全部子进程；每次启动生成 32 字节随机密钥，通过标准 REST Bearer 与 WebSocket 子协议鉴权。
- **纯 Rust Windows ConPTY 原生终端**（`src-tauri/src/terminal.rs`、`src-tauri/src/win32/process_inspect.rs`）：使用 `portable-pty` 替代 `node-pty`，自动探测 PowerShell 7 / WindowsPowerShell / `cmd.exe` / OpenSSH，并通过 Win32 Toolhelp 进程快照实现终端活跃状态检测。
- **纯 Rust Win32 系统能力**：窗口枚举与 GDI 屏幕捕获（`win32/window_enum.rs`）、本地编辑器/终端/浏览器探测与启动（`win32/open_in.rs`）、`SetThreadExecutionState` 防休眠（`win32/power.rs`）、任务栏像素角标与闪烁（`win32/taskbar.rs`）、中英双语托盘与自定义标题栏原生弹出菜单（`shell_ui.rs`）、深链接运行时注册与路径穿越拦截（`deep_link.rs`）、异步全局快捷键与截屏回调、环境变量白名单与 ZIP 诊断归档（`commands.rs`）。

### 2. 深度定制主题：Prism Sonata（棱镜奏鸣曲）
基于参考图提炼**午夜星蓝、月光银白、新月黑曜三棱镜光谱折射、钢琴黑白键、银质长笛机械工艺与星轨五线谱**，并通过 `codex cli (gpt-6-luna)` 的图生图模式忠实还原 Kimi 娘人设重新绘制多场景定制资产（不硬贴原图）：
- **双乐章 + 原版一键切换**：`夜曲 Nocturne`、`月光 Moonlight`、`跟随明暗 Auto`、`原版 Classic`，完整覆写含 Diff、代码高亮、Scrim、终端 ANSI 在内的全部语义 Token。
- **Kimi 娘三场景深度融入**（主题工坊支持 `完整陪伴` / `仅迎宾` / `极简器物` 三档持久化切换）：
  - 新建会话星月半身星绘（`theme/assets/kimi-girl-welcome.png`），开聊后自然隐退；
  - 右下角可交互 Q 版琴键探头陪伴挂件（`theme/assets/kimi-girl-chibi-peek.png`），AI 流式输出时外环旋转折射棱镜光谱，单击触发轻弹跳+寄语气泡+奏鸣曲音符，双击/右键一键呼出工坊；
  - 标题栏入口与工坊英雄卡星光圆环肖像（`theme/assets/kimi-girl-avatar.png`），极简模式自动切回几何三棱镜徽章。
- **棱镜光谱折射与琴键微交互**：输入框聚焦与 AI 流式响应时浮现物理七彩折射光环与标题栏流光丝带；活跃会话与标签带极细纵向/横向光谱衬线；`<kbd>` 键帽重塑为微浮雕琴键；标题栏集成 7 键微型钢琴韵律条与可选 Web Audio 泛音合成引擎；底层挂载失焦自动休眠、尊重 `prefers-reduced-motion` 的星月五线谱动态画布。

### 3. 零冲突上游同步架构
- 所有新代码收敛在 `apps/desktop-win-rs/`，**不修改上游源码、不修改 `pnpm-lock.yaml` 与 `flake.nix`**。
- 内置 `oxc-parser` 静态契约守门脚本（`tools/upstream-sync-check.mjs`）与 **287 项 Vitest 契约/主题测试 + 24 项 Rust 单元测试**，上游每次新增或修改 `window.kimiDesktop` 的 165 个 IPC 成员即可第一时间精准定位。
- 详见上游同步手册：[UPSTREAM_SYNC.md](./UPSTREAM_SYNC.md)。

---

## 快速开始

前置要求：Windows 10/11（自带 WebView2）、Node.js >= 24.16、pnpm 10、Rust toolchain（`x86_64-pc-windows-msvc`）与 VS Build Tools。

在仓库根目录执行（国内环境首次拉取 Rust crates 可设置 `KIMI_WINRS_USE_RSPROXY=1`）：

```bash
# 1. 安装仓库依赖
pnpm install --frozen-lockfile

# 2. 构建单文件 kap-host Sidecar 与注入 Prism Sonata 主题后的上游前端
node apps/desktop-win-rs/winrs.mjs build

# 3. 编译自包含 Windows Release 可执行文件
#    输出：apps/desktop-win-rs/src-tauri/target/release/kimi-code-win-rs.exe
node apps/desktop-win-rs/winrs.mjs build:rust:release

# 开发热更新模式（同时启动 Vite HMR + Sidecar + Rust 窗口）
node apps/desktop-win-rs/winrs.mjs dev

# 一键全量校验（165/165 IPC 契约 + tsc + 287 Vitest + 24 Rust 测试 + clippy）
node apps/desktop-win-rs/winrs.mjs check:all
```

---

## 目录结构

```text
apps/desktop-win-rs/
├── winrs.mjs                   # 统一构建/开发/测试/契约校验入口
├── tsdown.sidecar.config.ts    # 单文件 kap-host Sidecar 打包配置
├── sidecar/kap-host.ts         # 上游 @moonshot-ai/kap-server 启动封装
├── bridge/                     # 100% 对齐上游 165 成员的 Tauri Bridge 垫片
├── theme/                      # Prism Sonata 主题样式、五线谱画布、主题工坊、Kimi 娘陪伴与泛音音效
│   └── assets/                 # 原创图标、纹章与 3 套 Kimi 娘定制资产
├── src-tauri/                  # Tauri v2 + 纯 Rust Windows 原生后端（DWM/JobObject/ConPTY/Win32）
├── tools/                      # 零侵入 Vite 注入器与上游契约同步脚本
├── tests/                      # 287 项前端契约与深度主题自动化测试
├── docs/screenshots/           # 实机高清截图
└── UPSTREAM_SYNC.md            # 上游合并与契约同步操作手册
```
