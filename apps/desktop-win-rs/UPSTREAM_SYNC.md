# 上游同步指南 (`UPSTREAM_SYNC.md`)

本重构版将全部新增与定制代码隔离在 `apps/desktop-win-rs/` 目录中，**不改动任何上游已有源码、配置或 `pnpm-lock.yaml`**，从而把后续跟进 Moonshot AI 官方 `kimi-code` 更新的维护成本降到最低。

## 为什么更新极其轻松

1. **零文件冲突**：上游无论重构 `apps/desktop`（Electron 主进程）、新增前端页面（如 Extensions / Skills / MCP）、升级 `agent-core-v2` 还是调整 `pnpm-lock.yaml`，`git merge upstream/main` 均不会与本目录产生文本冲突。
2. **UI 与后端自动继承**：
   - 前端构建直接以 `apps/desktop/src/renderer` 为源码根，上游新增的任何 Vue 页面、组件与交互逻辑在下次构建时自动生效。
   - Sidecar (`sidecar/kap-host.ts`) 直接引用上游 `@moonshot-ai/kap-server`、`@moonshot-ai/agent-core-v2` 与 `apps/desktop/src/shared/identity.ts`，上游后端新接口自动可用。
3. **自动契约守门**：一旦上游新增或重命名 `window.kimiDesktop` 的任意 IPC 方法，同步检查工具会通过 AST 静态解析第一时间指出精确的增删清单。

## 标准同步流程

```bash
# 1. 添加并拉取官方上游（首次配置一次即可）
git remote add upstream https://github.com/MoonshotAI/kimi-code.git
git fetch upstream

# 2. 合并前预览上游对关键契约路径的影响面
node apps/desktop-win-rs/tools/upstream-sync.mjs upstream/main

# 3. 合并上游代码（几乎零冲突）
git merge --no-ff upstream/main

# 4. 更新依赖（锁文件完全跟随上游）
pnpm install --frozen-lockfile

# 5. 一键验收：上游 IPC 契约校验 + 前端/主题单测 + Rust 单元测试
node apps/desktop-win-rs/winrs.mjs check:all

# 6. 重新打包 Sidecar、Renderer 与 Windows 原生程序
node apps/desktop-win-rs/winrs.mjs build
node apps/desktop-win-rs/winrs.mjs build:rust
```

## 当 `sync:check` 报告上游新增 IPC 方法时

输出会精确打印出缺失项，例如：

```text
[sync-check] DRIFT in systemBridge:
  missing from win-rs: newUpstreamMethod
```

只需按两步补齐即可：

1. 在 `apps/desktop-win-rs/src-tauri/src/commands.rs` 新增对应的 `#[tauri::command]` 并在 `lib.rs` 的 `invoke_handler!` 注册；
2. 在 `apps/desktop-win-rs/bridge/<对应Bridge>.ts` 补上同名方法，再运行 `node apps/desktop-win-rs/winrs.mjs check:all` 确认全部绿灯。

## 当上游升级桌面版本号时

`sync:check` 会提示 `apps/desktop/package.json` 与 `src-tauri/tauri.conf.json` 版本号差异；同步更新 `src-tauri/tauri.conf.json` 与 `src-tauri/Cargo.toml` 的 `version` 字段即可。
