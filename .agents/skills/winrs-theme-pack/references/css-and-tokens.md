# CSS 注入模型、选择器与设计令牌

## 注入顺序与优先级

页面 `<head>` 内从先到后：

1. **应用基础样式表**（编译产物，含 `:root` 388 个基础设计令牌）
2. **内置 `prism-sonata.css`**（编译进应用，提供默认夜曲/月光外观——覆写内置也不会移除它）
3. **当前主题包的 CSS**（`styles.common` → `styles.nocturne` → `styles.moonlight` → `inlineCss` 依次拼接，注入为 `<head>` 末尾的 `<style data-prism-pack-override>`）——文档序靠后，**同特异性即可覆盖**内置规则
4. **manifest `tokens`**（按当前乐章选 `dark`/`light` 映射，写在 `<html>` 的 inline style 上）——对 custom properties 而言永远赢，**改配色首选 tokens**

三份 styles 文件**总是同时注入**：文件名只是惯例，双乐章差异必须靠选择器区分。Classic（原版）模式下包 CSS 与 tokens 全部移除，主题包只在夜曲/月光下生效。

## 状态属性（写在 `<html>` 上，可用作选择器）

| 属性 | 取值 | 含义 |
| --- | --- | --- |
| `data-prism-theme` | `nocturne` `moonlight` `classic` | 解析后的乐章（auto 跟随系统明暗） |
| `data-prism-pack` | 当前包 `id` | **用 `html[data-prism-pack="<id>"]` 给自定义规则上保险** |
| `data-prism-refraction` | `on` `off` | 棱镜光谱折射光束开关 |
| `data-prism-ambient` | `off` `subtle` `vivid` | 氛围舞台强度 |
| `data-prism-companion` | `full` `welcome-only` `off` | Kimi 娘陪伴模式 |
| `data-prism-backdrop` | `mica` `mica-alt` `acrylic` `solid` | Win11 窗口材质 |
| `data-color-scheme` | `light` `dark` `system` | 应用明暗（auto 乐章由它决定） |

## 推荐选择器骨架

```css
@keyframes my-pack-glow { from { opacity: 0.4; } to { opacity: 1; } }

html[data-prism-theme="nocturne"] .my-card {
  border-color: var(--color-accent-bd);
}
html[data-prism-theme="moonlight"] .my-card {
  border-color: var(--color-accent-soft);
}
html[data-prism-theme="nocturne"][data-prism-pack="my-pack"] .composer-card::after {
  animation: my-pack-glow 2.4s ease-in-out infinite;
}

@media (prefers-reduced-motion: reduce) {
  html[data-prism-theme="nocturne"][data-prism-pack="my-pack"] .composer-card::after {
    animation: none;
  }
}
```

覆盖内置 `prism-sonata.css` 的某条规则时，抄它的选择器再按需加 `html[data-prism-pack="<id>"]` 提一档特异性即可。包 CSS 净化规则：`@import` 整句剔除；`url()` 里的 `http://` `https://` `//` `javascript:` `file:` 替换为 `none`；`data:` 保留。

## 图片在 CSS 里的三种正确姿势

1. 走 manifest `assets` 槽位：`welcome`/`emblem` 被运行时转成 data URL 写到 `<html>` 上——

   ```css
   html[data-prism-companion="full"] .empty-hint::before {
     background: var(--prism-welcome-image-override, none) center 22% / cover no-repeat;
   }
   ```

2. 其余槽位（`avatar`/`badge`/`companion*`）由前端组件直接消费，CSS 拿不到；其他位置想用图就内嵌 `data:image/png;base64,…`。
3. 纯 CSS 效果（渐变、`color-mix`）。

**不要写相对路径 `url(./assets/…)`**：包 CSS 注入的是应用文档，相对 URL 按应用页面解析，不按包目录。

## 设计令牌全表（内置 Prism Sonata 的值，主题包可全部覆盖）

按乐章选映射：夜曲→`tokens.dark`，月光→`tokens.light`。省略的键沿用内置值，只写想改的即可。

### 底色与表面

