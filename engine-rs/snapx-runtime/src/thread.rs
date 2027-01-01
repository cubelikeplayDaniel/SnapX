use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use crate::value::Value;
use crate::sprite::RotationStyle;

/// 函数调用栈帧
#[derive(Debug, Clone)]
pub struct CallFrame {
    /// 调用返回后的指令位置
    pub return_pc: usize,
    /// 调用者的局部变量快照（用于恢复）
    pub local_vars: HashMap<String, Value>,
    /// 调用者的指令序列（若切换了方法指令）
    pub instructions: Option<Vec<Instruction>>,
}

/// 脚本线程（协程）
#[derive(Debug, Clone)]
pub struct ScriptThread {
    /// 线程唯一ID
    pub id: ThreadId,

    /// 所属角色（None 表示舞台脚本）
    pub sprite_id: Option<String>,

    /// 字节码指令
    pub instructions: Vec<Instruction>,

    /// 程序计数器
    pub program_counter: usize,

    /// 执行栈
    pub stack: Vec<Value>,

    /// 局部变量
    pub local_vars: HashMap<String, Value>,

    /// 函数调用栈
    pub call_stack: Vec<CallFrame>,

    /// 线程状态
    pub state: ThreadState,

    /// 循环栈（用于break/continue）
    pub loop_stack: Vec<LoopContext>,
}

/// 线程ID
pub type ThreadId = usize;

/// 线程状态
#[derive(Debug, Clone, PartialEq)]
pub enum ThreadState {
    /// 正在运行
    Running,

    /// 等待指定时间
    Waiting(f64), // 等待到的绝对时间（秒）

    /// 等待下一帧
    WaitingForFrame,

    /// 等待条件为真
    WaitingForCondition(Condition),

    /// 等待声音播放完成
    WaitingForSound(String),

    /// 等待广播消息处理完成
    WaitingForBroadcast(Vec<ThreadId>),

    /// 等待用户回答提问
    WaitingForAnswer,

    /// 已完成
    Finished,

    /// 已暂停
    Paused,
}

/// 条件（用于 "等待直到" 块）
#[derive(Debug, Clone, PartialEq)]
pub struct Condition {
    pub bytecode: Vec<u8>,
}

/// 循环上下文
#[derive(Debug, Clone)]
pub struct LoopContext {
    /// 循环开始的指令位置
    pub start_pc: usize,

    /// 循环结束的指令位置
    pub end_pc: usize,

    /// 循环类型
    pub loop_type: LoopType,
}

/// 循环类型
#[derive(Debug, Clone, PartialEq)]
pub enum LoopType {
    /// 重复 N 次
    Repeat(usize, usize), // (当前次数, 总次数)

    /// 重复无限次
    Forever,

    /// 重复直到条件为真
    RepeatUntil,
}

