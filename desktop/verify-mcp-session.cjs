// End-to-end MCP smoke test: stdio client -> packaged Electron -> real split project.
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { Directory, loadFile, fromZip } = require('./storage/project.cjs');
const PNG_FIXTURE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwmPDhPwAFVAKwEfEXaAAAAABJRU5ErkJggg==';

const app =
  process.env.SX_PACKAGE_PATH ||
  path.resolve(__dirname, '../release/SnapX Studio ' + require('./package.json').version + '.app');
const project = process.env.SX_MCP_PROJECT;
const entry = process.env.SX_MCP_ENTRY || path.join(app, 'Contents/Resources/app/agent/mcp.bundle.cjs');
let tempProject;
let output;
async function makeProject() {
  tempProject = fs.mkdtempSync(path.join(process.env.SX_RESULTS_PARENT || os.tmpdir(), 'snapx-mcp-project-'));
  const root = path.join(tempProject, 'project');
  if (project) {
    fs.cpSync(project, root, { recursive: true });
    return root;
  }
  fs.mkdirSync(root);
  output = fs.mkdirSync(path.join(tempProject, 'delivery'), { recursive: true });
  await new Directory(root).prepare(await loadFile(path.resolve(__dirname, '../dawn.sb3')));
  return root;
}
async function run() {
const root = await makeProject();
const args = [entry, '--project', root, ...(!project ? ['--auto-approve', '--output-dir', output] : [])];
const child = cp.spawn(process.execPath, args, {
  cwd: path.dirname(entry),
  stdio: ['pipe', 'pipe', 'inherit'],
  env: process.env,
});
const input = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
const pending = new Map();
const closed = new Promise((resolve) => child.once('close', (code, signal) => {
  for (const { reject } of pending.values()) reject(Error(`MCP 提前关闭: ${code ?? signal}`));
  pending.clear();
  resolve({ code, signal });
}));
let nextId = 1;
input.on('line', (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch (e) {
    for (const { reject } of pending.values()) reject(e);
    pending.clear();
    return;
  }
  if (message && Object.hasOwn(message, 'id') && pending.has(message.id)) {
    const item = pending.get(message.id);
    pending.delete(message.id);
    item.resolve(message);
  }
});
child.once('error', (e) => {
  for (const { reject } of pending.values()) reject(e);
  pending.clear();
});
function send(method, params, notify = false) {
  const id = notify ? undefined : nextId++;
  const message = { jsonrpc: '2.0', method };
  if (!notify) message.id = id;
  if (params !== undefined) message.params = params;
  child.stdin.write(JSON.stringify(message) + '\n');
  if (notify) return Promise.resolve(null);
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
async function call(name, args) {
  const response = await send('tools/call', { name, arguments: args });
  assert.equal(response.error, undefined, JSON.stringify(response));
  assert.equal(response.result?.isError, undefined, JSON.stringify(response));
  const text = response.result?.content?.find((x) => x.type === 'text')?.text;
  assert.ok(text, JSON.stringify(response));
  return JSON.parse(text);
}
async function main() {
  const malformedInit = await send('initialize', {
    protocolVersion: '2099-12-31',
    capabilities: {},
  });
  assert.equal(malformedInit.error?.code, -32602, JSON.stringify(malformedInit));
  const init = await send('initialize', {
    protocolVersion: '2099-12-31',
    capabilities: {},
    clientInfo: { name: 'snapx-mcp-smoke', version: '1.0.0' },
  });
  assert.equal(init.result?.protocolVersion, '2025-11-25', JSON.stringify(init));
  await send('notifications/initialized', undefined, true);

  const listed = await send('tools/list');
  assert.equal(listed.error, undefined, JSON.stringify(listed));
  assert.ok(listed.result?.tools?.some((x) => x.name === 'snapx_save'));
  assert.ok(listed.result?.tools?.some((x) => x.name === 'snapx_export'));

  const projectInfo = await call('snapx_list', {});
  assert.ok(projectInfo.projectId);
  assert.equal(typeof projectInfo.version, 'number');
  const base = { projectId: projectInfo.projectId };
  const symbols = await call('snapx_symbols', base);
  assert.ok(symbols && typeof symbols === 'object');

  // Exercise the same bitmap-costume loading path that used to fail in the
  // isolated VM. Keep this mutation confined to the temporary dawn.sb3 copy.
  let version = projectInfo.version;
  if (!project) {
    const bitmapSprite = await call('snapx_create_sprite', {
      ...base,
      version: projectInfo.version,
      name: 'MCP PNG smoke',
      png: PNG_FIXTURE,
    });
    assert.ok(bitmapSprite.id && bitmapSprite.version > projectInfo.version);
    version = bitmapSprite.version;
  }
  const target = projectInfo.units.find((x) => x.name !== null) || projectInfo.units[0];
  assert.ok(target?.id);
  const validation = await call('snapx_validate', {
    ...base,
    id: target.id,
    text: '舞台 {\n}',
  });
  assert.ok(validation && typeof validation === 'object');
  const run = await call('snapx_run', { ...base, steps: [{ waitMs: 120, capture: true }] });
  assert.ok(Array.isArray(run.frames) && run.frames.length >= 1);
  assert.ok(run.frames.some((x) => x.image));
  let artifactPath;
  if (!project) {
    for (const tool of ['snapx_save', 'snapx_export']) {
      const stale = await send('tools/call', { name: tool, arguments: { ...base, version: projectInfo.version } });
      assert.equal(stale.result?.isError, true, JSON.stringify(stale));
      assert.match(stale.result.content[0].text, /工程版本已改变/);
    }
    const saved = await call('snapx_save', { ...base, version });
    assert.deepEqual(saved, { ...base, version, dirty: false });
    const exported = await call('snapx_export', { ...base, version });
    assert.equal(exported.exported, true);
    assert.equal(exported.version, version);
    artifactPath = exported.artifactPath;
    assert.ok(artifactPath && !path.relative(await fs.promises.realpath(output), artifactPath).startsWith('..'));
  }

  const bad = await send('tools/call', { name: 'snapx_does_not_exist', arguments: {} });
  assert.equal(bad.error?.code, -32602, JSON.stringify(bad));
  child.stdin.end();
  const exit = await closed;
  assert.equal(exit.code, 0, JSON.stringify(exit));
  if (artifactPath) {
    const reopened = await fromZip(fs.readFileSync(artifactPath));
    assert.ok(reopened.scene.targets.some((t) => t.name === 'MCP PNG smoke' && t.costumes[0].dataFormat === 'png'));
    console.log('SB3 DELIVERY PASS', 'reopened after MCP process exit');
  }
  console.log('MCP SESSION PASS', projectInfo.projectId, projectInfo.version, root);

  // Independent interoperability check with the official MCP TypeScript
  // client SDK, rather than only a handwritten JSON-RPC peer.
  const [{ Client }, { StdioClientTransport }] = await Promise.all([
    import('@modelcontextprotocol/client'),
    import('@modelcontextprotocol/client/stdio'),
  ]);
  const sdkTransport = new StdioClientTransport({
    command: process.execPath,
    args: [entry, '--project', root, '--auto-approve'],
    cwd: path.dirname(entry),
    stderr: 'inherit',
  });
  const sdk = new Client({ name: 'snapx-official-sdk-smoke', version: '1.0.0' }, { versionNegotiation: { mode: 'legacy' } });
  try {
    await sdk.connect(sdkTransport);
    const sdkTools = await sdk.listTools();
    assert.ok(sdkTools.tools.some((x) => x.name === 'snapx_run'));
    assert.ok(sdkTools.tools.every((x) => x.inputSchema?.type === 'object'));
    assert.equal(sdkTools.tools.find((x) => x.name === 'snapx_apply')?.annotations?.destructiveHint, true);
    assert.equal(sdkTools.tools.find((x) => x.name === 'snapx_read')?.annotations?.readOnlyHint, true);
    const sdkRun = await sdk.callTool({
      name: 'snapx_run',
      arguments: { projectId: projectInfo.projectId, steps: [{ waitMs: 120, capture: true }] },
    });
    assert.equal(sdkRun.isError, undefined, JSON.stringify(sdkRun));
    assert.ok(sdkRun.content.some((x) => x.type === 'image'), 'SDK client receives PNG image content');
    assert.ok(Array.isArray(sdkRun.structuredContent?.frames), 'SDK client receives structured run state');
    assert.ok(sdkRun.structuredContent.frames.some((x) => x.image === 1 && !x.png), 'frame metadata references the MCP image block');
    const [sdkSymbols, sdkCheck] = await Promise.all([
      sdk.callTool({ name: 'snapx_symbols', arguments: { projectId: projectInfo.projectId } }),
      sdk.callTool({ name: 'snapx_check', arguments: { projectId: projectInfo.projectId } }),
    ]);
    assert.equal(sdkSymbols.isError, undefined, JSON.stringify(sdkSymbols));
    assert.equal(sdkCheck.isError, undefined, JSON.stringify(sdkCheck));
    assert.ok(sdkSymbols.structuredContent && typeof sdkSymbols.structuredContent === 'object');
    const sdkBad = await sdk.callTool({ name: 'snapx_run', arguments: {} });
    assert.equal(sdkBad.isError, true, JSON.stringify(sdkBad));
    console.log('OFFICIAL MCP SDK PASS', sdkTools.tools.length, 'tools, structured state, PNG frame, concurrent calls, tool error result');
  } finally {
    await sdk.close();
  }
  const modernTransport = new StdioClientTransport({
    command: process.execPath,
    args: [entry, '--project', root, '--auto-approve'],
    cwd: path.dirname(entry),
    stderr: 'inherit',
  });
  const modern = new Client(
    { name: 'snapx-modern-sdk-smoke', version: '1.0.0' },
    { versionNegotiation: { mode: { pin: '2026-07-28' } } },
  );
  try {
    await modern.connect(modernTransport);
    const modernTools = await modern.listTools();
    assert.equal(modernTools.tools.length, 17);
    const modernList = await modern.callTool({ name: 'snapx_list', arguments: {} });
    assert.ok(modernList.structuredContent?.projectId);
    console.log('MODERN MCP SDK PASS', modernTools.tools.length, 'tools, structured output');
  } finally {
    await modern.close();
  }
}
try {
  await main();
} finally {
  child.stdin.end();
  await closed;
}
}
run().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exitCode = 1;
}).finally(() => {
  if (tempProject) fs.rmSync(tempProject, { recursive: true, force: true });
});
