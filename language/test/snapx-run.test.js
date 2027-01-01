import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {project} from '../snapx-project.mjs';

const cli = fileURLToPath(new URL('../snapx-project.mjs',import.meta.url));

test('监视器首次显示落后一项时保留真实历史，按 ID 区分同名舞台数据', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-history-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'航迹'), out = path.join(root,'交付');
    await project('init',src);
    fs.writeFileSync(path.join(src,'舞台.snapx'),'舞台 {\n    列表: "路径" = [9]\n}\n');
    fs.writeFileSync(path.join(src,'信标.snapx'),[
        '角色 信标 {','    列表: "路径" = ["",0,"001"]','    当 绿旗被点击 {',
        '        显示列表("路径")','        重复 (3) {','            加入列表(7, "路径")',
        '            移动(1)','        }','    }','}'
    ].join('\n'));
    await project('build',src,out);
    for (const ext of ['sb3','snapx']) {
        const report = run(0,path.join(out,'航迹.'+ext),'--every','1','--ticks','4');
        for (const s of report.snapshots) {
            const expected = ['',0,'001',...Array(Math.min(s.tick,3)).fill(7)];
            const data = s.targets.find(v=>v.name==='信标').variables.find(v=>v.name==='路径');
            assert.deepEqual(data.value,expected);
            const monitor = s.monitors.find(m=>m.id===data.id);
            assert.deepEqual(monitor.value,s.tick===1 ? expected.slice(0,3) : expected);
            assert.deepEqual(s.monitorDifferences,s.tick===1 ? [{id:data.id,target:'信标',name:'路径',type:'list',
                dataLength:4,monitorLength:3,index:4,data:7,missing:'display'}] : []);
        }
    }
});

test('逐步对照抓住中途偏移，终点断言不提前，最后不足一段也采样', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-trace-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'折返');
    await project('init',src);
    for (const x of [12,23]) {
        fs.writeFileSync(path.join(src,'信标.snapx'),[
            '角色 信标 {','    当 绿旗被点击 {','        重复 (3) {',
            '            移到('+x+', 0)','        }','        移到(0, 0)','    }','}'
        ].join('\n'));
        await project('build',src,path.join(root,String(x)));
    }
    const pair = [path.join(root,'12','折返.sb3'),'--compare',path.join(root,'23','折返.snapx')];
    const end = ['--ticks','8','--expect','{"信标":{"x":0}}'];
    assert.deepEqual(run(0,...pair,...end).comparison.differences,[]);
    const result = run(1,...pair,'--profile-scripts','--every','1',...end);
    assert.deepEqual(result.failures,[]);
    assert.deepEqual(result.comparison.failures,[]);
    assert.deepEqual(result.comparison.differences[0],{tick:1,path:['sprite','信标','x'],expected:12,actual:23});
    assert.ok(result.comparison.differences.every(d=>d.tick<8));
    assert.equal(result.comparison.timings[0].candidateProfile.scripts[0].source.line,2);
    const samples = run(0,pair[0],'--every','3',...end,'--flag','--ticks','4').snapshots;
    assert.deepEqual(samples.map(s=>s.tick),[3,6,8,11,12]);
    assert.deepEqual(samples.map(s=>s.actions.length),[1,0,0,1,0]);
    assert.match(run(1,pair[0],'--every','0').error,/--every/);
    assert.match(run(1,pair[0],'--every','1','--ticks','501').error,/500/);
});

