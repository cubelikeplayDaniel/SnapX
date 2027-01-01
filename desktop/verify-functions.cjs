// Isolated desktop regression. Install only in the dedicated -fn application.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { Directory, loadFile, fromZip } = require('./storage/project.cjs');

const appPath = path.resolve(__dirname, '../release/SnapX Studio 0.5.3-fn.app');
const source = (increment) => [
  '角色 函数验收 {',
  '    变量: "结果" = 0',
  '    变量: "旁路" = 0',
  '    变量: "临时数" = 99',
  '    函数 调整(x) {',
  '        局部 临时数 = x',
  '        如果 (临时数 > 5) {',
  `            临时数 = 临时数 + ${increment}`,
  '        }',
  '        返回 临时数',
  '    }',
  '    当 绿旗被点击 {',
  '        结果 = @调整(8)',
  '        旁路 = @调整(3)',
  '        移到([结果], [旁路])',
  '    }',
  '}',
].join('\n');

async function prepare(data) {
  fs.mkdirSync(data, { recursive: true });
  const folder = path.join(data, 'project');
  assert.ok(!fs.existsSync(folder), 'Use a fresh disposable project directory');
  const { zip, scene } = await fromZip(
    fs.readFileSync(path.resolve(__dirname, '../release/起跳.sb3')),
  );
  scene.targets = [scene.targets.find((t) => t.isStage), scene.targets.find((t) => !t.isStage)];
  scene.monitors = [];
  scene.extensions = [];
  for (const target of scene.targets)
    Object.assign(target, { blocks: {}, comments: {}, variables: {}, lists: {}, broadcasts: {} });
  Object.assign(scene.targets[1], { name: '函数验收', x: 0, y: 0, direction: 90, visible: true });
  zip.file('project.json', JSON.stringify(scene));
  const fixture = path.join(data, 'seed.sb3');
  fs.writeFileSync(fixture, await zip.generateAsync({ type: 'nodebuffer' }));
  fs.mkdirSync(folder);
  await new Directory(folder).prepare(await loadFile(fixture));
  fs.writeFileSync(path.join(data, '.snapx-verify'), '');
  fs.writeFileSync(path.join(data, 'workspace'), folder);
  fs.writeFileSync(path.join(data, 'input-initial.snapx'), source(12));
  fs.writeFileSync(path.join(data, 'input-final.snapx'), source(16));
  return data;
}

function installProbe(app) {
  assert.equal(path.resolve(app), appPath, 'Regression instrumentation is limited to the new -fn app');
  const resources = path.join(app, 'Contents/Resources/app');
  fs.copyFileSync(__filename, path.join(resources, 'verify-functions.cjs'));
  const probe = path.join(resources, 'probe.cjs');
  const dispatch = '\n// Independent function regression, active only with its explicit test flag.\n' +
    'if (process.argv.includes("--function-reassignment")) ' +
    'module.exports = require("./verify-functions.cjs").probe;\n';
  assert.ok(!fs.readFileSync(probe, 'utf8').includes('--function-reassignment'), 'Probe already installed');
  fs.appendFileSync(probe, dispatch);
  cp.execFileSync('codesign', ['--force', '--sign', '-', app], { stdio: 'inherit' });
  cp.execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
}

