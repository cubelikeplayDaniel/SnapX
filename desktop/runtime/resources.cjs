// Match the parser's nested registry dependencies, especially the generated AJV 8 validators.
const fs = require('node:fs'),
  path = require('node:path'),
  cp = require('node:child_process'),
  os = require('node:os');
const root = fs.realpathSync(process.argv[2]),
  mods = path.join(root, 'node_modules');
const lock = JSON.parse(fs.readFileSync(root + '/package-lock.json')).packages;
function installPinned(owner, ids) {
  const folder = mods + '/' + owner;
  // Copy the exact registry dependency closure from the upstream lock, including integrity.
  // The original parser lives at node_modules/scratch-parser. Keep its nested dependency precedence.
  const packages = { '': { name: 'snapx-parser-deps', version: '1.0.0', private: true, dependencies: {} } };
  const source = new Map();
  function addPackage(id, from, destination) {
    let where = from,
      src;
    for (;;) {
      src = (where ? where + '/' : '') + 'node_modules/' + id;
      if (lock[src]) break;
      if (!where) throw Error('Missing locked dependency: ' + id);
      where = where.split('/node_modules/').slice(0, -1).join('/node_modules/');
    }
    const dep = lock[src];
    if (!dep.integrity || !dep.resolved?.startsWith('https://registry.npmjs.org/'))
      throw Error('Not a registry dependency: ' + src);
    let parent = destination,
      dest;
    for (;;) {
      dest = (parent ? parent + '/' : '') + 'node_modules/' + id;
      if (source.get(dest) === src) return dep.version;
      if (source.has(dest) || !parent) break;
      parent = parent.split('/node_modules/').slice(0, -1).join('/node_modules/');
    }
    if (source.has(dest)) {
      dest = destination + '/node_modules/' + id;
      if (!destination || source.has(dest)) throw Error('Review conflicting versions for ' + id);
    }
    source.set(dest, src);
    packages[dest] = dep;
    for (const sub of Object.keys(dep.dependencies || {})) addPackage(sub, src, dest);
    return dep.version;
  }
  for (const name of ids) packages[''].dependencies[name] = addPackage(name, 'node_modules/' + owner, '');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-parser-'));
  try {
    fs.writeFileSync(work + '/package.json', JSON.stringify(packages['']));
    fs.writeFileSync(
      work + '/package-lock.json',
      JSON.stringify({
        name: 'snapx-parser-deps',
        version: '1.0.0',
        requires: true,
        lockfileVersion: 3,
        packages,
      }),
    );
    cp.execFileSync('npm', ['ci', '--no-fund', '--no-audit', '--ignore-scripts', '--legacy-peer-deps'], {
      stdio: 'inherit',
      cwd: work,
    });
    fs.cpSync(work + '/node_modules', folder + '/node_modules', { recursive: true });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
installPinned(
  'scratch-parser',
  Object.keys(JSON.parse(fs.readFileSync(mods + '/scratch-parser/package.json')).dependencies),
);
installPinned('scratch-vm', ['htmlparser2']);
if (!fs.existsSync(root + '/src/generated/microbit-hex-url.cjs'))
  cp.execFileSync(process.execPath, ['scripts/prepublish.mjs'], { cwd: root, stdio: 'inherit' });
