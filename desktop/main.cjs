const { app, BrowserWindow, dialog } = require('electron');
const path = require('node:path'),
  fs = require('node:fs'),
  cp = require('node:child_process');
const { randomUUID } = require('node:crypto');
const mcpServer = process.argv.includes('--mcp-server');
const verify = process.argv.includes('--verify') || mcpServer;
app.setName('SnapX Studio');
if (process.platform === 'win32') app.setAppUserModelId?.('studio.snapx.theia');
if (verify) {
  const target = process.env.SX_TEST_DIRECTORY || process.env.SX_MCP_DATA;
  if (!target || !fs.existsSync(path.join(target, '.snapx-verify'))) {
    console.error('Run node verify.cjs in an isolated directory');
    app.exit(1);
    return;
  }
  app.setPath('userData', target);
  app.dock?.hide();
}
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}
const data = app.getPath('userData'),
  logFile = path.join(data, 'startup.log');
fs.mkdirSync(data, { recursive: true });
if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1024 * 1024)
  fs.renameSync(logFile, logFile + '.previous');
function log(value) {
  const msg = String(value);
  fs.appendFileSync(logFile, msg + '\n');
  if (verify && /error|SNAPX/i.test(msg) && !msg.includes(' INFO ')) console.log(msg.slice(0, 360));
}
const drafts = new (require('./storage/untitled.cjs').Untitled)(data);
const componentDir = path.join(data, 'tw-components');
const components = require('./runtime/controller.cjs').create(componentDir, log);
let server,
  win,
  closing = false;
