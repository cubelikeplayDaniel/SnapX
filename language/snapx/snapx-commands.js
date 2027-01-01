/**
 * SnapX 全量积木词库、拼音音节定义与 Monaco Snippet 模板
 * 涵盖 Scratch 8 大类积木分类、舞台/角色属性声明、DSL 现代精简语法与全量数值量 Reporter
 */

const CATEGORY_COLORS = {
    motion: "#4C97FF",      // 运动 - 蓝
    looks: "#9966FF",       // 外观 - 紫
    sound: "#CF63CF",       // 声音 - 玫红
    events: "#FFBF00",      // 事件 - 黄
    control: "#FFAB19",     // 控制 - 橙
    sensing: "#5CB1D6",     // 侦测 - 浅蓝
    operators: "#59C059",   // 运算 - 绿
    data: "#FF8C1A",        // 变量/列表 - 深橙
    pen: "#0FBD8C",         // 画笔 - 碧绿
    structure: "#5C9CE6"    // 结构定义 - 灰蓝
};

const CATEGORY_NAMES = {
    motion: "运动",
    looks: "外观",
    sound: "声音",
    events: "事件",
    control: "控制",
    sensing: "侦测",
    operators: "运算",
    data: "变量",
    pen: "画笔",
    structure: "结构"
};

