# 上游同步指南 (`UPSTREAM_SYNC.md`)

本重构版以 `apps/desktop-win-rs/` 为主体隔离新增与定制代码，**当前已同步上游 `1.9.0`（`kimi-code-desktop@1.9.0`，173 个 `window.kimiDesktop` IPC 桥成员全部对齐）**。为补齐上游尚未提供的跨端能力，另有一小组**刻意跨包增强**，集中列在下方清单中；未来合并上游时按项保留即可，其余上游代码可放心跟随。

## 当前同步基线

| Bridge | 上游成员 | WinRS 对齐 |
| --- | ---: | ---: |
| `windowBridge` | 31 | 31/31 |
| `releaseBridge` | 23 | 23/23 |
| `systemBridge` | 36 | 36/36 |
| `browserBridge` | 83 | 83/83 |
| **合计** | **173** | **173/173** |

- 版本：`apps/desktop/package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`apps/desktop-win-rs/package.json` 均为 `1.9.0`。
- 守门：`node apps/desktop-win-rs/winrs.mjs sync:check` 输出 `ALL CLEAR (173 upstream IPC bridge members verified)`。
- 上游包版本：`kimi-code-desktop@1.9.0`、`@moonshot-ai/agent-core-v2@0.11.0`、`@moonshot-ai/kap-server@0.8.0`、`@moonshot-ai/kimi-code@2.12.0`。

## 1.9.0 同步记录（2026-12-31）

- 合并提交 `6b42ab4c3b` 同步上游 tag `kimi-code-desktop@1.9.0`（`e5169a94aa`，含 121 个上游提交；共同基点 `3997cc0b35`）。
- 上游变更与冲突处理：
  - `apps/desktop/src/shared/` 仅 3 处小改（`browser-automation.ts` 新增 `partialScanNotice`、`browser-overlay-model.ts` 新增 `fold`、`track-events.ts` 调整设置键并新增扩展管理与 MCP 测试埋点），Win-RS 渲染层与 Sidecar 自动继承。
  - 设置面板重构（`SettingsSection` / `SettingsRow` / `SettingsSubpage`）导致 `HostsPanel.vue`、`AgentPanel.vue`、`GeneralPanel.vue` 冲突：以上游结构为底重放 WSL 连接（页签、发行版选择、刷新、徽标、「连接 WSL」入口）、帮我审批（开关 + 审批模型选择，保留 `configSaving` 禁用态）与关闭上游遥测（即时开关 + 配置联动），并保留上游新增的远程 `remoteBin` 高级表单。
  - `Sidebar.vue` 合并保留子智能体入口与上游「搜索按最近使用排序」；`tests/renderer/core/mappers.test.ts` 同时保留 `auto_review` 与 `prompt_prediction` 用例；`hostsPanel.test.ts` 适配新 `.re-list` 行结构。
  - `packages/kap-server/src/services/hosts/sshKapBridge.ts` 合并上游 SSH 远端二进制批量探测/版本择优/缓存（`remoteBinToUse`、`resolveRemoteBin`、`freshProbeResult`）与 Fork WSL 传输层（`transportSpec(subcommand, bin?)`、UTF-16LE 输出解码、`windowsHide`）；WSL 路径跳过 SSH 发现脚本，继续通过 `wslKimiShellCommand` 自动发现。
  - 中英文 `docs/configuration/config-files.md` 合并上游只读 MCP / 浏览器免复核说明与 Fork 全量直拒复核说明。
  - 契约文件 `packages/kap-server/schema/{contract.txt,openapi.json,asyncapi.json}` 通过 `pnpm qa:refresh schema` 重生成，`apiSurface.test.ts` 摘要更新为 `859fb32169372b42583edd6a98f3f3d4c19ea81314c0ec3f49694c00b9df6dbc`（apiLevel 保持 2）。`tests/e2e/feature-map/features/kap.json` 采用上游移除隐藏路由后的列表并保留 Fork K193–K197。
  - `scripts/select-vitest-targets.mjs` 的 `UNDECLARED_READS` 登记 `apps/desktop/src/shared/{browser,browser-data,browser-sites,quit-confirm}.ts` → `apps/desktop-win-rs/tests/bridge-contract.test.ts`，CI 校验保持通过。
- 边界决定：不移植 Electron 主进程 utility process（#7474），Win-RS 继续使用自身 Sidecar；评估后跳过 #7476（Windows 单进程查找编辑器与未命中缓存），因 Win-RS `openRemoteInApp` 仅构造远程 URL，不查询本机编辑器，Rust `win32/open_in.rs` 亦无 `reg query` 子进程探测。
- 验证：`winrs.mjs check:all` 全绿（173/173 sync、tsc、320 Vitest、41 Rust tests、clippy），`winrs.mjs build` 与 `build:rust` 通过，`pnpm lint` 26 项检查通过，Fork 后端定向测试 110 项通过，`UNDECLARED_READS` 测试 20 通过。

## 1.8.1 同步记录（2026-12-28）

- 合并提交 `1d5c565ce1` 同步上游 `upstream/main`（`3997cc0b35`，含 `kimi-code-desktop@1.8.1` 发布与后续 400+ 项主干更新）。
- 新增上游 IPC 成员均已实现并登记到 WinRS 桥：
  - `releaseBridge.openPrPreviewWindow`（WinRS 无 Electron PR Preview，返回 `unavailable` 与既有 `startPrPreview` 一致）；
  - `systemBridge.whenServerReachable`（WinRS 在加载渲染页前已等待 Sidecar 就绪，直接 resolve）；
  - `systemBridge.saveFile` + Rust `save_file`（另存为对话框，50 MB 上限，文件名清洗，返回 `{ saved, fileName }`）；
  - `systemBridge.openRemoteInApp` + Rust `open_remote_in_app`（按上游规则构造 VS Code / Insiders / Cursor / Zed 远程 URL 并通过系统协议处理器打开）。
- 上游渲染层重构（设置对话框拆分 `panels/*`、Composer 工具栏提取 `ComposerToolbar.vue`）后，本 Fork 的「帮我审批」「关闭上游遥测」增强已移植到 `AgentPanel.vue`、`GeneralPanel.vue`、`LabPanel.vue` 与 `ComposerToolbar.vue`。
- 上游将 REST 协议 schema 迁入 `@moonshot-ai/agent-core-v2/protocol`：`kap-server` 转为 re-export，`auto_review` 字段与 WSL schema 继续在协议层保留；上游把桌面遥测接入引擎抽象后，遥测热关闭逻辑移植到 `apps/desktop/src/engine/telemetry.ts`。
- 新增 `tools/package-release.mjs`（`winrs.mjs package` / `package:bundle`）：只下载一次 Node.js（`dist/.cache/node/` 缓存）并把 `node.exe` 直接放进 ZIP 根目录；`server.rs` 优先使用 EXE 同目录的 `node.exe`，用户解压即用。
- 契约与测试基线更新：`kap-server/test/apiSurface.test.ts` digest `90765518…`、`app-boundaries.json`、`engine-deep-imports.json`、KAP 操作账本新增 `GET /api/v1/hosts:wsl-distros`（`K193`）。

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
- `autoReviewGate.ts`、`review.ts`、`reviewService.ts`、`sessionReviewService.ts`：复核请求按配置解析模型；会话级复核复用同一继承逻辑，并允许单独指定审批模型。Fork 将复核结果收敛为「允许则执行，其余情况一律直接拒绝」：需要人工判断（`escalate`）、复核失败、超时或服务不可用时不再弹出审批卡片，而是把原因返回给主智能体，并提示它尝试其他方案，或先做完其余可执行任务，最后再向用户请求授权（`test/agent/toolApproval/toolPermissions.test.ts` 同步覆盖）。
- `test/features/autoReview/autoReview.test.ts`：覆盖继承与显式模型两条路径。
- 关联：`packages/agent-core-v2/src/kap/protocol/rest-config.ts`（1.8.1 起协议 schema 迁入上游包，Fork 在此保留 `auto_review` 字段，`packages/kap-server/src/protocol/rest-config.ts` 仅做 re-export）、`src/routes/config.ts` 让 `auto_review` 可通过 REST 读取与局部合并更新。

### 2. `kap-server`：WSL 主机桥与遥测热关闭

- **WSL 主机桥**：`src/services/hosts/wslDistros.ts`（新增）、`src/services/hosts/sshKapBridge.ts`（保留 WSL 传输并合并上游 `sshMultiplexArgs` / `withOutdatedVersion`）、`src/routes/hosts.ts`、`src/protocol/rest-hosts.ts`（re-export 上游 schema 并追加 WSL schema）提供 `wsl://` 目标解析、`wsl --list --verbose` 发行版枚举（兼容 UTF-16LE）、`wsl.exe` 传输以及 WSL 内 `kimi` 可执行文件自动发现；`test/wslHosts.test.ts`（新增）覆盖解析与失败分类。
- **遥测热关闭**：`src/services/telemetry.ts` 增加 `KIMI_WINRS_INITIAL_DISABLE_TELEMETRY` 初始标记与配置订阅，运行中关闭 `telemetry` 即可立即解绑 CloudAppender、停止周期上报；`test/telemetry.test.ts` 覆盖热关闭路径。

### 3. 桌面渲染层：设置 / Composer / 主机 / WS 镜像

- 设置（1.8.1 拆分面板，1.9.0 迁至 `SettingsSection` / `SettingsRow`）：`features/settings/panels/AgentPanel.vue` 提供「帮我审批」开关与审批模型选择（`inherit` 或指定模型）；`GeneralPanel.vue` 提供「关闭上游遥测」即时开关；`LabPanel.vue` 让实验性 `auto_review` 与 `autoReview.enabled` 配置联动；`components/settings/SettingsDialog.vue` 仅负责向面板传递 `configSaving` 与 `updateConfig`。
- `features/composer/ComposerToolbar.vue`（1.8.1 起从 `Composer.vue` 提取）：权限选择器新增 `approve-for-me` 选项，选择时切换到 `yolo` 并启用 `autoReview`，切换离开时同步关闭。
- `features/settings/HostsPanel.vue`：新增「连接 WSL」页签，自动加载并列出本机 WSL 发行版，一键写入 `wsl://<distro>`。
- `client/stores/config.ts`、`client/stores/hosts.ts`、`client/testing/fakeKimiWebApi.ts`：`autoReview` 配置与 WSL 列表 / 主机路由的渲染层状态与测试替身。
- `core/api/daemon/client.ts`、`mappers.ts`、`ws.ts`、`hostRouting.ts`、`types.ts`：`autoReview`、WSL 主机与 `wsl://` 路由的协议映射及 WS 镜像。
- `i18n/locales/{en,zh}/settings.ts`、`i18n/locales/{en,zh}/status.ts`：新增文案。
- `engine/telemetry.ts`、`main/diagnostics/telemetry.ts`、`lib/track.ts`：1.8.1 起桌面遥测由引擎抽象承载，热关闭逻辑在 `engine/telemetry.ts` 中解绑 appender 并丢弃后续事件；渲染层继续响应 `setTelemetryDisabled()`。
- `tests/renderer/core/mappers.test.ts`、`tests/renderer/features/composerToolbar.test.ts`：对应契约测试。

### 4. CLI：`--approve-for-me`

- `apps/kimi-code/src/cli/options.ts`、`commands.ts`、`main.ts`：新增 `--approve-for-me`，以「帮我审批」模式启动（底层为 `yolo` + `autoReview`），审批模型默认继承当前会话模型；与 `--auto` 同时使用时以 `--auto` 为准，`-p` 非交互模式不会隐式提升权限。
- `tests/e2e/feature-map/features/cli.json`：特性映射同步登记。

### 5. 内置 `winrs-theme-pack` 主题技能与额外技能目录环境变量

- `packages/agent-core-v2/src/features/skill/catalog/configSection.ts`：新增 `KIMI_CODE_EXTRA_SKILL_DIRS`（按平台 `path.delimiter` 分隔）与 `resolveExtraSkillDirs()`，把环境变量提供的目录合并进 `extraSkillDirs`（去重，不覆盖用户配置）。
- `packages/agent-core-v2/src/features/skill/catalog/projectSkills.ts`、`src/features/skill/project/extraFileSkillSource.ts`：统一通过 `resolveExtraSkillDirs()` 读取额外技能目录，确保技能列表与活跃会话都能发现随包技能。
- `apps/desktop-win-rs/sidecar/kap-host.ts`：启动时在 Sidecar 同级 `skills/winrs-theme-pack/SKILL.md`、上级 `skills/` 或开发态仓库 `.agents/skills/` 中解析内置技能根，并写入 `KIMI_CODE_EXTRA_SKILL_DIRS` 传给 `startServer`。
- `apps/desktop-win-rs/tools/package-release.mjs`：便携 ZIP 内置 `skills/winrs-theme-pack/`（含 `references/`），并校验 `SKILL.md` 与 `validate-pack.mjs` 存在；技能以真实磁盘目录呈现，因此模型可直接按 `${KIMI_SKILL_DIR}/references/validate-pack.mjs` 执行校验脚本。

### 6. 子智能体管理（用户级自定义 Agent 配置）

- `packages/agent-core-v2/src/project/projectAgentProfileLoader/internal/`（`types.ts`、`agentFile.ts`、`agentProfileFromFile.ts`）：Agent 文件 Frontmatter 新增可选字段 `color`、`model`、`effort`、`injectAgentsMd`、`enabled`；`enabled: false` 的文件在 `profilesFromDiscovery` 中被跳过，`injectAgentsMd: false` 时 `agentsMdContextReminder` / `agentsMdReminderService` 跳过该 Agent 的 `AGENTS.md` 注入。
- `src/features/subagent/session/subagentService.ts`、`configSection.ts`：`planSpawn` 优先使用 Agent 文件里固定的 `model` / `effort`（`SubagentModelSource` 增加 `'profile'`），未设置时沿用 `[secondary_model]` 模型池或继承调用方模型。
- `src/app/agentProfileManagement/`（新增）与 `src/app/composition/modules/profile.ts`：`IUserAgentProfileManagementService` 提供用户级 Agent 文件的列表、读取、创建、更新、删除与刷新（保存后重载已加载工作区的用户档案）。
- `src/kap/protocol/rest-agent-profile.ts` 与 `src/kap/protocol/error-codes.ts`：新增 `GET /api/v1/agent-profiles`、`POST /api/v1/agent-profiles`、`GET/PUT/DELETE /api/v1/agent-profiles/{name}`、`POST /api/v1/agent-profiles:refresh` 及 `AGENT_PROFILE_NOT_FOUND` / `AGENT_PROFILE_ALREADY_EXISTS` / `AGENT_PROFILE_STALE` 错误码。
- `packages/kap-server/src/routes/agentProfiles.ts`（新增，注册于 `registerApiV1Routes.ts`）与 `packages/kap-server/test/agentProfiles.test.ts`：REST 路由与接口测试；KAP 契约由 `pnpm qa:refresh schema` 更新。
- 桌面渲染层：`features/subagents/SubagentsView.vue`、`features/subagents/useAgentProfiles.ts`（新增），`client/composables/useSubagentsNavigation.ts`、`core/lib/sessionRoute.ts`（`/subagents` 主视图）、`components/Sidebar.vue` 入口、`App.vue` 挂载、`core/api/daemon/client.ts` / `core/api/types.ts` / `core/api/hostRouting.ts` / `client/testing/fakeKimiWebApi.ts`、`i18n/locales/{en,zh}/subagents.ts`。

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

# 7. 生成带内置 node.exe 的便携 ZIP（Node.js 仅首次下载并缓存）
node apps/desktop-win-rs/winrs.mjs package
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

`sync:check` 会提示 `apps/desktop/package.json` 与 `src-tauri/tauri.conf.json` 版本号差异；同步更新 `src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`apps/desktop-win-rs/package.json`、`sidecar/kap-host.ts` 默认版本、`bridge/prismBridge.ts` 默认版本与 `theme/packs/prism-sonata/manifest.json` 即可。
