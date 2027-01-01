use std::fmt;

/// Token 类型
#[derive(Debug, Clone, PartialEq)]
pub struct Token {
    pub kind: TokenKind,
    pub lexeme: String,
    pub line: usize,
    pub column: usize,
}

/// Token 种类
#[derive(Debug, Clone, PartialEq)]
pub enum TokenKind {
    // ========== 字面量 ==========
    Number(f64),
    String(String),
    True,
    False,

    // ========== 标识符 ==========
    Identifier(String),

    // ========== 关键字（中文）==========
    // 结构
    Stage,        // 舞台
    Sprite,       // 角色
    Costume,      // 造型
    Sound,        // 声音
    Backdrop,     // 背景

    // 数据
    PrivateVariable, // 私有变量
    PrivateList,     // 私有列表
    Variable,     // 变量
    List,         // 列表
    Private,      // 私有
    Set,          // 设

    // 控制流
    If,           // 如果
    Else,         // 否则
    ElseIf,       // 否则如果
    Repeat,       // 重复
    Forever,      // 无限
    Until,        // 直到
    Times,        // 次
    While,        // 当
    Break,        // 跳出循环
    Continue,     // 继续循环

    // 事件
    When,         // 当
    WhenFlagClicked, // 当绿旗被点击
    Clicked,      // 被点击
    Pressed,      // 被按下
    Received,     // 收到消息
    SwitchesTo,   // 切换到

    // 函数
    Define,       // 定义
    Function,     // 函数
    Return,       // 返回

    // 运动
    Move,         // 移动
    Turn,         // 转动
    TurnRight,    // 右转
    TurnLeft,     // 左转
    GoTo,         // 移到
    GlideTo,      // 滑行到
    PointTowards, // 面向
    ChangeX,      // 改变x
    ChangeY,      // 改变y

    // 外观
    Say,          // 说
    Think,        // 思考
    Show,         // 显示
    Hide,         // 隐藏
    Switch,       // 切换
    Next,         // 下一个
    Change,       // 改变
    Clear,        // 清除
    Grow,         // 变大
    Shrink,       // 变小

    // 声音
    Play,         // 播放
    Stop,         // 停止

    // 事件相关
    Broadcast,    // 广播
    Wait,         // 等待
    Frame,        // 帧

    // 克隆
    Clone,        // 克隆体
    Create,       // 创建
    Delete,       // 删除

    // 逻辑运算
    And,          // 且
    Or,           // 或
    Not,          // 非

    // 其他关键字
    To,           // 到
    From,         // 从
    In,           // 在
    As,           // 作为
    Of,           // 的
    With,         // 用
    For,          // 为

    // ========== 符号 ==========
    LeftBrace,    // {
    RightBrace,   // }
    LeftParen,    // (
    LeftBracket,  // [
    RightParen,   // )
    RightBracket, // ]
    Comma,        // ,
    Colon,        // :
    Semicolon,    // ;
    Dot,          // .
    Arrow,        // ->

    // ========== 运算符 ==========
    Plus,         // +
    Minus,        // -
    Star,         // *
    Slash,        // /
    Percent,      // %
    Equal,        // =
    EqualEqual,   // ==
    NotEqual,     // !=
    Greater,      // >
    GreaterEqual, // >=
    Less,         // <
    LessEqual,    // <=

    // ========== 特殊 ==========
    Newline,
    Eof,
    Invalid(String),
}

impl Token {
    pub fn new(kind: TokenKind, lexeme: String, line: usize, column: usize) -> Self {
        Self {
            kind,
            lexeme,
            line,
            column,
        }
    }
}

impl fmt::Display for TokenKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TokenKind::Number(n) => write!(f, "Number({})", n),
            TokenKind::String(s) => write!(f, "String(\"{}\")", s),
            TokenKind::Identifier(s) => write!(f, "Identifier({})", s),
            TokenKind::Invalid(s) => write!(f, "Invalid({})", s),
            _ => write!(f, "{:?}", self),
        }
    }
}

