const fs = require('node:fs'),
  net = require('node:net'),
  os = require('node:os'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { dialog, clipboard } = require('electron');
const { check } = require('./catalog.cjs');
// A capability lasts for one open project. Switching or reloading revokes it.
module.exports = function attach(win, origin, verify, data) {
  const wc = win.webContents;
  const isWin = process.platform === 'win32';
  let session;
  const local = () => !wc.isDestroyed() && new URL(wc.getURL()).origin === origin;
  function close() {
    const s = session;
    if (!s) return;
    session = undefined;
    for (const c of s.clients) c.destroy();
    s.server.close(() => {
      if (s.dir) fs.rmSync(s.dir, { recursive: true, force: true });
    });
  }
  wc.on('did-start-navigation', (_e, _url, _inPlace, main) => {
    if (main !== false) close();
  });
  wc.on('destroyed', close);
  const test = verify && (process.argv.includes('--agent-bridge') || process.argv.includes('--mcp-server'));
  async function start() {
    if (session) return session.socket;
    if (!local()) throw Error('工作台尚未就绪');
    const projectId = await wc.executeJavaScript('window.snapxProject?.list().projectId');
    if (!projectId) throw Error('请先打开分体工程');
    const dir = isWin ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-studio-'));
    const socket = isWin
      ? '\\\\.\\pipe\\snapx-studio-' + crypto.randomUUID()
      : path.join(dir, 'agent.sock');
    const s = {
      dir,
      projectId,
      clients: new Set(),
      socket,
      pending: Promise.resolve(),
    };
    if (dir && process.platform !== 'win32') fs.chmodSync(dir, 0o700);
    async function dispatch(line) {
      if (s !== session || !local()) throw Error('连接已关闭');
      const { name, args } = JSON.parse(line);
      check(name, args);
      if (name !== 'snapx_list' && args.projectId !== s.projectId) throw Error('工程已切换，请重新连接');
      const input = JSON.stringify({ name, args, projectId: s.projectId });
      return wc.executeJavaScript('window.snapxProject.external(JSON.parse(' + JSON.stringify(input) + '))');
    }
    s.server = net.createServer({ allowHalfOpen: true }, (c) => {
      s.clients.add(c);
      c.once('close', () => s.clients.delete(c));
      c.on('error', () => c.destroy());
      c.setTimeout(125000, () => c.destroy());
      let line = '';
      c.setEncoding('utf8');
      c.on('data', (chunk) => {
        line += chunk;
        if (line.length > 4100000) c.destroy();
      });
      c.once('end', () => {
        s.pending = s.pending.then(async () => {
          if (c.destroyed) return;
          try {
            const value = await dispatch(line);
            if (!c.destroyed) c.end(JSON.stringify({ value }));
          } catch (e) {
            if (!c.destroyed) c.end(JSON.stringify({ error: e.message || String(e) }));
          }
        });
      });
    });
    session = s;
    try {
      await new Promise((resolve, reject) => {
        s.server.once('error', reject);
        s.server.listen(s.socket, resolve);
      });
    } catch (e) {
      close();
      throw e;
    }
    if (test)
      fs.writeFileSync(
        process.env.SX_MCP_CONFIG || path.join(data, 'mcp.json'),
        JSON.stringify([path.join(__dirname, 'mcp.bundle.cjs'), s.socket]),
      );
    return s.socket;
  }
  async function connect() {
    try {
      const socket = await start();
      clipboard.writeText(
        JSON.stringify(
          { mcpServers: { snapx: { command: 'node', args: [path.join(__dirname, 'mcp.bundle.cjs'), socket] } } },
          null,
          2,
        ),
      );
      await dialog.showMessageBox(win, {
        message: '已复制本次工程的 MCP 配置',
        detail:
          '粘贴到本机智能体的 MCP 设置中。智能体可读取当前工程、提出修改和试跑。应用和撤销前会在编辑器内请你确认。切换工程或关闭窗口即断开。',
      });
    } catch (e) {
      await dialog.showMessageBox(win, { message: e.message });
    }
  }
  return { start, connect, close, test };
};
