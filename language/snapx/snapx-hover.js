/**
 * SnapX 积木文档与语法信息查询系统
 * 为底部专用文档栏与桌面 Hover 提供积木参数说明与 Scratch 分类解析 (纯中文分类)
 */

const CATEGORY_MAP = {
    motion: { name: "运动", color: "#4C97FF" },
    looks: { name: "外观", color: "#9966FF" },
    sound: { name: "声音", color: "#CF63CF" },
    events: { name: "事件", color: "#FFBF00" },
    control: { name: "控制", color: "#FFAB19" },
    sensing: { name: "侦测", color: "#5CB1D6" },
    operators: { name: "运算", color: "#59C059" },
    data: { name: "变量", color: "#FF8C1A" },
    pen: { name: "画笔", color: "#0FBD8C" },
    structure: { name: "结构", color: "#5C9CE6" }
};

const CANONICAL_DOCS = [
    { id: "swift_attr", name: "读取属性", category: "sensing", template: '读取属性(.舞台, .背景编号)', detail: "读取舞台或角色属性/变量", doc: "读取目标对象属性或局部变量，例如 读取属性(\"Player\", .x坐标)、读取属性(.舞台, .背景编号) 或 读取属性(\"Player\", \"生命值\")。" },
    { id: "swift_layer_front", name: "移到最前", category: "looks", template: "移到最前()", detail: "移动到最顶层", doc: "将当前角色移动到所有角色的最前面（替代旧写法 移到最(\"front\")）。" },
    { id: "swift_layer_back", name: "移到最后", category: "looks", template: "移到最后()", detail: "移动到最底层", doc: "将当前角色移动到所有角色的最后面（替代旧写法 移到最(\"back\")）。" },
    { id: "swift_layer_fwd", name: "图层前移", category: "looks", template: "图层前移(1)", detail: "向前移动指定层数", doc: "将当前角色向前移动指定层数（替代旧写法 移动图层(\"forward\", n)）。" },
    { id: "swift_layer_bwd", name: "图层后移", category: "looks", template: "图层后移(1)", detail: "向后移动指定层数", doc: "将当前角色向后移动指定层数（替代旧写法 移动图层(\"backward\", n)）。" },
    { id: "swift_effect", name: "设置特效", category: "looks", template: "设置特效(.虚像, 50)", detail: "设置图形特效", doc: "设置角色或舞台的图形特效。可选枚举：.颜色、.鱼眼、.旋涡、.像素化、.马赛克、.亮度、.虚像。" },
    { id: "swift_change_effect", name: "改变特效", category: "looks", template: "改变特效(.颜色, 10)", detail: "增加图形特效值", doc: "按增量修改图形特效。可选枚举：.颜色、.鱼眼、.旋涡、.像素化、.马赛克、.亮度、.虚像。" },
    { id: "swift_drag", name: "设置拖动模式", category: "sensing", template: "设置拖动模式(.可拖动)", detail: "设置能否在舞台拖动角色", doc: "设置角色在舞台上是否可拖动。可选枚举：.可拖动、.不可拖动。" },
    { id: "swift_rot", name: "设置旋转方式", category: "motion", template: "设置旋转方式(.左右翻转)", detail: "设置角色旋转模式", doc: "设置角色旋转方式。可选枚举：.任意旋转、.左右翻转、.不可旋转。" },
    { id: "swift_stop", name: "停止", category: "control", template: "停止(.此脚本)", detail: "停止指定范围脚本", doc: "停止运行脚本。可选枚举：.全部、.此脚本、.其他脚本（旧写法 \"this script\" 等仍兼容）。" },
    { id: "swift_nowarp", name: "不刷新", category: "structure", template: "不刷新 定义 名称() { }", detail: "自定义积木不刷新屏幕", doc: "前置修饰符，标记自定义过程为「运行时不刷新屏幕」（替代旧尾置 [不刷新屏幕]）。" },
    { id: "swift_vis_var", name: "可见", category: "data", template: "可见 变量 得分 = 0", detail: "声明并显示舞台监视器", doc: "前置修饰符，设置变量或列表的初始舞台监视器为可见（对应隐藏修饰符为 隐藏）。" },
    { id: "swift_hid_var", name: "隐藏", category: "data", template: "隐藏 变量 得分 = 0", detail: "隐藏舞台监视器或在脚本内隐藏角色", doc: "作为声明前缀时表示隐藏该变量/列表的舞台监视器；作为动作 隐藏() 时隐藏当前角色。" },
    { id: "swift_list_append", name: "追加", category: "data", template: "列表.追加(值)", detail: "向列表末尾追加一项", doc: "成员式列表操作：列表.追加(值) 等价于 加入列表(值, \"列表\")。" },
    { id: "swift_list_insert", name: "插入", category: "data", template: "列表.插入(1, 值)", detail: "在指定位置插入项", doc: "成员式列表操作：列表.插入(位置, 值)（1 起计）等价于 插入列表项(值, 位置, \"列表\")。" },
    { id: "swift_list_delete", name: "删除", category: "data", template: "列表.删除(1)", detail: "删除指定位置项", doc: "成员式列表操作：列表.删除(位置)（1 起计）等价于 删除列表项(位置, \"列表\")。" },
    { id: "swift_list_clear", name: "清空", category: "data", template: "列表.清空()", detail: "清空列表全部项", doc: "成员式列表操作：列表.清空() 等价于 清空列表(\"列表\")。" },
    { id: "swift_list_len", name: "长度", category: "data", template: "列表.长度", detail: "读取列表项目数", doc: "成员式列表操作：列表.长度 等价于 列表长度(\"列表\")。" },
    { id: "swift_list_contains", name: "包含", category: "data", template: "列表.包含(值)", detail: "判断列表是否包含值", doc: "成员式列表操作：列表.包含(值) 等价于 列表包含(\"列表\", 值)。" },
    { id: "swift_list_find", name: "查找", category: "data", template: "列表.查找(值)", detail: "查找项首次出现位置", doc: "成员式列表操作：列表.查找(值) 等价于 查找列表编号(值, \"列表\")，未找到返回 0。" }
];

