# 安装 Windows 便携版

在 Windows 10 或 11 x64 上安装 [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。Windows 11 通常已有 WebView2。WinRS v1.9.0 便携包已内置 Node.js v24.16.0（`node.exe`），**不需要另行安装 Node.js**。

## 下载并校验

1. 打开 [WinRS v1.9.0 发行页](https://github.com/nhyxb/kimi-code-nxrust/releases/tag/win-rs-v1.9.0-prism-sonata)。在 **Assets** 下下载 `Kimi-Code-WinRS-v1.9.0-prism-sonata-win-x64.zip` 和 `SHA256SUMS.txt`。不要下载 **Source code**。
2. 在下载目录打开 PowerShell，校验压缩包：

   ```powershell
   Get-FileHash .\Kimi-Code-WinRS-v1.9.0-prism-sonata-win-x64.zip -Algorithm SHA256
   Get-Content .\SHA256SUMS.txt
   ```

3. 对比 `Hash` 和校验文件中的十六进制值，忽略大小写。如果不一致，停止安装并重新下载。

## 启动桌面版

把整个 ZIP 解压到新目录。保留下面的相对路径，不要单独移动 EXE 或 `node.exe`：

```text
kimi-code-win-rs.exe
node.exe
sidecar/
  kap-host.mjs
skills/
  winrs-theme-pack/
    SKILL.md
    references/
```

双击 `kimi-code-win-rs.exe`。在窗口内按 `Alt+Shift+T`，看到[主题工坊](./themes.md)就说明打开的是 WinRS。若本地服务启动失败，先确认 `node.exe` 与 `sidecar` 目录和 EXE 在同一级，并可运行 `.\node.exe --version` 检查内置版本（应为 `v24.16.0`）；如需使用自定义 Node，可设置环境变量 `KIMI_NODE_BIN` 指向可执行文件。

便携包已内置 `skills\winrs-theme-pack\` 主题技能，WinRS 启动时会自动发现，无需手动复制到 `~/.kimi-code/skills/`。在任意项目会话中输入 `/skill:winrs-theme-pack`（或直接描述主题包需求）即可使用。

官方 CLI 的安装脚本不会安装这个桌面版。登录和 CLI 安装见[官方快速上手](https://moonshotai.github.io/kimi-code/zh/guides/getting-started)。
