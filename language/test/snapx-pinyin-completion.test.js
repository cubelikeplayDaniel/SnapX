import assert from "node:assert/strict";
import test from "node:test";
import {
    XIAOHE_SHENGMU_MAP,
    XIAOHE_YUNMU_MAP,
    XIAOHE_ZERO_INITIAL_MAP,
    XIAOHE_KEY_LAYOUT,
    HANZI_PINYIN_MAP,
    pinyinToXiaohe,
    textToPinyins,
    textToInitials,
    textToXiaohe
} from "../src/lib/snapx/xiaohe-table.js";
import { PinyinEngine, SCHEME_OPTIONS } from "../src/lib/snapx/pinyin-engine.js";
import { SNAPX_COMMANDS, getCompletionsForMonaco } from "../src/lib/snapx/snapx-commands.js";
import { getContextualCompletions, buildDynamicSymbolItems, MODIFIER_ITEMS } from "../src/lib/snapx/snapx-completion-engine.js";

test("小鹤双拼键位表完整覆盖 26 个字母且码表无歧义", () => {
    assert.equal(XIAOHE_KEY_LAYOUT.length, 26);
    assert.equal(new Set(XIAOHE_KEY_LAYOUT.map(r => r.key)).size, 26);
    assert.ok(Object.keys(HANZI_PINYIN_MAP).length >= 1000);
    assert.equal(XIAOHE_SHENGMU_MAP.zh, "v");
    assert.equal(XIAOHE_SHENGMU_MAP.ch, "i");
    assert.equal(XIAOHE_SHENGMU_MAP.sh, "u");
    assert.equal(XIAOHE_YUNMU_MAP.iang, "l");
    assert.equal(XIAOHE_YUNMU_MAP.uang, "l");
    assert.equal(XIAOHE_ZERO_INITIAL_MAP.ang, "ah");
    assert.equal(XIAOHE_ZERO_INITIAL_MAP.eng, "eg");
});

test("小鹤双拼转换涵盖零声母、翘舌声母、复合韵母与 ü", () => {
    const cases = [
        ["a", "aa"], ["o", "oo"], ["e", "ee"], ["ai", "ai"], ["ei", "ei"], ["ao", "ao"], ["ou", "ou"],
        ["an", "an"], ["en", "en"], ["er", "er"], ["ang", "ah"], ["eng", "eg"],
        ["zhuan", "vr"], ["chuang", "il"], ["shuang", "ul"], ["zhong", "vs"], ["shuo", "uo"],
        ["xiao", "xn"], ["xiang", "xl"], ["liang", "ll"], ["xue", "xt"], ["lve", "lt"], ["lüe", "lt"],
        ["yi", "yi"], ["dong", "ds"], ["dao", "dc"], ["she", "ue"], ["zhi", "vi"], ["xu", "xu"]
    ];
    for (const [py, exp] of cases) assert.equal(pinyinToXiaohe(py), exp, py);
    assert.equal(textToXiaohe("移动"), "yids");
    assert.equal(textToXiaohe("移到"), "yidc");
    assert.equal(textToXiaohe("设置特效"), "uevitexn");
    assert.equal(textToXiaohe("舞台边缘"), "wutdbmyr");
    assert.equal(textToXiaohe("随机位置"), "svjiwwvi");
    assert.equal(textToXiaohe("虚像"), "xuxl");
    assert.equal(textToInitials(textToPinyins("读取属性")), "dqsx");
});