test('逐脚本计时覆盖已结束的绿旗、消息和各段空闲时间，两种产物独立统计', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-timing-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯塔'), out = path.join(root,'交付');
    await project('init',src);
    fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    当 绿旗被点击 {
        移到(7, 0)
    }
    当 收到消息("返航") {
        移到(9, 0)
    }
}`);
    await project('build',src,out);
    const report = run(0,path.join(out,'灯塔.sb3'),'--compare',path.join(out,'灯塔.snapx'),
        '--profile-scripts','--ticks','5','--ticks','5','--broadcast','返航','--ticks','5',
        '--expect','{"信标":{"x":9}}');
    for (const side of ['baseProfile','candidateProfile']) {
        const [flag,idle,message] = report.comparison.timings.map(s=>s[side].scripts);
        assert.equal(flag[0].target,'信标');
        assert.equal(flag[0].opcode,'event_whenflagclicked');
        assert.equal(flag[0].firstTick,1);
        assert.ok(flag[0].calls >= flag[0].activeTicks && flag[0].activeTicks > 0);
        assert.ok(flag[0].totalMs >= flag[0].maxMs && flag[0].maxMs >= 0);
        assert.deepEqual(idle,[]);
        assert.equal(message[0].fields.BROADCAST_OPTION,'返航');
        assert.equal(message[0].firstTick,11);
        if (side === 'candidateProfile') {
            assert.deepEqual(flag[0].source,{file:'信标.snapx',line:2});
            assert.deepEqual(message[0].source,{file:'信标.snapx',line:5});
        } else assert.equal(flag[0].source,undefined);
    }
    const events = run(0,src,'--profile-scripts').snapshots[0].profile.scripts;
    assert.deepEqual(events[0].source,{file:'信标.snapx',line:2});
    fs.writeFileSync(path.join(src,'信标.snapx'),[
        '角色 信标 {','    当 绿旗被点击 {','        移动(1)','    }',
        '    当 绿旗被点击 {','        移动(2)','    }','}'
    ].join('\n'));
    const repeated = run(0,src,'--profile-scripts').snapshots[0].profile.scripts;
    assert.equal(repeated.length,2);
    assert.ok(repeated.every(s=>!s.source));
});
function run(status,...args) {
    const child = spawnSync(process.execPath,[cli,'run',...args],{encoding:'utf8'});
    const result = JSON.parse(child.stdout);
    assert.equal(child.status,status,JSON.stringify(result.error || {failures:result.failures,comparison:result.comparison?.differences}));
    assert.equal(result.format,'snapx-run-v1');
    assert.equal(result.ok,status === 0);
    return result;
}

test('run 从源码和两种交付包执行同一段操作，保留历史列表和数据类型', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-signal-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'点灯');
    const out = path.join(root,'输出');
    await project('init',src);
    const file = path.join(src,'信标.snapx');
    const code = `角色 信标 {
    列表: "记录" = ["",0,"001"]
    当 绿旗被点击 {
        移到(起点, 0)
        显示列表("记录")
    }
    当 收到消息("得分") {
        移到(44, 8)
        加入列表(8, "记录")
    }
}`;
    fs.writeFileSync(file,code);
    await project('build',src,out);
    for (const input of [src,path.join(out,'点灯.sb3'),path.join(out,'点灯.snapx')]) {
        const {snapshots} = run(0,input,'--ticks','5','--expect','{"信标":{"x":36,"list:记录":["",0,"001"]}}',
            '--broadcast','得分','--ticks','5','--expect','{"信标":{"x":44,"y":8,"list:记录":["",0,"001",8]}}',
            '--flag','--expect','{"信标":{"x":36}}');
        assert.deepEqual(snapshots.map(s=>s.tick),[5,10,40]);
        assert.deepEqual(snapshots[0].targets.find(t=>!t.stage).variables.find(v=>v.name==='记录').value,['',0,'001']);
        assert.ok(snapshots[0].monitors.some(m=>m.opcode==='data_listcontents'));
    }
    assert.equal(fs.readFileSync(file,'utf8'),code);
    assert.match(run(1,src,'--broadcast','无此消息').error,/无此消息/);
    assert.match(run(1,src,'--ticks','9999','--flag').error,/10000/);
    assert.deepEqual(run(1,src,'--expect','{"信标":{"x":"36"}}').failures,
        [{tick:30,step:1,target:'信标',field:'x',expected:'36',actual:36,missing:false}]);
});

test('run --compare 捕获重置之前的差异，列表从 1 编号且不混淆空文本和零', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-compare-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯塔'), out = path.join(root,'交付');
    await project('init',src);
    const write = (x,item) => fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    列表: "轨迹" = []
    当 绿旗被点击 {
        清空列表("轨迹")
        移到(0, 0)
        显示列表("轨迹")
    }
    当 按下键("space") {
        移到(${x}, 0)
        加入列表(${item}, "轨迹")
    }
}`);
    write(44,'""');
    await project('build',src,out);
    const base = path.join(out,'灯塔.sb3');
    const actions = ['--ticks','5','--key','space','--ticks','5','--flag','--ticks','5'];
    const same = run(0,base,'--compare',path.join(out,'灯塔.snapx'),...actions);
    assert.deepEqual(same.comparison.differences,[]);
    assert.deepEqual(same.comparison.timings.map(x=>x.tick),[5,10,15]);
    write(45,'0');
    const {differences} = run(1,base,'--compare',src,...actions).comparison;
    assert.ok(differences.length >= 2);
    assert.ok(differences.every(d=>d.tick === 10));
    assert.deepEqual(differences.find(d=>d.path.at(-1) === 1),
        {tick:10,path:['sprite','信标','list','轨迹',1],expected:'',actual:0});
    assert.deepEqual(differences.find(d=>d.path.at(-1) === 'x'),
        {tick:10,path:['sprite','信标','x'],expected:44,actual:45});
    assert.match(run(1,base,'--compare').error,/缺少对照工程/);
});

