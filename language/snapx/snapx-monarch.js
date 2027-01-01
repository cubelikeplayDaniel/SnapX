/**
 * SnapX Monarch 语法高亮分词定义
 * 支持 Scratch 8 大积木分类色彩标记、中文 Swift 前缀修饰符与 .枚举 高亮、成员方法与复合运算符识别
 */

function registerSnapXLanguage(monaco) {
    if (!monaco) return;

    // 1. 注册语言 ID
    monaco.languages.register({ id: "snapx" });

    // 2. 配置语言特性 (括号匹配、自动闭合、注释规则)
    monaco.languages.setLanguageConfiguration("snapx", {
        wordPattern: /(-?\d*\.\d\w*)|([^\`\~\!\@\#\%\^\&\*\(\)\-\=\+\[\{\]\}\\\|\;\:\x27\"\,\.\<\>\/\?\s　、。，；：（）【】“”]+)/g,
        comments: {
            lineComment: "//",
            blockComment: ["/*", "*/"]
        },
        brackets: [
            ["{", "}"],
            ["[", "]"],
            ["(", ")"]
        ],
        autoClosingPairs: [
            { open: "{", close: "}" },
            { open: "[", close: "]" },
            { open: "(", close: ")" },
            { open: '"', close: '"' },
            { open: "'", close: "'" },
            { open: "“", close: "”" }
        ],
        surroundingPairs: [
            { open: "{", close: "}" },
            { open: "[", close: "]" },
            { open: "(", close: ")" },
            { open: '"', close: '"' },
            { open: "'", close: "'" },
            { open: "“", close: "”" }
        ],
        folding: {
            markers: {
                start: new RegExp("^\\s*//\\s*#?region\\b"),
                end: new RegExp("^\\s*//\\s*#?endregion\\b")
            }
        }
    });

    // 3. Monarch 语法规则
    monaco.languages.setMonarchTokensProvider("snapx", {
        defaultToken: "",
        tokenPostfix: ".snapx",

        // 结构与前缀修饰符 (Structure & Modifiers)
        keywords_structure: [
            "舞台", "角色", "造型", "声音", "背景", "函数", "定义", "调用", "返回",
            "坐标", "宽度", "高度", "可见", "可见性", "可拖拽", "图层", "透明度", "特效", "旋转方式", "朝向",
            "初始位置", "初始大小", "初始方向", "备用", "未知", "不刷新", "常量", "扩展"
        ],

        // 事件 (Events)
        keywords_events: [
            "当", "绿旗被点击", "当绿旗被点击", "被点击", "被按下", "按下键", "当按键按下", "当按键被按下",
            "角色被点击", "当角色被点击", "舞台被点击", "背景换成", "当背景换成", "当背景切换为",
            "当响度大于", "当计时器大于",
            "收到消息", "当收到消息", "当收到广播", "作为克隆体启动", "当作为克隆体启动", "广播", "广播并等待"
        ],

        // 运动 (Motion)
        keywords_motion: [
            "移动", "转动", "右转", "左转", "移到", "滑行到", "滑行", "面向", "面向方向", "面向角色",
            "将x坐标增加", "将x坐标设为", "改变x", "设置x",
            "将y坐标增加", "将y坐标设为", "改变y", "设置y",
            "碰到边缘就反弹", "设置旋转方式", "步", "度"
        ],

        // 外观 (Looks)
        keywords_looks: [
            "说", "思考", "显示", "隐藏", "切换造型", "切换造型为", "换成造型", "换成", "下一个造型",
            "切换背景", "切换背景为", "换成背景", "换成背景并等待", "下一个背景",
            "改变大小", "设置大小", "将大小增加", "将大小设为",
            "改变特效", "设置特效", "改变图形特效", "设置图形特效", "清除图形特效",
            "移到最前", "移到最后", "图层前移", "图层后移", "移到最", "移动图层",
            "移到最上层", "移到最下层", "移到最前面", "移到最后面", "下移层数", "上移层数", "前移层数", "后移层数"
        ],

        // 声音 (Sound)
        keywords_sound: [
            "播放声音", "播放声音等待播完", "播放声音并等待", "停止所有声音",
            "改变音量", "设置音量", "将音量增加", "将音量设为",
            "改变音效", "设置音效", "清除音效"
        ],

        // 控制 (Control)
        keywords_control: [
            "如果", "否则", "否则如果", "重复", "重复直到", "循环", "从", "到", "步长",
            "无限", "直到", "次", "等待", "等待直到",
            "跳出循环", "继续循环", "克隆体", "克隆", "克隆自己", "创建", "删除", "删除此克隆体",
            "停止", "停止全部", "停止这个脚本", "停止其他脚本"
        ],

        // 侦测 (Sensing)
        keywords_sensing: [
            "碰到", "碰到颜色", "颜色碰到颜色", "距离", "到", "到目标的距离", "询问", "询问并等待", "并等待",
            "按键按下", "按键被按下", "鼠标按下", "鼠标被按下", "设置拖动模式",
            "重置计时器", "重置计时", "读取属性", "属性", "当前", "当前时间"
        ],

        // 运算 (Operators)
        keywords_operators: [
            "且", "与", "或", "非", "真", "假", "不成立", "连接", "包含", "字符", "字符数", "第几个字符",
            "四舍五入", "绝对值", "向下取整", "向上取整", "平方根",
            "正弦", "余弦", "正切", "反正弦", "反余弦", "反正切",
            "自然对数", "常用对数", "自然指数", "以10为底的指数", "随机数"
        ],

        // 变量与列表操作 (Data)
        keywords_data: [
            "设", "变量", "列表", "私有变量", "私有列表", "私有", "改变", "增加",
            "设置变量", "改变变量", "显示变量", "隐藏变量",
            "显示列表", "隐藏列表",
            "加入列表", "添加到列表", "从列表删除", "删除列表项", "清空列表",
            "插入列表项", "插入到列表", "替换列表项", "列表包含", "查找列表编号", "列表内容"
        ],

        // 列表成员方法 (L.追加 / L.插入 / L.长度 ...)
        member_methods: [
            "追加", "插入", "删除", "清空", "长度", "包含", "查找", "内容"
        ],

        // 所有数值量与属性 Reporter (高亮统一显示为数值 - 绿色)
        keywords_reporters: [
            // 运动数值量
            "x坐标", "y坐标", "方向",
            // 外观数值量
            "造型编号", "造型名称", "背景编号", "背景名称", "大小",
            // 声音数值量
            "音量",
            // 侦测数值量与输入
            "鼠标x坐标", "鼠标y坐标", "计时器", "响度", "回答", "用户名",
            "年", "月", "日", "星期", "时", "分", "秒", "2000年以来的天数", "从2000年以来的日数",
            // 数据列表数值量
            "列表项", "列表长度"
        ],

        // 画笔 (Pen)
        keywords_pen: [
            "落笔", "抬笔", "清空画笔", "全部擦除", "图章", "盖章",
            "设置画笔颜色", "改变画笔颜色", "设置画笔参数", "改变画笔参数",
            "设置画笔粗细", "改变画笔粗细", "设置画笔尺寸", "改变画笔尺寸",
            "设置画笔透明度", "改变画笔透明度",
            "将画笔颜色增加", "将画笔颜色设为", "将画笔尺寸增加", "将画笔尺寸设为"
        ],

        operators: [
            "=", "==", "!=", "<", "<=", ">", ">=", "+", "-", "*", "/", "%", "+=", "-=", "&&", "||", "!", "->"
        ],

        // 分词扫描入口与状态机
        tokenizer: {
            root: [
                // 空白与注释
                { include: "@whitespace" },

                // 字符串状态机入口：字符串内部的所有字符统一作为纯 string 渲染，不触发符号与标点匹配
                [/"/, { token: "string", bracket: "@open", next: "@string_double" }],
                [/'/, { token: "string", bracket: "@open", next: "@string_single" }],
                [/“/, { token: "string", bracket: "@open", next: "@string_chinese" }],

                // 十六进制颜色字面量 (如 #FF0000)
                [/#[0-9a-fA-F]{6}\b/, "custom.color.hex"],
                [/#[0-9a-fA-F]{3}\b/, "custom.color.hex"],

                // 数字字面量
                [/\d+(\.\d+)?([eE][+-]?\d+)?/, "number"],

                // 成员方法 (.追加/.插入/.删除/.清空/.长度/.包含/.查找/.内容) 与 Swift 隐式枚举 (.虚像/.此脚本/.右箭头...)
                [/\.(?:追加|插入|删除|清空|长度|包含|查找|内容)(?![一-龥_a-zA-Z0-9])/, "keyword.data"],
                [/(^|[\s(\[{,=><!+\-*/%&|:，：；])(\.[一-龥_a-zA-Z][一-龥_a-zA-Z0-9]*)/, ["$1", "variable.enum"]],

                // 代码分隔符与括号
                [/[{}()\[\]]/, "@brackets"],
                [/[,:;，：；\.]/, "delimiter"],

                // 运算符
                [/[=><!~?:&|+\-*\/\^%]+/, {
                    cases: {
                        "@operators": "operator",
                        "@default": ""
                    }
                }],

                // 中文标识符与积木分类着色
                [/[一-龥_a-zA-Z][一-龥_a-zA-Z0-9]*/, {
                    cases: {
                        "@keywords_reporters": "keyword.reporter",
                        "@keywords_structure": "keyword.structure",
                        "@keywords_events": "keyword.events",
                        "@keywords_motion": "keyword.motion",
                        "@keywords_looks": "keyword.looks",
                        "@keywords_sound": "keyword.sound",
                        "@keywords_control": "keyword.control",
                        "@keywords_sensing": "keyword.sensing",
                        "@keywords_operators": "keyword.operators",
                        "@keywords_data": "keyword.data",
                        "@keywords_pen": "keyword.pen",
                        "@default": "identifier"
                    }
                }]
            ],

            // 字符串内部扫描状态（纯文本吞吐，禁止匹配外部标点与关键字）
            string_double: [
                [/[^\\"]+/, "string"],
                [/\\./, "string.escape"],
                [/"/, { token: "string", bracket: "@close", next: "@pop" }]
            ],

            string_single: [
                [/[^\\']+/, "string"],
                [/\\./, "string.escape"],
                [/'/, { token: "string", bracket: "@close", next: "@pop" }]
            ],

            string_chinese: [
                [/[^\\”]+/, "string"],
                [/\\./, "string.escape"],
                [/”/, { token: "string", bracket: "@close", next: "@pop" }]
            ],

            whitespace: [
                [/[ \t\r\n]+/, "white"],
                [/\/\*/, "comment", "@comment"],
                [/\/\/.*$/, "comment"]
            ],

            comment: [
                [/[^\/*]+/, "comment"],
                [/\*\//, "comment", "@pop"],
                [/[\/*]/, "comment"]
            ]
        }
    });
}

// 模块导出
if (typeof window !== "undefined") {
    window.SnapXMonarch = { registerSnapXLanguage };
}

export { registerSnapXLanguage };
export default { registerSnapXLanguage };
