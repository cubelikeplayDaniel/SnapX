const test = require('node:test');
const assert = require('node:assert/strict');

test('同步改名：旧语法、内联参数与未完成转义共存时不丢草稿', async () => {
    const {renameHeaders} = await import('../src/lib/snapx/snapx-sync.js');
    const names = name => new Map([['a',name]]);
    const draft = '角色 "未完成\\q" {\r\n    // 保留草稿\r\n}\r\n';
    const body = '  (1, 2) { // 旧 表\r\n    当 绿旗被点击 {\r\n        说("旧 表")\r\n    }\r\n}';
    for (const token of ['“旧 表”',"'旧 表'",'旧 表','"旧 表"']) {
        const code = draft + '\t角色  ' + token + body;
        const changed = renameHeaders(code,names('旧 表'),names('新 "表"'));
        assert.equal(changed,draft+'\t角色  '+JSON.stringify('新 "表"')+body);
        assert.equal(renameHeaders(changed,names('新 "表"'),names('新表')),draft+'\t角色  "新表"'+body);
    }
});

test('角色声明：改名后编译和大纲都绑定原名，括号内联参数不混入名称', async () => {
    const {SnapXAstBridge} = await import('../src/lib/snapx/snapx-ast-bridge.js');
    const {SnapXOutline} = await import('../src/lib/snapx/snapx-outline.js');
    const {renameHeaders} = await import('../src/lib/snapx/snapx-sync.js');
    const names = name => new Map([['id',name]]);
    for (const name of ['东港\\表"甲"//乙', '移\\动"A"/*B*/', ' A (B) {C} ', "船长's", '甲\\']) {
        const code = renameHeaders('角色 表 (1, 2) {\n    当 绿旗被点击 {\n        移到(108, 0)\n    }\n}', names('表'), names(name));
        const [sprite] = SnapXAstBridge.parseTargetSections(SnapXAstBridge.lowerSource(code));
        assert.equal(sprite.name,name);
        assert.equal(sprite.inlineArgs,'1, 2');
        assert.equal(new SnapXOutline().parse(code)[0].name,name);
    }
    for (const token of ['“旧 表”', "'旧 表'", '旧 表']) {
        assert.equal(SnapXAstBridge.parseTargetSections(`角色 ${token} {\n}`)[0].name,'旧 表');
    }
});

test('角色更名：保留显式引号并保护注释符和转义字符，二次改名仍能匹配', async () => {
    const {renameHeaders} = await import('../src/lib/snapx/snapx-sync.js');
    const names = name=>new Map([['id',name]]);
    const body = ' {\n    // 角色 表 {\n    当 绿旗被点击 {\n        说("表")\n    }\n}';
    const original = '角色 "表"'+body;
    const renamed = renameHeaders(original,names('表'),names('新表'));
    assert.equal(renamed,'角色 "新表"'+body);
    for (const name of ['甲//乙','甲/*乙*/','甲\\乙','甲 "B"','分组 (一)']) {
        const next = renameHeaders('角色 表'+body,names('表'),names(name));
        assert.equal(next,'角色 '+JSON.stringify(name)+body);
        assert.equal(renameHeaders(next,names(name),names('新表')),renamed);
    }
});

