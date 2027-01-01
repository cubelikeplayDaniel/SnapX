const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  { execFileSync: run } = require('node:child_process');
const app = process.env.SX_PACKAGE_PATH || path.resolve(__dirname, '../release/SnapX Studio 0.5.3.app');
const folder = path.resolve(__dirname, '../release/studio-0.5.3-preview');
fs.mkdirSync(folder, { recursive: true });
for (const suite of [[], ['--scratch']]) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-studio-test-'));
  fs.writeFileSync(path.join(userData, '.snapx-verify'), '');
  console.log('Test profile:', userData);
  for (const args of [[], ['--resume']])
    run(app + '/Contents/MacOS/Electron', ['--verify', ...suite, ...args], {
      env: { ...process.env, SX_TEST_DIRECTORY: userData },
      stdio: 'inherit',
      // The full Scratch run includes two additional Paint/Sound mounts and captures.
      // Retain the per-control timeouts in probe.cjs, allow the suite to reach restart.
      timeout: suite.length && !args.length ? 90000 : 52000,
    });
  for (const file of fs.readdirSync(userData))
    if (file.endsWith('.png')) fs.copyFileSync(path.join(userData, file), path.join(folder, file));
  fs.rmSync(userData, { recursive: true, force: true });
}
console.log('Snapshots:', folder);
