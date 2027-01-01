// Owned private workspaces are retained as recovery archives, never removed as
// part of a switch or promotion. Only the active session pointer is replaced.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Directory, atomic, materialize, fmt } = require('./project.cjs');
class Untitled {
  constructor(data) {
    this.root = path.join(data, 'untitled');
    this.pointer = path.join(this.root, 'session.json');
  }
  async owns(root) {
    if (path.dirname(root) !== this.root || !/^[0-9a-f-]{36}$/.test(path.basename(root))) return false;
    try {
      if ((await fs.lstat(this.root)).isSymbolicLink() || (await fs.lstat(root)).isSymbolicLink()) return false;
      const marker = JSON.parse(await fs.readFile(path.join(root, '.snapx-studio/untitled.json'), 'utf8'));
      return marker.id === path.basename(root) && marker.format === 'snapx-untitled/1';
    } catch { return false; }
  }
  async create() {
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    if (process.platform !== 'win32') await fs.chmod(this.root, 0o700);
    const id = randomUUID(), root = path.join(this.root, id);
    await fs.mkdir(root, { mode: 0o700 });
    await new Directory(root).prepare({ title: '未命名作品', text: '舞台 {\n}\n\n角色 角色1 {\n}\n' });
    await atomic(path.join(root, '.snapx-studio/untitled.json'), JSON.stringify({ format: 'snapx-untitled/1', id }));
    return root;
  }
  async resume() {
    let raw;
    try { raw = await fs.readFile(this.pointer,'utf8'); }
    catch (e) { if (e.code === 'ENOENT') return; throw e; }
    let root;
    try { root = JSON.parse(raw)?.root; } catch { /* preserve and report below */ }
    if (typeof root === 'string' && await this.owns(root)) return root;
    const candidates = [];
    for (const entry of await fs.readdir(this.root,{withFileTypes:true})) {
      if (!entry.isDirectory()) continue;
      const folder = path.join(this.root,entry.name);
      if (await this.owns(folder)) candidates.push(folder);
    }
    throw Object.assign(Error('未命名作品的会话记录损坏或指向无效目录：' + this.pointer),
      {code:'SX_SESSION_INVALID', candidates});
  }
  async hydrate(root) {
    if (!await this.owns(root)) return;
    const dir = new Directory(root), saved = await dir.open();
    return dir.guarded(() => this.restore(dir,saved));
  }
  async restore(dir,saved) {
    const raw = await dir.get('.snapx-studio/recovery.sxproj');
    if (!raw) return;
    const draft = JSON.parse(raw);
    if (!saved?.projectId || draft.projectId !== saved.projectId ||
        !Number.isSafeInteger(draft.version) || draft.version <= saved.version) return;
    if (draft.format !== fmt) throw Error('无法识别未命名作品恢复包');
    dir.origin = draft;
    // Create recovered sources and assets before the backend restores editor tabs.
    // Retired files remain until SplitProject can archive and close dirty tabs.
    // Older private workspaces projected new sprites without a working journal.
    // Only reconstruct entries for byte-identical files in a new sprite folder.
    // Preflight the entire set before recording ownership or creating missing files.
    const numbered = !!draft.imageFiles && (!!await dir.get('.snapx-studio/working.json') ||
      (JSON.stringify(draft.imageFiles) === JSON.stringify(saved.imageFiles) &&
       draft.units.every(u=>saved.units.some(v=>u.id===v.id && u.path===v.path))));
    const layout = await dir.layout(draft);
    const journal = '.snapx-studio/working.json';
    if (dir.config && !await dir.get(journal)) {
      const folders = new Set(saved.units.map(u => path.posix.dirname(u.path)));
      const legacy = new Set();
      for (const u of layout.data.units) {
        const folder = path.posix.dirname(u.path);
        if (u.name === null || !/^角色\/[^/]+$/.test(folder) || folders.has(folder)) continue;
        legacy.add(u.path);
        const target = layout.config.scene.targets.find(t => !t.isStage && t.name === u.name);
        for (const item of [...target.costumes, ...(target.sounds || [])]) {
          if (item.file.startsWith(folder + '/')) legacy.add(item.file);
        }
      }
      const entries = [];
      for (const file of legacy) {
        if (dir.stamps.has(file)) continue;
        const current = await dir.get(file);
        if (!current) continue;
        if (!current.equals(layout.writes.get(file))) throw Error('磁盘内容已更改，已保留外部文件：' + file);
        entries.push({ file, before: null, after: current.toString('base64') });
      }
      if (entries.length) await dir.put(journal, JSON.stringify(entries));
    }
    // A numbered recovery is already projected. Disk edits made after exit
    // must reach the scanner before any attempt to restore its media.
    if (!numbered) await dir.projectLayout(layout, true);
  }
  async select(root) {
    if (await this.owns(root)) await atomic(this.pointer, JSON.stringify({ root }));
    else await fs.rm(this.pointer, { force: true });
  }
  async promote(dir, edit, target) {
    if (!await this.owns(dir.root)) throw Error('当前作品不是私有未命名作品');
    if (!path.isAbsolute(target) || target === this.root || target.startsWith(this.root + path.sep))
      throw Error('请选择私有暂存目录之外的正式位置');
    // mkdir without recursive/exist-ok is the ownership boundary: never write
    // into an existing directory, including an existing user's project.
    const value = await materialize(dir.origin || dir.base, edit);
    value.title = path.basename(target);
    await fs.mkdir(target, { mode: 0o700 });
    const formal = new Directory(target);
    await formal.prepare(value);
    await formal.open();
    await formal.save(value);
    return { root: target };
  }
}
module.exports = { Untitled };
