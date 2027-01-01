import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {inspect,compareFields} from '../snapx-fidelity.mjs';
import JSZip from '@turbowarp/jszip';
import {project,verifySources,firstReplayIssue} from '../snapx-project.mjs';
import {readStructure as scripts} from '../snapx-project-snapshot.mjs';

function verify(expected,actual,file) {
    const {differences} = compareFields(expected,actual);
    if (!differences.length) return;
    const errors = differences.slice(0,20).map(d => JSON.stringify(d.path)+'：'+d.expected+' → '+d.actual);
    assert.fail(file+' 有 '+differences.length+' 项差异：\n'+errors.join('\n'));
}

async function roundtrip(t,input) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-fidelity-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'src'), out = path.join(root,'out');
    const expected = await inspect(input,true);
    const baseline = await scripts(input);
    await project('unpack',input,src,'--shared','--split');
    const manifest = JSON.parse(fs.readFileSync(path.join(src,'project.json')));
    assert.equal(manifest.sources.length,manifest.scene.targets.length);
    t.diagnostic(`原生工程拆为 ${manifest.sources.length} 个源文件`);
    const delivery = await project('build',src,out,'--strict-sources','--against',input);
    assert.deepEqual(delivery.checks.map(c=>c.check),['sb3-snapx','original-sb3']);
    const names = fs.readdirSync(out);
    for (const ext of ['.sb3','.snapx']) {
        const files = names.filter(name => name.endsWith(ext));
        assert.equal(files.length,1);
        const file = path.join(out,files[0]);
        verify(expected,await inspect(file,true),files[0]);
        const actual = await scripts(file);
        assert.deepEqual(actual.monitors,baseline.monitors,files[0]+'：变量或列表监视器不一致');
        assert.equal(actual.targets.length,baseline.targets.length);
        for (const [i,target] of baseline.targets.entries()) {
            for (const key of ['name','scripts','detached','comments']) {
                assert.equal(actual.targets[i][key],target[key],files[0]+'：'+target.name+' 的 '+key+' 不一致');
            }
        }
        t.diagnostic(files[0]+'：'+baseline.targets.length+' 个目标的脚本、游离积木、注释和变量/列表监视器一致');
        t.diagnostic(files[0]+'：'+expected.size+' 项场景、素材及初值字段一致');
    }
}

for (const input of JSON.parse(process.env.SNAPX_PROJECTS || '[]')) {
    if (path.extname(input).toLowerCase() === '.sb3') {
        test('原生工程拆包重建保真：'+input,t => roundtrip(t,input));
    }
}

test('原生分文件保留同名路径冲突的角色，严格构建阻止遗漏，单独修改后可再次拆分', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-native-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const [src,out,split,flat,dest,again] = ['海港','包','分','合','交付','重开'].map(n=>path.join(root,n));
    await project('init',src);
    const config = JSON.parse(fs.readFileSync(path.join(src,'project.json')));
    config.targets[1].name = 'A/B';
    config.targets.push({...config.targets[1],name:'A_B'});
    fs.writeFileSync(path.join(src,'project.json'),JSON.stringify(config));
    fs.writeFileSync(path.join(src,'信标.snapx'),'角色 A/B {\n    当 绿旗被点击 {\n        移动(17)\n    }\n}\n角色 A_B {\n}\n');
    await project('build',src,out);
    const input = path.join(out,'海港.sb3');
    await project('unpack',input,flat);
    await project('unpack',input,split,'--split','--shared');
    const {sources} = JSON.parse(fs.readFileSync(path.join(split,'project.json')));
    assert.deepEqual(sources,['舞台.snapx','角色/1-A_B.snapx','角色/2-A_B.snapx']);
    const read = (dir,file) => fs.readFileSync(path.join(dir,file),'utf8');
    const parts = sources.map(file=>read(split,file));
    assert.equal(parts.join('\n'),read(flat,'main.snapx'));
    const file = path.join(split,sources[1]);
    fs.writeFileSync(file,parts[1].replace('A/B','新名'));
    await assert.rejects(project('build',split,dest,'--strict-sources'),/scene.targets.*\n.*新名\n.*A\/B/);
    assert.equal(fs.existsSync(dest),false);
    assert.match(parts[1],/移动\(17\)/);
    const manifest = JSON.parse(read(split,'project.json'));
    assert.deepEqual(manifest.sourceTargets,{[sources[0]]:null,[sources[1]]:'A/B',[sources[2]]:'A_B'});
    const second = path.join(split,sources[2]);
    fs.writeFileSync(file,parts[1].replace('A/B','A_B'));
    fs.writeFileSync(second,parts[2].replace('A_B','A/B'));
    await assert.rejects(project('build',split,dest,'--strict-sources'),error =>
        error.code === 'E_TARGET_BINDINGS' && error.message.includes(sources[1]) && error.message.includes(sources[2]));
    assert.equal(fs.existsSync(dest),false);
    fs.writeFileSync(second,parts[2]);
    fs.writeFileSync(file,parts[1]);
    const configFile = path.join(split,'project.json');
    const flatFile = path.join(flat,'main.snapx');
    const flatOutput = path.join(root,'旧版重试');
    const original = read(flat,'main.snapx');
    for (const [draft,reason] of [[parts.slice(1).join('\n'),/缺少舞台/],
        [parts.slice(0,2).join('\n'),/A_B/]]) {
        fs.writeFileSync(flatFile,draft);
        await assert.rejects(project('build',flat,flatOutput),reason);
        assert.equal(fs.existsSync(flatOutput),false);
    }
    for (const draft of [
        [parts[0],parts[2].replace('A_B','港灯'),parts[1].replace('A/B','浮标')].join('\n'),
        original.replace('角色 A_B {','角色 港灯 {')+'\n角色 浮标 {\n}'
    ]) {
        fs.writeFileSync(flatFile,draft);
        await assert.rejects(project('build',flat,flatOutput),error =>
            error.code === 'E_TARGET_BINDINGS' && ['A_B','港灯','浮标'].every(n=>error.message.includes(n)));
        assert.equal(fs.existsSync(flatOutput),false);
    }
    fs.writeFileSync(flatFile,original.replace('角色 A_B {','角色 港灯 {'));
    await project('build',flat,flatOutput);
    const renamed = await JSZip.loadAsync(fs.readFileSync(path.join(flatOutput,'海港.sb3')));
    const renamedTargets = JSON.parse(await renamed.file('project.json').async('string')).targets;
    assert.equal(renamedTargets.length,3);
    assert.ok(renamedTargets.some(t=>t.name==='港灯'));
    fs.writeFileSync(flatFile,original);
    // Dropping a source from the manifest used to silently delete its target in both packages.
    fs.writeFileSync(configFile,JSON.stringify({...manifest,sources:sources.slice(0,2)}));
    const missingTarget = path.join(root,'漏列角色');
    await assert.rejects(project('build',split,missingTarget),error =>
        error.code === 'E_TARGET_BINDINGS' && error.message.includes('A_B'));
    assert.equal(fs.existsSync(missingTarget),false);
    assert.equal(read(split,sources[2]),parts[2]);
    fs.writeFileSync(configFile,JSON.stringify(manifest));
    await project('build',split,missingTarget);
    assert.equal(fs.readdirSync(missingTarget).length,2);
    fs.writeFileSync(configFile,JSON.stringify({...manifest,sources:[sources[0],sources[2],sources[1]]}));
    await project('build',split,path.join(root,'重排'),'--strict-sources');
    fs.writeFileSync(configFile,JSON.stringify(manifest));
    parts[1] = parts[1].replace('移动(17)','移动(29)');
    fs.writeFileSync(file,parts[1]);
    await project('build',split,dest,'--strict-sources');
    await project('unpack',path.join(dest,'海港.snapx'),again,'--split');
    assert.deepEqual(sources.map(f=>read(again,f)),parts);
    const reopened = JSON.parse(read(again,'project.json'));
    assert.deepEqual(reopened.sourceTargets,manifest.sourceTargets);
    fs.writeFileSync(path.join(again,sources[1]),parts[1].replace('A/B','A_B'));
    fs.writeFileSync(path.join(again,sources[2]),parts[2].replace('A_B','A/B'));
    const rejected = path.join(root,'错配');
    await assert.rejects(project('build',again,rejected),{code:'E_TARGET_BINDINGS'});
    await assert.rejects(project('build',again,rejected,'--strict-sources'),{code:'E_TARGET_BINDINGS'});
    assert.equal(fs.existsSync(rejected),false);
    const combined = path.join(root,'合并源码');
    await project('build',flat,combined,'--strict-sources');
    const restored = path.join(root,'单文件重开');
    await project('unpack',path.join(combined,'海港.snapx'),restored,'--split');
    assert.equal(JSON.parse(read(restored,'project.json')).sourceTargets,undefined);
    await project('build',restored,path.join(root,'单文件发布'),'--strict-sources');
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(dest,'海港.sb3')));
    const {targets} = JSON.parse(await zip.file('project.json').async('string'));
    const move = Object.values(targets.find(t=>t.name==='A/B').blocks).find(b=>b.opcode==='motion_movesteps');
    assert.equal(Number(move.inputs.STEPS[1][1]),29);
});

