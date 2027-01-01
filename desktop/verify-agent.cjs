const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  cp = require('node:child_process'),
  assert = require('node:assert/strict');
const { Directory, loadFile, fromZip } = require('./storage/project.cjs');
async function test() {
  const coin = process.argv.includes('--coin');
  const dir = fs.mkdtempSync(path.join(process.env.SX_RESULTS_PARENT || os.tmpdir(), 'sx-mcp-'));
  const file = (p) => path.join(dir, p);
  console.log('SNAPX MCP', dir);
  const app =
    process.env.SX_PACKAGE_PATH ||
    path.resolve(__dirname, '../release/SnapX Studio ' + require('./package.json').version + '.app');
  const input = path.resolve(__dirname, coin ? 'example-game/starter.sb3' : '../dawn.sb3');
  const original = fs.readFileSync(input);
  fs.mkdirSync(file('project'));
  fs.writeFileSync(file('.snapx-verify'), '');
  fs.writeFileSync(file('workspace'), file('project'));
  await new Directory(file('project')).prepare({
    ...(await loadFile(input)),
    ...(coin ? { title: '落日捞金' } : {}),
  });
  if (coin) {
    fs.copyFileSync(path.join(__dirname, 'example-game/sources.json'), file('sources.json'));
    fs.writeFileSync(
      file('steps.json'),
      process.env.SX_GAME_STEPS ||
        JSON.stringify([
          { waitMs: 400, capture: true },
          { key: 'space', down: true, waitMs: 150 },
          { key: 'space', down: false, waitMs: 900, capture: true },
          { key: 'right', down: true, waitMs: 520 },
          { key: 'right', down: false, waitMs: 1000 },
        ]),
    );
  }
  cp.execFileSync(
    path.join(app, 'Contents/MacOS/Electron'),
    [
      '--verify',
      '--split',
      '--corpus',
      '--agent-bridge',
      ...(coin ? ['--coin'] : []),
      ...(process.argv.includes('--workbench') ? ['--workbench'] : []),
    ],
    { env: { ...process.env, SX_TEST_DIRECTORY: dir }, stdio: 'inherit', timeout: 115000 },
  );
  fs.accessSync(file('mcp-ok.json'));
  assert.deepEqual(original, fs.readFileSync(input));
  const { scene } = await fromZip(fs.readFileSync(file('delivered.sb3')));
  if (!coin) {
    const s = scene.targets.find((t) => t.name === '晨舟');
    assert.equal(s.x, 47);
    assert.equal(s.y, -32);
    assert.ok(Object.values(s.blocks).some((b) => b.opcode === 'event_whenkeypressed'));
  }
  console.log('SNAPX PASS', dir, scene.targets.length);
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
