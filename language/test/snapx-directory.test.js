import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import VM from 'scratch-vm';
import JSZip from 'jszip';
import Storage from '@turbowarp/scratch-storage';
import {project} from '../snapx-project.mjs';
import {SnapXArchive} from '../src/lib/snapx/snapx-archive.js';
import {formatSnapXCode} from '../src/lib/snapx/snapx-formatter.js';

test('克隆按变量选择角色，切换对象和绿旗重开后分别运行正确脚本',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-clone-choice-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'两岸');
    await project('init',src);
    const file = path.join(src,'project.json'), config = JSON.parse(fs.readFileSync(file));
    config.targets.push({...config.targets[1],name:'灯塔'}, {...config.targets[1],name:'西岸'});
    fs.writeFileSync(file,JSON.stringify(config));
    fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    变量: "目标" = "灯塔"
    当 绿旗被点击 {
        起点 = 0
        目标 = "灯塔"
        克隆([目标])
        移到(40, 0)
    }
    当 按下键("space") {
        目标 = "西岸"
        克隆([目标])
    }
}
角色 灯塔 {
    当 作为克隆体启动 {
        起点 += 1
        删除此克隆体()
    }
}
角色 西岸 {
    当 作为克隆体启动 {
        起点 += 10
        删除此克隆体()
    }
}`);
    const result = await project('build',src,path.join(root,'交付'),'--replay','--ticks','10',
        '--expect','{"@stage":{"var:起点":1}}','--key','space','--ticks','10',
        '--expect','{"@stage":{"var:起点":11}}','--flag','--ticks','10','--expect','{"@stage":{"var:起点":1}}');
    assert.equal(result.ok,true);
});

test('动态面向先朝东再向西移动，旧角度变量仍按角度执行',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-facing-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'两岸');
    await project('init',src);
    const file = path.join(src,'project.json'), config = JSON.parse(fs.readFileSync(file));
    config.targets.push({...config.targets[1],name:'灯塔',x:100,y:0},
        {...config.targets[1],name:'西岸',x:-100,y:0});
    fs.writeFileSync(file,JSON.stringify(config));
    fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    变量: "目标" = "灯塔"
    变量: "角度" = 35
    当 绿旗被点击 {
        目标 = "灯塔"
        移到(0, 0)
        面向角色([目标])
        起点 = 方向()
        目标 = "西岸"
        面向角色([目标])
        移动(40)
    }
    当 按下键("space") {
        面向([角度])
    }
}
角色 灯塔 {
}
角色 西岸 {
}`);
    const result = await project('build',src,path.join(root,'交付'),'--replay','--ticks','10',
        '--expect','{"@stage":{"var:起点":90},"信标":{"direction":-90,"x":-40}}',
        '--key','space','--ticks','5','--expect','{"信标":{"direction":35}}',
        '--flag','--ticks','10','--expect','{"@stage":{"var:起点":90},"信标":{"direction":-90,"x":-40}}');
    assert.equal(result.ok,true);
});

test('移动和滑行分别读取执行时的目标，固定角色名仍按菜单解析',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-destination-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'两岸');
    await project('init',src);
    const file = path.join(src,'project.json'), config = JSON.parse(fs.readFileSync(file));
    config.targets.push({...config.targets[1],name:'东岸',x:100,y:10},
        {...config.targets[1],name:'西岸',x:-80,y:20});
    fs.writeFileSync(file,JSON.stringify(config));
    fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    变量: "目标" = "东岸"
    当 绿旗被点击 {
        移到([目标])
        起点 = x坐标()
        目标 = "西岸"
        滑行到([目标], 0)
    }
    当 按下键("space") {
        移到("东岸")
    }
}
角色 东岸 {
}
角色 西岸 {
}`);
    const result = await project('build',src,path.join(root,'交付'),'--replay','--ticks','10',
        '--expect','{"@stage":{"var:起点":100},"信标":{"x":-80,"y":20}}',
        '--key','space','--ticks','5','--expect','{"信标":{"x":100,"y":10}}');
    assert.equal(result.ok,true);
});

test('侦测目标变量保留原生输入和菜单，距离和属性读取实际角色',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-sensors-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'双灯'), out = path.join(root,'发布');
    await project('init',src);
    const file = path.join(src,'project.json'), config = JSON.parse(fs.readFileSync(file));
    config.targets.push({...config.targets[1],name:'灯塔',x:100,y:0});
    fs.writeFileSync(file,JSON.stringify(config));
    fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    变量: "目标" = "灯塔"
    当 绿旗被点击 {
        移到(0, 0)
        起点 = 到([目标])
        移到(属性("x position", [目标]), 0)
        如果 (碰到([目标])) {
            移到(20, 40)
        }
    }
}
角色 灯塔 {
}`);
    await project('build',src,out,'--verify');
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(out,'双灯.sb3')));
    const blocks = JSON.parse(await zip.file('project.json').async('string')).targets[1].blocks;
    for (const key of ['OBJECT','DISTANCETOMENU','TOUCHINGOBJECTMENU']) {
        const input = Object.values(blocks).find(b=>b.inputs?.[key]).inputs[key];
        assert.equal(input[0],3);
        assert.deepEqual(input[1].slice(0,2),[12,'目标']);
        assert.equal(blocks[input[2]].shadow,true);
    }
});

test('消息和条件中的定义不注册过程，接收脚本和判断均执行',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-header-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'广播');
    await project('init',src);
    fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    当 绿旗被点击 {
        广播并等待("定义 起点")
        如果 ("定义 起点" = "定义 起点") {
            移到(起点, 20)
        }
    }
    当 收到消息("定义 起点") {
        起点 = 88
    }
}`);
    const result = await project('build',src,path.join(root,'发布'),'--replay','--ticks','15',
        '--expect','{"@stage":{"var:起点":88},"信标":{"x":88,"y":20}}');
    assert.equal(result.ok,true);
});

test('循环次数中的无限和直到不改变控制流，循环后的移动必须执行',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-repeat-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'计次');
    await project('init',src);
    fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    变量: "无限次数" = 2
    变量: "直到结束" = 3
    当 绿旗被点击 {
        移到(0, 0)
        重复([无限次数]) {
            起点 += 1
        }
        重复([直到结束]) {
            起点 += 1
        }
        移到(起点, 0)
    }
}
`);
    const result = await project('build',src,path.join(root,'发布'),'--replay','--ticks','15',
        '--expect','{"@stage":{"var:起点":41},"信标":{"x":41}}');
    assert.equal(result.ok,true);
});

test('遍历上限只读，计数器名中的到不截断原生循环',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-each-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'计次');
    await project('init',src);
    for (const [i,header] of ['遍历("到站", [起点])','对于 [到站] 从 1 到 ([起点])'].entries()) {
        fs.writeFileSync(path.join(src,'信标.snapx'),[
            '角色 信标 {','    变量: "到站" = 0','    当 绿旗被点击 {',
            '        '+header+' {','            移到(到站, 0)','        }','    }','}'
        ].join('\n'));
        const result = await project('build',src,path.join(root,'交付'+i),'--replay','--ticks','45',
            '--expect','{"@stage":{"var:起点":36},"信标":{"var:到站":36,"x":36}}');
        assert.equal(result.ok,true);
    }
});

test('计时器跨过动态阈值时执行完整括号表达式，两种格式均触发',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-timer-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'计时'), out = path.join(root,'发布');
    await project('init',src);
    fs.writeFileSync(path.join(src,'信标.snapx'),`角色 信标 {
    当 绿旗被点击 {
        移到(0, 0)
    }
    当 按下键("space") {
        起点 = 0
    }
    当 (TIMER > (起点 + 1) * 2 - 3) {
        移到(100, 20)
    }
}
`);
    await project('build',src,out,'--verify');
    for (const ext of ['sb3','snapx']) {
        const result = await project('run',path.join(out,'计时.'+ext),'--ticks','5','--expect','{"信标":{"x":0}}',
            '--key','space','--ticks','5','--expect','{"信标":{"x":100,"y":20}}');
        assert.equal(result.ok,true,JSON.stringify(result.failures));
    }
});

test('晨光：带括号的背景名在两种存档中结构一致，往返和重开后位置与背景一致', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-dawn-play-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.resolve('..','examples','dawn');
    const result = await project('build',src,path.join(root,'交付'),'--strict-sources','--verify',
        '--suite',path.join(src,'acceptance.json'));
    assert.equal(result.ok,true);
});

