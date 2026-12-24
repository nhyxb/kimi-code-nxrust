# 安装 Windows 便携版

在 Windows 10 或 11 x64 上安装 [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) 和 [Node.js](https://nodejs.org/)。Windows 11 通常已有 WebView2。WinRS 用 Node.js 运行本地服务，v1.8.0 要求 Node.js 24.16 或更高版本。

## 下载并校验

1. 打开 [WinRS v1.8.0 发行页](https://github.com/nhyxb/kimi-code-nxrust/releases/tag/win-rs-v1.8.0-prism-sonata)。在 **Assets** 下下载 `Kimi-Code-WinRS-v1.8.0-prism-sonata-win-x64.zip` 和 `SHA256SUMS.txt`。不要下载 **Source code**。
2. 在下载目录打开 PowerShell，检查 Node.js 版本和压缩包：

   ```powershell
   node --version
   Get-FileHash .\Kimi-Code-WinRS-v1.8.0-prism-sonata-win-x64.zip -Algorithm SHA256
   Get-Content .\SHA256SUMS.txt
   ```

3. 对比 `Hash` 和校验文件中的十六进制值，忽略大小写。如果不一致，停止安装并重新下载。

## 启动桌面版

把整个 ZIP 解压到新目录。保留下面的相对路径，不要单独移动 EXE：

```text
kimi-code-win-rs.exe
sidecar/
  kap-host.mjs
```

双击 `kimi-code-win-rs.exe`。在窗口内按 `Alt+Shift+T`，看到[主题工坊](./themes.md)就说明打开的是 WinRS。若本地服务启动失败，先检查 `sidecar` 目录和新终端中的 `node --version`。

官方 CLI 的安装脚本不会安装这个桌面版。登录和 CLI 安装见[官方快速上手](https://moonshotai.github.io/kimi-code/zh/guides/getting-started)。