/// 字节码指令
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum Instruction {
    // ========== 栈操作 ==========
    /// 压入常量
    PushConst(Value),

    /// 弹出栈顶
    Pop,

    /// 复制栈顶
    Dup,

    // ========== 变量操作 ==========
    /// 加载变量
    LoadVar(String),

    /// 存储变量
    StoreVar(String),

    /// 加载局部变量
    LoadLocal(String),

    /// 存储局部变量
    StoreLocal(String),

    // ========== 运算 ==========
    /// 加法
    Add,

    /// 减法
    Sub,

    /// 乘法
    Mul,

    /// 除法
    Div,

    /// 取余
    Mod,

    /// 比较：大于
    Greater,

    /// 比较：小于
    Less,

    /// 比较：等于
    Equal,

    /// 比较：不等于
    NotEqual,

    /// 比较：大于等于
    GreaterEqual,

    /// 比较：小于等于
    LessEqual,

    /// 逻辑：与
    And,

    /// 逻辑：或
    Or,

    /// 逻辑：非
    Not,

    // ========== 控制流 ==========
    /// 跳转
    Jump(usize),

    /// 条件跳转（如果栈顶为假）
    JumpIfFalse(usize),

    /// 跳出循环
    Break,

    /// 继续循环
    Continue,

    /// 返回
    Return,

    // ========== 循环 ==========
    /// 开始重复循环
    StartRepeat(usize), // 重复次数

    /// 开始无限循环
    StartForever,

    /// 开始重复直到循环
    StartRepeatUntil,

    /// 结束循环
    EndLoop,

    // ========== 等待 ==========
    /// 让步当前时间片 (Yield)
    Yield,

    /// 等待指定秒数
    Wait(f64),

    /// 等待下一帧
    WaitFrame,

    /// 等待直到条件为真
    WaitUntil(Vec<u8>),

    // ========== 运动 ==========
    /// 移动 N 步
    Move(f64),

    /// 转动角度
    Turn(f64),

    /// 面向方向
    PointInDirection(f64),

    /// 面向另一个角色
    PointTowards(String),

    /// 面向鼠标
    PointTowardsMouse,

    /// 移动到坐标
    GoTo(f64, f64),

    /// 移动到角色
    GoToSprite(String),

    /// 滑行到坐标
    GlideTo(f64, f64, f64), // x, y, 时间

    /// 改变 X
    ChangeX(f64),

    /// 改变 Y
    ChangeY(f64),

    /// 设置 X
    SetX(f64),

    /// 设置 Y
    SetY(f64),

    /// 设置旋转方式
    SetRotationStyle(RotationStyle),

    /// 碰到边缘时反弹
    BounceOnEdge,

    // ========== 外观 ==========
    /// 说话
    Say(String, Option<f64>), // 内容, 持续时间

    /// 思考
    Think(String, Option<f64>),

    /// 显示
    Show,

    /// 隐藏
    Hide,

    /// 切换造型
    SwitchCostume(String),

    /// 下一个造型
    NextCostume,

    /// 切换背景
    SwitchBackdrop(String),

    /// 下一个背景
    NextBackdrop,

    /// 改变大小
    ChangeSize(f64),

    /// 设置大小
    SetSize(f64),

    /// 改变特效
    ChangeEffect(EffectType, f64),

    /// 设置特效
    SetEffect(EffectType, f64),

    /// 清除图形特效
    ClearEffects,

    /// 移到最前面
    GoToFront,

    /// 移到最后面
    GoToBack,

    /// 向前/后移动图层
    GoLayers(i32),

    // ========== 音乐扩展 (Music Extension) ==========
    /// 演奏鼓声 (drum_type, beats)
    MusicPlayDrum(f64, f64),

    /// 演奏音符 (note, beats)
    MusicPlayNote(f64, f64),

    /// 休息节拍 (beats)
    MusicRest(f64),

    /// 设置乐器 (instrument)
    MusicSetInstrument(f64),

    /// 设置节拍 (tempo)
    MusicSetTempo(f64),

    /// 改变节拍 (delta)
    MusicChangeTempo(f64),

    /// 获取当前节拍
    MusicGetTempo,

    // ========== 视频侦测扩展 (Video Sensing) ==========
    /// 设置视频状态 (on, off, on-flipped)
    VideoSetState(String),

    /// 设置视频透明度 (transparency 0-100)
    VideoSetTransparency(f64),

    // ========== 声音 ==========
    /// 播放声音
    PlaySound(String, bool), // 名称, 是否等待完成

    /// 停止所有声音
    StopAllSounds,

    /// 改变音量
    ChangeVolume(f64),

    /// 设置音量
    SetVolume(f64),

    /// 清除音效 (Pitch, Pan, etc.)
    ClearSoundEffects,

    /// 改变音效 (Pitch, Pan)
    ChangeSoundEffect(String, f64),

    /// 设置音效 (Pitch, Pan)
    SetSoundEffect(String, f64),

    // ========== 事件 ==========
    /// 广播消息
    Broadcast(String, bool), // 消息, 是否等待

    // ========== 控制 ==========
    /// 停止
    Stop(StopTarget),

    /// 创建克隆体
    CreateClone(String),

    /// 删除此克隆体
    DeleteThisClone,

    // ========== 侦测 ==========
    /// 碰到某个角色
    Touching(String),

    /// 碰到鼠标
    TouchingMouse,

    /// 碰到边缘
    TouchingEdge,

    /// 碰到颜色
    TouchingColor(u32),

    /// 颜色碰到颜色
    ColorTouchingColor(u32, u32),

    /// 距离
    DistanceTo(DistanceTarget),

    /// 询问并等待
    Ask(String),

    /// 获取询问回答 (Answer)
    GetAnswer,

    /// 设置拖动模式 (可拖动 / 不可拖动)
    SetDragMode(bool),

    /// 按键被按下
    KeyPressed(String),

    /// 鼠标被按下
    MouseDown,

    /// 鼠标 X 坐标
    MouseX,

    /// 鼠标 Y 坐标
    MouseY,

    /// 计时器
    Timer,

    /// 重置计时器
    ResetTimer,

    /// 获取角色或舞台属性 (x position, y position, direction, costume number/name, size, volume, backdrop number/name, variable value)
    AttributeOf(String, String), // (属性名, 目标对象名)

    /// 距2000年的天数
    DaysSince2000,

    /// 当前时间属性 (year, month, date, dayofweek, hour, minute, second)
    CurrentTime(String),

    /// 响度 (Loudness)
    Loudness,

    /// 用户名 (Username)
    Username,

    // ========== 函数调用 ==========
    /// 调用自定义块
    CallCustomBlock(String),

    /// 调用函数
    CallFunction,

    // ========== 列表操作 ==========
    /// 添加到列表
    ListAdd(String),

    /// 删除列表项
    ListDelete(String, ListIndex),

    /// 插入到列表
    ListInsert(String, usize),

    /// 替换列表项
    ListReplace(String, usize),

    /// 获取列表项
    ListGet(String, ListIndex),

    /// 列表长度
    ListLength(String),

    /// 列表包含
    ListContains(String),

    /// 获取列表项索引（1-based）
    ListItemNum(String),

    /// 清空列表
    ListClear(String),

    // ========== 字符串与数学扩展 ==========
    /// 字符串连接
    StringJoin,

    /// 字符串切片/字符提取 (1-based: letter, string)
    LetterOf,

    /// 字符串长度
    StringLength,

    /// 字符串包含 (string, sub)
    StringContains,

    /// 随机数 (from, to)
    Random,

    /// 四舍五入
    Round,

    /// 单目数学运算 (abs, sqrt, sin, cos, tan, ln, log, e^, 10^, etc.)
    MathOp(String),

    // ========== 画笔扩展 (Pen Extension) ==========
    /// 清空画笔
    PenClear,

    /// 落笔
    PenDown,

    /// 抬笔
    PenUp,

    /// 设置画笔颜色 (RGB / Hex / Color)
    PenSetColor,

    /// 设置画笔尺寸
    PenSetSize,

    /// 改变画笔尺寸
    PenChangeSize,

    /// 设置画笔参数 (ColorParam: color, saturation, brightness, transparency)
    PenSetParam(PenParam),

    /// 改变画笔参数 (ColorParam: color, saturation, brightness, transparency)
    PenChangeParam(PenParam),

    /// 设置画笔透明度
    PenSetTransparency,

    /// 改变画笔透明度
    PenChangeTransparency,

    /// 盖章
    PenStamp,

    /// 标签伪指令（在字节码汇编/跳转链接时解析）
    Label(usize),
}

