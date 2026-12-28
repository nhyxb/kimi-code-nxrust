# Kimi Code WinRS 主题包规范与热加载指南 (`THEME_PACKS.md`)

从 `1.8.0` 起，`desktop-win-rs` 将原有的 Prism Sonata 自定义主题抽取为标准化的 **Theme Pack v1** 主题包体系，支持：

- **即改即生效的热加载**：直接编辑主题目录下的 `manifest.json`、CSS 或图片资产，Rust 后台监听线程在 1 秒内感知变更并推送到前端，自动替换样式、CSS 变量、Kimi 娘各状态贴图与 Win11 DWM 窗口边框色，无需重启客户端。
- **一键导入导出**：支持将内置 `prism-sonata` 或任意第三方主题包导出为 `.kimi-theme.zip`，也支持导入 `.kimi-theme.zip`、`.zip`、包含 `manifest.json` 的目录或单文件 `.json` 主题包。
- **内置覆写与无损还原**：导出的 `prism-sonata.kimi-theme.zip` 可重新导入或解压至主题目录直接魔改；删除覆写目录即可一键还原内置版本。

---

## 目录位置

用户主题包默认存放于：

```text
%LOCALAPPDATA%\KimiCodeWinRs\themes\
```

在主题工坊（快捷键 `Alt + Shift + T` 或点击右上角头像）中点击 **「主题目录」** 即可直接在资源管理器中打开该目录。

每个主题包是一个以合法 `id` 命名的子文件夹，例如：

```text
%LOCALAPPDATA%\KimiCodeWinRs\themes\
└── midnight-sakura\
    ├── manifest.json
    ├── styles\
    │   ├── common.css
    │   ├── nocturne.css
    │   └── moonlight.css
    └── assets\
        ├── avatar.png
        ├── welcome.png
        ├── emblem.png
        ├── badge.png
        ├── companion-idle.png
        ├── companion-thinking.png
        ├── companion-streaming.png
        ├── companion-approval.png
        ├── companion-error.png
        └── companion-complete.png
```

---

## `manifest.json` 规范 (`schemaVersion: 1`)

```json
{
  "schemaVersion": 1,
  "id": "midnight-sakura",
  "name": "Midnight Sakura · 午夜樱吹雪",
  "author": "Your Name",
  "version": "1.0.0",
  "description": "柔和樱粉高光与深海夜幕配色主题包",
  "supportsVariants": ["nocturne", "moonlight"],
  "defaults": {
    "variant": "auto",
    "backdrop": "mica",
    "ambientIntensity": "subtle",
    "companionMode": "full",
    "prismRefraction": true,
    "pianoRhythm": true,
    "sonataAudio": false,
    "glassOpacity": 0.86
  },
  "dwmBorder": {
    "dark": [210, 128, 176],
    "light": [232, 168, 200]
  },
  "styles": {
    "common": "styles/common.css",
    "nocturne": "styles/nocturne.css",
    "moonlight": "styles/moonlight.css"
  },
  "inlineCss": "",
  "tokens": {
    "dark": {
      "--color-accent": "#f39cc3",
      "--color-accent-soft": "rgba(243, 156, 195, 0.14)",
      "--color-accent-bd": "rgba(243, 156, 195, 0.38)"
    },
    "light": {
      "--color-accent": "#c84b84"
    }
  },
  "assets": {
    "avatar": "assets/avatar.png",
    "welcome": "assets/welcome.png",
    "emblem": "assets/emblem.png",
    "badge": "assets/badge.png",
    "companionIdle": "assets/companion-idle.png",
    "companionThinking": "assets/companion-thinking.png",
    "companionStreaming": "assets/companion-streaming.png",
    "companionApproval": "assets/companion-approval.png",
    "companionError": "assets/companion-error.png",
    "companionComplete": "assets/companion-complete.png"
  }
}
```

### 字段说明

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `schemaVersion` | `1` | 必填，当前规范版本 |
| `id` | `string` | 必填，1–64 字符，小写字母/数字开头，仅允许 `a-z`、`0-9`、`-`、`_`、`.` |
| `name` | `string` | 必填，显示名称（1–80 字符） |
| `author` / `version` / `description` | `string` | 元数据，用于主题工坊展示 |
| `dwmBorder` | `{ dark?: [r,g,b], light?: [r,g,b] }` | 可选，Win11 DWM 1px 窗口边框着色 |
| `styles` | `{ common?, nocturne?, moonlight? }` | 可选，相对路径 CSS 文件（单文件 ≤ 1 MB） |
| `inlineCss` | `string` | 可选，内联附加 CSS（适合单 `.json` 轻量主题包） |
| `tokens` | `{ dark?: Record<string, string>, light?: Record<string, string> }` | 可选，按明暗模式注入 `:root` 的 CSS 变量（键名必须以 `--` 开头） |
| `assets` | `Record<Slot, relativePath>` | 可选，支持 `png` / `jpg` / `jpeg` / `webp` / `gif` / `svg`，单图 ≤ 6 MB |

---

## 安全限制

为确保导入第三方主题包安全可控，Rust 侧在导入和加载阶段强制执行以下校验：

1. **禁止 Zip-Slip 与路径穿越**：拒绝包含 `..`、绝对路径或驱动器前缀的压缩包条目或资源引用。
2. **体积与文件数上限**：单个压缩包最多 128 个文件、解压总大小 ≤ 32 MB、单张图片 ≤ 6 MB、单个 CSS ≤ 1 MB。
3. **Token 白名单过滤**：仅接受合法 CSS 自定义属性名（`--[A-Za-z0-9_-]+`），过滤含 `;`、`{`、`}` 或换行的非法值。
4. **原子替换安装**：导入时先解包到临时目录校验通过后再原子替换目标目录，避免半成品破坏已有主题。

---

## 快速制作自定义主题包

1. 按 `Alt + Shift + T` 打开主题工坊；
2. 点击 **「导出当前包」** 将内置 `prism-sonata` 导出为 `prism-sonata.kimi-theme.zip`；
3. 解压到 `%LOCALAPPDATA%\KimiCodeWinRs\themes\my-theme\`，修改 `manifest.json` 的 `id` / `name`、CSS 与图片；
4. 保存文件后，主题工坊会自动检测到新主题包并支持实时热重载；
5. 完成后点击 **「导出当前包」** 即可分享给他人一键导入。

也可以用 `winrs-theme-pack` 技能让 AI 代办整个流程（字段规范、CSS 注入顺序、token 全表、校验脚本与常见坑一应俱全）：本仓库内直接输入 `/skill:winrs-theme-pack`；从 `v1.8.1` 起 WinRS 便携包已内置 `skills\winrs-theme-pack\`，Sidecar 会自动发现，无需复制；其他环境可把 `.agents/skills/winrs-theme-pack/` 复制到 `~/.kimi-code/skills/`，或按 `SKILL.md` 末尾的配方打包成插件安装。