test('改名后动态背景仍取旧名：报告定位实际调用且回放能阻止错误交付',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-dynamic-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'晨光'), out = path.join(root,'out');
    fs.cpSync(fileURLToPath(new URL('../../examples/dawn/',import.meta.url)),src,{recursive:true});
    const boat = path.join(src,'信舟.snapx');
    const text = fs.readFileSync(boat,'utf8').replace('角色 信舟 {','角色 信舟 {\n    变量: "目的地" = "清晨(东)"')
        .replace('换成背景("清晨(东)")','换成背景([目的地])');
    fs.writeFileSync(boat,text);
    fs.writeFileSync(path.join(src,'改名.json'),JSON.stringify([{target:'@stage',kind:'costumes',name:'清晨(东)',rename:'朝阳'}]));
    const suite = path.join(src,'检查.json');
    fs.writeFileSync(suite,fs.readFileSync(path.join(src,'acceptance.json'),'utf8').replaceAll('清晨(东)','朝阳'));
    const build = (folder,...args)=>project('build',src,folder,'--replace-media','改名.json',...args);
    const report = await build(out);
    const run = await project('run',path.join(out,'晨光.sb3'),'--ticks','10','--key','space','--ticks','10','--expect',JSON.stringify({'@stage':{costume:'朝阳'}}));
    assert.equal(run.failures[0].actual,'夜航(西)');
    assert.equal(report.mediaWarnings.length,1);
    assert.equal(report.mediaWarnings[0].sourceLine,text.split('\n').findIndex(s=>s.includes('[目的地]'))+1);
    assert.equal(report.mediaWarnings[0].sourceFile,'信舟.snapx');
    assert.equal(report.mediaWarnings[0].target,'信舟');
    const checked = path.join(root,'checked');
    await assert.rejects(build(checked,'--suite',suite),e=>{
        assert.equal(e.code,'E_REPLAY');
        assert.deepEqual(e.mediaWarnings,report.mediaWarnings);
        return true;
    });
    assert.equal(fs.existsSync(checked),false);
    fs.writeFileSync(boat,text.replace('= "清晨(东)"','= "朝阳"'));
    assert.ok((await build(checked,'--suite',suite)).ok);
});

test('批量改名跨文件更新背景事件，保留同名文本和其他角色，双包运行并可再拆',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-rename-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'晨光'), out = path.join(root,'out'), edit = path.join(root,'edit');
    fs.cpSync(fileURLToPath(new URL('../../examples/dawn/',import.meta.url)),src,{recursive:true});
    const manifest = path.join(src,'project.json'), config = JSON.parse(fs.readFileSync(manifest));
    config.targets.push({...config.targets[1],name:'另一艘'});
    config.sources.push('另一艘.snapx');
    fs.writeFileSync(manifest,JSON.stringify(config));
    const other = '角色 另一艘 {\n    当 背景换成("夜航(西)") {\n        换成造型("帆")\n    }\n}\n';
    fs.writeFileSync(path.join(src,'另一艘.snapx'),other);
    const boat = path.join(src,'信舟.snapx');
    const original = fs.readFileSync(boat,'utf8').replace('航次 = 0','航次 = 0\n        换成造型("帆")\n        说("帆") // 帆');
    fs.writeFileSync(boat,original);
    const plan = path.join(src,'改名.json');
    const build = ()=>project('build',src,out,'--replace-media','改名.json','--suite',path.join(src,'检查.json'));
    fs.writeFileSync(path.join(src,'检查.json'),fs.readFileSync(path.join(src,'acceptance.json'),'utf8').replaceAll('夜航(西)','西岸月夜'));
    const stage = {target:'@stage',kind:'costumes',name:'夜航(西)',rename:'西岸月夜'};
    fs.writeFileSync(plan,JSON.stringify([{...stage,rename:'清晨(东)'}]));
    await assert.rejects(build(),/重名/);
    assert.equal(fs.existsSync(out),false);
    fs.writeFileSync(plan,JSON.stringify([stage,{target:'信舟',kind:'costumes',name:'帆',rename:'白帆'}]));
    assert.ok((await build()).ok);
    assert.equal(fs.readFileSync(boat,'utf8'),original);
    await project('unpack',path.join(out,'晨光.snapx'),edit,'--split');
    assert.equal(fs.readFileSync(path.join(edit,'信舟.snapx'),'utf8'),original.replaceAll('夜航(西)','西岸月夜').replace('换成造型("帆")','换成造型("白帆")'));
    assert.equal(fs.readFileSync(path.join(edit,'另一艘.snapx'),'utf8'),other.replace('夜航(西)','西岸月夜'));
    assert.ok((await project('build',edit,path.join(root,'again'),'--verify')).ok);
});

test('只改清单、交换声明或多写声音不能静默改变两份交付包',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-media-names-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯塔'), base = path.join(root,'base'), dir = path.join(root,'edit'), out = path.join(root,'out');
    await project('init',src);
    const manifest = path.join(src,'project.json'), config = JSON.parse(fs.readFileSync(manifest));
    const costumes = config.targets[1].costumes;
    costumes.push({...costumes[0],name:'暗光'});
    fs.writeFileSync(manifest,JSON.stringify(config));
    await project('build',src,base);
    await project('unpack',path.join(base,'灯塔.sb3'),dir,'--split');
    const file = path.join(dir,'project.json'), unpacked = JSON.parse(fs.readFileSync(file));
    const script = path.join(dir,unpacked.sources[1]), original = fs.readFileSync(script,'utf8');
    unpacked.scene.targets[1].costumes[0].name = '新星';
    fs.writeFileSync(file,JSON.stringify(unpacked));
    const result = await project('run',dir,'--ticks','2');
    assert.equal(result.code,'E_MEDIA_DECLARATION');
    assert.equal(result.report[0].field,'scene.targets[1].costumes[0].name');
    fs.writeFileSync(script,original.replace('星光','暗光').replace('造型: "暗光"\n    造型: "暗光"','造型: "暗光"\n    造型: "新星"\n    声音: "铃"'));
    await assert.rejects(project('build',dir,out,'--verify'),e=>e.code==='E_MEDIA_DECLARATION' && e.report.length===3);
    assert.equal(fs.existsSync(out),false);
    fs.writeFileSync(script,original.replace('星光','新星'));
    assert.ok((await project('build',dir,out,'--verify')).ok);
    for (const ext of ['sb3','snapx']) {
        const run = await project('run',path.join(out,'灯塔.'+ext),'--ticks','2');
        assert.deepEqual(run.media[1].costumes.map(c=>c.name),['新星','暗光']);
    }
});

test('拆包后新增错名或改素材名遗漏调用阻止发布，修好可重建',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-edited-media-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'信号'), base = path.join(root,'base');
    await project('init',src);
    const source = path.join(src,'信标.snapx');
    fs.writeFileSync(source,fs.readFileSync(source,'utf8').replace('移到(起点, 0)','换成造型("星光")'));
    await project('build',src,base);
    for (const ext of ['sb3','snapx']) {
        const dir = path.join(root,ext), out = dir+'-out';
        await project('unpack',path.join(base,'信号.'+ext),dir,'--split');
        const file = path.join(dir,'project.json'), config = JSON.parse(fs.readFileSync(file));
        const script = path.join(dir,config.sources.find(s=>s.includes('信标')));
        const original = fs.readFileSync(script,'utf8');
        fs.writeFileSync(script,original.replace('当 绿旗被点击 {','当 绿旗被点击 {\n        播放声音("鸟鸣")\n        换成背景("晨曦")'));
        await assert.rejects(project('build',dir,out,'--verify'),e=>{
            assert.equal(e.code,'E_MEDIA_REFERENCE');
            assert.deepEqual(e.report.map(i=>i.name).sort(),['晨曦','鸟鸣']);
            assert.ok(e.report.every(i=>i.sourceLine && i.sourceFile));
            return true;
        });
        assert.equal(fs.existsSync(out),false);
        fs.writeFileSync(script,original.replace('造型: "星光"','造型: "新星"'));
        config.scene.targets[1].costumes[0].name = '新星';
        fs.writeFileSync(file,JSON.stringify(config));
        assert.equal((await project('run',dir,'--ticks','2')).code,'E_MEDIA_REFERENCE');
        config.scene.targets[1].costumes[0].name = '星光';
        fs.writeFileSync(script,original);
        fs.writeFileSync(file,JSON.stringify(config));
        assert.ok((await project('build',dir,out,'--verify')).ok);
    }
});

