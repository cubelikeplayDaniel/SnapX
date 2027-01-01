// Reuse the desktop's --verify bootstrap with a disposable copy of its runtime.
// Usage: node verify-tooltip.cjs [path/to/Studio.app] [evidence-directory]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

async function probe(win, js, data) {
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const results = [];
  async function wait(expression) {
    for (let attempt = 0; attempt < 240; attempt++) {
      if (await js(expression)) return;
      await pause(125);
    }
    throw Error('Timed out: ' + expression);
  }
  const capture = async name => fs.writeFileSync(
    path.join(data, name + '.png'),
    (await win.webContents.capturePage(undefined, { stayHidden: true })).toPNG(),
  );
  const move = rect => win.webContents.sendInputEvent({
    type: 'mouseMove', x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2),
  });
  const action = name => js('sxStudio.run(' + JSON.stringify('snapx.' + name) + ').then(()=>true)');
  async function menus(scope) {
    return js(`Array.from(document.querySelectorAll(${JSON.stringify(scope + ' [class*="action-menu_menu-container_"]')}))
      .filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
      .map(e => e.querySelector('button[data-for]').getAttribute('data-for'))`);
  }
  async function checkMenu(id, name) {
    const selector = 'button[data-for=' + JSON.stringify(id) + ']';
    // Re-establish hover on a mounted control after Theia replaces a view.
    // A single jump from a detached node can miss React's mouseenter event.
    win.webContents.sendInputEvent({ type: 'mouseMove', x: 800, y: 100 });
    await pause(150);
    const main = await js(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);
    move(main);
    await wait(`document.querySelector(${JSON.stringify(selector)}).parentElement.className.includes('action-menu_expanded_')`);
    await pause(1150); // Finish the existing submenu expansion animation.
    const ids = await js(`Array.from(document.querySelector(${JSON.stringify(selector)}).parentElement.querySelectorAll('button[data-for]')).map(e=>e.getAttribute('data-for'))`);
    for (let index = 0; index < ids.length; index++) {
      const tipId = ids[index];
      const buttonSelector = 'button[data-for=' + JSON.stringify(tipId) + ']';
      const button = await js(`document.querySelector(${JSON.stringify(buttonSelector)}).getBoundingClientRect().toJSON()`);
      move(button);
      await wait(`document.getElementById(${JSON.stringify(tipId)})?.classList.contains('show')`);
      await pause(350);
      const measured = await js(`(() => {
        const b = document.querySelector(${JSON.stringify(buttonSelector)});
        const t = document.getElementById(${JSON.stringify(tipId)});
        const r = t.getBoundingClientRect(), s = getComputedStyle(t);
        return { title: b.getAttribute('data-tip'), button: b.getBoundingClientRect().toJSON(),
          tooltip: r.toJSON(), parent: t.parentElement.id, place: Array.from(t.classList).find(c=>c.startsWith('place-')),
          background: s.backgroundColor, visibility: s.visibility,
          viewport: { width: innerWidth, height: innerHeight }, hiddenWindow: ${!win.isVisible()} };
      })()`);
      results.push({ name, ...measured });
      fs.writeFileSync(path.join(data, 'geometry.json'), JSON.stringify(results, null, 2));
      const b = measured.button, t = measured.tooltip;
      const gap = measured.place === 'place-left' ? b.left - t.right :
        measured.place === 'place-right' ? t.left - b.right :
        measured.place === 'place-top' ? b.top - t.bottom : t.top - b.bottom;
      const alignment = /left|right/.test(measured.place)
        ? Math.abs(b.y + b.height / 2 - t.y - t.height / 2)
        : Math.abs(b.x + b.width / 2 - t.x - t.width / 2);
      assert.equal(measured.hiddenWindow, true);
      assert.equal(measured.parent, 'sx-project-root');
      assert.equal(measured.visibility, 'visible');
      assert.equal(measured.background, 'rgb(131, 104, 238)', 'Keep the desktop purple theme');
      assert.ok(gap >= -2 && gap <= 20, name + ' tooltip gap ' + gap);
      assert.ok(alignment < 3, name + ' tooltip alignment ' + alignment);
      assert.ok(t.left >= 0 && t.top >= 0 && t.right <= measured.viewport.width && t.bottom <= measured.viewport.height);
      if (measured.title === '随机' || index === 0) await capture(name + '-hover-' + index);
    }
    // Exercise mouseout through Chromium input, without calling ReactTooltip.hide().
    win.webContents.sendInputEvent({ type: 'mouseMove', x: 500, y: 150 });
    await pause(750);
    assert.equal(await js(`Array.from(document.querySelectorAll('[class*="action-menu_tooltip_"].show')).length`), 0);
    assert.equal(await js(`document.querySelector(${JSON.stringify(selector)}).parentElement.className.includes('action-menu_expanded_')`), false);
    await capture(name + '-leave');
  }
  try {
    assert.equal(win.isVisible(), false);
    await wait('!!window.sxTest');
    await js(`Array.from(document.querySelectorAll('button')).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText))?.click();true`);
    await action('stage');
    await wait('!!window.vm?.editingTarget && !!document.querySelector("#roles-view button[data-for]")');
    await pause(600);
    for (const width of [1440, 1000]) {
      win.setSize(width, 900);
      await pause(700);
      const ids = await menus('#roles-view');
      assert.equal(ids.length, 2);
      for (let index = 0; index < ids.length; index++) await checkMenu(ids[index], 'stage-' + width + '-' + index);
    }
    win.setSize(1440, 900);
    await pause(700);
    for (const view of ['costumes', 'sounds', 'costumes']) {
      await action(view);
      await wait(`!!document.querySelector('#view-${view === 'costumes' ? 2 : 3} button[data-for]')`);
      await pause(700); // Let Theia mount and size the newly activated widget.
      const ids = await menus('#view-' + (view === 'costumes' ? 2 : 3));
      assert.equal(ids.length, 1);
      await checkMenu(ids[0], view + '-' + results.length);
    }
    const owned = await js(`Array.from(document.querySelectorAll('[class*="action-menu_tooltip_"]')).every(t=>!!document.querySelector('button[data-for='+JSON.stringify(t.id)+']'))`);
    assert.equal(owned, true, 'Unmounted menus must remove their portaled tooltips');
    fs.writeFileSync(path.join(data, 'passed.json'), JSON.stringify({ controls: results.length, hiddenWindow: !win.isVisible(), noOrphans: owned }, null, 2));
    console.log('TOOLTIP PASS', results.length, 'controls', data);
    require('electron').app.exit(0);
  } catch (error) {
    await capture('failure').catch(() => {});
    const controls = await js(`Array.from(document.querySelectorAll('button[data-for]')).map(b=>({
      title:b.getAttribute('data-tip'), rect:b.getBoundingClientRect().toJSON(), parent:b.parentElement.className
    }))`).catch(() => null);
    fs.writeFileSync(path.join(data, 'failure-controls.json'), JSON.stringify(controls, null, 2));
    fs.writeFileSync(path.join(data, 'failure.txt'), String(error.stack || error));
    throw error;
  }
}

