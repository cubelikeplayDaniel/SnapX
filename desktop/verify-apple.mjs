// Run with Node 22+ (module.stripTypeScriptTypes) and an optional recovery snapshot.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
import stage from './stage-language.cjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-apple-'));
try {
  await stage(dir);
  fs.symlinkSync(path.resolve(import.meta.dirname,'../../SnapX/scratch-gui/node_modules'),path.join(dir,'node_modules'),'dir');
  const ext = path.join(dir, 'extension');
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  fs.writeFileSync(path.join(ext, 'sync-text.js'), stripTypeScriptTypes(
    fs.readFileSync(new URL('./extension/sync-text.ts',import.meta.url),'utf8').replace("sprite-header'", "sprite-header.js'")));
  const {projectEdits, SyncConflict, alternatives} = await import(path.join(ext,'sync-text.js'));
  const api = await import(path.join(ext,'language/snapx-sync.js'));
  const sample = `角色 Apple {
当 绿旗被点击 {
    重复 {
        等待(2)
    }
}
当 作为克隆体启动 {
    显示()
    得分 += 1
}
}
`;
  const {baseline:b,synced:s} = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2])).units.find(x=>x.name==='Apple') : {
    synced:sample,baseline:sample.replace(/^(?!角色|}$\n$)(.+)$/gm,'    $1').replace(/    }\n$/,'}\n').replace('得分 += 1','改变变量("得分", 1)').replaceAll('\n    当','\n\n    当')};
  const edit = (old, replacement) => {
    const remote = b.replace(old,replacement);
    assert.notEqual(b,remote);
    return projectEdits(api,b,s,remote);
  };
  const hidden = edit('当 绿旗被点击 {','当 绿旗被点击 {\n        隐藏()');
  assert.equal(hidden,s.replace('当 绿旗被点击 {','当 绿旗被点击 {\n    隐藏()'));
  assert.equal(edit('\n        显示()',''),s.replace('\n    显示()',''));
  assert.equal(edit('等待(2)','等待(4)'),s.replace('等待(2)','等待(4)'));
  const l=s.replace('得分 += 1','得分 += 2');
  assert.equal(api.mergeSnapX(s,l,hidden),hidden.replace('得分 += 1','得分 += 2'));
  const remote=edit('等待(2)','等待(6)'), local=s.replace('等待(2)','等待(3)');
  assert.throws(()=>api.mergeSnapX(s,local,remote),/冲突/);
  const issue=alternatives(api,s,local,remote);
  assert.match(issue.left,/等待\(3\)/);assert.match(issue.right,/等待\(6\)/);
  assert.equal(new SyncConflict(s,s).identical,true);
  assert.notEqual(new SyncConflict(s,s+'\n').left,new SyncConflict(s,s+'\n').right);
  assert.equal(new SyncConflict('说("")','说(0)').identical,false);
  console.log('PASS projection, independent edits, conflicting waits, blank lines, empty text');
} finally { fs.rmSync(dir,{recursive:true,force:true}); }