test('run 对照同数量克隆的坐标和私有数据，不污染原角色', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-clones-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯塔'), out = path.join(root,'交付');
    await project('init',src);
    const write = n => fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    变量: "编号" = 0
    当 绿旗被点击 {
        克隆("_myself_")
    }
    当 作为克隆体启动 {
        编号 = ${n}
        移到(编号, 8)
    }
}`);
    write(44);
    await project('build',src,out);
    const base = path.join(out,'灯塔.sb3');
    const same = run(0,base,'--compare',path.join(out,'灯塔.snapx'));
    const sprite = same.snapshots[0].targets.find(t=>t.name==='信标');
    assert.equal(sprite.clones,1);
    assert.equal(sprite.cloneStates[0].x,44);
    write(45);
    const {differences} = run(1,base,'--compare',src).comparison;
    assert.deepEqual(differences.map(d=>d.path),[
        ['sprite','信标','clone',1,'x'],['sprite','信标','clone',1,'variable','编号']
    ]);
});

test('run 在启动前一次列出舞台与角色缺失的素材', async t => {
    const {default:JSZip} = await import('@turbowarp/jszip');
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-missing-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'海湾'), out = path.join(root,'交付');
    await project('init',src);
    await project('build',src,out);
    for (const ext of ['sb3','snapx']) {
        const original = path.join(out,'海湾.'+ext), changed = path.join(root,'缺件.'+ext);
        const zip = await JSZip.loadAsync(fs.readFileSync(original));
        const keys = Object.keys(zip.files).filter(k=>k.endsWith('.svg'));
        assert.equal(keys.length,2);
        for (const key of keys) zip.remove(key);
        fs.writeFileSync(changed,await zip.generateAsync({type:'nodebuffer'}));
        const result = run(1,original,'--compare',changed);
        assert.equal(result.input,changed);
        assert.match(result.error,/工程缺少素材/);
        assert.match(result.error,/夜空/);
        assert.match(result.error,/信标 . 星光/);
        for (const key of keys) assert.ok(result.error.includes(key));
        for (const flags of [[],['--split']]) {
            const output = path.join(root,'拆包');
            const before = fs.readFileSync(changed);
            await assert.rejects(project('unpack',changed,output,...flags), error => {
                assert.equal(error.message,result.error);
                return true;
            });
            assert.equal(fs.existsSync(output),false);
            assert.deepEqual(fs.readFileSync(changed),before);
        }
        const restored = path.join(root,'恢复-'+ext);
        await project('unpack',original,restored,...(ext==='snapx' ? ['--split'] : []));
        const rebuilt = path.join(root,'重建-'+ext);
        await project('build',restored,rebuilt);
        for (const format of ['sb3','snapx']) {
            run(0,path.join(rebuilt,'海湾.'+format),'--expect','{"信标":{"x":36}}');
        }
    }
});

test('严格构建阻止漏掉嵌套源码、重复路径与缺失文件，忽略旧交付包', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-manifest-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'夜航'), out = path.join(root,'交付');
    await project('init',src);
    await project('build',src,path.join(src,'旧交付'));
    const config = path.join(src,'project.json');
    const manifest = JSON.parse(fs.readFileSync(config,'utf8'));
    fs.mkdirSync(path.join(src,'章节'));
    fs.renameSync(path.join(src,'信标.snapx'),path.join(src,'章节','信标.snapx'));
    manifest.sources.push('./舞台.snapx');
    fs.writeFileSync(config,JSON.stringify(manifest));
    await assert.rejects(project('build',src,out,'--strict-sources'),error => {
        assert.equal(error.code,'E_SOURCE_MANIFEST');
        assert.ok(error.message.includes('未列入 sources：'+path.join('章节','信标.snapx')));
        assert.match(error.message,/重复源码：舞台.snapx/);
        assert.match(error.message,/找不到源码：信标.snapx/);
        assert.ok(!error.message.includes('旧交付'));
        return true;
    });
    assert.equal(fs.existsSync(out),false);
    manifest.sources = ['舞台.snapx','章节/信标.snapx'];
    fs.writeFileSync(config,JSON.stringify(manifest));
    await project('build',src,out,'--strict-sources');
    run(0,path.join(out,'夜航.sb3'),'--compare',path.join(out,'夜航.snapx'),'--expect','{"信标":{"x":36}}');
});

test('角色改名后汇总两侧差异和清单重复项，修正后原路径可重试', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-binding-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'夜航'), out = path.join(root,'交付');
    await project('init',src);
    const config = path.join(src,'project.json');
    const manifest = JSON.parse(fs.readFileSync(config,'utf8'));
    const file = path.join(src,'信标.snapx');
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('角色 信标','角色 北辰'));
    manifest.targets.push({...manifest.targets[1]});
    fs.writeFileSync(config,JSON.stringify(manifest));
    const failure = run(1,src);
    assert.match(failure.error,/仅源码中存在：北辰/);
    assert.match(failure.error,/仅 project.json 中存在：信标/);
    assert.ok(failure.error.includes('targets[2] 重复声明：信标'));
    await assert.rejects(project('build',src,out),{code:'E_TARGET_BINDINGS',message:failure.error});
    assert.equal(fs.existsSync(out),false);
    manifest.targets.pop();
    manifest.targets[1].name = '北辰';
    fs.writeFileSync(config,JSON.stringify(manifest));
    await project('build',src,out);
    run(0,path.join(out,'夜航.sb3'),'--compare',path.join(out,'夜航.snapx'),'--expect','{"北辰":{"x":36}}');
});

test('构建汇总缺失素材的所有引用，修复后直接重试', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-build-errors-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'海湾'), out = path.join(root,'交付');
    await project('init',src);
    const config = path.join(src,'project.json');
    const manifest = JSON.parse(fs.readFileSync(config,'utf8'));
    const costumes = manifest.targets[1].costumes;
    costumes.push({...costumes[0],name:'备用星光',rotationCenterX:7});
    fs.writeFileSync(config,JSON.stringify(manifest));
    const assets = path.join(src,'assets'), held = path.join(root,'暂存');
    fs.renameSync(assets,held);
    const failure = run(1,src);
    assert.match(failure.error,/2 个文件/);
    assert.match(failure.error,/夜空.svg：Stage \/ 夜空/);
    assert.match(failure.error,/星光.svg：信标 \/ 星光、信标 \/ 备用星光/);
    assert.equal(failure.error.split('星光.svg').length,2);
    await assert.rejects(project('build',src,out),{code:'E_MISSING_MEDIA',message:failure.error});
    assert.equal(fs.existsSync(out),false);
    fs.renameSync(held,assets);
    await project('build',src,out);
    run(0,path.join(out,'海湾.sb3'),'--compare',path.join(out,'海湾.snapx'),'--expect','{"信标":{"x":36}}');
});

test('同一 WAV 的不同解码记录分别保留，换文件后重新计算', async t => {
    const {default:JSZip} = await import('@turbowarp/jszip');
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-audio-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'声场'), out = path.join(root,'交付');
    await project('init',src);
    const wav = Buffer.alloc(204);
    wav.write('RIFF'); wav.writeUInt32LE(196,4); wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
    wav.writeUInt32LE(8000,24); wav.writeUInt32LE(16000,28); wav.writeUInt16LE(2,32);
    wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(160,40);
    fs.writeFileSync(path.join(src,'音.wav'),wav);
    const config = path.join(src,'project.json');
    const manifest = JSON.parse(fs.readFileSync(config,'utf8'));
    manifest.targets[1].sounds = ['甲','乙'].map(name=>({name,file:'音.wav'}));
    fs.writeFileSync(config,JSON.stringify(manifest));
    await project('build',src,out);
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(out,'声场.sb3')));
    const data = JSON.parse(await zip.file('project.json').async('string'));
    Object.assign(data.targets[1].sounds[0],{rate:48000,sampleCount:480});
    zip.file('project.json',JSON.stringify(data));
    const original = path.join(root,'原作.sb3'), unpacked = path.join(root,'拆包');
    fs.writeFileSync(original,await zip.generateAsync({type:'nodebuffer'}));
    await project('unpack',original,unpacked,'--shared');
    for (const changed of [false,true]) {
        if (changed) {
            const scene = JSON.parse(fs.readFileSync(path.join(unpacked,'project.json'),'utf8')).scene;
            wav[50] = 1;
            fs.writeFileSync(path.join(unpacked,scene.targets[1].sounds[0].file),wav);
        }
        const output = path.join(root,String(changed));
        await project('build',unpacked,output);
        for (const ext of ['sb3','snapx']) {
            const archive = await JSZip.loadAsync(fs.readFileSync(path.join(output,'原作.'+ext)));
            const scene = JSON.parse(await archive.file(ext==='sb3'?'project.json':'scene.json').async('string'));
            const sounds = scene.targets[1].sounds;
            assert.deepEqual(sounds.map(s=>[s.rate,s.sampleCount]),[changed?[8000,80]:[48000,480],[8000,80]]);
            assert.ok(sounds.every(s=>!('sourceAudioId' in s)));
        }
    }
});

test('构建按路径读取共享素材一次，下一次构建重新读取', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-cache-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'星图');
    await project('init',src);
    const config = path.join(src,'project.json');
    const manifest = JSON.parse(fs.readFileSync(config,'utf8'));
    const costumes = manifest.targets[1].costumes;
    for (let i = 1; i < 100; i++) costumes.push({...costumes[0],name:'星光'+i,rotationCenterX:i});
    fs.writeFileSync(config,JSON.stringify(manifest));
    const file = fs.realpathSync(path.join(src,costumes[0].file));
    const svg = fs.readFileSync(file,'utf8');
    const original = fs.readFileSync;
    let reads = 0;
    t.mock.method(fs,'readFileSync',function (name,...args) {
        if (String(name) === file) reads++;
        return original.call(this,name,...args);
    });
    const ids = [];
    for (const variant of ['#111111','#222222']) {
        fs.writeFileSync(file,svg.replace('#ffd576',variant));
        const out = path.join(root,variant);
        await project('build',src,out);
        assert.equal(reads,ids.length+1);
        const result = run(0,path.join(out,'星图.sb3'),'--compare',path.join(out,'星图.snapx'));
        const frames = result.media.find(t=>t.owner[1]==='信标').costumes;
        assert.equal(frames.length,100);
        assert.equal(new Set(frames.map(c=>c.assetId)).size,1);
        assert.deepEqual(frames.map(c=>[c.name,c.rotationCenterX]),costumes.map(c=>[c.name,c.rotationCenterX]));
        ids.push(frames[0].assetId);
    }
    assert.notEqual(ids[0],ids[1]);
});

test('共享拆包保留角色的名称和旋转中心，默认仍能独立改图', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-shared-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'双星'), out = path.join(root,'交付');
    await project('init',src);
    const config = path.join(src,'project.json');
    const manifest = JSON.parse(fs.readFileSync(config,'utf8'));
    const sprite = manifest.targets[1];
    manifest.targets.push({name:'导航',costumes:[{...sprite.costumes[0],name:'北星',rotationCenterX:7}]});
    manifest.sources.push('导航.snapx');
    fs.writeFileSync(path.join(src,'导航.snapx'),'角色 导航 {\n    当 绿旗被点击 {\n        移到(12, 8)\n    }\n}\n');
    fs.writeFileSync(config,JSON.stringify(manifest));
    await project('build',src,out);
    for (const ext of ['sb3','snapx']) {
        const input = path.join(out,'双星.'+ext);
        const separate = path.join(root,'独立-'+ext);
        await project('unpack',input,separate);
        assert.equal(fs.readdirSync(path.join(separate,'assets')).length,3);
        const unpacked = path.join(root,ext), rebuilt = path.join(root,'重建-'+ext);
        await project('unpack',input,unpacked,'--shared',...(ext==='snapx'?['--split']:[]));
        const {scene} = JSON.parse(fs.readFileSync(path.join(unpacked,'project.json'),'utf8'));
        const [,a,b] = scene.targets.map(t=>t.costumes[0]);
        assert.equal(a.file,b.file);
        assert.equal(fs.readdirSync(path.join(unpacked,'assets')).length,2);
        const image = path.join(unpacked,a.file);
        const svg = fs.readFileSync(image,'utf8').replace('#ffd576','#ee5500');
        assert.ok(svg.includes('#ee5500'));
        fs.writeFileSync(image,svg);
        await project('build',unpacked,rebuilt);
        const result = run(0,path.join(rebuilt,'双星.sb3'),'--compare',path.join(rebuilt,'双星.snapx'));
        const [,first,second] = result.media.map(t=>t.costumes[0]);
        const {createHash} = await import('node:crypto');
        assert.equal(first.assetId,second.assetId);
        assert.equal(first.assetId,createHash('md5').update(svg).digest('hex'));
        assert.deepEqual([first.name,first.rotationCenterX,second.name,second.rotationCenterX],['星光',24,'北星',7]);
    }
});

test('同名素材替换、未选造型的中心偏移在绿旗前报告一次', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-media-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯塔'), out = path.join(root,'交付');
    await project('init',src);
    const config = path.join(src,'project.json');
    const manifest = JSON.parse(fs.readFileSync(config,'utf8'));
    const costumes = manifest.targets.find(t=>t.name==='信标').costumes;
    const other = {...costumes[0],name:'备用',file:'assets/备用.svg'};
    costumes.push(other);
    const svg = color => `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="${color}"/></svg>`;
    fs.writeFileSync(path.join(src,other.file),svg('red'));
    fs.writeFileSync(config,JSON.stringify(manifest));
    await project('build',src,out);
    const base = path.join(out,'灯塔.sb3');
    const same = run(0,base,'--compare',path.join(out,'灯塔.snapx'));
    assert.equal(same.media.find(t=>t.owner[1]==='信标').costumes[1].name,'备用');
    fs.writeFileSync(path.join(src,other.file),svg('blue'));
    other.rotationCenterX = 12;
    fs.writeFileSync(config,JSON.stringify(manifest));
    const {differences} = run(1,base,'--compare',src,'--ticks','5','--ticks','5').comparison;
    assert.deepEqual(differences.map(d=>[d.tick,...d.path]),[
        [0,'sprite','信标','costumes',2,'assetId'],[0,'sprite','信标','costumes',2,'rotationCenterX']
    ]);
});

test('持续方向输入跨越采样点，单独松键、轻点和绿旗重置', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-held-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'移动工程'), out = path.join(root,'交付');
    await project('init',src);
    fs.writeFileSync(path.join(src,'信标.snapx'),[
        '角色 信标 {','    变量: "横" = 0','    变量: "纵" = 0','    当 绿旗被点击 {',
        '        横 = 0','        纵 = 0','        移到(0, 0)','    }','    当 收到消息("采样") {',
        '            如果 (按下键("right arrow")) {','                横 += 2','            }',
        '            如果 (按下键("up arrow")) {','                纵 += 2','            }',
        '            移到(横, 纵)','    }','}'
    ].join('\n'));
    await project('build',src,out);
    const sample = ['--broadcast','采样','--ticks','5'];
    const r = run(0,path.join(out,'移动工程.sb3'),'--compare',path.join(out,'移动工程.snapx'),
        '--ticks','5','--down','right',...sample,'--down','up',...sample,
        '--up','right',...sample,'--up','up',...sample,'--key','right',...sample,
        '--down','right','--flag','--ticks','5');
    assert.deepEqual(r.snapshots.map(s=>s.heldKeys),[[],['right'],['right','up'],['up'],[],[],[]]);
    assert.deepEqual(r.snapshots.map(s=>s.targets.find(t=>!t.stage).x),[0,2,4,4,4,6,0]);
    assert.deepEqual(r.snapshots.map(s=>s.targets.find(t=>!t.stage).y),[0,0,2,4,4,4,0]);
    for (const s of r.snapshots) {
        assert.ok(s.profile.maxMs >= s.profile.p95Ms);
        assert.ok(s.profile.slowestTick > s.tick-s.steps && s.profile.slowestTick <= s.tick);
    }
});

test('可见角色的连续移动在按键到达前不能一次跑完 100 轮', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-motion-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'移动'), out = path.join(root,'输出');
    await project('init',src);
    fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    变量: "横" = 0
    变量: "纵" = 0
    变量: "轮次" = 0
    当 绿旗被点击 {
        局部 i = 0
        横 = 0
        纵 = 0
        轮次 = 0
        循环 i 从 1 到 100 {
            轮次 += 1
            如果 (按下键("right arrow")) {
                横 += 2
            }
            如果 (按下键("up arrow")) {
                纵 += 2
            }
            移到(横, 纵)
        }
    }
}`);
    await project('build',src,out);
    const r = run(0,path.join(out,'移动.sb3'),'--compare',path.join(out,'移动.snapx'),
        '--ticks','1','--ticks','4','--down','right','--ticks','10','--down','up','--ticks','5',
        '--up','right','--ticks','5','--up','up','--ticks','5','--key','right','--ticks','3',
        '--ticks','67','--flag','--ticks','1');
    assert.deepEqual(r.snapshots.map(s => {
        const sprite = s.targets.find(t => !t.stage);
        return [sprite.variables.find(v => v.name === '轮次').value,sprite.x,sprite.y];
    }),[[1,0,0],[5,0,0],[15,20,0],[20,30,10],[25,30,20],[30,30,20],[33,32,20],[100,32,20],[1,0,0]]);
});

