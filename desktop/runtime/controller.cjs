// One version for the lifetime of a workbench document. Never replace the VM inside a running project.
const fs = require('node:fs'),
  path = require('node:path');
const { readPack, packPath, atomic } = require('./archive.cjs');
const builtin = { id: '', refs: {} };
const label = (pack) =>
  pack.id
    ? 'TurboWarp ' + pack.refs['scratch-gui'].slice(0, 7) + ' · VM ' + pack.refs['scratch-vm'].slice(0, 7)
    : '随附版 · VM c482342';
function create(dir, log) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const marker = path.join(dir, 'active.json');
  function installed(id) {
    if (id === '') return builtin;
    const { refs } = readPack(packPath(dir, id), id);
    return { id, refs };
  }
  let active = builtin,
    previous = '',
    busy = false;
  if (fs.existsSync(marker))
    try {
      const saved = JSON.parse(fs.readFileSync(marker, 'utf8'));
      active = installed(saved.active);
      previous = saved.previous || '';
    } catch (e) {
      log('组件异常，已恢复随附版：' + e.message);
      atomic(marker, JSON.stringify({ active: '', previous: '' }));
    }
  function stage(file) {
    const { refs, id, bytes } = readPack(file);
    atomic(packPath(dir, id), bytes);
    return { refs, id };
  }
  const commit = (next, last) => {
    atomic(marker, JSON.stringify({ active: next.id, previous: last.id }));
    previous = last.id;
  };
  const after = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  function attach(win) {
    const wc = win.webContents,
      js = (script) => wc.executeJavaScript(script, true);
    const running = '!!window.vm?.runtime?.threads?.some(t=>!t.updateMonitor)';
    async function inspect() {
      if (!(await js('!!window.sxStudio'))) throw Error('工作台尚未就绪');
      if (await js(running)) throw Error('请先停止运行中的作品');
      if (await js('sxStudio.dirty()')) throw Error('请先保存修改并处理同步冲突');
      return js('window.snapxProject?.list()?.projectId || (window.sxComponents ? "loose" : "")');
    }
    async function load(href, projectId, target) {
      active = target;
      // A URL containing only the same workspace hash can be handled as an in-page jump.
      const dest = new URL(href);
      dest.searchParams.set('sxRuntime', require('node:crypto').randomUUID());
      const oldAddress = wc.getURL();
      const handoff = (event) => {
        // This listener exists only for the one navigation after the clean-project checks.
        if (wc.getURL() === oldAddress) {
          log('SNAPX component: confirmed clean document handoff');
          event.preventDefault();
        }
      };
      wc.once('will-prevent-unload', handoff);
      try {
        await wc.loadURL(dest.href);
      } finally {
        wc.removeListener('will-prevent-unload', handoff);
      }
      for (let n = 0; n < 300; n++) {
        if (
          await js(
            '!!window.sxStudio && window.snapxProject?.list().projectId===' +
              JSON.stringify(projectId) +
              ' && !!window.vm?.renderer && !!window.vm.runtime.getTargetForStage() && (window.sxComponents?.upstream?.["scratch-gui"]||"")===' +
              JSON.stringify(target.refs['scratch-gui'] || ''),
          )
        )
          return;
        if (n === 45 || n === 185) {
          const state = await js(
            '({shell:!!window.sxStudio,project:!!window.snapxProject,vm:!!window.vm,stage:!!window.vm?.renderer,gui:window.sxComponents?.upstream?.["scratch-gui"]||"builtin"})',
          );
          log('SNAPX component progress ' + JSON.stringify(state));
        }
        await after(100);
      }
      throw Error('组件未能恢复当前作品');
    }
    async function switchTo(candidate) {
      if (busy) throw Error('正在切换组件');
      busy = true;
      const old = active,
        href = wc.getURL();
      try {
        const project = await inspect();
        const next = installed(candidate.id);
        if (next.id === old.id) {
          commit(next, installed(previous));
          return '当前已使用 ' + label(old);
        }
        // A loose .snapx may own unsaved media in RAM even if its text looks clean.
        if (project === 'loose') {
          commit(next, old);
          return '已准备 ' + label(next) + '。单文件素材仍在内存中，本次保留当前环境，下次启动启用。';
        }
        await js('sxStudio.store()');
        await wc.session.flushStorageData();
        await wc.session.clearCache();
        if (wc.getURL() !== href || (await inspect()) !== project) throw Error('工程发生变化，请重新切换');
        if (!project) {
          commit(next, old);
          active = next;
          return '已切换到 ' + label(next);
        }
        try {
          // Do not accept input while checking that the replacement document is usable.
          await js('document.body.inert=true;true');
          if ((await inspect()) !== project || wc.getURL() !== href)
            throw Error('工程发生变化，请重新切换');
          await load(href, project, next);
          commit(next, old);
        } catch (e) {
          log('SNAPX component activation failed: ' + e.message);
          active = old;
          if (wc.getURL() === href && (await js('window.snapxProject?.list().projectId')) === project)
            throw e;
          await wc.session.clearCache();
          await load(href, project, old);
          throw Error(e.message + '，已恢复 ' + label(old));
        }
        return '已切换到 ' + label(next);
      } finally {
        if (!wc.isDestroyed())
          await js('if(document.body.inert) document.body.inert=false;true').catch(() => {});
        busy = false;
      }
    }
    const previousPack = () => installed(previous);
    async function menu(mode) {
      const { dialog } = require('electron');
      const tell = (message) => dialog.showMessageBox(win, { type: 'info', message });
      try {
        if (mode === 'info') {
          const saved = fs.existsSync(marker) ? JSON.parse(fs.readFileSync(marker, 'utf8')).active : '';
          return tell(
            '当前：' +
              label(active) +
              (saved !== active.id ? '\n下次启动：' + label(installed(saved)) : '') +
              '\n' +
              Object.entries(active.refs)
                .map(([k, v]) => k + ': ' + v.slice(0, 10))
                .join('\n'),
          );
        }
        let next;
        if (mode === 'install') {
          const selection = await dialog.showOpenDialog(win, {
            title: '选择已签名的 TurboWarp 组件包',
            properties: ['openFile'],
            filters: [{ name: 'SnapX TurboWarp', extensions: ['sxtw'] }],
          });
          if (selection.canceled) return;
          next = stage(selection.filePaths[0]);
        } else next = mode === 'previous' ? previousPack() : builtin;
        const project = await inspect();
        const r = await dialog.showMessageBox(win, {
          message: '切换到 ' + label(next) + '？',
          detail:
            project === 'loose'
              ? '单文件作品可能有尚未导出的素材。下次启动时切换。'
              : project
                ? '当前窗口会重新载入已保存的分体工程。运行进度和编辑器撤销栈不会保留。'
                : '下次打开舞台时使用新组件。',
          buttons: ['切换', '取消'],
          cancelId: 1,
        });
        if (r.response === 0) await tell(await switchTo(next));
      } catch (e) {
        await tell(e.message);
      }
    }
    return {
      switchTo,
      stage,
      menu,
      previousPack,
      get active() {
        return active;
      },
    };
  }
  return {
    attach,
    get id() {
      return active.id;
    },
    get busy() {
      return busy;
    },
  };
}
module.exports = { create };
