# SnapX Studio v1.0.0

**在 Scratch 3.0 积木与中文 Swift 风格源码之间双向无损切换的桌面 IDE** — 内置 Eclipse Theia 工作台、严格前端诊断器、拼音/小鹤双拼补全、原生 **SnapX MCP** 智能体接口，以及完整的跨平台（macOS arm64 / Windows x64）支持。

[下载 v1.0.0 Release](https://github.com/cubelikeplayDaniel/SnapX/releases/tag/v1.0.0) · [中文语法](docs/LANGUAGE.md) · [命令参考](docs/REFERENCE.md) · [使用手册](docs/USAGE.md) · [智能体指南](docs/AGENT.md) · [Windows 适配](desktop/WINDOWS.md)

---

## 核心特性

- **双向无损同步**：同一工程同时提供 Scratch 积木编辑器、造型/声音编辑器与中文 `.snapx` 源码编辑器；分体目录结构（舞台与每个角色独立文件），支持三方合并与冲突审阅。
- **统一严格编译器**：词法/递归下降前端与桌面诊断器共享同一规则，拒绝非法顶层语句、过程内声明和未定义引用。
- **拼音 / 小鹤双拼补全**：内置小鹤双拼映射表，支持中文上下文补全（`.枚举`、列表成员、变量、角色、造型、广播、过程）。
- **原生 MCP 智能体工具链（17 工具）**：支持本地智能体读取工程、符号查询、只读校验、提交提案、隔离副本绿旗试跑（键鼠事件注入 + 多帧 PNG 回传）、应用保存与导出 `.sb3`。
  - macOS 使用 Unix Domain Socket；Windows 自动切换命名管道 `\\.\pipe\snapx-studio-...`。
- **Rust 原型引擎（`engine-rs/`）**：保留独立的 Rust 解析器、运行时与 CLI 工作区源码。

---

## 实机展示：《桁架渡口 v2：液压纪元》

完全通过 **SnapX MCP** 构建的 20 关原创 2D 桥梁建造游戏（[`.sb3` 与校验器](examples/truss-crossing-v2/)），包含 6 种材质（路面/加强路面/木/钢/仅抗拉缆绳/液压杆）、分裂关节（Split Joint）、开合吊桥放高船多阶段时间线、双向对开、断崖飞跃、自由断裂碎片与动态星级选关：

| 标题界面 | L10 液压吊桥抬起放船 |
| :---: | :---: |
| ![标题页](assets/screenshots/truss-title.png) | ![液压抬桥](assets/screenshots/truss-l10-hydraulic.png) |

| L05 双向对开 | L11 断崖飞跃 |
| :---: | :---: |
| ![双向对开](assets/screenshots/truss-l05-bidir.png) | ![断崖飞跃](assets/screenshots/truss-l11-jump.png) |

| L10 四阶段三星结算 | 动态星级选关 |
| :---: | :---: |
| ![三星结算](assets/screenshots/truss-l10-win.png) | ![选关](assets/screenshots/truss-level-select.png) |

---

## 快速开始

### 直接下载使用
前往 [Releases](https://github.com/cubelikeplayDaniel/SnapX/releases/tag/v1.0.0) 下载：
- **macOS (Apple Silicon)**：`SnapX-Studio-1.0.0-macos-arm64.zip`
- **Windows (x64)**：`SnapX-Studio-1.0.0-win32-x64.zip`

### 接入本地 MCP 智能体
在桌面版菜单点击 **工具 → 连接本地智能体并复制 MCP 配置…**，或通过命令行启动无窗口独立会话：

```bash
# macOS
node "/path/to/SnapX Studio.app/Contents/Resources/app/agent/mcp.bundle.cjs" \
  --project "/abs/path/to/split-project" --auto-approve --output-dir "/abs/path/to/out"

# Windows
node "C:\path\to\resources\app\agent\mcp.bundle.cjs" \
  --project "C:\abs\path\to\split-project" --auto-approve --output-dir "C:\abs\path\to\out"
```

---

## 仓库结构

```text
.
├── desktop/             # SnapX Studio 桌面工作台源码（Theia + Electron + MCP + 跨平台打包）
│   ├── agent/           # MCP 服务端、命名管道/UDS 桥接与隔离会话启动器
│   ├── extension/       # Theia 扩展（分体工程同步、符号导航、诊断、补全、预览）
│   ├── storage/         # 耐久性分体存储、三方合并、未命名草稿恢复
│   ├── runtime/         # TurboWarp 运行时切换与校验
│   ├── build-windows.cjs / package-windows.cjs / verify-windows-pkg.cjs
│   └── WINDOWS.md
├── language/
│   ├── snapx/           # 中文 Swift 风格前端、诊断器、格式化、补全、拼音/小鹤双拼
│   └── test/            # SnapX 单元与回归测试
├── engine-rs/           # Rust 原型引擎工作区（snapx-core / lang / parser / runtime / cli / gui）
├── docs/                # 使用手册、中文语法、命令参考、智能体指南
├── examples/            # 内置示例与《桁架渡口 v2》工程（truss-crossing-v2/）
├── assets/screenshots/  # README 实机截图
├── LICENSE              # GPL-3.0
├── THIRD_PARTY_NOTICES.md
└── RELEASE_NOTES_v1.0.0.md
```

---

## 测试与验证基线

- 语言与回归测试：`338/338` 通过（`SnapX/tools/run-all-tests.js`）
- 分体存储耐久性测试：`70/70` 通过（`desktop/storage/*.test.cjs`）
- 诊断/格式化/Swift 阶段二测试：`36/36` 通过（`language/test/`）
- Windows x64 包 PE 头/语法/补丁/MCP 自检：全部通过（`desktop/verify-windows-pkg.cjs`）
- 《桁架渡口 v2》物理校验：20/20 正例通过、6/6 严格负例按预期失败

## 已知限制

- 当前 Windows x64 便携包在 macOS arm64 环境跨平台构建并通过静态/PE 校验，尚未在真实 Windows 11 桌面启动点测；若需原生 `drivelist.node`，请在 Windows 上运行 `node desktop/build-windows.cjs`。
- 发行包未做商业代码签名/公证；macOS 为本地 ad-hoc 签名，Windows 未签名。
- MCP 工具集当前不支持自定义音频上传。

## 开源许可

整合发行版遵循 **GPL-3.0**（详见 [LICENSE](LICENSE) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）。`engine-rs/` 下的独立 Rust crate 声明为 MIT。
