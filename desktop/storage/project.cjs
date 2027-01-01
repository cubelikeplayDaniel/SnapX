const images = require('./images.cjs');
// A directory is a CLI workspace. Sidecars hold IDE-only state, not a second editable source tree.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { isDeepStrictEqual: equal } = require('node:util');
const Zip = require(
  require('node:fs').existsSync(path.join(__dirname, 'jszip.cjs'))
    ? './jszip.cjs'
    : '../../../SnapX/scratch-gui/node_modules/@turbowarp/jszip',
);
const hash = (x, alg = 'sha256') => createHash(alg).update(x).digest('hex');
const fmt = 'snapx-studio/2',
  hidden = '.snapx-studio/';
const json = (x) =>
  JSON.stringify(
    x,
    null,
    x.scene?.targets.some((t) => Object.values(t.lists || {}).some(([, v]) => v?.length > 100000)) ? 0 : 2,
  ) + '\n';
const key = (t) => (t.isStage ? null : t.name);
const bytes = (b) => Buffer.from(b, 'base64');
const safe = (s) =>
  s
    .normalize('NFC')
    .replace(/[\x00-\x1f\\/:*?"<>|]/gu, '_')
    .replace(/^\.+|[. ]+$/g, '')
    .slice(0, 50) || '未命名';
const optional = async (f) =>
  fs.readFile(f).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
    return null;
  });
