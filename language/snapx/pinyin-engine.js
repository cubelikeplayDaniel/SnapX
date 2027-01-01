/**
 * SnapX 中文拼音与双拼匹配引擎（单一真相源）
 * 复用 ./xiaohe-table.js 的小鹤双拼官方码表与高频单字词表，支持：
 * - 全拼 / 简拼 / 混拼 (如 danglq、yd、yidong、yids)
 * - 小鹤双拼 (如 yids → 移动、uevi → 设置、xuxl → 虚像、wutd → 舞台)
 * - 微软双拼 (兼容既有偏好设置)
 * - “自动”模式（auto / full_pinyin）：同时支持全拼、简拼、混拼；切换小鹤/微软双拼时优先双拼码，亦兼容中文直搜与简拼
 * - 导出 SCHEME_OPTIONS 供编辑器设置面板渲染
 */

import {
    XIAOHE_SHENGMU_MAP,
    XIAOHE_YUNMU_MAP,
    XIAOHE_ZERO_INITIAL_MAP,
    XIAOHE_KEY_LAYOUT,
    HANZI_PINYIN_MAP,
    pinyinToXiaohe,
    textToPinyins,
    textToInitials,
    pinyinsToXiaohe,
    textToXiaohe,
    enrichPinyinMeta
} from "./xiaohe-table.js";

const SCHEME_OPTIONS = Object.freeze([
    { id: "full_pinyin", name: "全拼 / 简拼 / 混拼" },
    { id: "xiaohe", name: "小鹤双拼" },
    { id: "microsoft", name: "微软双拼" }
]);

// 基础方案抽象类
class PinyinScheme {
    constructor(id, name) {
        this.id = id;
        this.name = name;
    }

    /**
     * 对单个条目进行匹配打分
     * @param {string} query 用户输入的查询串 (小写)
     * @param {object} item 词条对象 { id, name, label, pinyins, initials, xiaohe, keywords, searchTerms }
     * @returns {number} 得分 (0 表示不匹配，分值越高排序越靠前)
     */
    match(query, item) {
        return 0;
    }

    _normalizeItem(item) {
        const meta = enrichPinyinMeta(item);
        const name = String(item.name || item.label || "").toLowerCase();
        const rawClean = name.replace(/^[.]/, "").split(":")[0].split("=")[0].trim();
        const keywords = [
            ...(Array.isArray(item.keywords) ? item.keywords : []),
            ...(Array.isArray(item.searchTerms) ? item.searchTerms : [])
        ].map(k => String(k || "").trim().toLowerCase()).filter(Boolean);
        return {
            name,
            cleanName: rawClean,
            pinyins: meta.pinyins,
            fullPinyin: meta.pinyins.join(""),
            initials: meta.initials,
            xiaohe: meta.xiaohe,
            keywords
        };
    }

    _applyDefaultBonus(baseScore, item) {
        if (baseScore === 0) return 0;
        if (item.isDefault === true) return baseScore + 5;
        if (item.isDefault === false) return baseScore - 5;
        return baseScore;
    }

    _matchKeyword(q, keywords) {
        if (keywords.includes(q)) return 230;
        let best = 0;
        for (const kw of keywords) {
            if (kw.startsWith(q)) {
                best = Math.max(best, 200 + (q.length / kw.length) * 20);
            }
        }
        return best;
    }
}

// 1. 标准全拼 / 简拼 / 混拼方案
class FullPinyinScheme extends PinyinScheme {
    constructor() {
        super("full_pinyin", "标准全拼与简拼方案");
    }

