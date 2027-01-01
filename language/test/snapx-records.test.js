import {patchRecordCell} from '../src/lib/snapx/snapx-records.js';
import {projectBlocks} from '../src/lib/snapx/snapx-sync.js';

test('原生追加参数和嵌套字段赋值回写源码并重新执行', async () => {
    const code = `舞台 {
    结构 坐标(东, 北)
    结构 航标(名称, 位置: 坐标)
    记录列表 航线: 航标 = []
    当 绿旗被点击 {
        航线.追加("渡口", 77, "")
        航线[1].位置.北 = 89
    }
}`;
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm,code);
        const read = () => bridge.projectToDsl(vm,{compactLists:true});
        const base = read();
        for (const block of Object.values(vm.runtime.getTargetForStage().blocks._blocks)) {
            for (const field of Object.values(block.fields)) {
                if (String(field.value) === '77') field.value = '123';
                if (String(field.value) === '89') field.value = '';
            }
        }
        const edited = projectBlocks(base,code,read());
        assert.equal(edited,code.replace('77','123').replace('89','""'));
        await bridge.applyDslToProject(vm,edited);
        vm.greenFlag();
        for (let i=0;i<20;i++) vm.runtime._step();
        const rows = Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name==='__snapx_record_航线');
        assert.deepEqual(rows.value.map(String),['渡口','123','']);
        const repeat = text => text.replace(/^(.*追加.*)$/m,'$1\n$1');
        assert.throws(()=>projectBlocks(repeat(base),repeat(code),repeat(base).replace('77','123')),/冲突/);
    } finally { vm.quit(); }
});
import test from 'node:test';
import assert from 'node:assert/strict';
import VM from 'scratch-vm';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXDiagnostics as lint} from '../src/lib/snapx/snapx-diagnostics.js';

const source = ['舞台 {','    结构 航标(东, 北)', '    记录 起点: 航标 = [1, 2]',
    '    记录 终点: 航标 = [3, 4]', '    记录列表 航线: 航标 = [[0, ""], [86, 46]]',
    '    列表: "结果" = []','    当 绿旗被点击 {','        局部 i = 2',
    '        起点.东 = 航线[i].北','        航线[i].北 = 终点.东',
    '        加入列表(起点.东, "结果")','        加入列表(终点.东, "结果")',
    '        加入列表(航线[1].北, "结果")','        加入列表(航线[2].北, "结果")',
    '        加入列表("起点.东", "结果")','    }','}'].join('\n');

test('记录和记录列表独立读写，保留空文本及原生往返', async () => {
    const report = lint.analyze(source);
    assert.equal(report.error_count,0,JSON.stringify(report.diagnostics));
    let text=source;
    for (const enabled of [false,true]) {
        const vm=new VM();
        try {
            await bridge.applyDslToProject(vm,text);
            text=bridge.projectToDsl(vm);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for(let i=0;i<20;i++) vm.runtime._step();
            const variables=Object.values(vm.runtime.getTargetForStage().variables);
            assert.deepEqual(variables.find(v=>v.name==='结果').value.map(String),['46','3','','3','起点.东'],text);
        } finally { vm.quit(); }
    }
});

test('先取整记录下标再选字段，小数和越界写入不会覆盖相邻字段', async()=>{
    const text = [
        '舞台 {','    结构 航标(东, 北)', '    记录列表 航线: 航标 = [[11, 12], [21, 22]]',
        '    列表: "结果" = []','    当 绿旗被点击 {', '        局部 i = 1.5',
        '        加入列表(航线[i].东, "结果")', '        航线[i].北 = 13',
        '        航线[0.9].北 = 99', '        航线[3].东 = 88',
        '        加入列表(航线[0.9].北, "结果")', '        加入列表(航线[3].东, "结果")',
        '        加入列表(航线[1].东, "结果")','        加入列表(航线[1].北, "结果")',
        '        加入列表(航线[2].东, "结果")','        加入列表(航线[2.9].北, "结果")','    }','}'
    ].join('\n');
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm,text);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for(let i=0;i<30;i++) vm.runtime._step();
            const vars=Object.values(vm.runtime.getTargetForStage().variables);
            assert.deepEqual(vars.find(v=>v.name==='结果').value.map(String),['11','','','11','13','21','22']);
        } finally { vm.quit(); }
    }
});