async function atomic(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), '.snapx-tmp-' + randomUUID());
  try {
    await fs.writeFile(tmp, value, { flag: 'wx', mode: 0o600, flush: true });
    await fs.rename(tmp, file);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
function valid(file) {
  if (
    typeof file !== 'string' ||
    !file ||
    file.includes('\\') ||
    file.includes('\0') ||
    file.split('/').some((p) => !p || p === '.' || p === '..')
  )
    throw Error('无效的工程相对路径：' + file);
  return file;
}
async function inside(dir, file) {
  let dest = dir;
  for (const p of valid(file).split('/')) {
    dest = path.join(dest, p);
    const st = await fs.lstat(dest).catch((e) => {
      if (e.code !== 'ENOENT') throw e;
    });
    if (st?.isSymbolicLink()) throw Error('工程路径不能使用符号链接：' + file);
  }
  return dest;
}
function checkScene(scene) {
  if (
    !Array.isArray(scene?.targets) ||
    scene.targets.filter((t) => t.isStage).length !== 1 ||
    new Set(scene.targets.map(key)).size !== scene.targets.length
  )
    throw Error('工程需要一个舞台，角色名必须唯一');
}
function* media(scene) {
  for (const t of scene.targets)
    for (const kind of ['costumes', 'sounds']) for (const item of t[kind] || []) yield { t, kind, item };
}
async function fromZip(value) {
  const zip = await Zip.loadAsync(value, { checkCRC32: true });
  const manifest = await zip.file('project.json')?.async('nodebuffer');
  if (!manifest) throw Error('缺少 project.json');
  const scene = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(manifest));
  checkScene(scene);
  for (const { item } of media(scene))
    if (!zip.file(item.assetId + '.' + item.dataFormat)) throw Error('缺少原始素材：' + item.name);
  return { zip, scene };
}
async function toZip(scene, assets) {
  const zip = new Zip();
  // Encode before JSZip splits the input: splitting UTF-16 can bisect a surrogate pair.
  zip.file('project.json', Buffer.from(JSON.stringify(scene), 'utf8'));
  for (const [name, value] of assets) zip.file(name, value);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
function validate(snapshot) {
  if (
    snapshot.format !== fmt ||
    !Array.isArray(snapshot.units) ||
    !snapshot.units.length ||
    typeof snapshot.sb3 !== 'string'
  )
    throw Error('分体工程备份格式不正确');
  const ids = new Set(),
    paths = new Set(),
    names = new Set();
  for (const u of snapshot.units) {
    const file = valid(u.path).normalize('NFC').toLowerCase();
    if (
      !u.id ||
      ids.has(u.id) ||
      names.has(u.name) ||
      paths.has(file) ||
      !file.endsWith('.snapx') ||
      file.startsWith(hidden) ||
      typeof u.text !== 'string' ||
      typeof u.synced !== 'string'
    )
      throw Error('分体文件绑定不完整或重复：' + u.path);
    ids.add(u.id);
    paths.add(file);
    names.add(u.name);
  }
  if (!names.has(null)) throw Error('舞台文件不能删除');
}
// Called under the project writer lock. Host and Directory share this exact
// snapshot, so a second read cannot select a different recovery generation.
async function readRecoverySafely(dir) {
  const file = hidden + 'recovery.sxproj';
  const raw = await dir.get(file);
  if (!raw) return {};
  try {
    const draft = JSON.parse(raw);
    validate(draft);
    return {raw, draft};
  } catch (error) {
    const backup = hidden + 'corrupt-' + Date.now() + '-' + randomUUID() + '.sxproj';
    const dest = await inside(dir.root, backup);
    // Reserve the name exclusively, then atomically move the original bytes.
    await fs.writeFile(dest, '', {flag:'wx', mode:0o600});
    await fs.rename(await inside(dir.root, file), dest);
    if (!(await dir.get(backup))?.equals(raw) || await dir.get(file))
      throw Error('隔离时恢复稿已更改，请检查备份：' + dest);
    return {corruptRecovery: {path: dest, reason: error.message}};
  }
}
async function loadFile(file) {
  const raw = await fs.readFile(file),
    title = path.parse(file).name;
  if (/\.sb3$/i.test(file)) {
    await fromZip(raw);
    return { title, sb3: raw.toString('base64') };
  }
  if (/\.snapx$/i.test(file)) return { title, text: new TextDecoder('utf8', { fatal: true }).decode(raw) };
  const data = JSON.parse(raw.toString());
  if (data.format === fmt) validate(data);
  else if (data.format !== 'snapx-workbench/1' || typeof data.text !== 'string')
    throw Error('无法识别这个工程');
  await fromZip(bytes(data.sb3));
  return { ...data, title: data.title || title };
}
// Renderer supplies VM baseline/current projections keyed by persistent id. Patch only
// fields that really changed; e.g. untouched native blocks may contain opaque inputs.
function mergeObject(raw, prev, next, field = false) {
  // Blockly can add an absent optional field ID when a dropdown is first drawn.
  // Never normalize inputs, shadow slots or values (in particular '' versus 0).
  if (
    field &&
    Array.isArray(raw) &&
    Array.isArray(prev) &&
    Array.isArray(next) &&
    raw.length >= 1 &&
    raw.length <= 2 &&
    raw[1] == null &&
    prev.length <= 2 &&
    next.length <= 2 &&
    prev[1] == null &&
    next[1] == null &&
    equal(prev[0], next[0]) &&
    equal(raw[0], next[0])
  )
    return raw;
  if (equal(prev, next)) return raw;
  // Treat a missing ancestor as a complete addition; never manufacture partial shadow nodes.
  if (prev === undefined || raw === undefined) return next;
  if (![raw, prev, next].every((o) => o && typeof o === 'object' && !Array.isArray(o))) return next;
  const result = { ...raw };
  for (const k of Object.keys(prev)) if (!Object.hasOwn(next, k)) delete result[k];
  for (const [k, v] of Object.entries(next))
    if (!equal(prev[k], v))
      Object.defineProperty(result, k, {
        value: mergeObject(raw[k], prev[k], v, field || k === 'fields'),
        enumerable: true,
        configurable: true,
        writable: true,
      });
  return result;
}
// VM assigns fresh IDs to sprite reporters on load. Match those by their
// original owner and field, but retain the archive ID and any opaque metadata.
function mergeMonitors(original, before, after, renamed) {
  const matches = new Map();
  const unused = new Set(original.monitors || []);
  for (const m of before.monitors || []) {
    const v =
      [...unused].find((x) => x.id === m.id) ||
      [...unused].find(
        (x) => x.spriteName === m.spriteName && x.opcode === m.opcode && equal(x.params, m.params),
      );
    if (v) {
      unused.delete(v);
      matches.set(m.id, v);
    }
  }
  const edits = new Map();
  const extras = [];
  for (const m of after.monitors || []) {
    const old = (before.monitors || []).find((v) => v.id === m.id);
    const native = matches.get(m.id);
    if (native) {
      edits.set(native, mergeObject(native, old, m));
      continue;
    }
    // A toolbox visit materializes hidden variable/list checkboxes even when
    // the source never saved a monitor for that variable. Keep genuine additions.
    const field =
      m.opcode === 'data_listcontents' ? 'lists' : m.opcode === 'data_variable' ? 'variables' : null;
    if (!m.visible && field && original.targets.some((t) => Object.hasOwn(t[field] || {}, m.id))) continue;
    if (!old || !equal(old, m)) extras.push(m);
  }
  return (original.monitors || [])
    .filter((m) => unused.has(m) || edits.has(m))
    .map((native) => {
      const m = edits.get(native) || native;
      // Use the native owner exactly once, including for hidden monitors the
      // runtime never instantiated. A->B, B->A must not rename a monitor twice.
      const owner = renamed.get(native.spriteName);
      return owner && m.spriteName === native.spriteName ? { ...m, spriteName: owner } : m;
    })
    .concat(extras);
}
async function materialize(base, edit) {
  const added = new Map(edit.assets || []);
  delete edit.assets;
  if (
    edit.delta &&
    base?.sb3 &&
    !added.size &&
    equal(edit.delta.before, edit.delta.after) &&
    edit.delta.before.targets.every((target, i) =>
      equal(Object.keys(target.blocks || {}), Object.keys(edit.delta.after.targets[i].blocks || {}))) &&
    edit.delta.links.every((p, i) => p.before === i)
  ) {
    edit.sb3 = base.sb3;
    delete edit.delta;
    validate(edit);
    return edit;
  }
  const original = base?.sb3 && (await fromZip(bytes(base.sb3)));
  const live = edit.sb3 && (await fromZip(bytes(edit.sb3)));
  if (edit.delta) {
    const patch = edit.delta;
    // Unchanged top-level fields can return the original object by reference.
    // Keep original owners and lists intact while applying target changes.
    const scene = { ...mergeObject(
      original?.scene || patch.before,
      { ...patch.before, targets: null },
      { ...patch.after, targets: null },
    ) };
    // The VM can rename a sprite while leaving monitor.spriteName untouched.
    // Resolve the original owner by the same target links as the script patch.
    const renamed = new Map();
    for (const [i, link] of patch.links.entries()) {
      const current = patch.after.targets[i];
      if (link.before >= 0 && link.name != null && !current.isStage && link.name !== current.name)
        renamed.set(link.name, current.name);
    }
    if (original && (renamed.size || !equal(patch.before.monitors, patch.after.monitors))) {
      const monitors = mergeMonitors(original.scene, patch.before, patch.after, renamed);
      if (monitors.length || original.scene.monitors) scene.monitors = monitors;
      else delete scene.monitors;
    }
    scene.targets = patch.after.targets.map((current, i) => {
      const pair = patch.links[i],
        prev = patch.before.targets[pair.before],
        orig = (original?.scene || patch.before).targets.find((t) => key(t) === pair.name);
      let target = prev && orig ? mergeObject(orig, prev, current) : current;
      // Scratch restores top-level scripts in block-map order. A three-way
      // patch preserves the old key order and appends new keys, even when
      // compilation moved a stack. Save the live ordering without replacing
      // the merged block payloads or dropping archival-only entries.
      if (prev?.blocks && current.blocks && target.blocks &&
          !equal(Object.keys(prev.blocks), Object.keys(current.blocks))) {
        const merged = target.blocks;
        const blocks = Object.fromEntries(
          [...new Set([...Object.keys(current.blocks), ...Object.keys(merged)])]
            .filter(id => Object.hasOwn(merged, id))
            .map(id => [id, merged[id]]),
        );
        target = { ...target, blocks };
      }
      // Array replacement would normalize *every* native costume or sound
      // when the user changed just one. Match unmodified assets unambiguously.
      for (const kind of ['costumes','sounds']) {
        if (!prev || !orig || equal(prev[kind],current[kind]) || !current[kind]) continue;
        // Reserve exact matches first. A rename is unambiguous only if one
        // unmatched old and new entry share the same asset and format.
        const prior = prev[kind] || [], next = current[kind];
        const available = new Set(prior.keys()), matches = new Map();
        const sameAsset = (a,b) => a?.assetId && a.assetId === b.assetId && a.dataFormat === b.dataFormat;
        for (const exact of [true,false]) for (const [i,item] of next.entries()) {
          if (matches.has(i)) continue;
          const candidates = [...available].filter(j => sameAsset(prior[j],item) && (!exact || prior[j].name === item.name));
          if (candidates.length !== 1 || (!exact && next.some((other,k) => k !== i && !matches.has(k) && sameAsset(other,item)))) continue;
          matches.set(i,candidates[0]); available.delete(candidates[0]);
        }
        target[kind] = next.map((item,i) => {
          const idx = matches.get(i), source = orig[kind]?.[idx];
          return sameAsset(source,item) && source.name === prior[idx].name ? mergeObject(source,prior[idx],item) : item;
        });
      }
      for (const id of pair.external || []) {
        const tuple = target.lists?.[id];
        if (!tuple) continue;
        const reference = orig?.lists?.[id]?.[1];
        if (!Array.isArray(reference)) throw Error('无法还原列表：' + tuple[0]);
        if (tuple[1] === null) target.lists[id] = [tuple[0], reference, ...tuple.slice(2)];
      }
      return target;
    });
    checkScene(scene);
    if (original && scene.monitors?.length) {
      const owners = new Map(patch.links.map((link,i) => [link.name,scene.targets[i]]));
      const rawOwners = new Map(original.scene.targets.map(t => [key(t),t]));
      const native = new Map((original.scene.monitors || []).map(m => [m.id,m]));
      scene.monitors = scene.monitors.filter(m => {
        const prior = native.get(m.id);
        if (!prior) return true;
        const name = prior.spriteName ?? null;
        const old = rawOwners.get(name), current = owners.get(name);
        if (!old) return true;
        if (!current) return false;
        const kind = prior.opcode === 'data_listcontents' ? 'lists' : prior.opcode === 'data_variable' ? 'variables' : null;
        return !kind || !Object.hasOwn(old[kind] || {},m.id) || Object.hasOwn(current[kind] || {},m.id);
      });
    }
    const assets = new Map();
    const referenced = new Set(
      original ? Array.from(media(original.scene), ({ item }) => item.assetId + '.' + item.dataFormat) : [],
    );
    for (const entry of Object.values(original?.zip.files || {})) {
      if (
        !entry.dir &&
        entry.name !== 'project.json' &&
        /^[0-9a-f]{32}\.[a-z0-9]+$/i.test(entry.name) &&
        !referenced.has(entry.name)
      )
        assets.set(entry.name, await entry.async('nodebuffer'));
    }
    for (const { item } of media(scene)) {
      const k = item.assetId + '.' + item.dataFormat;
      if (assets.has(k)) continue;
      const entry = original?.zip.file(k) || live?.zip.file(k);
      if (entry) assets.set(k, await entry.async('nodebuffer'));
      else if (added.has(k)) assets.set(k, Buffer.from(added.get(k)));
      else throw Error('无法保留素材：' + item.name);
    }
    edit.sb3 = (await toZip(scene, assets)).toString('base64');
  }
  delete edit.delta;
  validate(edit);
  return edit;
}
class Directory {
  // Resolve only a user-selected project root or its exact manifest. Selecting
  // another JSON file must never implicitly open the enclosing workspace.
  static async selectedRoot(selected) {
    const invalid = '请选择分体工程目录或其中的 project.json';
    if (!selected || !path.isAbsolute(selected)) throw Error(invalid);
    const stat = await fs.lstat(selected);
    let root = selected;
    if (!stat.isDirectory()) {
      if (!stat.isFile() || path.basename(selected) !== 'project.json') throw Error(invalid);
      root = path.dirname(selected);
    }
    let raw = await new Directory(root).get('project.json');
    if (!raw) {
      // A first save interrupted before project.json is committed can be resumed
      // by open(). The picker only inspects the pending manifest, never writes it.
      const dir = new Directory(root);
      const pending = await dir.get(hidden + 'transaction.json');
      if (!pending) throw Error(invalid);
      const entry = JSON.parse(pending).find(x => x.file === 'project.json' && x.old === null);
      if (!entry) throw Error(invalid);
      raw = await dir.transactionContent(entry);
    }
    let config;
    try {
      config = JSON.parse(raw);
    } catch {
      throw Error('分体工程的 project.json 不是有效的 JSON');
    }
    if (!config?.scene || !Array.isArray(config.sources)) throw Error(invalid);
    return root;
  }

  constructor(root) {
    this.root = root;
    this.bom = new Set();
    this.stamps = new Map();
    this.reserved = new Set();
    this.busy = Promise.resolve();
  }
  async imageFolder(folder) { return inside(this.root, folder); }
  // Finder can rename 1-cat.svg to 1-Cat.svg on a case-insensitive volume.
  // The journal still has two logical entries. Never read or unlink the new
  // entry through the old spelling, including on rollback and crash recovery.
  async imageAlias(file, dest) {
    if (!images.managed(file)) return false;
    const actual = await fs.realpath(dest).catch(e => { if (e.code !== 'ENOENT') throw e; });
    return !!actual && path.basename(actual).normalize('NFC') !== path.basename(file).normalize('NFC');
  }
  async get(file) {
    const dest = await inside(this.root, file);
    return await this.imageAlias(file, dest) ? null : optional(dest);
  }
  async read(file) {
    const value = this.opening?.has(file) ? this.opening.get(file) : await this.get(file);
    this.stamps.set(file, value && hash(value));
    return value;
  }
  async put(file, value) {
    const dest = await inside(this.root, file);
    if (await this.imageAlias(file, dest)) throw Error('磁盘已有大小写不同的图片，已保留外部文件：' + file);
    await atomic(dest, value);
  }
  serialize(fn) {
    const pending = this.busy.then(fn);
    this.busy = pending.catch(() => {});
    return pending;
  }
  async prepare(source) {
    if ((await fs.readdir(this.root)).length) throw Error('请选择新的空目录');
    await this.put(hidden + 'import.json', JSON.stringify(source));
  }
  async transactionContent({ file, content, staged }) {
    if (!staged) return bytes(content);
    if (![hidden + 'previous.sxproj','project.json'].includes(file) || !/^[0-9a-f]{64}$/.test(staged)) throw Error('无效的清单暂存记录');
    const next = await this.get(hidden + (file === 'project.json' ? 'manifest.next' : 'previous.next'));
    if (!next || hash(next) !== staged) throw Error('暂存清单已更改，请检查工程备份');
    return next;
  }
  async recoverTransaction() {
    const journal = await this.get(hidden + 'transaction.json');
    if (!journal) return;
    const items = JSON.parse(journal);
    // Validate all paths and generations before the first write. Recheck each
    // destination on commit to catch changes made during preflight.
    const check = async (item, commit) => {
      const { file, old, content } = item;
      const managed = /\.(snapx|png|svg|jpg|jpeg|gif|bmp|wav|mp3)$/i.test(file);
      if (!managed && (content === null || (file !== 'project.json' && file !== hidden + 'state.json' && !(file === hidden + 'previous.sxproj' && item.staged))))
        throw Error('恢复路径无效');
      const existing = await this.get(file);
      if (content === null) {
        if (!existing) return;
        if (hash(existing) !== old) throw Error('待归档的角色已在磁盘上更改：' + file);
        const archive = await inside(this.root, hidden + 'removed/' + old + '/' + file);
        if (!commit) return;
        await fs.mkdir(path.dirname(archive), { recursive: true });
        await fs.rename(await inside(this.root, file), archive);
        await require('./working.cjs').prune(this, file);
        return;
      }
      const next = await this.transactionContent(item);
      if (existing && equal(existing, next)) return;
      if ((existing && hash(existing)) !== old) throw Error('恢复中发现磁盘变更，已保留两份内容：' + file);
      if (commit) await this.put(file, next);
    };
    for (const item of items) await check(item, false);
    for (const item of images.removalsFirst(items, 'content')) await check(item, true);
    await fs.unlink(await inside(this.root, hidden + 'transaction.json'));
    for (const item of items) if (item.staged)
      await fs.rm(await inside(this.root, hidden + (item.file === 'project.json' ? 'manifest.next' : 'previous.next')), { force: true });
  }
  async guarded(fn, opening = false) {
    const lock = await inside(this.root, hidden + 'writer.lock');
    await fs.mkdir(path.dirname(lock), { recursive: true });
    return require('./generation.cjs').exclusive(this,lock,fn,opening);
  }
  async open() {
    return (await this.openWithRecovery()).state;
  }
  async openWithRecovery() {
    return this.guarded(async () => {
      this.bom.clear();
      this.stamps.clear();
      this.reserved.clear();
      this.base = this.config = this.origin = this.liveImages = undefined;
      this.imagePlans?.clear();
      this.fresh = false;
      await this.recoverTransaction();
      const working = require('./working.cjs');
      await working.recoverRetire(this);
      const entries = await working.read(this);
      const state = await this.readSaved(entries);
      this.latest = state?.version ?? 0;
      const recoveredSources = new Map();
      const {raw, draft, corruptRecovery} = await readRecoverySafely(this);
      const newer = state?.projectId && draft?.projectId === state.projectId &&
        Number.isSafeInteger(draft.version) && draft.version > this.latest;
      if (newer) {
        const reserved = new Set(entries.filter(e => e.before === null && e.after !== null).map(e => e.file));
        for (const unit of draft.units) {
          if (reserved.has(unit.path) && !state.units?.some(u => u.path === unit.path || u.id === unit.id))
            recoveredSources.set(unit.path, Buffer.from(unit.text));
        }
        this.latest = draft.version;
      }
      try {
        // Never resume a destructive projection without a matching checkpoint.
        if (!newer && entries.length && (corruptRecovery || entries.some(e => e.before !== null))) {
          if (!this.config) throw Error('缺少正式工程清单，无法安全回滚');
          await working.rollback(this);
        } else if (entries.length) await working.resume(this, recoveredSources);
      } catch (cause) {
        if (!corruptRecovery) throw cause;
        throw Error('恢复稿损坏，工作副本无法安全回滚，已保留日志。备份：' +
          corruptRecovery.path + '。' + cause.message, {cause});
      }
      if (corruptRecovery && state) {
        if (entries.length) corruptRecovery.rolledBack = true;
        return {state: {...state, corruptRecovery}};
      }
      return newer ? {state, draft, raw} : {state};
    }, true);
  }
  async readSaved(entries) {
    const working = require('./working.cjs');
    // Reconstruct the saved generation from the journal without briefly removing
    // live files underneath Theia's concurrent layout/model restoration.
    this.opening = new Map(entries.map(e => [e.file, working.decode(e.before)]));
    try { return await this.openSaved(); }
    finally { this.opening = undefined; }
  }
  async openSaved() {
    const manifest = await this.read('project.json');
    if (!manifest) {
      const input = await this.get(hidden + 'import.json');
      if (!input) return;
      this.base = JSON.parse(input);
      this.fresh = true;
      return this.base;
    }
    const config = JSON.parse(manifest);
    if (!Array.isArray(config.sources) || !config.scene) return;
    // Only media descriptors are rewritten. Avoid cloning the Linux 64M-entry list.
    const scene = {
      ...config.scene,
      targets: config.scene.targets.map((t) => ({
        ...t,
        costumes: t.costumes.map((x) => ({ ...x })),
        sounds: (t.sounds || []).map((x) => ({ ...x })),
      })),
    };
    checkScene(scene);
    this.config = config;
    const rawState = await this.read(hidden + 'state.json');
    let state;
    try { state = rawState && JSON.parse(rawState); }
    catch (error) { if (!config.studio?.targetIds) throw error; }
    const rebuild = config.studio?.format === fmt && (!state || !Array.isArray(state.units));
    if (rebuild && state?.format === fmt && (state.version !== config.studio.version || state.projectId !== config.studio.id))
      throw Error('工程清单与恢复状态版本不一致，请从同一份备份还原工程');
    if (rebuild) {
      if (rawState) await this.put(hidden + 'damaged-state-' + hash(rawState) + '.json',rawState);
      state = {format:fmt, projectId:config.studio.id, version:config.studio.version, units:[]};
    }
    state ||= {};
    if (config.studio && state.format === fmt &&
        (config.studio.version !== state.version || config.studio.id !== state.projectId))
      throw Error('工程清单与恢复状态版本不一致，请从同一份备份还原工程');
    const assets = new Map();
    const rebuildImages = config.studio?.format === fmt && !Array.isArray(state.imageFiles);
    if (rebuildImages) state.imageFiles = [];
    for (const { item, t, kind } of media(scene)) {
      let data = await this.read(item.file);
      const record = state.imageFiles?.find(r=>r.file===item.file);
      if (record && images.managed(item.file) && /^[a-f0-9]{64}$/.test(record.hash) && (!data || hash(data)!==record.hash)) {
        data = await this.get(images.cache(record.hash));
        if (!data || hash(data)!==record.hash) throw Error('无法还原造型备份：'+item.file);
        this.stamps.set(item.file,record.hash);
      }
      if (!data?.length) throw Error('找不到素材或素材为空：' + item.file);
      if (rebuildImages && kind === 'costumes' && images.managed(item.file) && /^\d+-/.test(path.basename(item.file))) {
        const file = config.sources.find(f => config.sourceTargets?.[f] === key(t));
        const id = config.studio.targetIds?.[file], digest = hash(data);
        if (!id) throw Error('缺少造型所属角色：' + item.file);
        const record = {id,file:item.file,number:t.costumes.indexOf(item)+1,name:item.name,ext:item.dataFormat,hash:digest};
        state.imageFiles.push(record);
        const cache = await this.get(images.cache(digest));
        if (!cache || hash(cache) !== digest) await this.put(images.cache(digest),data);
      }
      if (kind === 'sounds' && item.dataFormat.toLowerCase() === 'wav' && item.sourceAudioId && item.sourceAudioId !== hash(data,'md5'))
        Object.assign(item, require('./wav.cjs').metadata(data,item.file));
      item.assetId = hash(data, 'md5');
      item.md5ext = item.assetId + '.' + item.dataFormat;
      assets.set(item.md5ext, data);
      delete item.file;
      delete item.sourceAudioId;
    }
    const files = [];
    for (const name of config.sources) {
      const text = await this.read(name);
      if (!text) throw Error('缺少源码，未删除对应角色：' + name);
      if (text.subarray(0,3).equals(Buffer.from([239,187,191]))) this.bom.add(name);
      const meta = state.units?.find((u) => u.path === name);
      const decoded = new TextDecoder('utf8', { fatal: true }).decode(text);
      files.push({
        ...(rebuild ? {synced:decoded} : meta),
        id: config.studio?.targetIds?.[name] ?? meta?.id,
        path: name,
        name: config.sourceTargets?.[name],
        text: decoded,
      });
    }
    for (const [file, content] of state.archiveMedia || []) {
      if (/^[a-f0-9]{32}\.[a-z0-9]+$/i.test(file) && !assets.has(file)) assets.set(file, bytes(content));
    }
    delete state.archiveMedia;
    const sb3 = (await toZip(scene, assets)).toString('base64');
    this.base = {
      ...state,
      title: config.title || path.basename(this.root),
      sb3,
      units: files,
      projectId: config.studio?.id || state.projectId || randomUUID(),
      version: config.studio?.version ?? state.version ?? 0,
    };
    if (state.format === fmt) validate(this.base);
    return this.base;
  }
  async update(edit, fn) {
    return this.guarded(async () => {
      if (await this.get(hidden + 'transaction.json')) throw Error('上次保存中断，请重新打开工程恢复');
      if (this.base?.projectId && edit.projectId !== this.base.projectId) throw Error('修改不属于当前工程');
      if (!Number.isSafeInteger(edit.version) || edit.version < this.latest) throw Error('工程版本已过期，已保留较新的内容');
      const result = await fn();
      this.latest = edit.version;
      return result;
    });
  }
  checkpoint(edit) { return this.update(edit, () => this.writeCheckpoint(edit)); }
  async writeCheckpoint(edit) {
    const data = await materialize(this.origin || this.base, edit);
    data.imageFiles = (this.liveImages || this.base)?.imageFiles;
    await this.put(hidden + 'recovery.sxproj', JSON.stringify(data));
    return true;
  }
  discard() { return this.guarded(() => this.resetWorking()); }
  async resetWorking(saved = false) {
    const reverted = await require('./working.cjs').rollback(this);
    this.reserved.clear();
    await fs.rm(await inside(this.root, hidden + 'recovery.sxproj'), { force: true });
    this.imagePlans?.clear();
    if (!saved) this.liveImages = this.origin = undefined;
    this.latest = this.base?.version ?? 0;
    return { obsoleteSources: reverted.filter(e => e.before === null && /\.snapx$/i.test(e.file) &&
      !this.config?.sources.includes(e.file)).map(e => e.file) };
  }
  async layout(edit) {
    const data = await materialize(this.origin || this.base, edit);
    const { sb3, units, ...state } = data;
    const { zip, scene } = await fromZip(bytes(sb3));
    if (
      scene.targets.length !== units.length ||
      scene.targets.some((t) => !units.some((u) => u.name === key(t)))
    )
      throw Error('素材与角色绑定不一致，已取消保存');
    const owned = new Map((this.config?.sources || []).map(file=>[file.normalize('NFC').toLowerCase(), file]));
    for (const {path: file} of data.units) {
      const alias = owned.get(file.normalize('NFC').toLowerCase());
      if (alias && alias !== file) throw Error('源码路径仅大小写或字符规范不同，请先使用其他名称：' + file);
    }
    const imageFiles = state.imageFiles = [];
    delete data.imageImports;
    delete state.imageImports;
    const referenced = new Set(Array.from(media(scene), ({item}) => item.assetId + '.' + item.dataFormat));
    const writes = new Map();
    const soundPaths = new Set();
    const config = {
      ...this.config,
      title: data.title,
      sources: units.map((u) => u.path),
      sourceTargets: Object.fromEntries(units.map((u) => [u.path, u.name])),
      scene,
      studio: {
        format: fmt,
        id: data.projectId,
        version: data.version,
        targetIds: Object.fromEntries(units.map((u) => [u.path, u.id])),
      },
    };
    for (const u of units) writes.set(u.path, Buffer.from(this.bom.has(u.path) ? '\uFEFF' + u.text : u.text));
    for (const { t, item, kind } of media(scene)) {
      const u = units.find((u) => u.name === key(t));
      const dir = t.isStage || !u.path.includes('/') ? '' : path.posix.dirname(u.path) + '/';
      const type = kind === 'sounds' ? '声音' : t.isStage ? '背景' : '造型';
      const ext = item.dataFormat;
      if (!/^(svg|png|jpg|jpeg|gif|bmp|mp3|wav)$/i.test(ext)) throw Error('不支持的素材格式：' + ext);
      const content = await zip.file(item.assetId + '.' + ext).async('nodebuffer');
      const old = this.config?.scene?.targets
        .find((x) => key(x) === this.base?.units?.find((v) => v.id === u.id)?.name)
        ?.[kind]?.find((x) => x.name === item.name);
      let file =
        old && this.stamps.get(old.file) === hash(content)
          ? old.file
          : dir + type + '/' + safe(item.name) + '-' + hash(content).slice(0, 12) + '.' + ext;
      if (kind === 'costumes' && (t.isStage || /^角色\/[^/]+\/$/.test(dir))) {
        const number = t.costumes.indexOf(item)+1;
        let leaf;
        try { leaf = images.filename(number,item.name,ext); }
        catch(e) {
          // Existing native Scratch names may contain path separators. Never
          // rewrite their in-project names or allow new invalid names.
          const original = this.origin || this.base;
          if (!old && !this.fresh && !original?.imageFiles?.some(r=>r.id===u.id && r.name===item.name)) throw e;
          leaf = images.filename(number,safe(item.name).trim() || '未命名',ext);
        }
        file = dir + type + '/' + leaf;
        const digest = hash(content);
        imageFiles.push({id:u.id,file,number,name:item.name,ext,hash:digest});
      }
      if (kind === 'sounds') {
        const stem = file.slice(0, -ext.length-1);
        let n = 1;
        while (soundPaths.has(file.normalize('NFC').toLowerCase())) file = `${stem}-${++n}.${ext}`;
        soundPaths.add(file.normalize('NFC').toLowerCase());
      }
      if (ext === 'wav') item.sourceAudioId = item.assetId;
      delete item.assetId;
      delete item.md5ext;
      item.file = file;
      writes.set(file, content);
    }
    // Keep native media absent from the standard costume/sound descriptors
    // (e.g. extension assets) with the saved generation, outside the file tree.
    for (const entry of Object.values(zip.files)) {
      if (!entry.dir && /^[a-f0-9]{32}\.[a-z0-9]+$/i.test(entry.name) && !referenced.has(entry.name))
        (state.archiveMedia ??= []).push([entry.name, await entry.async('base64')]);
    }
    state.units = units.map(({ text, ...rest }) => rest);
    writes.set(hidden + 'state.json', Buffer.from(JSON.stringify(state)));
    writes.set('project.json', Buffer.from(json(config)));
    return { data: {...data,imageFiles}, config, writes };
  }
  reserve(unit) { return this.guarded(() => this.reserveFile(unit)); }
  async reserveFile(unit) {
    let file = unit.path;
    if (!file.startsWith('角色/') || !file.endsWith('.snapx')) throw Error('无效的角色文件名');
    const working = await require('./working.cjs').read(this);
    const parent = await fs.lstat(await inside(this.root, path.posix.dirname(file))).catch(e => {
      if (e.code !== 'ENOENT') throw e;
      return null;
    });
    if (parent || await this.get(file) || working.some(e => e.file === file) || this.config?.sources.includes(file)) {
      const dir = path.posix.dirname(file) + '-' + randomUUID().slice(0, 8);
      file = dir + '/' + path.posix.basename(file);
    }
    await require('./working.cjs').apply(this, new Map([[file, Buffer.from(unit.text)]]));
    this.reserved.add(file);
    return file;
  }
  retired(writes) {
    
    const files = new Set([...(this.config?.sources || []), ...this.reserved]);
    // Only manifest-owned media in a sprite's source directory may be retired.
    // Shared assets elsewhere, and all unlisted user files, remain untouched.
    for (const { t, item } of this.config ? media(this.config.scene) : []) {
      const source = this.config.sources.find(p => this.config.sourceTargets?.[p] === key(t));
      if ((t.isStage && /^(背景|声音)\/[^/]+$/.test(item.file)) || (!t.isStage && source?.startsWith('角色/') && item.file?.startsWith(path.posix.dirname(source) + '/')))
        files.add(item.file);
    }
    return [...files].filter(file => !writes.has(file));
  }
  async project(edit, addOnly = false) {
    return this.update(edit, async () => this.projectLayout(await this.layout(edit), addOnly));
  }
  async projectLayout({ data, writes }, addOnly) {
    // A durable recovery contains the same live roles and assets as the file view.
    // Startup projects the existing recovery; never rewrite that backup on read.
    const changes = new Map([...writes].filter(([file]) => file !== 'project.json' && file !== hidden + 'state.json'));
    // Existing document text belongs to Monaco until Save. New sources are reserved
    // through the same journal; structure/media changes never auto-save a draft.
    const journal = require('./working.cjs');
    const working = await journal.read(this);
    const saved = new Set(this.config?.sources || []);
    for (const file of saved) changes.delete(file);
    for (const e of working) {
      // A reserved document has its own editor even before the first save.
      if (e.after !== null && /\.snapx$/i.test(e.file) && writes.has(e.file)) {
        if (await this.get(e.file)) changes.delete(e.file);
        else changes.set(e.file, journal.decode(e.after));
      }
    }
    // Reinstating a retired source must restore its saved bytes, never the draft.
    for (const e of working) {
      if (e.after === null && e.before !== null && saved.has(e.file) && writes.has(e.file))
        changes.set(e.file, journal.decode(e.before));
    }
    if (!addOnly) {
      for (const e of working) if (!writes.has(e.file)) changes.set(e.file, null);
      for (const file of this.retired(writes)) changes.set(file,null);
    }
    // Publish recovery after the complete conflict check, before the first live write.
    let checked = false;
    try {
      await journal.apply(this, changes, addOnly ? undefined : async () => {
        checked = true;
        await this.put(hidden + 'recovery.sxproj', JSON.stringify(data));
      });
    } catch (error) {
      if (addOnly || checked) throw error;
      const archive = hidden + 'conflicts/' + randomUUID() + '.sxproj';
      await this.put(archive,JSON.stringify(data));
      throw Error(error.message + '；本次修改另存于 ' + archive, {cause:error});
    }
    this.imagePlans?.clear();
    this.liveImages = { units: data.units, imageFiles: data.imageFiles };
    return true;
  }
  save(edit) { return this.update(edit, () => this.commit(edit)); }
  async commit(edit) {
    // A real document save can already have written the exact editor text. Permit
    // only those payload bytes when returning a projected file to its save point.
    const working = require('./working.cjs');
    const accepted = new Map(edit.units.map(u => [u.path, Buffer.from(u.text)]));
    const entries = await working.validate(this, accepted);
    const baseline = new Map(entries.map(e => [e.file, working.decode(e.before)]));
    const { data, config, writes } = await this.layout(edit);
    const original = file => baseline.has(file) ? baseline.get(file) : this.get(file);
    const expected = file => baseline.has(file) ? (baseline.get(file) && hash(baseline.get(file))) : (this.stamps.get(file) ?? null);
    const journal = [];
    for (const [file, content] of writes) {
      const existing = await original(file),
        old = existing && hash(existing);
      if (existing && equal(existing, content) && (expected(file) === old || (accepted.has(file) && this.config?.sources.includes(file)))) continue;
      if (expected(file) !== old) throw Error('磁盘内容已更改，请先备份并核对：' + file);
      if (file === 'project.json' && content.length > 8 * 1024 * 1024) {
        await this.put(hidden + 'manifest.next', content);
        journal.push({ file, old, staged: hash(content) });
      } else journal.push({ file, old, content: content.toString('base64') });
    }
    for (const file of this.retired(writes)) {
      const existing = await original(file);
      if (!existing) continue;
      const old = hash(existing);
      if (expected(file) !== old) throw Error('已在磁盘更改的角色没有归档：' + file);
      journal.push({ file, old, content: null });
    }
    if (
      this.base?.format === fmt &&
      !this.fresh &&
      (this.base.version !== data.version || !equal(this.base.units, data.units))
    )
    {
      const prior = Buffer.from(JSON.stringify(this.base));
      const file = hidden + 'previous.sxproj', existing = await this.get(file);
      await this.put(hidden + 'previous.next', prior);
      journal.push({ file, old: existing && hash(existing), staged: hash(prior) });
    }
    for (const image of data.imageFiles) {
      const backup = images.cache(image.hash);
      const existing = await this.get(backup);
      if (!existing) await this.put(backup,writes.get(image.file));
      else if (hash(existing)!==image.hash) throw Error('备份内容异常：'+image.file);
    }
    // Only roll back live files once layout and all conflict checks succeeded.
    await working.rollback(this, accepted);
    await this.put(hidden + 'transaction.json', JSON.stringify(journal));
    await this.recoverTransaction();
    for (const file of this.retired(writes)) this.stamps.delete(file);
    for (const [file, content] of writes) this.stamps.set(file, hash(content));
    this.reserved.clear();
    this.origin ??= this.base?.sb3 ? this.base : data;
    this.config = config;
    this.base = data;
    this.liveImages = {units:data.units,imageFiles:data.imageFiles};
    this.fresh = false;
    await fs.rm(await inside(this.root, hidden + 'import.json'), { force: true });
    await this.resetWorking(true);
    return true;
  }
}
module.exports = { Directory, readRecoverySafely, materialize, loadFile, atomic, fmt, fromZip, bytes };