test('背景事件必须匹配舞台名称，不能把编号或特殊菜单当作已有背景', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-hats-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯塔');
    await project('init',src);
    const names = ['1','next backdrop','港口 (北)'];
    fs.writeFileSync(path.join(src,'信标.snapx'),['角色 信标 {',
        ...names.map(name=>'    当 背景换成('+JSON.stringify(name)+') {\n        移到(20, 0)\n    }'),
        '}'].join('\n'));
    const failed = await project('run',src,'--ticks','3');
    assert.equal(failed.code,'E_MEDIA_REFERENCE');
    assert.deepEqual(failed.report.map(i=>[i.name,i.sourceFile,i.sourceLine]).sort(),
        names.map((name,index)=>[name,'信标.snapx',2+3*index]).sort());
});

test('括号名称：拒绝不存在的固定文本，补齐背景后两种产物均能切换', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-dawn-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'晨光'), out = path.join(root,'交付');
    await project('init',src);
    const file = path.join(src,'信标.snapx');
    const source = fs.readFileSync(file,'utf8').replace('移到(起点, 0)','换成背景("清晨(东)")');
    fs.writeFileSync(file,source.replace('换成背景','播放声音("鸟鸣(远)")\n        换成背景'));
    await assert.rejects(project('build',src,out,'--verify'),e=>{
        assert.equal(e.code,'E_MEDIA_REFERENCE');
        assert.deepEqual(e.report.map(i=>i.name).sort(),['清晨(东)','鸟鸣(远)'].sort());
        return true;
    });
    assert.equal(fs.existsSync(out),false);
    const manifest = path.join(src,'project.json'), config = JSON.parse(fs.readFileSync(manifest));
    const costumes = config.targets[0].costumes;
    costumes.push({...costumes[0],name:'清晨(东)'});
    fs.writeFileSync(manifest,JSON.stringify(config));
    fs.writeFileSync(file,source);
    await project('build',src,out,'--verify');
    for (const ext of ['sb3','snapx']) {
        const result = await project('run',path.join(out,'晨光.'+ext),'--ticks','3','--expect','{"@stage":{"costume":"清晨(东)"}}');
        assert.equal(result.ok,true,JSON.stringify(result.failures));
    }
});

test('同名素材错误按角色和文件定位，重复调用不猜行号',async t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-twin-lights-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'双灯');
    await project('init',src);
    const file = path.join(src,'project.json'), config = JSON.parse(fs.readFileSync(file));
    config.targets.push({...config.targets[1],name:'西灯'});
    config.sources.push('西灯.snapx');
    fs.writeFileSync(file,JSON.stringify(config));
    for (const [i,name] of ['信标','西灯'].entries()) {
        fs.writeFileSync(path.join(src,name+'.snapx'),'// 换成造型("星广")\n'.repeat(i+1)+
            '角色 '+name+' {\n    当 绿旗被点击 {\n        换成造型("星广")\n    }\n}');
    }
    const report = await project('run',src,'--ticks','1');
    assert.equal(report.code,'E_MEDIA_REFERENCE');
    assert.deepEqual(report.report.map(i=>[i.sourceFile,i.sourceLine]),[['信标.snapx',4],['西灯.snapx',5]]);
    const west = path.join(src,'西灯.snapx');
    fs.writeFileSync(west,fs.readFileSync(west,'utf8').replace('    }','        换成造型("星广")\n    }'));
    const again = await project('run',src,'--ticks','1');
    assert.equal(again.report.length,3);
    assert.ok(again.report.filter(i=>i.target==='西灯').every(i=>i.sourceLine===undefined));
    const repeated = again.report.find(i=>i.target==='西灯' && i.references);
    assert.deepEqual(repeated.references,[{sourceFile:'西灯.snapx',sourceLine:5},{sourceFile:'西灯.snapx',sourceLine:6}]);
});

test('错名菜单一次报告三类素材，修复后允许变量、编号与特殊菜单', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-menu-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'信号'), out = path.join(root,'交付');
    await project('init',src);
    const script = lines=>fs.writeFileSync(path.join(src,'信标.snapx'),
        '角色 信标 {\n    当 绿旗被点击 {\n        '+lines.join('\n        ')+'\n    }\n}\n');
    script(['换成造型("夜空")','换成背景并等待("星光")','播放声音等待播完("提示")']);
    await assert.rejects(project('build',src,out,'--verify'),e=>{
        assert.equal(e.code,'E_MEDIA_REFERENCE');
        assert.deepEqual(e.report.map(i=>i.category).sort(),['声音','背景','造型'].sort());
        assert.match(e.message,/找不到造型"夜空"，可用：星光/);
        return true;
    });
    const failed = await project('run',src,'--ticks','1');
    assert.equal(failed.code,'E_MEDIA_REFERENCE');
    assert.equal(failed.report.length,3);
    const good = path.join(root,'基准');
    await project('init',good);
    const compared = await project('run',good,'--compare',src,'--ticks','1');
    assert.equal(compared.input,src);
    assert.deepEqual(compared.report,failed.report);
    const suite = path.join(root,'验收.json');
    fs.writeFileSync(suite,JSON.stringify([{name:'绿旗定位信标',steps:[
        {ticks:3},{expect:{信标:{x:36,y:0,costume:'星光'}}}
    ]}]));
    await assert.rejects(project('run',src,'--ticks','1','--expect','{"信标":{}}'),/请指定要检查的字段：信标/);
    const checked = await project('run',good,'--compare',src,'--suite',suite);
    assert.equal(checked.input,src);
    assert.deepEqual(checked.report,failed.report);
    assert.equal(fs.existsSync(out),false);
    const commands = ['换成造型([起点])','换成造型(1)','换成背景("next backdrop")','换成背景("夜空")','换成造型("星光")'];
    script([...commands,'移到(37, 0)']);
    const mismatch = await project('run',good,'--compare',src,'--suite',suite);
    assert.equal(mismatch.ok,false);
    assert.equal(mismatch.report.comparison.failures[0].actual,37);
    script([...commands,'移到(起点, 0)']);
    const fixed = await project('run',good,'--compare',src,'--suite',suite);
    assert.equal(fixed.ok,true,JSON.stringify(fixed));
    assert.equal(fixed.checks[0].tick,3);
    assert.equal((await project('build',src,out,'--verify')).ok,true);
});

test('源工程拒绝把图片当作声音和越界初始造型，修复后双包保留选择', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-media-manifest-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯'), out = path.join(root,'交付');
    await project('init',src);
    const file = path.join(src,'project.json'), config = JSON.parse(fs.readFileSync(file));
    const sprite = config.targets[1], [star] = sprite.costumes;
    for (const [change,field] of [
        [{sounds:[{name:'提示',file:star.file}]},'sounds[0].file'],
        [{costumes:[{...star,file:'assets/铃.wav'}]},'costumes[0].file'],
        [{costumes:[star,{...star,rotationCenterX:3}]},'costumes[1].name'],
        [{currentCostume:9},'currentCostume'],[{currentCostume:'0'},'currentCostume']
    ]) {
        config.targets[1] = {...sprite,...change};
        fs.writeFileSync(file,JSON.stringify(config));
        await assert.rejects(project('build',src,out,'--verify'),e=>e.code==='E_MEDIA_MANIFEST' &&
            e.message.includes('targets[1].'+field));
        assert.equal(fs.existsSync(out),false);
    }
    config.targets[1] = {...sprite,currentCostume:1,costumes:[star,{...star,name:'灯光',rotationCenterX:3}]};
    fs.writeFileSync(file,JSON.stringify(config));
    await project('build',src,out,'--verify');
    for (const [ext,entry] of [['sb3','project.json'],['snapx','scene.json']]) {
        const zip = await JSZip.loadAsync(fs.readFileSync(path.join(out,'灯.'+ext)));
        const target = JSON.parse(await zip.file(entry).async('string')).targets[1];
        assert.equal(target.currentCostume,1);
        assert.equal(target.costumes[target.currentCostume].name,'灯光');
        assert.equal(target.costumes[1].rotationCenterX,3);
    }
});

