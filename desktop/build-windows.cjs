// Native Windows x64 build script (run on Windows x64 with Node.js + MSVC Build Tools).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync: run } = require('node:child_process');

async function build() {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw Error('build-windows.cjs is for native Windows x64. From macOS, run: node package-windows.cjs --cross');
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-studio-win-'));
  const exec = (bin, args) => run(bin, args, { stdio: 'inherit', cwd: dir, shell: true });
  try {
    for (const file of ['package.json', 'package-lock.json', 'extension', 'tsconfig.json']) {
      fs.cpSync(path.join(__dirname, file), path.join(dir, file), { recursive: true });
    }
    // Replace darwin-only optional package reference before npm install on Windows
    const pkgPath = path.join(dir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg.dependencies?.['@vscode/ripgrep-darwin-arm64']) {
      delete pkg.dependencies['@vscode/ripgrep-darwin-arm64'];
      pkg.dependencies['@vscode/ripgrep-win32-x64'] = '^1.18.0';
    }
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));

    await require('./stage-language.cjs')(dir);
    exec('npm', ['install', '--legacy-peer-deps', '--ignore-scripts', '--no-audit', '--no-fund']);
    exec('npm', ['rebuild', 'drivelist', 'keytar', '--foreground-scripts']);
    exec(process.execPath, ['node_modules/typescript/bin/tsc']);
    exec(process.execPath, ['node_modules/@theia/cli/bin/theia.js', 'build', '--mode', 'development']);
    exec(process.execPath, ['--openssl-legacy-provider', path.join(__dirname, 'scratch/compile.cjs'), dir]);
    exec(process.execPath, [path.join(__dirname, 'package-windows.cjs'), dir]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

build().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