test('结构体同步快照隔离脚本写入，源码改初值后刷新快照', async()=>{
    const vm = new VM();
    const initial = new WeakMap();
    const snapshot = () => bridge.projectToDsl(vm,{compactLists:true,initial});
    const route = () => Object.values(vm.runtime.getTargetForStage().variables)
        .find(v=>v.name==='__snapx_record_航线').value.map(String);
    try {
        await bridge.applyDslToProject(vm,source,{initial});
        const before = snapshot();
        assert.deepEqual(route(),['0','','86','46']);
        vm.greenFlag();
        for(let i=0;i<30;i++) vm.runtime._step();
        assert.deepEqual(route(),['0','','86','3']);
        assert.equal(snapshot(),before);
        const edited = source.replace('[86, 46]','[86, 57]');
        await bridge.applyDslToProject(vm,edited,{previous:source,initial});
        assert.deepEqual(route(),['0','','86','57']);
        const updated = snapshot();
        assert.notEqual(updated,before);
        vm.greenFlag();
        for(let i=0;i<30;i++) vm.runtime._step();
        assert.deepEqual(route(),['0','','86','3']);
        assert.equal(snapshot(),updated);
    } finally { vm.quit(); }
});

test('列表面板只回写用户改过的字段，保留空文本与其他行',()=>{
    const changed = patchRecordCell(source,'__snapx_record_航线',3,'',4);
    assert.equal(changed,source.replace('86, 46','86, ""'));
    assert.equal(patchRecordCell(source,'用户列表',1,'X',4),source);
    assert.throws(()=>patchRecordCell(source,'__snapx_record_航线',1,'X',3));
});

test('列表回写只替换选中的值，保留转义、数字原文和带方括号的注释',()=>{
    const text = source.replace('[[0, ""], [86, 46]]',String.raw`[[ -0, "\u0041\"//],12" ], [1.20e+2, 46]] // [46]`);
    const value = '"$&\\';
    assert.equal(patchRecordCell(text,'__snapx_record_航线',3,value,4),
        text.replace('46]]',()=>JSON.stringify(value)+']]'));
    assert.equal(patchRecordCell(source,'__snapx_record_起点',0,'',2),source.replace('[1, 2]','["", 2]'));
});

test('记录面板与待同步草稿按字段合并，保留空文本和数字零的区别',()=>{
    const merge = (draft, resolve) => patchRecordCell(draft,'__snapx_record_航线',1,'30',4,source,resolve);
    const other = source.replace('[0, ""]','[5, ""]');
    assert.equal(merge(other),other.replace('[5, ""]','[5, "30"]'));
    const same = source.replace('[0, ""]','[0, 0]');
    assert.throws(()=>merge(same),/两处修改/);
    assert.equal(merge(same,()=>false),null);
    assert.equal(merge(same,()=>true),source.replace('[0, ""]','[0, "30"]'));
    assert.throws(()=>merge(source.replace('东, 北','北, 东')),/结构已修改/);
});

test('记录自动避让已有列表后仍使用各自的原生列表', async () => {
    const text = ['舞台 {','    结构 点(值)','    列表: "__snapx_record_点位_" = [99]',
        '    记录 点位: 点 = [1]','    记录 点位_: 点 = [2]', '    列表: "结果" = []',
        '    当 绿旗被点击 {','        点位.值 = 7', '        加入列表(点位.值, "结果")',
        '        加入列表(点位_.值, "结果")','    }','}'].join('\n');
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm,text);
        vm.greenFlag();
        for (let i=0;i<10;i++) vm.runtime._step();
        const lists = Object.values(vm.runtime.getTargetForStage().variables);
        assert.deepEqual(lists.find(v=>v.name==='结果').value.map(String),['7','2']);
        assert.deepEqual(lists.find(v=>v.name==='__snapx_record_点位_').value.map(String),['99']);
        assert.equal(patchRecordCell(text,'__snapx_record_点位___',0,'',1),text.replace('[2]','[""]'));
    } finally { vm.quit(); }
});