test('绿旗前检查区分空文本、零、数字文本、空列表和云变量，忽略重建的 ID', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-initial-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'港湾'), out = path.join(root,'输出');
    await project('init',src);
    await project('build',src,out);
    const base = path.join(root,'原始.sb3'), candidate = path.join(root,'修改.snapx');
    async function write(file,changed) {
        const ext = path.extname(file);
        const zip = await JSZip.loadAsync(fs.readFileSync(path.join(out,'港湾'+ext)));
        const key = ext === '.sb3' ? 'project.json' : 'scene.json';
        const data = JSON.parse(await zip.file(key).async('string'));
        const [stage,sprite] = data.targets;
        stage.variables = {[ext]:['分数',0,changed]};
        sprite.variables = {[ext]:['分数',changed ? 0 : '']};
        sprite.lists = {row:['排名',changed ? [0,'0'] : ['',0]],...(changed ? {} : {empty:['空表',[]]})};
        zip.file(key,JSON.stringify(data));
        fs.writeFileSync(file,await zip.generateAsync({type:'nodebuffer'}));
    }
    await write(base,false);
    await write(candidate,false);
    assert.ok((await project('compare-media',base,candidate,'--initial')).ok);
    await write(candidate,true);
    assert.ok((await project('compare-media',base,candidate)).ok);
    const report = await project('compare-media',base,candidate,'--initial');
    assert.equal(report.ok,false);
    assert.deepEqual(report.differences.map(d=>d.path),[
        ['stage','variable','分数','cloud'],['sprite','信标','variable','分数'],
        ['sprite','信标','list','排名',1],['sprite','信标','list','排名',2],['sprite','信标','list','空表','length']
    ]);
    assert.equal(report.differences[4].missing,'candidate');
});

test('同名声明按次序追踪：重建 ID 不误报，丢项、错值、积木及监视器改绑可区分', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-duplicates-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'信号'), out = path.join(root,'out');
    await project('init',src);
    await project('build',src,out,'--strict-sources');
    const file = path.join(out,'信号.sb3');
    const zip = await JSZip.loadAsync(fs.readFileSync(file));
    const scene = JSON.parse(await zip.file('project.json').async('string'));
    const stage = scene.targets.find(t=>t.isStage);
    async function write(prefix,block=1,monitor=1,changed=false) {
        stage.variables = {[prefix+1]:['x',0],[prefix+2]:['x',changed ? '' : 0]};
        stage.lists = {[prefix+3]:['x',[]],...(!changed ? {[prefix+4]:['x',[]]} : {})};
        stage.blocks = {show:{opcode:'data_showvariable',next:null,parent:null,inputs:{},
            fields:{VARIABLE:['x',prefix+block]},shadow:false,topLevel:true,x:0,y:0}};
        scene.monitors = [{id:prefix+monitor,mode:'default',opcode:'data_variable',params:{VARIABLE:'x'},
            spriteName:null,value:0,width:0,height:0,x:0,y:0,visible:true,sliderMin:0,sliderMax:100,isDiscrete:true}];
        zip.file('project.json',JSON.stringify(scene));
        fs.writeFileSync(file,await zip.generateAsync({type:'nodebuffer'}));
    }
    await write('a');
    const reference = path.join(root,'reference.sb3');
    fs.copyFileSync(file,reference);
    const initial = await inspect(file,true), original = await scripts(file);
    await write('b');
    verify(initial,await inspect(file,true),file);
    assert.deepEqual(await scripts(file),original);
    assert.ok((await project('compare-media',reference,file,'--structure')).ok);
    await write('b',2);
    const rebound = await project('compare-media',reference,file,'--structure');
    assert.deepEqual(rebound.differences.map(d=>d.path),[['stage','scripts']]);
    const [binding] = rebound.differences[0].scripts;
    assert.equal(rebound.differences[0].scripts.length,1);
    assert.equal(binding.match,'opcode');
    assert.deepEqual(binding.firstChange.path,['data_showvariable','VARIABLE']);
    assert.deepEqual(binding.firstChange.expected.binding,[true,'','x',1]);
    assert.deepEqual(binding.firstChange.actual.binding,[true,'','x',2]);
    await write('b',1,2);
    const monitor = await project('compare-media',reference,file,'--structure');
    assert.deepEqual(monitor.differences.map(d=>d.path),[['monitor',1,'id']]);
    await write('b',1,1,true);
    const {differences} = compareFields(initial,await inspect(file,true));
    assert.deepEqual(differences.map(d=>d.path),[
        ['stage','variable','x','occurrence',2],['stage','list','x','occurrence',2,'length']
    ]);
    assert.equal(differences[1].missing,'candidate');
});