const SNAPX_COMMANDS = [
    // ========== 1. 结构与属性声明 (Structure & Properties) ==========
    {
        id: "struct_stage",
        name: "舞台",
        category: "structure",
        pinyins: ["wu", "tai"],
        initials: "wt",
        keywords: ["舞台", "wutai", "stage"],
        template: "舞台 {\n    $0\n}",
        detail: "定义舞台与全局背景脚本",
        doc: "### 舞台块 (Stage)\n包含全局背景、全局变量与舞台全局广播处理。",
        isDefault: true
    },
    {
        id: "struct_sprite",
        name: "角色",
        category: "structure",
        pinyins: ["jue", "se"],
        initials: "js",
        keywords: ["角色", "juese", "sprite", "actor"],
        template: "角色 ${1:角色1} {\n    $0\n}",
        detail: "定义独立角色的造型、声音与行为脚本",
        doc: "### 角色块 (Sprite)\n包含该角色的私有变量、造型列表以及事件监听脚本。",
        isDefault: true
    },
    {
        id: "struct_function",
        name: "函数",
        category: "structure",
        pinyins: ["han", "shu"],
        initials: "hs",
        keywords: ["函数", "定义", "hanshu", "dingyi", "def", "func"],
        template: "函数 ${1:我的函数}(${2:参数1}) {\n    $0\n}",
        detail: "自定义可复用函数 (Custom Block)",
        doc: "### 自定义函数 (Function)\n支持接收参数、带返回值与无刷新屏幕快速运行。",
        isDefault: true
    },
    {
        id: "prop_backdrop",
        name: "背景: \"背景1\"",
        category: "looks",
        pinyins: ["bei", "jing"],
        initials: "bj",
        keywords: ["背景", "beijing", "bg", "backdrop", "background"],
        template: "背景: \"${1:背景1}\"",
        detail: "声明舞台当前背景图片/造型",
        doc: "### 背景: \"背景名\"\n设置舞台默认渲染的背景造型。",
        isDefault: true
    },
    {
        id: "prop_costume",
        name: "造型: \"造型1\"",
        category: "looks",
        pinyins: ["zao", "xing"],
        initials: "zx",
        keywords: ["造型", "zaoxing", "costume", "look"],
        template: "造型: \"${1:造型1}\"",
        detail: "声明角色初始造型",
        doc: "### 造型: \"造型名\"\n设置角色默认造型。",
        isDefault: true
    },
    {
        id: "prop_coord",
        name: "坐标: (0, 0)",
        category: "motion",
        pinyins: ["zuo", "biao"],
        initials: "zb",
        keywords: ["坐标", "zuobiao", "pos", "position", "xy"],
        template: "坐标: (${1:0}, ${2:0})",
        detail: "设置角色初始坐标位置 (x, y)",
        doc: "### 坐标: (x, y)\n设置角色初始坐标。",
        isDefault: true
    },
    {
        id: "prop_size",
        name: "大小: 100",
        category: "looks",
        pinyins: ["da", "xiao"],
        initials: "dx",
        keywords: ["大小", "daxiao", "size", "scale"],
        template: "大小: ${1:100}",
        detail: "设置角色初始缩放百分比",
        doc: "### 大小: 百分比\n100 为原始尺寸。",
        isDefault: true
    },
    {
        id: "prop_direction",
        name: "方向: 90",
        category: "motion",
        pinyins: ["fang", "xiang"],
        initials: "fx",
        keywords: ["方向", "fangxiang", "direction", "angle"],
        template: "方向: ${1:90}",
        detail: "设置角色初始朝向角度 (90为向右)",
        doc: "### 方向: 角度\n0度向上，90度向右，180度向下，-90度向左。",
        isDefault: true
    },
    {
        id: "prop_visible",
        name: "可见: 真",
        category: "looks",
        pinyins: ["ke", "jian"],
        initials: "kj",
        keywords: ["可见", "显示", "kejian", "xianshi", "kj", "xs", "visible", "show"],
        template: "可见: ${1:真}",
        detail: "设置角色初始可见状态 (真/假)",
        doc: "### 可见: 真/假\n控制初始显示与隐藏。",
        isDefault: true
    },
    {
        id: "prop_draggable",
        name: "可拖拽: 假",
        category: "looks",
        pinyins: ["ke", "tuo", "zhuai"],
        initials: "ktz",
        keywords: ["可拖拽", "拖拽", "ketuozhuai", "ktz", "draggable", "drag"],
        template: "可拖拽: ${1:假}",
        detail: "设置角色在舞台上是否可被鼠标拖拽",
        doc: "### 可拖拽: 真/假\n控制角色在播放时的拖拽交互行为。",
        isDefault: true
    },
    {
        id: "prop_rotationstyle",
        name: "旋转方式: \"左右翻转\"",
        category: "motion",
        pinyins: ["xuan", "zhuan", "fang", "shi"],
        initials: "xzfs",
        keywords: ["旋转方式", "左右翻转", "不可旋转", "任意旋转", "xuanzhuan", "xzfs", "rotation"],
        template: "旋转方式: \"${1|左右翻转,任意旋转,不可旋转|}\"",
        detail: "设置角色的旋转模式",
        doc: "### 旋转方式: \"左右翻转\" | \"任意旋转\" | \"不可旋转\"\n控制角色转向时的视觉呈现方式。",
        isDefault: true
    },
    {
        id: "prop_layer",
        name: "图层: 1",
        category: "looks",
        pinyins: ["tu", "ceng"],
        initials: "tc",
        keywords: ["图层", "层级", "tuceng", "layer", "zindex"],
        template: "图层: ${1:1}",
        detail: "声明角色的初始图层顺序",
        doc: "### 图层: 层数\n设置角色的图层深度。",
        isDefault: true
    },
    {
        id: "prop_variable",
        name: "变量: \"我的变量\" = 0",
        category: "data",
        pinyins: ["bian", "liang"],
        initials: "bl",
        keywords: ["变量", "声明变量", "bianliang", "var", "variable"],
        template: "变量: \"${1:我的变量}\" = ${2:0}",
        detail: "声明变量与初始值",
        doc: "### 变量: \"变量名\" = 初值\n定义并初始化变量。",
        isDefault: true
    },
    {
        id: "prop_list",
        name: "列表: \"我的列表\" = []",
        category: "data",
        pinyins: ["lie", "biao"],
        initials: "lb",
        keywords: ["列表", "声明列表", "liebiao", "list", "array"],
        template: "列表: \"${1:我的列表}\" = [${2}]",
        detail: "声明列表数组",
        doc: "### 列表: \"列表名\" = [初始项]\n定义并初始化列表。",
        isDefault: true
    },

    // ========== 2. 变量与赋值 (Data & Assignment) - 默认语法优先 ==========
    {
        id: "data_assign_direct",
        name: "变量 = 值",
        category: "data",
        pinyins: ["bian", "liang"],
        initials: "bl",
        keywords: ["变量", "赋值", "bianliang", "bl", "fuzhi", "var", "="],
        template: "${1:变量} = ${2:0}",
        detail: "给变量赋值 (现代精简默认语法)",
        doc: "### 变量 = 值\n现代精炼赋值语法。",
        isDefault: true
    },
    {
        id: "data_setvariableto",
        name: "设 变量 = 值",
        category: "data",
        pinyins: ["she", "bian", "liang"],
        initials: "sbl",
        keywords: ["设", "赋值", "变量", "she", "fuzhi", "bianliang", "sbl", "bl", "s", "set", "var"],
        template: "设 ${1:变量} = ${2:0}",
        detail: "给变量赋值 (经典语法)",
        doc: "### 设 变量 = 值\n设置全局或私有变量的值。",
        isDefault: false
    },
    {
        id: "data_changevariableby",
        name: "改变 变量",
        category: "data",
        pinyins: ["gai", "bian", "bian", "liang"],
        initials: "gbbl",
        keywords: ["改变", "自增", "增加", "gaibian", "zizeng", "gbbl", "gb", "change"],
        template: "${1:得分} += ${2:1}",
        detail: "在变量原值基础上增减数值",
        doc: "### 改变(变量, 增加: 增量)\n变量自增或自减。",
        isDefault: true
    },
    {
        id: "data_addtolist",
        name: "添加到列表",
        category: "data",
        pinyins: ["tian", "jia", "dao", "lie", "biao"],
        initials: "tjdlb",
        keywords: ["添加", "列表", "插入", "tianjia", "liebiao", "tjdlb", "lb", "push", "add"],
        template: "${1:列表1}.追加(\"${2:项}\")",
        detail: "向列表末尾追加新元素",
        doc: "### 添加到列表(项, 列表: 列表名)\n数组末尾追加。",
        isDefault: true
    },
    {
        id: "data_deletealloflist",
        name: "清空列表",
        category: "data",
        pinyins: ["qing", "kong", "lie", "biao"],
        initials: "qklb",
        keywords: ["清空", "清空列表", "重置", "qingkong", "liebiao", "qklb", "clear"],
        template: "${1:列表1}.清空()",
        detail: "清空指定列表中的所有元素",
        doc: "### 清空列表(列表名)\n清空全部项。",
        isDefault: true
    },

    // ========== 3. 全量数值量与数据 Reporter (在补全中保留原生 Scratch 分类，在高亮中统一绿色数值着色) ==========
    {
        id: "reporter_x_pos",
        name: "x坐标",
        category: "motion",
        pinyins: ["x", "zuo", "biao"],
        initials: "xzb",
        keywords: ["x坐标", "横坐标", "x", "zuobiao", "xzb", "posx"],
        template: "x坐标",
        detail: "获取角色当前的横坐标 (数值量)",
        doc: "### x坐标\n当前角色的舞台水平坐标值 [-240, 240]。",
        isDefault: true
    },
    {
        id: "reporter_y_pos",
        name: "y坐标",
        category: "motion",
        pinyins: ["y", "zuo", "biao"],
        initials: "yzb",
        keywords: ["y坐标", "纵坐标", "y", "zuobiao", "yzb", "posy"],
        template: "y坐标",
        detail: "获取角色当前的纵坐标 (数值量)",
        doc: "### y坐标\n当前角色的舞台垂直坐标值 [-180, 180]。",
        isDefault: true
    },
    {
        id: "reporter_direction",
        name: "方向",
        category: "motion",
        pinyins: ["fang", "xiang"],
        initials: "fx",
        keywords: ["方向", "角度", "朝向", "fangxiang", "fx", "dir"],
        template: "方向",
        detail: "获取角色当前的角度朝向 (数值量)",
        doc: "### 方向\n角色当前角度 (-179 到 180)。",
        isDefault: true
    },
    {
        id: "reporter_size",
        name: "大小",
        category: "looks",
        pinyins: ["da", "xiao"],
        initials: "dx",
        keywords: ["大小", "缩放比例", "daxiao", "dx", "size"],
        template: "大小",
        detail: "获取角色当前的缩放比例 (数值量)",
        doc: "### 大小\n当前角色尺寸百分比 (默认 100)。",
        isDefault: true
    },
    {
        id: "reporter_costumenumber",
        name: "造型编号",
        category: "looks",
        pinyins: ["zao", "xing", "bian", "hao"],
        initials: "zxbh",
        keywords: ["造型编号", "造型序号", "zaoxing", "bianhao", "zxbh"],
        template: "造型编号",
        detail: "获取角色当前造型的序号 (1-based 数值量)",
        doc: "### 造型编号\n当前角色造型列表中的序号。",
        isDefault: true
    },
    {
        id: "reporter_costumename",
        name: "造型名称",
        category: "looks",
        pinyins: ["zao", "xing", "ming", "cheng"],
        initials: "zxmc",
        keywords: ["造型名称", "造型名字", "zaoxing", "mingcheng", "zxmc"],
        template: "造型名称",
        detail: "获取角色当前造型的名字字符串",
        doc: "### 造型名称\n当前激活的造型名称。",
        isDefault: true
    },
    {
        id: "reporter_backdropnumber",
        name: "背景编号",
        category: "looks",
        pinyins: ["bei", "jing", "bian", "hao"],
        initials: "bjbh",
        keywords: ["背景编号", "背景序号", "beijing", "bianhao", "bjbh"],
        template: "背景编号",
        detail: "获取舞台当前背景的序号 (1-based 数值量)",
        doc: "### 背景编号\n当前舞台激活的背景序号。",
        isDefault: true
    },
    {
        id: "reporter_backdropname",
        name: "背景名称",
        category: "looks",
        pinyins: ["bei", "jing", "ming", "cheng"],
        initials: "bjmc",
        keywords: ["背景名称", "背景名字", "beijing", "mingcheng", "bjmc"],
        template: "背景名称",
        detail: "获取舞台当前背景的名字字符串",
        doc: "### 背景名称\n当前舞台激活的背景名称。",
        isDefault: true
    },
    {
        id: "reporter_volume",
        name: "音量",
        category: "sound",
        pinyins: ["yin", "liang"],
        initials: "yl",
        keywords: ["音量", "声音大小", "yinliang", "yl", "vol"],
        template: "音量",
        detail: "获取角色当前音频输出音量 (数值量 0-100)",
        doc: "### 音量\n当前音量大小百分比。",
        isDefault: true
    },
    {
        id: "reporter_mousex",
        name: "鼠标x坐标",
        category: "sensing",
        pinyins: ["shu", "biao", "x", "zuo", "biao"],
        initials: "sbxzb",
        keywords: ["鼠标x", "鼠标坐标", "shubiao", "sbxzb", "mousex"],
        template: "鼠标x坐标",
        detail: "获取鼠标指针在舞台上的横坐标 (数值量)",
        doc: "### 鼠标x坐标\n鼠标当前舞台 X 坐标。",
        isDefault: true
    },
    {
        id: "reporter_mousey",
        name: "鼠标y坐标",
        category: "sensing",
        pinyins: ["shu", "biao", "y", "zuo", "biao"],
        initials: "sbyzb",
        keywords: ["鼠标y", "鼠标坐标", "shubiao", "sbyzb", "mousey"],
        template: "鼠标y坐标",
        detail: "获取鼠标指针在舞台上的纵坐标 (数值量)",
        doc: "### 鼠标y坐标\n鼠标当前舞台 Y 坐标。",
        isDefault: true
    },
    {
        id: "reporter_timer",
        name: "计时器",
        category: "sensing",
        pinyins: ["ji", "shi", "qi"],
        initials: "jsq",
        keywords: ["计时器", "时间", "jishiqi", "jsq", "timer"],
        template: "计时器",
        detail: "获取从启动或重置以来的秒数 (数值量)",
        doc: "### 计时器\n高精度计时器秒数。",
        isDefault: true
    },
    {
        id: "reporter_loudness",
        name: "响度",
        category: "sensing",
        pinyins: ["xiang", "du"],
        initials: "xd",
        keywords: ["响度", "麦克风", "音量输入", "xiangdu", "xd", "loudness"],
        template: "响度",
        detail: "获取麦克风输入响度 (数值量 0-100)",
        doc: "### 响度\n麦克风音量大小。",
        isDefault: true
    },
    {
        id: "reporter_answer",
        name: "回答",
        category: "sensing",
        pinyins: ["hui", "da"],
        initials: "hd",
        keywords: ["回答", "输入内容", "huida", "hd", "answer"],
        template: "回答",
        detail: "获取用户在询问框输入的文本内容",
        doc: "### 回答\n上一条询问积木的用户输入字符串。",
        isDefault: true
    },
    {
        id: "reporter_listlength",
        name: "列表长度",
        category: "data",
        pinyins: ["lie", "biao", "chang", "du"],
        initials: "lbcd",
        keywords: ["列表长度", "数组长度", "liebiao", "changdu", "lbcd", "length"],
        template: "${1:列表1}.长度",
        detail: "获取指定列表包含的元素个数 (数值量)",
        doc: "### 列表长度(列表名)\n返回数组长度。",
        isDefault: true
    },
    {
        id: "reporter_itemoflist",
        name: "列表项",
        category: "data",
        pinyins: ["lie", "biao", "xiang"],
        initials: "lbx",
        keywords: ["列表项", "获取项", "liebiao", "xiang", "lbx", "item"],
        template: "${1:列表1}[${2:1}]",
        detail: "获取列表指定 1-based 索引处的项",
        doc: "### 列表项(索引, 列表: 列表名)\n获取列表中指定位置的数据。",
        isDefault: true
    },

    // ========== 4. 事件 (Events) ==========
    {
        id: "event_whenflagclicked",
        name: "当 绿旗被点击",
        category: "events",
        pinyins: ["dang", "lv", "qi", "bei", "dian", "ji"],
        initials: "dlqbdj",
        keywords: ["绿旗", "点击", "开始", "lvqi", "dianji", "kaishi", "dlq", "lq", "danglq", "danglvqi", "flag"],
        template: "当 绿旗被点击 {\n    $0\n}",
        detail: "当项目启动绿旗被点击时触发",
        doc: "### 当 绿旗被点击\n项目的最常用入口事件。点击顶部绿色旗帜运行。",
        isDefault: true
    },
    {
        id: "event_whenkeypressed",
        name: "当 按下键",
        category: "events",
        pinyins: ["dang", "an", "xia", "jian"],
        initials: "daxj",
        keywords: ["按键", "按下", "空格", "anjian", "anxia", "kongge", "aj", "ax", "daj", "key"],
        template: "当 按下键(${1:.空格}) {\n    $0\n}",
        detail: "当键盘特定按键被按下时触发",
        doc: "### 当 按下键(键名)\n空格用 \"space\"；方向键用 \"up arrow\", \"down arrow\", \"left arrow\", \"right arrow\"；任意键用 \"any\"。也支持 \"a\"-\"z\", \"0\"-\"9\"。",
        isDefault: true
    },
    {
        id: "event_whenthisspriteclicked",
        name: "当 角色被点击",
        category: "events",
        pinyins: ["dang", "jue", "se", "bei", "dian", "ji"],
        initials: "djsbdj",
        keywords: ["角色", "点击", "juese", "dianji", "js", "dj", "djs", "click"],
        template: "当 角色被点击 {\n    $0\n}",
        detail: "当鼠标指针点击当前角色时触发",
        doc: "### 当 角色被点击\n用户在舞台上点击当前角色时执行。",
        isDefault: true
    },
    {
        id: "event_whenbackdropswitchesto",
        name: "当 背景换成",
        category: "events",
        pinyins: ["dang", "bei", "jing", "huan", "cheng"],
        initials: "dbjhc",
        keywords: ["背景切换", "换背景", "beijing", "huancheng", "bj", "dbj", "backdrop"],
        template: "当 背景换成(\"${1:背景1}\") {\n    $0\n}",
        detail: "当舞台背景切换至指定名称时触发",
        doc: "### 当 背景换成(背景名)\n场景切换时执行对应逻辑。",
        isDefault: true
    },
    {
        id: "event_whenbroadcastreceived",
        name: "当 收到消息",
        category: "events",
        pinyins: ["dang", "shou", "dao", "xiao", "xi"],
        initials: "dsdxx",
        keywords: ["收到广播", "消息", "shoudao", "guangbo", "gb", "dsd", "broadcast", "receive"],
        template: "当 收到广播(\"${1:消息1}\") {\n    $0\n}",
        detail: "当收到全局广播信号时触发",
        doc: "### 当 收到广播(消息名)\n跨角色、跨舞台通信的核心机制。",
        isDefault: true
    },
    {
        id: "event_broadcast",
        name: "广播",
        category: "events",
        pinyins: ["guang", "bo"],
        initials: "gb",
        keywords: ["广播", "发送消息", "guangbo", "gb", "g", "broadcast", "emit"],
        template: "广播(\"${1:消息1}\")",
        detail: "向所有角色和舞台异步发送广播消息",
        doc: "### 广播(消息名)\n触发所有监听该广播的事件脚本。",
        isDefault: true
    },
    {
        id: "event_broadcastandwait",
        name: "广播并等待",
        category: "events",
        pinyins: ["guang", "bo", "bing", "deng", "dai"],
        initials: "gbbdd",
        keywords: ["广播等待", "同步广播", "guangbo", "dengdai", "gbdd", "broadcastandwait"],
        template: "广播并等待(\"${1:消息1}\")",
        detail: "发送广播并挂起，直到所有接收脚本执行完成",
        doc: "### 广播并等待(消息名)\n同步消息通信，等待接收方完成响应。",
        isDefault: true
    },

    // ========== 5. 运动 (Motion) ==========
    {
        id: "motion_movesteps",
        name: "移动",
        category: "motion",
        pinyins: ["yi", "dong"],
        initials: "yd",
        keywords: ["移动", "走", "yidong", "yd", "y", "move", "steps"],
        template: "移动(${1:10})",
        detail: "沿当前面向方向前进指定步数",
        doc: "### 移动(步数) 步\n角色按当前角度前进或后退。",
        isDefault: true
    },
    {
        id: "motion_gotoxy",
        name: "移到",
        category: "motion",
        pinyins: ["yi", "dao"],
        initials: "yd",
        keywords: ["移到", "坐标", "定位", "yidao", "yd", "y", "goto", "pos"],
        template: "移到(${1:0}, ${2:0})",
        detail: "瞬间将角色移动到舞台坐标 (x, y)",
        doc: "### 移到(x, y)\n直接改变角色的舞台绝对坐标。",
        isDefault: true
    },
    {
        id: "motion_turnright",
        name: "右转",
        category: "motion",
        pinyins: ["you", "zhuan"],
        initials: "yz",
        keywords: ["右转", "顺时针", "旋转", "youzhuan", "yz", "turnright"],
        template: "右转(${1:15})",
        detail: "顺时针旋转指定度数",
        doc: "### 右转(度数) 度\n角色顺时针旋转角度。",
        isDefault: true
    },
    {
        id: "motion_turnleft",
        name: "左转",
        category: "motion",
        pinyins: ["zuo", "zhuan"],
        initials: "zz",
        keywords: ["左转", "逆时针", "zuozhuan", "zz", "turnleft"],
        template: "左转(${1:15})",
        detail: "逆时针旋转指定度数",
        doc: "### 左转(度数) 度\n角色逆时针旋转角度。",
        isDefault: true
    },
    {
        id: "motion_pointtowards",
        name: "面向角色",
        category: "motion",
        pinyins: ["mian", "xiang", "jue", "se"],
        initials: "mxjs",
        keywords: ["面向角色", "朝向", "目标", "mianxiangjuese", "mxjs", "pointtowards"],
        template: "面向角色(${1:.鼠标指针})",
        detail: "朝向鼠标、指定角色或变量中的角色名",
        doc: "### 面向角色(目标)\n固定角色写 面向角色(\"灯塔\")，动态角色写 面向角色([目标])。指定角度用 面向([角度])。",
        isDefault: true
    },
    {
        id: "motion_pointindirection",
        name: "面向",
        category: "motion",
        pinyins: ["mian", "xiang"],
        initials: "mx",
        keywords: ["面向", "方向", "朝向", "mianxiang", "fangxiang", "mx", "fx", "point"],
        template: "面向(${1:90})",
        detail: "设置角色绝对朝向 (0上, 90右, 180下, -90左)",
        doc: "### 面向(角度) 方向\n设置角色的运动方向。",
        isDefault: true
    },
    {
        id: "motion_setx_direct",
        name: "x坐标 = 值",
        category: "motion",
        pinyins: ["x", "zuo", "biao"],
        initials: "xzb",
        keywords: ["x坐标", "横坐标", "x", "zuobiao", "xzb", "setx"],
        template: "x坐标 = ${1:0}",
        detail: "设置角色绝对横坐标 (现代精简默认语法)",
        doc: "### x坐标 = 值\n直接设置水平坐标。",
        isDefault: true
    },
    {
        id: "motion_setx",
        name: "设置x",
        category: "motion",
        pinyins: ["she", "zhi", "x"],
        initials: "szx",
        keywords: ["x设为", "横坐标", "x", "setx", "szx"],
        template: "设置x(${1:0})",
        detail: "设置角色的绝对横坐标 (函数式写法)",
        doc: "### 设置x(数值)\n重设水平位置。",
        isDefault: false
    },
    {
        id: "motion_changexby",
        name: "改变x",
        category: "motion",
        pinyins: ["gai", "bian", "x"],
        initials: "gbx",
        keywords: ["x增加", "横坐标", "x", "changex"],
        template: "改变x(${1:10})",
        detail: "角色横坐标增减指定量",
        doc: "### 改变x(数值)\n水平移动角色。",
        isDefault: true
    },
    {
        id: "motion_sety_direct",
        name: "y坐标 = 值",
        category: "motion",
        pinyins: ["y", "zuo", "biao"],
        initials: "yzb",
        keywords: ["y坐标", "纵坐标", "y", "zuobiao", "yzb", "sety"],
        template: "y坐标 = ${1:0}",
        detail: "设置角色绝对纵坐标 (现代精简默认语法)",
        doc: "### y坐标 = 值\n直接设置垂直坐标。",
        isDefault: true
    },
    {
        id: "motion_sety",
        name: "设置y",
        category: "motion",
        pinyins: ["she", "zhi", "y"],
        initials: "szy",
        keywords: ["y设为", "纵坐标", "y", "sety", "szy"],
        template: "设置y(${1:0})",
        detail: "设置角色的绝对纵坐标 (函数式写法)",
        doc: "### 设置y(数值)\n重设垂直位置。",
        isDefault: false
    },
    {
        id: "motion_changeyby",
        name: "改变y",
        category: "motion",
        pinyins: ["gai", "bian", "y"],
        initials: "gby",
        keywords: ["y增加", "纵坐标", "y", "changey"],
        template: "改变y(${1:10})",
        detail: "角色纵坐标增减指定量",
        doc: "### 改变y(数值)\n垂直移动角色。",
        isDefault: true
    },
    {
        id: "motion_ifonedgebounce",
        name: "碰到边缘就反弹",
        category: "motion",
        pinyins: ["peng", "dao", "bian", "yuan", "jiu", "fan", "tan"],
        initials: "pdbyjft",
        keywords: ["边缘", "反弹", "碰到边缘", "pengdao", "bianyuan", "fantan", "by", "pd", "ft", "bounce"],
        template: "碰到边缘就反弹()",
        detail: "如果角色触及舞台边界，自动按反射角反弹",
        doc: "### 碰到边缘就反弹\n自动检测角色边缘碰撞并根据法线翻转运动角度。",
        isDefault: true
    },

    // ========== 6. 外观 (Looks) ==========
    {
        id: "looks_say",
        name: "说",
        category: "looks",
        pinyins: ["shuo"],
        initials: "s",
        keywords: ["说", "说话", "气泡", "shuo", "shuohua", "s", "say"],
        template: "说(\"${1:你好！}\")",
        detail: "在角色上方显示对话气泡",
        doc: "### 说(内容)\n持续显示说话气泡直到被覆盖或清空。",
        isDefault: true
    },
    {
        id: "looks_sayforsecs",
        name: "说(秒)",
        category: "looks",
        pinyins: ["shuo", "miao"],
        initials: "sm",
        keywords: ["说", "秒", "定时说话", "shuo", "miao", "sm", "sayforsecs"],
        template: "说(\"${1:你好！}\", ${2:2})",
        detail: "显示对话气泡指定秒数后自动消失",
        doc: "### 说(内容, 秒数) 秒\n阻塞指定时间后关闭气泡。",
        isDefault: true
    },
    {
        id: "looks_think",
        name: "思考",
        category: "looks",
        pinyins: ["si", "kao"],
        initials: "sk",
        keywords: ["思考", "想", "气泡", "sikao", "xiang", "sk", "think"],
        template: "思考(\"${1:嗯……}\")",
        detail: "在角色上方显示思考气泡 (圆点气泡)",
        doc: "### 思考(内容)\n显示思考气泡。",
        isDefault: true
    },
    {
        id: "looks_switchcostumeto",
        name: "换成造型",
        category: "looks",
        pinyins: ["huan", "cheng", "zao", "xing"],
        initials: "hczx",
        keywords: ["换造型", "造型", "切换", "huancheng", "zaoxing", "hczx", "zx", "costume"],
        template: "换成造型(\"${1:造型1}\")",
        detail: "切换当前角色的外观造型",
        doc: "### 换成(造型名) 造型\n改变角色的视觉贴图。",
        isDefault: true
    },
    {
        id: "looks_nextcostume",
        name: "下一个造型",
        category: "looks",
        pinyins: ["xia", "yi", "ge", "zao", "xing"],
        initials: "xygzx",
        keywords: ["下一个造型", "换造型", "xiayige", "zaoxing", "xyg", "zx", "nextcostume"],
        template: "下一个造型()",
        detail: "轮换至当前角色的下一个造型 (循环)",
        doc: "### 下一个造型\n快速实现角色帧动画。",
        isDefault: true
    },
    {
        id: "looks_show",
        name: "显示",
        category: "looks",
        pinyins: ["xian", "shi"],
        initials: "xs",
        keywords: ["显示", "出现", "可见", "xianshi", "xs", "x", "show"],
        template: "显示()",
        detail: "将隐藏的角色重新显示在舞台上",
        doc: "### 显示\n恢复角色的舞台渲染。",
        isDefault: true
    },
    {
        id: "looks_hide",
        name: "隐藏",
        category: "looks",
        pinyins: ["yin", "cang"],
        initials: "yc",
        keywords: ["隐藏", "消失", "不显示", "yincang", "yc", "y", "hide"],
        template: "隐藏()",
        detail: "隐藏角色 (保持脚本执行与物理坐标)",
        doc: "### 隐藏\n隐藏角色的视觉图形。",
        isDefault: true
    },
    {
        id: "looks_setsizeto",
        name: "将大小设为",
        category: "looks",
        pinyins: ["she", "zhi", "da", "xiao"],
        initials: "szdx",
        keywords: ["大小设为", "设置大小", "daxiao", "size", "jdxsw"],
        template: "设置大小(${1:100})",
        detail: "设置角色的缩放比例百分比",
        doc: "### 将大小设为(百分比)\n改变角色渲染尺寸。",
        isDefault: true
    },

    // ========== 7. 声音 (Sound) ==========
    {
        id: "sound_play",
        name: "播放声音",
        category: "sound",
        pinyins: ["bo", "fang", "sheng", "yin"],
        initials: "bfsy",
        keywords: ["声音", "播放", "音效", "bofang", "shengyin", "yinxiao", "bf", "sy", "bfsy", "b", "sound", "play"],
        template: "播放声音(\"${1:喵}\")",
        detail: "异步开始播放指定声音 (不阻塞后续代码)",
        doc: "### 播放声音(声音名称)\n非阻塞播放声音片段。",
        isDefault: true
    },
    {
        id: "sound_playuntildone",
        name: "播放声音并等待",
        category: "sound",
        pinyins: ["bo", "fang", "sheng", "yin", "bing", "deng", "dai"],
        initials: "bfsybdd",
        keywords: ["声音", "等待", "播放完成", "bofang", "dengdai", "bfsybdd", "bf", "playuntildone"],
        template: "播放声音等待播完(\"${1:喵}\")",
        detail: "播放声音并挂起等待直至音频播放完毕",
        doc: "### 播放声音并等待(声音名称)\n阻塞当前协程直到音频播放结束。",
        isDefault: true
    },
    {
        id: "sound_stopallsounds",
        name: "停止所有声音",
        category: "sound",
        pinyins: ["ting", "zhi", "suo", "you", "sheng", "yin"],
        initials: "tzsysy",
        keywords: ["停止声音", "静音", "tingzhi", "shengyin", "tzsysy", "stop"],
        template: "停止所有声音()",
        detail: "立即停止正在播放的全部音频通道",
        doc: "### 停止所有声音\n全局静音所有正在播放的声轨。",
        isDefault: true
    },

    // ========== 8. 控制 (Control) ==========
    {
        id: "control_wait",
        name: "等待",
        category: "control",
        pinyins: ["deng", "dai"],
        initials: "dd",
        keywords: ["等待", "延时", "秒", "dengdai", "yanshi", "miao", "dd", "d", "wait", "sleep"],
        template: "等待(${1:1})",
        detail: "协程挂起并等待指定秒数",
        doc: "### 等待(秒数)\n暂停当前脚本执行指定时间后恢复。",
        isDefault: true
    },
    {
        id: "control_repeat",
        name: "重复 次",
        category: "control",
        pinyins: ["chong", "fu", "ci"],
        initials: "cfc",
        keywords: ["重复", "循环", "次数", "chongfu", "xunhuan", "cishu", "cf", "c", "repeat", "for"],
        template: "重复 ${1:10} 次 {\n    $0\n}",
        detail: "执行固定次数的循环结构",
        doc: "### 重复 N 次\n执行内部代码块指定的固定次数。",
        isDefault: true
    },
    {
        id: "control_forever",
        name: "重复 无限 次",
        category: "control",
        pinyins: ["chong", "fu", "wu", "xian", "ci"],
        initials: "cfwxc",
        keywords: ["无限", "死循环", "主循环", "chongfu", "wuxian", "cfwxc", "cf", "w", "forever", "loop"],
        template: "重复 无限 次 {\n    $0\n}",
        detail: "无限主循环结构 (每帧自动 Yield)",
        doc: "### 重复 无限 次\n常用于游戏的主更新循环与碰撞检测。",
        isDefault: true
    },
    {
        id: "control_if",
        name: "如果",
        category: "control",
        pinyins: ["ru", "guo"],
        initials: "rg",
        keywords: ["如果", "条件", "判断", "ruguo", "tiaojian", "rg", "r", "if"],
        template: "如果 ${1:条件} {\n    $0\n}",
        detail: "单分支条件判断语句",
        doc: "### 如果 (条件)\n当条件为真时执行代码块。",
        isDefault: true
    },
    {
        id: "control_if_else",
        name: "如果 否则",
        category: "control",
        pinyins: ["ru", "guo", "fou", "ze"],
        initials: "rgfz",
        keywords: ["如果", "否则", "条件", "ruguo", "fouze", "rg", "fz", "ifelse"],
        template: "如果 ${1:条件} {\n    $0\n} 否则 {\n    \n}",
        detail: "双分支条件判断语句 (If-Else)",
        doc: "### 如果 (条件) 否则\n真假双分支逻辑处理。",
        isDefault: true
    },

    // ========== 9. 侦测 (Sensing) ==========
    {
        id: "sensing_touchingobject",
        name: "碰到",
        category: "sensing",
        pinyins: ["peng", "dao"],
        initials: "pd",
        keywords: ["碰到", "接触", "碰撞", "pengdao", "pd", "p", "touching"],
        template: "碰到(${1:.鼠标指针})",
        detail: "判断是否碰撞指定角色或边缘",
        doc: "### 碰到(目标)\n返回是否发生图形重叠碰撞。",
        isDefault: true
    },
    {
        id: "sensing_keypressed",
        name: "按键按下",
        category: "sensing",
        pinyins: ["an", "xia", "jian"],
        initials: "axj",
        keywords: ["按键", "检测按键", "anjian", "anxia", "aj", "ax", "keypressed"],
        template: "按下键(${1:.空格})",
        detail: "检测当前键盘指定按键是否处于按下状态",
        doc: "### 按键按下(按键名)\n返回布尔真假值。",
        isDefault: true
    },
    {
        id: "sensing_askandwait",
        name: "询问并等待",
        category: "sensing",
        pinyins: ["xun", "wen", "bing", "deng", "dai"],
        initials: "xwbdd",
        keywords: ["询问", "提问", "输入框", "xunwen", "xwbdd", "ask"],
        template: "询问并等待(\"${1:你叫什么名字？}\")",
        detail: "在舞台下方弹出输入框并等待用户输入",
        doc: "### 询问(提示语) 并等待\n输入结果将存入「回答」Reporter。",
        isDefault: true
    },

    // ========== 10. 运算 (Operators) ==========
    {
        id: "operator_random",
        name: "随机数",
        category: "operators",
        pinyins: ["sui", "ji", "shu"],
        initials: "sjs",
        keywords: ["随机", "骰子", "suijishu", "suiji", "sjs", "s", "random"],
        template: "随机数(${1:1}, ${2:10})",
        detail: "在 [最小值, 最大值] 区间内生成随机数",
        doc: "### 随机数(最小, 最大)\n若参数为整数则返回整数随机数，否则返回浮点数。",
        isDefault: true
    },
    {
        id: "operator_join",
        name: "连接",
        category: "operators",
        pinyins: ["lian", "jie"],
        initials: "lj",
        keywords: ["连接", "拼接", "字符串", "lianjie", "pinjie", "lj", "l", "join", "concat"],
        template: "连接(\"${1:hello}\", \"${2:world}\")",
        detail: "拼接两个字符串",
        doc: "### 连接(文本1, 文本2)\n将两段文本首尾拼接。",
        isDefault: true
    },

    // ========== 11. 画笔 (Pen) ==========
    {
        id: "pen_clear",
        name: "全部擦除",
        category: "pen",
        pinyins: ["quan", "bu", "ca", "chu"],
        initials: "qbcc",
        keywords: ["画笔", "清空", "擦除", "qingkong", "huabi", "qkhb", "hb", "clear"],
        template: "全部擦除()",
        detail: "清除舞台上的所有画笔绘制痕迹与印章",
        doc: "### 清空画笔\n擦除全部画笔轨迹与图章。",
        isDefault: true
    },
    {
        id: "pen_pendown",
        name: "落笔",
        category: "pen",
        pinyins: ["luo", "bi"],
        initials: "lb",
        keywords: ["落笔", "开始画", "luobi", "lb", "pendown"],
        template: "落笔()",
        detail: "放下画笔，角色移动时会在身后留下轨迹",
        doc: "### 落笔\n开启连续绘制线条模式。",
        isDefault: true
    },
    {
        id: "pen_penup",
        name: "抬笔",
        category: "pen",
        pinyins: ["tai", "bi"],
        initials: "tb",
        keywords: ["抬笔", "停止画", "taibi", "tb", "penup"],
        template: "抬笔()",
        detail: "抬起画笔，角色移动时不再绘制线条",
        doc: "### 抬笔\n关闭绘制模式。",
        isDefault: true
    }
];

