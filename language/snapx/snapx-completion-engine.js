/**
 * SnapX 上下文感知与拼音/双拼补全引擎
 * - 根据光标前文本推断 SlotContext（菜单枚举、按键、资源、变量/列表、成员方法、顶层/语句）
 * - 支持全拼 / 简拼 / 混拼 / 小鹤双拼 / 微软双拼 / 英文 searchTerms 统一打分排序
 * - 始终插入规范中文写法（含 snippet 占位符），杜绝拼写错别字
 */

import {getMenuCompletionItems} from "./snapx-menus.js";
import {enrichPinyinMeta, textToPinyins, textToInitials, pinyinsToXiaohe} from "./xiaohe-table.js";

const CALL_SLOT_RULES = [
    {fn: "设置特效", slots: [{kind: "menu", menuId: "graphicEffect"}]},
    {fn: "改变特效", slots: [{kind: "menu", menuId: "graphicEffect"}]},
    {fn: "停止", slots: [{kind: "menu", menuId: "stopOption"}]},
    {fn: "设置旋转方式", slots: [{kind: "menu", menuId: "rotationStyle"}]},
    {fn: "设置拖动模式", slots: [{kind: "menu", menuId: "dragMode"}]},
    {fn: "设置音效", slots: [{kind: "menu", menuId: "soundEffect"}]},
    {fn: "改变音效", slots: [{kind: "menu", menuId: "soundEffect"}]},
    {fn: "设置画笔参数", slots: [{kind: "menu", menuId: "penParam"}]},
    {fn: "改变画笔参数", slots: [{kind: "menu", menuId: "penParam"}]},
    {fn: "当前时间", slots: [{kind: "menu", menuId: "currentTime"}]},
    {fn: "造型", slots: [{kind: "menu", menuId: "costumeInfo"}]},
    {fn: "背景", slots: [{kind: "menu", menuId: "costumeInfo"}]},
    {fn: "按下键", slots: [{kind: "key"}]},
    {fn: "移到", slots: [{kind: "target", menuId: "gotoTarget"}]},
    {fn: "碰到", slots: [{kind: "target", menuId: "touchingTarget"}]},
    {fn: "克隆", slots: [{kind: "target", menuId: "cloneTarget"}]},
    {fn: "面向角色", slots: [{kind: "target", menuId: "gotoTarget"}]},
    {fn: "读取属性", slots: [{kind: "target", menuId: "touchingTarget"}, {kind: "symbol", symbol: "variables"}]},
    {fn: "换成造型", slots: [{kind: "resource", resource: "costumes"}]},
    {fn: "换成背景", slots: [{kind: "resource", resource: "backdrops"}]},
    {fn: "换成背景并等待", slots: [{kind: "resource", resource: "backdrops"}]},
    {fn: "播放声音", slots: [{kind: "resource", resource: "sounds"}]},
    {fn: "播放声音等待播完", slots: [{kind: "resource", resource: "sounds"}]},
    {fn: "广播", slots: [{kind: "resource", resource: "broadcasts"}]},
    {fn: "广播并等待", slots: [{kind: "resource", resource: "broadcasts"}]},
    {fn: "当 收到消息", slots: [{kind: "resource", resource: "broadcasts"}]},
    {fn: "当 背景换成", slots: [{kind: "resource", resource: "backdrops"}]},
    {fn: "显示变量", slots: [{kind: "symbol", symbol: "variables"}]},
    {fn: "隐藏变量", slots: [{kind: "symbol", symbol: "variables"}]},
    {fn: "显示列表", slots: [{kind: "symbol", symbol: "lists"}]},
    {fn: "隐藏列表", slots: [{kind: "symbol", symbol: "lists"}]}
];

