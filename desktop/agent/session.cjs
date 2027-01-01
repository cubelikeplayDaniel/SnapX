const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

function packagedElectron() {
  const candidates = process.platform === 'win32'
    ? [
        path.resolve(__dirname, '../../../SnapX Studio.exe'),
        path.resolve(__dirname, '../../../electron.exe'),
        path.resolve(__dirname, '../../node_modules/electron/dist/electron.exe'),
      ]
    : [
        path.resolve(__dirname, '../../../MacOS/Electron'),
        path.resolve(__dirname, '../../node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
      ];
  for (const electron of candidates) {
    if (fs.existsSync(electron)) return { electron, app: path.resolve(__dirname, '..') };
  }
  throw Error('找不到 SnapX Studio Electron；请从已打包的 SnapX Studio 中启动 MCP');
}

function stopChild(child, force = false) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    if (force && child.pid) {
      try { cp.spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); }
      catch { try { child.kill(); } catch {} }
    } else {
      try { child.kill(); } catch {}
    }
    return;
  }
  try { child.kill(force ? 'SIGKILL' : 'SIGTERM'); } catch {}
}

async function waitFor(file, child, timeout = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (child.exitCode !== null || child.signalCode !== null)
      throw Error('SnapX MCP 工作台提前退出：' + (child.exitCode ?? child.signalCode));
    if (fs.existsSync(file)) return JSON.parse(await fsp.readFile(file, 'utf8'));
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  stopChild(child, true);
  throw Error('SnapX MCP 工作台启动超时');
}

module.exports = async function startSession({ project, outputDir, autoApprove = false }) {
  if (typeof project !== 'string' || !path.isAbsolute(project)) throw Error('--project 必须是绝对路径');
  const root = await fsp.realpath(project).catch(() => null);
  const hasManifest = root && fs.existsSync(path.join(root, 'project.json'));
  const hasImport = root && fs.existsSync(path.join(root, '.snapx-studio', 'import.json'));
  if (!root || (!hasManifest && !hasImport)) throw Error('不是有效的 SnapX 分体工程：' + project);
  let output = '';
  if (outputDir !== undefined) {
    if (!path.isAbsolute(outputDir)) throw Error('--output-dir 必须是绝对路径');
    output = await fsp.realpath(outputDir);
    if (!(await fsp.stat(output)).isDirectory()) throw Error('--output-dir 必须是已存在的目录');
  }
  const { electron, app } = packagedElectron();
  const data = await fsp.mkdtemp(path.join(os.tmpdir(), 'snapx-mcp-'));
  const config = path.join(data, 'mcp.json');
  await fsp.writeFile(path.join(data, '.snapx-verify'), '');
  await fsp.writeFile(path.join(data, 'workspace'), root);
  const child = cp.spawn(electron, [app, '--mcp-server', '--split', ...(autoApprove ? ['--auto-approve'] : [])], {
    cwd: path.dirname(app),
    env: {
      ...process.env,
      SX_TEST_DIRECTORY: data,
      SX_MCP_PROJECT: root,
      SX_MCP_CONFIG: config,
      SX_MCP_OUTPUT_DIR: output,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const log = (chunk) => process.stderr.write('[snapx] ' + chunk.toString());
  child.stdout.on('data', log);
  child.stderr.on('data', log);
  let closed = false;
  let closing;
  const close = async () => {
    if (closing) return closing;
    if (closed) return;
    closed = true;
    closing = (async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = new Promise((resolve) => child.once('exit', resolve));
        stopChild(child, false);
        const graceful = await Promise.race([exited.then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 3000))]);
        if (!graceful && child.exitCode === null && child.signalCode === null) {
          const killed = new Promise((resolve) => child.once('exit', resolve));
          stopChild(child, true);
          await killed;
        }
      }
      await fsp.rm(data, { recursive: true, force: true });
    })();
    return closing;
  };
  let result;
  try {
    result = await waitFor(config, child);
  } catch (e) {
    const startupLog = await fsp.readFile(path.join(data, 'startup.log'), 'utf8').catch(() => '');
    await close();
    const detail = startupLog.trim().split('\n').slice(-24).join('\n');
    throw Error(detail ? `${e.message}\n${detail}` : e.message, { cause: e });
  }
  if (!Array.isArray(result) || result.length !== 2) {
    await close();
    throw Error('SnapX MCP 配置无效');
  }
  return { socket: result[1], close };
};