const CATEGORY_KIND_MAP = {
    events: 10,      // Event -> codicon-symbol-event
    motion: 0,       // Method -> codicon-symbol-method
    looks: 19,       // Color -> codicon-symbol-color
    sound: 9,        // Property -> codicon-symbol-property
    control: 7,      // Interface -> codicon-symbol-interface
    sensing: 3,      // Field -> codicon-symbol-field
    operators: 11,   // Operator -> codicon-symbol-operator
    data: 4,         // Variable -> codicon-symbol-variable
    pen: 12,         // Unit -> codicon-symbol-unit
    structure: 5     // Class -> codicon-symbol-class
};

/**
 * 为 Monaco Editor 生成基于微型拼音输入法的自动补全项列表
 * @param {object} range Monaco 光标 Range 对象
 * @param {string} query 用户输入的查询串
 * @param {PinyinEngine} pinyinEngine 拼音引擎实例
 * @param {object} monaco Monaco 命名空间
 * @returns {Array} Monaco CompletionItem 数组
 */
function getCompletionsForMonaco(range, query, pinyinEngine, monaco) {
    const q = (query || "").trim();

    // 如果没有输入，展示常用全量核心词库骨架
    if (q.length === 0) {
        return SNAPX_COMMANDS.map((cmd, idx) => {
            const catName = CATEGORY_NAMES[cmd.category] || "通用";
            const kindVal = CATEGORY_KIND_MAP[cmd.category] !== undefined ? CATEGORY_KIND_MAP[cmd.category] : (monaco ? monaco.languages.CompletionItemKind.Snippet : 27);
            const initialsStr = cmd.initials ? `[${cmd.initials}] ` : '';
            return {
                label: cmd.name,
                kind: kindVal,
                insertText: cmd.template,
                insertTextRules: monaco ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : 4,
                detail: `${initialsStr}${cmd.detail || ''}`,
                documentation: {
                    value: `**【${catName}】${cmd.name}**\n\n- 简拼：\`${cmd.initials || "无"}\`\n- 全拼：\`${(cmd.pinyins || []).join(" ")}\`\n\n${cmd.doc || cmd.detail}`
                },
                filterText: `${cmd.initials || ""} ${(cmd.pinyins || []).join("")} ${cmd.name} ${(cmd.keywords || []).join(" ")}`,
                sortText: (cmd.isDefault === false ? 'b_' : 'a_') + String(idx).padStart(5, "0"),
                range: range
            };
        });
    }

    if (!pinyinEngine) {
        return [];
    }

    // 拼音引擎智能匹配打分与过滤 (已包含 isDefault 现代精炼优先权重计算)
    const matches = pinyinEngine.search(q, SNAPX_COMMANDS);

    return matches.map((match, idx) => {
        const cmd = match.item;
        const catName = CATEGORY_NAMES[cmd.category] || "通用";
        const kindVal = CATEGORY_KIND_MAP[cmd.category] !== undefined ? CATEGORY_KIND_MAP[cmd.category] : (monaco ? monaco.languages.CompletionItemKind.Snippet : 27);
        const pinyinStr = (cmd.pinyins || []).join("");
        const initialsStr = cmd.initials || "";
        const keywordsStr = (cmd.keywords || []).join(" ");

        const xiaoheStr = cmd.xiaohe || (pinyinEngine && typeof pinyinEngine.getActiveScheme === "function" && pinyinEngine.getActiveScheme().id === "shuangpin_xiaohe" ? (cmd.pinyins || []).map(py => pinyinEngine.getActiveScheme().toShuangpin(py)).join("") : "");
        const schemeHint = xiaoheStr ? ` [双拼: ${xiaoheStr}]` : (initialsStr ? ` [${initialsStr}]` : "");
        // 关键：filterText 必须包含当前用户输入的 query 前缀、简拼、全拼、双拼码，确保 Monaco 不会丢弃或错排
        const filterText = `${q} ${initialsStr} ${pinyinStr} ${xiaoheStr} ${cmd.name} ${keywordsStr}`;

        return {
            label: cmd.name,
            kind: kindVal,
            insertText: cmd.template,
            insertTextRules: monaco ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : 4,
            detail: `${schemeHint ? schemeHint.trim() + ' ' : ''}${cmd.detail || ''}`,
            documentation: {
                value: `**【${catName}】${cmd.name}**\n\n- 简拼：\`${initialsStr || "无"}\`\n- 全拼：\`${(cmd.pinyins || []).join(" ")}\`\n\n${cmd.doc || cmd.detail}`
            },
            filterText: filterText,
            sortText: (cmd.isDefault === false ? 'b_' : 'a_') + String(idx).padStart(5, "0"),
            range: range
        };
    });
}

// 模块导出
if (typeof window !== "undefined") {
    window.SnapXCommands = {
        SNAPX_COMMANDS,
        CATEGORY_COLORS,
        CATEGORY_NAMES,
        getCompletionsForMonaco
    };
}

export {
    SNAPX_COMMANDS,
    CATEGORY_COLORS,
    CATEGORY_NAMES,
    getCompletionsForMonaco
};
export default {
    SNAPX_COMMANDS,
    CATEGORY_COLORS,
    CATEGORY_NAMES,
    getCompletionsForMonaco
};