const LIST_MEMBERS = [
    {label: "追加", insertText: "追加($0)", snippet: true, detail: "在末尾加入一项", pinyins: ["zhui", "jia"], initials: "zj", searchTerms: ["zhuijia", "zj", "add", "push", "append"]},
    {label: "插入", insertText: "插入(${1:1}, ${2:\"项\"})", snippet: true, detail: "在指定位置插入", pinyins: ["cha", "ru"], initials: "cr", searchTerms: ["charu", "cr", "insert"]},
    {label: "删除", insertText: "删除(${1:1})", snippet: true, detail: "删除指定项", pinyins: ["shan", "chu"], initials: "sc", searchTerms: ["shanchu", "sc", "delete", "remove"]},
    {label: "清空", insertText: "清空()", snippet: false, detail: "删除全部项", pinyins: ["qing", "kong"], initials: "qk", searchTerms: ["qingkong", "qk", "clear"]},
    {label: "长度", insertText: "长度", snippet: false, detail: "列表项目数", pinyins: ["chang", "du"], initials: "cd", searchTerms: ["changdu", "cd", "length", "len", "size"]},
    {label: "包含", insertText: "包含(${1:\"项\"})", snippet: true, detail: "是否包含指定项", pinyins: ["bao", "han"], initials: "bh", searchTerms: ["baohan", "bh", "contains", "includes"]},
    {label: "查找", insertText: "查找(${1:\"项\"})", snippet: true, detail: "返回首次出现的编号", pinyins: ["cha", "zhao"], initials: "cz", searchTerms: ["chazhao", "cz", "index", "find"]},
    {label: "内容", insertText: "内容", snippet: false, detail: "整个列表的内容", pinyins: ["nei", "rong"], initials: "nr", searchTerms: ["neirong", "nr", "content"]}
];

const STAGE_ATTR_ITEMS = [
    {label: ".x坐标", insertText: ".x坐标", detail: "横坐标属性", pinyins: ["x", "zuo", "biao"], initials: "xzb", searchTerms: ["x", "xzb", "xposition"]},
    {label: ".y坐标", insertText: ".y坐标", detail: "纵坐标属性", pinyins: ["y", "zuo", "biao"], initials: "yzb", searchTerms: ["y", "yzb", "yposition"]},
    {label: ".方向", insertText: ".方向", detail: "朝向角度", pinyins: ["fang", "xiang"], initials: "fx", searchTerms: ["fx", "direction"]},
    {label: ".造型编号", insertText: ".造型编号", detail: "当前造型编号", pinyins: ["zao", "xing", "bian", "hao"], initials: "zxbh", searchTerms: ["zxbh", "costume"]},
    {label: ".造型名称", insertText: ".造型名称", detail: "当前造型名称", pinyins: ["zao", "xing", "ming", "cheng"], initials: "zxmc", searchTerms: ["zxmc", "costume"]},
    {label: ".背景编号", insertText: ".背景编号", detail: "当前背景编号", pinyins: ["bei", "jing", "bian", "hao"], initials: "bjbh", searchTerms: ["bjbh", "backdrop"]},
    {label: ".背景名称", insertText: ".背景名称", detail: "当前背景名称", pinyins: ["bei", "jing", "ming", "cheng"], initials: "bjmc", searchTerms: ["bjmc", "backdrop"]},
    {label: ".大小", insertText: ".大小", detail: "缩放百分比", pinyins: ["da", "xiao"], initials: "dx", searchTerms: ["dx", "size"]},
    {label: ".音量", insertText: ".音量", detail: "当前音量", pinyins: ["yin", "liang"], initials: "yl", searchTerms: ["yl", "volume"]}
];

