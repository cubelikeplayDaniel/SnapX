/**
 * SnapX 菜单域与中英文双向映射（单一真相源）
 * 严格区分封闭枚举 (closed) 与混合槽 (mixed: 保留特殊值 + 动态工程资源/表达式)。
 * 英文旧值仅作为 aliases 兼容读取或 searchTerms 补全检索，不作为规范源码输出。
 */

const GRAPHIC_EFFECT_ITEMS = [
    {id: 'color', label: '颜色', native: 'COLOR', aliases: ['COLOR', 'color', '颜色'], searchTerms: ['yanse', 'ys', 'color']},
    {id: 'fisheye', label: '鱼眼', native: 'FISHEYE', aliases: ['FISHEYE', 'fisheye', '鱼眼'], searchTerms: ['yuyan', 'yy', 'fisheye']},
    {id: 'whirl', label: '旋涡', native: 'WHIRL', aliases: ['WHIRL', 'whirl', '旋涡', '漩涡'], searchTerms: ['xuanwo', 'xw', 'whirl']},
    {id: 'pixelate', label: '像素化', native: 'PIXELATE', aliases: ['PIXELATE', 'pixelate', '像素化'], searchTerms: ['xiangsuhua', 'xsh', 'pixelate']},
    {id: 'mosaic', label: '马赛克', native: 'MOSAIC', aliases: ['MOSAIC', 'mosaic', '马赛克'], searchTerms: ['masaike', 'msk', 'mosaic']},
    {id: 'brightness', label: '亮度', native: 'BRIGHTNESS', aliases: ['BRIGHTNESS', 'brightness', '亮度'], searchTerms: ['liangdu', 'ld', 'brightness']},
    {id: 'ghost', label: '虚像', native: 'GHOST', aliases: ['GHOST', 'ghost', '虚像'], searchTerms: ['xuxiang', 'xx', 'ghost']}
];

const STOP_OPTION_ITEMS = [
    {id: 'all', label: '全部', native: 'all', aliases: ['all', '全部', '全部脚本'], searchTerms: ['quanbu', 'qb', 'all']},
    {id: 'thisScript', label: '此脚本', native: 'this script', aliases: ['this script', '此脚本', '当前脚本'], searchTerms: ['cijiaoben', 'cjb', 'dangqian', 'this']},
    {id: 'otherScripts', label: '其他脚本', native: 'other scripts in sprite', aliases: ['other scripts in sprite', 'other scripts in stage', '其他脚本', '该角色的其他脚本', '舞台的其他脚本'], searchTerms: ['qita', 'qtjb', 'other']}
];

const ROTATION_STYLE_ITEMS = [
    {id: 'allAround', label: '任意旋转', native: 'all around', aliases: ['all around', '任意旋转'], searchTerms: ['renyi', 'ryxz', 'all']},
    {id: 'leftRight', label: '左右翻转', native: 'left-right', aliases: ['left-right', '左右翻转'], searchTerms: ['zuoyou', 'zyfz', 'flip']},
    {id: 'dontRotate', label: '不可旋转', native: "don't rotate", aliases: ["don't rotate", '不可旋转', '不旋转'], searchTerms: ['buke', 'bkxz', 'none']}
];

const DRAG_MODE_ITEMS = [
    {id: 'draggable', label: '可拖动', native: 'draggable', aliases: ['draggable', '可拖动'], searchTerms: ['ketuodong', 'ktd', 'draggable']},
    {id: 'notDraggable', label: '不可拖动', native: 'not draggable', aliases: ['not draggable', '不可拖动'], searchTerms: ['buke', 'bktd', 'not']}
];

const SOUND_EFFECT_ITEMS = [
    {id: 'pitch', label: '音调', native: 'PITCH', aliases: ['PITCH', 'pitch', '音调'], searchTerms: ['yindiao', 'yd', 'pitch']},
    {id: 'pan', label: '左右平衡', native: 'PAN', aliases: ['PAN', 'pan', '左右平衡', '声道平衡'], searchTerms: ['zuoyou', 'zyph', 'pan']}
];

