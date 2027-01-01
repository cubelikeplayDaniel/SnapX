/**
 * 小鹤双拼完整码表与单字拼音转换工具（单一真相源）
 * 用于 SnapX 自动补全、参考面板搜索以及后续双拼设置面板。
 *
 * 规范来源：小鹤双拼官方键位方案
 * - 零声母：单字母双击（aa/oo/ee），双字母原样（ai/ei/ao/ou/an/en/er），三字母首尾（ang→ah、eng→eg）
 * - 声母：zh→v、ch→i、sh→u，其余声母与键位相同
 * - 韵母：见 XIAOHE_YUNMU_MAP
 */

export const XIAOHE_SHENGMU_MAP = Object.freeze({
    b: "b", p: "p", m: "m", f: "f", d: "d", t: "t", n: "n", l: "l",
    g: "g", k: "k", h: "h", j: "j", q: "q", x: "x",
    zh: "v", ch: "i", sh: "u",
    r: "r", z: "z", c: "c", s: "s", y: "y", w: "w"
});

export const XIAOHE_YUNMU_MAP = Object.freeze({
    a: "a", o: "o", e: "e", i: "i", u: "u", v: "v", "ü": "v",
    ai: "d", ei: "w", ui: "v", ao: "c", ou: "z", iu: "q",
    ie: "p", ve: "t", "üe": "t", ue: "t",
    an: "j", en: "f", in: "b", un: "y", vn: "y", "ün": "y",
    ang: "h", eng: "g", ing: "k", ong: "s", iong: "s",
    ia: "x", ian: "m", iang: "l", iao: "n",
    ua: "x", uai: "k", uan: "r", uang: "l", uo: "o", er: "r"
});

export const XIAOHE_ZERO_INITIAL_MAP = Object.freeze({
    a: "aa", o: "oo", e: "ee",
    ai: "ai", ei: "ei", ao: "ao", ou: "ou",
    an: "an", en: "en", er: "er",
    ang: "ah", eng: "eg"
});

// 小鹤双拼键位对照表（按键盘字母排列，便于 UI 设置页展示）
export const XIAOHE_KEY_LAYOUT = Object.freeze([
    { key: "Q", finals: ["iu"], initial: null },
    { key: "W", finals: ["ei"], initial: "w" },
    { key: "E", finals: ["e"], initial: null },
    { key: "R", finals: ["uan"], initial: "r" },
    { key: "T", finals: ["ve", "ue"], initial: "t" },
    { key: "Y", finals: ["un"], initial: "y" },
    { key: "U", finals: ["u"], initial: "sh" },
    { key: "I", finals: ["i"], initial: "ch" },
    { key: "O", finals: ["o", "uo"], initial: null },
    { key: "P", finals: ["ie"], initial: "p" },
    { key: "A", finals: ["a"], initial: null },
    { key: "S", finals: ["ong", "iong"], initial: "s" },
    { key: "D", finals: ["ai"], initial: "d" },
    { key: "F", finals: ["en"], initial: "f" },
    { key: "G", finals: ["eng"], initial: "g" },
    { key: "H", finals: ["ang"], initial: "h" },
    { key: "J", finals: ["an"], initial: "j" },
    { key: "K", finals: ["ing", "uai"], initial: "k" },
    { key: "L", finals: ["iang", "uang"], initial: "l" },
    { key: "Z", finals: ["ou"], initial: "z" },
    { key: "X", finals: ["ia", "ua"], initial: "x" },
    { key: "C", finals: ["ao"], initial: "c" },
    { key: "V", finals: ["ui", "v"], initial: "zh" },
    { key: "B", finals: ["in"], initial: "b" },
    { key: "N", finals: ["iao"], initial: "n" },
    { key: "M", finals: ["ian"], initial: "m" }
]);

