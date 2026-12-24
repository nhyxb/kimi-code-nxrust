# 连接 WSL

WinRS 通过 `wsl.exe` 直接启动发行版内的 Kimi 服务，不需要 SSH 密钥。Windows 上的桌面包不能替代 Linux 里的 `kimi`。

## 检查目标发行版

在 PowerShell 中列出发行版。把第二条命令里的 `Ubuntu` 换成列表中的实际名称：

```powershell
wsl.exe --list --verbose
wsl.exe -d Ubuntu --exec bash -lc 'kimi --version'
```

如果提示找不到命令，先在该发行版内按[官方 Linux 安装说明](https://moonshotai.github.io/kimi-code/zh/guides/getting-started)安装 CLI。WinRS 还会查找 `~/.kimi-code/bin` 和 nvm、fnm、Volta 等常用安装目录。

## 添加主机

1. 在 WinRS 打开 **设置**，选择 **SSH / WSL**。
2. 点击 **连接 WSL**，选择刚才检查的发行版。主机地址形如 `wsl://Ubuntu`。要指定 Linux 用户，地址格式是 `wsl://dev@Ubuntu`。
3. 连接后，在该主机上打开 Linux 项目目录。打开项目终端，运行 `pwd` 和 `whoami`，核对工作目录和用户。

## 找不到发行版或命令

- 列表为空时，先查看 `wsl.exe --list --verbose` 的结果。WinRS 只识别名称由英文字母、数字、点、下划线和短横线组成的发行版。
- 提示 `executor_not_found` 时，检查目标用户是否安装了 `kimi`。指定用户后，用 `wsl.exe -d Ubuntu -u dev --exec bash -lc 'kimi --version'` 复查。
