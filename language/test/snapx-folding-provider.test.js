/**
 * @fileoverview SnapX 代码折叠提供器 (Folding Range Provider) 单元与回归测试
 */

const assert = require('assert');
const { computeSnapXFoldingRanges } = require('../src/lib/snapx/snapx-folding');

console.log('--- Running SnapX Folding Range Provider Tests ---');

// Test 1: 舞台与多角色块折叠范围验证
{
    console.log('[1/7] Testing Stage and Sprite block folding...');
    const code = `舞台 {
    背景: "背景1"
}

角色 角色1 {
    造型: "造型1"
    坐标: (0, 0)
}
`;
    const ranges = computeSnapXFoldingRanges(code);
    assert.strictEqual(ranges.length, 2);
    // 舞台块: line 1 到 line 3
    assert.strictEqual(ranges[0].start, 1);
    assert.strictEqual(ranges[0].end, 3);
    // 角色块: line 5 到 line 8
    assert.strictEqual(ranges[1].start, 5);
    assert.strictEqual(ranges[1].end, 8);
    console.log('✓ Test 1 Passed: Stage and Sprite block folding correct');
}

// Test 2: 事件与嵌套控制流（如果、否则、循环）折叠范围验证
{
    console.log('[2/7] Testing Events and nested Control flow folding...');
    const code = `角色 角色1 {
    当 绿旗被点击 {
        如果 (按键按下("空格")) {
            说("跳跃！")
        } 否则 {
            移动(10)
        }
        重复 (10) 次 {
            右转(15)
        }
    }
}`;
    const ranges = computeSnapXFoldingRanges(code);

    // 验证包含角色外层折叠 (line 1 到 line 12)
    const spriteRange = ranges.find(r => r.start === 1);
    assert.ok(spriteRange, 'Should find sprite range at line 1');
    assert.strictEqual(spriteRange.end, 12);

    // 验证包含绿旗事件折叠 (line 2 到 line 11)
    const eventRange = ranges.find(r => r.start === 2);
    assert.ok(eventRange, 'Should find event range at line 2');
    assert.strictEqual(eventRange.end, 11);

    // 验证包含如果块折叠
    const ifRange = ranges.find(r => r.start === 3);
    assert.ok(ifRange, 'Should find if range at line 3');
    assert.strictEqual(ifRange.end, 5);

    // 验证包含否则块折叠
    const elseRange = ranges.find(r => r.start === 5);
    assert.ok(elseRange, 'Should find else range at line 5');
    assert.strictEqual(elseRange.end, 7);

    // 验证包含重复循环折叠
    const repeatRange = ranges.find(r => r.start === 8);
    assert.ok(repeatRange, 'Should find repeat range at line 8');
    assert.strictEqual(repeatRange.end, 10);

    console.log('✓ Test 2 Passed: Events and nested Control flow folding correct');
}

// Test 3: 嵌套控制块与单行多括号闭合
{
    console.log('[3/7] Testing Compound multi-brace option blocks and single-line closes...');
    const multiLineCode = `角色 角色1 {
    当 绿旗被点击 {
        重复(10) { 如果 (真) {
            移动(10)
            等待(1)
        }}
    }
}`;
    const ranges = computeSnapXFoldingRanges(multiLineCode);
    const nestedRange = ranges.find(r => r.start === 3);
    assert.ok(nestedRange, 'Should find nested block at line 3');
    assert.strictEqual(nestedRange.end, 6);
    console.log('✓ Test 3 Passed: Multi-brace option blocks correctly folded');
}

// Test 4: 自定义区域折叠 /@折叠名 ... / 与 //@折叠名 ... //
{
    console.log('[4/7] Testing Custom Region markers (/@ and //)...');
    const regionCode = `舞台 {
    背景: "背景1"
}

/@物理与重力引擎
角色 角色1 {
    当 绿旗被点击 {
        移动(10)
    }
}
/
`;
    const ranges = computeSnapXFoldingRanges(regionCode);
    const regionRange = ranges.find(r => r.start === 5);
    assert.ok(regionRange, 'Should find region range starting at line 5');
    assert.strictEqual(regionRange.end, 11);
    assert.ok(regionRange.kind && (regionRange.kind === 'region' || regionRange.kind.value === 'region'));
    console.log('✓ Test 4 Passed: Custom Region markers correctly mapped to Region folding');
}

// Test 5: 标准 // #region ... // #endregion 折叠
{
    console.log('[5/7] Testing Standard // #region ... // #endregion markers...');
    const hashRegionCode = `// #region 工具函数
定义 加法(a, b) {
    返回 (a + b)
}
// #endregion
`;
    const ranges = computeSnapXFoldingRanges(hashRegionCode);
    const regionRange = ranges.find(r => r.start === 1);
    assert.ok(regionRange, 'Should find hash region range at line 1');
    assert.strictEqual(regionRange.end, 5);
    assert.ok(regionRange.kind && (regionRange.kind === 'region' || regionRange.kind.value === 'region'));

    const funcRange = ranges.find(r => r.start === 2);
    assert.ok(funcRange, 'Should find function definition range at line 2');
    assert.strictEqual(funcRange.end, 4);
    console.log('✓ Test 5 Passed: Standard #region folding verified');
}

// Test 6: 多行块注释 /* ... */ 折叠
{
    console.log('[6/7] Testing Multi-line Block Comments /* ... */ folding...');
    const commentCode = `/*
 * SnapX 游戏引擎主逻辑
 * 作者: SnapX 团队
 */
舞台 {
}
`;
    const ranges = computeSnapXFoldingRanges(commentCode);
    const commentRange = ranges.find(r => r.start === 1);
    assert.ok(commentRange, 'Should find comment range at line 1');
    assert.strictEqual(commentRange.end, 4);
    assert.ok(commentRange.kind && (commentRange.kind === 'comment' || commentRange.kind.value === 'comment'));
    console.log('✓ Test 6 Passed: Block comments correctly mapped to Comment folding');
}

// Test 7: 字符串与单行注释安全隔离（不误判 {}）
{
    console.log('[7/7] Testing String and Line-Comment isolation against braces...');
    const safeCode = `角色 角色1 {
    当 绿旗被点击 {
        说("{这不是一个大括号块}")
        // 这里有个假的开大括号 {
        移动(10)
    }
}
`;
    const ranges = computeSnapXFoldingRanges(safeCode);
    // 应该仅有: 角色 (1..7), 绿旗 (2..6)
    assert.strictEqual(ranges.length, 2);
    assert.strictEqual(ranges[0].start, 1);
    assert.strictEqual(ranges[0].end, 7);
    assert.strictEqual(ranges[1].start, 2);
    assert.strictEqual(ranges[1].end, 6);
    console.log('✓ Test 7 Passed: String and comment brackets safely ignored');
}

console.log('All 7 SnapX Folding Range Provider Tests passed successfully!');
