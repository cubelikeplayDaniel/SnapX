const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  { execFileSync: exec } = require('node:child_process'),
  { isDeepStrictEqual: equal } = require('node:util'),
  { createHash } = require('node:crypto');
const { Directory, loadFile, fromZip } = require('./storage/project.cjs');
const hash = (v) => createHash('sha256').update(v).digest('hex');
const app =
  process.env.SX_PACKAGE_PATH ||
  path.resolve(__dirname, '../release/SnapX Studio ' + require('./package.json').version + '.app');
async function compare(before, output, edited) {
  const { scene, zip } = await fromZip(output),
    problems = [];
  if (edited) {
    const t = scene.targets.find((t) => !t.isStage),
      added = Object.entries(t.blocks).filter(
        ([id, b]) =>
          !Object.hasOwn(before.scene.targets.find((x) => x.name === t.name)?.blocks || {}, id) &&
          b.topLevel &&
          b.opcode === 'control_wait' &&
          String(b.inputs.DURATION?.[1]?.[1]) === '271828',
      );
    if (added.length !== 1) problems.push('expected one edited stack: ' + added.length);
    else delete t.blocks[added[0][0]];
  }
  function diff(x, y, k) {
    if (problems.length >= 12 || x === y) return;
    if (Array.isArray(x) && Array.isArray(y)) {
      if (x.length !== y.length) problems.push(k + '.length: ' + x.length + ' -> ' + y.length);
      for (let i = 0; i < Math.min(x.length, y.length) && problems.length < 12; i++)
        if (x[i] !== y[i]) diff(x[i], y[i], k + '.' + i);
      return;
    }
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) {
      for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
        diff(x[key], y[key], k + '.' + key);
        if (problems.length >= 12) break;
      }
    } else
      problems.push(
        k +
          ': ' +
          [x, y]
            .map((s) => (Array.isArray(s) ? 'array(' + s.length + ')' : String(s).slice(0, 60)))
            .join(' -> '),
      );
  }
  diff(before.scene, scene, 'project');
  const names = (z) =>
    Object.values(z.files)
      .filter((f) => !f.dir && f.name !== 'project.json')
      .map((f) => f.name)
      .sort();
  diff(names(before.zip), names(zip), 'entries');
  let matched = 0;
  for (const k of names(before.zip))
    if (
      zip.file(k) &&
      equal(await zip.file(k).async('nodebuffer'), await before.zip.file(k).async('nodebuffer'))
    )
      matched++;
    else problems.push('asset: ' + k);
  return { matched, problems };
}
async function suite() {
  if (process.argv.length < 3) throw Error('verify-corpus.cjs <project.sb3> ...');
  const dest = fs.mkdtempSync(path.join(process.env.SX_RESULTS_PARENT || os.tmpdir(), 'sx-corpus-'));
  console.log(dest);
  const cases = [],
    seen = new Set();
  for (const f of process.argv.slice(2)) {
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
        exec(path.join(app, 'Contents/MacOS/Electron'), ['--verify', '--split', '--corpus', ...args], {
          env: { ...process.env, SX_TEST_DIRECTORY: data },
          stdio: ['ignore', fd, fd],
          timeout: 300000,
          killSignal: 'SIGKILL',
        });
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
      const delivery = local('delivered.sb3');
      r.edited = await compare(before, fs.readFileSync(delivery), true);
      const fresh = local('fresh');
      await prepare(fresh, delivery);
      launch(fresh, ['--reimport']);
      for (const [k, b] of [
        ['original', dir],
        ['reimport', fresh],
      ])
        r[k] = JSON.parse(fs.readFileSync(path.join(b, k + '.json')));
    } catch (e) {
      r.error = [e.code, e.signal, e.status, e.message].filter(Boolean).join(' ').slice(0, 280);
    }
    try {
      if (fs.existsSync(local('untouched.sb3')))
        r.untouched = await compare(await fromZip(source), fs.readFileSync(local('untouched.sb3')), false);
    } catch (e) {
      r.error = e.message;
    }
    r.unchanged = hash(fs.readFileSync(f)) === r.sha;
    r.seconds = +((Date.now() - begin) / 1000).toFixed(1);
    r.steps = fs.existsSync(local('steps')) ? fs.readFileSync(local('steps'), 'utf8').trim().split('\n') : [];
    r.pass = !!(
      !r.error &&
      r.unchanged &&
      r.reimport &&
      !r.edited?.problems.length &&
      r.untouched?.problems.length === 0
    );
    fs.writeFileSync(path.join(dest, 'cases.json'), JSON.stringify(cases, null, 2));
    console.log(
      r.pass ? 'PASS' : 'FAIL',
      r.name,
      r.seconds,
      r.steps.at(-1),
      r.untouched?.problems[0] || '',
      r.edited?.problems[0] || '',
    );
    if (!r.pass) process.exitCode = 1;
  }
}
suite().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