test('交付诊断：多个绿旗换序后定位改变的移动步数，不猜测多个候选', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-diff-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'港湾');
    await project('init',src);
    async function build(name,steps,ext) {
        const out = path.join(root,name);
        const events = steps.map(n=>`    当 绿旗被点击 {\n        移动(${n})\n    }`).join('\n');
        fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {\n${events}\n}\n`);
        await project('build',src,out,'--strict-sources');
        return path.join(out,'港湾.'+ext);
    }
    const base = await build('原作',[7,17],'sb3');
    const compare = async steps => project('compare-media',base,await build(steps.join('_'),steps,'snapx'),'--structure');
    assert.ok((await compare([17,7])).ok);
    const report = await compare([23,7]);
    const diff = report.differences.find(d=>d.path.at(-1)==='scripts');
    assert.deepEqual(diff.path,['sprite','信标','scripts']);
    const [entry] = diff.scripts;
    assert.deepEqual(entry.firstChange.path,['event_whenflagclicked','next','motion_movesteps','STEPS','block','math_number','NUM']);
    assert.equal(String(entry.firstChange.expected.value),'17');
    assert.equal(String(entry.firstChange.actual.value),'23');
    const ambiguous = await compare([12,23]);
    assert.equal(ambiguous.differences.find(d=>d.scripts).scripts[0].kind,'ambiguous');
});

test('按键事件先匹配同键脚本，再报告换键；多个换键候选不擅自配对', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-keys-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'按键'), out = path.join(root,'输出');
    await project('init',src);
    await project('build',src,out,'--strict-sources');
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(out,'按键.sb3')));
    const scene = JSON.parse(await zip.file('project.json').async('string'));
    async function pack(name,keys) {
        const blocks = {};
        keys.forEach(([key,action],i)=>{
            const id = 'hat'+i, next = 'action'+i;
            blocks[id] = {opcode:'event_whenkeypressed',fields:{KEY_OPTION:[key,null]},inputs:{},
                next,parent:null,shadow:false,topLevel:true,x:10,y:100*i};
            blocks[next] = {opcode:action,fields:{},inputs:{},parent:id,next:null,shadow:false,topLevel:false};
        });
        scene.targets[1].blocks = blocks;
        zip.file('project.json',JSON.stringify(scene));
        const file = path.join(root,name+'.sb3');
        fs.writeFileSync(file,await zip.generateAsync({type:'nodebuffer'}));
        return file;
    }
    const base = await pack('原作',[['a','looks_show'],['b','looks_hide']]);
    const compare = async keys => {
        const report = await project('compare-media',base,await pack('对照',keys),'--structure');
        return report.differences.find(d=>d.scripts).scripts;
    };
    const mixed = await compare([['c','looks_hide'],['a','looks_hide']]);
    assert.equal(mixed.length,2);
    const sameKey = mixed.find(change=>!change.match);
    assert.deepEqual(sameKey.firstChange.path,['event_whenkeypressed','next','opcode']);
    const changed = mixed.find(change=>change.match==='opcode');
    assert.deepEqual(changed.firstChange.path,['event_whenkeypressed','KEY_OPTION']);
    assert.equal(changed.firstChange.expected.value,'b');
    assert.equal(changed.firstChange.actual.value,'c');
    const ambiguous = await compare([['c','looks_show'],['d','looks_hide']]);
    assert.equal(ambiguous.length,1);
    assert.equal(ambiguous[0].kind,'ambiguous');
    assert.equal(ambiguous[0].firstChange,undefined);
});

test('共享拆包按角色隔离，改图只影响指定对象，两种交付包保留其余共享引用', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-private-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const [src,out,work,dest] = ['港湾','输出','工作区','交付'].map(n=>path.join(root,n));
    await project('init',src);
    const manifest = path.join(src,'project.json');
    const config = JSON.parse(fs.readFileSync(manifest));
    config.targets.push(...['乙','丙'].map(name=>({...config.targets[1],name})));
    fs.writeFileSync(manifest,JSON.stringify(config));
    fs.appendFileSync(path.join(src,'信标.snapx'),'\n角色 乙 {\n}\n角色 丙 {\n}\n');
    await project('build',src,out,'--strict-sources');
    const input = path.join(out,'港湾.sb3');
    for (const args of [['--isolate','乙'],['--shared','--isolate','不存在'],['--shared','--isolate','乙','--isolate','乙']]) {
        await assert.rejects(project('unpack',input,work,...args),/isolate/);
        assert.equal(fs.existsSync(work),false);
    }
    await project('unpack',input,work,'--shared','--split','--isolate','乙','--isolate','@stage');
    const {scene} = JSON.parse(fs.readFileSync(path.join(work,'project.json')));
    const file = name=>scene.targets.find(t=>t.name===name).costumes[0].file;
    assert.equal(file('信标'),file('丙'));
    assert.notEqual(file('乙'),file('丙'));
    fs.writeFileSync(path.join(work,file('乙')),'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="16" fill="red"/></svg>');
    await project('build',work,dest,'--strict-sources');
    for (const ext of ['sb3','snapx']) {
        const result = await project('compare-media',input,path.join(dest,'港湾.'+ext),'--structure');
        assert.deepEqual(result.differences.map(d=>d.path),[['sprite','乙','costumes',1,'sha256']]);
    }
});

test('共享声音换成双声道后只重算指定角色的帧数，拒绝错误帧宽和字节率', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-pcm-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const [src,out,work,dest] = ['港湾','输出','工作区','交付'].map(n=>path.join(root,n));
    function tone(rate,channels,frames) {
        const stride = channels*2;
        const bytes = Buffer.alloc(44+frames*stride);
        bytes.write('RIFF');
        bytes.writeUInt32LE(bytes.length-8,4);
        bytes.write('WAVEfmt ',8);
        bytes.writeUInt32LE(16,16);
        bytes.writeUInt16LE(1,20);
        bytes.writeUInt16LE(channels,22);
        bytes.writeUInt32LE(rate,24);
        bytes.writeUInt32LE(rate*stride,28);
        bytes.writeUInt16LE(stride,32);
        bytes.writeUInt16LE(16,34);
        bytes.write('data',36);
        bytes.writeUInt32LE(frames*stride,40);
        for (let i=0;i<frames;i++) {
            for (let c=0;c<channels;c++) bytes.writeInt16LE(Math.round(5000*Math.sin(2*Math.PI*(440+c*220)*i/rate)),44+i*stride+c*2);
        }
        return bytes;
    }
    await project('init',src);
    const manifest = path.join(src,'project.json');
    const config = JSON.parse(fs.readFileSync(manifest));
    const original = tone(8000,1,800), replacement = tone(22050,2,4410);
    function extensible(pcm) {
        const bytes = Buffer.concat([pcm.subarray(0,36),Buffer.alloc(24),pcm.subarray(36)]);
        bytes.writeUInt32LE(bytes.length-8,4);
        bytes.writeUInt32LE(40,16);
        bytes.writeUInt16LE(0xfffe,20);
        bytes.writeUInt16LE(22,36);
        bytes.writeUInt16LE(16,38);
        bytes.writeUInt32LE(3,40);
        Buffer.from('0100000000001000800000aa00389b71','hex').copy(bytes,44);
        return bytes;
    }
    fs.writeFileSync(path.join(src,'提示.wav'),original);
    config.targets[1].sounds = [{name:'提示',file:'提示.wav'}];
    config.targets.push(...['乙','丙'].map(name=>({...config.targets[1],name})));
    fs.writeFileSync(manifest,JSON.stringify(config));
    fs.appendFileSync(path.join(src,'信标.snapx'),'\n角色 乙 {\n    当 绿旗被点击 {\n        播放声音等待播完("提示")\n    }\n}\n角色 丙 {\n}\n');
    await project('build',src,out,'--strict-sources');
    const input = path.join(out,'港湾.snapx');
    const variant = path.join(root,'替换版');
    const overlay = [{target:'乙',kind:'sounds',name:'提示',file:'双声道.wav'}];
    fs.writeFileSync(path.join(src,'换音.json'),JSON.stringify(overlay));
    const swap = bytes=>{
        fs.writeFileSync(path.join(src,'双声道.wav'),bytes);
        return project('build',src,variant,'--strict-sources','--replace-media','换音.json');
    };
    const wave = extensible(replacement);
    for (const [offset,value] of [[36,23],[38,24],[32,2]]) {
        const invalid = Buffer.from(wave);
        invalid.writeUInt16LE(value,offset);
        await assert.rejects(swap(invalid),/WAV 文件损坏/);
        assert.equal(fs.existsSync(variant),false);
    }
    assert.ok((await swap(wave)).ok);
    assert.deepEqual(fs.readFileSync(path.join(src,'提示.wav')),original);
    for (const ext of ['sb3','snapx']) {
        const file = path.join(variant,'港湾.'+ext);
        const report = await project('compare-media',input,file,'--ordered');
        assert.deepEqual(report.differences.map(d=>d.path),['sampleCount','rate','sha256'].map(k=>['sprite','乙','sounds',1,k]));
        assert.equal(report.differences[0].actual,4410);
        assert.equal(report.differences[1].actual,22050);
        const bundle = await JSZip.loadAsync(fs.readFileSync(file));
        const projectData = JSON.parse(await bundle.file(ext==='sb3'?'project.json':'scene.json').async('string'));
        for (const target of projectData.targets.filter(t=>!t.isStage)) {
            const item = target.sounds[0];
            const entry = bundle.file((ext==='sb3'?'':'assets/')+item.assetId+'.wav');
            assert.deepEqual(await entry.async('nodebuffer'),target.name==='乙'?wave:original);
        }
    }
    await project('unpack',input,work,'--shared','--split','--isolate','乙');
    const {scene} = JSON.parse(fs.readFileSync(path.join(work,'project.json')));
    const sound = name=>path.join(work,scene.targets.find(t=>t.name===name).sounds[0].file);
    assert.equal(sound('信标'),sound('丙'));
    assert.notEqual(sound('乙'),sound('丙'));
    for (const offset of [28,32]) {
        const bad = Buffer.from(replacement);
        bad.writeUInt16LE(2,offset);
        fs.writeFileSync(sound('乙'),bad);
        await assert.rejects(project('build',work,dest,'--strict-sources'),/帧宽/);
        assert.equal(fs.existsSync(dest),false);
    }
    fs.writeFileSync(sound('乙'),replacement);
    await project('build',work,dest,'--strict-sources');
    for (const ext of ['sb3','snapx']) {
        const file = path.join(dest,'港湾.'+ext);
        const report = await project('compare-media',input,file,'--structure');
        assert.deepEqual(report.differences.map(d=>d.path),['sampleCount','rate','sha256'].map(k=>['sprite','乙','sounds',1,k]));
        const zip = await JSZip.loadAsync(fs.readFileSync(file));
        const native = ext === 'sb3';
        const data = JSON.parse(await zip.file(native?'project.json':'scene.json').async('string'));
        for (const target of data.targets.filter(t=>!t.isStage)) {
            const [item] = target.sounds;
            const changed = target.name === '乙';
            assert.deepEqual([item.rate,item.sampleCount],changed?[22050,4410]:[8000,800]);
            const entry = zip.file((native?'':'assets/')+item.assetId+'.wav');
            assert.deepEqual(await entry.async('nodebuffer'),changed?replacement:original);
        }
    }
});

test('发布前校验阻止两个包同时偏离原作，清理暂存并允许原路径重试', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-delivery-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const [src,base,dest] = ['港湾','初版','交付'].map(n=>path.join(root,n));
    await project('init',src);
    const result = await project('build',src,base,'--verify','--strict-sources');
    assert.equal(result.ok,true);
    assert.deepEqual(result.checks.map(c=>c.check),['sb3-snapx']);
    const source = path.join(src,'信标.snapx');
    const original = fs.readFileSync(source,'utf8');
    const build = ()=>project('build',src,dest,'--against',path.join(base,'港湾.snapx'),'--strict-sources');
    fs.writeFileSync(source,original.replace('起点, 0','起点, 17'));
    await assert.rejects(build(),error=>{
        assert.equal(error.code,'E_DELIVERY');
        assert.equal(error.check,'original-sb3');
        const diff = error.report.differences.find(d=>d.scripts);
        assert.deepEqual(diff.path,['sprite','信标','scripts']);
        assert.equal(String(diff.scripts[0].firstChange.actual.value),'17');
        return true;
    });
    assert.equal(fs.existsSync(dest),false);
    assert.equal(fs.readdirSync(root).some(n=>n.startsWith('.snapx-publish-')),false);
    fs.writeFileSync(source,original);
    assert.equal((await build()).ok,true);
    assert.deepEqual(fs.readdirSync(dest).sort(),['港湾.sb3','港湾.snapx']);
    await assert.rejects(build(),{code:'EEXIST'});
    await assert.rejects(project('build',src,dest,'--against'),/需要原始/);
});

test('发布回放：同样的错误不能通过双包对比，修正断言后可重试', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-replay-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'港湾'), out = path.join(root,'输出');
    await project('init',src);
    const build = x=>project('build',src,out,'--strict-sources','--replay','--every','2','--ticks','5',
        '--expect',JSON.stringify({'信标':{x}}));
    await assert.rejects(build(37),error=>{
        assert.equal(error.code,'E_REPLAY');
        assert.equal(error.check,'replay-sb3-snapx');
        assert.deepEqual(error.firstIssue.packages,['港湾.sb3','港湾.snapx']);
        assert.equal(error.firstIssue.tick,5);
        assert.equal(error.firstIssue.expected,37);
        assert.equal(error.firstIssue.actual,36);
        assert.ok(error.report.failures.length);
        return true;
    });
    assert.deepEqual(fs.readdirSync(root),['港湾']);
    const result = await build(36);
    assert.deepEqual(result.checks.map(c=>c.check),['sb3-snapx','replay-sb3-snapx']);
    assert.deepEqual(result.checks[1].ticks,[2,4,5]);
    const again = await project('build',src,path.join(root,'对照'),'--against',path.join(out,'港湾.sb3'),
        '--replay','--ticks','5');
    assert.equal(again.checks.at(-1).check,'replay-original-sb3');
    await assert.rejects(project('build',src,out,'--replay'),/需要 run 动作/);
    await assert.rejects(project('build',src,out,'--replay','--compare','other.sb3'),/不能另设/);
});

test('多路线发布独立重启，第二条失败时整个交付取消，修复后逐条报告', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-routes-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'港湾'), dest = path.join(root,'输出');
    await project('init',src);
    fs.writeFileSync(path.join(src,'信标.snapx'),'角色 信标 {\n    当 绿旗被点击 {\n        改变x(10)\n    }\n}\n');
    const build = x=>project('build',src,dest,'--strict-sources',
        '--replay','--ticks','2','--expect','{"信标":{"x":10}}',
        '--replay','--every','2','--ticks','3','--expect',JSON.stringify({'信标':{x}}));
    await assert.rejects(build(20),error=>{
        assert.equal(error.scenario,2);
        assert.equal(error.report.failures[0].tick,3);
        assert.equal(error.report.failures[0].actual,10);
        return true;
    });
    assert.deepEqual(fs.readdirSync(root),['港湾']);
    await assert.rejects(project('build',src,dest,'--replay','--ticks','1','--replay'),/第 2 条/);
    const result = await build(10);
    assert.deepEqual(result.checks.slice(1).map(c=>[c.scenario,c.ticks]),[[1,[2]],[2,[2,3]]]);
});

test('两个绿旗写入同一变量：旧结构比较允许换序，严格交付阻止最终值改变', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-registration-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'港湾');
    await project('init',src);
    const write = values=>fs.writeFileSync(path.join(src,'舞台.snapx'),
        '舞台 {\n    变量: "起点" = 36\n'+values.map(n=>'    当 绿旗被点击 {\n        起点 = '+n+'\n    }\n').join('')+'}\n');
    const build = async (name,values)=>{
        write(values);
        const out = path.join(root,name);
        await project('build',src,out,'--strict-sources','--verify');
        return path.join(out,'港湾.sb3');
    };
    const a = await build('正序',[11,22]);
    const b = await build('逆序',[22,11]);
    const runtime = await project('run',a,'--compare',b,'--ticks','3');
    assert.equal(runtime.error,undefined);
    assert.equal(runtime.ok,false);
    assert.ok((await project('compare-media',a,b,'--structure')).ok);
    const report = await project('compare-media',a,b,'--ordered');
    assert.equal(report.ok,false);
    assert.deepEqual(report.differences.map(d=>d.path),[['stage','scriptOrder']]);
    assert.deepEqual(report.differences[0].moves.map(m=>[m.base,m.candidate]),[[2,1],[1,2]]);
    const dest = path.join(root,'交付');
    await assert.rejects(project('build',src,dest,'--against',a),error=>
        error.code==='E_DELIVERY' && error.report.differences[0].path.at(-1)==='scriptOrder');
    assert.equal(fs.existsSync(dest),false);
    const c = await build('重复甲',[11,11,22]);
    const d = await build('重复乙',[11,22,11]);
    const repeated = await project('compare-media',c,d,'--ordered');
    assert.deepEqual(repeated.differences[0].moves.map(m=>[m.base,m.candidate]),[[3,2],[2,3]]);
});

test('场景交付：角色静音、拖拽和舞台设置被改动时阻止发布，默认值允许省略', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-settings-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'港湾'), out = path.join(root,'输出'), dest = path.join(root,'重建');
    await project('init',src);
    await project('build',src,out,'--verify');
    const input = path.join(out,'港湾.sb3');
    const zip = await JSZip.loadAsync(fs.readFileSync(input));
    const scene = JSON.parse(await zip.file('project.json').async('string'));
    const [stage,sprite] = scene.targets;
    const save = async name=>{
        const file = path.join(root,name+'.sb3');
        zip.file('project.json',JSON.stringify(scene));
        fs.writeFileSync(file,await zip.generateAsync({type:'nodebuffer'}));
        return file;
    };
    delete sprite.draggable;
    delete sprite.volume;
    delete stage.tempo;
    const omitted = await save('省略');
    Object.assign(sprite,{draggable:false,volume:100});
    stage.tempo = 60;
    const defaults = await save('默认');
    assert.ok((await project('compare-media',omitted,defaults)).ok);
    Object.assign(sprite,{draggable:true,volume:0});
    Object.assign(stage,{volume:0,tempo:130,videoTransparency:0,videoState:'off',textToSpeechLanguage:'fr'});
    const reference = await save('修改');
    const diff = await project('compare-media',defaults,reference);
    assert.deepEqual(diff.differences.map(d=>d.path),[
        ['stage','volume'],['stage','tempo'],['stage','videoState'],['stage','videoTransparency'],
        ['stage','textToSpeechLanguage'],['sprite','信标','volume'],['sprite','信标','draggable']
    ]);
    await assert.rejects(project('build',src,dest,'--against',reference),error=>
        error.code==='E_DELIVERY' && error.report.differences.some(d=>d.path.at(-1)==='draggable'));
    assert.equal(fs.existsSync(dest),false);
});

test('广播名与回放分隔符同名：重启不吞掉下一条路线，命名场景也按原名执行', async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-replay-boundary-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'信标');
    await project('init',src);
    fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    当 绿旗被点击 {
        移到(36, 0)
    }
    当 收到消息("--replay") {
        移到(88, 0)
    }
}`);
    const expected = {信标:{x:88}};
    const actions = ['--ticks','3','--broadcast','--replay','--ticks','3','--expect',JSON.stringify(expected)];
    const direct = await project('run',src,...actions);
    assert.equal(direct.ok,true);
    const result = await project('build',src,path.join(root,'双路线'),'--replay',...actions,'--flag',
        '--replay','--ticks','3','--expect',JSON.stringify({信标:{x:36}}));
    assert.deepEqual(result.checks.filter(c=>c.check==='replay-sb3-snapx').map(c=>c.scenario),[1,2]);
    const file = path.join(root,'验收.json');
    fs.writeFileSync(file,JSON.stringify([{name:'原名广播',steps:[{ticks:3},{broadcast:'--replay'},{ticks:3},{expect:expected}]}]));
    const suite = await project('build',src,path.join(root,'验收'),'--suite',file);
    assert.equal(suite.checks.at(-1).scenarioName,'原名广播');
});

