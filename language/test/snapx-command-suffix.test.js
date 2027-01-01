import test from 'node:test';
import assert from 'node:assert/strict';
import VM from 'scratch-vm';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXDiagnostics as lint} from '../src/lib/snapx/snapx-diagnostics.js';
const source = body => `舞台 {\n}\n角色 "Dango Cat" {\n    当 绿旗被点击 {\n${body}\n    }\n}`;
const issues = code => lint.analyze(code).diagnostics.filter(d=>d.code==='E020_COMMAND_SUFFIX');

test('指令尾缀：共享诊断与分体 snapshot 入口一致定位，不吞尾部表达式或第二次调用', () => {
    for (const call of ['移动(30) +', '移动((10 + 20)) + 2', '移动(30) + (5)',
        '说("括号 ) + // \\\"", 2) +', '等待(1) rubbish', '设置x(30) 移动(5)']) {
        const code=source('        '+call);
        const ds=issues(code);
        assert.equal(ds.length,1,call);
        assert.equal(ds[0].line,5);
        assert.equal(ds[0].severity,'error');
        for (const snapshot of [false,true]) {
            const error=lint.sourceError(code,snapshot);
            assert.equal(error.code,'E020_COMMAND_SUFFIX',call);
            assert.equal(error.line,5);assert.equal(error.column,ds[0].column);
        }
    }
    assert.equal(issues(source('        移动(30) +'))[0].column,16);
});

test('合法计算、三种引号、转义、方括号名和多行注释不产生尾缀误报', async () => {
    const valid=source([
        '        设置x(-100)', '        移动(25 + 5) // + )',
        '        说("a ) + // /* \\\" b")', "        说(') + // /*')", '        说(“右括号 ) 和 + // /*”) ',
        '        /* 移动(30) +', '           移动(30) + */',
        '        # 注释内 /* 不开启块注释',
        '        移动(/* ) + */ (1 + 2)) /* + */ // +',
        '        变量值 = 字符数("ab") + 1'
    ].join('\n')).replace('舞台 {\n}', '舞台 {\n    变量: "变量值" = 0\n}');
    assert.deepEqual(issues(valid),[]);
    assert.deepEqual(issues(source('        字符数("ab") + 1')),[]);
    assert.equal(issues(source('        # /*\n        移动(30) +')).length,1);
    for(const s of ['移动([a)b])', '移动([a//b])','移动(30) /* + */', '移动(30) /* comment */ +']) {
        assert.equal(issues(source('        '+s)).length,s.endsWith('+')?1:0,s);
    }
    const vm=new VM();
    try {
        await bridge.applyDslToProject(vm,valid);
        vm.greenFlag();for(let i=0;i<20;i++)vm.runtime._step();
        assert.equal(vm.runtime.targets.find(t=>!t.isStage).x,-67);
    }finally{vm.quit();}
});

test('编译拒绝尾缀先于所有 VM 变更，prepared 入口也不能绕过', async () => {
    const vm=new VM();
    try{
        const good=source('        移动(10)');
        await bridge.applyDslToProject(vm,good);
        const before=vm.toJSON();
        for(const prepared of [undefined,good]) {
            await assert.rejects(bridge.applyDslToProject(vm,source('        移动(30) +'),{prepared}),
                e=>e.code==='E020_COMMAND_SUFFIX'&&e.line===5);
            assert.equal(vm.toJSON(),before);
        }
        await assert.rejects(bridge.applyDslToProject(vm,good,{prepared:source('        移动(30) +')}),
            e=>e.code==='E020_COMMAND_SUFFIX');
        assert.equal(vm.toJSON(),before);
    }finally{vm.quit();}
});

test('特殊符号过程名、调用 warp 元数据及原生往返保持可用', async () => {
    const vm=new VM(),copy=new VM();
    try{
        const names=['a+b','//','///','运算 (a) + [b]','移动+'];
        const code='舞台 {\n'+names.map(n=>`    定义 ${n}(n) {\n        等待(0)\n    }`).join('\n')+
            '\n    当 绿旗被点击 {\n'+names.map(n=>`        调用 ${n}(1)`).join('\n')+'\n    }\n}';
        assert.deepEqual(issues(code),[]);
        await bridge.applyDslToProject(vm,code);
        const calls=()=>Object.values(vm.runtime.getTargetForStage().blocks._blocks).filter(b=>b.opcode==='procedures_call');
        calls().forEach(b=>{b.mutation.warp='true';});
        const text=bridge.projectToDsl(vm);
        assert.match(text,/\[warp: "true"\]/);assert.deepEqual(issues(text),[]);
        await bridge.applyDslToProject(copy,text);
        const out=Object.values(copy.runtime.getTargetForStage().blocks._blocks).filter(b=>b.opcode==='procedures_call');
        assert.deepEqual(out.map(b=>b.mutation.proccode),calls().map(b=>b.mutation.proccode));
        assert.ok(out.every(b=>b.mutation.warp==='true'));
    }finally{vm.quit();copy.quit();}
});
