use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// SnapLang 程序（完整项目）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Program {
    /// 舞台定义
    pub stage: Option<StageNode>,

    /// 所有角色定义
    pub sprites: Vec<SpriteNode>,
}

/// 舞台节点
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StageNode {
    /// 宽度
    pub width: f64,

    /// 高度
    pub height: f64,

    /// 背景列表
    pub backdrops: Vec<BackdropNode>,

    /// 当前背景索引
    pub current_backdrop: usize,

    /// 声音列表
    pub sounds: Vec<SoundNode>,

    /// 音量
    pub volume: f64,

    /// 变量定义
    pub variables: HashMap<String, Expression>,

    /// 列表定义
    pub lists: HashMap<String, Vec<Expression>>,

    /// 事件处理器
    pub event_handlers: Vec<EventHandler>,
}

/// 角色节点
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpriteNode {
    /// 名称
    pub name: String,

    /// 造型列表
    pub costumes: Vec<CostumeNode>,

    /// 初始位置
    pub initial_x: f64,
    pub initial_y: f64,

    /// 初始方向
    pub initial_direction: f64,

    /// 初始大小
    pub initial_size: f64,

    /// 可见性
    pub visible: bool,

    /// 可拖拽
    pub draggable: bool,

    /// 旋转方式
    pub rotation_style: String,

    /// 声音列表
    pub sounds: Vec<SoundNode>,

    /// 音量
    pub volume: f64,

    /// 私有变量
    pub private_variables: HashMap<String, Expression>,

    /// 私有列表
    pub private_lists: HashMap<String, Vec<Expression>>,

    /// 事件处理器
    pub event_handlers: Vec<EventHandler>,

    /// 自定义方法
    pub custom_methods: Vec<MethodDefinition>,
}

/// 背景节点
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackdropNode {
    pub name: String,
    pub file: String,
    pub rotation_center: (f64, f64),
}

/// 造型节点
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CostumeNode {
    pub name: String,
    pub file: String,
    pub rotation_center: (f64, f64),
    pub resolution: Option<u32>,
}

/// 声音节点
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SoundNode {
    pub name: String,
    pub file: String,
    pub sample_rate: Option<u32>,
}

/// 事件处理器
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EventHandler {
    /// 事件类型
    pub event: EventType,

    /// 处理语句
    pub body: Vec<Statement>,
}

/// 事件类型
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum EventType {
    /// 当绿旗被点击
    WhenFlagClicked,

    /// 当按键被按下
    WhenKeyPressed(String),

    /// 当角色被点击
    WhenClicked,

    /// 当背景切换到
    WhenBackdropSwitches(String),

    /// 当收到消息
    WhenMessageReceived(String),

    /// 当作为克隆体启动
    WhenCloneStarts,
}

/// 方法定义
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MethodDefinition {
    /// 方法名
    pub name: String,

    /// 参数列表
    pub params: Vec<String>,

    /// 返回类型（可选）
    pub return_type: Option<String>,

    /// 方法体
    pub body: Vec<Statement>,
}

/// 语句
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum Statement {
    /// 变量声明/赋值: 设 x = 10
    VarAssignment {
        name: String,
        value: Expression,
    },

    /// 变量改变: 改变(x, 增加: 5)
    VarChange {
        name: String,
        delta: Expression,
    },

    /// 表达式语句
    Expression(Expression),

    /// 条件语句: 如果 condition { ... } 否则 { ... }
    If {
        condition: Expression,
        then_body: Vec<Statement>,
        else_body: Option<Vec<Statement>>,
    },

    /// 重复循环: 重复 10 次 { ... }
    Repeat {
        times: Expression,
        body: Vec<Statement>,
    },

    /// 无限循环: 重复 无限 次 { ... }
    Forever {
        body: Vec<Statement>,
    },

    /// 条件循环: 重复 直到 condition { ... }
    RepeatUntil {
        condition: Expression,
        body: Vec<Statement>,
    },

    /// For-each 循环: 重复 (变量) 从 1 到 n { ... }
    ForEach {
        variable: String,
        count: Expression,
        body: Vec<Statement>,
    },

    /// 等待
    Wait {
        seconds: Expression,
    },

    /// 等待帧
    WaitFrame,

    /// 跳出循环
    Break,

    /// 继续循环
    Continue,

    /// 返回
    Return {
        value: Option<Expression>,
    },

    /// 广播消息
    Broadcast {
        message: String,
        wait: bool,
    },

    /// 停止
    Stop {
        target: StopTarget,
    },

    /// 创建克隆体
    CreateClone {
        sprite: String,
    },

    /// 删除此克隆体
    DeleteClone,
}

/// 停止目标
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum StopTarget {
    All,
    ThisScript,
    OtherScripts,
}

/// 表达式
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum Expression {
    /// 数字字面量
    Number(f64),

    /// 字符串字面量
    String(String),

    /// 布尔字面量
    Boolean(bool),

    /// 标识符（变量引用）
    Identifier(String),

    /// 列表字面量
    List(Vec<Expression>),

    /// 二元运算
    Binary {
        left: Box<Expression>,
        operator: BinaryOp,
        right: Box<Expression>,
    },

    /// 一元运算
    Unary {
        operator: UnaryOp,
        operand: Box<Expression>,
    },

    /// 函数调用
    Call {
        name: String,
        args: Vec<Expression>,
    },

    /// 属性访问: sprite.x坐标
    Property {
        object: Box<Expression>,
        property: String,
    },

    /// 列表访问: list[index]
    Index {
        list: Box<Expression>,
        index: Box<Expression>,
    },

    /// Lambda 表达式: 函数(x, y) { 返回 x + y }
    Lambda {
        params: Vec<String>,
        body: Vec<Statement>,
    },
}

/// 二元运算符
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum BinaryOp {
    // 算术
    Add,      // +
    Sub,      // -
    Mul,      // *
    Div,      // /
    Mod,      // %

    // 比较
    Equal,    // =
    NotEqual, // !=
    Greater,  // >
    GreaterEq, // >=
    Less,     // <
    LessEq,   // <=

    // 逻辑
    And,      // 且
    Or,       // 或
}

/// 一元运算符
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum UnaryOp {
    Neg,  // -
    Not,  // 非
}

impl Program {
    pub fn new() -> Self {
        Self {
            stage: None,
            sprites: Vec::new(),
        }
    }
}

impl Default for Program {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_program_creation() {
        let program = Program::new();
        assert!(program.stage.is_none());
        assert!(program.sprites.is_empty());
    }

    #[test]
    fn test_expression_number() {
        let expr = Expression::Number(42.0);
        match expr {
            Expression::Number(n) => assert_eq!(n, 42.0),
            _ => panic!("Expected Number"),
        }
    }

    #[test]
    fn test_binary_expression() {
        let expr = Expression::Binary {
            left: Box::new(Expression::Number(10.0)),
            operator: BinaryOp::Add,
            right: Box::new(Expression::Number(5.0)),
        };

        match expr {
            Expression::Binary { operator, .. } => {
                assert_eq!(operator, BinaryOp::Add);
            }
            _ => panic!("Expected Binary"),
        }
    }
}
