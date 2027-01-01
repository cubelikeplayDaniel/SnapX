import test from 'node:test';
import assert from 'node:assert/strict';
import {formatSnapXCode} from '../src/lib/snapx/snapx-formatter.js';

test('嵌套否则分支重复格式化不漂移', () => {
    const source = '舞台 {\n当 绿旗被点击 {\n如果 (1 == 2) {\n等待(1)\n} 否则 {\n等待(2)\n}\n等待(3)\n}\n}';
    const once = formatSnapXCode(source);
    assert.equal(formatSnapXCode(once),once);
    assert.ok(once.includes('\n        } 否则 {'),once);
    assert.ok(once.includes('\n        等待(3)'),once);
});

test('赋值目标中的中文逻辑词是名称的一部分，右侧仍正常格式化', () => {
    for (const name of ['甲与乙','光或影','红且蓝']) {
        const source = name + '=1+2\n' + name + '+=-3';
        const expected = name + ' = 1 + 2\n' + name + ' += -3';
        assert.equal(formatSnapXCode(source).trim(),expected);
        assert.equal(formatSnapXCode(expected).trim(),expected);
    }
});

test('格式化保留原生变量引用与科学计数法中的符号', () => {
    for (const name of ['甲与乙  合计', 'A+B', '天气或时间', 'a/b', 'X-Y']) {
        const source = '移到([' + name + '],1e-7)';
        const expected = '移到([' + name + '], 1e-7)';
        assert.equal(formatSnapXCode(source).trim(),expected);
        assert.equal(formatSnapXCode(expected).trim(),expected);
    }
    assert.equal(formatSnapXCode('移到(-1.2E+3,2+3)').trim(),'移到(-1.2E+3, 2 + 3)');
});

test('格式化仅调整引号外的间距，不改字符串和纯空白数据', () => {
    for (const literal of ['"   "', '""', '"甲与乙   如果(   )"', '"a//b   c"',
        '"a\\"   b"', '"\uE0000\uE000  $&"', '"路径\\\\"']) {
        const result = formatSnapXCode('说(' + literal + ',2)').trim();
        assert.equal(result, '说(' + literal + ', 2)');
        assert.equal(formatSnapXCode(result).trim(), result);
    }
});

test('ASCII 字符串内的中文引号不结束字符串', () => {
    assert.equal(formatSnapXCode('说（"“你好”，  ‘世界’；{a+b}"，1+2）'),
        '说("“你好”，  ‘世界’；{a+b}", 1 + 2)\n');
});

test('不刷新定义保留 Begin Encode/Decode 名称', () => {
    assert.equal(formatSnapXCode('不刷新 定义 Begin Encode/Decode(){等待(1)}'),
        '不刷新 定义 Begin Encode/Decode() {\n    等待(1)\n}\n');
});

test('方括号内的撇号和花括号不改变后续语句', () => {
    assert.equal(formatSnapXCode("说([Bob's  {A+B}],1+2)；等待（3）"),
        "说([Bob's  {A+B}], 1 + 2)\n等待(3)\n");
});

test('大字面量保留完整内容并继续格式化后续代码', () => {
    const data = 'a'.repeat(8 * 1024 * 1024) + '\\";{}  b';
    const actual = formatSnapXCode('说（"' + data + '",1+2);等待(3)');
    assert.ok(actual === '说("' + data + '", 1 + 2)\n等待(3)\n');
});

test('大列表初始化按数据保留，不当作方括号变量名展开', () => {
    const values = '0,'.repeat(4 * 1024 * 1024) + '0';
    const source = '列表: "RAM" = [' + values + ']';
    assert.equal(formatSnapXCode(source), source + '\n');
});