if (verify) {
  // Probes can temporarily supply explicit answers. A hidden run must never
  // ask the desktop user or silently choose a save/discard action for them.
  for (const method of ['showErrorBox', 'showMessageBox', 'showOpenDialog', 'showSaveDialog']) {
    dialog[method] = (...args) => {
      const options = args[args.length - 1];
      const reason = typeof options === 'string' ? options : options?.message || options?.title || '';
      log('SNAPX unexpected dialog: ' + method + ' ' + reason);
      closing = true;
      server?.kill();
      app.exit(1);
    };
  }
}
app.on('second-instance', () => {
  if (verify) return;
  if (win?.isMinimized()) win.restore();
  win?.focus();
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  closing = true;
  server?.kill();
});
function backend(root, port, token) {
  return new Promise((resolve, reject) => {
    const child = cp.spawn(
      process.execPath,
      [path.join(__dirname, 'backend.cjs'), root, '--hostname=127.0.0.1', '--port=' + port],
      {
        cwd: __dirname,
        env: {
          ...process.env,
          SNAPX_SESSION: token,
          SX_COMPONENTS_DIR: componentDir,
          SX_UNTITLED_DIRECTORY: drafts.root,
          ELECTRON_RUN_AS_NODE: '1',
          THEIA_CONFIG_DIR: path.join(data, 'config'),
        },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        windowsHide: true,
      },
    );
    server = child;
    let ready = false;
    const timeout = setTimeout(() => {
      reject(Error('工作台后端启动超时'));
      child.kill();
    }, 22000);
    child.stdout.on('data', log);
    child.stderr.on('data', log);
    child.once('error', (e) => {
      clearTimeout(timeout);
      reject(e);
    });
    child.once('exit', (code) => {
      clearTimeout(timeout);
      if (closing) return;
      if (!ready) reject(Error('工作台后端退出：' + code));
      else if (win && !win.isDestroyed()) {
        win.webContents.session.webRequest.onBeforeSendHeaders(null);
        dialog.showErrorBox(
          'SnapX Studio',
          '本地工作台服务意外退出，窗口已保留。请先复制未保存的源码，再重新启动。',
        );
      }
    });
    child.once('message', (info) => {
      if (info?.address !== '127.0.0.1' || !Number.isInteger(info.port)) return;
      clearTimeout(timeout);
      ready = true;
      resolve(info.port);
    });
  });
}
async function main() {
  const sample = path.join(data, 'SnapX'),
    last = path.join(data, 'workspace'),
    portFile = path.join(data, 'port');
  if (!fs.existsSync(sample))
    fs.cpSync(path.join(__dirname, 'example'), sample, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
  // A standalone MCP session owns its project explicitly. It must not resume
  // the user's last workspace or depend on a visible desktop window.
  if (mcpServer) {
    const project = process.env.SX_MCP_PROJECT;
    const manifest = project && fs.existsSync(path.join(project, 'project.json'));
    const importState = project && fs.existsSync(path.join(project, '.snapx-studio', 'import.json'));
    if (!project || !path.isAbsolute(project) || (!manifest && !importState))
      throw Error('SX_MCP_PROJECT must point to a SnapX split project');
    fs.writeFileSync(last, project);
  }
  const saved = fs.existsSync(last) && fs.readFileSync(last, 'utf8');
  let session;
  try { session = await drafts.resume(); }
  catch (error) {
    if (error.code !== 'SX_SESSION_INVALID') throw error;
    log(error.message);
    const choices = error.candidates;
    if (verify) throw error;
    const action = await dialog.showMessageBox({ type:'warning',message:'上次的未命名作品记录已损坏',
      detail:`${error.message}\n已找到 ${choices.length} 个私有作品。原记录会保留，选择目录时请核对作品。`,
      buttons:[choices.length === 1 ? '恢复唯一的私有作品' : '选择私有作品目录…','打开空白作品','退出'],
      defaultId:0,cancelId:2 });
    if (action.response === 2) return app.quit();
    if (action.response === 0) {
      if (choices.length === 1) session = choices[0];
      else {
        const picked = await dialog.showOpenDialog({ title:'选择未命名作品',defaultPath:drafts.root,properties:['openDirectory'] });
        if (picked.canceled) return app.quit();
        session = picked.filePaths[0];
      }
      if (!session || !await drafts.owns(session)) throw Error('所选目录不属于未命名作品，会话记录已保留');
    } else session = await drafts.create();
    await fs.promises.copyFile(drafts.pointer,path.join(drafts.root,`damaged-${randomUUID()}.json`));
    await drafts.select(session);
  }
  let root = session || (saved && path.isAbsolute(saved) && fs.existsSync(saved) ? saved : sample);
  try {
    await drafts.hydrate(root);
  } catch (error) {
    if (!session) throw error;
    log('未命名作品恢复失败：' + error.message);
    const detail = `${error.message}\n\n原作品和恢复记录保留在：\n${session}\n\n可选择打开空白作品，之后通过「打开」找回原目录。`;
    const response = verify ? 0 : (await dialog.showMessageBox({ type: 'warning',
      message: '上次的未命名作品暂时无法恢复', detail,
      buttons: ['打开空白作品', '退出'], defaultId: 0, cancelId: 1 })).response;
    if (response !== 0) return app.quit();
    root = await drafts.create();
    await fs.promises.copyFile(drafts.pointer, path.join(drafts.root, `previous-${randomUUID()}.json`));
  }
  const token = randomUUID(),
    preferred = Number(fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8')) || 0;
  const port = await backend(root, preferred, token).catch((e) => {
    if (!preferred) throw e;
    return backend(root, 0, token);
  });
  fs.writeFileSync(portFile, String(port));
  const url = 'http://127.0.0.1:' + port;
  win = new BrowserWindow({
    title: 'SnapX Studio',
    show: false,
    width: 1440,
    height: 900,
    minWidth: 720,
    minHeight: 500,
    backgroundColor: '#1e1e1e',
    webPreferences: {
      preload: path.join(__dirname, 'locale.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: !verify,
    },
  });
  const wc = win.webContents;
  wc.session.webRequest.onBeforeSendHeaders((details, done) => {
    const u = new URL(details.url);
    if (
      verify &&
      process.argv.includes('--corpus') &&
      /^(?:http|ws)s?:$/.test(u.protocol) &&
      u.host !== '127.0.0.1:' + port
    )
      return done({ cancel: true });
    if (
      u.host === '127.0.0.1:' + port &&
      ['http:', 'ws:'].includes(u.protocol) &&
      details.webContentsId === wc.id
    ) {
      details.requestHeaders['X-SnapX-Session'] = token;
      delete details.requestHeaders['x-snapx-component'];
      delete details.requestHeaders['X-SnapX-Component'];
      if (components.id) details.requestHeaders['X-SnapX-Component'] = components.id;
    }
    done({ requestHeaders: details.requestHeaders });
  });
  // Keep the editor in this window. Hand confirmed web links to the OS only.
  let confirmingLink = false;
  wc.setWindowOpenHandler(({ url: href, postBody }) => {
    const deny = { action: 'deny' };
    if (confirmingLink || postBody || !href || !wc.getURL().startsWith(url + '/')) return deny;
    let link;
    try { link = new URL(href); } catch { return deny; }
    if (!['http:', 'https:'].includes(link.protocol) || link.origin === url ||
        link.username || link.password) return deny;
    confirmingLink = true;
    setImmediate(async () => {
      try {
        if (win.isDestroyed()) return;
        const { response } = await dialog.showMessageBox(win, {
          type: 'question', message: '在默认浏览器中打开 ' + link.host + '？', detail: link.href,
          buttons: ['打开', '取消'], defaultId: 1, cancelId: 1,
        });
        if (response === 0 && !win.isDestroyed()) await require('electron').shell.openExternal(link.href);
      } catch {
        if (!win.isDestroyed()) dialog.showErrorBox('无法打开链接', '请检查默认浏览器设置，或复制网址到浏览器。');
      } finally { confirmingLink = false; }
    });
    return deny;
  });
  wc.on('will-navigate', (event, to) => {
    if (new URL(to).origin !== url) event.preventDefault();
  });
  wc.on('console-message', ({ level, message }) => {
    if (level === 'error') log(message);
  });
  wc.on('did-finish-load', async () => {
    try {
      const u = new URL(wc.getURL()),
        folder = decodeURIComponent(u.hash.slice(1));
      if (u.origin === url && path.isAbsolute(folder) && fs.existsSync(folder)) {
        await drafts.select(folder);
        if (!await drafts.owns(folder)) fs.writeFileSync(last, folder);
      }
    } catch (e) {
      log(e);
    }
  });
  let checking = false,
    permitted = false;
  const js = (script) => wc.executeJavaScript(script, true);
  wc.on('will-prevent-unload', (event) => {
    if (permitted) event.preventDefault();
  });
  win.on('close', async (event) => {
    if (permitted || wc.isCrashed() || !wc.getURL()) return;
    event.preventDefault();
    if (checking || components.busy) return;
    checking = true;
    try {
      const suspended = await js('window.sxStudio?.suspend?.()');
      const dirty = suspended ? await js('sxStudio.externalDirty()') : await js('window.sxStudio?.dirty()');
      if (dirty === 'review') return;
      if (dirty) {
        const { response } = await dialog.showMessageBox(win, {
          type: 'question',
          message: suspended ? '退出前保存其他已修改的文件吗？未命名作品已私有暂存。' : '退出前保存所有已修改的文件吗？',
          buttons: ['全部保存', '取消', '放弃更改'],
          defaultId: 0,
          cancelId: 1,
        });
        if (response === 1) return;
        if (response === 2) await js(suspended ? 'sxStudio.saveExternal(true)' : 'window.sxStudio?.discard?.()');
        if (response === 0 && !(await js(suspended ? 'sxStudio.saveExternal()' : 'sxStudio.save()'))) throw Error('仍有文件未保存，已取消退出。');
      }
      await js('window.sxStudio?.store()');
      await wc.session.flushStorageData();
      permitted = true;
      win.close();
    } catch (e) {
      log(e);
      if (verify) app.exit(1);
      else dialog.showErrorBox('无法安全退出', e.message);
    } finally {
      checking = false;
    }
  });
  require('./agent/model.cjs').install(win, url, data);
  require('./storage/host.cjs')(win, url, verify, data);
  require('./input-source.cjs').installInputSource(win, data, verify);
  const runtimeControl = components.attach(win);
  const agent = require('./agent/host.cjs')(win, url, verify, data);
  require('./menu.cjs')(win, runtimeControl, agent);
  const flags = [verify && 'verify', root === sample && 'sample'].filter(Boolean).join('&');
  await win.loadURL(url + '/' + (flags ? '?' + flags : '') + '#' + encodeURI(root).replace(/#/g, '%23'));
  if (!verify) {
    win.show();
    return;
  }
  if (mcpServer) {
    const approval = process.argv.includes('--auto-approve') ? 'auto' : 'required';
    await js(`window.sxMcpApprovalMode=${JSON.stringify(approval)}`);
  }
  if (agent.test) {
    for (let i = 0; i < 280 && !(await js('!!window.snapxProject')); i++)
      await new Promise((r) => setTimeout(r, 125));
    await agent.start();
  }
  if (mcpServer) {
    // Keep the hidden renderer alive while the external MCP client works.
    // The parent can terminate this process; no window interaction is needed.
    await new Promise(() => {});
  }
  await require('./probe.cjs')(win, js, data, runtimeControl);
}
app
  .whenReady()
  .then(main)
  .catch((e) => {
    log(e);
    console.error(e);
    if (!verify) dialog.showErrorBox('SnapX Studio', e.message);
    server?.kill();
    app.exit(1);
  });
