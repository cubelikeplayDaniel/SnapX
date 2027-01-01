const fs = require('node:fs'),
  path = require('node:path'),
  exec = require('node:child_process').execFileSync;
const desktop = path.resolve(__dirname, '..'),
  app = process.env.SX_PACKAGE_PATH || desktop + '/release/SnapX Studio 0.5.3.app',
  dest = app + '/Contents/Resources/app';
if (!fs.existsSync(app)) exec('ditto', [desktop + '/node_modules/electron/dist/Electron.app', app]);
for (const [k, v] of Object.entries({
  CFBundleName: 'SnapX Studio',
  CFBundleDisplayName: 'SnapX Studio',
  CFBundleIdentifier: 'studio.snapx.theia',
  CFBundleVersion: '0.5.3',
  CFBundleShortVersionString: '0.5.3',
}))
  exec('plutil', ['-replace', k, '-string', v, app + '/Contents/Info.plist']);
const build = process.argv[2] || __dirname;
fs.accessSync(build + '/lib/backend/native/drivelist.node');
// The desktop app does not ship npm's node_modules tree. Bundle only the MCP
// entry point so the copied stdio command is self-contained and runs on the
// system Node selected by the user's MCP client.
require(build + '/node_modules/esbuild').buildSync({
  entryPoints: [path.join(__dirname, 'agent/mcp.cjs')],
  outfile: path.join(__dirname, 'agent/mcp.bundle.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  packages: 'bundle',
  sourcemap: false,
  minify: true,
});
fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
for (const file of [
  'main.cjs',
  'agent',
  'probe-agent.cjs',
  'probe-assistant.cjs',
  'runtime',
  'probe-runtime.cjs',
  'storage',
  'backend.cjs',
  'locale.cjs',
  'input-source.cjs',
  'native',
  'menu.cjs',
  'probe.cjs',
  'probe-scratch.cjs',
  'probe-split.cjs',
  'probe-native.cjs',
  'probe-corpus.cjs',
  'probe-usage.cjs',
  'probe-session.cjs',
  'probe-comment.cjs',
  'probe-geometry.cjs',
  'probe-tools.cjs',
  'example',
  'package.json',
  'lib',
])
  fs.cpSync((file === 'lib' ? build : __dirname) + '/' + file, dest + '/' + file, {
    recursive: true,
    filter: (p) =>
      !(
        file === 'runtime' &&
        ['build.cjs', 'sign.cjs', 'adapt.cjs', 'resources.cjs'].includes(path.basename(p))
      ) &&
      !p.endsWith('.test.cjs') &&
      !p.endsWith('.map') &&
      !p.endsWith('.map.gz') && !p.endsWith('.m'),
  });
const seedSb3 = path.join(dest, 'lib/frontend/seed.sb3');
if (fs.existsSync(seedSb3)) fs.chmodSync(seedSb3, 0o644);
const zipPackage = path.resolve(desktop, '../SnapX/scratch-gui/node_modules/@turbowarp/jszip');
fs.copyFileSync(path.join(zipPackage, 'dist/jszip.min.js'), path.join(dest, 'storage/jszip.cjs'));
fs.copyFileSync(path.join(zipPackage, 'LICENSE.markdown'), path.join(dest, 'storage/JSZip-LICENSE'));
const licenses = path.join(dest, 'ThirdPartyNotices.txt');
fs.writeFileSync(licenses, 'SnapX Studio · Third-party dependencies\n');
for (const [name, pkg] of Object.entries(
  JSON.parse(fs.readFileSync(build + '/package-lock.json', 'utf8')).packages,
)) {
  const dir = path.join(build, name);
  if (!name.startsWith('node_modules/') || !fs.existsSync(dir)) continue;
  const file = fs.readdirSync(dir).find((x) => /^(license|licence|copying)(\.(txt|md))?$/i.test(x));
  fs.appendFileSync(licenses, '\n' + name + ' ' + pkg.version + ' ' + (pkg.license || '') + '\n');
  if (file && fs.statSync(path.join(dir, file)).isFile())
    fs.appendFileSync(licenses, fs.readFileSync(path.join(dir, file)));
}
fs.copyFileSync(path.join(desktop, 'node_modules/electron/LICENSE'), path.join(dest, 'Electron-LICENSE'));
// The arm64 Electron distribution may include helper bundles with an incomplete
// resource seal. Sign nested bundles first and verify the entire local build.
const frameworks = path.join(app, 'Contents/Frameworks');
for (const entry of fs.readdirSync(frameworks)) {
  if (!/\.(app|framework)$/.test(entry)) continue;
  const bundle = path.join(frameworks, entry);
  exec('codesign', ['--force', '--sign', '-', '--preserve-metadata=entitlements', bundle]);
}
exec('codesign', ['--force', '--sign', '-', app]);
exec('codesign', ['--verify', '--deep', '--strict', app]);