test('命名回放：对照两份同名归档时原包被替换，不混用不同版本的字段和脚本',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-suite-revision-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.resolve('..','examples','battery');
    const suite = path.join(src,'acceptance.json');
    const out = path.join(root,'初版');
    await project('build',src,out,'--verify');
    const original = path.join(out,'蓄电调度.snapx');
    const other = path.join(root,'蓄电调度.snapx');
    fs.copyFileSync(original,other);
    const copy = fs.copyFileSync;
    const snapshots = [];
    fs.copyFileSync = function(from,to,...rest) {
        const result = copy.call(this,from,to,...rest);
        if (path.basename(from)==='蓄电调度.snapx') {
            snapshots.push(to);
            fs.renameSync(from,from+'.previous');
            fs.writeFileSync(from,'此处已换成下一次发布的内容');
        }
        return result;
    };
    let report;
    try { report = await project('run',original,'--compare',other,'--suite',suite); }
    finally { fs.copyFileSync = copy; }
    assert.equal(report.ok,true,report.error);
    assert.equal(report.checks.length,2);
    assert.equal(new Set(snapshots).size,2);
    assert.ok(snapshots.every(file=>!fs.existsSync(file)));
    const next = await project('run',original,'--suite',suite);
    assert.equal(next.ok,false);
    assert.equal(next.checks.length,0);
    assert.ok(next.error);
});

