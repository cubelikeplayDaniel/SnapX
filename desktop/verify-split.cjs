const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { execFileSync: exec } = require('node:child_process');
const { Directory, loadFile, fromZip } = require('./storage/project.cjs');
const assert = require('node:assert/strict');
const app = process.env.SX_PACKAGE_PATH || path.resolve(__dirname, '../release/SnapX Studio 0.5.3.app');
const preview = path.resolve(__dirname, '../release/studio-0.5.3-preview');
async function check(source, runs, label) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-split-'));
  console.log(label, data);
  const root = path.join(data, 'project');
  fs.mkdirSync(root);
  fs.mkdirSync(preview, { recursive: true });
  fs.writeFileSync(path.join(data, '.snapx-verify'), '');
  fs.writeFileSync(path.join(data, 'workspace'), root);
  const original = source && fs.readFileSync(source);
  await new Directory(root).prepare(
    source ? await loadFile(source) : { title: '未命名', text: '舞台 {\n}\n\n角色 角色1 {\n}\n' },
  );
  for (const args of runs)
    exec(path.join(app, 'Contents/MacOS/Electron'), ['--verify', '--split', ...args], {
      env: { ...process.env, SX_TEST_DIRECTORY: data },
      stdio: 'inherit',
      timeout: 90000,
    });
  if (source) assert.deepEqual(fs.readFileSync(source), original);
  if (runs.flat().includes('--roundtrip')) {
    const before = await fromZip(original),
      after = await fromZip(fs.readFileSync(path.join(data, 'delivered.sb3')));
    assert.deepEqual(after.scene, before.scene);
    for (const f of Object.values(before.zip.files))
      if (!f.dir && f.name !== 'project.json')
        assert.deepEqual(await after.zip.file(f.name).async('nodebuffer'), await f.async('nodebuffer'));
  }
  if (label === 'roles')
    exec(process.execPath, [
      path.resolve(__dirname, '../../SnapX/scratch-gui/snapx-project.mjs'),
      'build',
      root,
      path.join(data, 'check.snapx'),
      '--strict-sources',
    ]);
  for (const file of fs.readdirSync(data))
    if (file.endsWith('.png')) fs.copyFileSync(path.join(data, file), path.join(preview, label + '-' + file));
  fs.rmSync(data, { recursive: true, force: true });
}
async function run() {
  const dawn = path.resolve(__dirname, '../dawn.sb3');
  await check(dawn, [[], ['--resume']], 'dawn');
  await check(dawn, [['--roles']], 'roles');
  await check(dawn, [['--agent']], 'agent');
  await check(dawn, [['--crash'], ['--recover']], 'recovery');
  await check(null, [['--new'], ['--defaults']], 'new');
  await check(path.resolve(__dirname, '../release/起跳.sxproj'), [['--old']], 'legacy');
  for (const [i, file] of process.argv.slice(2).entries())
    await check(file, [['--roundtrip'], ['--roundtrip']], 'native-' + i);
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