| Token | 夜曲 | 月光 |
| --- | --- | --- |
| `--color-bg` | color-mix(in srgb, #0d1224 calc(var(--prism-glass-opacity)*100%), transparent) | color-mix(in srgb, #f6f8fe calc(var(--prism-glass-opacity)*100%), transparent) |
| `--color-bg-translucent` | rgba(13,18,36,.72) | rgba(246,248,254,.78) |
| `--color-surface` | #141b35 | #edf1fc |
| `--color-surface-raised` | #1c2546 | #ffffff |
| `--color-surface-overlay` | rgba(186,204,255,.11) | #ffffff |
| `--color-surface-sunken` | #090d1b | #e7ecf8 |
| `--color-well` | #131932 | #eef2fc |
| `--color-sidebar-bg` | color-mix(in srgb, #080c19 calc(var(--prism-glass-opacity)*96%), transparent) | color-mix(in srgb, #e9eefb calc(var(--prism-glass-opacity)*96%), transparent) |
| `--color-user-bubble-bg` | #1b2447 | #e7edfc |
| `--color-composer-bg` | rgba(20,27,53,.92) | rgba(255,255,255,.94) |
| `--color-composer-line` | rgba(173,194,255,.22) | rgba(34,49,108,.16) |
| `--color-composer-focus-line` | rgba(168,192,255,.56) | rgba(54,78,168,.45) |
| `--color-menu-bg` | rgba(18,24,48,.94) | rgba(252,253,255,.94) |
| `--color-menu-bg-frost` | rgba(15,20,41,.8) | rgba(246,248,254,.82) |
| `--color-dock-panel-bg` | rgba(16,22,44,.92) | rgba(250,252,255,.92) |
| `--color-topbar-bg-frost` | rgba(13,18,36,.8) | rgba(235,240,252,.84) |
| `--color-inline-code-bg` | rgba(145,169,242,.14) | rgba(44,62,134,.07) |
| `--panel2` | #0d1224 | #eef2fb |
| `--panel-tab-selected-bg` | rgba(148,174,255,.2) | rgba(44,66,152,.13) |

### 文字

| Token | 夜曲 | 月光 |
| --- | --- | --- |
| `--color-text` | #e8eefc | #182042 |
| `--color-text-strong` | #f8faff | #0c1129 |
| `--color-text-muted` | rgba(202,214,245,.72) | rgba(28,38,82,.68) |
| `--color-text-faint` | rgba(178,193,232,.5) | rgba(28,38,82,.48) |
| `--color-text-quaternary` | rgba(178,193,232,.34) | rgba(28,38,82,.32) |
| `--color-text-on-accent` | #090d1b | #ffffff |
| `--color-text-on-scrim` | #f8faff | #ffffff |
| `--star` | #f3cf68 | #c9921a |

### 强调、链接与选中

| Token | 夜曲 | 月光 |
| --- | --- | --- |
| `--color-accent` | #8ca8ff | #3550b8 |
| `--color-accent-hover` | #a6bcff | #28409e |
| `--color-accent-soft` | rgba(140,168,255,.16) | rgba(53,80,184,.1) |
| `--color-accent-bd` | rgba(154,180,255,.38) | rgba(53,80,184,.28) |
| `--color-link` | #9db7ff | #2c46aa |
| `--color-link-hover` | #bed0ff | #1f348a |
| `--p-selection` | rgba(140,168,255,.26) | rgba(53,80,184,.18) |
| `--color-code-selection` | rgba(140,168,255,.3) | （未覆盖，沿用应用基值） |
| `--p-focus-ring` | 0 0 0 2px rgba(154,180,255,.42) | 0 0 0 2px rgba(53,80,184,.34) |

### 线条、填充与悬停

| Token | 夜曲 | 月光 |
| --- | --- | --- |
| `--color-line` | rgba(176,196,255,.17) | rgba(32,48,108,.14) |
| `--color-line-strong` | rgba(189,207,255,.3) | rgba(32,48,108,.24) |
| `--color-subtle` | rgba(176,196,255,.07) | rgba(32,48,108,.06) |
| `--color-hover` | rgba(164,188,255,.08) | rgba(44,66,152,.06) |
| `--color-selected` | rgba(140,168,255,.15) | rgba(44,66,152,.1) |
| `--color-selected-hover` | rgba(140,168,255,.21) | rgba(44,66,152,.15) |
| `--color-fill-1` … `--color-fill-4` | rgba(176,196,255,.06/.11/.18/.28) | 未覆盖，沿用应用基值 |

### 发送按钮

| Token | 夜曲 | 月光 |
| --- | --- | --- |
| `--color-send-bg` | #dbe6ff | #1d2957 |
| `--color-send-bg-hover` | #f1f5ff | #141d42 |
| `--color-send-icon` | #0e142a | #f7f9ff |
| `--color-send-bg-disabled` | rgba(176,196,255,.1) | rgba(32,48,108,.08) |
| `--color-send-icon-disabled` | rgba(176,196,255,.32) | rgba(32,48,108,.32) |

### 状态色（success / warning / danger / done / orange）

| Token | 夜曲 | 月光 |
| --- | --- | --- |
| `--color-success` | #55d69f | #0f7b44 |
| `--color-success-soft` | rgba(85,214,159,.14) | #e6f6ee |
| `--color-success-bd` | rgba(85,214,159,.3) | #b7e2cc |
| `--color-warning` | #e9be5f | #9a5d0e |
| `--color-warning-soft` | rgba(233,190,95,.14) | #fcf2e1 |
| `--color-warning-bd` | rgba(233,190,95,.3) | #efd8b4 |
| `--color-danger` | #f57586 | #c03448 |
| `--color-danger-soft` | rgba(245,117,134,.14) | #fdebee |
| `--color-danger-bd` | rgba(245,117,134,.32) | #f2c6ce |
| `--color-stop-glyph` | color-mix(in srgb, var(--color-danger) 78%, transparent) | var(--color-danger) |
| `--color-done` | #b594ff | #6d47c8 |
| `--color-done-soft` | rgba(181,148,255,.16) | #f0eaff |
| `--color-done-bd` | rgba(181,148,255,.32) | #d8c8ff |
| `--color-orange` | #f4a261 | #bd4e0c |

### 遮罩、diff、PR 与上下文块

| Token | 夜曲 | 月光 |
| --- | --- | --- |
| `--color-scrim` | rgba(4,7,20,.64) | rgba(16,22,54,.36) |
| `--color-scrim-strong` | rgba(3,5,16,.8) | rgba(12,18,44,.58) |
| `--color-diff-add-bg` | rgba(85,214,159,.14) | #dcf8e8 |
| `--color-diff-del-bg` | rgba(245,117,134,.13) | #ffe9ed |
| `--color-diff-add-fg` | var(--color-success) | var(--color-success) |
| `--color-diff-del-fg` | var(--color-danger) | var(--color-danger) |
| `--color-pr-merged` | #b594ff | #6d47c8 |
| `--color-pr-merged-soft` | rgba(181,148,255,.16) | #f0eaff |
| `--color-pr-merged-bd` | rgba(181,148,255,.32) | #d8c8ff |
| `--color-context-definition` | #b8a4e3 | #6e5298 |
| `--color-context-assistant` | #67d0df | #12778a |
| `--color-context-reminder` | #e8c766 | #8a6a0c |
| `--color-context-skill` | #67d69f | #167a44 |
| `--color-context-compaction` | #ec89b8 | #a93c74 |

### 代码高亮与终端 16 色

| Token | 夜曲 | 月光 |
| --- | --- | --- |
| `--color-syntax-string` | #a7d8ff | #163a7a |
| `--color-syntax-number` | #8bb8ff | #1b52b2 |
| `--color-syntax-keyword` | #ff8ea1 | #ba2542 |
| `--color-term-black` | #161d38 | （未覆盖） |
| `--color-term-blue` | #8ca8ff | （未覆盖） |
| `--color-term-magenta` | #c7a6ff | （未覆盖） |
| `--color-term-cyan` | #76e3f2 | （未覆盖） |
| `--color-term-white` | #dce5fb | （未覆盖） |
| `--color-term-bright-black` | #6c7ba8 | （未覆盖） |
| `--color-term-bright-red` | #ff8c9e | （未覆盖） |
| `--color-term-bright-green` | #6ae6b2 | （未覆盖） |
| `--color-term-bright-yellow` | #f6d57d | （未覆盖） |
| `--color-term-bright-blue` | #abc2ff | （未覆盖） |
| `--color-term-bright-magenta` | #dfc6ff | （未覆盖） |
| `--color-term-bright-cyan` | #a6f2fc | （未覆盖） |
| `--color-term-bright-white` | #f7f9ff | （未覆盖） |

月光列「未覆盖」表示内置主题没动它（沿用应用基础值）——主题包可以补上使终端配色与整体一致。

### 阴影与装饰

| Token | 夜曲 | 月光 |
| --- | --- | --- |
| `--shadow-sm` | 0 2px 6px rgba(3,6,18,.36), inset 0 1px 0 rgba(214,226,255,.08) | 0 2px 6px rgba(24,34,78,.07), inset 0 1px 0 rgba(255,255,255,.9) |
| `--shadow-md` | 0 8px 24px rgba(3,6,18,.45), inset 0 1px 0 rgba(214,226,255,.09) | 0 8px 20px rgba(24,34,78,.09), inset 0 1px 0 rgba(255,255,255,.9) |
| `--shadow-lg` | 0 16px 40px rgba(2,4,14,.56), inset 0 1px 0 rgba(214,226,255,.1) | 0 16px 36px rgba(24,34,78,.13), inset 0 1px 0 rgba(255,255,255,.95) |
| `--shadow-menu` | 0 12px 32px rgba(2,5,16,.52), 0 2px 8px rgba(2,5,16,.35), inset 0 1px 0 rgba(214,226,255,.12) | 0 10px 28px rgba(20,30,74,.12), 0 2px 6px rgba(20,30,74,.07), inset 0 1px 0 rgba(255,255,255,.95) |
| `--shadow-input` | 0 10px 28px -8px rgba(2,5,18,.62), inset 0 1px 0 rgba(220,232,255,.11) | 0 8px 24px -6px rgba(24,36,84,.12), inset 0 1px 0 rgba(255,255,255,.95) |
| `--prism-pleat-highlight` | rgba(218,229,255,.12) | rgba(255,255,255,.92) |
| `--prism-silver-edge` | rgba(190,208,255,.24) | rgba(62,86,168,.22) |
| `--prism-kbd-bg` | linear-gradient(180deg,#212c54 0%,#161e3c 100%) | linear-gradient(180deg,#ffffff 0%,#e9eefb 100%) |
| `--prism-kbd-shadow` | 0 2px 0 #090d1f, inset 0 1px 0 rgba(232,240,255,.22) | 0 2px 0 rgba(30,44,102,.22), inset 0 1px 0 #ffffff |
| `--prism-staff-ink` | #b9c9ff | #384e9e |
| `--prism-atelier-bg` | rgba(13,18,37,.92) | rgba(249,251,255,.94) |
| `--favicon-dark-ink-filter` | invert(0.9) | none |
| `--favicon-light-ink-filter` | none | invert(0.86) |

### 双乐章共享的装饰令牌（定义在 `:root`，可直接覆盖）

| Token | 内置值 | 用途 |
| --- | --- | --- |
| `--prism-spectrum` | 7 段横向光谱渐变（#f472b6/#fbbf24/#34d399/#38bdf8/#a78bfa） | 标题栏折射光束、流水彩带 |
| `--prism-spectrum-vertical` | 同色系纵向渐变 | 纵向装饰 |
| `--prism-chrome-width` | 248px | 标题栏安全区宽度 |
| `--titlebar-height` | 40px（custom-titlebar 时） | 标题栏高度 |

**不要**在 tokens 里写 `--prism-glass-opacity`——它由运行时按工坊滑条写入 `<html>`，写进 tokens 会让滑条失灵。

### 内置主题未覆盖、但主题包可用的应用基础令牌

| Token | 基础值 | 说明 |
| --- | --- | --- |
| `--color-info` | var(--color-link) | 信息态，跟随链接色即可 |
| `--color-search-match` / `--color-search-match-current` | #ffe066 / #ffc531（深色态为半透明变体） | 转录查找高亮，硬编码黄，想统一色系可覆盖 |
| `--color-fill-on-inverted` | rgba(255,255,255,.05) | 反色表面上的填充 |
| `--color-media-alpha-bg-1` / `-2` | color-mix(bg/text) | 媒体占位底色 |
| `--color-menu-scrollbar(-hover)`、`--color-chat-scrollbar(-hover)`、`--color-chat-scroll-edge-*` | 由 --color-text 推导 | 滚动条系 |
| `--color-switch-thumb-disabled` | light-dark(#ffffff, rgba(255,255,255,.4)) | 开关禁用态 |
| `--p-focus-ring-w`、`--p-focus-ring-strong`、`--p-focus-ring-switch` | 3px / 复合投影 | 焦点环粗细与强档 |
| `--shadow-xs` / `--shadow-xl` | 见应用 `style.css` | 补位阴影档 |

PR 状态色 `--color-pr-open/-closed/-draft` 系由 success/danger/line 推导，覆盖状态色即随之联动。完整基础令牌清单以 `apps/desktop/src/renderer/ui/style.css` 为准。
