// Apply the desktop integration to a disposable, freshly checked out upstream GUI only.
const fs = require('node:fs'),
  path = require('node:path'),
  cp = require('node:child_process'),
  os = require('node:os');
const base = 'a2946eeb9a9dca7857d7ab53d766b54288c7a2ff';
const local = path.resolve(__dirname, '../../../SnapX/scratch-gui'),
  target = fs.realpathSync(process.argv[2]);
const git = (root, ...args) =>
  cp.execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 10000000 }).trim();
if (
  target === fs.realpathSync(local) ||
  git(target, 'rev-parse', '--show-toplevel') !== target ||
  git(target, 'status', '--porcelain', '--untracked-files=no')
)
  throw Error('Use a clean, separate TurboWarp scratch-gui clone');
const patchFiles = [
  'src/components/audio-trimmer/selection-handle.jsx',
  'src/components/direction-picker/dial.jsx',
  'src/components/direction-picker/direction-picker.jsx',
  'src/components/filter/filter.jsx',
  'src/components/gui/gui.css',
  'src/components/gui/gui.jsx',
  'src/components/menu-bar/menu-bar.jsx',
  'src/components/monitor/list-monitor-scroller.jsx',
  'src/components/record-modal/playback-step.jsx',
  'src/components/sound-editor/sound-editor.jsx',
  'src/components/sprite-info/sprite-info.jsx',
  'src/components/stage-header/stage-header.jsx',
  'src/containers/blocks.jsx',
  'src/containers/controls.jsx',
  'src/containers/costume-tab.jsx',
  'src/containers/list-monitor.jsx',
  'src/containers/monitor.jsx',
  'src/containers/sb3-downloader.jsx',
  'src/containers/sound-tab.jsx',
  'src/containers/stage.jsx',
  'src/lib/detect-locale.js',
  'src/lib/project-fetcher-hoc.jsx',
  'src/lib/tw-scratch-render-fonts/index.js',
  'src/lib/tw-state-manager-hoc.jsx',
  'src/lib/vm-manager-hoc.jsx',
  'src/reducers/editor-tab.js',
  'src/reducers/locales.js',
  'src/reducers/tw.js',
  'src/reducers/vm.js',
];
const conflict = [],
  writes = [];
for (const f of patchFiles) {
  if (f.endsWith('sb-file-uploader-hoc.jsx')) throw Error('Unexpected uploader in patch set');
  const ours = path.join(local, f),
    theirs = path.join(target, f),
    old = cp.execFileSync('git', ['-C', local, 'show', base + ':' + f]);
  if (!fs.existsSync(theirs) || !fs.existsSync(ours)) {
    conflict.push(f);
    continue;
  }
  if (fs.readFileSync(ours).equals(old)) continue;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-merge-'));
  try {
    fs.writeFileSync(dir + '/base', old);
    const m = cp.spawnSync('git', ['merge-file', '-p', theirs, dir + '/base', ours], {
      maxBuffer: 5000000,
    });
    if (m.status !== 0) {
      conflict.push(f);
      continue;
    }
    writes.push([theirs, m.stdout]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
if (conflict.length) throw Error('Upstream requires manual review: ' + conflict.join(', '));
for (const [p, s] of writes) fs.writeFileSync(p, s);
for (const f of ['src/lib/snapx', 'src/components/snapx-gate-modal', 'src/components/snapx-code-editor']) {
  if (fs.existsSync(path.join(local, f)))
    fs.cpSync(path.join(local, f), path.join(target, f), {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
}
console.log(git(target, 'rev-parse', 'HEAD'), writes.length, 'adapted files');
