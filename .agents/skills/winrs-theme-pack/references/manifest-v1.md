# Theme Pack v1 manifest 规范（对照 `apps/desktop-win-rs/src-tauri/src/theme_packs.rs` / `theme_config.rs`）

主题包 = 一个目录：`%LOCALAPPDATA%\KimiCodeWinRs\themes\<id>\manifest.json`（+ 可选 CSS、图片）。目录名**必须等于** `id`：列表扫描读每个子目录的 manifest，但切换包时按 `themes/<id>` 定位——目录名不一致则切过去加载不到，外观回落内置。

## 完整示例

```json
{
  "schemaVersion": 1,
  "id": "midnight-sakura",
  "name": "Midnight Sakura · 午夜樱吹雪",
  "author": "Your Name",
  "version": "1.0.0",
  "description": "柔和樱粉高光与深海夜幕配色主题包",
  "supportsVariants": ["nocturne", "moonlight"],
  "dwmBorder": { "dark": [210, 128, 176], "light": [232, 168, 200] },
  "styles": { "common": "styles/common.css", "nocturne": "styles/nocturne.css", "moonlight": "styles/moonlight.css" },
  "inlineCss": "",
  "tokens": {
    "dark": { "--color-accent": "#f39cc3", "--color-accent-soft": "rgba(243, 156, 195, 0.14)" },
    "light": { "--color-accent": "#c84b84" }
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

单文件轻量包（工坊「导入主题包」选 `.json`）：只保留 `schemaVersion`/`id`/`name`/`dwmBorder`/`tokens`/`inlineCss` 等内嵌字段；`styles`/`assets` 引用的文件在单文件导入时不会带上，写无效。

## 字段与判定后果

后端行为只有两种：**致命**（manifest 反序列化失败 → 整个包被跳过，列表消失，激活时回落内置）与**静默过滤**（字段或单个条目被丢弃，其余照常）。下表逐字段标注。

| 字段 | 类型 | 规则 | 后果 |
| --- | --- | --- | --- |
| `schemaVersion` | 整数，缺省 `1` | 必须为 `1` | 其他值 → **致命** |
| `id` | string | 规则见下「id 规则」 | 不合法 → **致命** |
| `name` | string | trim 后 1–80 **字节**（UTF-8；中文每字 3 字节） | 空/超长 → **致命** |
| `version` | string | 缺省 `"1.0.0"`；空白自动回退缺省 | 非字符串 → **致命** |
| `author` / `description` | string | 仅展示 | 非字符串 → **致命** |
| `supportsVariants` | string[] | 纯元数据，加载器不使用 | — |
| `dwmBorder` | 对象 | `dark`/`light` 可选，各为 **恰好 3 个 0–255 整数** 的数组；Win11 DWM 窗口边框色 | 长度/范围/类型错 → **致命** |
| `styles` | 对象 | 仅认 `common`/`nocturne`/`moonlight` 三个键，值为相对路径 CSS 文件；三个文件**总是全部拼接注入**，按 common → nocturne → moonlight → inlineCss 顺序 | 值非字符串 → **致命**；路径含 `..`、盘符、绝对路径 → 该文件**静默丢弃**；文件 > 1 MiB → **静默丢弃** |
| `inlineCss` | string | 内嵌 CSS，追加在所有 styles 之后 | 非字符串 → **致命**；> 1 MiB → **静默丢弃** |
| `tokens` | 对象 | `dark`/`light` 两张映射；键必须 `--` 开头、总长 ≤ 96 字节、`--` 后仅 `[A-Za-z0-9_-]`；值 ≤ 512 字节且不含 `;` `{` `}` 换行 | 键值非法 → 该条目**静默过滤**；值非字符串 → **致命** |
| `assets` | 对象 | 仅认下表 10 个槽位，值为相对路径图片 | 槽位未知 → **静默忽略**；值非字符串 → **致命**；路径非法/文件缺失/超 6 MB/扩展名不在 png·jpg·jpeg·webp·gif·svg → 该槽位**静默丢弃**；全部槽位图片合计 ≤ 16 MB，超出的槽位按槽位名排序依次丢弃 |
| `defaults` | 对象 | 见下「defaults」 | 键值类型或枚举错 → **致命** |
| 其他未知顶层字段 | — | serde 忽略 | 无 |

「显式 `null`」的语义：`dwmBorder`、`inlineCss`、`defaults` 是 Option 字段，写 `null` 合法（等同缺省）；`schemaVersion`、`version`、`author`、`description`、`supportsVariants`、`styles`、`tokens`、`assets` 是带默认值的非 Option 字段，**只有缺省才用默认值，显式 `null` 会让反序列化直接失败**（整个包被跳过）。

## id 规则（`sanitize_pack_id`）

trim 后转小写，须满足全部条件：1–64 字符；首字符为字母或数字；只含 `a-z 0-9 - _ .`；不以 `.` 结尾；不含 `..`；第一个 `.` 之前的段不得是 Windows 保留名（`con` `prn` `aux` `nul` `com1`–`com9` `lpt1`–`lpt9`）。例：`My-Theme_1` 合法（自动转 `my-theme_1`），`trailing.`、`a..b`、`NUL.theme`、`2026` 开头以外的符号均不合法。

## 相对路径规则（styles / assets 共用）

trim、`\` 转 `/` 后：不得为空、不得以 `/` 开头、不得含 `:`（盘符），路径分量只允许普通段（`.` 段被跳过），任何 `..` 直接判非法。防 zip-slip / 路径穿越。

## defaults

会被解析并透传到前端，**但当前版本不会在切换或导入时应用**——乐章模式、DWM 材质、玻璃不透明度等仍由用户在工坊的设置主导。可安全省略。若要写，值必须严格合法，否则整个 manifest 反序列化失败：

| 键 | 合法值 |
| --- | --- |
| `variant` | `auto` `nocturne` `moonlight` `classic` |
| `backdrop` | `mica` `mica-alt` `acrylic` `solid` |
| `ambientIntensity` | `off` `subtle` `vivid` |
| `companionMode` | `full` `welcome-only` `off` |
| `prismRefraction` / `pianoRhythm` / `sonataAudio` | 布尔 |
| `glassOpacity` | 数值（应用时被夹到 0.55–1.0） |
| `activePackId` | string |

未知键会被忽略（不致命）。**不要**在 `defaults.glassOpacity` 之外把 `--prism-glass-opacity` 写进 tokens——它由运行时按用户滑条设置，写进 tokens 会让滑条失灵。

## 资产槽位与内置基准尺寸

| 槽位（manifest 键） | 用途 | 内置 Prism Sonata 尺寸 |
| --- | --- | --- |
| `avatar` | 主题工坊头像、窗口触发头像（companionMode 非 off 时） | 192×192 |
| `badge` | companionMode 为 off 时的窗口徽标 | 96×96 |
| `welcome` | 空状态迎宾立绘，经 `--prism-welcome-image-override` 暴露给 CSS | 512×512 |
| `emblem` | 空状态徽章（companion off），经 `--prism-emblem-image-override` 暴露 | 512×512 |
| `companionIdle` / `companionThinking` / `companionStreaming` / `companionApproval` / `companionError` / `companionComplete` | 右下角 Kimi 娘五态贴图（空闲/思考/流式/待审批/出错/完成） | 256×256 |

任何槽位都可省略——省略后该位置回退内置图。只改配色时完全不需要 assets。

## 尺寸与数量上限汇总

| 限制 | 值 | 触发场景 |
| --- | --- | --- |
| 包内文件数 | ≤ 128（目录导入连子目录一起计数；zip 导入只计文件） | 导入时拒绝 |
| 解压/拷贝总量 | ≤ 32 MB | 导入时拒绝 |
| 单个文件/zip 条目 | ≤ 6 MB | 导入时拒绝；图片槽位超限则该槽位静默丢弃 |
| 单个 CSS 文件、`inlineCss` | ≤ 1 MiB | 超限该文件静默丢弃 |
| 槽位图片总量 | ≤ 16 MB | 超出槽位静默丢弃 |
| token 键 / 值 | ≤ 96 / 512 字节 | 超限静默过滤 |

## 导入与导出行为

- **导入**接受 `.kimi-theme.zip`、`.zip`、含 `manifest.json` 的目录、单文件 `.json`（顶层 `manifest.json` 选中时按其父目录导入）。zip 必须含 `manifest.json`（允许唯一一层前缀目录）；条目路径同样受相对路径规则约束。
- 导入在临时目录 `.import-<id>-<时间戳>` 校验通过后**原子替换** `themes/<id>`：同 ID 旧包会被替换，先让用户导出备份。
- `id` 为 `prism-sonata` 的用户包会成为「覆写」：遮蔽内置版本；删除该目录即还原内置（内置 CSS 编译在应用里，覆写是叠加而非移除）。
- **导出**（工坊「导出当前包」）打包包目录内全部文件为 `<id>.kimi-theme.zip`——manifest 未引用的杂项也会被带上，保持目录干净。

## CSS 与 tokens 的注入语义

- 后台 900ms 轮询目录指纹（所有文件的路径+大小+mtime）：列表自动刷新；**激活包**变化才推送热重载。工坊「重载」按钮随时手动重载。
- manifest 坏掉的激活包会让 `load_bundle` 静默回落内置 bundle——外观「变回默认」基本等于 manifest 出错。
- 注入顺序与优先级、选择器骨架、设计令牌全表见 [css-and-tokens.md](css-and-tokens.md)。
- CSS 内容在加载时净化：前导的 `@import …;` 整句剔除；`url(...)` 内的 `http://` `https://` `//` `javascript:` `file:` 替换为 `none`；`data:` 与 `#fragment` 保留。
