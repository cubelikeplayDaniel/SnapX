// Build from Git source checkouts, using the existing local toolchain. No npm settings are changed.
const fs = require('node:fs'),
  path = require('node:path'),
  cp = require('node:child_process'),
  os = require('node:os');
const dir = fs.realpathSync(process.argv[2]);
const local = path.resolve(__dirname, '../../../SnapX/scratch-gui');
const git = (cwd, ...args) =>
  cp.execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 115000 }).trim();
if (
  dir === fs.realpathSync(local) ||
  git(dir, 'rev-parse', '--show-toplevel') !== dir ||
  !fs.existsSync(dir + '/src/lib/snapx/snapx-sync.js')
)
  throw Error('Use an isolated, adapted GUI');
const lock = JSON.parse(git(dir, 'show', 'HEAD:package-lock.json'));
const refs = { 'scratch-gui': git(dir, 'rev-parse', 'HEAD') };
for (const [name, p] of Object.entries(lock.packages)) {
  if (!p.resolved?.startsWith('git')) continue;
  const m = /^git\+ssh:\/\/git@github.com\/TurboWarp\/(scratch-[\w-]+)\.git#([a-f0-9]{40})$/.exec(
    p.resolved,
  );
  if (!m || name !== 'node_modules/' + m[1]) throw Error('Review new upstream dependency: ' + name);
  refs[m[1]] = m[2];
}
if (!refs['scratch-vm'] || !refs['scratch-blocks']) throw Error('Missing pinned components');
const out = path.resolve(process.argv[3]);
if (fs.existsSync(out)) throw Error('Use a new output directory');
const modules = dir + '/node_modules';
if (fs.existsSync(modules)) throw Error('Use a fresh upstream checkout');
fs.mkdirSync(modules);
// Webpack treats '!' in resolved loader paths as a separator. Keep tools inside the isolated checkout.
fs.cpSync(local + '/node_modules', modules, {
  recursive: true,
  mode: fs.constants.COPYFILE_FICLONE,
  filter: (p) => {
    const first = path.relative(local + '/node_modules', p).split(path.sep)[0];
    return !first || (!first.startsWith('.') && !refs[first]);
  },
});
const jobs = Object.entries(refs).filter(([name]) => name !== 'scratch-gui');
async function worker() {
  for (;;) {
    const job = jobs.shift();
    if (!job) return;
    const [id, sha] = job,
      src = modules + '/' + id;
    fs.mkdirSync(src);
    git(src, 'init', '-q');
    await new Promise((resolve, reject) =>
      cp.execFile(
        'git',
        [
          '-C',
          src,
          'fetch',
          '--quiet',
          '--depth=1',
          '--no-tags',
          'https://github.com/TurboWarp/' + id + '.git',
          sha,
        ],
        { timeout: 115000 },
        (err) => (err ? reject(err) : resolve()),
      ),
    );
    git(src, 'checkout', '--quiet', '--detach', sha);
    if (git(src, 'rev-parse', 'HEAD') !== sha) throw Error('Unexpected commit for ' + id);
    console.log(id, sha);
  }
}
Promise.all([worker(), worker(), worker()])
  .then(() => {
    cp.execFileSync(process.execPath, [path.join(__dirname, 'resources.cjs'), dir], { stdio: 'inherit' });
    fs.writeFileSync(dir + '/.sx-revisions.json', JSON.stringify(refs, null, 2) + '\n');
    fs.mkdirSync(out, { recursive: true });
    fs.copyFileSync(dir + '/.sx-revisions.json', out + '/revisions.json');
    cp.execFileSync(
      process.execPath,
      ['--openssl-legacy-provider', path.resolve(__dirname, '../scratch/compile.cjs'), out],
      { env: { ...process.env, SX_TW_GUI: dir }, stdio: 'inherit' },
    );
  })
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