    match(query, item) {
        if (!query || !item) return 0;
        const q = String(query).trim().toLowerCase().replace(/^[.]/, "");
        if (!q) return 0;

        const { name, cleanName, pinyins, fullPinyin, initials, keywords } = this._normalizeItem(item);
        let baseScore = 0;

        // A. 中文直接精确 / 前缀 / 包含匹配 (最高优先级)
        if (name === q || cleanName === q) {
            baseScore = 360;
        } else if (name.startsWith(q) || cleanName.startsWith(q)) {
            baseScore = 310 + (10 / (cleanName.length + 1));
        } else if (q.length >= 2 && (name.includes(q) || cleanName.includes(q))) {
            baseScore = 175 + (10 / (cleanName.length + 1));
        }
        // B. 首字母简拼精确 / 前缀匹配 (如 yd -> 移动/移到, dlqbdj -> 当绿旗被点击)
        else if (initials && initials === q) {
            baseScore = 295;
        } else if (initials && initials.startsWith(q)) {
            baseScore = 255 + (q.length / initials.length) * 30;
        }
        // C. 全拼精确 / 前缀匹配 (如 yidong -> 移动)
        else if (fullPinyin && fullPinyin === q) {
            baseScore = 285;
        } else if (fullPinyin && fullPinyin.startsWith(q)) {
            baseScore = 245 + (q.length / fullPinyin.length) * 30;
        }
        // D. 关键词精确 / 前缀匹配 (如 var / stage / clone / xuxiang / ghost)
        else {
            baseScore = this._matchKeyword(q, keywords);
            if (!baseScore) {
                // E. 混拼算法 (如 danglq -> dang + l + q, shezhitx -> she + zhi + t + x)
                const hybridScore = this._checkHybridMatch(q, pinyins);
                if (hybridScore > 0) {
                    baseScore = 195 + hybridScore;
                } else if (q.length > 2) {
                    // F. 长查询降级：关键词子串 / 拼音子串
                    for (const kw of keywords) {
                        if (kw.includes(q)) {
                            baseScore = Math.max(baseScore, 95);
                        }
                    }
                    if (!baseScore && fullPinyin) {
                        const fullIndex = fullPinyin.indexOf(q);
                        if (fullIndex > 0) {
                            baseScore = 65 - Math.min(20, fullIndex * 2);
                        } else if (initials) {
                            const initIndex = initials.indexOf(q);
                            if (initIndex > 0) {
                                baseScore = 55 - Math.min(20, initIndex * 2);
                            }
                        }
                    }
                }
            }
        }

        return this._applyDefaultBonus(baseScore, item);
    }

    _checkHybridMatch(query, pinyins) {
        if (!pinyins.length || !query.length) return 0;
        let qIndex = 0;
        let matchedSyllables = 0;

        for (let i = 0; i < pinyins.length && qIndex < query.length; i++) {
            const py = pinyins[i];
            if (!py) continue;
            const initial = py[0];
            // 优先匹配完整音节
            if (query.slice(qIndex).startsWith(py)) {
                qIndex += py.length;
                matchedSyllables++;
            } else if (query[qIndex] === initial) {
                qIndex++;
                matchedSyllables++;
            } else if (query.length - qIndex < py.length && py.startsWith(query.slice(qIndex))) {
                // 最后一个音节允许未敲完的前缀 (如 "yido" -> yi + do*)
                qIndex = query.length;
                matchedSyllables += 0.5;
            } else {
                break;
            }
        }

        if (qIndex === query.length && matchedSyllables > 0) {
            return matchedSyllables * 5;
        }
        return 0;
    }
}

// 2. 小鹤双拼方案 (复用官方码表 xiaohe-table.js)
class XiaoheShuangpinScheme extends PinyinScheme {
    constructor() {
        super("shuangpin_xiaohe", "小鹤双拼方案");
        this.shengmuMap = XIAOHE_SHENGMU_MAP;
        this.yunmuMap = XIAOHE_YUNMU_MAP;
        this.zeroInitialMap = XIAOHE_ZERO_INITIAL_MAP;
        this.keyLayout = XIAOHE_KEY_LAYOUT;
    }

    toShuangpin(pinyin) {
        return pinyinToXiaohe(pinyin);
    }

