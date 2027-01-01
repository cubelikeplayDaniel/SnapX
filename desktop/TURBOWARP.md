# TurboWarp 组件更新 · SnapX Studio 0.5.1

在 macOS 菜单「工具 → TurboWarp 组件」查看当前版本。第一次使用更新功能需要启动 0.5.1；0.5.0 本身没有这个菜单。

1. 先保存并停止作品。在「安装组件更新…」中选择已签名的 .sxtw 文件，确认要切换的版本。安装本地文件不需要上传作品。
2. 已保存的分体工程会在同一个窗口重开。更新替换积木、舞台、声音、造型及运行环境；工作台进程保持运行。源码、素材从磁盘恢复，当前运行进度、克隆和编辑器撤销栈不保留。若出现工作区信任询问，可用受限模式继续。
3. 尚未装载 Scratch 时，下一次载入舞台直接使用选中的组件。若已加载单个 .snapx，可能有只存在于内存的素材，此时选择记到下次启动；退出前请将含素材的作品另存为分体工程或导出副本。
4. 未保存、冲突未解决或仍有运行脚本时，请按提示处理后再操作。切换失败会尝试按原版本打开已保存的分体工程。手动回退可选「切回上一版…」或「恢复随附版本…」。组件设置属于本机用户，不属于作品；更换组件影响该用户接下来打开的所有作品。

首个更新包以 TurboWarp scratch-gui 4dfc882 为基准，VM d0cce5b、积木 6ea4e33、渲染 32e381d、造型 75b5c5d、音频 dc47bf3。它包含 SnapX 的本地适配，使用本机开发签名。没有在启动时自动从远程分支执行代码。通过菜单读取更新包，不能直接选 Git 仓库、SB3 或普通 ZIP。

## 维护与验收

在 theia 目录运行以下命令，使用不含感叹号的新临时目录。本地 SnapX/scratch-gui 及其已安装的构建依赖、桌面 slots.cjs 和起跳样例应当存在。

~~~sh
TW_DIR=$(mktemp -d /tmp/sx-tw.XXXXXX)
git clone --depth 1 --branch develop https://github.com/TurboWarp/scratch-gui.git "$TW_DIR/gui"
git -C "$TW_DIR/gui" rev-parse HEAD
node runtime/adapt.cjs "$TW_DIR/gui"
node runtime/build.cjs "$TW_DIR/gui" "$TW_DIR/output"
node runtime/sign.cjs "$TW_DIR/output" "$TW_DIR/candidate.sxtw"
node verify-runtime.cjs "$TW_DIR/candidate.sxtw"
node verify-runtime.cjs "$TW_DIR/candidate.sxtw" "/绝对路径/大型作品.sb3"
~~~

复现本次版本时在适配前检出 revisions.json 记录的 GUI 提交。先审查 GUI 的变化、锁文件和构建脚本。adapt 按共同基线做三方合并；冲突会中止。桌面「文件」仍由工作台负责，浏览器上传组件保留上游实现。build 只在副本中使用本地工具链，检出 GUI 锁定的七个 TurboWarp 仓库，并按锁文件准备解析器依赖和 VM 的 htmlparser2。其他构建依赖沿用本机安装树，不能保证与原站构建逐字节一致。不要把部分失败的构建目录拿去签名。升级 SnapX 编译器、Theia 或工作台接口要另发应用版本；不兼容时须提升组件协议。

更新文件使用 snapx-tw/1 格式，Ed25519 签名覆盖压缩内容，按 SHA-256 存储在应用数据目录的 tw-components 内。仅已签名包的 js 与 static 资源通过本机服务加载。发布工具不随应用打包。构建私钥在本机用户的 Library/Application Support/SnapX Studio Builder 目录，不能放进工程、源码快照或更新包。请单独备份；更换密钥要同时发布带新公钥的工作台。运行 verify-runtime 时可设 SX_PACKAGE_PATH 选择候选应用，SX_RESULTS_PARENT 选择隔离测试目录。不要对日常工作区运行自动切换。组件切换只由本机菜单发起，没有开放给工程脚本或外部智能体。

## 0.5.2 自动积木名称

组件更新引入尚无手写语法的积木时，工作台依据操作码生成名称，黄色提示显示原积木和参数。见 [用法与限制](README.md)。升级语言模块需使用新版桌面应用，单独装入 .sxtw 不会更新语言模块。
