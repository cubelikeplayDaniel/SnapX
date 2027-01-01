const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  cp = require('node:child_process');
const { Directory, loadFile, fromZip } = require('./storage/project.cjs');
async function run() {
  const data = fs.mkdtempSync(path.join(process.env.SX_RESULTS_PARENT || os.tmpdir(), 'sx-native-'));
  const folder = path.join(data, 'project');
  console.log('AUTO evidence', data);
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(data, '.snapx-verify'), '');
  fs.writeFileSync(path.join(data, 'workspace'), folder);
  const source = path.resolve(__dirname, '../release/起跳.sb3');
  const { zip, scene } = await fromZip(fs.readFileSync(source));
  const stage = scene.targets.find((t) => t.isStage),
    role = scene.targets.find((t) => !t.isStage);
  scene.targets = [stage, role];
  scene.monitors = [];
  scene.extensions = ['music'];
  for (const t of scene.targets)
    Object.assign(t, { blocks: {}, comments: {}, variables: {}, lists: {}, broadcasts: {} });
  Object.assign(role, { x: 0, y: 0, direction: 90, visible: true, name: '节拍测试' });
  function block(opcode, parent, next, inputs = {}) {
    return {
      opcode,
      parent,
      next,
      inputs,
      fields: {},
      shadow: false,
      topLevel: !parent,
      ...(!parent ? { x: 80, y: 80 } : {}),
    };
  }
  role.blocks = {
    green: block('event_whenflagclicked', null, 'set'),
    set: block('music_setTempo', 'green', 'move', { TEMPO: [1, [4, '120']] }),
    move: block('motion_movesteps', 'set', 'last', { STEPS: [3, 'speed', [4, '8']] }),
    speed: block('music_getTempo', 'move', null),
    last: block('motion_movesteps', 'move', null, { STEPS: [1, [4, '11']] }),
  };
  zip.file('project.json', JSON.stringify(scene));
  const sample = path.join(data, 'music.sb3');
  fs.writeFileSync(sample, await zip.generateAsync({ type: 'nodebuffer' }));
  await new Directory(folder).prepare(await loadFile(sample));
  const app =
    process.env.SX_PACKAGE_PATH ||
    path.resolve(__dirname, '../release/SnapX Studio ' + require('./package.json').version + '.app');
  for (const args of [[], ['--resume'], ['--resume', '--legacy-native']]) {
    if (args.includes('--legacy-native')) {
      // Emulate 0.5.1's projection, keeping the valid SB3 graph on disk.
      const statePath = path.join(folder, '.snapx-studio/state.json');
      const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      const unit = state.units.find((u) => u.name === '节拍测试');
      unit.baseline = unit.synced = unit.synced
        .replace('扩展.music_setTempo(96)', '未知 { 操作码: "music_setTempo", id: "oldID" }')
        .replace('移动(扩展.music_getTempo())', '移动(10)');
      fs.writeFileSync(path.join(folder, unit.path), unit.synced);
      fs.writeFileSync(statePath, JSON.stringify(state));
    }
    cp.execFileSync(
      path.join(app, 'Contents/MacOS/Electron'),
      ['--verify', '--split', '--native-blocks', ...args],
      {
        env: { ...process.env, SX_TEST_DIRECTORY: data },
        stdio: 'inherit',
        timeout: 85000,
      },
    );
    fs.accessSync(
      path.join(
        data,
        'verified-' + (args.length === 2 ? 'legacy' : args.length ? 'reopen' : 'edit') + '.json',
      ),
    );
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