// SnapX 高频单字拼音词表（覆盖全部命令、枚举、常用角色/变量/列表命名字，用于动态符号补全）
// 未收录字符保留原字符，不伪造读音。
export const HANZI_PINYIN_MAP = Object.freeze({
    "按": "an", "暗": "an", "八": "ba", "把": "ba", "白": "bai", "百": "bai", "败": "bai", "班": "ban", "斑": "ban", "半": "ban",
    "帮": "bang", "绑": "bang", "包": "bao", "薄": "bao", "宝": "bao", "饱": "bao", "保": "bao", "报": "bao", "爆": "bao", "北": "bei",
    "贝": "bei", "备": "bei", "背": "bei", "倍": "bei", "被": "bei", "本": "ben", "比": "bi", "笔": "bi", "币": "bi", "毕": "bi",
    "闭": "bi", "壁": "bi", "避": "bi", "边": "bian", "编": "bian", "变": "bian", "遍": "bian", "标": "biao", "表": "biao", "别": "bie",
    "冰": "bing", "并": "bing", "波": "bo", "播": "bo", "补": "bu", "不": "bu", "布": "bu", "步": "bu", "部": "bu", "擦": "ca",
    "彩": "cai", "踩": "cai", "菜": "cai", "参": "can", "舱": "cang", "藏": "cang", "槽": "cao", "草": "cao", "册": "ce", "测": "ce",
    "层": "ceng", "叉": "cha", "插": "cha", "查": "cha", "茶": "cha", "差": "cha", "拆": "chai", "蝉": "chan", "产": "chan", "常": "chang",
    "场": "chang", "朝": "chao", "车": "che", "撤": "che", "尘": "chen", "晨": "chen", "称": "cheng", "成": "cheng", "承": "cheng", "城": "cheng",
    "乘": "cheng", "程": "cheng", "橙": "cheng", "吃": "chi", "尺": "chi", "充": "chong", "冲": "chong", "虫": "chong", "丑": "chou", "出": "chu",
    "初": "chu", "除": "chu", "处": "chu", "触": "chu", "穿": "chuan", "传": "chuan", "船": "chuan", "串": "chuan", "窗": "chuang", "床": "chuang",
    "创": "chuang", "锤": "chui", "春": "chun", "纯": "chun", "词": "ci", "此": "ci", "次": "ci", "从": "cong", "粗": "cu", "促": "cu",
    "村": "cun", "存": "cun", "寸": "cun", "错": "cuo", "答": "da", "打": "da", "大": "da", "代": "dai", "带": "dai", "待": "dai",
    "袋": "dai", "单": "dan", "担": "dan", "弹": "tan", "淡": "dan", "蛋": "dan", "当": "dang", "档": "dang", "导": "dao", "岛": "dao",
    "到": "dao", "倒": "dao", "道": "dao", "得": "de", "地": "di", "的": "de", "灯": "deng", "等": "deng", "低": "di", "滴": "di",
    "敌": "di", "笛": "di", "底": "di", "弟": "di", "递": "di", "第": "di", "点": "dian", "电": "dian", "店": "dian", "调": "diao",
    "掉": "diao", "跌": "die", "迭": "die", "叠": "die", "蝶": "die", "顶": "ding", "订": "ding", "定": "ding", "丢": "diu", "东": "dong",
    "冬": "dong", "动": "dong", "都": "dou", "抖": "dou", "读": "du", "度": "du", "短": "duan", "段": "duan", "断": "duan", "堆": "dui",
    "队": "dui", "对": "dui", "盾": "dun", "多": "duo", "躲": "duo", "舵": "duo", "鹅": "e", "儿": "er", "尔": "er", "二": "er",
    "发": "fa", "法": "fa", "帆": "fan", "翻": "fan", "反": "fan", "返": "fan", "饭": "fan", "范": "fan", "方": "fang", "防": "fang",
    "房": "fang", "放": "fang", "飞": "fei", "非": "fei", "分": "fen", "粉": "fen", "风": "feng", "蜂": "feng", "否": "fou", "服": "fu",
    "浮": "fu", "符": "fu", "幅": "fu", "父": "fu", "负": "fu", "附": "fu", "复": "fu", "该": "gai", "改": "gai", "盖": "gai",
    "概": "gai", "感": "gan", "干": "gan", "刚": "gang", "港": "gang", "高": "gao", "告": "gao", "鸽": "ge", "歌": "ge", "格": "ge",
    "个": "ge", "给": "gei", "根": "gen", "跟": "gen", "更": "geng", "工": "gong", "攻": "gong", "共": "gong", "狗": "gou", "构": "gou",
    "够": "gou", "估": "gu", "鼓": "gu", "固": "gu", "瓜": "gua", "挂": "gua", "怪": "guai", "关": "guan", "观": "guan", "馆": "guan",
    "管": "guan", "贯": "guan", "惯": "guan", "光": "guang", "广": "guang", "归": "gui", "龟": "gui", "规": "gui", "轨": "gui", "柜": "gui",
    "贵": "gui", "滚": "gun", "国": "guo", "果": "guo", "过": "guo", "还": "hai", "海": "hai", "害": "hai", "含": "han", "函": "han",
    "航": "hang", "好": "hao", "号": "hao", "耗": "hao", "合": "he", "和": "he", "盒": "he", "鹤": "he", "黑": "hei", "痕": "hen",
    "很": "hen", "横": "heng", "衡": "heng", "红": "hong", "虹": "hong", "后": "hou", "厚": "hou", "弧": "hu", "狐": "hu", "虎": "hu",
    "互": "hu", "户": "hu", "护": "hu", "花": "hua", "滑": "hua", "化": "hua", "划": "hua", "画": "hua", "话": "hua", "怀": "huai",
    "坏": "huai", "欢": "huan", "环": "huan", "幻": "huan", "换": "huan", "黄": "huang", "灰": "hui", "挥": "hui", "回": "hui", "毁": "hui",
    "汇": "hui", "会": "hui", "绘": "hui", "昏": "hun", "混": "hun", "活": "huo", "火": "huo", "或": "huo", "获": "huo", "击": "ji",
    "机": "ji", "鸡": "ji", "积": "ji", "基": "ji", "激": "ji", "级": "ji", "极": "ji", "集": "ji", "己": "ji", "计": "ji",
    "记": "ji", "纪": "ji", "季": "ji", "迹": "ji", "继": "ji", "绩": "ji", "加": "jia", "夹": "jia", "家": "jia", "甲": "jia",
    "假": "jia", "价": "jia", "间": "jian", "捡": "jian", "减": "jian", "剪": "jian", "检": "jian", "简": "jian", "见": "jian", "件": "jian",
    "建": "jian", "渐": "jian", "键": "jian", "箭": "jian", "将": "jiang", "讲": "jiang", "奖": "jiang", "桨": "jiang", "降": "jiang", "交": "jiao",
    "胶": "jiao", "焦": "jiao", "角": "jue", "脚": "jiao", "叫": "jiao", "较": "jiao", "教": "jiao", "阶": "jie", "接": "jie", "街": "jie",
    "节": "jie", "结": "jie", "截": "jie", "解": "jie", "界": "jie", "今": "jin", "金": "jin", "仅": "jin", "紧": "jin", "近": "jin",
    "进": "jin", "禁": "jin", "经": "jing", "晶": "jing", "精": "jing", "鲸": "jing", "景": "jing", "警": "jing", "净": "jing", "径": "jing",
    "竞": "jing", "静": "jing", "镜": "jing", "九": "jiu", "久": "jiu", "旧": "jiu", "就": "jiu", "局": "ju", "举": "ju", "矩": "ju",
    "句": "ju", "具": "ju", "剧": "ju", "据": "ju", "距": "ju", "聚": "ju", "卷": "juan", "决": "jue", "绝": "jue", "觉": "jue",
    "均": "jun", "菌": "jun", "卡": "ka", "开": "kai", "看": "kan", "扛": "kang", "考": "kao", "科": "ke", "颗": "ke", "可": "ke",
    "克": "ke", "刻": "ke", "客": "ke", "课": "ke", "肯": "ken", "空": "kong", "恐": "kong", "控": "kong", "口": "kou", "库": "ku",
    "裤": "ku", "夸": "kua", "块": "kuai", "快": "kuai", "宽": "kuan", "狂": "kuang", "框": "kuang", "亏": "kui", "困": "kun", "扩": "kuo",
    "拉": "la", "蜡": "la", "来": "lai", "拦": "lan", "蓝": "lan", "狼": "lang", "浪": "lang", "劳": "lao", "老": "lao", "乐": "yue",
    "雷": "lei", "类": "lei", "累": "lei", "冷": "leng", "厘": "li", "狸": "li", "离": "li", "梨": "li", "礼": "li", "里": "li",
    "理": "li", "力": "li", "历": "li", "立": "li", "丽": "li", "利": "li", "励": "li", "例": "li", "粒": "li", "俩": "lia",
    "连": "lian", "联": "lian", "练": "lian", "良": "liang", "两": "liang", "亮": "liang", "量": "liang", "疗": "liao", "聊": "liao", "料": "liao",
    "列": "lie", "邻": "lin", "林": "lin", "临": "lin", "灵": "ling", "铃": "ling", "零": "ling", "领": "ling", "另": "ling", "流": "liu",
    "留": "liu", "六": "liu", "龙": "long", "隆": "long", "楼": "lou", "录": "lu", "鹿": "lu", "路": "lu", "露": "lu", "旅": "lv",
    "律": "lv", "率": "lv", "绿": "lv", "滤": "lv", "乱": "luan", "掠": "lve", "略": "lve", "轮": "lun", "论": "lun", "逻": "luo",
    "螺": "luo", "落": "luo", "马": "ma", "码": "ma", "买": "mai", "卖": "mai", "满": "man", "慢": "man", "漫": "man", "忙": "mang",
    "芒": "mang", "猫": "mao", "毛": "mao", "锚": "mao", "冒": "mao", "帽": "mao", "么": "me", "没": "mei", "枚": "mei", "莓": "mei",
    "每": "mei", "美": "mei", "妹": "mei", "魅": "mei", "门": "men", "们": "men", "檬": "meng", "梦": "meng", "迷": "mi", "米": "mi",
    "密": "mi", "幂": "mi", "棉": "mian", "免": "mian", "面": "mian", "喵": "miao", "描": "miao", "瞄": "miao", "秒": "miao", "民": "min",
    "敏": "min", "名": "ming", "明": "ming", "鸣": "ming", "命": "ming", "模": "mo", "摩": "mo", "磨": "mo", "魔": "mo", "抹": "mo",
    "末": "mo", "默": "mo", "某": "mou", "母": "mu", "木": "mu", "目": "mu", "幕": "mu", "拿": "na", "哪": "na", "那": "na",
    "奶": "nai", "耐": "nai", "男": "nan", "南": "nan", "难": "nan", "脑": "nao", "闹": "nao", "呢": "ne", "内": "nei", "能": "neng",
    "霓": "ni", "你": "ni", "拟": "ni", "逆": "ni", "年": "nian", "念": "nian", "娘": "niang", "鸟": "niao", "您": "nin", "柠": "ning",
    "牛": "niu", "钮": "niu", "农": "nong", "浓": "nong", "女": "nv", "暖": "nuan", "哦": "o", "欧": "ou", "偶": "ou", "爬": "pa",
    "怕": "pa", "拍": "pai", "排": "pai", "牌": "pai", "派": "pai", "盘": "pan", "判": "pan", "旁": "pang", "胖": "pang", "抛": "pao",
    "跑": "pao", "泡": "pao", "炮": "pao", "培": "pei", "配": "pei", "喷": "pen", "盆": "pen", "朋": "peng", "碰": "peng", "批": "pi",
    "皮": "pi", "匹": "pi", "偏": "pian", "篇": "pian", "片": "pian", "漂": "piao", "拼": "pin", "频": "pin", "平": "ping", "评": "ping",
    "苹": "ping", "屏": "ping", "瓶": "ping", "破": "po", "葡": "pu", "普": "pu", "铺": "pu", "七": "qi", "期": "qi", "齐": "qi",
    "其": "qi", "奇": "qi", "棋": "qi", "旗": "qi", "企": "qi", "启": "qi", "起": "qi", "气": "qi", "器": "qi", "千": "qian",
    "迁": "qian", "签": "qian", "前": "qian", "潜": "qian", "浅": "qian", "欠": "qian", "枪": "qiang", "强": "qiang", "墙": "qiang", "敲": "qiao",
    "桥": "qiao", "巧": "qiao", "且": "qie", "切": "qie", "亲": "qin", "侵": "qin", "琴": "qin", "勤": "qin", "青": "qing", "轻": "qing",
    "清": "qing", "情": "qing", "擎": "qing", "请": "qing", "庆": "qing", "穷": "qiong", "秋": "qiu", "球": "qiu", "区": "qu", "曲": "qu",
    "驱": "qu", "取": "qu", "去": "qu", "趣": "qu", "圈": "quan", "全": "quan", "权": "quan", "泉": "quan", "劝": "quan", "缺": "que",
    "却": "que", "雀": "que", "确": "que", "鹊": "que", "裙": "qun", "群": "qun", "然": "ran", "染": "ran", "让": "rang", "绕": "rao",
    "热": "re", "人": "ren", "忍": "ren", "认": "ren", "任": "ren", "日": "ri", "荣": "rong", "容": "rong", "融": "rong", "柔": "rou",
    "肉": "rou", "如": "ru", "入": "ru", "软": "ruan", "瑞": "rui", "若": "ruo", "弱": "ruo", "塞": "sai", "赛": "sai", "三": "san",
    "伞": "san", "散": "san", "扫": "sao", "色": "se", "森": "sen", "杀": "sha", "沙": "sha", "鲨": "sha", "筛": "shai", "晒": "shai",
    "山": "shan", "删": "shan", "闪": "shan", "扇": "shan", "善": "shan", "伤": "shang", "商": "shang", "赏": "shang", "上": "shang", "烧": "shao",
    "稍": "shao", "少": "shao", "蛇": "she", "舍": "she", "设": "she", "社": "she", "射": "she", "涉": "she", "谁": "shei", "伸": "shen",
    "身": "shen", "深": "shen", "什": "shen", "神": "shen", "审": "shen", "慎": "shen", "升": "sheng", "生": "sheng", "声": "sheng", "绳": "sheng",
    "省": "sheng", "胜": "sheng", "盛": "sheng", "失": "shi", "师": "shi", "诗": "shi", "狮": "shi", "十": "shi", "石": "shi", "时": "shi",
    "识": "shi", "实": "shi", "拾": "shi", "食": "shi", "史": "shi", "使": "shi", "始": "shi", "市": "shi", "示": "shi", "式": "shi",
    "事": "shi", "势": "shi", "视": "shi", "试": "shi", "饰": "shi", "室": "shi", "是": "shi", "适": "shi", "释": "shi", "收": "shou",
    "手": "shou", "首": "shou", "寿": "shou", "受": "shou", "售": "shou", "瘦": "shou", "书": "shu", "舒": "shu", "输": "shu", "蔬": "shu",
    "熟": "shu", "属": "shu", "鼠": "shu", "束": "shu", "树": "shu", "数": "shu", "刷": "shua", "帅": "shuai", "双": "shuang", "水": "shui",
    "睡": "shui", "顺": "shun", "瞬": "shun", "说": "shuo", "烁": "shuo", "丝": "si", "司": "si", "私": "si", "思": "si", "死": "si",
    "四": "si", "似": "si", "松": "song", "送": "song", "搜": "sou", "诉": "su", "素": "su", "速": "su", "塑": "su", "算": "suan",
    "随": "sui", "岁": "sui", "碎": "sui", "损": "sun", "缩": "suo", "所": "suo", "索": "suo", "琐": "suo", "锁": "suo", "他": "ta",
    "它": "ta", "她": "ta", "塔": "ta", "踏": "ta", "台": "tai", "抬": "tai", "太": "tai", "态": "tai", "钛": "tai", "贪": "tan",
    "谈": "tan", "探": "tan", "汤": "tang", "糖": "tang", "躺": "tang", "逃": "tao", "桃": "tao", "萄": "tao", "讨": "tao", "套": "tao",
    "特": "te", "腾": "teng", "梯": "ti", "提": "ti", "题": "ti", "体": "ti", "替": "ti", "天": "tian", "填": "tian", "挑": "tiao",
    "条": "tiao", "跳": "tiao", "贴": "tie", "铁": "tie", "厅": "ting", "听": "ting", "庭": "ting", "停": "ting", "挺": "ting", "通": "tong",
    "同": "tong", "统": "tong", "痛": "tong", "头": "tou", "投": "tou", "透": "tou", "突": "tu", "图": "tu", "涂": "tu", "土": "tu",
    "吐": "tu", "兔": "tu", "团": "tuan", "推": "tui", "退": "tui", "豚": "tun", "拖": "tuo", "脱": "tuo", "椭": "tuo", "挖": "wa",
    "蛙": "wa", "袜": "wa", "哇": "wa", "外": "wai", "弯": "wan", "完": "wan", "玩": "wan", "晚": "wan", "万": "wan", "亡": "wang",
    "王": "wang", "网": "wang", "往": "wang", "忘": "wang", "望": "wang", "危": "wei", "微": "wei", "围": "wei", "唯": "wei", "维": "wei",
    "尾": "wei", "卫": "wei", "为": "wei", "未": "wei", "位": "wei", "喂": "wei", "温": "wen", "文": "wen", "纹": "wen", "稳": "wen",
    "问": "wen", "涡": "wo", "我": "wo", "握": "wo", "乌": "wu", "屋": "wu", "无": "wu", "五": "wu", "午": "wu", "武": "wu",
    "舞": "wu", "务": "wu", "物": "wu", "误": "wu", "雾": "wu", "夕": "xi", "吸": "xi", "西": "xi", "昔": "xi", "息": "xi",
    "稀": "xi", "洗": "xi", "喜": "xi", "戏": "xi", "系": "xi", "细": "xi", "虾": "xia", "霞": "xia", "下": "xia", "夏": "xia",
    "仙": "xian", "先": "xian", "鲜": "xian", "闲": "xian", "弦": "xian", "咸": "xian", "显": "xian", "险": "xian", "现": "xian", "线": "xian",
    "限": "xian", "陷": "xian", "乡": "xiang", "相": "xiang", "香": "xiang", "箱": "xiang", "详": "xiang", "享": "xiang", "响": "xiang", "想": "xiang",
    "向": "xiang", "项": "xiang", "象": "xiang", "像": "xiang", "橡": "xiang", "消": "xiao", "销": "xiao", "小": "xiao", "效": "xiao", "校": "jiao",
    "笑": "xiao", "协": "xie", "斜": "xie", "鞋": "xie", "写": "xie", "谢": "xie", "蟹": "xie", "心": "xin", "新": "xin", "薪": "xin",
    "信": "xin", "星": "xing", "行": "xing", "形": "xing", "型": "xing", "醒": "xing", "兴": "xing", "幸": "xing", "性": "xing", "兄": "xiong",
    "雄": "xiong", "熊": "xiong", "休": "xiu", "修": "xiu", "秀": "xiu", "袖": "xiu", "锈": "xiu", "须": "xu", "虚": "xu", "需": "xu",
    "序": "xu", "续": "xu", "蓄": "xu", "宣": "xuan", "悬": "xuan", "旋": "xuan", "选": "xuan", "削": "xue", "穴": "xue", "学": "xue",
    "雪": "xue", "血": "xue", "熏": "xun", "寻": "xun", "巡": "xun", "询": "xun", "循": "xun", "训": "xun", "讯": "xun", "压": "ya",
    "鸭": "ya", "牙": "ya", "芽": "ya", "雅": "ya", "烟": "yan", "延": "yan", "严": "yan", "言": "yan", "岩": "yan", "沿": "yan",
    "炎": "yan", "盐": "yan", "颜": "yan", "掩": "yan", "眼": "yan", "演": "yan", "艳": "yan", "验": "yan", "焰": "yan", "扬": "yang",
    "羊": "yang", "阳": "yang", "养": "yang", "氧": "yang", "样": "yang", "咬": "yao", "药": "yao", "要": "yao", "钥": "yao", "野": "ye",
    "业": "ye", "叶": "ye", "页": "ye", "夜": "ye", "液": "ye", "一": "yi", "衣": "yi", "医": "yi", "依": "yi", "仪": "yi",
    "移": "yi", "已": "yi", "以": "yi", "蚁": "yi", "椅": "yi", "义": "yi", "亿": "yi", "议": "yi", "异": "yi", "易": "yi",
    "疫": "yi", "益": "yi", "意": "yi", "翼": "yi", "因": "yin", "阴": "yin", "音": "yin", "银": "yin", "引": "yin", "饮": "yin",
    "隐": "yin", "印": "yin", "应": "ying", "樱": "ying", "鹰": "ying", "迎": "ying", "营": "ying", "赢": "ying", "影": "ying", "映": "ying",
    "硬": "ying", "拥": "yong", "永": "yong", "泳": "yong", "勇": "yong", "用": "yong", "优": "you", "犹": "you", "邮": "you", "油": "you",
    "游": "you", "有": "you", "又": "you", "右": "you", "幼": "you", "于": "yu", "余": "yu", "鱼": "yu", "愉": "yu", "与": "yu",
    "予": "yu", "羽": "yu", "雨": "yu", "语": "yu", "玉": "yu", "育": "yu", "预": "yu", "域": "yu", "欲": "yu", "御": "yu",
    "遇": "yu", "愈": "yu", "誉": "yu", "元": "yuan", "园": "yuan", "原": "yuan", "圆": "yuan", "缘": "yuan", "源": "yuan", "远": "yuan",
    "院": "yuan", "愿": "yuan", "约": "yue", "月": "yue", "阅": "yue", "跃": "yue", "越": "yue", "晕": "yun", "云": "yun", "陨": "yun",
    "运": "yun", "杂": "za", "灾": "zai", "再": "zai", "在": "zai", "载": "zai", "咱": "zan", "暂": "zan", "赞": "zan", "脏": "zang",
    "糟": "zao", "早": "zao", "枣": "zao", "造": "zao", "噪": "zao", "则": "ze", "择": "ze", "责": "ze", "怎": "zen", "增": "zeng",
    "炸": "zha", "摘": "zhai", "宅": "zhai", "窄": "zhai", "粘": "zhan", "斩": "zhan", "展": "zhan", "占": "zhan", "战": "zhan", "栈": "zhan",
    "站": "zhan", "张": "zhang", "章": "zhang", "长": "chang", "丈": "zhang", "账": "zhang", "招": "zhao", "找": "zhao", "照": "zhao", "罩": "zhao",
    "折": "zhe", "哲": "zhe", "这": "zhe", "着": "zhao", "针": "zhen", "侦": "zhen", "帧": "zhen", "珍": "zhen", "真": "zhen", "诊": "zhen",
    "阵": "zhen", "振": "zhen", "震": "zhen", "争": "zheng", "征": "zheng", "蒸": "zheng", "整": "zheng", "正": "zheng", "证": "zheng", "之": "zhi",
    "支": "zhi", "知": "zhi", "执": "zhi", "直": "zhi", "值": "zhi", "植": "zhi", "止": "zhi", "只": "zhi", "纸": "zhi", "指": "zhi",
    "至": "zhi", "志": "zhi", "制": "zhi", "治": "zhi", "质": "zhi", "秩": "zhi", "智": "zhi", "置": "zhi", "中": "zhong", "忠": "zhong",
    "终": "zhong", "钟": "zhong", "种": "zhong", "众": "zhong", "重": "chong", "舟": "zhou", "周": "zhou", "洲": "zhou", "昼": "zhou", "骤": "zhou",
    "珠": "zhu", "猪": "zhu", "竹": "zhu", "逐": "zhu", "主": "zhu", "住": "zhu", "助": "zhu", "注": "zhu", "柱": "zhu", "筑": "zhu",
    "抓": "zhua", "拽": "zhuai", "砖": "zhuan", "转": "zhuan", "装": "zhuang", "状": "zhuang", "撞": "zhuang", "追": "zhui", "准": "zhun", "捉": "zhuo",
    "桌": "zhuo", "姿": "zi", "滋": "zi", "子": "zi", "仔": "zi", "紫": "zi", "字": "zi", "自": "zi", "棕": "zong", "踪": "zong",
    "总": "zong", "纵": "zong", "走": "zou", "奏": "zou", "租": "zu", "足": "zu", "阻": "zu", "组": "zu", "祖": "zu", "钻": "zuan",
    "最": "zui", "醉": "zui", "尊": "zun", "昨": "zuo", "左": "zuo", "作": "zuo", "坐": "zuo", "座": "zuo", "做": "zuo"
});

