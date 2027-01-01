# SnapX 实作验证

## 从零创建或拆包编辑

在 SnapX 根目录执行，输出目录必须尚不存在：

```sh
node scratch-gui/snapx-project.mjs init 试飞
node scratch-gui/snapx-project.mjs build 试飞 试飞发布
node scratch-gui/snapx-project.mjs unpack 试飞发布/试飞.sb3 试飞拆包
```

新建工程的 `project.json` 按 `sources` 顺序拼接源码，`targets` 第一项是 `Stage`，其余名称与角色声明一一对应。每个目标至少有一个造型；`file` 指向工程内的素材，`rotationCenterX`、`rotationCenterY` 指定中心。`sounds` 可列出声音文件。更换素材后重新构建会更新文件 ID。示例按绿旗后，信标移动到舞台变量“起点”指定的横坐标。

`unpack` 也接受 `.snapx`。拆包工程使用 `scene` 保存原生场景、积木快照和注释，编辑 `main.snapx` 和 `assets/` 后重新 `build`；不要用新工程的 `targets` 替换 `scene`。

## 示例验证

游戏逻辑在各目录的 `game.dsl`。`build.mjs` 从源码编译原生积木，生成 SVG 素材和工程包，不负责运行时计算。先在 `scratch-gui` 安装项目依赖，下列命令从 SnapX 根目录执行。

| 目录 | 操作 | 验收点 |
| --- | --- | --- |
| `beacon` 灯塔邮差 | 左右移动，空格或上键起跳，前往灯塔 | 落水重试、绿旗重置、三关十二跳、最终结算 |
| `orbit` 极光花谱 | 空格切换 5、8、13 瓣，左右键旋转 15° | 每次绘制 18 层、每层 181 个采样点。切换一圈或正反旋转后恢复原图 |
| `relay` 十步中继 | 点击橙色障碍临时打开一处，再点取消；空格发车 | 广度优先搜索最短路，黄色路径超出电量，绿色路径可送达。行进中不能改图 |
| [slipstream 星隙航线](slipstream/) | 空格起飞或重玩，方向键或 WASD 移动，按住 X 加速，P 暂停或继续 | 24 个空间门、连续碰撞采样、加速穿环、漏门断连、暂停与重开 |

```sh
for d in beacon orbit relay slipstream; do node examples/$d/build.mjs || exit 1; done
node tools/run-all-tests.js examples/{beacon,orbit,relay,slipstream}/*.sb3
node scratch-gui/test/check-source-rebuild.mjs examples/{beacon,orbit,relay,slipstream}/*.sb3
```

构建会覆盖各目录中的同名示例包，请另外保存自己的修改。网页验收使用 Chrome 和可由 Node 加载的 Playwright，默认无头运行。启动本地 IDE 后执行：

```sh
node examples/beacon/playtest.cjs http://127.0.0.1:8602/editor.html
node examples/ide-checks/roundtrip.cjs http://127.0.0.1:8602/editor.html
node examples/playtest.cjs http://127.0.0.1:8602/editor.html
node examples/slipstream/playtest.cjs http://127.0.0.1:8602/editor.html
```

第二条命令同时更新两份舞台预览，第三条更新飞行预览。测试只使用隔离浏览器中的内存工程。节点测试不检查渲染；网页测试不验证所有原生 Scratch 客户端。