test('PNG 像素数据单字节损坏时阻止构建和两种格式加载', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-png-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯');
    const out = path.join(root,'产物');
    await project('init',src);
    const configFile = path.join(src,'project.json');
    const config = JSON.parse(fs.readFileSync(configFile));
    config.targets[1].costumes[0].file = 'assets/star.png';
    fs.writeFileSync(configFile,JSON.stringify(config));
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    const damaged = Buffer.from(png);
    damaged[damaged.indexOf('IDAT')+5] ^= 1;
    const file = path.join(src,'assets/star.png');
    fs.writeFileSync(file,damaged);
    await assert.rejects(project('build',src,out),/star.png.*PNG/);
    assert.equal(fs.existsSync(out),false);
    fs.writeFileSync(file,png);
    await project('build',src,out);
    for (const ext of ['sb3','snapx']) {
        const zip = await JSZip.loadAsync(fs.readFileSync(path.join(out,'灯.'+ext)));
        const asset = Object.keys(zip.files).find(name=>name.endsWith('.png'));
        assert.deepEqual(await zip.file(asset).async('nodebuffer'),png);
        zip.file(asset,damaged);
        const bytes = await zip.generateAsync({type:'nodebuffer'});
        const broken = path.join(root,'坏图.'+ext);
        const unpacked = path.join(root,'拆包-'+ext);
        fs.writeFileSync(broken,bytes);
        await assert.rejects(project('unpack',broken,unpacked),/信标.*星光.*PNG/);
        assert.equal(fs.existsSync(unpacked),false);
        let called = false;
        await assert.rejects(SnapXArchive.loadSnapXIntoVm(bytes,{loadProject:()=>{called=true;}}),/星光.*PNG/);
        assert.equal(called,false);
    }
});

test('构建拒绝非空伪图片，补回原图后可在同一输出路径构建两种格式', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-image-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯');
    const out = path.join(root,'产物');
    await project('init',src);
    const configFile = path.join(src,'project.json');
    const config = JSON.parse(fs.readFileSync(configFile));
    const asset = config.targets[1].costumes[0];
    const original = asset.file;
    for (const ext of ['svg','png','jpg','jpeg']) {
        asset.file = 'assets/broken.' + ext;
        fs.writeFileSync(configFile,JSON.stringify(config));
        fs.writeFileSync(path.join(src,asset.file),'<html>not an image</html>');
        await assert.rejects(project('build',src,out),/broken.*图片内容/);
        assert.equal(fs.existsSync(out),false);
    }
    asset.file = original;
    fs.writeFileSync(configFile,JSON.stringify(config));
    await project('build',src,out);
    assert.ok(fs.existsSync(path.join(out,'灯.sb3')) && fs.existsSync(path.join(out,'灯.snapx')));
});

test('格式化不改写角色和过程名，双格式构建保留脚本与素材', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-names-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯');
    const out = path.join(root,'产物');
    await project('init',src);
    const configFile = path.join(src,'project.json');
    const config = JSON.parse(fs.readFileSync(configFile));
    const name = '光与影-A+B';
    config.targets[1].name = name;
    fs.writeFileSync(configFile,JSON.stringify(config));
    const source = path.join(src,'信标.snapx');
    const code = formatSnapXCode(fs.readFileSync(source,'utf8').replace('角色 信标','角色 ' + name));
    assert.ok(code.includes('角色 ' + name + ' {'),code);
    assert.equal(formatSnapXCode('调用 A+B(1,2)').trim(),'调用 A+B(1, 2)');
    assert.equal(formatSnapXCode('定义 A+B(x,y) {').trim(),'定义 A+B(x, y) {');
    fs.writeFileSync(source,code);
    await project('build',src,out);
    for (const ext of ['sb3','snapx']) {
        const vm = new VM();
        try {
            vm.attachStorage(new Storage());
            await SnapXArchive.loadSnapXIntoVm(fs.readFileSync(path.join(out,'灯.' + ext)),vm);
            const sprite = vm.runtime.targets.find(target=>target.getName()===name);
            assert.equal(sprite.sprite.costumes[0].name,'星光');
            assert.ok(Object.values(sprite.blocks._blocks).some(b=>b.opcode==='motion_gotoxy'));
        } finally { vm.quit(); }
    }
});

test('场景结构损坏时不替换当前作品、不发布拆包目录', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-scene-'));
    t.after(() => fs.rmSync(root, {recursive:true, force:true}));
    const input = path.join(root,'坏包.snapx');
    const output = path.join(root,'拆包');
    const zip = new JSZip();
    zip.file('code.snapx','舞台 {\n}');
    zip.file('manifest.json',JSON.stringify({blockSnapshot:true}));
    const stage = {isStage:true,name:'Stage',costumes:[{}],sounds:[],blocks:{}};
    const sprite = {...stage,isStage:false,name:'灯'};
    let loads = 0;
    const vm = {loadProject:()=>{ loads++; }};
    for (const targets of [[],[sprite],[stage,stage],[stage,{...sprite,costumes:[]}],
        [stage,{...sprite,blocks:{bad:null}}]]) {
        zip.file('scene.json',JSON.stringify({targets}));
        const bytes = await zip.generateAsync({type:'nodebuffer'});
        fs.writeFileSync(input,bytes);
        await assert.rejects(SnapXArchive.loadSnapXIntoVm(bytes,vm),/scene\.json：targets/);
        await assert.rejects(project('unpack',input,output),/scene\.json：targets/);
        assert.equal(fs.existsSync(output),false);
        assert.equal(loads,0);
    }
});

test('原生角色小数属性和方向零进入源码，改值后重建两种格式', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-precision-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const file = name=>path.join(root,name);
    await project('init',file('灯'));
    await project('build',file('灯'),file('输出'));
    const zip = await JSZip.loadAsync(fs.readFileSync(file('输出/灯.sb3')));
    const scene = JSON.parse(await zip.file('project.json').async('string'));
    Object.assign(scene.targets[1],{x:44.5,y:-12.25,size:87.5,direction:0});
    zip.file('project.json',JSON.stringify(scene));
    fs.writeFileSync(file('精度.sb3'),await zip.generateAsync({type:'nodebuffer'}));
    await project('unpack',file('精度.sb3'),file('拆包'));
    const src = file('拆包/main.snapx');
    const code = fs.readFileSync(src,'utf8');
    for (const value of ['坐标: (44.5, -12.25)','大小: 87.5','方向: 0']) assert.ok(code.includes(value),code);
    fs.writeFileSync(src,code.replace('44.5, -12.25','-22.75, 3.125').replace('87.5','92.25').replace('方向: 0','方向: -45.5'));
    await project('build',file('拆包'),file('重建'));
    for (const [ext,entry] of [['sb3','project.json'],['snapx','scene.json']]) {
        const result = await JSZip.loadAsync(fs.readFileSync(file(`重建/精度.${ext}`)));
        const {x,y,size,direction} = JSON.parse(await result.file(entry).async('string')).targets[1];
        assert.deepEqual([x,y,size,direction],[-22.75,3.125,92.25,-45.5]);
    }
});

test('同时存在旧 project.json 与新源码时，拆包和网页均读取 SnapX 工程', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-dual-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯');
    const out = path.join(root,'产物');
    await project('init',src);
    await project('build',src,out);
    const read = ext => JSZip.loadAsync(fs.readFileSync(path.join(out,'灯.'+ext)));
    const native = await read('sb3');
    const archive = await read('snapx');
    for (const entry of Object.values(native.files)) {
        if (!entry.dir) archive.file(entry.name,await entry.async('nodebuffer'));
    }
    const text = (await archive.file('code.snapx').async('string')).replace('移到(起点, 0)','移到(119, 17)');
    assert.match(text,/119/);
    archive.file('code.snapx',text);
    const file = path.join(root,'双份.snapx');
    const bytes = await archive.generateAsync({type:'nodebuffer'});
    fs.writeFileSync(file,bytes);
    const dir = path.join(root,'拆包');
    await project('unpack',file,dir);
    assert.equal(fs.readFileSync(path.join(dir,'main.snapx'),'utf8'),text);
    const release = path.join(root,'重建');
    await project('build',dir,release);
    for (const ext of ['原包','snapx','sb3']) {
        const vm = new VM();
        try {
            vm.attachStorage(new Storage());
            const data = ext==='原包' ? bytes : fs.readFileSync(path.join(release,'双份.'+ext));
            if (ext==='sb3') await vm.loadProject(data);
            else await SnapXArchive.loadSnapXIntoVm(data,vm);
            vm.greenFlag();
            for (let n=0;n<20 && vm.runtime.threads.length;n++) vm.runtime._step();
            const sprite = vm.runtime.targets.find(t=>t.getName()==='信标');
            assert.deepEqual([sprite.x,sprite.y],[119,17],ext);
        } finally { vm.quit(); }
    }
    archive.remove('scene.json');
    fs.writeFileSync(file,await archive.generateAsync({type:'nodebuffer'}));
    const missing = path.join(root,'不应生成');
    await assert.rejects(project('unpack',file,missing),/scene\.json/);
    assert.equal(fs.existsSync(missing),false);
});