/// 画笔参数类型
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PenParam {
    Color,
    Saturation,
    Brightness,
    Transparency,
}

/// 特效类型
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EffectType {
    Color,
    Fisheye,
    Whirl,
    Pixelate,
    Mosaic,
    Brightness,
    Ghost,
}

/// 停止目标
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum StopTarget {
    All,
    ThisScript,
    OtherScriptsInSprite,
}

/// 距离目标
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum DistanceTarget {
    Mouse,
    Sprite(String),
}

/// 列表索引
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum ListIndex {
    Index(usize),
    Last,
    Random,
    All,
}

impl ScriptThread {
    /// 创建新线程
    pub fn new(id: ThreadId, sprite_id: Option<String>, instructions: Vec<Instruction>) -> Self {
        Self {
            id,
            sprite_id,
            instructions,
            program_counter: 0,
            stack: Vec::new(),
            local_vars: HashMap::new(),
            call_stack: Vec::new(),
            state: ThreadState::Running,
            loop_stack: Vec::new(),
        }
    }

    /// 是否正在运行
    pub fn is_running(&self) -> bool {
        matches!(self.state, ThreadState::Running)
    }

    /// 是否已完成
    pub fn is_finished(&self) -> bool {
        matches!(self.state, ThreadState::Finished)
    }

    /// 获取当前指令
    pub fn current_instruction(&self) -> Option<&Instruction> {
        self.instructions.get(self.program_counter)
    }

    /// 推进到下一条指令（支持函数调用返回）
    pub fn advance(&mut self) {
        if self.program_counter == usize::MAX {
            self.program_counter = 0;
        } else {
            self.program_counter += 1;
        }
        while self.program_counter >= self.instructions.len() {
            if let Some(frame) = self.call_stack.pop() {
                self.program_counter = frame.return_pc;
                self.local_vars = frame.local_vars;
                if let Some(prev_instructions) = frame.instructions {
                    self.instructions = prev_instructions;
                }
            } else {
                self.state = ThreadState::Finished;
                break;
            }
        }
    }

    /// 跳转到指定位置
    pub fn jump(&mut self, target: usize) {
        self.program_counter = target;
    }

    /// 压栈
    pub fn push(&mut self, value: Value) {
        self.stack.push(value);
    }

    /// 弹栈
    pub fn pop(&mut self) -> Option<Value> {
        self.stack.pop()
    }

    /// 查看栈顶
    pub fn peek(&self) -> Option<&Value> {
        self.stack.last()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_thread_creation() {
        let thread = ScriptThread::new(0, None, vec![
            Instruction::PushConst(Value::Number(42.0)),
            Instruction::Pop,
        ]);
        assert_eq!(thread.id, 0);
        assert!(thread.is_running());
    }

    #[test]
    fn test_stack_operations() {
        let mut thread = ScriptThread::new(0, None, vec![]);
        thread.push(Value::Number(10.0));
        thread.push(Value::Number(20.0));
        assert_eq!(thread.stack.len(), 2);

        let top = thread.pop();
        assert_eq!(top.unwrap().as_number(), 20.0);
    }
}
