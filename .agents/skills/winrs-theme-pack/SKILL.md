---
name: winrs-theme-pack
description: 为 Kimi Code WinRS 桌面端制作、修改、导出 Theme Pack v1 主题包（manifest.json + tokens + CSS + 图片槽位），放入 %LOCALAPPDATA%\KimiCodeWinRs\themes 热加载预览，再从主题工坊导出 .kimi-theme.zip 分享。
whenToUse: 当用户想给 WinRS 桌面端换肤、改主题包配色或贴图、从内置 Prism Sonata 派生新主题，或要把主题包导出分享时
---

# WinRS 主题包制作（winrs-theme-pack）

帮用户为 Kimi Code WinRS 桌面端创建、修改、校验、导出 Theme Pack v1 主题包。导出功能已内置于主题工坊，本技能负责把包正确做出来。

## 先分辨两套主题系统

| 系统 | 位置 | 用途 |
| --- | --- | --- |
| CLI TUI 主题 | `~/.kimi-code/themes/*.json`，`/theme` 选择 | 终端配色，用官方 `custom-theme` 技能 |
| **WinRS 主题包（本技能）** | `%LOCALAPPDATA%\KimiCodeWinRs\themes\<id>\`，主题工坊管理 | 桌面端外观：CSS、设计令牌、Kimi 娘贴图、DWM 窗口边框 |

用户提到「桌面端 / WinRS / 主题工坊 / Alt+Shift+T / Kimi 娘 / .kimi-theme.zip / 主题包」→ 本技能；提到「终端配色 / /theme」→ 转 custom-theme。两者互不影响。

## 事实速览（加载链路）

- 主题目录固定为 `%LOCALAPPDATA%\KimiCodeWinRs\themes\`（`dirs::data_local_dir()`，无环境变量覆盖），子目录名**必须等于** manifest 的 `id`，否则切换时加载不到。
- 每 900ms 轮询目录指纹（所有文件的路径+大小+mtime）：列表自动刷新；**激活包**内容变化时热重载并提示「检测到变更，已热重载主题包」。
- manifest 反序列化或校验失败的包会被**静默跳过**：从列表消失；若它是激活包，则静默回落内置 prism-sonata 外观。所以「包不见了 / 切过去没变化」的第一步永远是跑校验脚本。
- 导出（工坊「导出当前包」→ `<id>.kimi-theme.zip`）打包的是包目录内的**全部文件**，包括 manifest 未引用的文件。保持目录干净。
- `manifest.defaults` 会被解析但**当前版本不会应用**（切换包不改变乐章模式、DWM 材质等用户偏好）；值写错却会让整个 manifest 失效。可安全省略。

## 工作流

1. **先问清需求**，缺一项就问，不要猜：
   - 明暗方向：夜曲（深色）、月光（浅色）、双乐章都要？
   - 改什么：只改配色（manifest `tokens` 就够）/ 加结构装饰（CSS）/ 换贴图（`assets`）？
   - `id`（英文小写短横线）与显示名。
2. **定位主题目录**。Git Bash：`"$LOCALAPPDATA/KimiCodeWinRs/themes"`；PowerShell：`$env:LOCALAPPDATA\KimiCodeWinRs\themes`。
3. **选起步方式**：
   - **单文件轻量包**（只改配色/加少量 CSS）：以 [references/example-single.json](references/example-single.json) 为模板，保存为 `<id>.json`，工坊「导入主题包」选择它（导入后自动展开为 `themes\<id>\manifest.json`）。
   - **完整目录包**：`mkdir themes/<id>` 后写 `manifest.json`（全字段见 [references/manifest-v1.md](references/manifest-v1.md)）。CSS 写法见 [references/css-and-tokens.md](references/css-and-tokens.md)。
   - **魔改内置 Prism Sonata**：在 kimi-code-nxrust 仓库内，源文件在 `apps/desktop-win-rs/theme/`（manifest 在 `packs/prism-sonata/manifest.json`，CSS 是 `prism-sonata.css`，10 张图在 `assets/`），按导出结构组装后改 `id`/`name`；仓库外让用户在工坊点「导出当前包」得到 `prism-sonata.kimi-theme.zip` 再解压魔改。
4. **写文件**（Write/Edit）。CSS 与设计令牌规则先读 [references/css-and-tokens.md](references/css-and-tokens.md)。
5. **校验**（每次交付前必跑，修复全部 ERROR）：

   ```bash
   node "${KIMI_SKILL_DIR}/references/validate-pack.mjs" "<包目录>"
   ```

6. **预览**：让用户按 `Alt+Shift+T` 打开主题工坊——新包应出现在列表（没有 → 回到第 5 步）；选中它，之后每次保存约 1 秒内热重载，工坊会弹提示。改的是非激活包时只刷新列表，选中后才生效。
7. **导出分享**：工坊「导出当前包」保存 `<id>.kimi-theme.zip`；或命令行打包：

   ```powershell
   Compress-Archive -Path "$env:LOCALAPPDATA\KimiCodeWinRs\themes\<id>\*" -DestinationPath .\<id>.kimi-theme.zip
   ```

   对方在工坊「导入主题包」一键装。**导入会原子替换同 ID 的旧包**，提醒用户先导出备份。

## 常见坑速查

| 症状 | 原因 | 处置 |
| --- | --- | --- |
| 包不出现在工坊列表 | manifest JSON 语法错 / `id` 不合法 / `name` 空或超 80 字节 / `schemaVersion` ≠ 1 / `defaults`、`dwmBorder` 等字段类型或枚举值写错（任何一处反序列化失败都会让整个包被跳过） | 跑校验脚本，按输出修 |
| 切到包后外观没变 | 目录名 ≠ `id`；或激活包 manifest 坏了，静默回落内置 | 目录名改成 `id`；跑校验 |
| tokens 写了不生效 | 键不以 `--` 开头/含 `.` 等非法字符/超 96 字节，或值含 `;` `{` `}` 换行/超 512 字节 → 被静默过滤 | 对照 manifest-v1.md 的键值规则 |
| CSS 不生效 | 文件超 1 MiB 被静默丢弃；选择器特异性不够（内置 prism-sonata.css 仍在底层） | 拆分文件；用 `html[data-prism-theme=…]` 前缀匹配内置写法 |
| 图片不生效 | 引用的文件不存在/超 6 MB/扩展名不在 png·jpg·jpeg·webp·gif·svg 白名单 → 槽位被静默丢弃 | 检查 manifest.assets 路径与文件 |
| 玻璃不透明度滑条失灵 | tokens 里定义了 `--prism-glass-opacity` | 删掉，它是运行时由用户设置控制的 |
| 热重载没反应 | 改的不是当前激活包；或等得不够（~1 秒） | 在工坊选中该包再改；点「重载」 |

## 红线约束

- 不删除、不覆写用户已有的其他包目录；`id` 避开 `prism-sonata`（除非用户明确要覆写内置，覆写可随时删除目录还原）。
- CSS 里禁止 `@import` 和远程 `url()`（http/https/`//`/javascript:/file: 加载时被剔除或替换为 `none`）。
- CSS 里不写相对路径 `url(./assets/…)`——包 CSS 以 `<style>` 注入应用文档，相对 URL 按应用页面解析，不按包目录；图片要么走 manifest `assets` 槽位（welcome/emblem 经 `var(--prism-welcome-image-override)` / `var(--prism-emblem-image-override)` 暴露），要么内嵌 `data:` URL。
- 尺寸红线：`id` ≤ 64 字符、`name` ≤ 80 字节（UTF-8，中文每字 3 字节）、单个 CSS 与 `inlineCss` ≤ 1 MiB、单图 ≤ 6 MB、包内文件 ≤ 128 个、解压总量 ≤ 32 MB（超出会在导入或加载时被拒/被丢）。
- 动画类改动建议加 `@media (prefers-reduced-motion: reduce)` 降级，与内置主题一致。