const MODIFIER_ITEMS = [
    {label: "可见 变量", insertText: "可见 变量 ${1:得分} = ${2:0}", snippet: true, detail: "声明并显示变量监视器", pinyins: ["ke", "jian", "bian", "liang"], initials: "kjbl", searchTerms: ["kjbl", "visible", "var"]},
    {label: "隐藏 变量", insertText: "隐藏 变量 ${1:得分} = ${2:0}", snippet: true, detail: "声明并隐藏变量监视器", pinyins: ["yin", "cang", "bian", "liang"], initials: "ycbl", searchTerms: ["ycbl", "hidden", "var"]},
    {label: "可见 列表", insertText: "可见 列表 ${1:列表1} = []", snippet: true, detail: "声明并显示列表监视器", pinyins: ["ke", "jian", "lie", "biao"], initials: "kjlb", searchTerms: ["kjlb", "visible", "list"]},
    {label: "隐藏 列表", insertText: "隐藏 列表 ${1:列表1} = []", snippet: true, detail: "声明并隐藏列表监视器", pinyins: ["yin", "cang", "lie", "biao"], initials: "yclb", searchTerms: ["yclb", "hidden", "list"]},
    {label: "不刷新 定义", insertText: "不刷新 定义 ${1:绘制}() {\n    $0\n}", snippet: true, detail: "不刷新屏幕的自定义过程", pinyins: ["bu", "shua", "xin", "ding", "yi"], initials: "bsxdy", searchTerms: ["bsxdy", "nowarp", "proc", "def"]}
];

/**
 * 从当前工程 VM 与源码文本构建最小 SymbolIndex（只包含可见的用户符号，排除内部临时名）。
 * @param {any} vm
 * @param {string | null} [currentTargetName]
 * @param {string} [sourceText]
 */
export function buildSymbolIndex(vm, currentTargetName = null, sourceText = "") {
    const idx = {
        sprites: [],
        costumes: [],
        backdrops: [],
        sounds: [],
        broadcasts: [],
        variables: [],
        lists: [],
        procedures: []
    };
    const pushUnique = (arr, name) => {
        if (name && typeof name === "string" && !name.startsWith("__snapx_") && !arr.includes(name)) arr.push(name);
    };
    if (vm?.runtime?.targets) {
        const stage = vm.runtime.getTargetForStage();
        const active = (currentTargetName ? vm.runtime.targets.find(t => t.isOriginal !== false && t.getName() === currentTargetName) : null) ||
            vm.editingTarget || stage;
        if (stage) {
            for (const c of stage.getCostumes?.() || []) pushUnique(idx.backdrops, c.name);
            for (const b of Object.values(stage.broadcasts || {})) pushUnique(idx.broadcasts, b);
            for (const v of Object.values(stage.variables || {})) {
                pushUnique(v.type === "list" ? idx.lists : idx.variables, v.name);
            }
        }
        for (const t of vm.runtime.targets) {
            if (t.isOriginal === false || t.isStage) continue;
            pushUnique(idx.sprites, t.getName());
        }
        if (active) {
            for (const c of active.getCostumes?.() || []) pushUnique(idx.costumes, c.name);
            for (const s of active.getSounds?.() || []) pushUnique(idx.sounds, s.name);
            for (const v of Object.values(active.variables || {})) {
                pushUnique(v.type === "list" ? idx.lists : idx.variables, v.name);
            }
        }
    }
    if (sourceText) {
        for (const m of sourceText.matchAll(/(?:^|\n)\s*(?:可见\s+|隐藏\s+)?变量(?:\s*:\s*|\s+)(?:\[([^\]]+)\]|"([^"]+)"|([a-zA-Z_\u3400-\u9fff][a-zA-Z0-9_\u3400-\u9fff]*))/g)) {
            pushUnique(idx.variables, (m[1] || m[2] || m[3] || "").trim());
        }
        for (const m of sourceText.matchAll(/(?:^|\n)\s*(?:可见\s+|隐藏\s+)?列表(?:\s*:\s*|\s+)(?:\[([^\]]+)\]|"([^"]+)"|([a-zA-Z_\u3400-\u9fff][a-zA-Z0-9_\u3400-\u9fff]*))/g)) {
            pushUnique(idx.lists, (m[1] || m[2] || m[3] || "").trim());
        }
        for (const m of sourceText.matchAll(/(?:^|\n)\s*(?:不刷新\s+)?定义\s+("([^"]+)"|[^\s(]+)/g)) {
            pushUnique(idx.procedures, (m[2] || m[1] || "").trim());
        }
        for (const m of sourceText.matchAll(/(?:^|\n)\s*(?:不刷新\s+)?函数\s+("([^"]+)"|[^\s(]+)/g)) {
            pushUnique(idx.procedures, (m[2] || m[1] || "").trim());
        }
    }
    return idx;
}