test("全拼 / 简拼 / 混拼 / 小鹤双拼 / 微软双拼搜索命令精准命中", () => {
    assert.deepEqual(SCHEME_OPTIONS.map(o => o.id), ["full_pinyin", "xiaohe", "microsoft"]);

    const full = new PinyinEngine("full_pinyin");
    assert.equal(full.search("yidong", SNAPX_COMMANDS)[0].item.id, "motion_movesteps");
    assert.ok(full.search("yd", SNAPX_COMMANDS).some(m => m.item.id === "motion_movesteps"));
    assert.ok(full.search("danglq", SNAPX_COMMANDS).some(m => m.item.id === "event_whenflagclicked"));
    assert.ok(full.search("yido", SNAPX_COMMANDS).some(m => m.item.id === "motion_movesteps"));
    // Short query must not pollute with unrelated substring
    assert.ok(!full.search("bc", SNAPX_COMMANDS).some(m => m.item.id === "reporter_listlength"));

    const xiaohe = new PinyinEngine("xiaohe");
    assert.equal(xiaohe.search("yids", SNAPX_COMMANDS)[0].item.id, "motion_movesteps");
    assert.equal(xiaohe.search("yidc", SNAPX_COMMANDS)[0].item.id, "motion_gotoxy");
    assert.ok(xiaohe.search("dhl", SNAPX_COMMANDS).length === 0 || xiaohe.search("wutd", SNAPX_COMMANDS)[0].item.id === "struct_stage");
    assert.equal(xiaohe.search("wutd", SNAPX_COMMANDS)[0].item.id, "struct_stage");
    assert.ok(xiaohe.search("kjbl", MODIFIER_ITEMS).some(m => m.item.label === "可见 变量"));
    assert.ok(xiaohe.search("bsx", MODIFIER_ITEMS).some(m => m.item.label === "不刷新 定义"));

    const ms = new PinyinEngine("microsoft");
    assert.ok(ms.search("yids", SNAPX_COMMANDS).some(m => m.item.id === "motion_movesteps"));
    assert.ok(ms.search("wutl", SNAPX_COMMANDS).some(m => m.item.id === "struct_stage"));
});

test("上下文补全（.枚举 / 列表成员 / 角色变量）与 Monaco filterText 均支持拼音和小鹤双拼", () => {
    const full = new PinyinEngine("full_pinyin");
    const xiaohe = new PinyinEngine("xiaohe");
    const sym = { sprites: ["飞船", "陨石"], lists: ["轨迹"], variables: ["得分", "速度"], procedures: ["画线"] };

    // .枚举
    assert.equal(getContextualCompletions("设置特效(xx", sym, full).items[0].label, ".虚像");
    assert.equal(getContextualCompletions("设置特效(xuxl", sym, xiaohe).items[0].label, ".虚像");
    assert.equal(getContextualCompletions("停止(cjb", sym, full).items[0].label, ".此脚本");
    assert.equal(getContextualCompletions("按下键(yjt", sym, full).items[0].label, ".右箭头");
    assert.equal(getContextualCompletions("按下键(yzjm", sym, xiaohe).items[0].label, ".右箭头");
    assert.equal(getContextualCompletions("移到(sjwz", sym, full).items[0].label, ".随机位置");
    assert.equal(getContextualCompletions("读取属性(wt", sym, full).items[0].label, ".舞台");

    // 列表成员
    assert.equal(getContextualCompletions("轨迹.zj", sym, full).items[0].label, "追加");
    assert.equal(textToXiaohe("追加"), "vvjx");
    assert.equal(getContextualCompletions("轨迹.vvjx", sym, xiaohe).items[0].label, "追加");
    assert.equal(getContextualCompletions("轨迹.zhui", sym, full).items[0].label, "追加");
    assert.equal(getContextualCompletions("轨迹.cd", sym, full).items[0].label, "长度");
    assert.equal(getContextualCompletions("轨迹.ihdu", sym, xiaohe).items[0].label, "长度");

    // 动态符号
    assert.equal(buildDynamicSymbolItems(sym, full, "df")[0].label, "得分");
    assert.equal(buildDynamicSymbolItems(sym, xiaohe, "deff")[0].label, "得分");
    assert.equal(buildDynamicSymbolItems(sym, xiaohe, "sudu")[0].label, "速度");
    assert.equal(buildDynamicSymbolItems(sym, full, "hx")[0].label, "画线");

    // Monaco filterText contains current query and Xiaohe code
    const items = getCompletionsForMonaco({ startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 5 }, "yids", xiaohe, null);
    assert.equal(items[0].label, "移动");
    assert.ok(items[0].filterText.includes("yids"));
    assert.ok(items[0].detail.includes("yids"));
});