const CURRENT_TIME_ITEMS = [
    {id: 'year', label: '年', native: 'YEAR', aliases: ['YEAR', 'year', '年'], searchTerms: ['nian', 'year']},
    {id: 'month', label: '月', native: 'MONTH', aliases: ['MONTH', 'month', '月'], searchTerms: ['yue', 'month']},
    {id: 'date', label: '日', native: 'DATE', aliases: ['DATE', 'date', '日', '日期'], searchTerms: ['ri', 'riqi', 'date']},
    {id: 'dayofweek', label: '星期', native: 'DAYOFWEEK', aliases: ['DAYOFWEEK', 'dayofweek', '星期'], searchTerms: ['xingqi', 'xq', 'week']},
    {id: 'hour', label: '时', native: 'HOUR', aliases: ['HOUR', 'hour', '时', '小时'], searchTerms: ['shi', 'xiaoshi', 'hour']},
    {id: 'minute', label: '分', native: 'MINUTE', aliases: ['MINUTE', 'minute', '分', '分钟'], searchTerms: ['fen', 'fenzhong', 'minute']},
    {id: 'second', label: '秒', native: 'SECOND', aliases: ['SECOND', 'second', '秒'], searchTerms: ['miao', 'second']}
];

const PEN_PARAM_ITEMS = [
    {id: 'color', label: '颜色', native: 'color', aliases: ['color', 'COLOR', '颜色'], searchTerms: ['yanse', 'ys', 'color']},
    {id: 'saturation', label: '饱和度', native: 'saturation', aliases: ['saturation', '饱和度'], searchTerms: ['baohedu', 'bhd', 'saturation']},
    {id: 'brightness', label: '亮度', native: 'brightness', aliases: ['brightness', '亮度'], searchTerms: ['liangdu', 'ld', 'brightness']},
    {id: 'transparency', label: '透明度', native: 'transparency', aliases: ['transparency', '透明度'], searchTerms: ['toumingdu', 'tmd', 'transparency']}
];

const COSTUME_INFO_ITEMS = [
    {id: 'number', label: '编号', native: 'number', aliases: ['number', '编号', '造型编号', '背景编号'], searchTerms: ['bianhao', 'bh', 'number']},
    {id: 'name', label: '名称', native: 'name', aliases: ['name', '名称', '造型名称', '背景名称'], searchTerms: ['mingcheng', 'mc', 'name']}
];

const KEY_SPECIAL_ITEMS = [
    {id: 'space', label: '空格', native: 'space', aliases: ['space', '空格', '空格键'], searchTerms: ['kongge', 'kg', 'space']},
    {id: 'up', label: '上箭头', native: 'up arrow', aliases: ['up arrow', '上箭头', '上移键', '上'], searchTerms: ['shang', 'sjt', 'up']},
    {id: 'down', label: '下箭头', native: 'down arrow', aliases: ['down arrow', '下箭头', '下移键', '下'], searchTerms: ['xia', 'xjt', 'down']},
    {id: 'left', label: '左箭头', native: 'left arrow', aliases: ['left arrow', '左箭头', '左移键', '左'], searchTerms: ['zuo', 'zjt', 'left']},
    {id: 'right', label: '右箭头', native: 'right arrow', aliases: ['right arrow', '右箭头', '右移键', '右'], searchTerms: ['you', 'yjt', 'right']},
    {id: 'any', label: '任意键', native: 'any', aliases: ['any', '任意键', '任意'], searchTerms: ['renyi', 'ryj', 'any']}
];

const GOTO_SPECIAL_ITEMS = [
    {id: 'mouse', label: '鼠标指针', native: '_mouse_', aliases: ['_mouse_', '鼠标', '鼠标指针'], searchTerms: ['shubiao', 'sb', 'mouse']},
    {id: 'random', label: '随机位置', native: '_random_', aliases: ['_random_', '随机', '随机位置'], searchTerms: ['suiji', 'sj', 'random']}
];

const TOUCHING_SPECIAL_ITEMS = [
    {id: 'mouse', label: '鼠标指针', native: '_mouse_', aliases: ['_mouse_', '鼠标', '鼠标指针'], searchTerms: ['shubiao', 'sb', 'mouse']},
    {id: 'edge', label: '舞台边缘', native: '_edge_', aliases: ['_edge_', '边缘', '舞台边缘'], searchTerms: ['bianyuan', 'by', 'edge']}
];

const CLONE_SPECIAL_ITEMS = [
    {id: 'myself', label: '自己', native: '_myself_', aliases: ['_myself_', 'myself', '自己', '自身'], searchTerms: ['ziji', 'zj', 'myself']}
];