test('快照缺少场景时拒绝导入，不把残缺工程脚本应用到当前作品', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-missing-scene-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯');
    const out = path.join(root,'成品');
    await project('init',src);
    await project('build',src,out);
    const good = fs.readFileSync(path.join(out,'灯.snapx'));
    const zip = await JSZip.loadAsync(good);
    zip.remove('scene.json');
    zip.file('code.snapx',(await zip.file('code.snapx').async('string')).replace('移到(起点','移到(119'));
    const broken = await zip.generateAsync({type:'nodebuffer'});
    const vm = new VM();
    try {
        vm.attachStorage(new Storage());
        await SnapXArchive.loadSnapXIntoVm(good,vm);
        const stage = vm.runtime.getTargetForStage();
        const before = vm.toJSON();
        await assert.rejects(SnapXArchive.loadSnapXIntoVm(broken,vm),/scene\.json/);
        assert.equal(vm.runtime.getTargetForStage(),stage);
        assert.equal(vm.toJSON(),before);
        await assert.rejects(SnapXArchive.loadSnapX(broken),/scene\.json/);
        const file = path.join(root,'坏包.snapx');
        const dest = path.join(root,'拆包');
        fs.writeFileSync(file,broken);
        await assert.rejects(project('unpack',file,dest),/scene\.json/);
        assert.equal(fs.existsSync(dest),false);
        zip.remove('manifest.json');
        await SnapXArchive.loadSnapXIntoVm(await zip.generateAsync({type:'nodebuffer'}),vm);
        vm.greenFlag();
        for (let n=0;n<20 && vm.runtime.threads.length;n++) vm.runtime._step();
        assert.equal(vm.runtime.targets.find(t=>t.getName()==='信标').x,119);
    } finally { vm.quit(); }
});

test('损坏清单不替换舞台或输出目录，缺清单的旧包仍能加载', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-manifest-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯');
    const out = path.join(root,'成品');
    await project('init',src);
    await project('build',src,out);
    const good = fs.readFileSync(path.join(out,'灯.snapx'));
    const zip = await JSZip.loadAsync(good);
    const file = path.join(root,'导入.snapx');
    const dest = path.join(root,'拆包');
    const vm = new VM();
    try {
        vm.attachStorage(new Storage());
        await SnapXArchive.loadSnapXIntoVm(good,vm);
        const stage = vm.runtime.getTargetForStage();
        const before = vm.toJSON();
        const invalidSource = await JSZip.loadAsync(good);
        const source = await invalidSource.file('code.snapx').async('string');
        invalidSource.file('code.snapx',source.replace('移到(起点','移到($未声明上限'));
        const invalidBytes = await invalidSource.generateAsync({type:'nodebuffer'});
        await assert.rejects(SnapXArchive.loadSnapXIntoVm(invalidBytes,vm),/未声明常量/);
        assert.ok(vm.runtime.getTargetForStage() === stage,'源码编译失败却替换了舞台');
        assert.equal(vm.toJSON(),before);
        for (const manifest of ['{','null','[]','{"blockSnapshot":"false"}','{"blockSnapshot":0}']) {
            zip.file('manifest.json',manifest);
            const bytes = await zip.generateAsync({type:'nodebuffer'});
            fs.writeFileSync(file,bytes);
            await assert.rejects(SnapXArchive.loadSnapX(bytes),/manifest\.json/);
            await assert.rejects(SnapXArchive.loadSnapXIntoVm(bytes,vm),/manifest\.json/);
            assert.equal(vm.runtime.getTargetForStage(),stage);
            assert.equal(vm.toJSON(),before);
            await assert.rejects(project('unpack',file,dest),/manifest\.json/);
            assert.equal(fs.existsSync(dest),false);
        }
        zip.remove('manifest.json');
        const legacy = await zip.generateAsync({type:'nodebuffer'});
        fs.writeFileSync(file,legacy);
        await project('unpack',file,dest);
        assert.equal(fs.readFileSync(path.join(dest,'main.snapx'),'utf8'),await zip.file('code.snapx').async('string'));
        await SnapXArchive.loadSnapXIntoVm(legacy,vm);
        vm.greenFlag();
        for (let n=0;n<20 && vm.runtime.threads.length;n++) vm.runtime._step();
        assert.equal(vm.runtime.targets.find(t=>t.getName()==='信标').x,36);
    } finally { vm.quit(); }
});

for (const [ext, entry] of [['sb3','project.json'],['snapx','scene.json']]) {
    test(`场景编码 ${ext}：拒绝损坏的中文名，合法字符可拆包重建`, async t => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-scene-'));
        t.after(() => fs.rmSync(root,{recursive:true,force:true}));
        const dir = name => path.join(root,name);
        await project('init',dir('灯'));
        await project('build',dir('灯'),dir('成品'));
        const zip = await JSZip.loadAsync(fs.readFileSync(dir(`成品/灯.${ext}`)));
        const scene = JSON.parse(await zip.file(entry).async('string'));
        const name = '灯塔�🌊';
        scene.targets[0].costumes[0].name = name;
        const text = JSON.stringify(scene);
        const bytes = Buffer.from(text);
        assert.ok(bytes.indexOf(name)>=0);
        bytes[bytes.indexOf(name)] = 0xff;
        assert.doesNotThrow(()=>JSON.parse(bytes.toString('utf8')));
        zip.file(entry,bytes);
        const file = dir(`作品.${ext}`);
        const bad = await zip.generateAsync({type:'nodebuffer'});
        fs.writeFileSync(file,bad);
        await assert.rejects(project('unpack',file,dir('拆包')),e=>e.message.includes(entry) && e.message.includes('UTF-8'));
        assert.equal(fs.existsSync(dir('拆包')),false);
        assert.deepEqual(fs.readFileSync(file),bad);
        zip.file(entry,text);
        fs.writeFileSync(file,await zip.generateAsync({type:'nodebuffer'}));
        await project('unpack',file,dir('拆包'));
        await project('build',dir('拆包'),dir('重建'));
        for (const suffix of ['sb3','snapx']) {
            const rebuilt = await JSZip.loadAsync(fs.readFileSync(dir(`重建/作品.${suffix}`)));
            const data = JSON.parse(await rebuilt.file(suffix==='sb3'?'project.json':'scene.json').async('string'));
            assert.equal(data.targets[0].costumes[0].name,name);
        }
    });
}

test('无效 UTF-8 不得被替换后发布，合法替换字符仍可往返', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-encoding-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'灯');
    const out = path.join(root,'输出');
    await project('init',src);
    const file = path.join(src,'信标.snapx');
    const original = fs.readFileSync(file);
    const broken = Buffer.concat([original,Buffer.from('\n// '),Buffer.from([0xe4,0xb8])]);
    fs.writeFileSync(file,broken);
    await assert.rejects(project('build',src,out),/信标\.snapx.*UTF-8/);
    assert.equal(fs.existsSync(out),false);
    assert.deepEqual(fs.readFileSync(file),broken);
    const valid = Buffer.concat([original,Buffer.from('\n// � 中文')]);
    fs.writeFileSync(file,valid);
    await project('build',src,out);
    const good = path.join(out,'灯.snapx');
    const zip = await JSZip.loadAsync(fs.readFileSync(good));
    const bad = path.join(root,'损坏.snapx');
    zip.file('code.snapx',broken);
    fs.writeFileSync(bad,await zip.generateAsync({type:'nodebuffer'}));
    const restored = path.join(root,'恢复');
    for (const options of [[],['--split']]) {
        await assert.rejects(project('unpack',bad,restored,...options),/code\.snapx.*UTF-8/);
        assert.equal(fs.existsSync(restored),false);
    }
    await project('unpack',good,restored,'--split');
    assert.deepEqual(fs.readFileSync(path.join(restored,'信标.snapx')),valid);
    const vm = new VM();
    try {
        vm.attachStorage(new Storage());
        const goodBytes = fs.readFileSync(good);
        await SnapXArchive.loadSnapXIntoVm(goodBytes,vm);
        const stage = vm.runtime.getTargetForStage();
        const before = vm.toJSON();
        await assert.rejects(SnapXArchive.loadSnapX(fs.readFileSync(bad)),/code\.snapx.*UTF-8/);
        await assert.rejects(SnapXArchive.loadSnapXIntoVm(broken,vm),/UTF-8/);
        for (const name of ['code.snapx','manifest.json','scene.json']) {
            const damaged = await JSZip.loadAsync(goodBytes);
            damaged.file(name,broken);
            const bytes = await damaged.generateAsync({type:'nodebuffer'});
            await assert.rejects(SnapXArchive.loadSnapXIntoVm(bytes,vm),e=>e.message.includes(name) && e.message.includes('UTF-8'));
            assert.equal(vm.runtime.getTargetForStage(),stage);
            assert.equal(vm.toJSON(),before);
        }
        const reopened = await SnapXArchive.loadSnapXIntoVm(goodBytes,vm);
        assert.ok(reopened.code.includes('� 中文'));
    } finally { vm.quit(); }
});