function buildCommandMap(commands) {
    const base = commands || (typeof window !== "undefined" && window.SnapXCommands && window.SnapXCommands.SNAPX_COMMANDS) || [];
    const list = [...CANONICAL_DOCS, ...base];
    const map = new Map();
    for (const cmd of list) {
        if (!map.has(cmd.name)) map.set(cmd.name, cmd);
        if (cmd.id && !map.has(cmd.id)) map.set(cmd.id, cmd);
        if (cmd.keywords) {
            for (const kw of cmd.keywords) {
                if (!map.has(kw)) {
                    map.set(kw, cmd);
                }
            }
        }
    }
    return { map, list };
}

/**
 * 根据行文本与光标词元查找匹配的指令文档
 */
function getCommandAtLine(lineContent, word) {
    if (!lineContent && !word) return null;
    const trimmed = (lineContent || "").trim();
    if (!trimmed || trimmed === "{" || trimmed === "}") return null;

    const { map, list } = buildCommandMap();

    // 1. 优先根据 word 查找
    if (word && map.has(word)) {
        return formatCommandDoc(map.get(word));
    }

    // 2. 根据行前缀/包含查找
    for (const cmd of list) {
        if (trimmed.startsWith(cmd.name) || trimmed.includes(cmd.name)) {
            return formatCommandDoc(cmd);
        }
    }

    // 3. 关键字模糊匹配
    for (const cmd of list) {
        if (cmd.keywords) {
            for (const kw of cmd.keywords) {
                if (trimmed.includes(kw)) {
                    return formatCommandDoc(cmd);
                }
            }
        }
    }

    return null;
}

function formatCommandDoc(cmd) {
    const cat = CATEGORY_MAP[cmd.category] || { name: "SnapX 积木", color: "#4C97FF" };
    return {
        id: cmd.id,
        name: cmd.name,
        category: cmd.category,
        categoryName: cat.name,
        categoryColor: cat.color,
        template: cmd.template ? cmd.template.replace(/\$\{\d+:([^}]+)\}/g, "$1").replace(/\$0/g, "") : cmd.name,
        detail: cmd.detail || "",
        doc: cmd.doc || cmd.detail || "暂无详细文档",
        initials: cmd.initials || "",
        pinyins: (cmd.pinyins || []).join(" ")
    };
}

// 导出模块
if (typeof window !== "undefined") {
    window.SnapXHover = { getCommandAtLine, CATEGORY_MAP };
}

export { getCommandAtLine, CATEGORY_MAP };
export default { getCommandAtLine, CATEGORY_MAP };
