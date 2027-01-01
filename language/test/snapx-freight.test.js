import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {project} from '../snapx-project.mjs';

const root = fileURLToPath(new URL('../../',import.meta.url));
const read = file => fs.readFileSync(file,'utf8');

test('手册运单：从源码到双包、按键改价、绿旗复位、拆包重建', async t => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-freight-'));
    t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
    const source = path.join(root,'examples/freight-audit');
    const doc = read(path.join(root,'docs/LANGUAGE.md'));
    const snippet = doc.split('```').find(s=>s.startsWith('snapx\n舞台 {') && s.includes('记录列表 清单: 货物'));
    assert.ok(snippet,'手册缺少完整货物示例');
    const code = snippet.slice(6).trim();
    const sources = JSON.parse(read(path.join(source,'project.json'))).sources;
    assert.equal(sources.map(f=>read(path.join(source,f)).trimEnd()).join('\n'),code);
    const out = path.join(temp,'交付');
    await project('build',source,out,'--strict-sources');
    const base = path.join(out,'运单核算.sb3');
    const archive = path.join(out,'运单核算.snapx');
    const restored = path.join(temp,'解包');
    await project('unpack',archive,restored,'--split','--shared');
    for (const f of sources) assert.equal(read(path.join(source,f)),read(path.join(restored,f)));
    const rebuilt = path.join(temp,'重建');
    await project('build',restored,rebuilt,'--strict-sources');
    const check = x => JSON.stringify({'@stage':{'list:明细':[6,x,9]},信标:{x,y:9}});
    for (const other of [archive,path.join(rebuilt,'运单核算.sb3')]) {
        const r = await project('run',base,'--compare',other,'--every','5',
            '--ticks','30','--expect',check(27),'--key','space','--ticks','30','--expect',check(10),
            '--flag','--ticks','30','--expect',check(27));
        assert.equal(r.ok,true,JSON.stringify([r.error,r.failures,r.comparison?.failures,r.comparison?.differences.slice(0,3)]));
        assert.equal(r.snapshots.length,18);
    }
});
