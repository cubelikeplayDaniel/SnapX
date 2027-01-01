# SnapX Studio 0.5.3 — Windows x64 独立分支说明

## 分支隔离
- 本仓库：``desktop/` (branch `feat/windows-x64`)`
  - `main`：原 macOS 0.5.3 源码基线快照（未改动）
  - `feat/windows-x64`：Windows x64 适配与打包分支
- 原目录 `macOS workspace`、``SnapX` engine repo`（含 `scratch-gui` 未提交改动）及 macOS `.app` **均未修改**。

## 关键跨平台改动
1. **`agent/host.cjs`**：Windows 下改用命名管道 `\\.\pipe\snapx-studio-<uuid>`，避免 Unix socket `/tmp/...` 失败；POSIX 改用 `os.tmpdir()` 并保留 `0o700` 权限。
2. **`agent/session.cjs`**：支持查找 `SnapX Studio.exe` / `electron.exe`；终止子进程时兼容 Windows（`child.kill()` + `taskkill /pid <pid> /T /F` 兜底）；设置 `windowsHide: true`。
3. **`agent/mcp.cjs`**：更新 Windows 命名管道提示并重建 `agent/mcp.bundle.cjs`。
4. **`main.cjs`**：Windows 上设置 `app.setAppUserModelId('studio.snapx.theia')`；启动后端子进程时设置 `windowsHide: true`。
5. **`menu.cjs`**：仅在 macOS 保留 `appMenu`；Windows/Linux 在「文件」菜单增加「退出（Ctrl+Q）」，并增加「帮助 → 关于 SnapX Studio」。
6. **`storage/untitled.cjs`**：`chmod 0o700` 仅在非 Windows 平台执行。
7. **`input-source.cjs`**：原有平台判断已保证 Windows 下安全降级为 `supported: false`（不影响正常输入及内置拼音/双拼补全）。

## 构建与校验命令
- **从 macOS 交叉打包**：`node package-windows.cjs --cross`
- **在 Windows x64 原生完整构建（含原生 `drivelist.node`）**：`node build-windows.cjs`
- **静态 / PE 二进制 / 补丁 / MCP 校验**：`node verify-windows-pkg.cjs`

## 产物与原生模块
- 目录：`release/SnapX-Studio-0.5.3-win32-x64/`
- 压缩包：`release/SnapX-Studio-0.5.3-win32-x64.zip`（附 `.sha256`）
- 官方 Windows 二进制：Electron `41.10.4` (`SnapX Studio.exe`)、`@vscode/ripgrep-win32-x64@1.18.0` (`rg.exe`)、`@parcel/watcher-win32-x64@2.6.0` (`watcher.node`)、`keytar@7.9.0` (`keytar.node`)、`trash` (`windows-trash.exe`)、`node-pty` (`conpty.node` / `conpty_console_list.node`)。
- `drivelist`：跨平台打包下已注入纯 Node Windows 盘符枚举回退（`C:\`..`Z:\`），避免缺少 MSVC 预编译 `.node` 导致后端崩溃；如在 Windows 本机构建可得到原生 `drivelist.node`。

## 当前限制
- 本包在 macOS arm64 环境完成跨平台构建与 PE/语法/结构校验；**尚未在真实 Windows 11 桌面启动点击验证**（本机未唤醒挂起的 Parallels `Windows 11` 虚拟机）。
- 未做 Windows 代码签名，首次运行可能会触发 SmartScreen 提示。
