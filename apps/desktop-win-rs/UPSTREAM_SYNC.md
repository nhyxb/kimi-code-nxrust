# 上游同步指南 (`UPSTREAM_SYNC.md`)

本重构版以 `apps/desktop-win-rs/` 为主体隔离新增与定制代码，**当前已同步上游 `1.8.0`，169 个 `window.kimiDesktop` IPC 桥成员全部对齐**。为补齐上游尚未提供的跨端能力，另有一小组**刻意跨包增强**，集中列在下方清单中；未来合并上游时按项保留即可，其余上游代码可放心跟随。

## 当前同步基线

| Bridge | 上游成员 | WinRS 对齐 |
| --- | ---: | ---: |
| `windowBridge` | 31 | 31/31 |
| `releaseBridge` | 22 | 22/22 |
| `systemBridge` | 33 | 33/33 |
| `browserBridge` | 83 | 83/83 |
| **合计** | **169** | **169/169** |

- 版本：`apps/desktop/package.json` 与 `src-tauri/tauri.conf.json` 均为 `1.8.0`。
- 守门：`node apps/desktop-win-rs/winrs.mjs sync:check` 输出 `ALL CLEAR (169 upstream IPC bridge members verified)`。

## 为什么更新极其轻松

1. **主体零文件冲突**：上游无论重构 `apps/desktop`（Electron 主进程）、新增前端页面（如 Extensions / Skills / MCP）、升级 `agent-core-v2` 还是调整 `pnpm-lock.yaml`，`desktop-win-rs/` 目录下的文件均不会与上游产生文本冲突。
2. **UI 与后端自动继承**：
   - 前端构建直接以 `apps/desktop/src/renderer` 为源码根，上游新增的任何 Vue 页面、组件与交互逻辑在下次构建时自动生效。
   - Sidecar (`sidecar/kap-host.ts`) 直接引用上游 `@moonshot-ai/kap-server`、`@moonshot-ai/agent-core-v2` 与 `apps/desktop/src/shared/identity.ts`，上游后端新接口自动可用。
3. **自动契约守门**：一旦上游新增或重命名 `window.kimiDesktop` 的任意 IPC 方法，同步检查工具会通过 AST 静态解析第一时间指出精确的增删清单。
4. **刻意增强点集中可审计**：跨包改动只覆盖下方清单中的文件与行为，合并上游时可按组核对，不依赖记忆。

## 刻意跨包增强清单（合并上游时务必保留）

> 这些改动位于上游包中，目的是让 WinRS 与统一桌面体验共用同一套后端 / 渲染能力。合并 `upstream/main` 时若出现冲突，请保留本清单描述的行为，而不是简单取上游版本。

### 1. `autoReview` 配置与模型继承（`packages/agent-core-v2`）

- `src/features/autoReview/autoReviewConfig.ts`、`configSection.ts`：新增 `inheritCurrentModel` 与 `model` 配置，默认继承当前会话模型。
- `autoReviewGate.ts`、`review.ts`、`reviewService.ts`、`sessionReviewService.ts`：复核请求按配置解析模型；会话级复核复用同一继承逻辑，并允许单独指定审批模型。
- `test/features/autoReview/autoReview.test.ts`：覆盖继承与显式模型两条路径。
- 关联：`packages/kap-server/src/protocol/rest-config.ts`、`src/routes/config.ts` 让 `auto_review` 可通过 REST 读取与局部合并更新。

### 2. `kap-server`：WSL 主机桥与遥测热关闭

- **WSL 主机桥**：`src/services/hosts/wslDistros.ts`（新增）、`src/services/hosts/sshKapBridge.ts`、`src/routes/hosts.ts`、`src/protocol/rest-hosts.ts` 提供 `wsl://` 目标解析、`wsl --list --verbose` 发行版枚举（兼容 UTF-16LE）、`wsl.exe` 传输以及 WSL 内 `kimi` 可执行文件自动发现；`test/wslHosts.test.ts`（新增）覆盖解析与失败分类。
- **遥测热关闭**：`src/services/telemetry.ts` 增加 `KIMI_WINRS_INITIAL_DISABLE_TELEMETRY` 初始标记与配置订阅，运行中关闭 `telemetry` 即可立即解绑 CloudAppender、停止周期上报；`test/telemetry.test.ts` 覆盖热关闭路径。

### 3. 桌面渲染层：设置 / Composer / 主机 / WS 镜像

- `components/settings/SettingsDialog.vue`：新增「帮我审批」开关与审批模型选择（`inherit` 或指定模型），以及「关闭上游遥测」即时开关。
- `features/composer/Composer.vue`：权限选择器新增 `approve-for-me` 选项，选择时切换到 `yolo` 并启用 `autoReview`，切换离开时同步关闭。
- `features/settings/HostsPanel.vue`：新增「连接 WSL」页签，自动加载并列出本机 WSL 发行版，一键写入 `wsl://<distro>`。
- `client/stores/config.ts`、`client/stores/hosts.ts`、`client/testing/fakeKimiWebApi.ts`：`autoReview` 配置与 WSL 列表 / 主机路由的渲染层状态与测试替身。
- `core/api/daemon/client.ts`、`mappers.ts`、`ws.ts`、`hostRouting.ts`、`types.ts`：`autoReview`、WSL 主机与 `wsl://` 路由的协议映射及 WS 镜像。
- `i18n/locales/{en,zh}/settings.ts`、`i18n/locales/{en,zh}/status.ts`：新增文案。
- `main/diagnostics/telemetry.ts`、`lib/track.ts`：Electron 主进程与渲染层响应遥测关闭，运行中立即停止上报。
- `tests/renderer/core/mappers.test.ts`：对应契约测试。

### 4. CLI：`--approve-for-me`

- `apps/kimi-code/src/cli/options.ts`、`commands.ts`、`main.ts`：新增 `--approve-for-me`，以「帮我审批」模式启动（底层为 `yolo` + `autoReview`），审批模型默认继承当前会话模型；与 `--auto` 同时使用时以 `--auto` 为准，`-p` 非交互模式不会隐式提升权限。
- `tests/e2e/feature-map/features/cli.json`：特性映射同步登记。

## 标准同步流程

```bash
# 1. 添加并拉取官方上游（首次配置一次即可）
git remote add upstream https://github.com/MoonshotAI/kimi-code.git
git fetch upstream

# 2. 合并前预览上游对关键契约路径的影响面
node apps/desktop-win-rs/tools/upstream-sync.mjs upstream/main

# 3. 合并上游代码（主体几乎零冲突；冲突时按「刻意增强清单」保留行为）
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