    match(query, item) {
        if (!query || !item) return 0;
        const q = String(query).trim().toLowerCase().replace(/^[.]/, "");
        if (!q) return 0;

        const { name, cleanName, pinyins, fullPinyin, initials, xiaohe, keywords } = this._normalizeItem(item);
        const spCodes = xiaohe || pinyinsToXiaohe(pinyins);
        let baseScore = 0;

        // A. 中文直接精确 / 前缀 / 包含匹配
        if (name === q || cleanName === q) {
            baseScore = 360;
        } else if (name.startsWith(q) || cleanName.startsWith(q)) {
            baseScore = 310 + (10 / (cleanName.length + 1));
        } else if (q.length >= 2 && (name.includes(q) || cleanName.includes(q))) {
            baseScore = 175 + (10 / (cleanName.length + 1));
        }
        // B. 小鹤双拼全串精确 / 前缀匹配 (如 yids -> 移动, uevitexn -> 设置特效, xuxl -> 虚像)
        else if (spCodes && spCodes === q) {
            baseScore = 300;
        } else if (spCodes && spCodes.startsWith(q)) {
            baseScore = 260 + (q.length / spCodes.length) * 30;
        }
        // C. 关键词精确 / 前缀
        else {
            baseScore = this._matchKeyword(q, keywords);
            if (!baseScore) {
                // D. 兼容首字母简拼与全拼前缀（降一档，不抢双拼键位排序）
                if (initials && initials === q) {
                    baseScore = 210;
                } else if (initials && initials.startsWith(q)) {
                    baseScore = 185 + (q.length / initials.length) * 20;
                } else if (fullPinyin && fullPinyin.startsWith(q) && q.length >= 3) {
                    baseScore = 170 + (q.length / fullPinyin.length) * 20;
                } else if (q.length > 2 && spCodes) {
                    const idx = spCodes.indexOf(q);
                    if (idx > 0) {
                        baseScore = 65 - Math.min(20, idx * 2);
                    }
                }
            }
        }

        return this._applyDefaultBonus(baseScore, item);
    }
}

// 3. 微软双拼方案
class MicrosoftShuangpinScheme extends PinyinScheme {
    constructor() {
        super("shuangpin_microsoft", "微软双拼方案");

        this.shengmuMap = {
            b: "b", p: "p", m: "m", f: "f", d: "d", t: "t", n: "n", l: "l",
            g: "g", k: "k", h: "h", j: "j", q: "q", x: "x",
            zh: "v", ch: "i", sh: "u", r: "r", z: "z", c: "c", s: "s", y: "y", w: "w"
        };

        this.yunmuMap = {
            a: "a", o: "o", e: "e", i: "i", u: "u", v: "v", "ü": "v",
            ai: "l", ei: "z", ui: "v", ao: "k", ou: "b", iu: "q",
            ie: "x", ve: "v", "üe": "t", ue: "t",
            an: "j", en: "f", in: "n", un: "p", vn: "p", "ün": "p",
            ang: "h", eng: "g", ing: "y", ong: "s", iong: "s",
            ia: "w", ian: "m", iang: "d", iao: "c",
            ua: "w", uai: "y", uan: "r", uang: "d", uo: "o", er: "r"
        };
    }

    toShuangpin(pinyin) {
        if (!pinyin) return "";
        const py = String(pinyin).trim().toLowerCase();
        if (!/^[a-zü]+$/.test(py)) return py;

        if (py.length === 1) return "o" + py;
        const zero = { ai: "ol", an: "oj", ao: "ok", ou: "ob", en: "of", er: "or", ang: "oh", eng: "og", ei: "oz" };
        if (Object.hasOwn(zero, py)) return zero[py];

        let sm = "";
        let ym = "";
        if (py.startsWith("zh") || py.startsWith("ch") || py.startsWith("sh")) {
            sm = py.slice(0, 2);
            ym = py.slice(2);
        } else {
            sm = py.slice(0, 1);
            ym = py.slice(1);
        }
        const smKey = this.shengmuMap[sm] || sm;
        const ymKey = this.yunmuMap[ym] || ym;
        return smKey + ymKey;
    }