test('写入第二个文件失败不发布半成品，原目录名可重试且已有文件不被覆盖', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-publish-'));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'点灯');
    const out = path.join(root,'成品');
    for (const args of [['init',src],['build',src,out],
        ['unpack',path.join(out,'点灯.snapx'),path.join(root,'恢复'),'--split']]) {
        const destination = args[0] === 'init' ? src : args[2];
        const before = fs.readdirSync(root);
        const write = fs.writeFileSync;
        let count = 0;
        const hook = t.mock.method(fs,'writeFileSync',(file,...rest) => {
            if (typeof file === 'string' && file.startsWith(root + path.sep) && ++count === 2) {
                throw Object.assign(new Error('模拟磁盘已满'),{code:'ENOSPC'});
            }
            return write(file,...rest);
        });
        try { await assert.rejects(project(...args),{code:'ENOSPC'}); }
        finally { hook.mock.restore(); }
        assert.equal(count,2);
        assert.deepEqual(fs.readdirSync(root),before,args[0]+' 留下了半成品');
        await project(...args);
        const marker = path.join(destination,'保留.txt');
        fs.writeFileSync(marker,'原稿');
        await assert.rejects(project(...args),{code:'EEXIST'});
        assert.equal(fs.readFileSync(marker,'utf8'),'原稿');
    }
    assert.equal(fs.readFileSync(path.join(root,'恢复','信标.snapx'),'utf8'),fs.readFileSync(path.join(src,'信标.snapx'),'utf8'));
});

test('双文件源码拆包保留注释、行尾空格与换行，重建执行新常量而非旧积木', async t => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-text-'));
    t.after(() => fs.rmSync(temp, {recursive:true, force:true}));
    const dir = path.join(temp, '原稿');
    await project('init', dir);
    const stage = ['舞台 {','    // 版本一：留空不同于 0  ','    结构 点(东, 北)',
        '    记录 位置: 点 = [21, ""]','}', ''].join('\r\n');
    const sprite = ['角色 信标 {','    常量 倍率 = 2','', '    函数 放大(n) = n * $倍率',
        '    当 绿旗被点击 {','        移到(@放大(位置.东), 17)', '    }','}'].join('\n');
    fs.writeFileSync(path.join(dir,'舞台.snapx'), stage);
    fs.mkdirSync(path.join(dir,'角色'));
    const config = JSON.parse(fs.readFileSync(path.join(dir,'project.json')));
    config.sources[1] = '角色/信标.snapx';
    fs.writeFileSync(path.join(dir,'project.json'),JSON.stringify(config));
    fs.writeFileSync(path.join(dir,config.sources[1]), sprite);
    const source = stage + '\n' + sprite;
    const unpacked = path.join(temp,'拆包');
    for (const factor of [2,3]) {
        const out = path.join(temp,'out-'+factor);
        const expected = source.replace('倍率 = 2','倍率 = '+factor);
        if (factor === 3) fs.writeFileSync(path.join(unpacked,config.sources[1]),sprite.replace('倍率 = 2','倍率 = 3'));
        await project('build',factor === 2 ? dir : unpacked,out);
        const archive = path.join(out,'原稿.snapx');
        const zip = await JSZip.loadAsync(fs.readFileSync(archive));
        assert.deepEqual(await zip.file('code.snapx').async('nodebuffer'),Buffer.from(expected));
        const split = factor === 2 ? unpacked : path.join(temp,'再次拆包');
        await project('unpack',archive,split,'--split');
        assert.deepEqual(JSON.parse(fs.readFileSync(path.join(split,'project.json'))).sources,config.sources);
        assert.deepEqual(fs.readFileSync(path.join(split,config.sources[0])),Buffer.from(stage));
        assert.deepEqual(fs.readFileSync(path.join(split,config.sources[1])),Buffer.from(expected.slice(stage.length+1)));
        if (factor === 2) {
            const legacy = path.join(temp,'默认');
            await project('unpack',archive,legacy);
            assert.deepEqual(fs.readFileSync(path.join(legacy,'main.snapx')),Buffer.from(source));
            const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
            const layout = manifest.sourceLayout;
            const bad = path.join(temp,'bad.snapx');
            const dest = path.join(temp,'不应创建');
            // The LF at the end of the stage is also a plausible separator.
            for (const patch of ['shift',{file:'角色/别名.snapx'},{file:'../越界.snapx'},{file:'/绝对.snapx'},{file:'舞台.snapx'},
                {file:'assets/a.snapx'},{length:0},{sha256:'stale'},null]) {
                const copy = JSON.parse(JSON.stringify(layout));
                if (patch === 'shift') {
                    copy.files[0].length--;
                    copy.files[1].length++;
                } else if (patch?.sha256) copy.sha256 = patch.sha256;
                else Object.assign(copy.files[1],patch);
                zip.file('manifest.json',JSON.stringify({...manifest,sourceLayout:patch && copy}));
                fs.writeFileSync(bad,await zip.generateAsync({type:'nodebuffer'}));
                await assert.rejects(project('unpack',bad,dest,'--split'),/源码布局/);
                assert.equal(fs.existsSync(dest),false);
            }
            await project('unpack',bad,dest);
            assert.equal(fs.readFileSync(path.join(dest,'main.snapx'),'utf8'),source);
        }
        for (const ext of ['sb3','snapx']) {
            const vm = new VM();
            try {
                vm.attachStorage(new Storage());
                const bytes = fs.readFileSync(path.join(out,'原稿.'+ext));
                if (ext === 'sb3') await vm.loadProject(bytes);
                else {
                    await SnapXArchive.loadSnapXIntoVm(bytes,vm);
                    const resave = async text => {
                        const blob = await SnapXArchive.exportSnapX(vm,text,'网页另存');
                        const saved = await JSZip.loadAsync(await blob.arrayBuffer());
                        return JSON.parse(await saved.file('manifest.json').async('string')).sourceLayout;
                    };
                    assert.deepEqual((await resave(expected)).files.map(f=>f.file),config.sources);
                    assert.equal(SnapXArchive.sourceWithoutEditor(vm),expected);
                    const beacon = vm.runtime.targets.find(t=>t.getName()==='信标');
                    vm.renameSprite(beacon.id,'东港信标');
                    assert.equal(SnapXArchive.sourceWithoutEditor(vm),expected.replace('角色 信标 {','角色 东港信标 {'));
                    vm.renameSprite(beacon.id,'信标');
                    const target = vm.runtime.targets.find(t=>t.getName()==='信标');
                    const oldX = target.x;
                    const costume = target.getCostumes()[0];
                    const assetName = 'assets/' + costume.assetId + '.' + costume.dataFormat;
                    const bytesBefore = Buffer.from(costume.asset.data);
                    const pending = SnapXArchive.exportSnapX(vm,expected+'\n','保存快照');
                    costume.asset.data[0] ^= 1;
                    target.setXY(oldX + 37, target.y);
                    assert.notEqual(target.x,oldX);
                    const snapshot = await JSZip.loadAsync(await (await pending).arrayBuffer());
                    costume.asset.data[0] = bytesBefore[0];
                    const savedAsset = await snapshot.file(assetName).async('nodebuffer');
                    assert.equal(savedAsset.equals(bytesBefore),true,'保存期间造型字节被改写');
                    const readJSON = async name => JSON.parse(await snapshot.file(name).async('string'));
                    assert.equal((await readJSON('manifest.json')).sprites[0].x,oldX);
                    assert.equal((await readJSON('scene.json')).targets[1].x,oldX);
                    target.setXY(oldX,target.y);
                    const field = Object.values(target.blocks._blocks).find(b=>b.opcode==='math_number' && Number(b.fields.NUM.value)===17).fields.NUM;
                    const old = field.value;
                    field.value = '919';
                    assert.throws(()=>SnapXArchive.sourceWithoutEditor(vm),/核对同步/);
                    field.value = old;
                    assert.equal((await resave(expected+'\n')).files[1].length,sprite.length+1);
                    const both = expected.replace('版本一','第二次修改').replace('17','118');
                    assert.deepEqual((await resave(both)).files.map(f=>f.length),[stage.length+2,sprite.length+1]);
                    for (const eol of ['\n','\r\n']) {
                        assert.deepEqual(await resave(expected.replace(/\r?\n/g,eol)),await resave(expected));
                        assert.deepEqual(await resave(both.replace(/\r?\n/g,eol)),await resave(both));
                    }
                    assert.equal(await resave(both.replace('角色 信标 {','角色 新名 {')),undefined);
                    vm.renameSprite(beacon.id,'东港 {一号}');
                    const renamed = both.replace('角色 信标 {','角色 "东港 {一号}" {');
                    assert.deepEqual((await resave(renamed)).files.map(f=>[f.file,f.length]),[
                        [config.sources[0],stage.length+2],[config.sources[1],sprite.length+1+renamed.length-both.length]
                    ]);
                    vm.renameSprite(beacon.id,'信标');
                    assert.equal(await resave(both.replace('角色 信标 {','')),undefined);
                    assert.equal(await resave(both.slice(stage.length+3)+'\n'+stage),undefined);
                    assert.equal(await resave(both.replace('\n角色','\n\n角色')),undefined);
                    assert.equal(await resave(stage+'\n'+expected.slice(stage.length)),undefined);
                    await vm.loadProject(fs.readFileSync(path.join(out,'原稿.sb3')));
                    assert.equal(await resave(expected),undefined);
                    assert.notEqual(SnapXArchive.sourceWithoutEditor(vm),expected);
                    await SnapXArchive.loadSnapXIntoVm(bytes,vm);
                }
                vm.greenFlag();
                for (let i=0;i<20 && vm.runtime.threads.length;i++) vm.runtime._step();
                const beacon = vm.runtime.targets.find(target=>target.getName()==='信标');
                assert.deepEqual([beacon.x,beacon.y],[21*factor,17],ext);
                const row = Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name==='__snapx_record_位置');
                assert.deepEqual(row.value.map(String),['21','']);
            } finally { vm.quit(); }
        }
    }
});

