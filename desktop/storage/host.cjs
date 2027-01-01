const fs = require('node:fs/promises');
const path = require('node:path');
const { ipcMain, dialog } = require('electron');
const { Directory, materialize, loadFile, atomic, bytes } = require('./project.cjs');
module.exports = function install(win, url, verify, data) {
  const wc = win.webContents;
  const standalone = process.argv.includes('--mcp-server');
  const output = standalone && process.env.SX_MCP_OUTPUT_DIR;
  let current, switching = false;
  const drafts = new (require('./untitled.cjs').Untitled)(data);
  const active = () => {
    const u = new URL(wc.getURL());
    return u.origin === url ? decodeURIComponent(u.hash.slice(1)) : '';
  };
  const project = () => {
    if (!current || active() !== current.root) throw Error('当前没有分体工程');
    return current;
  };
  // The user authorizes a directory via the native picker. Renderer commands
  // never supply an absolute path to read or overwrite.
  let imageWatcher, imageTimer;
  wc.once('destroyed', () => { imageWatcher?.close(); clearTimeout(imageTimer); });
  async function open() {
    switching = false;
    current = undefined;
    imageWatcher?.close();
    clearTimeout(imageTimer);
    const root = active();
    if (!path.isAbsolute(root)) return null;
    const dir = new Directory(root);
    if (!(await dir.get('.snapx-studio/import.json')) && !(await dir.get('.snapx-studio/transaction.json'))) {
      const raw = await dir.get('project.json');
      if (!raw) return null;
      let cfg;
      try {
        cfg = JSON.parse(raw);
      } catch {
        return null;
      }
      if (!cfg.scene || !Array.isArray(cfg.sources)) return null;
    }
    const {state, draft, raw: recovery} = await dir.openWithRecovery();
    if (state?.corruptRecovery) {
      const {path, reason, rolledBack} = state.corruptRecovery;
      console.warn('恢复稿损坏，已打开保存版本' + (rolledBack ? '并回滚工作副本' : '') + '。备份：', path, reason);
    }
    const untitled = await drafts.owns(root);
    if (!state) return null;
    try {
      imageWatcher = require('node:fs').watch(root, {recursive:true}, (_, name) => {
        if (!name || !require('./images.cjs').imageCandidate(name)) return;
        clearTimeout(imageTimer);
        imageTimer = setTimeout(() => {
          if (current === dir && !wc.isDestroyed()) wc.send('sx:images');
        }, 450);
      });
      imageWatcher.on('error', e => console.warn('图片监听暂停', e.message));
    } catch (e) { console.warn('图片监听不可用', e.message); }
    if (draft) {
      const response = untitled || verify
        ? 0
        : (
            await dialog.showMessageBox(win, {
              type: 'question',
              message: '发现未保存的工程和源码草稿',
              detail: '恢复时保留磁盘版本作为备份。',
              buttons: ['恢复草稿', '打开磁盘版本'],
              cancelId: 1,
            })
          ).response;
      if (response === 0) {
        dir.origin = draft;
        current = dir;
        return { ...draft, untitled, recovered: true, fresh: dir.fresh,
          obsoleteSources: (dir.config?.sources || []).filter(p => !draft.units.some(u => u.path === p)) };
      }
      await atomic(path.join(root, '.snapx-studio', 'skipped-' + Date.now() + '.sxproj'), recovery);
      await dir.discard();
    }
    current = dir;
    return { ...state, untitled, fresh: dir.fresh };
  }
  async function switchTo(mode, source) {
    let root;
    if (mode === 'workspace') {
      // Theia's folder/recent picker already resolved the URI. Validate again
      // in the host and use the same confirmed navigation as native menus.
      root = source;
      if (typeof root !== 'string' || !path.isAbsolute(root)) throw Error('无效的工程路径');
      const stat = await fs.stat(root);
      if (!stat.isDirectory() && !(stat.isFile() && /\.(theia-workspace|code-workspace)$/i.test(root)))
        throw Error('请选择工程目录或工作区文件');
    } else if (mode === 'folder') {
      const r = await dialog.showOpenDialog(win, {
        title: '打开分体工程',
        buttonLabel: '打开工程',
        properties: process.platform === 'darwin' ? ['openDirectory', 'openFile'] : ['openDirectory'],
        ...(process.platform === 'darwin' ? {
          message: '选择工程文件夹，或进入文件夹选择 project.json',
          filters: [{ name: '分体工程清单', extensions: ['json'] }],
        } : {}),
      });
      if (r.canceled || !r.filePaths.length) return false;
      root = await Directory.selectedRoot(r.filePaths[0]);
    } else if (mode === 'new' || mode === 'close') {
      root = await drafts.create();
    } else {
      if (mode === 'previous') {
        const dir = project();
        const previous = await dir.serialize(() => dir.get('.snapx-studio/previous.sxproj'));
        if (!previous) throw Error('此工程还没有上一份保存记录');
        source = JSON.parse(previous);
        if (source.projectId !== dir.base.projectId || !source.sb3) throw Error('历史记录不属于当前工程');
        source.title += '-恢复-v' + source.version;
        source.projectId = require('node:crypto').randomUUID();
      } else if (mode === 'import') {
        let pickedPath = typeof source === 'string' && path.isAbsolute(source) ? source : undefined;
        if (pickedPath) {
          const stat = await fs.stat(pickedPath);
          if (!stat.isFile() || !/\.(sb3|sxproj|snapx)$/i.test(pickedPath))
            throw Error('请选择 .sb3、.sxproj 或 .snapx 文件');
        } else {
          const r = await dialog.showOpenDialog(win, {
            title: '导入工程副本',
            properties: ['openFile'],
            filters: [{ name: 'Scratch / SnapX', extensions: ['sb3', 'sxproj', 'snapx'] }],
          });
          if (r.canceled) return false;
          pickedPath = r.filePaths[0];
        }
        source = await loadFile(pickedPath);
        if (/\.sb3$/i.test(pickedPath)) {
          const fixed = await require('./procedures.cjs').repair(bytes(source.sb3));
          if (fixed.changes.length) {
            const result = await dialog.showMessageBox(win, {
              type: 'warning',
              message: '发现 ' + fixed.changes.length + ' 处自定义积木的参数与调用不符',
              detail:
                fixed.changes
                  .slice(0, 6)
                  .map((c) => c.target + '：' + c.from + ' → ' + c.to)
                  .join('\n') + '\n原文件保持不变。',
              buttons: ['修复后导入副本', '按原样导入', '取消'],
              defaultId: 0,
              cancelId: 2,
            });
            if (result.response === 2) return false;
            if (result.response === 0) source.sb3 = fixed.buffer.toString('base64');
          }
        }
      } else if (mode !== 'convert' || !source?.sb3) throw Error('未知的工程操作');
      const r = await dialog.showSaveDialog(win, {
        title: '创建分体工程目录',
        defaultPath: path.basename(source.title || '作品') + '-分体',
        buttonLabel: '创建目录',
      });
      if (r.canceled) return false;
      root = r.filePath;
      await fs.mkdir(root, { recursive: false });
      await new Directory(root).prepare(source);
    }
    if (!(await confirmSwitch())) return false;
    navigate(root);
    return true;
  }
  async function confirmSwitch() {
    const dirty = await wc.executeJavaScript('window.sxStudio?.dirty(true)');
    if (dirty === 'review') return false;
    if (!dirty) return true;
    const { response } = await dialog.showMessageBox(win, {
      type: 'question', message: '切换作品前保存当前作品吗？',
      detail: '不保存会放弃当前编辑；未命名作品的私有恢复副本仍会保留。',
      buttons: ['保存', '不保存', '取消'], defaultId: 0, cancelId: 2,
    });
    if (response === 2) return false;
    if (response === 0) return !!await wc.executeJavaScript('sxStudio.save({ switching: true })');
    // Preserve the full private snapshot before releasing Monaco's dirty guard.
    if (await drafts.owns(active())) await wc.executeJavaScript('sxStudio.suspend()');
    await wc.executeJavaScript('sxStudio.release()');
    return true;
  }
  function navigate(root) {
    const oldURL = wc.getURL();
    setImmediate(async () => {
      if (wc.isDestroyed() || wc.getURL() !== oldURL) return;
      const targetUrl =
        url +
        '/?' +
        (verify ? 'verify&' : '') +
        'project=' +
        Date.now() +
        '#' +
        encodeURI(root).replace(/#/g, '%23');
      const confirmed = (event) => {
        if (wc.getURL() === oldURL) event.preventDefault();
      };
      wc.once('will-prevent-unload', confirmed);
      try {
        if ((await wc.executeJavaScript('window.sxStudio?.dirty()')) !== false || wc.getURL() !== oldURL)
          throw Error('作品在切换前发生变化，已保留当前编辑并取消切换。');
        await wc.loadURL(targetUrl);
      } catch (error) {
        switching = false;
        if (verify) console.error('SNAPX switch failed', error.message);
        else if (!wc.isDestroyed())
          await dialog.showMessageBox(win, { type: 'error', message: '无法打开工程', detail: error.message });
      } finally {
        wc.removeListener('will-prevent-unload', confirmed);
      }
    });
  }
  ipcMain.handle('sx:directory', async (event, op, payload) => {
    if (event.sender !== wc || event.senderFrame !== wc.mainFrame || !active()) throw Error('工作台不可用');
    if (op === 'open') return open();
    if (op === 'switch') {
      if (switching) return false;
      switching = true;
      try {
        const result = await switchTo(payload.mode, payload.source);
        if (!result) switching = false;
        return result;
      } catch (error) { switching = false; throw error; }
    }
    if (op === 'confirmSwitch') return confirmSwitch();
    if (op === 'activate') {
      if (!current?.promoted || payload !== current.promoted) throw Error('无效的正式工程切换');
      switching = true;
      navigate(payload);
      return true;
    }
    const dir = project();
    return dir.serialize(async () => {
      if (op === 'accept-images') return require('./images.cjs').accept(dir,payload);
      if (op === 'images') return require('./images.cjs').scan(dir);
      if (op === 'versions') return require('./versions.cjs').review(dir);
      if (op === 'retire') {
        await dir.put(
          '.snapx-studio/deleted-' + require('node:crypto').randomUUID() + '.json',
          JSON.stringify(payload),
        );
        return true;
      }
      if (op === 'reserve') return dir.reserve(payload);
      if (op === 'project') return dir.project(payload);
      if (op === 'save' && await drafts.owns(dir.root)) {
        await dir.checkpoint(payload);
        const r = await dialog.showSaveDialog(win, {
          title: '保存未命名作品为分体工程', defaultPath: '未命名作品', buttonLabel: '保存作品',
        });
        if (r.canceled || !r.filePath) return false;
        const result = await drafts.promote(dir, payload, r.filePath);
        dir.promoted = result.root;
        return result;
      }
      if (op === 'initialize') {
        if (!dir.fresh) throw Error('工程已经初始化');
        return dir.save(payload);
      }
      if (op === 'save' || op === 'checkpoint') return dir[op](payload);
      if (op === 'discard') return await drafts.owns(dir.root) ? true : dir.discard();
      if (op === 'sprite') return require('../agent/sprite.cjs')(payload);
      if (op === 'preview') {
        const { sb3 } = await materialize(dir.origin || dir.base, payload);
        const { scene } = await require('./project.cjs').fromZip(bytes(sb3));
        if (Object.keys(scene.extensionURLs || {}).length) throw Error('副本暂不加载外部扩展网址');
        return sb3;
      }
      if (op === 'pack' || op === 'export') {
        if (standalone && op === 'export' && !output)
          throw Error('独立会话未配置交付目录；请由启动者指定 --output-dir');
        const value = await materialize(dir.origin || dir.base, payload);
        const ext = op === 'pack' ? '.sxproj' : '.sb3';
        if (standalone && op === 'export') {
          // A fresh directory keeps earlier exports intact. The caller cannot
          // supply paths through MCP, and session cleanup doesn't own this dir.
          const delivery = await fs.mkdtemp(path.join(output, 'snapx-'));
          const file = path.join(delivery, '作品.sb3');
          try {
            await atomic(file, bytes(value.sb3));
          } catch (error) {
            await fs.rm(delivery, { recursive: true, force: true }).catch(() => {});
            throw error;
          }
          return { artifactPath: file };
        }
        const r = verify
          ? { filePath: path.join(data, 'delivered' + ext) }
          : await dialog.showSaveDialog(win, {
              defaultPath: path.basename(value.title) + ext,
              filters: [{ name: ext.slice(1).toUpperCase(), extensions: [ext.slice(1)] }],
            });
        if (r.canceled) return false;
        if (!r.filePath.toLowerCase().endsWith(ext)) throw Error('请选择 ' + ext + ' 文件名');
        await atomic(r.filePath, op === 'pack' ? JSON.stringify(value) : bytes(value.sb3));
        return { artifactPath: r.filePath };
      }
      throw Error('未知的保存操作');
    });
  });
};