test('草稿调整声明顺序后按原记录名回写，不跟随已重新分配的列表名',()=>{
    const a = '    记录 点位: 点 = [1]';
    const b = '    记录 点位_: 点 = [1]';
    const base = ['舞台 {','    结构 点(值)','    列表: "__snapx_record_点位_" = [99]',a,b,'}'].join('\n');
    const draft = base.replace(a+'\n'+b,b+'\n'+a);
    const edit = text => patchRecordCell(text,'__snapx_record_点位__',0,'7',1,base);
    assert.equal(edit(draft),draft.replace(a,'    记录 点位: 点 = ["7"]'));
    assert.throws(()=>edit(draft.replace(a,'')),/删除或改名/);
    assert.throws(()=>edit(draft.replace(a,'    结构 新点(值)\n    记录 点位: 新点 = [1]')),/结构已修改/);
});

test('记录字段作为另一记录的下标，读写及原生重建保留嵌套寻址', async () => {
    const text = `舞台 {
    结构 指针(行号)
    结构 点(东, 北)
    记录 索引: 指针 = [2]
    记录列表 顺序: 指针 = [[2], [1]]
    记录列表 航线: 点 = [[11, ""], [22, 0]]
    列表: "结果" = []
    当 绿旗被点击 {
        航线[索引.行号].东 = 航线[顺序[索引.行号].行号].东 + 5
        加入列表(航线[索引.行号].东, "结果")
        加入列表(航线[顺序[索引.行号].行号].北, "结果")
        加入列表(航线[2].北, "结果")
    }
}`;
    assert.equal(lint.analyze(text).error_count, 0);
    assert.ok(lint.analyze(text.replace('索引.行号', '索引.缺失')).error_count > 0);
    let input = text;
    for (const enabled of [false, true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, input);
            input = bridge.projectToDsl(vm);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i = 0; i < 30; i++) vm.runtime._step();
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            assert.deepEqual(vars.find(v => v.name === '结果').value.map(String), ['16', '', '0']);
        } finally { vm.quit(); }
    }
});

test('记录数按完整行计算，支持空表和末行下标，不占用同名字段', async () => {
    let text = `舞台 {
    结构 点(东, 北)
    结构 统计(记录数)
    记录 旧值: 统计 = [7]
    记录列表 航线: 点 = [[0, ""], [86, 46]]
    记录列表 空表: 点 = []
    列表: "结果" = []
    当 绿旗被点击 {
        加入列表(航线.记录数, "结果")
        加入列表(空表.记录数, "结果")
        加入列表(航线[航线.记录数].东, "结果")
        加入列表(旧值.记录数, "结果")
        加入列表("航线.记录数", "结果")
    }
}`;
    assert.equal(lint.analyze(text).error_count, 0);
    for (const enabled of [false, true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, text);
            text = bridge.projectToDsl(vm);
            vm.setCompilerOptions({enabled});
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            const rows = vars.find(v => v.name === '__snapx_record_航线');
            const result = vars.find(v => v.name === '结果');
            for (const [count, east] of [[2,86], [3,99]]) {
                if (count === 3) rows.value.push(99, 55, 10);
                result.value = [];
                vm.greenFlag();
                for (let i = 0; i < 30; i++) vm.runtime._step();
                assert.deepEqual(result.value.map(String), [String(count),'0',String(east),'7','航线.记录数']);
            }
        } finally { vm.quit(); }
    }
});

test('整行追加删除：参数快照、空白、越界和原生重建', async () => {
    let text = `舞台 {
    结构 点(东, 北)
    记录列表 航线: 点 = [[1, 2], [3, 4]]
    当 绿旗被点击 {
        航线.追加("a,b", 航线[航线.记录数].北)
        航线.追加("", 0)
        航线.删除(2.7)
        航线.删除(0)
        航线.删除(航线.记录数 + 1)
    }
}`;
    assert.equal(lint.analyze(text).error_count,0);
    assert.ok(lint.analyze(text.replace('追加("", 0)','追加(1)')).error_count > 0);
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm,text);
            text = bridge.projectToDsl(vm);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i=0;i<30;i++) vm.runtime._step();
            const rows = Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name==='__snapx_record_航线');
            assert.deepEqual(rows.value.map(String),['1','2','a,b','4','','0']);
        } finally { vm.quit(); }
    }
});

