# SnapX Studio v1.0.0

SnapX Studio 首个正式开源版本发布：**在 Scratch 3.0 积木与中文 Swift 风格源码之间双向无损切换**，内置 Eclipse Theia 桌面工作台、严格前端诊断器、拼音/小鹤双拼补全、本机 MCP 智能体接口，以及首个完整大型示例工程 **《桁架渡口 v2：液压纪元》**。

## 下载资产

| 平台 | 文件 | 说明 |
|---|---|---|
| macOS (Apple Silicon) | `SnapX-Studio-1.0.0-macos-arm64.zip` | 基于 `0.5.3` 构建的本地签名 `.app`（解压后如遇 Gatekeeper 提示，请右键打开或移除隔离属性） |
| Windows (x64) | `SnapX-Studio-1.0.0-win32-x64.zip` | 便携解压即用版（附 `.sha256` 校验文件；未签名包，首次打开如遇 SmartScreen 请点「更多信息 → 仍要运行」） |
| 示例工程 | `TrussCrossing-v2-1.0.0.sb3` | 由 SnapX MCP 全程构建的 20 关原创桥梁建造游戏（含液压开合桥、分裂关节、双向对开、断崖飞跃、6 种材质与严格应力断裂物理） |

> 注：两个桌面发行包由当前 `0.5.3` 编译产物重命名归档为 `v1.0.0` 开源首发包，应用内部 `Info.plist` / `package.json` 版本号标注为 `0.5.3`，源码仓库 `desktop/package.json` 已升级至 `1.0.0`。

## 核心亮点

- **中文 Swift 风格源码 ↔ Scratch 积木双向同步**：统一词法/递归下降前端（`language/snapx/`），支持分体工程（每个角色一个 `.snapx` 文件 + 独立素材文件夹）、三方合并防丢稿、编译期严格门禁。
- **拼音 / 小鹤双拼补全**：内置小鹤双拼词表与全拼/双拼候选匹配，支持中文 `.枚举`、列表成员、角色/造型/广播/变量上下文补全。
- **SnapX MCP 本地智能体协议（17 个工具）**：支持 `snapx_list`, `snapx_read`, `snapx_references`, `snapx_check`, `snapx_propose`, `snapx_review`, `snapx_run`（隔离副本绿旗试跑 + 键鼠注入 + 截图回传）, `snapx_apply`, `snapx_save`, `snapx_export`, `snapx_undo`, `snapx_create_sprite`, `snapx_history`, `snapx_symbols`, `snapx_complete`, `snapx_validate`, `snapx_format_swift`。
- **macOS & Windows 双平台支持**：Windows 版 MCP IPC 自动切换命名管道 `\\.\pipe\snapx-studio-...`，并替换官方 Windows x64 原生二进制（`rg.exe`, `watcher.node`, `keytar.node`, `conpty.node`, `windows-trash.exe`）。

## 校验基线

- SnapX 语言与回归测试：`node tools/run-all-tests.js` **338/338 通过**
- 桌面分体存储耐久性测试：`node --test storage/*.test.cjs` **70/70 通过**
- 诊断/格式化/Swift 阶段二测试：**36/36 通过**
- Windows x64 便携包 PE/语法/补丁/MCP 自检：`verify-windows-pkg.cjs` **全部通过**
- 示例游戏《桁架渡口 v2》物理校验：20/20 正例通过，6/6 严格负例按预期失败

## 已知限制

- Windows x64 包在 macOS arm64 环境完成跨平台构建与 PE/语法静态校验，**尚未在真实 Windows 11 桌面完成 GUI 点测**；跨平台包使用纯 Node 盘符枚举回退代替 `drivelist.node`，如需原生 `drivelist.node` 可在 Windows 上运行 `node desktop/build-windows.cjs`。
- 发行包均未做商业代码签名/公证（macOS 为本地 ad-hoc 签名，Windows 未签名）。
- macOS Carbon 输入法自动切换在 Windows 下自动降级禁用。
- MCP 工具集当前不支持自定义音频上传。