/// 关键字映射（中文到 TokenKind）
pub fn get_keyword(word: &str) -> Option<TokenKind> {
    match word {
        // 结构
        "舞台" => Some(TokenKind::Stage),
        "角色" => Some(TokenKind::Sprite),
        "造型" => Some(TokenKind::Costume),
        "声音" => Some(TokenKind::Sound),
        "背景" => Some(TokenKind::Backdrop),

        // 数据
        "私有变量" => Some(TokenKind::PrivateVariable),
        "私有列表" => Some(TokenKind::PrivateList),
        "变量" => Some(TokenKind::Variable),
        "列表" => Some(TokenKind::List),
        "私有" => Some(TokenKind::Private),
        "设" => Some(TokenKind::Set),

        // 控制流
        "如果" => Some(TokenKind::If),
        "否则" => Some(TokenKind::Else),
        "否则如果" => Some(TokenKind::ElseIf),
        "重复" => Some(TokenKind::Repeat),
        "重复直到" => Some(TokenKind::Repeat),
        "无限" => Some(TokenKind::Forever),
        "直到" => Some(TokenKind::Until),
        "次" => Some(TokenKind::Times),
        "当" => Some(TokenKind::When),
        "跳出循环" => Some(TokenKind::Break),
        "继续循环" => Some(TokenKind::Continue),

        // 事件
        "当绿旗被点击" => Some(TokenKind::WhenFlagClicked),
        "被点击" => Some(TokenKind::Clicked),
        "被按下" => Some(TokenKind::Pressed),
        "收到消息" => Some(TokenKind::Received),
        "切换到" => Some(TokenKind::SwitchesTo),

        // 函数
        "定义" => Some(TokenKind::Define),
        "函数" => Some(TokenKind::Function),
        "返回" => Some(TokenKind::Return),

        // 运动
        "移动" => Some(TokenKind::Move),
        "转动" => Some(TokenKind::Turn),
        "右转" => Some(TokenKind::TurnRight),
        "左转" => Some(TokenKind::TurnLeft),
        "移到" => Some(TokenKind::GoTo),
        "滑行" | "滑行到" => Some(TokenKind::GlideTo),
        "面向" | "面向方向" => Some(TokenKind::PointTowards),
        "改变x" | "改变X" => Some(TokenKind::ChangeX),
        "改变y" | "改变Y" => Some(TokenKind::ChangeY),

        // 外观
        "说" => Some(TokenKind::Say),
        "思考" => Some(TokenKind::Think),
        "显示" => Some(TokenKind::Show),
        "隐藏" => Some(TokenKind::Hide),
        "切换" => Some(TokenKind::Switch),
        "下一个" | "下一个造型" => Some(TokenKind::Next),
        "改变" => Some(TokenKind::Change),
        "清除" => Some(TokenKind::Clear),
        "变大" => Some(TokenKind::Grow),
        "变小" => Some(TokenKind::Shrink),

        // 声音
        "播放" => Some(TokenKind::Play),
        "停止" => Some(TokenKind::Stop),

        // 事件相关
        "广播" => Some(TokenKind::Broadcast),
        "等待" => Some(TokenKind::Wait),
        "帧" => Some(TokenKind::Frame),

        // 克隆
        "克隆体" => Some(TokenKind::Clone),
        "创建" => Some(TokenKind::Create),
        "删除" => Some(TokenKind::Delete),

        // 逻辑
        "且" => Some(TokenKind::And),
        "或" => Some(TokenKind::Or),
        "非" => Some(TokenKind::Not),
        "真" => Some(TokenKind::True),
        "假" => Some(TokenKind::False),

        // 其他
        "到" => Some(TokenKind::To),
        "从" => Some(TokenKind::From),
        "在" => Some(TokenKind::In),
        "作为" => Some(TokenKind::As),
        "的" => Some(TokenKind::Of),
        "用" => Some(TokenKind::With),
        "为" => Some(TokenKind::For),

        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_keyword_lookup() {
        assert_eq!(get_keyword("舞台"), Some(TokenKind::Stage));
        assert_eq!(get_keyword("角色"), Some(TokenKind::Sprite));
        assert_eq!(get_keyword("如果"), Some(TokenKind::If));
        assert_eq!(get_keyword("未知"), None);
    }
}
