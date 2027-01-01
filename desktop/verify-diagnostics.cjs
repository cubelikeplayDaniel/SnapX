// Hidden, isolated real Monaco -> split unit -> compiler diagnostic regression.
// Usage: node verify-diagnostics.cjs <prepared-build> <fresh-evidence-directory>
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const cp = require("node:child_process");
const assert = require("node:assert/strict");
async function probe(win, js, data) {
  const baseline = process.env.SX_DIAGNOSTICS_BASELINE === "1";
  const reopened = process.argv.includes("--reopened");
  const exported = process.argv.includes("--exported");
  const events = [];
  const runs = [];
  for (const e of ["show", "focus"]) win.on(e, () => events.push(e));
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  async function wait(e) {
    for (let i = 0; i < 240; i++) {
      if (await js(e)) return;
      await pause(125);
    }
    throw Error(
      "Timed out " +
        e +
        "\n" +
        (await js("document.body.innerText.slice(-2500)")),
    );
  }
  const act = (id) =>
    js("sxStudio.run(" + JSON.stringify("snapx." + id) + ").then(()=>true)");
  async function tap(e) {
    const p = await js(
      `(()=>{const e=${e};if(!e)return null;e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return r.width&&r.height?{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}:null;})()`,
    );
    assert.ok(p, "Visible " + e);
    for (const type of ["mouseMove", "mouseDown", "mouseUp"])
      win.webContents.sendInputEvent({
        type,
        ...p,
        button: "left",
        clickCount: 1,
      });
  }
  async function input(text) {
    await js(
      `(()=>{const c=sxTest.editors.currentEditor.editor.getControl();c.focus();c.setSelection(c.getModel().getFullModelRange());const d=new DataTransfer();d.setData('text/plain',${JSON.stringify(text)});document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));return true;})()`,
    );
    await wait(
      "sxTest.editors.currentEditor.editor.document.getText()===" +
        JSON.stringify(text),
    );
    await js("snapxProject.flush().then(()=>true)");
    await pause(500);
  }
  const valid =
    '角色 "Dango Cat" {\n    当 绿旗被点击 {\n        设置x(-100)\n        移动(30)\n    }\n}';
  const invalid = valid.replace("移动(30)", "移动(30) +");
  const marker =
    "sxTest.problems.findMarkers({}).filter(m=>m.data.severity===1).map(m=>({uri:m.uri.toString(),...m.data}))";
  const blocks =
    'JSON.stringify(vm.runtime.targets.find(t=>t.getName()==="Dango Cat").blocks._blocks)';
  const capture = async (name) =>
    fs.writeFileSync(
      path.join(data, name + ".png"),
      (
        await win.webContents.capturePage(undefined, { stayHidden: true })
      ).toPNG(),
    );
  try {
    assert.equal(win.isVisible(), false);
    await wait("!!window.sxTest");
for(let _t=0;_t<25;_t++){if(await js('(()=>{const b=Array.from(document.querySelectorAll("button")).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText));if(!b)return false;b.click();return true})()'))break;await pause(100);}
    await wait("!!window.snapxProject && !!window.vm?.editingTarget");
    await act("stage");
    if (!reopened) {
      await tap(
        'document.querySelector("#roles-view [class*=action-menu_main-button_]")',
      );
      await wait(
        'Array.from(document.querySelectorAll("[class*=library-item_library-item-name_]")).some(e=>e.textContent==="Dango Cat")',
      );
      await tap(
        'Array.from(document.querySelectorAll("[class*=library-item_library-item-name_]")).find(e=>e.textContent==="Dango Cat")',
      );
      await wait('snapxProject.list().units.some(u=>u.name==="Dango Cat")');
    }
    await js(
      'window.diagRole=snapxProject.list().units.find(u=>u.name==="Dango Cat");snapxProject.open(diagRole.id).then(()=>true)',
    );
    await wait(
      'sxTest.editors.currentEditor?.editor.uri.path.toString().endsWith("/"+diagRole.path)',
    );
    if (!reopened) {
      await input(valid);
      await wait(
        "!snapxProject.list().units.find(u=>u.id===diagRole.id).draft",
      );
      const before = await js(blocks);
      await input(invalid);
      await act("check");
      const firstMarkers = await js(marker);
      const firstCheck = await js("snapxProject.check()");
      const firstState = await js("snapxProject.read(diagRole.id)");
      const sameBlocks = before === (await js(blocks));
      await capture("invalid-before-switch");
      // Actual role panel clicks exercise selection and editor activation callers.
      const roleButton = (name) =>
        'Array.from(document.querySelectorAll("#roles-view [class*=sprite-selector-item_sprite-name_]")).find(e=>e.textContent===' +
        JSON.stringify(name) +
        ")";
      await tap(roleButton("函数验收"));
      await wait('vm.editingTarget.getName()==="函数验收"');
      await tap(roleButton("Dango Cat"));
      await wait(
        'vm.editingTarget.getName()==="Dango Cat" && sxTest.editors.currentEditor?.editor.uri.path.toString().endsWith("/"+diagRole.path)',
      );
      await pause(500);
      await act("check");
      const evidence = {
        baseline,
        firstMarkers,
        firstCheck,
        firstState,
        sameBlocks,
        afterSwitchMarkers: await js(marker),
        afterSwitchCheck: await js("snapxProject.check()"),
        afterSwitchState: await js("snapxProject.read(diagRole.id)"),
        status: await js(
          'document.querySelector("#theia-statusBar")?.innerText',
        ),
      };
      fs.writeFileSync(
        path.join(data, "invalid.json"),
        JSON.stringify(evidence, null, 2),
      );
      await capture("invalid-after-switch");
      assert.equal(evidence.afterSwitchState.text, invalid);
      if (baseline) {
        assert.equal(firstMarkers.length, 0);
        assert.equal(firstCheck.length, 0);
        assert.equal(evidence.afterSwitchMarkers.length, 0);
      } else {
        assert.equal(
          firstMarkers.length,
          1,
          "One shared marker, not a duplicate split marker",
        );
        assert.equal(evidence.afterSwitchMarkers.length, 1);
        assert.ok(
          firstMarkers.some(
            (m) => m.range.start.line === 3 && m.message.includes("多余"),
          ),
        );
        assert.ok(
          firstCheck.some((m) => m.line === 4 && m.message.includes("多余")),
        );
        assert.ok(
          evidence.afterSwitchMarkers.some((m) => m.range.start.line === 3),
        );
        assert.ok(sameBlocks, "Invalid source must never mutate native blocks");
        assert.equal(evidence.afterSwitchState.synced, valid);
        // Explicit save preserves invalid source alongside the last valid SB3.
        assert.equal(await js('sxStudio.run("core.save")'), true);
      }
    } else if (!exported) {
      await wait(
        "snapxProject.read(diagRole.id).text===" + JSON.stringify(invalid),
      );
      await act("check");
      assert.ok((await js(marker)).some((m) => m.range.start.line === 3));
      assert.equal(await js("snapxProject.read(diagRole.id).synced"), valid);
      await capture("recovered-invalid");
      const before = await js(blocks);
      const corrected = valid.replace(
        "移动(30)",
        "移动(25 + 5) // + 尾缀在注释中合法",
      );
      await input(corrected);
      await wait(
        "snapxProject.read(diagRole.id).synced===" + JSON.stringify(corrected),
      );
      await act("check");
      assert.deepEqual(await js(marker), []);
      assert.notEqual(before, await js(blocks));
      await act("beside");
      await wait(
        'ScratchBlocks.getMainWorkspace()?.getAllBlocks().some(b=>b.type==="operator_add")',
      );
      await js(
        'window.diagStarts=0;vm.once("PROJECT_START",()=>diagStarts++);true',
      );
      await tap(
        'document.querySelector("#stage-view [class*=green-flag_green-flag_]")',
      );
      await wait(
        'diagStarts===1 && vm.runtime.targets.find(t=>t.getName()==="Dango Cat").x===-70',
      );
      runs.push({
        phase: "corrected",
        x: await js('vm.runtime.targets.find(t=>t.getName()==="Dango Cat").x'),
        errors: await js(marker),
      });
      await act("stop");
      await capture("corrected-native-run");
      await act("export");
      assert.ok(fs.existsSync(path.join(data, "delivered.sb3")));
      assert.equal(await js('sxStudio.run("core.save")'), true);
      fs.writeFileSync(
        path.join(data, "final-source.snapx"),
        await js("snapxProject.full()"),
      );
    }
    if (exported) {
      await act("beside");
      await wait(
        'ScratchBlocks.getMainWorkspace()?.getAllBlocks().some(b=>b.type==="operator_add")',
      );
      const text = await js("snapxProject.read(diagRole.id).text");
      await input(text.replace("25 + 5", "25 + 6"));
      await act("check");
      assert.deepEqual(await js(marker), []);
      await js(
        'window.diagStarts=0;vm.once("PROJECT_START",()=>diagStarts++);true',
      );
      await tap(
        'document.querySelector("#stage-view [class*=green-flag_green-flag_]")',
      );
      await wait(
        'diagStarts===1 && vm.runtime.targets.find(t=>t.getName()==="Dango Cat").x===-69',
      );
      runs.push({
        phase: "SB3 reloaded and recompiled",
        x: await js('vm.runtime.targets.find(t=>t.getName()==="Dango Cat").x'),
        errors: await js(marker),
      });
      await act("stop");
      await capture("sb3-reloaded-recompiled");
    }
    assert.deepEqual(events, []);
    assert.equal(win.isVisible(), false);
    assert.equal(win.isFocused(), false);
    fs.writeFileSync(
      path.join(data, "passed.json"),
      JSON.stringify(
        {
          baseline,
          reopened,
          exported,
          hidden: true,
          nativeEvents: events,
          runs,
        },
        null,
        2,
      ),
    );
    require("electron").app.exit(0);
  } catch (e) {
    await capture("failure").catch(() => {});
    fs.writeFileSync(path.join(data, "failure.txt"), String(e.stack || e));
    throw e;
  }
}
async function verify(build, evidence) {
  assert.ok(!fs.existsSync(evidence), "Use fresh evidence");
  fs.mkdirSync(evidence, { recursive: true });
  const runtime = fs.mkdtempSync(
      path.join(os.tmpdir(), "sx-diagnostics-runtime-"),
    ),
    target = path.join(runtime, "app");
  fs.cpSync(
    path.resolve(
      __dirname,
      process.env.SX_BASE_APP ? path.join(path.resolve(process.env.SX_BASE_APP), "Contents/Resources/app") : "../release/SnapX Studio 0.5.3-sync.app/Contents/Resources/app",
    ),
    target,
    { recursive: true },
  );
  fs.cpSync(path.join(build, "lib"), path.join(target, "lib"), {
    recursive: true,
  });
  function ungzip(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) ungzip(p);
      else if (e.name.endsWith(".gz")) fs.rmSync(p);
    }
  }
  ungzip(path.join(target, "lib/frontend"));
  fs.copyFileSync(__filename, path.join(target, "verify-diagnostics.cjs"));
  fs.writeFileSync(
    path.join(target, "probe.cjs"),
    "module.exports=require('./verify-diagnostics.cjs').probe;\n",
  );
  fs.writeFileSync(path.join(evidence, "runtime-path"), target);
  const first = path.join(evidence, "edited");
  await require("./verify-functions.cjs").prepare(first);
  const cases =
    process.env.SX_DIAGNOSTICS_BASELINE === "1"
      ? [[first, []]]
      : [
          [first, []],
          [path.join(evidence, "reopened"), ["--reopened"]],
          [path.join(evidence, "exported"), ["--reopened", "--exported"]],
        ];
  for (const [data, extra] of cases) {
    if (extra.length) {
      fs.mkdirSync(data);
      fs.writeFileSync(path.join(data, ".snapx-verify"), "");
      const project = path.join(data, "project");
      if (extra.includes("--exported")) {
        const { Directory, loadFile } = require("./storage/project.cjs");
        fs.mkdirSync(project);
        await new Directory(project).prepare(
          await loadFile(path.join(evidence, "reopened/delivered.sb3")),
        );
      } else
        fs.cpSync(path.join(first, "project"), project, { recursive: true });
      fs.writeFileSync(path.join(data, "workspace"), project);
    }
    const log = fs.openSync(path.join(data, "electron.log"), "w");
    try {
      cp.execFileSync(
        path.resolve(
          __dirname,
          "../node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
        ),
        [target, "--verify", ...extra],
        {
          env: { ...process.env, SX_TEST_DIRECTORY: data },
          stdio: ["ignore", log, log],
          timeout: 150000,
        },
      );
    } finally {
      fs.closeSync(log);
    }
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(data, "passed.json"))).hidden,
      true,
    );
  }
  console.log("DIAGNOSTICS PASS", evidence);
}
module.exports = { probe, verify };
if (require.main === module)
  verify(path.resolve(process.argv[2]), path.resolve(process.argv[3])).catch(
    (e) => {
      console.error(e);
      process.exitCode = 1;
    },
  );