async function probe(win, js, data) {
  const phase = process.argv.includes('--resume') ? 'reopened' : 'edited';
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const step = (value) => {
    fs.appendFileSync(path.join(data, 'steps.log'), phase + ' ' + value + '\n');
    console.log('FUNCTION', phase, value);
  };
  const capture = async (name) => {
    fs.writeFileSync(path.join(data, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true })).toPNG());
  };
  async function wait(expression) {
    for (let attempt = 0; attempt < 240; attempt++) {
      if (await js(expression)) return;
      await pause(125);
    }
    throw Error('Timed out: ' + expression + '\n' + await js('document.body.innerText.slice(-1600)'));
  }
  const press = (keyCode, modifiers = []) => {
    for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode, modifiers });
  };
  async function tap(selector) {
    const point = await js(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
    })()`);
    assert.ok(point, 'Visible control required: ' + selector);
    win.webContents.sendInputEvent({ type: 'mouseMove', ...point });
    for (const type of ['mouseDown', 'mouseUp'])
      win.webContents.sendInputEvent({ type, ...point, button: 'left', clickCount: 1 });
  }
  const clean = 'snapxProject.list().units.every(u => !u.draft && !u.conflict)';
  const green = '#stage-view [class*=green-flag_green-flag_]';
  const stop = '#stage-view [class*=stop-all_stop-all_], #stage-view [class*=stop-all_stop-button_], #stage-view [class*=stop-all_stop_]';
  const runs = [];
  async function input(text) {
    step('paste into focused Monaco editor');
    await js('sxTest.editors.currentEditor.editor.getControl().focus(); true');
    await wait('sxTest.editors.currentEditor.editor.getControl().getDomNode().contains(document.activeElement)');
    press('A', ['meta']);
    await js(`(() => {
      const data = new DataTransfer();
      data.setData('text/plain', ${JSON.stringify(text)});
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', {
        clipboardData: data, bubbles: true, cancelable: true,
      }));
      return true;
    })()`);
    await wait('sxTest.editors.currentEditor.editor.document.getText() === ' + JSON.stringify(text));
    await wait(clean + ' && snapxProject.read(functionRole.id).synced === ' + JSON.stringify(text));
    await js('sxStudio.run("snapx.check")');
    const errors = await js('sxTest.problems.findMarkers({}).filter(m => m.data.severity === 1).map(m => ({ message: m.data.message, range: m.data.range }))');
    assert.deepEqual(errors, [], 'Editor or split-project diagnostics');
  }
  async function run(expectedX) {
    step('click green flag, expect x=' + expectedX + ', y=3');
    const before = await js('functionStarts');
    await tap(green);
    await wait('functionStarts > ' + before);
    await wait('vm.runtime.threads.every(t => t.updateMonitor)');
    const state = await js(`(() => {
      const t = vm.runtime.targets.find(t => t.isOriginal && !t.isStage && t.getName() === functionRole.name);
      return { x: t.x, y: t.y, variables: Object.fromEntries(Object.values(t.variables).map(v => [v.name, v.value])) };
    })()`);
    runs.push(state);
    assert.equal(state.x, expectedX);
    assert.equal(state.y, 3);
    assert.equal(Number(state.variables['结果']), expectedX);
    assert.equal(Number(state.variables['旁路']), 3);
    assert.equal(Number(state.variables['临时数']), 99, 'Function local must preserve the same-named sprite variable');
    await capture('functions-' + phase + '-' + expectedX);
    await tap(stop);
  }
  try {
    step('start real packaged application');
    assert.equal(win.isVisible(), false, 'Keep the acceptance window hidden');
    await wait('!!window.sxTest');
    await js('Array.from(document.querySelectorAll("button")).find(b => /No, I don|否，我不|不信任|不，我不/.test(b.innerText))?.click(); true');
    await wait('!!window.snapxProject && !!window.vm');
    await js('window.functionRole = snapxProject.list().units.find(u => u.name !== null); snapxProject.open(functionRole.id).then(() => true)');
    await wait('sxTest.editors.currentEditor?.editor.uri.path.toString().endsWith("/" + functionRole.path)');
    await wait('!!document.querySelector(' + JSON.stringify(green) + ')');
    await js('window.functionStarts = 0; vm.on("PROJECT_START", () => functionStarts++); true');
    const role = await js('functionRole');
    if (phase === 'edited') {
      await input(source(12));
      await run(20);
      await input(source(16));
      await run(24);
    } else {
      const prior = JSON.parse(fs.readFileSync(path.join(data, 'verified-edited.json'), 'utf8'));
      assert.equal(role.id, prior.role.id, 'Persistent sprite identity after restart');
      assert.equal(await js('snapxProject.read(functionRole.id).text'), source(16));
      await wait(clean);
      await run(24);
    }
    step('save via desktop command');
    assert.equal(await js('sxStudio.run("core.save")'), true);
    assert.equal(await js('sxStudio.dirty()'), false);
    const disk = fs.readFileSync(path.join(data, 'project', role.path), 'utf8');
    assert.equal(disk, source(16), 'Original multiline function must survive disk save');
    fs.writeFileSync(path.join(data, 'verified-' + phase + '.json'), JSON.stringify({ phase, role, runs, source: disk, hidden: !win.isVisible() }, null, 2));
    await js('sxStudio.store()');
    step('close using the normal desktop save/quit path');
    win.close();
  } catch (error) {
    await capture('functions-' + phase + '-failure').catch(() => {});
    fs.writeFileSync(path.join(data, 'failure-' + phase + '.txt'), String(error.stack || error));
    throw error;
  }
}

async function verify(data) {
  assert.ok(fs.existsSync(path.join(data, '.snapx-verify')), 'Prepare an isolated profile first');
  assert.ok(fs.existsSync(path.join(appPath, 'Contents/Resources/app/verify-functions.cjs')), 'Install the independent regression in the new -fn app first');
  console.log('FUNCTION evidence', data);
  for (const extra of [[], ['--resume']]) {
    cp.execFileSync(path.join(appPath, 'Contents/MacOS/Electron'), ['--verify', '--function-reassignment', ...extra], {
      env: { ...process.env, SX_TEST_DIRECTORY: data },
      stdio: 'inherit',
      timeout: 150000,
    });
    const phase = extra.length ? 'reopened' : 'edited';
    const result = JSON.parse(fs.readFileSync(path.join(data, 'verified-' + phase + '.json'), 'utf8'));
    assert.equal(result.hidden, true);
    console.log('PASS FUNCTION', phase, JSON.stringify(result.runs));
  }
}

module.exports = { prepare, installProbe, probe, verify };
if (require.main === module) {
  (async () => {
    if (process.argv[2] === '--prepare') {
      const data = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'sx-functions-'));
      console.log('Prepared function acceptance profile', await prepare(path.resolve(data)));
      return;
    }
    assert.equal(process.argv[2], '--run', 'Use --prepare [directory] or --run <prepared-directory>');
    assert.ok(process.argv[3], 'Prepared directory required');
    await verify(path.resolve(process.argv[3]));
  })().catch((error) => { console.error(error); process.exitCode = 1; });
}
