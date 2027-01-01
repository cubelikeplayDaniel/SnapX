// All interaction takes place in disposable Electron profiles, with the real bundled renderer.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { Directory, loadFile } = require('./storage/project.cjs');
const app =
  process.env.SX_PACKAGE_PATH ||
  path.resolve(__dirname, '../release/SnapX Studio ' + require('./package.json').version + '.app');
const out = fs.mkdtempSync(path.join(process.env.SX_RESULTS_PARENT || os.tmpdir(), 'tools-'));
console.log(out);
async function check(label, source, runs) {
  const data = path.join(out, label);
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, '.snapx-verify'), '');
  const original = source && fs.readFileSync(source);
  if (source) {
    const root = path.join(data, 'project');
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(data, 'workspace'), root);
    await new Directory(root).prepare(await loadFile(source));
  }
  for (const args of runs)
    execFileSync(
      path.join(app, 'Contents/MacOS/Electron'),
      ['--verify', ...(source ? ['--split', '--studio-tools', '--corpus'] : ['--geometry']), ...args],
      { env: { ...process.env, SX_TEST_DIRECTORY: data }, stdio: 'inherit', timeout: 120000 },
    );
  if (original) assert.deepEqual(fs.readFileSync(source), original);
}
(async () => {
  if (!process.argv.includes('--no-blocks')) await check('geometry', null, [[], ['--resume']]);
  if (!process.argv.includes('--only-blocks')) {
    await check('dawn', path.resolve(__dirname, '../dawn.sb3'), [[], ['--reopen']]);
    const eventProject = process.argv.slice(2).find((f) => f.endsWith('.sb3'));
    if (eventProject) await check('events', eventProject, [['--events']]);
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