test('同名工程回放失败指向原始输入路径和对照侧，不返回临时副本路径',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-run-labels-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'信标');
    await project('init',src);
    const file = path.join(src,'信标.snapx');
    const packages = [];
    for (const x of [36,88]) {
        fs.writeFileSync(file,`角色 信标 {\n    当 绿旗被点击 {\n        移到(${x}, 0)\n    }\n}\n`);
        const out = path.join(root,String(x));
        await project('build',src,out,'--verify');
        packages.push(path.join(out,fs.readdirSync(out).find(n=>n.endsWith('.sb3'))));
    }
    const suite = path.join(root,'场景.json');
    fs.writeFileSync(suite,JSON.stringify([{name:'位置',steps:[{ticks:3},{expect:{信标:{x:36}}}]}]));
    const [a,b] = packages;
    assert.equal(path.basename(a),path.basename(b));
    for (const [base,candidate,side] of [[a,b,'candidate'],[b,a,'base']]) {
        const result = await project('run',base,'--compare',candidate,'--suite',suite);
        assert.equal(result.ok,false);
        assert.equal(result.firstIssue.actual,88);
        assert.deepEqual(result.firstIssue.inputs,[{side,path:b}]);
        assert.equal(result.report.comparison.input,candidate);
    }
});

test('拆分 SB3 后改坏已有角色声明，先定位源码再核对绑定，修复后可重新交付',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-snapshot-header-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.resolve('..','examples','load-meter');
    const out = path.join(root,'原包'), edit = path.join(root,'拆分'), dest = path.join(root,'交付');
    await project('build',src,out,'--verify');
    await project('unpack',path.join(out,'载重表.sb3'),edit,'--split');
    const config = JSON.parse(fs.readFileSync(path.join(edit,'project.json')));
    assert.ok(config.scene);
    const name = config.sources.find(file=>fs.readFileSync(path.join(edit,file),'utf8').includes('角色 游标 {'));
    const file = path.join(edit,name), original = fs.readFileSync(file,'utf8');
    const line = original.slice(0,original.indexOf('角色 游标 {')).split('\n').length;
    fs.writeFileSync(file,original.replace('角色 游标 {','角色 "游标\\q" {'));
    await assert.rejects(project('build',edit,dest,'--strict-sources','--verify'),error=>{
        assert.equal(error.code,'E007_INVALID_TARGET_DECLARATION');
        assert.equal(error.sourceFile,name);
        assert.equal(error.sourceLine,line);
        assert.ok(error.message.startsWith(name+':'+line+': 第 1 列 [E007_INVALID_TARGET_DECLARATION]'));
        assert.doesNotMatch(error.message,/第 \d+ 行/);
        return true;
    });
    assert.equal(fs.existsSync(dest),false);
    fs.writeFileSync(file,original);
    const result = await project('build',edit,dest,'--strict-sources','--verify');
    assert.equal(result.ok,true);
});

test('发布前拒绝清单外损坏的角色声明，保留文件行号并跳过注释',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-header-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'信标'), out = path.join(root,'交付');
    await project('init',src);
    const file = path.join(src,'信标.snapx');
    const original = fs.readFileSync(file,'utf8');
    const prefix = original+'\n// 角色 "未完成\n';
    for (const header of ['角色 "坏\\q" {','角色 "未闭合 {','角色 {','角色 新手']) {
        fs.writeFileSync(file,prefix+header+'\n    当 绿旗被点击 {\n        移到(81, 0)\n    }\n}');
        await assert.rejects(project('build',src,out,'--strict-sources','--verify'),error=>
            ['E007_INVALID_TARGET_DECLARATION','E010_MISSING_OPENING_BRACE'].includes(error.code) && error.sourceFile==='信标.snapx' && error.sourceLine===prefix.split('\n').length);
        assert.equal(fs.existsSync(out),false);
    }
    fs.writeFileSync(file,'// 引导\n'+original.replace('角色 信标','角色 "信标\\q"'));
    await assert.rejects(project('build',src,out),e=>e.code==='E007_INVALID_TARGET_DECLARATION' && e.sourceFile==='信标.snapx' && e.sourceLine===2);
    fs.writeFileSync(file,original+'\n// 角色 "草稿\n');
    await project('build',src,out,'--verify');
});

test('场景断言失败仍能定位两侧脚本，保留前面通过的场景',async t=>{
    const src = path.resolve('..','examples','battery');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-failed-profile-'));
    t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
    const suite = path.join(tmp,'两轮.json');
    const [first] = JSON.parse(fs.readFileSync(path.join(src,'acceptance.json'),'utf8'));
    const second = {name:'补电偏差',steps:[{ticks:30},{key:'space'},{ticks:30},{expect:{'电量 指针':{x:69}}}]};
    fs.writeFileSync(suite,JSON.stringify([first,second]));
    for (const options of [[],['--compare',src]]) {
        const result = await project('run',src,...options,'--profile-scripts','--suite',suite);
        assert.equal(result.ok,false);
        assert.equal(result.scenario,2);
        assert.equal(result.checks.length,1);
        assert.equal(result.checks[0].tick,150);
        assert.equal(result.firstIssue.tick,60);
        assert.equal(result.report.failures[0].actual,68);
        for (const side of options.length ? ['base','candidate'] : ['base']) {
            const rows = result.hotspots[side];
            assert.ok(rows.some(row=>row.source?.file==='调度.snapx' && row.source.line===18));
            assert.ok(rows.every(row=>row.lastTick<=60));
        }
    }
});