test('同名绿旗注释在多角色中分别保留行前、行尾和原始空格', async () => {
    const {alignHeaderNotes,projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    const header = '    当 绿旗被点击 {';
    const note = '// 重新校准';
    const leading = '    '+note+'\n'+header;
    const actor = (name,hat) => ['角色 '+name+' {',hat,'        移到(0, 0)','    }','}'].join('\n');
    const layout = hats => hats.map((hat,i)=>actor('表'+i,hat)).join('\n');
    const base = layout([header+' '+note,leading,header+'    '+note]);
    const remote = layout([leading,leading,leading]);
    assert.equal(alignHeaderNotes(base,remote),base);
    assert.equal(projectBlocks(base,base,remote),base);
    assert.notEqual(alignHeaderNotes(base,remote.replace('重新校准','校准完成')),base);
    assert.notEqual(alignHeaderNotes(base,remote.replace('    '+note+'\n','')),base);
    assert.notEqual(alignHeaderNotes(base,remote.replace('移到(0, 0)','移到(0, 1)')),base);
});

test('工作区重排绿旗注释不影响原稿，改注释、换事件或改值仍能检出', async () => {
    const {alignHeaderNotes,projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    const base = '角色 表 {\n    当 绿旗被点击 { // 重新校准\n        设置变量("读数", 12)\n    }\n}';
    const source = base.replace('设置变量("读数", 12)','读数 = 12');
    const moved = base.replace('当 绿旗被点击 { // 重新校准','// 重新校准\n    当 绿旗被点击 {');
    assert.equal(alignHeaderNotes(base,moved),base);
    assert.equal(projectBlocks(base,source,moved),source);
    for (const edit of [moved.replace('重新校准','已修改'),moved.replace('绿旗被点击','按下键("r")'),moved.replace('12','0')]) {
        assert.notEqual(alignHeaderNotes(base,edit),base);
    }
});

test('带行尾注释的事件和条件保留原文，字符串中的 // 与括号不是注释或结构', async () => {
    const {projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    const frame = (local,a,b) => {
        const command = n => local ? `分数 += ${n}` : `改变变量("分数", ${n})`;
        return `角色 表 {
    当 收到消息("https://host/}") {${local?' // 开始':''}
        如果 (标签 = "a//b{") {${local?' // 只改下面的数值':''}
            ${command(a)}
        } 否则 {${local?' // 这里有一个 }':''}
            ${command(b)}
        }
    }
}`;
    };
    assert.equal(projectBlocks(frame(false,0,0),frame(true,0,0),frame(false,1,2)),frame(true,1,2));
});

test('函数参数同步忽略事件标题和生成过程调用后的注释', async () => {
    const {projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    const native = `角色 表 {
    当 绿旗被点击 {
        调用 __snapx_scope_1(1)
    }
    定义 __snapx_scope_1(x) {
        移到(x, -18)
    }
}`;
    const src = `角色 表 {
    当 绿旗被点击 { // 保留我
        移到(@位置 (载重), -18) // 校准
    }
}`;
    assert.equal(projectBlocks(native,src,native.replace('-18','-38')),src.replace('-18','-38'));
});

test('嵌套分支互换原值时不能跨分支回写，条件里的括号按字符串处理', async () => {
    const {projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    const frame = (local,a,b) => {
        const command = x => local ? `分数 += ${x}` : `改变变量("分数", ${x})`;
        return `角色 表 {
    当 绿旗被点击 {
        如果 (标签 = "}") {
            如果 (载重 > 0) {
                ${command(a)}
            } 否则 {
                ${command(b)}
            }
        }
    }
}`;
    };
    assert.throws(()=>projectBlocks(frame(false,1,2),frame(true,2,1),frame(false,3,2)),/冲突/);
    assert.equal(projectBlocks(frame(false,0,0),frame(true,0,0),frame(false,0,17)),frame(true,0,17));
    assert.equal(projectBlocks(frame(false,0,0),frame(true,0,0),frame(false,23,17)),frame(true,23,17));
});

test('普通赋值、增量和移动在不同事件重复，脚本换序后仍只改指定事件', async () => {
    const {projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    const frame = (local, edited) => {
        const script = (hat,n) => [
            `    当 ${hat} {`,
            local ? `        读数 = ${n}` : `        设置变量("读数", ${n})`,
            local ? `        总数 += ${n}` : `        改变变量("总数", ${n})`,
            `        移到(10, ${n})`, '    }'
        ].join('\n');
        const parts = [script('绿旗被点击',edited?17:0),script('收到消息("复位")',0),script('按下键("space")',edited?23:0)];
        return ['角色 表 {',...(local?parts.reverse():parts),'}'].join('\n');
    };
    assert.equal(projectBlocks(frame(false,false),frame(true,false),frame(false,true)),frame(true,true));
});

test('普通积木和赋值不能按旧文本匹配到另一个事件', async () => {
    const {projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    for (const move of [true,false]) {
        const frame = (local,x,y) => {
            const command = n => move ? `移到(10, ${n})` : local ? `总数 = ${n}` : `设置变量("总数", ${n})`;
            return ['角色 表 {','    当 绿旗被点击 {',`        ${command(x)}`,'    }',
                '    当 收到消息("复位") {',`        ${command(y)}`,'    }','}'].join('\n');
        };
        assert.throws(()=>projectBlocks(frame(false,1,2),frame(true,2,1),frame(false,3,2)),/冲突/);
    }
});

test('批量调整重复调用：新值与下一行旧值重叠，两个事件顺序相反', async () => {
    const {projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    const part = (hat,source,offset) => [
        `    当 ${hat} {`,
        ...Array.from({length:250},(_,i)=>`        移到(${source?'@位置 (载重)':`(__snapx_arg_${i} * 12)`}, ${i+offset})`),
        '    }'
    ].join('\n');
    const page = (source,change) => {
        const parts = [part('绿旗被点击',source,change),part('收到消息("复位")',source,-change)];
        return ['角色 表 {',...(source?parts.reverse():parts),'}'].join('\n');
    };
    assert.equal(projectBlocks(page(false,0),page(true,0),page(false,1)),page(true,1));
});

test('跨事件：原数值只出现一次也不能把积木改到另一个事件', async () => {
    const {projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    const code = (x,a,b) => `角色 表 {
    当 绿旗被点击 {
        移到(${x}, ${a})
    }
    当 收到消息("复位") {
        移到(${x}, ${b})
    }
}`;
    const native = code('(__snapx_arg_1 * 12)',-18,0);
    const local = code('@位置 (载重)',0,-18);
    const changed = code('(__snapx_arg_1 * 12)',-38,0);
    assert.throws(()=>projectBlocks(native,local,changed),/冲突/);
});

test('跨事件调用按生成过程的调用关系还原，不按定义排列位置猜测', async () => {
    const {projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    const native = `角色 表 {
    当 绿旗被点击 {
        调用 __snapx_scope_1(1)
    }
    当 收到消息("复位") {
        调用 __snapx_scope_2(2)
    }
    定义 __snapx_scope_2(x) {
        移到(x, -18)
    }
    定义 __snapx_scope_1(y) {
        移到(y, -18)
    }
}`;
    const source = `角色 表 {
    当 绿旗被点击 {
        移到(@位置 (1), -18)
    }
    当 收到消息("复位") {
        移到(@位置 (2), -18)
    }
}`;
    assert.equal(projectBlocks(native,source,native.replace('y, -18','y, -38')),source.replace('-18','-38'));
});

test('不同事件里相同的调用按事件匹配，即使源码和积木事件顺序不同', async () => {
    const {projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    const script = (hat,arg,y) => `    当 ${hat} {\n        移到(${arg}, ${y})\n    }`;
    const stage = (...scripts) => ['角色 表 {',...scripts,'}'].join('\n');
    const reset = '收到消息("复位")';
    const flag = '绿旗被点击';
    const native = (x,y) => stage(script(flag,'(__snapx_arg_1 * 12)',x),script(reset,'(__snapx_arg_2 * 12)',y));
    const source = (x,y) => stage(script(reset,'@位置 (储备)',y),script(flag,'@位置 (载重)',x));
    assert.equal(projectBlocks(native(-18,-18),source(-18,-18),native(-18,0)),source(-18,0));
    assert.equal(projectBlocks(native(-18,-18),source(-18,-18),native(-38,0)),source(-38,0));
});

test('同一事件中重复的函数调用按执行顺序映射，支持连续两次编辑', async () => {
    const {projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    const line = '        移到(@位置 (载重), -18)';
    const source = ['角色 表 {','    当 绿旗被点击 {',line+' // 起步',line+' // 落点','    }','}'].join('\n');
    const base = source.replace(/ \/\/ [^\n]+/g,'').replace('@位置 (载重)','(__snapx_arg_1 * 12)').replace('@位置 (载重)','(__snapx_arg_2 * 12)');
    const remote = base.replace('12), -18)\n    }','12), -38)\n    }');
    const edited = projectBlocks(base,source,remote);
    assert.equal(edited,source.replace('-18) // 落点','-38) // 落点'));
    assert.equal(projectBlocks(remote,edited,remote.replace('-18','0')),edited.replace('-18','0'));
});

test('同名指令：根据原参数区分位置，保留调用、注释和空文本', async () => {
    const {projectBlocks} = await import('../src/lib/snapx/snapx-sync.js');
    const source = '角色 表 {\n    移到(@位置 (载重), 0)\n    移到(@位置 (载重), -18) // 下排\n    移到(@位置 (载重), "")\n}';
    const base = source.replaceAll('@位置 (载重)', '((__snapx_arg_18 * 12) - 180)').replace(' // 下排','');
    const after = base.replace('-18)', '-38)').replace('"")', '"0")');
    assert.equal(projectBlocks(base,source,after),source.replace('-18)', '-38)').replace('"")', '"0")'));
});