/**
 * 解析光标前文本得到精确的 SlotContext。
 */
export function inferSlotContext(lineBeforeCursor) {
    const s = String(lineBeforeCursor ?? "");
    // Match list member trigger: `奖励.` or `[count list].`
    const memberMatch = /(\[[^\]]+\]|[a-zA-Z_\u3400-\u9fff][a-zA-Z0-9_\u3400-\u9fff]*)\.([a-zA-Z0-9_\u3400-\u9fff]*)$/.exec(s);
    if (memberMatch) {
        const rawOwner = memberMatch[1];
        const owner = rawOwner.startsWith("[") ? rawOwner.slice(1, -1).trim() : rawOwner;
        return {kind: "member", owner, prefix: memberMatch[2] || ""};
    }

    // Scan forward to track unclosed "(" stack accurately even when cursor is inside an unclosed string literal
    const openStack = [];
    let inQ = null;
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (inQ) {
            if (ch === "\\") { i++; continue; }
            if (ch === inQ) inQ = null;
            continue;
        }
        if (ch === '"' || ch === "'") { inQ = ch; continue; }
        if (ch === "(") openStack.push(i);
        else if (ch === ")" && openStack.length) openStack.pop();
    }
    const openIdx = openStack.length ? openStack.at(-1) : -1;
    if (openIdx === -1) {
        const tail = s.match(/([.a-zA-Z0-9_\u3400-\u9fff]+)$/)?.[1] || "";
        return {kind: "statement", prefix: tail};
    }

    const beforeParen = s.slice(0, openIdx).trimEnd();
    const afterParen = s.slice(openIdx + 1);
    let argIndex = 0;
    let pD = 0;
    let q = null;
    let lastComma = -1;
    for (let i = 0; i < afterParen.length; i++) {
        const ch = afterParen[i];
        if (q) {
            if (ch === "\\") { i++; continue; }
            if (ch === q) q = null;
            continue;
        }
        if (ch === '"' || ch === "'") { q = ch; continue; }
        if (ch === "(") pD++;
        else if (ch === ")") pD--;
        else if (ch === "," && pD === 0) { argIndex++; lastComma = i; }
    }
    const prefix = afterParen.slice(lastComma + 1).trimStart();
    const sortedRules = [...CALL_SLOT_RULES].sort((a, b) => b.fn.length - a.fn.length);
    for (const rule of sortedRules) {
        if (beforeParen.endsWith(rule.fn)) {
            const slot = rule.slots[argIndex];
            if (slot) return {kind: "argument", fn: rule.fn, argIndex, slot, prefix};
        }
    }
    return {kind: "expression", prefix};
}

function attachPinyin(item) {
    const meta = enrichPinyinMeta(item);
    return {...item, pinyins: meta.pinyins, initials: meta.initials, xiaohe: meta.xiaohe};
}

