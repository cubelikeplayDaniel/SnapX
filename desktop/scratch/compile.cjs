// Build the legacy React runtime separately so that it never replaces Theia's React or Monaco.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const gui = process.env.SX_TW_GUI
  ? fs.realpathSync(process.env.SX_TW_GUI)
  : path.resolve(__dirname, '../../../SnapX/scratch-gui');
const fromGUI = require('module').createRequire(gui + '/package.json');
const dest = path.resolve(process.argv[2], 'lib/frontend');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-studio-loader-'));
const loader = path.join(tmp, 'slots.cjs');
fs.copyFileSync(path.resolve(__dirname, '../../slots.cjs'), loader);
// Webpack uses ! as its loader separator, including in the Snap! checkout path.
fs.copyFileSync(path.join(__dirname, 'workspace-loader.cjs'), path.join(tmp, 'workspace-loader.cjs'));
fs.copyFileSync(path.join(__dirname, 'monitor-loader.cjs'), path.join(tmp, 'monitor-loader.cjs'));
fs.copyFileSync(path.join(__dirname, 'paint-loader.cjs'), path.join(tmp, 'paint-loader.cjs'));
fs.copyFileSync(path.join(__dirname, 'paint-keys-loader.cjs'), path.join(tmp, 'paint-keys-loader.cjs'));
fs.copyFileSync(path.join(__dirname, 'library-loader.cjs'), path.join(tmp, 'library-loader.cjs'));
fs.copyFileSync(path.join(__dirname, 'action-menu-loader.cjs'), path.join(tmp, 'action-menu-loader.cjs'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
process.chdir(gui);
process.env.ROUTING_STYLE = 'none';
const webpack = fromGUI('webpack'),
  cfg = fromGUI('./webpack.config.js')[0];
if (process.env.SX_TW_GUI) {
  cfg.resolveLoader = {
    ...cfg.resolveLoader,
    alias: { ...cfg.resolveLoader?.alias, 'tw-recolor': path.join(gui, 'src/lib/tw-recolor/build.js') },
  };
}
cfg.context = gui;
cfg.devtool = false;
cfg.output.path = dest;
cfg.output.hashFunction = 'sha256';
cfg.output.publicPath = '/';
cfg.output.filename = 'js/[name].js';
cfg.output.chunkFilename = 'js/[name].js';
if (process.env.SX_TW_GUI) {
  // Only the upstream checkout uses an isolated entry; keep the built-in build path untouched.
  for (const name of ['entry.js', 'theme.js']) {
    const body = fs.readFileSync(path.join(__dirname, name), 'utf8');
    fs.writeFileSync(path.join(tmp, name), body.replaceAll('../../../SnapX/scratch-gui/', () => gui + '/'));
  }
  cfg.entry = { 'studio-scratch': path.join(tmp, 'entry.js') };
} else {
  cfg.entry = { 'studio-scratch': path.join(__dirname, 'entry.js') };
}
cfg.plugins = cfg.plugins.filter(
  (p) =>
    ![
      'ProgressPlugin',
      'HtmlWebpackPlugin',
      'CleanWebpackPlugin',
      'CopyPlugin',
      'CopyWebpackPlugin',
      'GenerateSW',
      'InjectManifest',
    ].includes(p.constructor.name),
);
cfg.module.rules.push({
  include: path.join(gui, 'src'),
  test: /lib[\/]app-state-hoc\.jsx$/,
  enforce: 'pre',
  loader: path.join(tmp, 'paint-loader.cjs'),
});
cfg.module.rules.push({
  include: path.join(gui, 'src'),
  test: /containers[\/]monitor\.jsx$/,
  enforce: 'pre',
  loader: path.join(tmp, 'monitor-loader.cjs'),
});
cfg.module.rules.push({
  include: path.join(gui, 'src'),
  test: /containers[\/]blocks\.jsx$/,
  enforce: 'pre',
  loader: path.join(tmp, 'workspace-loader.cjs'),
});
cfg.module.rules.push({
  test: /lib[\/]audio[\/]shared-audio-context\.js$|containers[\/]sound-(editor|tab)\.jsx$|components[\/]gui[\/]gui\.jsx$/,
  enforce: 'pre',
  loader,
});
cfg.module.rules.push({
  include: path.join(gui, 'src'),
  test: /components[/\\]action-menu[/\\]action-menu\.(jsx|css)$/,
  enforce: 'pre',
  loader: path.join(tmp, 'action-menu-loader.cjs'),
});
cfg.module.rules.push({
  include: path.join(gui, 'src'),
  test: /containers[/\\](sprite|sound)-library\.jsx$/,
  enforce: 'pre',
  loader: path.join(tmp, 'library-loader.cjs'),
});
cfg.module.rules.push({
  test: /scratch-paint[/\\]src[/\\]hocs[/\\]keyboard-shortcuts-hoc\.jsx$/,
  enforce: 'pre',
  loader: path.join(tmp, 'paint-keys-loader.cjs'),
});
webpack(cfg, (err, stats) => {
  if (err) throw err;
  if (stats.hasErrors()) throw Error(stats.toString({ all: false, errors: true }).slice(0, 2000));
  const forbidden = Array.from(stats.compilation.modules).filter((m) =>
    /\/(snapx-code-editor\.jsx|pinyin-engine\.js|render-interface\.jsx)$/.test(m.resource || ''),
  );
  if (forbidden.length)
    throw Error('Unexpected legacy entry: ' + forbidden.map((m) => m.resource).join(','));
  for (const variant of ['default', 'high-contrast'])
    fs.cpSync(gui + '/node_modules/scratch-blocks/media', dest + '/static/blocks-media/' + variant, {
      recursive: true,
    });
  fs.cpSync(
    gui + '/src/lib/themes/blocks/high-contrast-media/blocks-media',
    dest + '/static/blocks-media/high-contrast',
    { recursive: true },
  );
  fs.copyFileSync(path.resolve(__dirname, '../../release/起跳.sb3'), dest + '/seed.sb3');
  // An incremental Theia build may have compressed the previous Scratch bundle.
  // The static server prefers .gz over .js, even when the script is newer.
  fs.rmSync(dest + '/js/studio-scratch.js.gz', { force: true });
  console.log('Scratch component bundle ready', fs.statSync(dest + '/js/studio-scratch.js').size);
});