// 单字拼音 -> 小鹤双拼双键（2 字符）
export function pinyinToXiaohe(pinyin) {
    if (!pinyin) return "";
    const py = String(pinyin).trim().toLowerCase();
    if (!py) return "";
    if (!/^[a-zü]+$/.test(py)) return py;

    if (Object.hasOwn(XIAOHE_ZERO_INITIAL_MAP, py)) {
        return XIAOHE_ZERO_INITIAL_MAP[py];
    }

    let sm = "";
    let ym = "";
    if (py.startsWith("zh") || py.startsWith("ch") || py.startsWith("sh")) {
        sm = py.slice(0, 2);
        ym = py.slice(2);
    } else {
        sm = py.slice(0, 1);
        ym = py.slice(1);
    }

    const smKey = XIAOHE_SHENGMU_MAP[sm] || sm;
    const ymKey = XIAOHE_YUNMU_MAP[ym] || ym;
    return smKey + ymKey;
}

// 文本转拼音音节数组（中文查词表，英文/数字保留原段小写）
export function textToPinyins(text) {
    const out = [];
    const s = String(text || "");
    let asciiBuf = "";
    const flushAscii = () => {
        if (asciiBuf) {
            out.push(asciiBuf.toLowerCase());
            asciiBuf = "";
        }
    };
    for (const ch of s) {
        if (/[a-zA-Z0-9]/.test(ch)) {
            asciiBuf += ch;
        } else if (Object.hasOwn(HANZI_PINYIN_MAP, ch)) {
            flushAscii();
            out.push(HANZI_PINYIN_MAP[ch]);
        } else if (/[\u3400-\u9fff]/.test(ch)) {
            flushAscii();
            out.push(ch);
        } else {
            flushAscii();
        }
    }
    flushAscii();
    return out;
}

