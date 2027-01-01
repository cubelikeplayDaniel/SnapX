# TurboWarp 更新验收

2026-12-15 评估，尚未合入。GUI 共同基线 `a2946eeb`，本地 `5eb51d8` 另有未提交修改，候选为 TurboWarp/scratch-gui 的 `develop` 提交 `4dfc88243d751c8cb9cd824f386b224ec8b944ee`。相对基线多 53 次提交，涉及 167 个文件。换候选时重新比较，不沿用冲突数量。

1. 先在独立目录保存当前 GUI 快照，包含未跟踪源码和删除状态，排除依赖和生成目录。确认能复现当前构建和下述测试。不要在日常工作区直接 pull。浅克隆缺少共同历史时先补历史并验证 merge-base。
2. 在副本中以共同基线做三方合并。`src/lib/sb-file-uploader-hoc.jsx` 保留上游 waitForPaint 的时序，在实际加载处按扩展名选择 SnapXArchive 或 vm.loadProject；保留两种选择器的过滤、标题、异常和清理流程。`webpack.config.js` 保留本地端口 8602 和上游隔离响应头。
3. 合并 package.json，保留 SnapX 特有依赖。以上游锁文件为起点，用与上游一致的 npm 版本重新生成锁文件，核对 VM、渲染器、积木、存储和音频的实际解析版本及额外变化。不要手工拼接 82 处锁文件冲突。干净安装后在 scratch-gui 运行 `NODE_OPTIONS=--openssl-legacy-provider node_modules/.bin/webpack --bail`。
4. 候选用独立端口提供服务，检查页面响应头、资源加载及实际构建版本。从 SnapX 根目录运行以下命令，IDE 指向候选 editor.html，SB3 指向可读取的原生大工程。基线与候选使用相同环境和输入。

```sh
node tools/run-all-tests.js "$SB3"
node examples/ide-checks/lantern.cjs "$IDE" --roundtrip
node examples/ide-checks/roundtrip.cjs "$IDE"
SNAPX_IDE_URL="$IDE" node examples/ide-checks/goi-render.cjs "$SB3"
```

GOI 对照在进入游戏后第 60、90、120 步取样。两次原版的水面可见性一致时，转换版必须一致。可见性按隐藏 Water 前后的画面是否变化判定，不要求随机波纹逐像素相同。

如两次原版的头部造型不同，先对照 `headCostumes` 和 `frames.json`，再用 `SNAPX_GOI_FIXED_CLOCK=1` 重跑同一条 GOI 命令。该模式只在测试页面内按 60 步每秒提供项目时间，校验前 90 步的时间增量，不改变系统时钟、作品或日常 IDE。默认仍用真实时间。两种模式都使用 `SNAPX_GOI_SEED`（默认 20261215）设置脚本执行期间的随机序列。固定时钟结果不能替代真实时间验收。`Splash fade` 记录透明度从 2 到 98 的起止步和实际耗时，另检查下一步达到 100。

帧断言失败时，在日志的 GOI frame evidence 目录查看 frames.json 和三组截图。native-a、native-b 是两次原版，converted 是待测产物。image 是完整画面，noTimer 只隐藏计时器，noWater 只隐藏水面，noSplash 同时隐藏水面与启动画面。先比较两次原版，再对照转换版。截图只存于本机临时目录，排查后可删除。

验收：两种格式从文件菜单打开，步数分别为 3、6、9，重开归零；积木和源码交替改动不丢失，空白不同于 0，停止采样后释放 profiler。另用系统文件选择器手测两种格式、取消和错误后再次加载。对大工程比较原版、强制重建、CLI 重建的固定输入轨迹与舞台，确认实际替换积木。任何一项失败都保留旧版和复现样本，不切换服务。全部通过后再单独迁移已经验证的差异和锁文件，保留旧构建供回退。
