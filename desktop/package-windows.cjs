// Cross-package or native-package SnapX Studio 0.5.3 for Windows x64.
// Usage:
//   Cross from macOS:  node package-windows.cjs --cross [--source-app <path/to/Contents/Resources/app>]
//   Native on Windows: node package-windows.cjs <buildDir>
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');

const VERSION = '0.5.3';
const ELECTRON_VERSION = '41.10.4';
const RG_VERSION = '1.18.0';
const WATCHER_VERSION = '2.6.0';
const KEYTAR_VERSION = '7.9.0';

const repoRoot = __dirname;
const releaseRoot = path.join(repoRoot, 'release');
const cacheDir = path.join(repoRoot, 'cache', 'win32-x64');
const outDir = path.join(releaseRoot, `SnapX-Studio-${VERSION}-win32-x64`);
const appDest = path.join(outDir, 'resources', 'app');
const zipOut = path.join(releaseRoot, `SnapX-Studio-${VERSION}-win32-x64.zip`);

const cross = process.argv.includes('--cross');
const srcFlag = process.argv.indexOf('--source-app');
const defaultMacApp = path.resolve(repoRoot, '../SnapX-Desktop/release/SnapX Studio 0.5.3.app/Contents/Resources/app');
const sourceApp = srcFlag >= 0 ? path.resolve(process.argv[srcFlag + 1]) : defaultMacApp;

function download(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
    console.log(`[cache] ${path.basename(dest)}`);
    return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  console.log(`[download] ${url}`);
  cp.execFileSync('curl', ['-fSL', '--retry', '3', '-o', tmp, url], { stdio: 'inherit' });
  fs.renameSync(tmp, dest);
}

function replaceExactlyOnce(text, before, after, label) {
  const parts = text.split(before);
  if (parts.length !== 2) throw Error(`Patch seam mismatch (${label}): found ${parts.length - 1} occurrences of ${before}`);
  return text.replace(before, () => after);
}

function checkBuildDeps() {
  const esbuildCandidates = [
    path.resolve(repoRoot, '../SnapX-Desktop/node_modules/esbuild'),
    path.join(repoRoot, 'node_modules/esbuild'),
  ];
  for (const c of esbuildCandidates) {
    if (fs.existsSync(c)) return require(c);
  }
  throw Error('找不到 esbuild，请先安装依赖或保留 SnapX-Desktop/node_modules/esbuild');
}

