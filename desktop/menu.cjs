const { Menu, dialog } = require('electron');
module.exports = (win, runtimeControl, agent) => {
  const action = (label, id, accelerator) => ({
    label,
    accelerator,
    click: async () => {
      try {
        await win.webContents.executeJavaScript('window.sxStudio?.run(' + JSON.stringify(id) + ')', true);
      } catch (e) {
        await dialog.showMessageBox(win, {
          type: 'info',
          message: label + '：当前上下文无法执行',
          detail: e.message,
        });
      }
    },
  });
  // Native editing roles operate on Chromium's input history. Monaco keeps
  // a separate model; handle menu clicks there only while it owns the caret.
  const history = (id, label, accelerator) => ({
    label, accelerator,
    click: async () => {
      const handled = await win.webContents.executeJavaScript(
        'window.sxStudio?.editHistory(' + JSON.stringify(id) + ')', true,
      );
      if (!handled && !win.isDestroyed()) win.webContents[id]();
    },
  });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      {
        label: '文件',
        submenu: [
          action('新建作品', 'snapx.newProject', 'CmdOrCtrl+N'),
          action('打开分体工程…', 'snapx.openProject', 'CmdOrCtrl+Shift+O'),
          action('导入 SB3 / SXPROJ / 源码副本…', 'snapx.importProject'),
          action('将当前作品另存为分体工程…', 'snapx.convertProject'),
          action('保存工程备份 SXPROJ…', 'snapx.packProject'),
          action('从上次保存恢复副本…', 'snapx.previousProject'),
          action('查看完整源码', 'snapx.fullSource'),
          action('关闭作品…', 'snapx.closeProject'),
          { type: 'separator' },
          action('新建文件…', 'file.newFile'),
          action('打开文件…', 'workspace:openFile', 'CmdOrCtrl+O'),
          action('打开文件夹…', 'workspace:openFolder'),
          action('打开最近的工作区…', 'workspace:openRecent'),
          { type: 'separator' },
          action('保存', 'core.save', 'CmdOrCtrl+S'),
          action('另存为…', 'file.saveAs', 'CmdOrCtrl+Shift+S'),
          action('全部保存', 'core.saveAll'),
          { type: 'separator' },
          action('关闭标签页', 'core.close.tab', 'CmdOrCtrl+W'),
          { role: 'close', label: '关闭窗口', accelerator: 'CmdOrCtrl+Shift+W' },
          ...(process.platform !== 'darwin' ? [{ type: 'separator' }, { role: 'quit', label: '退出', accelerator: 'Ctrl+Q' }] : []),
        ],
      },
      { label: '编辑', submenu: [
        history('undo', '撤销', 'CmdOrCtrl+Z'),
        history('redo', '重做', 'CmdOrCtrl+Shift+Z'),
        { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' },
        { role: 'delete' }, { role: 'selectAll' },
        ...(process.platform === 'darwin' ? [{ type: 'separator' }, { role: 'startSpeaking' }, { role: 'stopSpeaking' }] : []),
      ] },
      {
        label: '视图',
        submenu: [
          action('命令面板…', 'workbench.action.showCommands', 'CmdOrCtrl+Shift+P'),
          action('快速打开…', 'file-search.openFile', 'CmdOrCtrl+P'),
          action('在文件中搜索…', 'search-in-workspace.open', 'CmdOrCtrl+Shift+F'),
          action('向右拆分编辑器', 'snapx.split', 'CmdOrCtrl+\\'),
          action('切换侧栏', 'core.toggle.left.panel', 'CmdOrCtrl+B'),
          action('切换底部面板', 'core.toggle.bottom.panel', 'CmdOrCtrl+J'),
          action('大纲', 'outlineView:toggle'),
          action('问题', 'problemsView:toggle', 'CmdOrCtrl+Shift+M'),
          action('输出', 'output:toggle'),
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { role: 'togglefullscreen' },
        ],
      },
      {
        label: '工具',
        submenu: [
          action('SnapX 助手…', 'snapx.assistant'),
          { label: '连接本地智能体并复制 MCP 配置…', click: agent.connect },
          { label: '断开本地智能体', click: agent.close },
          { type: 'separator' },
          action('作品脚本', 'snapx.outline', 'CmdOrCtrl+Alt+O'),
          action('广播收发', 'snapx.messages'),
          action('查找作品源码和草稿', 'snapx.search', 'CmdOrCtrl+Alt+F'),
          action('素材索引', 'snapx.media'),
          { type: 'separator' },
          action('源码差异', 'snapx.changes'),
          action('Git 历史与源码差异…', 'snapx.versions'),
          action('修改记录', 'snapx.history'),
          { type: 'separator' },
          action('监视变量与列表', 'snapx.variables', 'CmdOrCtrl+Alt+V'),
          action('监视角色与克隆', 'snapx.sprites'),
          action('查看运行脚本', 'snapx.threads'),
          action('分析 3 秒运行耗时和活跃脚本…', 'snapx.profile'),
          action('开始或结束舞台录制', 'snapx.record', 'CmdOrCtrl+Alt+R'),
          action('副本回放与画面对照…', 'snapx.replay'),
          { type: 'separator' },
          {
            label: 'TurboWarp 组件',
            submenu: [
              { label: '查看当前版本…', click: () => runtimeControl.menu('info') },
              { label: '安装组件更新…', click: () => runtimeControl.menu('install') },
              { label: '切回上一版…', click: () => runtimeControl.menu('previous') },
              { label: '恢复随附版本…', click: () => runtimeControl.menu('builtin') },
            ],
          },
        ],
      },
      {
        label: '源码',
        submenu: [
          action('重命名角色', 'snapx.rename', 'F2'),
          action('查找声明和引用', 'snapx.references', 'Shift+F12'),
          action('转到定义或广播发送处', 'snapx.definition', 'F12'),
          action('检查当前文件', 'snapx.check', 'CmdOrCtrl+Alt+M'),
          action('格式化源码', 'snapx.format', 'Alt+Shift+F'),
          action('积木参考', 'snapx.reference'),
          { type: 'separator' },
          action('切换拼音 / 双拼补全方案', 'snapx.cyclePinyinScheme'),
          action('配置输入法自动切换…', 'snapx.inputSourceSettings'),
        ],
      },
      {
        label: 'Scratch',
        submenu: [
          action('积木', 'snapx.blocks', 'CmdOrCtrl+Alt+B'),
          action('并排查看源码和积木', 'snapx.beside'),
          action('舞台与角色', 'snapx.stage'),
          action('造型', 'snapx.costumes'),
          action('声音', 'snapx.sounds'),
          { type: 'separator' },
          action('运行', 'snapx.green', 'CmdOrCtrl+Enter'),
          action('停止', 'snapx.stop', 'CmdOrCtrl+.'),
          action('导出 SB3…', 'snapx.export'),
        ],
      },
      { role: 'windowMenu', label: '窗口' },
      ...(process.platform === 'win32' ? [{ label: '帮助', submenu: [{ label: '关于 SnapX Studio', click: () => dialog.showMessageBox({ title: '关于 SnapX Studio', message: 'SnapX Studio 0.5.3 (Windows x64)', detail: '基于 Electron 41 · Theia · Scratch GUI 打造。\n注：Windows 版暂不支持 macOS Carbon 输入法自动切换。' }) }] }] : []),
    ]),
  );
};