test('命名场景逐段定位两侧源码事件，默认保留精简摘要',async ()=>{
    const src = path.resolve('..','examples','battery');
    const suite = path.join(src,'acceptance.json');
    for (const options of [[],['--compare',src]]) {
        const result = await project('run',src,...options,'--profile-scripts','--suite',suite);
        assert.equal(result.ok,true,result.error);
        const timings = result.checks[0].timings;
        assert.equal(timings.at(-1).tick,result.checks[0].tick);
        for (const side of options.length ? ['baseProfile','candidateProfile'] : ['baseProfile']) {
            const rows = timings.flatMap(t=>t[side].scripts);
            const ranked = result.checks[0].hotspots[side==='baseProfile' ? 'base' : 'candidate'];
            assert.ok(ranked.every((row,i)=>!i || ranked[i-1].totalMs>=row.totalMs));
            const start = ranked.find(row=>row.source?.file==='调度.snapx' && row.source.line===13);
            assert.ok(start,'绿旗启动应能定位源码');
            const parts = rows.filter(row=>row.id===start.id && row.clone===start.clone && row.target===start.target);
            assert.ok(parts.length>=2,'重开后同一脚本必须跨段计时');
            assert.equal(start.calls,parts.reduce((n,row)=>n+row.calls,0));
            assert.equal(start.totalMs,parts.reduce((n,row)=>n+row.totalMs,0));
            const peak = parts.reduce((a,b)=>a.maxMs>=b.maxMs?a:b);
            assert.equal(start.peakTick,peak.peakTick);
            assert.equal(start.maxMs,peak.maxMs);
            assert.equal(start.lastTick,parts.at(-1).lastTick);
        }
    }
    const plain = await project('run',src,'--suite',suite);
    assert.equal(plain.checks[0].timings,undefined);
    assert.equal(plain.checks[0].hotspots,undefined);
});

test('独立运行命名场景：源码、双包和失败场景共用动作序号，不改交付文件',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-run-suite-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.resolve('..','examples','battery');
    const file = path.join(src,'acceptance.json');
    const standalone = await project('run',src,'--suite',file);
    assert.equal(standalone.ok,true);
    assert.deepEqual(standalone.checks.map(c=>c.tick),[150,120]);
    const config = fs.realpathSync(path.join(src,'project.json'));
    const read = fs.readFileSync;
    let reads = 0;
    fs.readFileSync = function (file,...args) {
        if (file===config) reads++;
        return read.call(this,file,...args);
    };
    try {
        assert.deepEqual(await project('run',src,'--compare',src+path.sep+'.','--suite',file),standalone);
    } finally { fs.readFileSync = read; }
    assert.equal(reads,1,'同一个工程目录的两个路径与多条场景共用一次构建');
    const out = path.join(root,'包');
    await project('build',src,out,'--verify');
    const base = path.join(out,'蓄电调度.sb3'), other = path.join(out,'蓄电调度.snapx');
    const original = fs.readFileSync(other);
    const run = suite=>project('run',base,'--compare',other,'--suite',suite);
    assert.deepEqual(await run(file),standalone);
    const cases = JSON.parse(fs.readFileSync(file));
    cases[1].steps.push({expect:{'@stage':{'var:电量':99}}});
    const broken = path.join(root,'失败.json');
    fs.writeFileSync(broken,JSON.stringify(cases));
    const failure = await run(broken);
    assert.equal(failure.ok,false);
    assert.equal(failure.checks.length,1);
    assert.equal(failure.scenarioName,cases[1].name);
    assert.equal(failure.firstIssue.step,cases[1].steps.length);
    assert.equal(failure.firstIssue.actual,7);
    assert.equal(failure.firstIssue.packages.length,2);
    assert.deepEqual(fs.readFileSync(other),original);
    await assert.rejects(project('run',src,'--suite',file,'--ticks','1'),/不能追加/);
});

test('命名验收：阻止空断言和重复场景，保留失败名称，修复后双包发布', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-suite-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'信标'), dest = path.join(root,'交付');
    await project('init',src);
    const file = path.join(src,'acceptance.json');
    const run = cases=>{
        fs.writeFileSync(file,JSON.stringify(cases));
        return project('build',src,dest,'--strict-sources','--suite',file);
    };
    const item = {name:'起点',steps:[{ticks:3},{expect:{信标:{x:36}}}]};
    await assert.rejects(run([item,item]),/重复/);
    await assert.rejects(run([{...item,every:1,steps:[{flag:true},...item.steps,{expect:{信标:{x:999}}}]}]),e=>{
        assert.equal(e.firstIssue.tick,3);
        assert.equal(e.firstIssue.step,4);
        assert.equal(e.report.comparison.failures[0].step,4);
        assert.match(e.message,/动作 4/);
        return true;
    });
    await assert.rejects(run([{...item,steps:[{ticks:3}]}]),/expect/);
    await assert.rejects(run([{...item,steps:[{expect:{信标:{}}}]}]),/预期字段/);
    await assert.rejects(run([{...item,steps:[{compare:'other'}]}]),/动作或参数无效/);
    await assert.rejects(run([{...item,steps:[{flag:false},...item.steps]}]),/flag 只接受 true/);
    await assert.rejects(run([{...item,steps:[{ticks:3},{expect:{信标:{x:0}}}]}]),e=>
        e.code==='E_REPLAY' && e.scenarioName==='起点' && e.report.failures[0].actual===36);
    assert.equal(fs.existsSync(dest),false);
    const result = await run([item]);
    assert.equal(result.checks.at(-1).scenarioName,'起点');
});

test('监视器验收：读数仍为 24 但未显示时拒绝双包，缺少变量不算隐藏', async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-monitor-check-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'工程'), dest = path.join(root,'交付');
    fs.cpSync(new URL('../../examples/load-meter/',import.meta.url),src,{recursive:true});
    const file = path.join(src,'游标.snapx');
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('显示变量("读数")',''));
    const report = await project('run',src,'--ticks','20','--expect',JSON.stringify({'@stage':{
        'var:读数':24,'visible:var:读数':false,'visible:var:不存在':false}}));
    assert.deepEqual(report.failures.map(f=>[f.field,f.missing]),[['visible:var:不存在',true]]);
    await assert.rejects(project('build',src,dest,'--strict-sources','--suite',path.join(src,'acceptance.json')),error=>{
        assert.equal(error.code,'E_REPLAY');
        assert.equal(error.firstIssue.field,'visible:var:读数');
        assert.equal(error.firstIssue.actual,false);
        assert.equal(error.firstIssue.packages.length,2);
        return true;
    });
    assert.equal(fs.existsSync(dest),false);
});

test('同场景重启：载重表两次重启并验收双包，漏清校准列表必须拒绝发布', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-restart-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'载重表');
    fs.cpSync(new URL('../../examples/load-meter/',import.meta.url),src,{recursive:true});
    const file = path.join(src,'游标.snapx');
    const run = dest=>project('build',src,path.join(root,dest),'--strict-sources','--suite',path.join(src,'acceptance.json'));
    await run('交付');
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('清空列表("校准")',''));
    await assert.rejects(run('错误交付'),error=>{
        assert.equal(error.code,'E_REPLAY');
        assert.equal(error.firstIssue.field,'list:校准');
        assert.equal(error.firstIssue.item.actualLength,8);
        assert.equal(error.firstIssue.packages.length,2);
        return true;
    });
    assert.equal(fs.existsSync(path.join(root,'错误交付')),false);
});

