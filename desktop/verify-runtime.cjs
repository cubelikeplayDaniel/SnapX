// Only exercise disposable project copies in a hidden window.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  cp = require('node:child_process'),
  assert = require('node:assert/strict');
const { Directory, loadFile } = require('./storage/project.cjs');
const app =
  process.env.SX_PACKAGE_PATH ||
  path.resolve(__dirname, '../release/SnapX Studio ' + require('./package.json').version + '.app');
const root = fs.mkdtempSync(path.join(process.env.SX_RESULTS_PARENT || os.tmpdir(), 'sx-update-'));
console.log(root);
(async () => {
  const pkg = path.resolve(process.argv[2]);
  const source = path.resolve(process.argv[3] || path.join(__dirname, '../dawn.sb3'));
  const raw = fs.readFileSync(source);
  const folder = path.join(root, 'project');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(root, '.snapx-verify'), '');
  fs.writeFileSync(path.join(root, 'workspace'), folder);
  await new Directory(folder).prepare(await loadFile(source));
  for (const extra of [[], ['--reopen']])
    cp.execFileSync(
      path.join(app, 'Contents/MacOS/Electron'),
      ['--verify', '--corpus', '--runtime-update', ...extra],
      {
        stdio: 'inherit',
        timeout: 190000,
        env: { ...process.env, SX_TEST_DIRECTORY: root, SX_TW_TEST_PACKAGE: pkg },
      },
    );
  assert.deepEqual(fs.readFileSync(source), raw);
  console.log('RUNTIME original preserved');
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
