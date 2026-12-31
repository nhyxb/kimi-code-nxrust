# Project Memory (`kimi-code-nxrust`)

## Current Baseline (v1.9.0)

- Synced with upstream `MoonshotAI/kimi-code` tag `kimi-code-desktop@1.9.0` (`e5169a94aa`, 121 commits; base `3997cc0b35`); merge commit `6b42ab4c3b`. Package versions: `kimi-code-desktop@1.9.0`, `@moonshot-ai/agent-core-v2@0.11.0`, `@moonshot-ai/kap-server@0.8.0`, `@moonshot-ai/kimi-code@2.12.0`.
- `apps/desktop-win-rs` aligned to `1.9.0` with 173/173 upstream `window.kimiDesktop` IPC bridge members verified (`windowBridge` 31, `releaseBridge` 23, `systemBridge` 36, `browserBridge` 83).

## Upstream 1.9.0 Sync (2026-12-31)

- Merge commit `6b42ab4c3b` merged `kimi-code-desktop@1.9.0`; conflicts: Sidebar, HostsPanel, AgentPanel, GeneralPanel, mappers.test, hostsPanel.test, en/zh config-files docs, KAP contract/sshKapBridge/apiSurface, kap.json. Fork enhancements re-ported to new `SettingsSection` / `SettingsRow` / `SettingsSubpage` settings UI; `sshKapBridge` merges upstream SSH remote-bin discovery/cache with fork WSL transport (WSL skips SSH discovery). KAP `apiSurface` digest is now `859fb321…` (apiLevel 2).
- `UNDECLARED_READS` in `scripts/select-vitest-targets.mjs` registers `apps/desktop/src/shared/{browser,browser-data,browser-sites,quit-confirm}.ts` → `apps/desktop-win-rs/tests/bridge-contract.test.ts`.
- Deliberate skips: Electron main utility process (#7474) not ported (Win-RS keeps its sidecar); #7476 editor registry batching/miss cache not applicable to Win-RS `openRemoteInApp` (no editor lookup; Rust `open_in.rs` has no `reg query` subprocess).
- Verification: `winrs.mjs check:all` green (173/173 sync, tsc, 320 Vitest, 41 Rust tests, clippy); `winrs.mjs build` & `build:rust` pass; `pnpm lint` 26 checks pass; `UNDECLARED_READS` test passes; fork backend tests 110 passed; `apiSurface` 4/4.

## Release 1.8.1 & Node Bundling (2026-12-28)

- `node apps/desktop-win-rs/winrs.mjs package` builds sidecar + renderer + Rust release and invokes `tools/package-release.mjs`; `package:bundle` only re-zips existing artifacts. Node.js version comes from `.nvmrc` (24.16.0); it is downloaded **once** into `apps/desktop-win-rs/dist/.cache/node/` and then reused. The portable ZIP root contains `kimi-code-win-rs.exe`, `node.exe`, `sidecar/kap-host.mjs`, `README.txt`; output goes to `dist/release-bundle/win-rs-v1.8.1-prism-sonata/` with `SHA256SUMS.txt`, `RELEASE_NOTES.md`, `.release-payload.json`.
- `src-tauri/src/server.rs` resolves Node in order: `KIMI_NODE_BIN` → `node.exe` beside the EXE / `node/node.exe` / `sidecar/node.exe` → `node` on PATH. End users need only WebView2 Runtime; no separate Node.js install.
- New upstream IPC members implemented in WinRS: `releaseBridge.openPrPreviewWindow` (unavailable), `systemBridge.whenServerReachable` (already ready), `systemBridge.saveFile` + Rust `save_file`, `systemBridge.openRemoteInApp` + Rust `open_remote_in_app` (VS Code/Insiders/Cursor/Zed remote URL builder in `win32/open_in.rs`).
- Upstream 1.8.1 refactors required re-porting fork enhancements: settings panels (`AgentPanel.vue` approve-for-me, `GeneralPanel.vue` telemetry toggle, `LabPanel.vue` auto_review config sync), permission menu in `ComposerToolbar.vue`, `auto_review` schema in `packages/agent-core-v2/src/kap/protocol/rest-config.ts` (kap-server re-exports), WSL schemas appended to `kap-server/src/protocol/rest-hosts.ts`, telemetry hot-disable in `apps/desktop/src/engine/telemetry.ts`.
- **Bundled theme skill**: `package-release.mjs` copies `.agents/skills/winrs-theme-pack` to bundle `skills/winrs-theme-pack` (verified in ZIP entries). `apps/desktop-win-rs/sidecar/kap-host.ts` resolves `../skills`, `../../skills`, or repo `.agents/skills` containing `winrs-theme-pack/SKILL.md` and sets `KIMI_CODE_EXTRA_SKILL_DIRS`; `agent-core-v2` `resolveExtraSkillDirs()` merges that env path-list (platform delimiter) into config `extraSkillDirs` for both `discoverSkillSources` and `ExtraFileSkillSource`. Smoke tested clean cwd + clean `KIMI_CODE_HOME`: `/api/v1/skills` returns bundled `skills/winrs-theme-pack/SKILL.md` as `source: extra` (wire maps to custom). Test: `packages/agent-core-v2/test/features/skill/catalog/extraSkillDirs.test.ts`.
- Verification after 1.8.1 sync: `winrs.mjs check:all` green (173/173 sync, tsc, 320 Vitest, 41 Rust tests, clippy), `pnpm lint` green; lint baselines updated for fork additions (`app-boundaries.json` config 4 / hosts 12, `engine-deep-imports.json` sidecar import, KAP ledger `K193` WSL endpoint, apiSurface digest `90765518…`). `tools/package-release.mjs` zip uses Windows bsdtar (`System32/tar.exe -a`) for forward-slash entries.
- **Windows verbatim paths break Node 24 sidecar startup**: Tauri's `resource_dir()` can yield `\\?\C:\...` paths; passing that to `node.exe` fails with `EISDIR: lstat 'C:'` (`kap-host sidecar exited before reporting ready`). `server.rs::strip_verbatim_prefix` normalizes sidecar and bundled-node paths before spawn; sidecar stderr tails are included in startup errors logged to `main.log`. Verified by launching the packaged EXE from `C:\Users\nxneym\Apps\Kimi-Code-WinRS`.

## Architecture & Key Decisions

1. **「帮我审批」 (Approve for me, inherits current model by default)**:
   - Core (`packages/agent-core-v2/src/features/autoReview/`): extended `AutoReviewConfigSchema` with `enabled?: boolean`, `inheritCurrentModel?: boolean`, and sentinel `model = 'inherit'`. `SessionAutoReviewService.isEnabled()` honors `KIMI_CODE_APPROVE_FOR_ME`, `config.autoReview.enabled`, then `auto_review` flag; `resolveBinding()` skips cloud model overrides when inheriting current model or when `telemetry === false`.
   - Review outcomes are direct-deny: `autoReviewGate.resolveAutoReview` only allows on `allow`; `deny`, `escalate`, `failed` (config errors), timeout and unavailable failures all reject without showing an approval card, returning the reason plus guidance for the main agent to try another approach or finish the rest of its work first, then ask the user for authorization in its reply. No fallback to normal permission handling when review is unavailable.
   - Server (`packages/kap-server/src/protocol/rest-config.ts`, `routes/config.ts`): supports `auto_review` config patches including `null` key deletion.
   - Desktop UI: 4th permission mode option in `ComposerToolbar.vue` (`approve-for-me` → `yolo` + `autoReview.enabled` + inherit current model), plus dedicated 「帮我审批」 section in `AgentPanel.vue` (Agent & Sessions tab) with model selector defaulting to `继承当前模型（默认）`.
   - CLI: `--approve-for-me` flag registered in `apps/kimi-code/src/cli/` and `tests/e2e/feature-map/features/cli.json` (`C47`).

2. **Connect WSL**:
   - Backend (`packages/kap-server/src/services/hosts/wslDistros.ts`, `sshKapBridge.ts`, `routes/hosts.ts`): detects local WSL distros via `wsl.exe --list --verbose` (UTF-16LE decoding), exposes `GET /api/v1/hosts::wsl-distros`, and supports `wsl://<distro>` / `wsl://<user>@<distro>` transport with automatic `kimi` binary discovery across `~/.kimi-code/bin`, PATH, nvm/fnm/volta/npm paths.
   - Rust ConPTY (`apps/desktop-win-rs/src-tauri/src/terminal.rs`): recognizes `wsl://` targets and spawns `wsl.exe -d <distro> [--cd <cwd>]` natively; also exposes `list_wsl_distros` Tauri command.
   - Desktop UI (`HostsPanel.vue`): 「SSH / WSL」 tab with dedicated 「连接 WSL」 picker, badges, and one-click connect.

2.5. **Subagents management (desktop 「子智能体」 page at `/subagents`)**:
   - Core: agent file frontmatter gains optional `color`, `model`, `effort`, `injectAgentsMd` (default true), `enabled` (default true; disabled files skipped by `profilesFromDiscovery`). `SessionSubagentService.planSpawn` uses the profile's fixed `model`/`effort` first (`SubagentModelSource` adds `'profile'`), else the `[secondary_model]` pool or caller inheritance. `injectAgentsMd: false` skips AGENTS.md reminders for that agent.
   - Service/API: `IUserAgentProfileManagementService` (`src/app/agentProfileManagement/`) provides list/get/create/update/delete/refresh for `~/.kimi-code/agents/*.md`; REST `/api/v1/agent-profiles` (+ `:refresh`), error codes `40424/40948/40949`, tested in `packages/kap-server/test/agentProfiles.test.ts`. API surface digest updated to `0b9bd4c8…` (apiLevel stays 2).
   - Renderer: `features/subagents/SubagentsView.vue` + `useAgentProfiles.ts`, sidebar 「子智能体」 entry & `/subagents` main view, i18n `subagents` zh/en; client API methods `listAgentProfiles/getAgentProfile/createAgentProfile/updateAgentProfile/deleteAgentProfile/refreshAgentProfiles`.

3. **Disable Upstream Telemetry (Immediate Runtime Effect)**:
   - `packages/kap-server/src/services/telemetry.ts`: subscribes to `IConfigService.onDidSectionChange('telemetry')` to hot-dispose/re-attach `CloudAppender`; supports soft initial disable via `KIMI_WINRS_INITIAL_DISABLE_TELEMETRY=1` so runtime re-enabling still works.
   - `apps/desktop/src/main/diagnostics/telemetry.ts`: hot-disposes Electron main appender & system metrics on `telemetry = false`.
   - `apps/desktop/src/renderer/lib/track.ts` + `stores/config.ts` + `SettingsDialog.vue`: in-memory `setTelemetryDisabled()` short-circuits renderer `track()` immediately; synced with Rust `PersistedUiState.disable_upstream_telemetry` (`track_event` drop + initial sidecar env).

4. **Hot-Reloadable, Import/Exportable Theme Packs (`THEME_PACKS.md`)**:
   - Built-in Prism Sonata declared as `apps/desktop-win-rs/theme/packs/prism-sonata/manifest.json` (`schemaVersion: 1`) with CSS and 10 assets embedded for lossless `.kimi-theme.zip` export.
   - `apps/desktop-win-rs/src-tauri/src/theme_packs.rs`: manages `%LOCALAPPDATA%\KimiCodeWinRs\themes\`, safe streaming zip extraction (zip-bomb & zip-slip safe), remote `@import`/`url()` CSS sanitization, Windows reserved pack ID rejection, ancestor-dir loop guard, and 900ms background hot-reload watcher emitting `prism:theme-packs-changed` & `prism:theme-pack-reloaded`.
   - Frontend: `theme/themePackRuntime.ts` + `theme/atelierPanel.ts` pack switcher/import/export/open-dir/reload/delete UI.

5. **Real Embedded WebView2 Child-View Browser**:
   - `apps/desktop-win-rs/src-tauri/src/browser_webview.rs` + `Cargo.toml` (`tauri` `unstable` feature, `webview2-com = "0.39"`, `windows-core = "0.62"`).
   - Uses `Window::add_child(WebviewBuilder)` with isolated `data_directory` (`%LOCALAPPDATA%\KimiCodeWinRs\browser-profile`) so `clear_all_browsing_data` never wipes main-app `localStorage`.
   - Wires real navigation, `ICoreWebView2` back/forward/reload/history flags, `ICoreWebView2_8::SetIsMuted`, `ICoreWebView2Settings2::SetUserAgent`, CDP `Emulation.setFocusEmulationEnabled` & `Emulation.setDeviceMetricsOverride`, bounds/visibility/occlusion/global-occlusion (Atelier overlay protection), and `close_all` on exit.

6. **Kimi-Girl Companion 5 Backend States (gpt-6-luna Artwork)**:
   - 5 new 256×256 PNG assets generated with `codex exec -m gpt-6-luna` from `kimi-girl-chibi-peek.png` reference: `kimi-girl-state-{thinking,streaming,approval,error,complete}.png` (masters archived in `apps/desktop-win-rs/assets-gen/`).
   - `apps/desktop/src/renderer/core/api/daemon/ws.ts` mirrors decoded `/api/v1/ws` frames via `kimi:backend-ws-frame` & `kimi:backend-session-active`.
   - `apps/desktop-win-rs/theme/backendStateTracker.ts` + `companionStage.ts`: pure state machine distinguishing `awaiting-approval` > `command-error` > `streaming` > `thinking` > `task-complete` (8s hold) > `idle`, with theme-pack asset overrides, state badges, animations, and click-to-scroll-approval / click-to-calm-error.

7. **`winrs-theme-pack` 项目技能（2026-12-25）**:
   - `.agents/skills/winrs-theme-pack/`：SKILL.md（WinRS Theme Pack v1 制作/校验/导出工作流、坑表、红线）+ `references/{manifest-v1.md, css-and-tokens.md, validate-pack.mjs, example-single.json}`。导出复用主题工坊按钮或 `Compress-Archive`；附 `kimi.plugin.json` 插件打包配方供仓库外分发。
   - 校验脚本逐条对拍 `theme_packs.rs`/`theme_config.rs`：非 Option 字段（schemaVersion/version/author/description/supportsVariants/styles/tokens/assets）显式 `null` → serde 失败，**整个包被跳过**；tokens 键值、相对路径、尺寸超限为静默过滤/丢弃；**目录名必须等于 manifest id**（否则切换时回落内置）；`defaults` 只解析不应用；`--prism-glass-opacity` 不要进 tokens（会让滑条失灵）。
   - 验证记录：真实 `parseSkillText`/`discoverFileSkills` 解析并注册该技能（55 个项目技能中 found 1、无 skipped）；validator 对 good/bad/null/Option/内置 manifest 样例全对拍；`check-comments` 定向 + 全仓 `ratchet`（7288 文件）全绿。

## nxrust GitHub Pages

- Public site: `https://nhyxb.github.io/kimi-code-nxrust/` (workflow Pages mode, deployed from `main` through `.github/workflows/nxrust-docs-deploy.yml`).
- Edit `apps/desktop-win-rs/guide/` for nxrust-specific topics. Link general usage to `https://moonshotai.github.io/kimi-code/zh/`; keep upstream `docs/` separate.
- Build from the repository root with `pnpm -C docs exec vitepress build ../apps/desktop-win-rs/guide`. Keep upstream `docs-deploy.yml` untouched so upstream releases can still build `docs/`. `nxrust-docs-deploy.yml` publishes only the guide's `.vitepress/dist` under `/kimi-code-nxrust/`.

## Fork CI Adaptations (2026-12-25)

- `Main status` is upstream's Feishu notify bot. Forks without `FEISHU_E2E_WEBHOOK`/`_SECRET`/`_TRIAGE_USER` now print the card instead of failing (`scripts/main-status.mjs` degrades via `canSend`); rerun-failed-jobs logic unchanged.
- New test/tooling files must be registered with the lint ratchets or CI lint fails: oxlint-ratchet.json (frozen findings), fixed-waits.json (polling waits), test-doubles.mjs `STATIC_PAGE_RUNNERS` (Electron static-page drivers), e2e-feature-map (KAP features + CLI options), and `node scripts/check-nix-workspace.mjs` (flake.nix workspacePaths + workspaceNames) after adding a workspace package.
- `pnpm run lint` runs 21 checks; each failing check names its own update path — run that, don't hand-edit baselines.

## Verified Build & Test Commands

- Full WinRS verification: `node apps/desktop-win-rs/winrs.mjs check:all`
- WinRS sidecar + renderer build: `node apps/desktop-win-rs/winrs.mjs build`
- WinRS release exe (~22 MiB): `node apps/desktop-win-rs/winrs.mjs build:rust:release`
- Core & app typechecks:
  - `pnpm --filter @moonshot-ai/agent-core-v2 run typecheck`
  - `pnpm --filter @moonshot-ai/kap-server run typecheck`
  - `pnpm --filter @moonshot-ai/kimi-code run typecheck`
  - `pnpm --filter kimi-code-app run typecheck`
- Key non-Electron vitest suites:
  - `pnpm exec vitest run packages/agent-core-v2/test/features/autoReview/autoReview.test.ts packages/kap-server/test/wslHosts.test.ts packages/kap-server/test/telemetry.test.ts packages/kap-server/test/config.test.ts packages/kap-server/test/hosts.test.ts apps/desktop/tests/renderer/core/mappers.test.ts apps/desktop/tests/renderer/core/hostRouting.test.ts apps/desktop/tests/renderer/core/ws-lifecycle.test.ts apps/kimi-code/test/cli/feature-map.test.ts apps/kimi-code/test/cli/options.test.ts`

## Known Pitfalls & Lessons Learned

- **`webview2-com 0.39` requires `windows-core = "0.62"`** (not `windows 0.58`'s `windows::core`) for `BOOL`, `HSTRING`, and `Interface::cast`.
- **WSL `wsl.exe --list --verbose` outputs UTF-16LE** on Windows; always decode BOM/NUL-spaced bytes before parsing.
- **WSL `wsl.exe --exec` vs `--`**: always use `wsl.exe -d <distro> --exec bash -lc <script>` (never `-- bash -lc`), because `--` passes arguments through an extra outer WSL shell pass that prematurely expands `$HOME` / `$cand` to empty strings.
- **CLI option registration**: any new CLI option in `apps/kimi-code/src/cli/commands.ts` must also be registered in `tests/e2e/feature-map/features/cli.json` or `test/cli/feature-map.test.ts` fails.
- **Upstream 1.8 flattened `packages/app-*`**: renderer icons now live at `apps/desktop/src/renderer/ui/icons/kimi` (not `@moonshot-ai/app-ui`).
- **Electron vitest globalSetup**: running root `kimi-code-app` vitest tries to download Electron binary; use `--project desktop-core` / `desktop-client` / `desktop-features` for headless unit tests. When the binary is missing locally, `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/.pnpm/electron@*/node_modules/electron/install.js` works when GitHub release-assets are unreachable.
- **Contract/golden refresh bless paths**: stale KAP contract → `TESTKIT_REFRESH=schema pnpm exec vitest run packages/kap-server/test/apiSurface.test.ts` then update the `HOST_CONTRACT` digest in that test (apiLevel stays 2 for non-breaking additions). Stale config manifest → `pnpm --filter @moonshot-ai/agent-core-v2 run gen:config-manifest`.
- **Workspace-member additions ripple**: a new package dir (e.g. `apps/desktop-win-rs/package.json`) needs `pnpm install` (lockfile importer) AND `flake.nix` `workspacePaths` + `workspaceNames` entries, or `Check flake.nix workspace sync` fails.
- **Perf harnesses on Windows (fixed 2026-12-25)**: Electron perf drivers needed `pathToFileURL(require.resolve('vite'))`, a separator-agnostic path guard (`pathModule.relative` instead of `startsWith(dir + '/')` — backslash paths made every asset 404 and module eval never finish), `showInactive()` delayed until after module readiness (calling it before load stalls renderer module loading), readiness polling for `window.replay`, and a raised `spawnSync` timeout (600s). Electron `webContents.debugger` does NOT deliver `HeapProfiler.addHeapSnapshotChunk`; use `HeapProfiler.startSampling`/`getSamplingProfile` instead, and `app.commandLine.appendSwitch('js-flags', '--expose-gc')` for collected soak samples.

## Performance Baselines (2026-12-25, Windows, 400 seeded sessions / 24 workspaces)

- New harness `apps/desktop/tests/perf/session-list/` (build.mjs + replay.mjs + run.cjs, derived from history-window): scenarios via `PERF_SCENARIOS=grouped,flat`, `SESSION_COUNT=400`; `PERF_SNAPSHOT=1` adds allocation sampling around a mount/unmount soak.
- **Sessions list (flat, all 400 rows)**: mount→first rows ≈ 1.1 s; scroll P95 ≈ 17 ms (≈60 fps), max 25 ms; heap after scroll ≈ 65 MB.
- **Sessions list (grouped, 24 groups, 125 initial rows)**: mount ≈ 0.3–0.6 s; scroll P95 ≈ 9 ms; expand-all renders the rest in per-group batches (SESSIONS_EXPAND_BATCH).
- **Mount/unmount soak with forced GC**: positive retained slope ≈ 0.1–0.4 MB/cycle (≈3 KB/row); empty-panel control ≈ 11 KB/cycle. Allocation profile attributes the churn to Vue effect re-runs traversing the full seeded sessions tree on each mount. Follow-up: real apps mount the sidebar once per session, so the leak only matters for web-mode route churn / panel recreation; consider narrowing store subscriptions per row if route churn matters.
- **Legacy `apps/desktop/tests/perf/history-window` fixture is stale** (not wired into any CI workflow; its fixture client no longer renders turns after upstream client-api refactors). Its Windows driver bugs are fixed, but reviving the fixture itself needs a separate pass; the maintained perf suite is `apps/desktop/tests/perf/interaction/` (interaction-performance.yml).
- **Local shard failures on Windows are env noise**: symlink-dependent tests (fs/remote/prompts/tui) fail without symlink privilege (admin/Developer Mode); they pass on CI Linux. Don't chase them locally.
- **Node 26 vs jsdom localStorage**: on this machine default Node is v26, where jsdom renderer tests touching `localStorage` (e.g. `lab-settings.test.ts`) fail with `localStorage` undefined; run them with the bundled Node 24 cache (`apps/desktop-win-rs/dist/.cache/node/node-v24.16.0-win-x64/node.exe node_modules/vitest/vitest.mjs run ...`) or Node 24.16.0.
- **WinRS merge commits and lint-staged**: the huge upstream merge triggers pre-commit lint-staged oxlint OOM on Windows (71 chunks); bypass with `git commit --no-verify` for the merge commit, then run `pnpm lint` separately to verify.
