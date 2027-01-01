// Local, short-lived exclusion across Electron processes. Publish only a populated
// directory: rename cannot replace a competing nonempty directory on macOS.
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const busy = () => Error('另一窗口正在写入工程，请稍后重试');
async function release(folder, owner) {
  // Remove only our unique marker. A competing janitor cannot erase a new lock.
  await fs.unlink(path.join(folder, owner));
  await fs.rmdir(folder).catch(e => { if (!['ENOENT','ENOTEMPTY','EEXIST'].includes(e.code)) throw e; });
}
async function claim(folder) {
  const owner = `${process.pid}-${randomUUID()}`;
  const temp = folder + '-' + owner;
  await fs.mkdir(temp, {mode:0o700});
  try {
    await fs.writeFile(path.join(temp,owner),'',{flag:'wx'});
    for (let attempt=0; attempt<2; attempt++) {
      try { await fs.rename(temp,folder); return owner; }
      catch (e) { if (!['ENOTEMPTY','EEXIST'].includes(e.code)) throw e; }
      const entries = await fs.readdir(folder).catch(e=>{if(e.code!=='ENOENT') throw e; return [];});
      if (!entries.length) continue;
      const pid = /^(\d+)-[a-f0-9-]{36}$/.exec(entries[0])?.[1];
      if (!pid || entries.length!==1) throw busy();
      try { process.kill(Number(pid),0); throw busy(); }
      catch (e) { if (e.code!=='ESRCH') throw busy(); }
      await release(folder,entries[0]).catch(e=>{if(e.code!=='ENOENT') throw e;});
    }
    throw busy();
  } catch (e) { await fs.rm(temp,{recursive:true,force:true}); throw e; }
}
// Atomic replacement changes the file identity, even at equal project versions.
// Do not hash or decode the full project on every checkpoint.
async function revision(root) {
  const files = ['project.json', ...['state.json','working.json','recovery.sxproj','transaction.json','import.json'].map(f=>'.snapx-studio/'+f)];
  return (await Promise.all(files.map(async f=>{
    try {
      const s=await fs.lstat(path.join(root,f),{bigint:true});
      return `${s.dev}:${s.ino}:${s.size}:${s.ctimeNs}`;
    } catch(e) { if(e.code!=='ENOENT') throw e; return '-'; }
  }))).join('/');
}
async function exclusive(dir,folder,fn,opening) {
  const owner=await claim(folder);
  try {
    if (!opening && dir.revision !== await revision(dir.root))
      throw Error('工程或恢复稿已在另一窗口更改。请先另存当前草稿，再重新打开工程。');
    try { return await fn(); }
    finally { dir.revision=await revision(dir.root); }
  } finally { await release(folder,owner); }
}
module.exports={exclusive};
