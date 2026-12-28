# 主题工坊

在 WinRS 窗口内按 `Alt+Shift+T`，或点击右上角头像。工坊控制桌面窗口的外观，与官方 CLI 的 `/theme` 分开。

## 调整窗口外观

在 **乐章模式** 中选 **夜曲** 或 **月光**，也可以让主题跟随系统明暗。选 **原版 Classic** 会隐藏[右下角的 Kimi 娘](./companion.md)。

![月光模式下的桌面窗口](../docs/screenshots/prism-moonlight-theme.png)

想降低透明效果，可把玻璃不透明度调高，或把 **DWM 材质** 改成 **Solid**。工坊把偏好保存在 `%LOCALAPPDATA%\KimiCodeWinRs\prism-theme.json`。

## 导入和分享主题包

1. 若已有同 ID 的自定义包，先切换到它，点击 **导出当前包** 备份。导入会替换同 ID 的用户目录。
2. 点击 **导入主题包**，选择 `.kimi-theme.zip`、`.zip` 或轻量 `.json` 文件。导入成功后，窗口会切换到新主题。
3. 要分享当前包，点击 **导出当前包**，保存为 `.kimi-theme.zip`。把 ZIP 发给对方即可，无需复制个人偏好文件。

## 修改并预览

点击 **主题目录**，打开 `%LOCALAPPDATA%\KimiCodeWinRs\themes\`。内置 Prism Sonata 不在这个目录里。要以它为起点，先导出并解压到单独目录，把 `manifest.json` 中的 `id` 改为 `my-sonata`，再导入该清单。

修改已安装包中的 CSS 或图片并保存。WinRS 约每 900 毫秒检查一次文件变化。没有看到更新时，确认改的是当前包，再点 **重载**。

如果导入包用了 `prism-sonata` 这个 ID，**还原内置** 会删除用户覆写。先导出想保留的修改。字段、图片格式和大小限制见[主题包规范](https://github.com/nhyxb/kimi-code-nxrust/blob/main/apps/desktop-win-rs/THEME_PACKS.md)。

## 让 AI 帮你做主题包

在这个仓库里用 Kimi Code CLI 时，项目技能 `winrs-theme-pack`（[`.agents/skills/winrs-theme-pack/`](https://github.com/nhyxb/kimi-code-nxrust/tree/main/.agents/skills/winrs-theme-pack)）可以驱动完整流程：生成 `manifest.json`、tokens 与 CSS，用自带校验脚本对照加载器规则体检，再走上面的导入、热重载与导出步骤。输入 `/skill:winrs-theme-pack`，或直接描述想要的主题。自 `v1.8.1` 起，WinRS 便携包已内置 `skills\winrs-theme-pack\`，Sidecar 会自动发现，无需手动复制；其他环境仍可把该目录复制到 `~/.kimi-code/skills/`，或按技能文档里的 `kimi.plugin.json` 配方打包成插件安装。
