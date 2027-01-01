const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  { execFileSync: exec } = require('node:child_process'),
  { createHash } = require('node:crypto');
const { Directory, loadFile, fromZip } = require('./storage/project.cjs');
const compareUsage = require('./usage-export.cjs');
const hash = (v) => createHash('sha256').update(v).digest('hex');
const app =
  process.env.SX_PACKAGE_PATH ||
  path.resolve(__dirname, '../release/SnapX Studio ' + require('./package.json').version + '.app');
async function suite() {
  const pose = process.argv[2] === '--pose';
  const session = process.argv[2] === '--session';
  const comment = process.argv[2] === '--comment';
  const inputs = process.argv.slice(pose || session || comment ? 3 : 2);
  if (comment && inputs.length) throw Error('--comment uses a private copy of dawn.sb3; no arguments');
  if (!comment && !inputs.length) throw Error('verify-usage.cjs <project.sb3> ...');
  const dest = fs.mkdtempSync(path.join(process.env.SX_RESULTS_PARENT || os.tmpdir(), 'sx-usage-'));
  console.log(dest);
  if (comment) {
    const { scene, zip } = await fromZip(fs.readFileSync(path.join(__dirname, '../dawn.sb3')));
    const target = scene.targets[1];
    target.blocks.h.comment = 'sx-drag';
    target.comments = { 'sx-drag': {
      blockId: 'h', text: '拖动这条注释', x: 275, y: 45, width: 166, height: 85, minimized: false,
    } };
    zip.file('project.json', JSON.stringify(scene));
    const fixture = path.join(dest, 'bubble.sb3');
    fs.writeFileSync(fixture, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    inputs.push(fixture);
  }
  const cases = [],
    seen = new Set();
  for (const f of inputs) {
    const begin = Date.now(),
      r = { name: path.basename(f) },
      source = fs.readFileSync(f);
    r.sha = hash(source);
    if (seen.has(r.sha)) continue;
    seen.add(r.sha);
    cases.push(r);
    const dir = path.join(dest, r.sha.slice(0, 12)),
      local = (k) => path.join(dir, k);
    fs.mkdirSync(dir);
    const launch = (data, args = []) => {
      const fd = fs.openSync(local('run.log'), 'a');
      try {
        exec(
          path.join(app, 'Contents/MacOS/Electron'),
          [
            '--verify',
            '--split',
            '--corpus',
            '--usage',
            ...(pose || session || comment ? [process.argv[2]] : []),
            ...args,
          ],
          {
            env: { ...process.env, SX_TEST_DIRECTORY: data },
            stdio: ['ignore', fd, fd],
            timeout: 300000,
            killSignal: 'SIGKILL',
          },
        );
      } finally {
        fs.closeSync(fd);
      }
    };
    const prepare = async (data, file) => {
      const root = path.join(data, 'project');
      fs.mkdirSync(root, { recursive: true });
      fs.writeFileSync(path.join(data, '.snapx-verify'), '');
      fs.writeFileSync(path.join(data, 'workspace'), root);
      await new Directory(root).prepare(await loadFile(file));
    };
    try {
      const before = await fromZip(source);
      r.blocks = before.scene.targets.reduce((n, t) => n + Object.keys(t.blocks).length, 0);
      r.targets = before.scene.targets.length;
      await prepare(dir, f);
      launch(dir);
      launch(dir, ['--reopen']);
      const output = await fromZip(fs.readFileSync(local('delivered.sb3')));
      const { scene } = output;
      if (comment) {
        const { after } = JSON.parse(fs.readFileSync(local('motion.json')));
        r.postcheck = await compareUsage.comment(before, output, after);
      } else if (session) {
        r.session = JSON.parse(fs.readFileSync(local('session.json')));
        if (
          r.sha === '5c176bdfc4e69e2f929c2e171aea6574717bfb53e9604b42a6ae5d3de61c60ad' &&
          (r.session.running !== -144 || r.session.afterKey !== 128 || r.session.backdrop !== 1)
        )
          throw Error('晨光：启动位置、空格后的信舟位置或背景不符');
        r.postcheck = await compareUsage.session(before, output, r.session);
      } else {
        const edited = scene.targets.find((t) => t.name === 'SXquick662');
        if (
          !edited ||
          scene.targets.length !== r.targets ||
          !Object.values(edited.blocks).some(
            (b) => b.opcode === 'control_wait' && String(b.inputs?.DURATION?.[1]?.[1]) === '41327',
          )
        )
          throw Error('export missing edited sprite or duration');
        if (pose) {
          const prior = before.scene.targets.find((t) => !t.isStage);
          if (edited.x !== 73 || edited.y !== prior.y)
            throw Error(
              'expected manually saved x=73, original y=' + prior.y + ', got ' + edited.x + ', ' + edited.y,
            );
          r.savedPosition = [edited.x, edited.y];
        }
        r.geometry = JSON.parse(fs.readFileSync(local('geometry.json')));
        r.postcheck = await compareUsage(before, output, pose);
      }
      r.reopened = true;
    } catch (e) {
      r.error = e.message.slice(0, 240);
    }
    r.seconds = +((Date.now() - begin) / 1000).toFixed(1);
    r.unchanged = hash(fs.readFileSync(f)) === r.sha;
    r.steps = fs.existsSync(local('steps')) ? fs.readFileSync(local('steps'), 'utf8').trim().split('\n') : [];
    r.pass = !!(r.reopened && r.unchanged && !r.error);
    fs.writeFileSync(path.join(dest, 'cases.json'), JSON.stringify(cases, null, 2));
    console.log(r.pass ? 'PASS' : 'FAIL', r.name, r.steps.at(-1));
    if (!r.pass) process.exitCode = 1;
  }
}
suite().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
