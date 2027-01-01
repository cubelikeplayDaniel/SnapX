// Keep generated Theia sources and dependency installs out of the desktop source tree.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  { execFileSync: run } = require('node:child_process');
async function build() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64')
    throw Error('This build targets macOS arm64.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-studio-'));
  const exec = (bin, args) => run(bin, args, { stdio: 'inherit', cwd: dir });
  try {
    for (const file of ['package.json', 'package-lock.json', 'extension', 'tsconfig.json'])
      fs.cpSync(path.join(__dirname, file), path.join(dir, file), { recursive: true });
    await require('./stage-language.cjs')(dir);
    exec('npm', ['ci', '--legacy-peer-deps', '--ignore-scripts', '--no-audit', '--no-fund']);
    exec('npm', ['rebuild', 'drivelist', 'keytar', '--foreground-scripts']);
    exec(process.execPath, ['node_modules/typescript/bin/tsc']);
    exec(process.execPath, ['node_modules/@theia/cli/bin/theia.js', 'build', '--mode', 'development']);
    exec(process.execPath, ['--openssl-legacy-provider', path.join(__dirname, 'scratch/compile.cjs'), dir]);
    exec(process.execPath, [path.join(__dirname, 'package.cjs'), dir]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
build().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