function filterAndRank(items, rawPrefix, pinyinEngine) {
    const q = String(rawPrefix || "").replace(/^[."\']/, "").trim().toLowerCase();
    const enriched = items.map(attachPinyin);
    if (!q) return enriched;
    if (pinyinEngine && typeof pinyinEngine.score === "function") {
        const scored = [];
        for (const it of enriched) {
            const sc = pinyinEngine.score(q, it);
            if (sc > 0) scored.push({it, sc});
        }
        scored.sort((a, b) => b.sc - a.sc);
        return scored.map(x => x.it);
    }
    return enriched.filter(it => {
        const pool = [it.label, it.insertText, it.initials, (it.pinyins || []).join(""), it.xiaohe, ...(it.searchTerms || [])];
        return pool.some(term => String(term || "").toLowerCase().includes(q));
    });
}

/**
 * @param {any} symbolIndex
 * @param {any} pinyinEngine
 * @param {string} rawPrefix
 */
function buildDynamicSymbolItems(symbolIndex, pinyinEngine, rawPrefix) {
    const out = [];
    const pushSym = (name, detail, kind, insertText = name) => {
        const py = textToPinyins(name);
        out.push({
            label: name,
            insertText,
            detail,
            kind,
            pinyins: py,
            initials: textToInitials(py),
            xiaohe: pinyinsToXiaohe(py),
            searchTerms: [name]
        });
    };
    for (const v of symbolIndex.variables || []) pushSym(v, "变量", "variable", /^[a-zA-Z_\u3400-\u9fff][a-zA-Z0-9_\u3400-\u9fff]*$/.test(v) ? v : `[${v}]`);
    for (const l of symbolIndex.lists || []) pushSym(l, "列表", "list", /^[a-zA-Z_\u3400-\u9fff][a-zA-Z0-9_\u3400-\u9fff]*$/.test(l) ? l : `[${l}]`);
    for (const p of symbolIndex.procedures || []) pushSym(p, "过程/函数", "function", `${p}()`);
    return filterAndRank(out, rawPrefix, pinyinEngine);
}

/**
 * 根据光标前文本和 SymbolIndex 返回精确排序后的补全候选。
 * 可选传入 pinyinEngine 支持全拼/简拼/混拼/小鹤双拼/微软双拼。
 */
/**
 * @param {string} lineBeforeCursor
 * @param {any} [symbolIndex]
 * @param {any} [pinyinEngine]
 */
export function getContextualCompletions(lineBeforeCursor, symbolIndex = {}, pinyinEngine = null) {
    const ctx = inferSlotContext(lineBeforeCursor);
    const items = [];
    if (ctx.kind === "member" && (symbolIndex.lists || []).includes(ctx.owner)) {
        return {context: ctx, items: filterAndRank(LIST_MEMBERS, ctx.prefix, pinyinEngine)};
    }

    if (ctx.kind === "argument") {
        const {slot} = ctx;
        if (slot.kind === "menu") {
            items.push(...getMenuCompletionItems(slot.menuId));
        } else if (slot.kind === "key") {
            items.push(...getMenuCompletionItems("keyOption"));
        } else if (slot.kind === "target") {
            if (ctx.fn === "读取属性") {
                items.push({label: ".舞台", insertText: ".舞台", detail: "舞台自身", pinyins: ["wu", "tai"], initials: "wt", searchTerms: ["stage", "wutai", "wt"]});
            }
            items.push(...getMenuCompletionItems(slot.menuId));
            for (const sp of symbolIndex.sprites || []) {
                const q = JSON.stringify(sp);
                items.push({label: q, insertText: q, detail: "角色", searchTerms: [sp]});
            }
        } else if (slot.kind === "resource") {
            for (const name of symbolIndex[slot.resource] || []) {
                const q = JSON.stringify(name);
                items.push({label: q, insertText: q, detail: slot.resource === "costumes" ? "造型" : slot.resource === "backdrops" ? "背景" : slot.resource === "sounds" ? "声音" : "广播", searchTerms: [name]});
            }
        } else if (slot.kind === "symbol") {
            if (ctx.fn === "读取属性") items.push(...STAGE_ATTR_ITEMS);
            for (const name of symbolIndex[slot.symbol] || []) {
                items.push({label: name, insertText: ctx.fn === "读取属性" ? JSON.stringify(name) : name, detail: slot.symbol === "variables" ? "变量" : "列表", searchTerms: [name]});
            }
        }
        return {context: ctx, items: filterAndRank(items, ctx.prefix, pinyinEngine)};
    }

    return {context: ctx, items: []};
}

export {MODIFIER_ITEMS, LIST_MEMBERS, STAGE_ATTR_ITEMS, buildDynamicSymbolItems};