test('压缩 WAV：替换旧音频时按 fact 读取实际帧数，不把压缩块数当帧数', async t => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-adpcm-'));
    t.after(() => fs.rmSync(temp, {recursive:true, force:true}));
    const dir = path.join(temp, '声音');
    await project('init', dir);
    const manifest = path.join(dir, 'project.json');
    const config = JSON.parse(fs.readFileSync(manifest));
    config.targets[1].sounds = [{name:'提示', file:'assets/提示.wav', rate:44100, sampleCount:88200}];
    fs.writeFileSync(manifest, JSON.stringify(config));
    // One mono IMA ADPCM block, padded to 505 samples, 480 in use.
    const wav = Buffer.alloc(60 + 256);
    wav.write('RIFF');
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(20, 16);
    wav.writeUInt16LE(17, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(4055, 28);
    wav.writeUInt16LE(256, 32);
    wav.writeUInt16LE(4, 34);
    wav.writeUInt16LE(2, 36);
    wav.writeUInt16LE(505, 38);
    wav.write('fact', 40);
    wav.writeUInt32LE(4, 44);
    wav.writeUInt32LE(480, 48);
    wav.write('data', 52);
    wav.writeUInt32LE(256, 56);
    for (const [chunk, count] of [['fact',480], ['JUNK',undefined]]) {
        wav.write(chunk, 40);
        fs.writeFileSync(path.join(dir,'assets/提示.wav'),wav);
        const out = path.join(temp,chunk);
        await project('build',dir,out);
        for (const ext of ['sb3','snapx']) {
            const zip = await JSZip.loadAsync(fs.readFileSync(path.join(out,'声音.' + ext)));
            const scene = JSON.parse(await zip.file(ext === 'sb3' ? 'project.json' : 'scene.json').async('string'));
            const sound = scene.targets[1].sounds[0];
            assert.deepEqual([sound.rate,sound.sampleCount],[8000,count]);
            assert.deepEqual(await zip.file((ext === 'sb3' ? '' : 'assets/') + sound.md5ext).async('nodebuffer'), wav);
        }
    }
});

test('WAV：新建和替换双声道声音时，两种产物保留音频并更新采样信息', async t => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-wav-'));
    t.after(() => fs.rmSync(temp, {recursive:true, force:true}));
    const folder = path.join(temp, '声音');
    await project('init', folder);
    const manifest = path.join(folder, 'project.json');
    const config = JSON.parse(fs.readFileSync(manifest));
    config.targets[1].sounds = [{name:'提示', file:'assets/提示.wav'}];
    fs.writeFileSync(manifest, JSON.stringify(config));
    async function verify(src, file, rate, frames) {
        const wav = Buffer.alloc(44 + frames * 4);
        wav.write('RIFF');
        wav.writeUInt32LE(wav.length - 8, 4);
        wav.write('WAVEfmt ', 8);
        wav.writeUInt32LE(16, 16);
        wav.writeUInt16LE(1, 20);
        wav.writeUInt16LE(2, 22);
        wav.writeUInt32LE(rate, 24);
        wav.writeUInt32LE(rate * 4, 28);
        wav.writeUInt16LE(4, 32);
        wav.writeUInt16LE(16, 34);
        wav.write('data', 36);
        wav.writeUInt32LE(frames * 4, 40);
        fs.writeFileSync(path.join(src, file), wav);
        const out = path.join(temp, String(rate));
        await project('build', src, out);
        for (const ext of ['sb3','snapx']) {
            const zip = await JSZip.loadAsync(fs.readFileSync(path.join(out, '声音.' + ext)));
            const scene = JSON.parse(await zip.file(ext === 'sb3' ? 'project.json' : 'scene.json').async('string'));
            const sound = scene.targets[1].sounds[0];
            assert.deepEqual([sound.name,sound.rate,sound.sampleCount], ['提示',rate,frames]);
            assert.deepEqual(await zip.file((ext === 'sb3' ? '' : 'assets/') + sound.md5ext).async('nodebuffer'), wav);
        }
        return out;
    }
    const out = await verify(folder, 'assets/提示.wav', 22050, 4410);
    const unpacked = path.join(temp, 'unpacked');
    await project('unpack', path.join(out, '声音.sb3'), unpacked);
    const sound = JSON.parse(fs.readFileSync(path.join(unpacked, 'project.json'))).scene.targets[1].sounds[0];
    await verify(unpacked, sound.file, 48000, 12000);
});

test('从零创建：不依赖积木快照，角色读取另一个源文件的舞台变量', async t => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-init-'));
    t.after(() => fs.rmSync(temp, {recursive: true, force: true}));
    const folder = path.join(temp, '试飞');
    const out = path.join(temp, 'out');
    await project('init', folder);
    await assert.rejects(project('init', folder), {code: 'EEXIST'});
    const config = JSON.parse(fs.readFileSync(path.join(folder, 'project.json')));
    assert.equal(config.scene, undefined);
    assert.ok(config.targets.every(target => !target.blocks));
    fs.writeFileSync(path.join(folder, '舞台.snapx'), '舞台 {\n    变量: "起点" = 73\n}\n');
    await project('build', folder, out);
    for (const ext of ['sb3', 'snapx']) {
        const vm = new VM();
        try {
            vm.attachStorage(new Storage());
            await SnapXArchive.loadSnapXIntoVm(fs.readFileSync(path.join(out, `试飞.${ext}`)), vm);
            const sprite = vm.runtime.targets.find(target => target.getName() === '信标');
            assert.equal(sprite.x, 0);
            assert.equal(sprite.getCostumes()[0].name, '星光');
            assert.ok(Object.values(sprite.blocks._blocks).some(b => b.opcode === 'motion_gotoxy'));
            vm.greenFlag();
            for (let i = 0; i < 5; i++) vm.runtime._step();
            assert.equal(sprite.x, 73);
        } finally {
            vm.quit();
        }
    }
    fs.writeFileSync(path.join(folder, '信标.snapx'), '角色 其他 {\n}\n');
    await assert.rejects(project('build', folder, path.join(temp, 'bad')), /角色名/);
});

