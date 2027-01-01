// One ordered, reversible view of the costume list per target. Only look at
// direct children; never infer ownership of a shared path from an asset hash.
const fs = require('node:fs/promises');
const path = require('node:path').posix;
const {createHash, randomUUID} = require('node:crypto');
const working = require('./working.cjs');
const digest = b => b == null ? null : createHash('sha256').update(b).digest('hex');
const managed = file => /^(背景|角色\/[^/]+\/造型)\/[^/]+\.(png|jpe?g|svg|gif|bmp)$/i.test(file);
// The prior generation is journalled before mutation. Vacate retired image
// names first so an atomic write cannot clobber a case-only alias.
function removalsFirst(entries, field) {
  const removing = e => e[field] === null && managed(e.file);
  return [...entries.filter(removing), ...entries.filter(e => !removing(e))];
}
const imageCandidate = file => managed(file) || /^(背景|角色\/[^/]+\/造型)\/(?:[^/]+\.(?:webp|avif|heic|heif|tiff?|ico)|[0-9]+-[^/]+)$/i.test(file);
const cache = hash => '.snapx-studio/image-base/' + hash + '.bin';
const sample = '请使用「编号-名称.格式」，例如 1-dango cat.svg';
function filename(number,name,ext) {
  const file = `${number}-${name}.${ext}`.normalize('NFC');
  if (!Number.isSafeInteger(number) || number < 1 || !name || name.trim() !== name ||
      /[\x00-\x1f\\/:*?"<>|]/u.test(name) || Buffer.byteLength(file)>255) throw Error(sample+'：'+file);
  return file;
}
function parse(file) {
  const match = /^([1-9]\d*)-(.+)\.(svg|png|jpe?g)$/i.exec(file);
  if (!match) throw Error(sample+'（支持 SVG、PNG、JPG、JPEG）：'+file);
  const [,n,name,ext] = match;
  filename(Number(n),name,ext);
  return {number:Number(n),name,ext:ext.toLowerCase()};
}
async function listing(dir,folder,previous) {
  const files = new Map();
  let entries;
  try { entries = await fs.readdir(await dir.imageFolder(folder),{withFileTypes:true}); }
  catch(e) { if(e.code==='ENOENT') return files; throw e; }
  const invalid = [];
  for (const entry of entries) {
    const leaf = entry.name.normalize('NFC'), file = folder+'/'+leaf;
    if (leaf.startsWith('.') || !imageCandidate(file)) continue;
    try {
      if (!entry.isFile()) throw Error('需要普通图片文件：'+file);
      const old = previous.find(r=>r.file===file);
      const meta = old || parse(leaf);
      const size = (await fs.lstat(path.join(dir.root,file))).size;
      if (!size || (!old && size>16*1024*1024)) throw Error('图片为空或超过 16 MiB：'+file);
      const raw = await dir.get(file);
      if (raw?.length!==size || files.has(file)) throw Error('图片变化中或重名：'+file);
      const hash = digest(raw);
      if (old && old.hash!==hash && size>16*1024*1024) throw Error('图片超过 16 MiB：'+file);
      files.set(file,{...meta,file,hash,raw});
    } catch (e) { invalid.push(e.message); }
  }
  if (invalid.length) {
    const badFormat = invalid.filter(m => m.startsWith(sample));
    if (badFormat.length === invalid.length && badFormat.length > 1) {
      const names = badFormat.map(m => m.slice(m.lastIndexOf('：') + 1));
      throw Error(sample + '（支持 SVG、PNG、JPG、JPEG）：' + names.join('、'));
    }
    throw Error(invalid.join('；'));
  }
  return files;
}
async function scan(dir) {
  const current = dir.liveImages || dir.origin || dir.base;
  const plans = [], errors = [];
  dir.imagePlans = new Map();
  for (const unit of current?.units || []) {
    const previous = current.imageFiles?.filter(r=>r.id===unit.id);
    if (!previous?.length) continue;
    const folder = path.dirname(previous[0].file);
    if (folder !== (unit.name===null?'背景':path.dirname(unit.path)+'/造型')) continue;
    try {
      const files = await listing(dir,folder,previous);
      if (files.size===previous.length && previous.every(r=>files.get(r.file)?.hash===r.hash)) continue;
      const rows = [...files.values()].sort((a,b)=>a.number-b.number);
      const unused = new Set(previous);
      // Reserve exact paths before matching by name or bytes: a copy is not a rename.
      for (const key of ['file','leaf','name','hash','number']) for (const r of rows) {
        if (r.old) continue;
        const leaf = f => path.basename(f).replace(/^\d+-/,'');
        const match = [...unused].find(o => key === 'leaf' ? leaf(o.file) === leaf(r.file) && o.hash === r.hash : o[key] === r[key]);
        if (match) { if (key === 'leaf') r.name = match.name;
          r.old=match; unused.delete(match); }
      }
      const names = new Set(), numbers = new Set();
      const removed = new Set(previous.filter(r=>!files.has(r.file)).map(r=>r.number));
      for (const r of rows) {
        if (numbers.has(r.number)) throw Error('编号重复：'+r.number+'，每个造型需要独立编号');
        if (names.has(r.name)) throw Error('造型名称重复：'+r.name);
        names.add(r.name); numbers.add(r.number);
      }
      let number = 1;
      for (const r of rows) {
        while (number<r.number && removed.has(number)) number++;
        if (r.number!==number) throw Error('编号应从 1 连续排列，缺少 '+number+'，例如 '+number+'-眨眼.png');
        number++;
      }
      const token = randomUUID();
      const changes = new Map(previous.map(o=>[o.file,null]));
      for (const r of rows) changes.set(r.file,r.raw);
      dir.imagePlans.set(token,{changes,previous});
      plans.push({id:unit.id,token,before:previous.map(o=>o.name),rows:rows.map(r=>({
        file:r.file,name:r.name,ext:r.ext,old:r.old?previous.indexOf(r.old):-1,
        data:r.old?.hash===r.hash?undefined:r.raw.toString('base64')
      }))});
    } catch(e) { errors.push(folder+'：'+e.message); }
  }
  return {plans,errors};
}
// Only adopt the exact bytes inventoried by the host and decoded by the VM.
// Keep the saved generation as the journal's before-image, even for deletions.
function accept(dir,token) { return dir.guarded(() => adopt(dir,token)); }
async function adopt(dir,token) {
  const plan = dir.imagePlans?.get(token);
  if (!plan) throw Error('造型目录已变化，请重试');
  const {previous,changes} = plan;
  const journal = new Map((await working.read(dir)).map(e=>[e.file,e]));
  const actual = await listing(dir,path.dirname(previous[0].file),previous);
  if ([...actual.keys()].some(f=>!changes.has(f))) throw Error('造型目录正在变化');
  for (const [file,raw] of changes) {
    if (digest(raw)!==(actual.get(file)?.hash??null)) throw Error('图片正在变化：'+file);
    const entry = journal.get(file);
    const old = previous.find(o=>o.file===file);
    if (digest(raw)===(old?.hash??null)) continue;
    let before = entry?.before;
    if (before===undefined) {
      before = null;
      if (old) {
        const saved = await dir.get(cache(old.hash));
        if (digest(saved)!==old.hash) throw Error('造型备份不匹配：'+file);
        before=saved.toString('base64');
      }
    }
    journal.set(file,{file,before,after:raw?.toString('base64')??null});
  }
  await dir.put('.snapx-studio/working.json',JSON.stringify([...journal.values()]));
  dir.imagePlans.delete(token);
  return true;
}
module.exports = {removalsFirst,imageCandidate,scan,accept,filename,parse,managed,cache};
