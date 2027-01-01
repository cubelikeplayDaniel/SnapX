// Reversible file projection. The saved manifest stays the save point until Save.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const hash = b => b == null ? null : createHash('sha256').update(b).digest('hex');
const name = '.snapx-studio/working.json';
const decode = value => value === null ? null : Buffer.from(value, 'base64');
const encode = value => value === null ? null : value.toString('base64');
async function prune(dir, file) {
  // Only empty parents of exact managed files; never traverse a user's directory.
  let parent = path.posix.dirname(file);
  while (parent !== '.' && !parent.startsWith('.snapx-studio')) {
    try { await fs.rmdir(path.join(dir.root, parent)); }
    catch (e) { if (['ENOENT','ENOTEMPTY','EEXIST'].includes(e.code)) break; throw e; }
    parent = path.posix.dirname(parent);
  }
}
// The intent precedes the first rename. Until the working journal is durable,
// a restart must put every staged file back, including unverified external data.
const intent = '.snapx-studio/retiring.json';
const folder = id => '.snapx-studio/retire-' + id;
const archived = (id, file) => folder(id) + '/' + hash(file);
const conflict = file => Error('磁盘内容已更改，已保留外部文件：' + file);
async function finishRetire(dir, {id, files}, committed = false) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('无效的角色归档记录');
  let failure, restoredConflict;
  for (const [file, expected] of files) {
    const backup = archived(id, file), src = path.join(dir.root, backup);
    try {
      const data = await dir.get(backup);
      if (!data) continue;
      const changed = hash(data) !== expected;
      if (!committed || changed) {
        // link is exclusive: never rename over a newly created file. A second
        // crash between link and unlink leaves two names for the same inode.
        const dest = await dir.imageFolder(file);
        try { await fs.link(src, dest); }
        catch (e) {
          if (e.code !== 'EEXIST') throw e;
          const a = await fs.lstat(src), b = await fs.lstat(dest);
          if (a.dev !== b.dev || a.ino !== b.ino) throw e;
        }
        if (changed) restoredConflict ??= conflict(dest);
      }
      await fs.unlink(src);
    } catch (cause) {
      // Keep the intent as well: a retry must never clean up this backup.
      failure = Error('磁盘内容已更改，已保留外部文件：' + src + '（原路径：' + file + '）', {cause});
    }
  }
  if (failure) throw failure;
  await fs.rmdir(path.join(dir.root, folder(id))).catch(e => {
    if (!['ENOENT','ENOTEMPTY','EEXIST'].includes(e.code)) throw e;
  });
  await fs.unlink(path.join(dir.root, intent));
  if (restoredConflict) throw restoredConflict;
}
async function recoverRetire(dir) {
  const raw = await dir.get(intent);
  if (raw) await finishRetire(dir, JSON.parse(raw));
}
async function retire(dir, removals, publish) {
  if (!removals.size) return publish?.();
  const plan = {id: randomUUID(), files: [...removals]};
  await dir.put(intent, JSON.stringify(plan));
  await fs.mkdir(await dir.imageFolder(folder(plan.id)), {mode:0o700});
  try {
    for (const [file, expected] of plan.files) {
      const dest = archived(plan.id, file);
      const source = await dir.imageFolder(file);
      if (await dir.imageAlias(file, source)) {
        if (expected !== null) throw conflict(file);
        continue;
      }
      if (expected === null) {
        if (await dir.get(file)) throw conflict(file);
        continue;
      }
      try { await fs.rename(source, path.join(dir.root, dest)); }
      catch (e) { if (e.code === 'ENOENT') throw conflict(file); throw e; }
      if (hash(await dir.get(dest)) !== expected || await dir.get(file)) throw conflict(file);
    }
    await publish?.();
  } catch (error) {
    await finishRetire(dir, plan);
    throw error;
  }
  await finishRetire(dir, plan, true);
  for (const file of removals.keys()) await prune(dir, file);
}
async function read(dir) {
  const raw = await dir.get(name);
  return raw ? JSON.parse(raw) : [];
}
async function apply(dir, writes, afterPreflight) {
  await recoverRetire(dir);
  const removals = new Map();
  const entries = await read(dir), byPath = new Map(entries.map(e => [e.file,e]));
  const changes = [], returning = [];
  for (const [file, next] of writes) {
    const current = await dir.get(file), old = byPath.get(file);
    const unchanged = hash(current) === hash(next);
    if (unchanged && !old && current && !dir.stamps.has(file))
      throw Error('磁盘已有同名外部文件：' + file);
    if (unchanged && (!old || old.after === encode(next))) continue;
    const expected = old ? hash(decode(old.after)) : (dir.stamps.get(file) ?? null);
    if (hash(current) !== expected && (!old || (hash(current) !== hash(decode(old.before)) && hash(current) !== old.pendingHash))) throw Error('磁盘内容已更改，已保留外部文件：' + file);
    if (next === null) removals.set(file, hash(current));
    const entry = {file, before: old ? old.before : encode(current), after: encode(next)};
    // When restoring the original bytes the existing journal covers both states.
    // Keep it until the writes land so a crash still recognizes a missing file.
    if (old && entry.before === entry.after) returning.push(entry);
    else {
      // During a second unsaved change the disk can still contain generation 1.
      // Accept that fingerprint only until the new bytes have been installed.
      if (old && !unchanged && hash(current) !== hash(decode(old.before))) entry.pendingHash = hash(current);
      byPath.set(file,entry);
    }
    changes.push(entry);
  }
  await afterPreflight?.();
  if (!changes.length) return;
  await retire(dir, removals, async () => {
    if (changes.length !== returning.length) await dir.put(name, JSON.stringify([...byPath.values()]));
  });
  for (const e of changes) {
    if (e.after !== null) await dir.put(e.file,decode(e.after));
    dir.stamps.set(e.file,hash(decode(e.after)));
  }
  if (returning.length || changes.some(e => Object.hasOwn(e, 'pendingHash'))) {
    for (const e of changes) delete e.pendingHash;
    for (const e of returning) byPath.delete(e.file);
    if (byPath.size) await dir.put(name, JSON.stringify([...byPath.values()]));
    else await fs.rm(path.join(dir.root,name),{force:true});
  }
}
async function validate(dir, accepted = new Map(), opening = false, observed) {
  await recoverRetire(dir);
  const entries = await read(dir);
  // Validate the entire set first: a conflict must never cause a partial discard.
  for (const e of entries) {
    const value = await dir.get(e.file), current = hash(value);
    observed?.set(e.file, current);
    if (opening && require('./images.cjs').managed(e.file)) continue;
    if (current !== hash(decode(e.before)) && current !== hash(decode(e.after)) &&
        current !== e.pendingHash && (!accepted.has(e.file) || current !== hash(accepted.get(e.file))))
      throw Error('工作副本含外部修改，未放弃或覆盖任何文件：' + e.file);
  }
  return entries;
}
// When Monaco has already flushed the checkpoint, retain that fingerprint
// across subsequent edits and restarts. Never publish newer draft text here.
async function resume(dir, accepted) {
  const entries = await validate(dir, accepted, true);
  let changed = false;
  for (const e of entries) {
    if (!accepted.has(e.file) || e.before !== null || e.after === null) continue;
    const content = accepted.get(e.file);
    if (e.after === encode(content) || !(await dir.get(e.file))?.equals(content)) continue;
    e.after = encode(content);
    delete e.pendingHash;
    changed = true;
  }
  if (changed) await dir.put(name, JSON.stringify(entries));
}
async function rollback(dir, accepted = new Map()) {
  const observed = new Map();
  const entries = await validate(dir, accepted, false, observed);
  const removals = new Map(entries.filter(e => e.before === null).map(e => [e.file, observed.get(e.file)]));
  if (!entries.length) return entries;
  await dir.put('.snapx-studio/working-history/' + randomUUID() + '.json',JSON.stringify(entries));
  await retire(dir, removals);
  for (const e of entries) {
    if (e.before !== null) {
      const before = decode(e.before);
      const current = hash(await dir.get(e.file));
      if (current !== observed.get(e.file)) throw conflict(e.file);
      if (current === null) {
        // A late external save must not be overwritten while restoring a deletion.
        const dest = await dir.imageFolder(e.file);
        await fs.mkdir(path.dirname(dest), {recursive:true});
        const tmp = '.snapx-studio/restore-' + randomUUID();
        await dir.put(tmp, before);
        try { await fs.link(path.join(dir.root, tmp), dest); }
        catch (e) { if (e.code === 'EEXIST') throw conflict(dest); throw e; }
        finally { await fs.unlink(path.join(dir.root, tmp)); }
      } else if (current !== hash(before)) await dir.put(e.file, before);
    }
    dir.stamps.set(e.file,hash(decode(e.before)));
  }
  await fs.unlink(path.join(dir.root,name));
  return entries;
}
module.exports = { recoverRetire, apply, resume, rollback, read, prune, validate, decode };