test('舞台记录操作和范围展开不移动后续角色的错误行', async () => {
    for (const invalid of ['局部 x = $缺失', '局部 x = 2']) {
        const text = `舞台 {
    结构 点(东, 北)
    记录列表 路: 点 = []
    当 绿旗被点击 {
        路.追加(0, 1)
        路.删除(1)
    }
}
角色 船 {
    变量: "i" = 0
    当 绿旗被点击 {
        局部 x = 1
        循环 i 从 1 到 3 {
            等待(0)
        }
        ${invalid}
    }
}`;
        const line = text.split('\n').findIndex(s => s.trim() === invalid) + 1;
        const vm = new VM();
        try {
            await assert.rejects(bridge.applyDslToProject(vm,text), error => {
                assert.equal(error.line,line);
                assert.ok(lint.analyze(text).diagnostics.some(d => d.line === line && d.message === error.message));
                return true;
            });
        } finally { vm.quit(); }
    }
});

test('复合字段：同型不同位置、深层读写、增删、面板回写和原生重建', async () => {
    const code = [
        '舞台 {', '    结构 坐标(东, 北)', '    结构 航标(名称, 位置: 坐标)',
        '    结构 航段(始: 航标, 终: 航标)',
        '    记录列表 航线: 航段 = [["甲", 1, "", "乙", 3, 0]]',
        '    当 绿旗被点击 {', '        航线[1].终.位置.东 = 航线[1].始.位置.东 + 5',
        '        航线.追加("丙", 航线[1].终.位置.东, "", "丁", 7, 0)',
        '        航线.删除(1)', '    }', '}'
    ].join('\n');
    assert.equal(lint.analyze(code).error_count, 0);
    const patch = (draft, i) => patchRecordCell(draft,'__snapx_record_航线',i,'9',6,code);
    assert.equal(patch(code,4),code.replace('3, 0','"9", 0'));
    assert.throws(() => patch(code.replace('东, 北','北, 东'),4),/结构已修改/);
    for (const bad of [code.replace('终.位置.东','终.位置.西'),code.replace('位置: 坐标','位置: 航标'),
        code.replace('终: 航标','始: 航标'),code.replace('始.位置.东','始.位置')]) {
        assert.ok(lint.analyze(bad).error_count > 0);
    }
    let text = code;
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm,text);
            text = bridge.projectToDsl(vm);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i=0;i<30;i++) vm.runtime._step();
            const rows = Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name==='__snapx_record_航线');
            assert.deepEqual(rows.value.map(String),['丙','6','','丁','7','0']);
        } finally { vm.quit(); }
    }
});

test('删除最后一个结构声明后，拒绝未定义类型并保留原生积木与初值', async () => {
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm, source);
        const before = vm.toJSON();
        for (const declaration of ['记录 起点: 航标 = [1, 2]', '记录列表 航线: 航标 = []']) {
            const draft = ['舞台 {', '    // 结构 航标(东, 北)', '    ' + declaration, '}'].join('\n');
            const errors = lint.analyze(draft).diagnostics;
            assert.ok(errors.some(d => d.line === 3 && d.message.includes('未知结构：航标')));
            await assert.rejects(bridge.applyDslToProject(vm, draft, {previous:source}),
                error => error.line === 3 && error.message.includes('未知结构：航标'));
            assert.equal(vm.toJSON(), before);
        }
    } finally { vm.quit(); }
});

test('未知结构只报记录错误，保留其他指令的拼写错误', () => {
    const text = ['舞台 {', '    记录列表 航线: 航标 = []', '    当 绿旗被点击 {',
        '        航线.清空()', '        错别字(1)', '    }', '}'].join('\n');
    const result = lint.analyze(text);
    assert.equal(result.error_count, 2);
    assert.deepEqual(result.diagnostics.map(d => [d.line,d.code]),
        [[2,'E_RECORD'],[5,'E002_UNKNOWN_COMMAND']]);
    assert.equal(result.can_convert_to_sb3, false);
});

test('结构字段和初始值诊断',()=>{
    for(const bad of [source.replace('起点.东','起点.西'),source.replace('[1, 2]','[1]'),source.replace('东, 北','东, 东')]) {
        assert.ok(lint.analyze(bad).error_count>0);
    }
});
