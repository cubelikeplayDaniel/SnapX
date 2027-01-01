// Static + binary + bundle verifier for the packaged Windows x64 release.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const VERSION = '0.5.3';
const outDir = path.join(__dirname, 'release', `SnapX-Studio-${VERSION}-win32-x64`);
const appDir = path.join(outDir, 'resources', 'app');

function assertPeX64(filePath, label) {
  assert.ok(fs.existsSync(filePath), `Missing binary: ${label} (${filePath})`);
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(64);
    fs.readSync(fd, buf, 0, 64, 0);
    assert.equal(buf[0], 0x4d, `${label}: not PE (missing M)`);
    assert.equal(buf[1], 0x5a, `${label}: not PE (missing Z)`);
    const peOffset = buf.readUInt32LE(0x3c);
    const peHdr = Buffer.alloc(6);
    fs.readSync(fd, peHdr, 0, 6, peOffset);
    assert.equal(peHdr.slice(0, 4).toString('ascii'), 'PE\0\0', `${label}: invalid PE header`);
    const machine = peHdr.readUInt16LE(4);
    assert.equal(machine, 0x8664, `${label}: expected x64 (0x8664), got 0x${machine.toString(16)}`);
    console.log(`[PE x64 OK] ${label} (${(fs.statSync(filePath).size / 1024).toFixed(0)} KB)`);
  } finally {
    fs.closeSync(fd);
  }
}

function assertPeAny(filePath, label) {
  assert.ok(fs.existsSync(filePath), `Missing binary: ${label} (${filePath})`);
  const buf = fs.readFileSync(filePath);
  assert.equal(buf[0], 0x4d, `${label}: not PE`);
  assert.equal(buf[1], 0x5a, `${label}: not PE`);
  console.log(`[PE OK]     ${label} (${(buf.length / 1024).toFixed(0)} KB)`);
}

function main() {
  // 1. Check all required Windows binaries are genuine PE binaries
  assertPeX64(path.join(outDir, 'SnapX Studio.exe'), 'SnapX Studio.exe (Electron 41.10.4)');
  assertPeX64(path.join(appDir, 'lib/backend/native/rg.exe'), 'rg.exe (@vscode/ripgrep-win32-x64)');
  assertPeX64(path.join(appDir, 'lib/backend/native/watcher.node'), 'watcher.node (@parcel/watcher-win32-x64)');
  assertPeX64(path.join(appDir, 'lib/backend/native/keytar.node'), 'keytar.node (keytar v7.9.0)');
  assertPeX64(path.join(appDir, 'lib/prebuilds/win32-x64/conpty.node'), 'conpty.node (node-pty)');
  assertPeX64(path.join(appDir, 'lib/prebuilds/win32-x64/conpty_console_list.node'), 'conpty_console_list.node (node-pty)');
  assertPeAny(path.join(appDir, 'lib/backend/windows-trash.exe'), 'windows-trash.exe (trash)');

  // 2. Ensure no macOS binaries remain in backend native/prebuilds
  assert.ok(!fs.existsSync(path.join(appDir, 'lib/backend/macos-trash')), 'macos-trash should be removed');
  assert.ok(!fs.existsSync(path.join(appDir, 'lib/backend/native/rg')), 'macOS rg should be removed');
  assert.ok(!fs.existsSync(path.join(appDir, 'lib/prebuilds/darwin-arm64')), 'darwin-arm64 prebuilds should be removed');

  // 3. Syntax-check key CJS entrypoints
  for (const rel of [
    'main.cjs',
    'backend.cjs',
    'menu.cjs',
    'locale.cjs',
    'input-source.cjs',
    'agent/host.cjs',
    'agent/session.cjs',
    'agent/socket.cjs',
    'agent/mcp.cjs',
    'agent/mcp.bundle.cjs',
    'storage/host.cjs',
    'storage/project.cjs',
    'storage/untitled.cjs',
  ]) {
    cp.execFileSync(process.execPath, ['--check', path.join(appDir, rel)]);
  }
  console.log('[Syntax OK] All 13 core CJS files & mcp.bundle.cjs passed node --check');

  // 4. Verify Windows patches landed in packaged files
  const hostCode = fs.readFileSync(path.join(appDir, 'agent/host.cjs'), 'utf8');
  assert.ok(hostCode.includes('pipe\\\\snapx-studio-'), 'agent/host.cjs missing Windows named pipe support');
  const sessionCode = fs.readFileSync(path.join(appDir, 'agent/session.cjs'), 'utf8');
  assert.ok(sessionCode.includes('SnapX Studio.exe'), 'agent/session.cjs missing Windows exe lookup');
  assert.ok(sessionCode.includes('taskkill'), 'agent/session.cjs missing Windows force-stop fallback');
  const menuCode = fs.readFileSync(path.join(appDir, 'menu.cjs'), 'utf8');
  assert.ok(menuCode.includes("role: 'quit'"), 'menu.cjs missing Windows quit menu item');
  const mainJs = fs.readFileSync(path.join(appDir, 'lib/backend/main.js'), 'utf8');
  assert.ok(mainJs.includes('Local Drive '), 'lib/backend/main.js missing pure-Node Windows drivelist fallback');
  console.log('[Patch OK]  Windows named pipe, exe lookup, taskkill, quit menu, drivelist fallback confirmed');

  // 5. Verify frontend & seed assets
  assert.ok(fs.existsSync(path.join(appDir, 'lib/frontend/index.html')), 'missing frontend index.html');
  assert.ok(fs.existsSync(path.join(appDir, 'lib/frontend/js/studio-scratch.js')), 'missing studio-scratch.js');
  assert.ok(fs.existsSync(path.join(appDir, 'lib/frontend/seed.sb3')), 'missing seed.sb3');
  console.log('[Assets OK] Frontend bundle & Scratch studio-scratch.js & seed.sb3 present');

  // 6. Verify MCP bundle boots cleanly & exposes help on missing args
  const res = cp.spawnSync(process.execPath, [path.join(appDir, 'agent/mcp.bundle.cjs')], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.ok(res.stderr.includes('命名管道'), 'mcp.bundle.cjs missing updated Windows hint');
  console.log('[MCP OK]    mcp.bundle.cjs self-check passed');

  // 7. Verify zip archive exists
  const zipPath = path.join(__dirname, 'release', `SnapX-Studio-${VERSION}-win32-x64.zip`);
  assert.ok(fs.existsSync(zipPath), 'missing release zip');
  console.log(`[Archive OK] ${path.basename(zipPath)} (${(fs.statSync(zipPath).size / 1024 / 1024).toFixed(1)} MB)`);
}

main();