test('可编辑交付：还原多文件与空文件，拒绝仅改注释或仅改文件名的自洽归档', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-editable-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'港湾');
    await project('init',src);
    const configPath = path.join(src,'project.json');
    const config = JSON.parse(fs.readFileSync(configPath));
    fs.mkdirSync(path.join(src,'引导'));
    const build = async (name,file,comment)=>{
        config.sources = ['舞台.snapx',file,'引导/空.snapx','信标.snapx'];
        fs.writeFileSync(configPath,JSON.stringify(config));
        fs.writeFileSync(path.join(src,file),'// '+comment+'\n');
        fs.writeFileSync(path.join(src,'引导/空.snapx'),'');
        const out = path.join(root,name);
        const result = await project('build',src,out,'--verify','--strict-sources');
        assert.equal(result.sourceFiles,4);
        return path.join(out,'港湾.snapx');
    };
    const original = await build('甲','引导/说明.snapx','保留空白  ');
    const reopened = path.join(root,'重开');
    await project('unpack',original,reopened,'--split');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(reopened,'project.json'))).sources,config.sources);
    for (const file of config.sources) assert.deepEqual(fs.readFileSync(path.join(reopened,file)),fs.readFileSync(path.join(src,file)));
    const zip = await JSZip.loadAsync(fs.readFileSync(original));
    const {sourceLayout} = JSON.parse(await zip.file('manifest.json').async('string'));
    const changed = await build('乙','引导/说明.snapx','保留空白');
    await assert.rejects(verifySources(fs.readFileSync(changed),sourceLayout),/不一致/);
    fs.renameSync(path.join(src,'引导/说明.snapx'),path.join(src,'引导/改名.snapx'));
    const renamed = await build('丙','引导/改名.snapx','保留空白  ');
    await assert.rejects(verifySources(fs.readFileSync(renamed),sourceLayout),/不一致/);
    zip.remove('code.snapx');
    await assert.rejects(verifySources(await zip.generateAsync({type:'nodebuffer'}),sourceLayout),/缺少 code.snapx/);
});

test('按名批量替换舞台和共享造型，保留源码与原图，坏清单不发布',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-skins-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'港湾'), base = path.join(root,'原版'), out = path.join(root,'换装');
    await project('init',src);
    const manifest = path.join(src,'project.json');
    const config = JSON.parse(fs.readFileSync(manifest));
    config.targets.push({...config.targets[1],name:'乙'});
    fs.writeFileSync(manifest,JSON.stringify(config));
    fs.appendFileSync(path.join(src,'信标.snapx'),'\n角色 乙 {\n}\n');
    const old = fs.readFileSync(path.join(src,'assets/星光.svg'));
    await project('build',src,base,'--strict-sources');
    const variant = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="red"/></svg>';
    fs.writeFileSync(path.join(src,'assets/新.svg'),variant);
    const skin = {target:'乙',kind:'costumes',name:'星光',file:'assets/新.svg',center:[40,20]};
    const build = entries=>{
        fs.writeFileSync(path.join(src,'换装.json'),JSON.stringify(entries));
        return project('build',src,out,'--strict-sources','--replace-media','换装.json');
    };
    await assert.rejects(build([skin,skin]),/重复替换/);
    await assert.rejects(build([skin,{...skin,target:'未知'}]),/目标不存在/);
    await assert.rejects(build([{...skin,center:[0]}]),/center/);
    await assert.rejects(build([{...skin,file:'assets/新.png'}]),/格式/);
    assert.equal(fs.existsSync(out),false);
    const result = await build([skin,{target:'@stage',kind:'costumes',name:'夜空',file:'assets/星光.svg'}]);
    assert.equal(result.ok,true);
    assert.equal(fs.readFileSync(manifest,'utf8'),JSON.stringify(config));
    assert.deepEqual(fs.readFileSync(path.join(src,'assets/星光.svg')),old);
    for (const ext of ['sb3','snapx']) {
        const report = await project('compare-media',path.join(base,'港湾.sb3'),path.join(out,'港湾.'+ext),'--ordered');
        assert.deepEqual(report.differences.map(d=>d.path),[['stage','costumes',1,'sha256'],
            ...['rotationCenterX','rotationCenterY','sha256'].map(k=>['sprite','乙','costumes',1,k])]);
    }
});

test('非数据监视器：坐标与计时器可跨包重开，隐藏、移动或删除时不能静默交付', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-watchers-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'港湾'), out = path.join(root,'原版');
    await project('init',src);
    await project('build',src,out);
    const input = path.join(out,'港湾.sb3');
    const zip = await JSZip.loadAsync(fs.readFileSync(input));
    const scene = JSON.parse(await zip.file('project.json').async('string'));
    const coords = {id:'sprite_xposition',opcode:'motion_xposition',spriteName:'信标',params:{},
        mode:'default',visible:true,x:10,y:20,width:0,height:0,value:0,sliderMin:0,sliderMax:100,isDiscrete:true};
    const timer = {...coords,id:'timer',opcode:'sensing_timer',spriteName:null,y:60};
    async function save(name,monitors) {
        scene.monitors = monitors;
        zip.file('project.json',JSON.stringify(scene));
        const file = path.join(root,name+'.sb3');
        fs.writeFileSync(file,await zip.generateAsync({type:'nodebuffer'}));
        return file;
    }
    const base = await save('基准',[coords,timer]);
    const edited = await save('修改',[{...coords,visible:false},{...timer,x:77}]);
    assert.ok((await project('compare-media',base,edited,'--initial')).ok);
    const changed = await project('compare-media',base,edited,'--ordered');
    assert.deepEqual(changed.differences.map(d=>d.path),[['monitor',1,'visible'],['monitor',2,'x']]);
    const stale = await save('缓存',[{...coords,value:42},{...timer,value:133}]);
    assert.ok((await project('compare-media',base,stale,'--structure')).ok);
    const work = path.join(root,'拆包'), dest = path.join(root,'重建');
    await project('unpack',base,work,'--split');
    const result = await project('build',work,dest,'--strict-sources','--against',base);
    assert.equal(result.ok,true);
    const missing = path.join(root,'丢失');
    await assert.rejects(project('build',src,missing,'--against',base),error=>
        error.code==='E_DELIVERY' && error.report.differences.some(d=>d.path[0]==='monitor' && d.missing==='candidate'));
    assert.equal(fs.existsSync(missing),false);
});

test('回放首差异：区分单包失败、两包实际值不同和断言之前的状态分歧',()=>{
    const failure = {tick:8,target:'@stage',field:'var:分数',actual:'',expected:0,missing:false};
    const report = {failures:[],comparison:{failures:[failure],differences:[]}};
    const first = ()=>firstReplayIssue(report,'a.sb3','b.snapx');
    assert.deepEqual(first(),{kind:'assertion',packages:['b.snapx'],...failure});
    report.failures.push({...failure,actual:'0'});
    assert.deepEqual(first().packages,['a.sb3']);
    report.comparison.differences.push({tick:0,path:['stage','volume'],expected:100,actual:0});
    assert.equal(first().kind,'difference');
    assert.equal(first().tick,0);
});

for (const name of ['cargo-blind','freight-audit','battery']) {
    test('示例工程命名回放：'+name,async t=>{
        const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-example-suite-'));
        t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
        const src = path.resolve('..','examples',name);
        const file = path.join(src,'acceptance.json');
        const scenarios = JSON.parse(fs.readFileSync(file));
        assert.ok(scenarios.length>=2);
        const result = await project('build',src,path.join(root,'交付'),'--strict-sources','--suite',file);
        const checks = result.checks.filter(c=>c.check==='replay-sb3-snapx');
        assert.deepEqual(checks.map(c=>c.scenarioName),scenarios.map(s=>s.name));
        assert.ok(checks.every(c=>c.ticks.length>0));
        if (name === 'battery') {
            const report = await project('run',path.join(root,'交付','蓄电调度.snapx'),'--profile-scripts','--ticks','30','--key','space','--ticks','30');
            assert.equal(report.ok,true);
            const scripts = report.snapshots.flatMap(snapshot=>snapshot.profile.scripts);
            const flags = scripts.filter(script=>script.opcode==='event_whenflagclicked');
            assert.equal(flags.length,2);
            const reset = flags.find(script=>script.generated==='scope-reset');
            assert.ok(reset && !reset.source);
            assert.deepEqual(flags.find(script=>!script.generated)?.source,{file:'调度.snapx',line:13});
            for (const [opcode,line] of [['event_whenkeypressed',18],['event_whenbroadcastreceived',26]]) {
                const events = scripts.filter(script=>script.opcode===opcode);
                assert.ok(events.length);
                for (const event of events) {
                    assert.equal(event.target,'电量 指针');
                    assert.deepEqual(event.source,{file:'调度.snapx',line});
                }
            }
        }
    });
}