test('命令行：跨文件展开后定位角色源文件，修复后可在同一输出路径交付', async t => {
    const {spawnSync} = await import('node:child_process');
    const {fileURLToPath} = await import('node:url');
    const cli = fileURLToPath(new URL('../snapx-project.mjs', import.meta.url));
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-source-lines-'));
    t.after(() => fs.rmSync(temp, {recursive:true, force:true}));
    const folder = path.join(temp, '航线');
    const out = path.join(temp, '交付');
    await project('init', folder);
    fs.writeFileSync(path.join(folder, '舞台.snapx'), `舞台 {
    结构 点(东, 北)
    记录列表 路: 点 = []
    当 绿旗被点击 {
        路.追加(1, 2)
        路.删除(1)
    }
}
`);
    const build = statement => {
        fs.writeFileSync(path.join(folder, '信标.snapx'), `角色 信标 {
    变量: "i" = 0
    当 绿旗被点击 {
        循环 i 从 1 到 3 {
            等待(0)
        }
        局部 东 = ${statement}
        移到(东, 0)
    }
}`.replace(/\n/g, '\r\n'));
        return spawnSync(process.execPath, [cli, 'build', folder, out], {encoding:'utf8'});
    };
    const bad = build('$未定义');
    assert.equal(bad.status, 1, bad.stderr);
    assert.match(bad.stderr, /信标\.snapx:7\b/);
    assert.match(bad.stderr, /未定义/);
    assert.equal(fs.existsSync(out), false);
    const fixed = build('36');
    assert.equal(fixed.status, 0, fixed.stderr);
    for (const ext of ['sb3','snapx']) {
        const zip = await JSZip.loadAsync(fs.readFileSync(path.join(out, `航线.${ext}`)));
        const scene = JSON.parse(await zip.file(ext === 'sb3' ? 'project.json' : 'scene.json').async('string'));
        const sprite = scene.targets.find(target => target.name === '信标');
        assert.ok(Object.values(sprite.blocks).some(block => block.opcode === 'motion_gotoxy'));
    }
});

test('复合字段拆包后修改舞台初值和角色脚本，两种产物运行新坐标', async t => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-route-'));
    t.after(() => fs.rmSync(temp, {recursive:true, force:true}));
    const folder = path.join(temp, '航标');
    const first = path.join(temp, 'first');
    const unpacked = path.join(temp, 'unpacked');
    const rebuilt = path.join(temp, 'rebuilt');
    await project('init', folder);
    const stage = ['舞台 {', '    结构 坐标(东, 北)', '    结构 航标(名称, 位置: 坐标)',
        '    记录列表 航线: 航标 = [["起点", 12, 0], ["终点", 42, 17]]', '}'].join('\n');
    const sprite = ['角色 信标 {', '    当 绿旗被点击 {',
        '        移到(航线[1].位置.东, 航线[1].位置.北)', '    }', '}'].join('\n');
    fs.writeFileSync(path.join(folder, '舞台.snapx'), stage);
    fs.writeFileSync(path.join(folder, '信标.snapx'), sprite);
    await project('build', folder, first);
    await project('unpack', path.join(first, '航标.snapx'), unpacked);
    const main = path.join(unpacked, 'main.snapx');
    const original = fs.readFileSync(main, 'utf8');
    assert.ok(original.includes(stage) && original.includes(sprite));
    const edited = original.replace('42, 17', '86, -23').replaceAll('航线[1]', '航线[2]');
    fs.writeFileSync(main, edited);
    await project('build', unpacked, rebuilt);
    for (const ext of ['sb3', 'snapx']) {
        const bytes = fs.readFileSync(path.join(rebuilt, '航标.' + ext));
        const vm = new VM();
        try {
            vm.attachStorage(new Storage());
            if (ext === 'sb3') await vm.loadProject(bytes);
            else {
                const result = await SnapXArchive.loadSnapXIntoVm(bytes, vm);
                assert.equal(result.code.trim(), edited.trim());
            }
            const beacon = vm.runtime.targets.find(t => t.getName() === '信标');
            assert.notDeepEqual([beacon.x, beacon.y], [86, -23]);
            vm.greenFlag();
            for (let i = 0; i < 10; i++) vm.runtime._step();
            assert.deepEqual([beacon.x, beacon.y], [86, -23], ext);
        } finally { vm.quit(); }
    }
});

test('新建工程优先保留显式图层，未指定的角色补空位，重复层级不发布', async t => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-layers-'));
    t.after(() => fs.rmSync(temp, {recursive:true, force:true}));
    const folder = path.join(temp, '图层');
    const out = path.join(temp, 'out');
    await project('init', folder);
    const manifest = path.join(folder, 'project.json');
    const config = JSON.parse(fs.readFileSync(manifest));
    config.targets.push({...config.targets[1], name:'远景', layerOrder:1});
    config.sources.push('远景.snapx');
    fs.writeFileSync(path.join(folder,'远景.snapx'), '角色 远景 {\n}\n');
    fs.writeFileSync(manifest, JSON.stringify(config));
    await project('build', folder, out);
    for (const ext of ['sb3','snapx']) {
        const zip = await JSZip.loadAsync(fs.readFileSync(path.join(out,'图层.' + ext)));
        const scene = JSON.parse(await zip.file(ext === 'sb3' ? 'project.json' : 'scene.json').async('string'));
        assert.deepEqual(scene.targets.map(t => [t.name,t.layerOrder]), [['Stage',0],['信标',2],['远景',1]]);
    }
    const bad = path.join(temp,'bad');
    for (const order of [1,0,-1,1.5,'3']) {
        config.targets[1].layerOrder = order;
        fs.writeFileSync(manifest,JSON.stringify(config));
        await assert.rejects(project('build',folder,bad),/layerOrder/);
        assert.ok(!fs.existsSync(bad));
    }
});

for (const ext of ['snapx', 'sb3']) {
    test(`目录构建：${ext} 拆包后改航门距离和背景，验证两种产物`, async t => {
        const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-dir-'));
        t.after(() => fs.rmSync(temp, {recursive:true, force:true}));
        const folder = path.join(temp, 'source');
        const out = path.join(temp, 'release');
        await project('unpack', fileURLToPath(new URL(`../../examples/slipstream/星隙航线.${ext}`, import.meta.url)), folder);
        const main = path.join(folder, 'main.snapx');
        const code = fs.readFileSync(main, 'utf8');
        const assignment = ext === 'sb3' ? '设置变量("距离", 155)' : '距离 = 155';
        assert.ok(code.includes(assignment), code.split('\n').filter(line => line.includes('155')).join('\n'));
        fs.writeFileSync(main, code.replace(assignment, assignment.replace('155', '179')));
        const config = JSON.parse(fs.readFileSync(path.join(folder, 'project.json')));
        // Layer order is independent of sprite pane order. Exercise both archives without a renderer.
        const targets = config.scene.targets;
        assert.ok(targets[0].isStage && targets.length >= 3);
        targets.forEach((target, i) => {
            target.layerOrder = target.isStage ? 0 : targets.length - i;
        });
        fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(config));
        const layers = scene => scene.targets.map(target => [target.name, target.layerOrder]);
        const file = path.join(folder, config.scene.targets[0].costumes[0].file);
        const svg = fs.readFileSync(file, 'utf8').replace('#090e28', '#240f45');
        assert.ok(svg.includes('#240f45'));
        fs.writeFileSync(file, svg);
        await project('build', folder, out);
        for (const format of ['sb3', 'snapx']) {
            const bytes = fs.readFileSync(path.join(out, '星隙航线.' + format));
            const archive = await JSZip.loadAsync(bytes);
            const entry = format === 'sb3' ? 'project.json' : 'scene.json';
            const scene = JSON.parse(await archive.file(entry).async('string'));
            assert.deepEqual(layers(scene), layers(config.scene), ext + ' -> ' + format + ' 图层顺序');
            const vm = new VM();
            try {
                vm.attachStorage(new Storage());
                await SnapXArchive.loadSnapXIntoVm(bytes, vm);
                const stage = vm.runtime.getTargetForStage();
                assert.equal(Buffer.from(stage.getCostumes()[0].asset.data).toString(), svg);
                vm.greenFlag();
                for (let i = 0; i < 5; i++) vm.runtime._step();
                assert.equal(Number(Object.values(stage.variables).find(v=>v.name==='距离').value),179);
            } finally {
                vm.quit();
            }
        }
        fs.writeFileSync(file, '');
        await assert.rejects(project('build', folder, path.join(temp,'bad')), /空文件/);
        assert.ok(!fs.existsSync(path.join(temp,'bad')));
    });
}