test('实时回放让等待脚本跨采样点恢复，调度耗时不计入定时休眠', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-clock-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'信号灯'), out = path.join(root,'交付');
    await project('init',src);
    fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    当 绿旗被点击 {
        移到(-36, 0)
        等待(0.2)
        移到(36, 0)
    }
}`);
    await project('build',src,out);
    const r = run(0,path.join(out,'信号灯.sb3'),'--compare',path.join(out,'信号灯.snapx'),
        '--fps','30','--ticks','1','--expect','{"信标":{"x":-36}}',
        '--ticks','12','--expect','{"信标":{"x":36}}');
    assert.equal(r.fps,30);
    for (const row of r.comparison.timings.slice(1)) {
        assert.ok(row.baseWallMs >= 399 && row.candidateWallMs >= 399);
        assert.ok(row.baseMs < row.baseWallMs && row.candidateMs < row.candidateWallMs);
    }
    assert.match(run(1,src,'--fps','0').error,/120/);
    assert.match(run(1,src,'--fps','30','--ticks','280','--flag').error,/10 秒/);
});

test('潮汐拾光：落地后移出或移入接取区不能改写上一帧结果', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-landing-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const out = path.join(root,'交付');
    await project('build',fileURLToPath(new URL('../../examples/tide-run',import.meta.url)),out);
    run(0,path.join(out,'潮汐拾光.sb3'),'--compare',path.join(out,'潮汐拾光.snapx'),
        '--down','right','--ticks','9','--up','right','--ticks','81',
        '--expect','{"小艇":{"x":36},"星币":{"y":-117}}',
        '--key','right','--ticks','1','--expect','{"小艇":{"x":40},"@stage":{"var:分数":1,"var:状态":"接住了 +1"}}',
        '--flag','--down','right','--ticks','10','--up','right','--ticks','80',
        '--expect','{"小艇":{"x":40},"星币":{"y":-117}}',
        '--key','left','--ticks','1','--expect','{"小艇":{"x":36},"@stage":{"var:分数":0,"var:状态":"漏掉了"}}');
});

test('潮汐拾光：按航线接满十枚，结算后绿旗清零', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-tide-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const out = path.join(root,'交付');
    await project('build',fileURLToPath(new URL('../../examples/tide-run',import.meta.url)),out);
    const actions = ['--ticks','92'];
    let x = 0;
    const start = run(0,path.join(out,'潮汐拾光.sb3'),'--ticks','5');
    const stage = start.snapshots[0].targets.find(target=>target.stage);
    const route = stage.variables.find(v=>v.type==='list' && v.name==='航线').value;
    assert.equal(route.length,10);
    assert.equal(Number(route[0]),0);
    for (const goal of route.slice(1).map(Number)) {
        assert.ok(Math.abs(goal)>=37,'中央静止时不应接到后续星币');
        const key = goal > x ? 'right' : 'left';
        const steps = Math.round(Math.abs(goal-x)/4);
        assert.ok(steps>0 && steps<=60,'每枚星币须在 60 步内可达');
        x += Math.sign(goal-x)*steps*4;
        actions.push('--down',key,'--ticks',String(steps),'--up',key,'--ticks',String(91-steps));
    }
    const r = run(0,path.join(out,'潮汐拾光.sb3'),'--compare',path.join(out,'潮汐拾光.snapx'),...actions,
        '--ticks','10','--expect','{"@stage":{"var:分数":10,"var:剩余":0,"var:状态":"航程结束：10/10"},"星币":{"visible":false}}',
        '--flag','--ticks','3','--expect','{"@stage":{"var:分数":0,"var:剩余":10},"小艇":{"x":0}}');
    assert.equal(r.snapshots[0].monitors.length,3);
    const second = r.snapshots[0].targets.find(t=>t.name==='星币');
    assert.equal(second.y,61);
    assert.ok(r.snapshots[0].monitors.every(m=>m.y+Math.max(m.height || 0,24)<=109));
});

test('run 使用玩家按键通关三个工程', () => {
    for (const [name,keys,expected] of [
        ['lantern-lab','space right space right space',{'@stage':{'list:灯态':[1,1,1],'var:步数':3},渡舟:{costume:'抵岸'}}],
        ['grid-blind','up up right right right right',{'@stage':{'var:仪表':'6步 电池已送达'},北辰站:{costume:'通电'},雪橇号:{visible:false}}],
        ['cargo-blind','right left right left',{'@stage':{'var:得分':3,'var:提示':'全部送达！绿旗再玩'}}]
    ]) {
        const input = fileURLToPath(new URL('../../examples/'+name,import.meta.url));
        const {snapshots} = run(0,input,'--ticks','15',...keys.split(' ').flatMap(k=>['--key',k,'--ticks','10']),
            '--expect',JSON.stringify(expected));
        if (name === 'cargo-blind') assert.deepEqual(snapshots.map(s=>s.targets.find(t=>t.stage).variables.find(v=>v.name==='得分').value),[0,0,1,2,3]);
    }
});