test('列表首差异按一开始的下标定位，空白、数字、文本及缺项互不替代',()=>{
    const issue = (expected,actual)=>firstReplayIssue({failures:[{tick:1,target:'@stage',field:'list:明细',
        expected,actual,missing:actual===undefined}]},'a.sb3','b.snapx');
    assert.deepEqual(issue([1,''],[1,0]).item,{index:2,expectedLength:2,actualLength:2,expected:'',actual:0});
    assert.deepEqual(issue([0],['0']).item,{index:1,expectedLength:1,actualLength:1,expected:0,actual:'0'});
    assert.deepEqual(issue([''],[]).item,{index:1,expectedLength:1,actualLength:0,expected:'',missing:'actual'});
    assert.deepEqual(issue([],[0]).item,{index:1,expectedLength:0,actualLength:1,actual:0,missing:'expected'});
    assert.equal(issue([],undefined).item,undefined);
    const long = Array(10000).fill('');
    assert.equal(issue([...long,1],[...long,2]).item.index,10001);
});

test('运单回放失败同时报告列表项与两个包，未发布输出',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-list-issue-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.resolve('..','examples','freight-audit');
    await assert.rejects(project('build',src,path.join(root,'交付'),'--strict-sources','--replay',
        '--ticks','20','--key','space','--ticks','20','--expect','{"@stage":{"list:明细":[6,17,9]}}'),error=>{
        assert.equal(error.code,'E_REPLAY');
        assert.deepEqual(error.firstIssue.item,{index:2,expectedLength:3,actualLength:3,expected:17,actual:10});
        assert.deepEqual(error.firstIssue.packages,['运单核算.sb3','运单核算.snapx']);
        assert.match(error.message,/第 2 项，预期 17，实际 10/);
        assert.deepEqual(error.firstIssue.actual,[6,10,9]);
        return true;
    });
    assert.deepEqual(fs.readdirSync(root),[]);
});

test('记录字段断言：错价和越界不能被相同的双包结果掩盖',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-record-check-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.resolve('..','examples','freight-audit');
    await assert.rejects(project('build',src,path.join(root,'交付'),'--replay','--ticks','20',
        '--key','space','--ticks','20','--expect',JSON.stringify({'@stage':{'record:清单[2].单价':4,'record:清单[4].数量':0}})),e=>{
        assert.equal(e.firstIssue.field,'record:清单[2].单价');
        assert.equal(e.firstIssue.actual,2);
        assert.equal(e.report.failures[1].missing,true);
        assert.equal(e.report.comparison.failures[1].missing,true);
        return true;
    });
    assert.deepEqual(fs.readdirSync(root),[]);
});

test('直接运行记录：目录、源码包与配对 SB3 读取实际字段，单独原生包不猜布局',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-direct-record-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.resolve('..','examples','freight-audit'), out = path.join(root,'交付');
    await project('build',src,out,'--strict-sources');
    const sb3 = path.join(out,'运单核算.sb3'), archive = path.join(out,'运单核算.snapx');
    const args = ['--ticks','20','--key','space','--ticks','20','--expect',
        JSON.stringify({'@stage':{'record:清单[2].数量':5,'record:清单[2].单价':2}})];
    for (const route of [[src],[archive],[archive,'--compare',sb3],[sb3,'--compare',archive]]) {
        const result = await project('run',...route,...args);
        assert.equal(result.ok,true,result.error || JSON.stringify(result.failures));
    }
    const bare = await project('run',sb3,...args);
    assert.equal(bare.ok,false);
    assert.match(bare.error,/记录布局/);
});

test('两份源码独立解析同名记录字段顺序',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-layout-pair-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const dirs = [path.join(root,'甲'),path.join(root,'乙')];
    for (const [i,dir] of dirs.entries()) {
        await project('init',dir);
        const file = path.join(dir,'舞台.snapx');
        const fields = i ? '北, 东' : '东, 北';
        fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('舞台 {','舞台 {\n    结构 点('+fields+')\n    记录 起点位置: 点 = [7, 9]'));
    }
    const result = await project('run',dirs[0],'--compare',dirs[1],'--ticks','3','--expect',
        JSON.stringify({'@stage':{'record:起点位置.东':7}}));
    assert.equal(result.ok,false);
    assert.deepEqual(result.failures,[]);
    assert.equal(result.comparison.failures[0].actual,9);
    const original = path.join(root,'原版'), dest = path.join(root,'交付');
    await project('build',dirs[0],original,'--verify');
    const base = path.join(original,'甲.snapx');
    const implicit = await project('run',base,'--compare',dirs[1],'--ticks','3');
    assert.equal(implicit.ok,false);
    assert.deepEqual(implicit.comparison.differences[0],{tick:0,path:['record','起点位置','fields'],
        expected:['东','北'],actual:['北','东']});
    await assert.rejects(project('build',dirs[1],dest,'--against',base),error=>
        error.code==='E_DELIVERY' && error.check==='record-layout' &&
        isLayoutError(error.report.differences[0]));
    function isLayoutError(diff) {
        assert.deepEqual(diff,implicit.comparison.differences[0]);
        return true;
    }
    assert.equal(fs.existsSync(dest),false);
    const args = ['--strict-sources','--against',base,'--replay','--ticks','3','--expect'];
    await assert.rejects(project('build',dirs[1],dest,...args,JSON.stringify({'@stage':{'record:起点位置.东':9}})),error=>{
        assert.equal(error.code,'E_REPLAY');
        assert.equal(error.check,'replay-original-sb3');
        assert.deepEqual(error.firstIssue.packages,['甲.snapx']);
        assert.equal(error.firstIssue.actual,7);
        assert.equal(error.firstIssue.expected,9);
        assert.deepEqual(error.report.comparison.failures,[]);
        return true;
    });
    assert.equal(fs.existsSync(dest),false);
    const retry = await project('build',dirs[0],dest,...args,JSON.stringify({'@stage':{'record:起点位置.东':7}}));
    assert.equal(retry.ok,true);
    assert.equal(retry.checks.at(-1).check,'replay-original-sb3');
});

test('普通构建拒绝无法按原目录还原的源码，修正路径后原地重试',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-source-layout-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const dir = path.join(root,'航站'), out = path.join(root,'输出');
    await project('init',dir);
    const manifest = path.join(dir,'project.json');
    const config = JSON.parse(fs.readFileSync(manifest));
    const original = fs.readFileSync(path.join(dir,'信标.snapx'));
    for (const name of ['assets/脚本/信标.snapx','.草稿/信标.snapx','角色/信标.snapx']) {
        fs.mkdirSync(path.dirname(path.join(dir,name)),{recursive:true});
        fs.writeFileSync(path.join(dir,name),original);
        config.sources[1]=name;
        fs.writeFileSync(manifest,JSON.stringify(config));
        if (name.startsWith('角色/')) break;
        await assert.rejects(project('build',dir,out),/源码|路径/);
        assert.equal(fs.existsSync(out),false);
    }
    await project('build',dir,out);
    const restored = path.join(root,'重开');
    await project('unpack',path.join(out,'航站.snapx'),restored,'--split');
    assert.deepEqual(fs.readFileSync(path.join(restored,'角色/信标.snapx')),original);
});

test('保真检查区分采样记录与实际字节，不能只信素材 ID', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-fidelity-check-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const file = path.join(root,'对照.sb3');
    const zip = new JSZip();
    const audio = {assetId:'same',name:'提示',dataFormat:'wav',rate:48000,sampleCount:480};
    async function sample(rate,bytes) {
        zip.file('project.json',JSON.stringify({targets:[{isStage:true,costumes:[],sounds:[{...audio,rate}]}]}));
        zip.file('same.wav',bytes);
        fs.writeFileSync(file,await zip.generateAsync({type:'nodebuffer'}));
        return inspect(file);
    }
    const original = await sample(48000,'a');
    const metadata = await sample(11025,'a');
    const replaced = await sample(48000,'b');
    const changed = path.join(root,'改动.sb3');
    fs.copyFileSync(file,changed);
    await sample(48000,'a');
    const result = await project('compare-media',file,changed);
    assert.equal(result.ok,false);
    assert.deepEqual(result.differences.map(d=>d.path),[['stage','sounds',1,'sha256']]);
    assert.equal((await project('compare-media',file,file)).ok,true);
    await assert.rejects(project('compare-media',file,changed,'--ticks'),/compare-media/);
    assert.throws(()=>verify(original,metadata,file),/sounds.*1.*rate.*48000 → 11025/);
    assert.throws(()=>verify(original,replaced,file),/sounds.*1.*sha256/);
});