    match(query, item) {
        if (!query || !item) return 0;
        const q = String(query).trim().toLowerCase().replace(/^[.]/, "");
        if (!q) return 0;

        const { name, cleanName, pinyins, fullPinyin, initials, keywords } = this._normalizeItem(item);
        const spCodes = pinyins.map(p => this.toShuangpin(p)).join("");
        let baseScore = 0;

        if (name === q || cleanName === q) {
            baseScore = 360;
        } else if (name.startsWith(q) || cleanName.startsWith(q)) {
            baseScore = 310 + (10 / (cleanName.length + 1));
        } else if (q.length >= 2 && (name.includes(q) || cleanName.includes(q))) {
            baseScore = 175 + (10 / (cleanName.length + 1));
        } else if (spCodes && spCodes === q) {
            baseScore = 300;
        } else if (spCodes && spCodes.startsWith(q)) {
            baseScore = 260 + (q.length / spCodes.length) * 30;
        } else {
            baseScore = this._matchKeyword(q, keywords);
            if (!baseScore) {
                if (initials && initials === q) {
                    baseScore = 210;
                } else if (initials && initials.startsWith(q)) {
                    baseScore = 185 + (q.length / initials.length) * 20;
                } else if (fullPinyin && fullPinyin.startsWith(q) && q.length >= 3) {
                    baseScore = 170 + (q.length / fullPinyin.length) * 20;
                } else if (q.length > 2 && spCodes) {
                    const idx = spCodes.indexOf(q);
                    if (idx > 0) baseScore = 65 - Math.min(20, idx * 2);
                }
            }
        }

        return this._applyDefaultBonus(baseScore, item);
    }
}

// 4. 输入法总控调度引擎
class PinyinEngine {
    constructor(defaultSchemeId = "full_pinyin") {
        this.schemes = new Map();
        this.activeSchemeId = "full_pinyin";

        this.registerScheme("full_pinyin", new FullPinyinScheme());
        this.registerScheme("xiaohe", new XiaoheShuangpinScheme());
        this.registerScheme("microsoft", new MicrosoftShuangpinScheme());
        if (defaultSchemeId) this.setScheme(defaultSchemeId);
    }

    registerScheme(id, scheme) {
        if (scheme instanceof PinyinScheme) {
            this.schemes.set(id, scheme);
        }
    }

    setScheme(id) {
        const normalized = id === "shuangpin_xiaohe" ? "xiaohe"
            : id === "shuangpin_microsoft" ? "microsoft"
                : id;
        if (this.schemes.has(normalized)) {
            this.activeSchemeId = normalized;
            return true;
        }
        return false;
    }

    getSchemeId() {
        return this.activeSchemeId;
    }

    getActiveScheme() {
        return this.schemes.get(this.activeSchemeId) || this.schemes.get("full_pinyin");
    }

    /**
     * 计算单条文本/命令的匹配分数（用于上下文槽、列表成员、符号与命令统一打分）
     */
    score(query, item) {
        if (!query || !item) return 0;
        const q = String(query).trim().toLowerCase();
        if (!q) return 0;
        return this.getActiveScheme().match(q, item);
    }

    /**
     * 在词库中搜索匹配的命令项
     * @param {string} query 查询文本
     * @param {Array} items 词库条目数组
     * @returns {Array} 匹配并排序后的结果数组 [{ item, score }]
     */
    search(query, items) {
        if (!query || !items || !Array.isArray(items)) return [];
        const q = String(query).trim().toLowerCase();
        if (!q) return [];

        const scheme = this.getActiveScheme();
        const results = [];
        for (const item of items) {
            const score = scheme.match(q, item);
            if (score > 0) results.push({ item, score });
        }
        results.sort((a, b) => b.score - a.score);
        return results;
    }
}

if (typeof window !== "undefined") {
    window.SnapXPinyin = {
        PinyinScheme,
        FullPinyinScheme,
        XiaoheShuangpinScheme,
        MicrosoftShuangpinScheme,
        PinyinEngine,
        SCHEME_OPTIONS,
        XIAOHE_KEY_LAYOUT,
        HANZI_PINYIN_MAP,
        pinyinToXiaohe,
        textToPinyins,
        textToInitials,
        pinyinsToXiaohe,
        textToXiaohe,
        enrichPinyinMeta
    };
}

export {
    PinyinScheme,
    FullPinyinScheme,
    XiaoheShuangpinScheme,
    MicrosoftShuangpinScheme,
    PinyinEngine,
    SCHEME_OPTIONS,
    XIAOHE_KEY_LAYOUT,
    HANZI_PINYIN_MAP,
    pinyinToXiaohe,
    textToPinyins,
    textToInitials,
    pinyinsToXiaohe,
    textToXiaohe,
    enrichPinyinMeta
};

export default PinyinEngine;