export const SNAPX_MENUS = {
    graphicEffect: {kind: 'closed', label: '图形特效', items: GRAPHIC_EFFECT_ITEMS},
    stopOption: {kind: 'closed', label: '停止范围', items: STOP_OPTION_ITEMS},
    rotationStyle: {kind: 'closed', label: '旋转方式', items: ROTATION_STYLE_ITEMS},
    dragMode: {kind: 'closed', label: '拖动模式', items: DRAG_MODE_ITEMS},
    soundEffect: {kind: 'closed', label: '声音特效', items: SOUND_EFFECT_ITEMS},
    currentTime: {kind: 'closed', label: '当前时间项', items: CURRENT_TIME_ITEMS},
    penParam: {kind: 'closed', label: '画笔参数', items: PEN_PARAM_ITEMS},
    costumeInfo: {kind: 'closed', label: '造型/背景信息', items: COSTUME_INFO_ITEMS},
    keyOption: {kind: 'mixed', label: '按键', specials: KEY_SPECIAL_ITEMS},
    gotoTarget: {kind: 'mixed', label: '移动目标', resource: 'sprite', specials: GOTO_SPECIAL_ITEMS},
    touchingTarget: {kind: 'mixed', label: '碰撞目标', resource: 'sprite', specials: TOUCHING_SPECIAL_ITEMS},
    cloneTarget: {kind: 'mixed', label: '克隆目标', resource: 'sprite', specials: CLONE_SPECIAL_ITEMS}
};

function getEntries(menuId) {
    const menu = SNAPX_MENUS[menuId];
    if (!menu) return [];
    return menu.items || menu.specials || [];
}

/**
 * 解析菜单输入为原生 Scratch 值。
 * - 支持 Swift 风格前导点枚举（如 `.虚像`、`.随机位置`、`.右箭头`）
 * - 支持带/不带引号的历史中文或英文别名
 * @returns {{native: string, item: object|null, dotSyntax: boolean, recognized: boolean}}
 */
export function resolveMenuValue(menuId, rawInput, {strictClosed = false} = {}) {
    const menu = SNAPX_MENUS[menuId];
    const trimmed = String(rawInput ?? '').trim();
    const dotSyntax = /^\.[a-zA-Z_\u3400-\u9fff][a-zA-Z0-9_\u3400-\u9fff]*$/.test(trimmed);
    const isQuoted = (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
        (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
        (trimmed.startsWith('“') && trimmed.endsWith('”'));
    const unquoted = dotSyntax ? trimmed.slice(1) : (isQuoted ? trimmed.slice(1, -1) : trimmed);
    const entries = getEntries(menuId);
    for (const item of entries) {
        if (unquoted === item.label || unquoted === item.native || item.aliases.includes(unquoted)) {
            return {native: item.native, item, dotSyntax, recognized: true};
        }
    }
    if (menu?.kind === 'closed' && !dotSyntax) {
        // Case-insensitive match for closed enums (e.g. "color" vs "COLOR")
        const lower = unquoted.toLowerCase();
        for (const item of entries) {
            if (item.native.toLowerCase() === lower || item.aliases.some(a => a.toLowerCase() === lower)) {
                return {native: item.native, item, dotSyntax, recognized: true};
            }
        }
    }
    if (strictClosed && menu?.kind === 'closed') {
        return {native: unquoted, item: null, dotSyntax, recognized: false};
    }
    return {native: unquoted, item: null, dotSyntax, recognized: false};
}

/**
 * 将原生 Scratch 枚举值反解为 Swift 风格规范中文 `.枚举`。
 */
export function formatCanonicalEnum(menuId, nativeValue) {
    const val = String(nativeValue ?? '');
    const entries = getEntries(menuId);
    for (const item of entries) {
        if (item.native === val || item.native.toLowerCase() === val.toLowerCase()) {
            return `.${item.label}`;
        }
    }
    return null;
}

/**
 * 获取某菜单域的规范中文标签列表（用于诊断提示与补全）。
 */
export function listCanonicalMenuLabels(menuId) {
    return getEntries(menuId).map(item => `.${item.label}`);
}

/**
 * 为补全引擎返回某菜单域的结构化候选项（不含底层英文值作为插入文本）。
 */
export function getMenuCompletionItems(menuId) {
    return getEntries(menuId).map(item => ({
        insertText: `.${item.label}`,
        label: `.${item.label}`,
        detail: `${SNAPX_MENUS[menuId]?.label || menuId}`,
        searchTerms: [item.label, ...item.searchTerms, item.native]
    }));
}