function bundleMcp() {
  console.log('[bundle] agent/mcp.bundle.cjs (with Windows named-pipe & Electron path support)');
  const esbuild = checkBuildDeps();
  const nodeModules = fs.existsSync(path.join(repoRoot, 'node_modules/@modelcontextprotocol'))
    ? path.join(repoRoot, 'node_modules')
    : path.resolve(repoRoot, '../SnapX-Desktop/theia/node_modules');
  esbuild.buildSync({
    entryPoints: [path.join(repoRoot, 'agent/mcp.cjs')],
    outfile: path.join(repoRoot, 'agent/mcp.bundle.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    packages: 'bundle',
    nodePaths: [nodeModules],
    sourcemap: false,
    minify: true,
  });
}

function patchDrivelistFallback(mainJsPath) {
  // On cross-packaged Windows builds (built on macOS without MSVC to compile drivelist.node),
  // replace the drivelist native binding loader with a pure-Node Windows drive enumerator so
  // Theia's EnvVariablesServer.getDrives() works without crashing on a missing/wrong-arch .node file.
  let code = fs.readFileSync(mainJsPath, 'utf8');
  const before = 'module.exports = __require(drivelist_default);';
  const fallback = `if (process.platform === 'win32') {
      const _fs = __require('node:fs');
      try {
        module.exports = __require(drivelist_default);
      } catch {
        module.exports = {
          list(cb) {
            const drives = [];
            for (let c = 65; c <= 90; c++) {
              const p = String.fromCharCode(c) + ':\\\\';
              try {
                if (_fs.existsSync(p)) {
                  drives.push({
                    device: p,
                    displayName: p,
                    description: 'Local Drive ' + p,
                    isVirtual: false,
                    isRemovable: false,
                    isSystem: c === 67,
                    mountpoints: [{ path: p, label: '' }],
                  });
                }
              } catch {}
            }
            if (typeof cb === 'function') process.nextTick(() => cb(null, drives));
            else return drives;
          },
        };
      }
    } else {
      module.exports = __require(drivelist_default);
    }`;
  code = replaceExactlyOnce(code, before, fallback, 'drivelist fallback');
  fs.writeFileSync(mainJsPath, code);
}

function prepareWindowsNativeBinaries(targetBackendDir, targetPrebuildsDir) {
  const nativeDir = path.join(targetBackendDir, 'native');
  fs.mkdirSync(nativeDir, { recursive: true });

  // Remove any macOS binaries before populating Windows ones
  for (const old of ['drivelist.node', 'keytar.node', 'watcher.node', 'rg']) {
    const p = path.join(nativeDir, old);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  const macTrash = path.join(targetBackendDir, 'macos-trash');
  if (fs.existsSync(macTrash)) fs.unlinkSync(macTrash);

  // 1. @vscode/ripgrep-win32-x64 -> rg.exe
  const rgTgz = path.join(cacheDir, `ripgrep-win32-x64-${RG_VERSION}.tgz`);
  download(`https://registry.npmjs.org/@vscode/ripgrep-win32-x64/-/ripgrep-win32-x64-${RG_VERSION}.tgz`, rgTgz);
  const rgExtract = path.join(cacheDir, 'extract-rg');
  fs.mkdirSync(rgExtract, { recursive: true });
  cp.execFileSync('tar', ['-xzf', rgTgz, '-C', rgExtract]);
  fs.copyFileSync(path.join(rgExtract, 'package/bin/rg.exe'), path.join(nativeDir, 'rg.exe'));

  // 2. @parcel/watcher-win32-x64 -> watcher.node
  const wTgz = path.join(cacheDir, `watcher-win32-x64-${WATCHER_VERSION}.tgz`);
  download(`https://registry.npmjs.org/@parcel/watcher-win32-x64/-/watcher-win32-x64-${WATCHER_VERSION}.tgz`, wTgz);
  const wExtract = path.join(cacheDir, 'extract-watcher');
  fs.mkdirSync(wExtract, { recursive: true });
  cp.execFileSync('tar', ['-xzf', wTgz, '-C', wExtract]);
  fs.copyFileSync(path.join(wExtract, 'package/watcher.node'), path.join(nativeDir, 'watcher.node'));

  // 3. keytar win32-x64 -> keytar.node
  const kTgz = path.join(cacheDir, `keytar-v${KEYTAR_VERSION}-napi-v3-win32-x64.tar.gz`);
  download(`https://github.com/atom/node-keytar/releases/download/v${KEYTAR_VERSION}/keytar-v${KEYTAR_VERSION}-napi-v3-win32-x64.tar.gz`, kTgz);
  const kExtract = path.join(cacheDir, 'extract-keytar');
  fs.mkdirSync(kExtract, { recursive: true });
  cp.execFileSync('tar', ['-xzf', kTgz, '-C', kExtract]);
  fs.copyFileSync(path.join(kExtract, 'build/Release/keytar.node'), path.join(nativeDir, 'keytar.node'));

  // 4. windows-trash.exe (already bundled in theia/node_modules/trash/lib/)
  const trashCandidates = [
    path.join(repoRoot, 'node_modules/trash/lib/windows-trash.exe'),
    path.resolve(repoRoot, '../SnapX-Desktop/theia/node_modules/trash/lib/windows-trash.exe'),
  ];
  const trashSrc = trashCandidates.find((p) => fs.existsSync(p));
  if (!trashSrc) throw Error('找不到 windows-trash.exe');
  fs.copyFileSync(trashSrc, path.join(targetBackendDir, 'windows-trash.exe'));

  // 5. node-pty win32-x64 prebuilds (replace darwin-arm64)
  const ptyCandidates = [
    path.join(repoRoot, 'node_modules/node-pty/prebuilds/win32-x64'),
    path.resolve(repoRoot, '../SnapX-Desktop/theia/node_modules/node-pty/prebuilds/win32-x64'),
  ];
  const ptySrc = ptyCandidates.find((p) => fs.existsSync(p));
  if (!ptySrc) throw Error('找不到 node-pty/prebuilds/win32-x64');
  const winPrebuildDest = path.join(targetPrebuildsDir, 'win32-x64');
  if (fs.existsSync(targetPrebuildsDir)) {
    fs.renameSync(targetPrebuildsDir, targetPrebuildsDir + '-old-' + Date.now());
  }
  fs.mkdirSync(winPrebuildDest, { recursive: true });
  fs.cpSync(ptySrc, winPrebuildDest, {
    recursive: true,
    filter: (p) => !p.endsWith('.pdb'),
  });
}

function main() {
  fs.mkdirSync(releaseRoot, { recursive: true });
  if (fs.existsSync(outDir)) {
    const stale = `${outDir}-stale-${Date.now()}`;
    fs.renameSync(outDir, stale);
    console.log(`[rotate] moved previous output to ${path.basename(stale)}`);
  }

  // Step 1: Rebuild MCP bundle from Windows-patched agent/*.cjs
  bundleMcp();

  // Step 2: Fetch & unpack official Electron win32-x64 runtime
  const electronZip = path.join(cacheDir, `electron-v${ELECTRON_VERSION}-win32-x64.zip`);
  download(`https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/electron-v${ELECTRON_VERSION}-win32-x64.zip`, electronZip);
  fs.mkdirSync(outDir, { recursive: true });
  console.log('[unzip] electron win32-x64...');
  cp.execFileSync('unzip', ['-q', '-o', electronZip, '-d', outDir]);

  // Rename electron.exe -> SnapX Studio.exe
  const oldExe = path.join(outDir, 'electron.exe');
  const newExe = path.join(outDir, 'SnapX Studio.exe');
  if (fs.existsSync(oldExe)) fs.renameSync(oldExe, newExe);

  // Move default_app.asar aside if present so Electron loads resources/app
  const defaultAsar = path.join(outDir, 'resources', 'default_app.asar');
  if (fs.existsSync(defaultAsar)) fs.renameSync(defaultAsar, defaultAsar + '.disabled');

  fs.mkdirSync(appDest, { recursive: true });

  // Step 3: Copy SnapX Studio app JS/assets from our isolated Windows branch
  for (const file of [
    'main.cjs',
    'agent',
    'runtime',
    'storage',
    'backend.cjs',
    'locale.cjs',
    'input-source.cjs',
    'menu.cjs',
    'example',
    'package.json',
  ]) {
    fs.cpSync(path.join(repoRoot, file), path.join(appDest, file), {
      recursive: true,
      filter: (p) =>
        !(file === 'runtime' && ['build.cjs', 'sign.cjs', 'adapt.cjs', 'resources.cjs'].includes(path.basename(p))) &&
        !p.endsWith('.test.cjs') &&
        !p.endsWith('.map') &&
        !p.endsWith('.map.gz'),
    });
  }

  // Step 4: Copy built Theia + Scratch frontend/backend `lib/`
  const libSrc = cross
    ? path.join(sourceApp, 'lib')
    : path.join(path.resolve(process.argv[2] || repoRoot), 'lib');
  if (!fs.existsSync(libSrc)) throw Error('找不到构建产物 lib/：' + libSrc);
  console.log(`[copy] lib/ from ${libSrc}`);
  fs.cpSync(libSrc, path.join(appDest, 'lib'), {
    recursive: true,
    filter: (p) => !p.endsWith('.map') && !p.endsWith('.map.gz'),
  });

  // Step 5: Replace native binaries with Windows x64 binaries (cross mode) or copy native Windows build
  if (cross) {
    console.log('[native] replacing macOS native binaries with Windows x64 binaries...');
    prepareWindowsNativeBinaries(
      path.join(appDest, 'lib/backend'),
      path.join(appDest, 'lib/prebuilds'),
    );
    patchDrivelistFallback(path.join(appDest, 'lib/backend/main.js'));
    // Copy pre-bundled JSZip & licenses from source macOS app if present
    for (const extra of ['storage/jszip.cjs', 'storage/JSZip-LICENSE', 'ThirdPartyNotices.txt', 'Electron-LICENSE']) {
      const s = path.join(sourceApp, extra);
      if (fs.existsSync(s)) fs.copyFileSync(s, path.join(appDest, extra));
    }
  } else {
    const buildDir = path.resolve(process.argv[2] || repoRoot);
    fs.accessSync(path.join(buildDir, 'lib/backend/native/drivelist.node'));
    const zipPkg = path.resolve(repoRoot, '../SnapX/scratch-gui/node_modules/@turbowarp/jszip');
    if (fs.existsSync(zipPkg)) {
      fs.copyFileSync(path.join(zipPkg, 'dist/jszip.min.js'), path.join(appDest, 'storage/jszip.cjs'));
      fs.copyFileSync(path.join(zipPkg, 'LICENSE.markdown'), path.join(appDest, 'storage/JSZip-LICENSE'));
    }
    fs.copyFileSync(path.join(outDir, 'LICENSE'), path.join(appDest, 'Electron-LICENSE'));
  }

  // Remove macOS Carbon input-source binary (unused on Windows)
  const macHelper = path.join(appDest, 'native');
  if (fs.existsSync(macHelper)) fs.renameSync(macHelper, path.join(appDest, 'native-unused-darwin'));

  // Step 6: Ensure clean Windows launcher & readme
  fs.writeFileSync(
    path.join(outDir, '启动 SnapX Studio.bat'),
    '@echo off\r\nchcp 65001 >nul\r\nstart "" "%~dp0SnapX Studio.exe"\r\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(outDir, 'WINDOWS-README.txt'),
    [
      'SnapX Studio 0.5.3 (Windows x64 便携版)',
      '=======================================',
      '分支隔离来源：SnapX-Desktop-win (git branch: feat/windows-x64)',
      '',
      '运行方式：',
      '1. 解压整个文件夹到任意本地目录（不要直接在压缩包内运行）。',
      '2. 双击 "SnapX Studio.exe" 或 "启动 SnapX Studio.bat"。',
      '',
      'MCP 本地智能体接入（Windows 命名管道）：',
      '  node resources\\app\\agent\\mcp.bundle.cjs --project <分体工程绝对路径> --auto-approve --output-dir <交付目录绝对路径>',
      '  或在菜单「工具 -> 连接本地智能体并复制 MCP 配置…」中自动生成命名管道配置。',
      '',
      '说明与限制：',
      '- Electron 41.10.4 win32-x64、ripgrep (rg.exe)、@parcel/watcher (watcher.node)、keytar (keytar.node)、windows-trash.exe、node-pty (conpty.node) 均为官方 Windows x64 二进制。',
      '- 跨平台打包模式（macOS -> win32-x64）下，drivelist 使用纯 Node Windows 盘符枚举回退（C:\\..Z:\\），可在 Windows 上正常启动。若需原生 drivelist.node，请在 Windows 上运行 `node build-windows.cjs` 重建。',
      '- macOS Carbon 输入法自动切换在 Windows 下自动禁用，不影响中文/英文正常输入与拼音/双拼补全。',
      '- 此包在 macOS arm64 环境构建，尚未在真实 Windows 11 主机完成 GUI 实机点击验证；首次打开如遇 SmartScreen 提示，请选择「更多信息 -> 仍要运行」（未签名本地包）。',
      '',
    ].join('\r\n'),
    'utf8',
  );

  // Step 7: Create portable zip archive
  if (fs.existsSync(zipOut)) fs.renameSync(zipOut, `${zipOut}.stale-${Date.now()}`);
  console.log(`[zip] creating ${path.basename(zipOut)}...`);
  cp.execFileSync('zip', ['-r', '-q', zipOut, path.basename(outDir)], { cwd: releaseRoot, stdio: 'inherit' });

  const sha = crypto.createHash('sha256').update(fs.readFileSync(zipOut)).digest('hex');
  fs.writeFileSync(zipOut + '.sha256', `${sha}  ${path.basename(zipOut)}\n`);
  console.log(`[done] folder: ${outDir}`);
  console.log(`[done] zip:    ${zipOut} (${(fs.statSync(zipOut).size / 1024 / 1024).toFixed(1)} MB)`);
  console.log(`[done] sha256: ${sha}`);
}

main();