export function textToInitials(pinyins) {
    return (pinyins || [])
        .map(p => (p && /^[a-z0-9]/.test(p) ? p[0] : ""))
        .join("")
        .toLowerCase();
}

export function pinyinsToXiaohe(pinyins) {
    return (pinyins || [])
        .map(p => (/^[a-zü]+$/i.test(p) ? pinyinToXiaohe(p) : String(p || "").toLowerCase()))
        .join("");
}

export function textToXiaohe(text) {
    return pinyinsToXiaohe(textToPinyins(text));
}

// 为任意补全/参考条目补齐 { pinyins, initials, xiaohe } 元数据
export function enrichPinyinMeta(item) {
    const rawName = String(item?.name || item?.label || "");
    const cleanName = rawName.split(":")[0].split("=")[0].replace(/^[.]/, "").trim();
    const pinyins = Array.isArray(item?.pinyins) && item.pinyins.length
        ? item.pinyins.map(p => String(p).toLowerCase())
        : textToPinyins(cleanName);
    const initials = (item?.initials && String(item.initials).trim())
        ? String(item.initials).toLowerCase()
        : textToInitials(pinyins);
    const xiaohe = (item?.xiaohe && String(item.xiaohe).trim())
        ? String(item.xiaohe).toLowerCase()
        : pinyinsToXiaohe(pinyins);
    return { pinyins, initials, xiaohe };
}