function verify() {
  const app = path.resolve(process.argv[2] || path.join(__dirname, '../release/SnapX Studio 0.5.3.app'));
  const evidence = process.argv[3] ? path.resolve(process.argv[3]) : fs.mkdtempSync(path.join(os.tmpdir(), 'sx-tooltip-evidence-'));
  fs.mkdirSync(evidence, { recursive: true });
  assert.equal(fs.existsSync(path.join(evidence, 'profile')), false, 'Use a fresh evidence directory');
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-tooltip-runtime-'));
  const target = path.join(runtime, 'app');
  try {
    fs.cpSync(path.join(app, 'Contents/Resources/app'), target, { recursive: true });
    fs.copyFileSync(__filename, path.join(target, 'verify-tooltip.cjs'));
    fs.writeFileSync(path.join(target, 'probe.cjs'), "module.exports = require('./verify-tooltip.cjs').probe;\n");
    const buildLog = fs.openSync(path.join(evidence, 'build.log'), 'w');
    try {
      cp.execFileSync(process.execPath, ['--openssl-legacy-provider', path.join(__dirname, 'scratch/compile.cjs'), target], {
        stdio: ['ignore', buildLog, buildLog], timeout: 180000,
      });
    } finally { fs.closeSync(buildLog); }
    const profile = path.join(evidence, 'profile');
    fs.mkdirSync(profile);
    fs.writeFileSync(path.join(profile, '.snapx-verify'), '');
    const log = fs.openSync(path.join(evidence, 'electron.log'), 'w');
    try {
      cp.execFileSync(path.resolve(__dirname, '../node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'), [target, '--verify'], {
        env: { ...process.env, SX_TEST_DIRECTORY: profile }, stdio: ['ignore', log, log], timeout: 150000,
      });
    } finally { fs.closeSync(log); }
    assert.ok(fs.existsSync(path.join(profile, 'passed.json')), 'Electron must finish tooltip assertions');
    fs.mkdirSync(path.join(evidence, 'artifacts'), { recursive: true });
    fs.copyFileSync(path.join(target, 'lib/frontend/js/studio-scratch.js'), path.join(evidence, 'artifacts/studio-scratch.js'));
    console.log('Tooltip evidence', evidence, fs.readFileSync(path.join(profile, 'passed.json'), 'utf8'));
  } finally {
    fs.rmSync(runtime, { recursive: true, force: true });
  }
}
module.exports = { probe };
if (require.main === module) {
  try { verify(); } catch (error) { console.error(error); process.exitCode = 1; }
}