## 分发为插件（可选）

自 `v1.8.1` 起，WinRS 便携包已内置本技能（`skills\winrs-theme-pack\`），Sidecar 会自动发现，无需手动复制。若要让其他机器的 Kimi Code CLI 用户也能用本技能，把目录打包成插件：

```text
kimi-winrs-themes/
  kimi.plugin.json
  skills/
    winrs-theme-pack/   ← 整目录复制本技能（SKILL.md + references）
```

```json
{
  "name": "kimi-winrs-themes",
  "version": "1.0.0",
  "description": "WinRS Theme Pack v1 主题包制作向导",
  "skills": ["./skills"]
}
```

`/plugins install <目录或仓库 URL>` 安装，之后以 `/skill:kimi-winrs-themes:winrs-theme-pack` 调用。插件安装时会整树拷贝到托管目录，`references/` 里的校验脚本与示例会随之可用。

## 参考

- [references/manifest-v1.md](references/manifest-v1.md) — manifest.json v1 全字段、类型、枚举值、静默过滤与致命错误清单
- [references/css-and-tokens.md](references/css-and-tokens.md) — CSS 注入模型、选择器骨架、设计令牌全表、资产槽位用法
- [references/validate-pack.mjs](references/validate-pack.mjs) — 零依赖校验脚本
- [references/example-single.json](references/example-single.json) — 可直接导入的单文件主题包示例
- 官方规范：仓库内 `apps/desktop-win-rs/THEME_PACKS.md`
