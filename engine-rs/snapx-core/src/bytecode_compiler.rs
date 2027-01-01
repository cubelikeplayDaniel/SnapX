use snapx_lang::ast::*;
use snapx_runtime::thread::{Instruction, StopTarget as RuntimeStopTarget, EffectType as RuntimeEffectType, ListIndex};
use snapx_runtime::value::Value;
use std::collections::HashMap;

/// 将 AST 语句与表达式编译为虚拟机指令的编译器
pub struct BytecodeCompiler {
    /// 标签与跳转管理
    label_counter: usize,
    /// 自定义方法原型映射：方法名 -> (参数列表)
    methods: HashMap<String, Vec<String>>,
    /// 当前编译作用域的局部参数/变量
    local_params: Vec<String>,
}

impl BytecodeCompiler {
    pub fn new() -> Self {
        Self {
            label_counter: 0,
            methods: HashMap::new(),
            local_params: Vec::new(),
        }
    }

    /// 生成唯一跳转标号
    fn new_label(&mut self) -> usize {
        let l = self.label_counter;
        self.label_counter += 1;
        l
    }

    /// 编译整个程序，返回各角色事件处理器及自定义方法的字节码
    pub fn compile_program(&mut self, program: &Program) -> CompiledProgram {
        let mut compiled = CompiledProgram::default();

        // 收集自定义方法签名
        for sprite in &program.sprites {
            for method in &sprite.custom_methods {
                self.methods.insert(method.name.clone(), method.params.clone());
            }
        }

        // 编译舞台事件
        if let Some(stage) = &program.stage {
            for handler in &stage.event_handlers {
                let instrs = self.compile_statements(&handler.body);
                compiled.stage_events.push((handler.event.clone(), instrs));
            }
        }

        // 编译各角色
        for sprite in &program.sprites {
            let mut sprite_compiled = CompiledSprite {
                name: sprite.name.clone(),
                event_handlers: Vec::new(),
                methods: HashMap::new(),
            };

            // 编译事件
            for handler in &sprite.event_handlers {
                let instrs = self.compile_statements(&handler.body);
                sprite_compiled.event_handlers.push((handler.event.clone(), instrs));
            }

            // 编译自定义方法
            for method in &sprite.custom_methods {
                self.local_params = method.params.clone();
                let instrs = self.compile_statements(&method.body);
                self.local_params.clear();
                sprite_compiled.methods.insert(method.name.clone(), instrs);
            }

            compiled.sprites.push(sprite_compiled);
        }

        compiled
    }

    /// 编译语句列表
    pub fn compile_statements(&mut self, stmts: &[Statement]) -> Vec<Instruction> {
        let mut instrs = Vec::new();
        for stmt in stmts {
            self.compile_statement(stmt, &mut instrs);
        }
        Self::resolve_labels(instrs)
    }

    /// 解析并消除 Label 指令，将所有 Jump/JumpIfFalse 的 Label ID 替换为具体的指令 PC
    fn resolve_labels(raw_instrs: Vec<Instruction>) -> Vec<Instruction> {
        let mut label_positions = HashMap::new();
        let mut instruction_count = 0;

        // 第一遍扫描：计算去掉 Label 后的各指令 PC，并记录每个 Label ID 对应的真实 PC
        for inst in &raw_instrs {
            if let Instruction::Label(label_id) = inst {
                label_positions.insert(*label_id, instruction_count);
            } else {
                instruction_count += 1;
            }
        }

        // 第二遍扫描：重写跳转指令目标并过滤掉 Label 伪指令
        let mut resolved = Vec::with_capacity(instruction_count);
        for inst in raw_instrs {
            match inst {
                Instruction::Label(_) => {
                    // 伪指令，不放入最终执行字节码
                }
                Instruction::Jump(label_id) => {
                    let target_pc = label_positions.get(&label_id).copied().unwrap_or(label_id);
                    resolved.push(Instruction::Jump(target_pc));
                }
                Instruction::JumpIfFalse(label_id) => {
                    let target_pc = label_positions.get(&label_id).copied().unwrap_or(label_id);
                    resolved.push(Instruction::JumpIfFalse(target_pc));
                }
                other => resolved.push(other),
            }
        }

        resolved
    }

    /// 判断表达式是否为无返回值的内置动作指令（void command）
    fn is_void_call(expr: &Expression) -> bool {
        if let Expression::Call { name, .. } = expr {
            matches!(name.as_str(),
                "移动" | "右转" | "左转" | "移到" | "滑行到" | "在指定秒数内滑行到" |
                "面向方向" | "面向" | "改变x" | "改变y" | "设置x" | "设x" | "设置y" | "设y" | "碰到边缘就反弹" |
                "说" | "说话" | "思考" | "显示" | "隐藏" | "播放声音" | "播放声音直到结束" |
                "切换造型" | "下一个造型" | "切换背景" | "下一个背景" |
                "改变大小" | "设置大小" | "设大小" | "改变特效" | "设置特效" | "清除图形特效" |
                "移到最前面" | "移到最后面" | "改变图层" |
                "停止所有声音" | "改变音量" | "设置音量" |
                "重置计时器" | "询问" |
                "添加到列表" | "从列表删除" | "清空列表" | "插入到列表" | "替换列表项" |
                "清空画笔" | "全部擦除" | "落笔" | "抬笔" | "设置画笔颜色" | "设置画笔粗细" | "设置画笔尺寸" | "改变画笔尺寸" | "盖章"
            )
        } else {
            false
        }
    }

    /// 编译单条语句
    fn compile_statement(&mut self, stmt: &Statement, instrs: &mut Vec<Instruction>) {
        match stmt {
            Statement::VarAssignment { name, value } => {
                self.compile_expression(value, instrs);
                instrs.push(Instruction::StoreVar(name.clone()));
            }

            Statement::VarChange { name, delta } => {
                instrs.push(Instruction::LoadVar(name.clone()));
                self.compile_expression(delta, instrs);
                instrs.push(Instruction::Add);
                instrs.push(Instruction::StoreVar(name.clone()));
            }

            Statement::Expression(expr) => {
                let is_void = Self::is_void_call(expr);
                self.compile_expression(expr, instrs);
                if !is_void {
                    instrs.push(Instruction::Pop);
                }
            }

            Statement::If { condition, then_body, else_body } => {
                self.compile_expression(condition, instrs);
                let else_label = self.new_label();
                let end_label = self.new_label();

                instrs.push(Instruction::JumpIfFalse(else_label));

                // Then 分支
                for s in then_body {
                    self.compile_statement(s, instrs);
                }

                if let Some(else_stmts) = else_body {
                    instrs.push(Instruction::Jump(end_label));
                    instrs.push(Instruction::Label(else_label));
                    for s in else_stmts {
                        self.compile_statement(s, instrs);
                    }
                    instrs.push(Instruction::Label(end_label));
                } else {
                    instrs.push(Instruction::Label(else_label));
                }
            }

            Statement::Repeat { times, body } => {
                self.compile_expression(times, instrs);
                instrs.push(Instruction::StartRepeat(0));
                for s in body {
                    self.compile_statement(s, instrs);
                }
                instrs.push(Instruction::Yield);
                instrs.push(Instruction::EndLoop);
            }

            Statement::Forever { body } => {
                instrs.push(Instruction::StartForever);
                for s in body {
                    self.compile_statement(s, instrs);
                }
                instrs.push(Instruction::Yield);
                instrs.push(Instruction::EndLoop);
            }

            Statement::RepeatUntil { condition, body } => {
                instrs.push(Instruction::StartRepeatUntil);
                self.compile_expression(condition, instrs);
                for s in body {
                    self.compile_statement(s, instrs);
                }
                instrs.push(Instruction::Yield);
                instrs.push(Instruction::EndLoop);
            }

            Statement::ForEach { variable, count, body } => {
                // 初始化循环变量 = 1
                instrs.push(Instruction::PushConst(Value::Number(1.0)));
                instrs.push(Instruction::StoreVar(variable.clone()));

                let start_label = self.new_label();
                let end_label = self.new_label();

                instrs.push(Instruction::Label(start_label));
                instrs.push(Instruction::LoadVar(variable.clone()));
                self.compile_expression(count, instrs);
                instrs.push(Instruction::LessEqual);
                instrs.push(Instruction::JumpIfFalse(end_label));

                for s in body {
                    self.compile_statement(s, instrs);
                }

                // 递增 i = i + 1
                instrs.push(Instruction::LoadVar(variable.clone()));
                instrs.push(Instruction::PushConst(Value::Number(1.0)));
                instrs.push(Instruction::Add);
                instrs.push(Instruction::StoreVar(variable.clone()));

                instrs.push(Instruction::Jump(start_label));
                instrs.push(Instruction::Label(end_label));
            }

            Statement::Wait { seconds } => {
                if let Expression::Number(n) = seconds {
                    instrs.push(Instruction::Wait(*n));
                } else {
                    self.compile_expression(seconds, instrs);
                    instrs.push(Instruction::Wait(0.0));
                }
            }

            Statement::WaitFrame => {
                instrs.push(Instruction::WaitFrame);
            }

            Statement::Break => {
                instrs.push(Instruction::Break);
            }

            Statement::Continue => {
                instrs.push(Instruction::Continue);
            }

            Statement::Return { value } => {
                if let Some(v) = value {
                    self.compile_expression(v, instrs);
                }
                instrs.push(Instruction::Return);
            }

            Statement::Broadcast { message, wait } => {
                instrs.push(Instruction::Broadcast(message.clone(), *wait));
            }

            Statement::Stop { target } => {
                let t = match target {
                    snapx_lang::StopTarget::All => RuntimeStopTarget::All,
                    snapx_lang::StopTarget::ThisScript => RuntimeStopTarget::ThisScript,
                    snapx_lang::StopTarget::OtherScripts => RuntimeStopTarget::OtherScriptsInSprite,
                };
                instrs.push(Instruction::Stop(t));
            }

            Statement::CreateClone { sprite } => {
                instrs.push(Instruction::CreateClone(sprite.clone()));
            }

            Statement::DeleteClone => {
                instrs.push(Instruction::DeleteThisClone);
            }
        }
    }

    /// 编译表达式并压入栈
    pub fn compile_expression(&mut self, expr: &Expression, instrs: &mut Vec<Instruction>) {
        match expr {
            Expression::Number(n) => {
                instrs.push(Instruction::PushConst(Value::Number(*n)));
            }

            Expression::String(s) => {
                instrs.push(Instruction::PushConst(Value::String(s.clone())));
            }

            Expression::Boolean(b) => {
                instrs.push(Instruction::PushConst(Value::Boolean(*b)));
            }

            Expression::Identifier(name) => {
                if self.local_params.contains(name) {
                    instrs.push(Instruction::LoadLocal(name.clone()));
                } else {
                    instrs.push(Instruction::LoadVar(name.clone()));
                }
            }

            Expression::Binary { left, operator, right } => {
                self.compile_expression(left, instrs);
                self.compile_expression(right, instrs);
                match operator {
                    BinaryOp::Add => instrs.push(Instruction::Add),
                    BinaryOp::Sub => instrs.push(Instruction::Sub),
                    BinaryOp::Mul => instrs.push(Instruction::Mul),
                    BinaryOp::Div => instrs.push(Instruction::Div),
                    BinaryOp::Mod => instrs.push(Instruction::Mod),
                    BinaryOp::Equal => instrs.push(Instruction::Equal),
                    BinaryOp::NotEqual => {
                        instrs.push(Instruction::Equal);
                        instrs.push(Instruction::Not);
                    }
                    BinaryOp::Greater => instrs.push(Instruction::Greater),
                    BinaryOp::GreaterEq => instrs.push(Instruction::GreaterEqual),
                    BinaryOp::Less => instrs.push(Instruction::Less),
                    BinaryOp::LessEq => instrs.push(Instruction::LessEqual),
                    BinaryOp::And => instrs.push(Instruction::And),
                    BinaryOp::Or => instrs.push(Instruction::Or),
                }
            }

            Expression::Unary { operator, operand } => {
                self.compile_expression(operand, instrs);
                match operator {
                    UnaryOp::Neg => {
                        instrs.push(Instruction::PushConst(Value::Number(-1.0)));
                        instrs.push(Instruction::Mul);
                    }
                    UnaryOp::Not => {
                        instrs.push(Instruction::Not);
                    }
                }
            }

            Expression::Call { name, args } => {
                self.compile_builtin_or_custom_call(name, args, instrs);
            }

            Expression::List(items) => {
                for item in items {
                    self.compile_expression(item, instrs);
                }
            }

            Expression::Index { list, index } => {
                self.compile_expression(list, instrs);
                self.compile_expression(index, instrs);
            }

            Expression::Property { object: _, property: _ } => {
                instrs.push(Instruction::PushConst(Value::Number(0.0)));
            }

            Expression::Lambda { .. } => {
                instrs.push(Instruction::PushConst(Value::Null));
            }
        }
    }

    /// 编译内置指令或自定义函数调用
    fn compile_builtin_or_custom_call(&mut self, name: &str, args: &[Expression], instrs: &mut Vec<Instruction>) {
        match name {
            // ========== 运动 ==========
            "移动" => {
                if let Some(steps) = args.first() {
                    if let Expression::Number(n) = steps {
                        instrs.push(Instruction::Move(*n));
                    } else {
                        self.compile_expression(steps, instrs);
                        instrs.push(Instruction::Move(0.0));
                    }
                }
            }
            "右转" | "左转" => {
                if let Some(deg) = args.first() {
                    let sign = if name == "左转" { -1.0 } else { 1.0 };
                    if let Expression::Number(n) = deg {
                        instrs.push(Instruction::Turn(n * sign));
                    } else {
                        self.compile_expression(deg, instrs);
                        if sign < 0.0 {
                            instrs.push(Instruction::PushConst(Value::Number(-1.0)));
                            instrs.push(Instruction::Mul);
                        }
                        instrs.push(Instruction::Turn(0.0));
                    }
                }
            }
            "面向方向" | "面向" | "面向角色" => {
                if let Some(arg) = args.first() {
                    match arg {
                        Expression::Number(n) => {
                            instrs.push(Instruction::PointInDirection(*n));
                        }
                        Expression::String(t) => {
                            if t == "鼠标" || t == "_mouse_" {
                                instrs.push(Instruction::PointTowardsMouse);
                            } else {
                                instrs.push(Instruction::PointTowards(t.clone()));
                            }
                        }
                        _ => {
                            self.compile_expression(arg, instrs);
                            instrs.push(Instruction::PointInDirection(0.0));
                        }
                    }
                }
            }
            "移到" => {
                if args.len() >= 2 {
                    if let (Expression::Number(x), Expression::Number(y)) = (&args[0], &args[1]) {
                        instrs.push(Instruction::GoTo(*x, *y));
                    } else {
                        self.compile_expression(&args[0], instrs);
                        self.compile_expression(&args[1], instrs);
                        instrs.push(Instruction::GoTo(0.0, 0.0));
                    }
                } else if args.len() == 1 {
                    if let Expression::String(t) = &args[0] {
                        instrs.push(Instruction::GoToSprite(t.clone()));
                    }
                }
            }
            "滑行到" | "在指定秒数内滑行到" => {
                if args.len() >= 3 {
                    if let (Expression::Number(s), Expression::Number(x), Expression::Number(y)) = (&args[0], &args[1], &args[2]) {
                        instrs.push(Instruction::GlideTo(*x, *y, *s));
                    }
                }
            }
            "改变x" | "改变X" => {
                if let Some(dx) = args.first() {
                    if let Expression::Number(n) = dx {
                        instrs.push(Instruction::ChangeX(*n));
                    } else {
                        self.compile_expression(dx, instrs);
                        instrs.push(Instruction::ChangeX(0.0));
                    }
                }
            }
            "改变y" | "改变Y" => {
                if let Some(dy) = args.first() {
                    if let Expression::Number(n) = dy {
                        instrs.push(Instruction::ChangeY(*n));
                    } else {
                        self.compile_expression(dy, instrs);
                        instrs.push(Instruction::ChangeY(0.0));
                    }
                }
            }
            "设置x" | "设x" => {
                if let Some(x) = args.first() {
                    if let Expression::Number(n) = x {
                        instrs.push(Instruction::SetX(*n));
                    } else {
                        self.compile_expression(x, instrs);
                        instrs.push(Instruction::SetX(0.0));
                    }
                }
            }
            "设置y" | "设y" => {
                if let Some(y) = args.first() {
                    if let Expression::Number(n) = y {
                        instrs.push(Instruction::SetY(*n));
                    } else {
                        self.compile_expression(y, instrs);
                        instrs.push(Instruction::SetY(0.0));
                    }
                }
            }
            "碰到边缘就反弹" => {
                instrs.push(Instruction::BounceOnEdge);
            }
            "将旋转方式设为" | "设置旋转方式" => {
                if let Some(style_arg) = args.first() {
                    let style = match style_arg {
                        Expression::String(s) => match s.as_str() {
                            "all around" | "左右旋转" | "任意旋转" => snapx_runtime::sprite::RotationStyle::AllAround,
                            "left-right" | "左右翻转" => snapx_runtime::sprite::RotationStyle::LeftRight,
                            "don't rotate" | "不旋转" => snapx_runtime::sprite::RotationStyle::DontRotate,
                            _ => snapx_runtime::sprite::RotationStyle::AllAround,
                        },
                        _ => snapx_runtime::sprite::RotationStyle::AllAround,
                    };
                    instrs.push(Instruction::SetRotationStyle(style));
                }
            }

            // ========== 外观 ==========
            "说" | "说话" => {
                if let Some(msg) = args.first() {
                    let duration = if args.len() > 1 {
                        if let Expression::Number(d) = &args[1] { Some(*d) } else { None }
                    } else { None };
                    if let Expression::String(s) = msg {
                        instrs.push(Instruction::Say(s.clone(), duration));
                    } else {
                        self.compile_expression(msg, instrs);
                        instrs.push(Instruction::Say(String::new(), duration));
                    }
                }
            }
            "思考" => {
                if let Some(msg) = args.first() {
                    let duration = if args.len() > 1 {
                        if let Expression::Number(d) = &args[1] { Some(*d) } else { None }
                    } else { None };
                    if let Expression::String(s) = msg {
                        instrs.push(Instruction::Think(s.clone(), duration));
                    } else {
                        self.compile_expression(msg, instrs);
                        instrs.push(Instruction::Think(String::new(), duration));
                    }
                }
            }
            "显示" => instrs.push(Instruction::Show),
            "隐藏" => instrs.push(Instruction::Hide),
            "切换造型" => {
                if let Some(c) = args.first() {
                    if let Expression::String(s) = c {
                        instrs.push(Instruction::SwitchCostume(s.clone()));
                    }
                }
            }
            "下一个造型" => instrs.push(Instruction::NextCostume),
            "切换背景" => {
                if let Some(b) = args.first() {
                    if let Expression::String(s) = b {
                        instrs.push(Instruction::SwitchBackdrop(s.clone()));
                    }
                }
            }
            "下一个背景" => instrs.push(Instruction::NextBackdrop),
            "改变大小" | "增加大小" => {
                if let Some(s) = args.first() {
                    if let Expression::Number(n) = s {
                        instrs.push(Instruction::ChangeSize(*n));
                    } else {
                        self.compile_expression(s, instrs);
                        instrs.push(Instruction::ChangeSize(0.0));
                    }
                }
            }
            "变大" => {
                if let Some(s) = args.first() {
                    self.compile_expression(s, instrs);
                    instrs.push(Instruction::ChangeSize(0.0));
                } else {
                    instrs.push(Instruction::ChangeSize(10.0));
                }
            }
            "变小" => {
                if let Some(s) = args.first() {
                    self.compile_expression(s, instrs);
                    instrs.push(Instruction::PushConst(Value::Number(-1.0)));
                    instrs.push(Instruction::Mul);
                    instrs.push(Instruction::ChangeSize(0.0));
                } else {
                    instrs.push(Instruction::ChangeSize(-10.0));
                }
            }
            "设置大小" | "设大小" => {
                if let Some(s) = args.first() {
                    if let Expression::Number(n) = s {
                        instrs.push(Instruction::SetSize(*n));
                    } else {
                        self.compile_expression(s, instrs);
                        instrs.push(Instruction::SetSize(0.0));
                    }
                }
            }
            "改变特效" | "增加特效" | "改变图形特效" => {
                if args.len() >= 2 {
                    let effect = match &args[0] {
                        Expression::String(s) => match s.as_str() {
                            "颜色" | "color" => RuntimeEffectType::Color,
                            "鱼眼" | "fisheye" => RuntimeEffectType::Fisheye,
                            "漩涡" | "whirl" => RuntimeEffectType::Whirl,
                            "像素化" | "pixelate" => RuntimeEffectType::Pixelate,
                            "马赛克" | "mosaic" => RuntimeEffectType::Mosaic,
                            "亮度" | "brightness" => RuntimeEffectType::Brightness,
                            "虚像" | "ghost" => RuntimeEffectType::Ghost,
                            _ => RuntimeEffectType::Color,
                        },
                        _ => RuntimeEffectType::Color,
                    };
                    if let Expression::Number(v) = &args[1] {
                        instrs.push(Instruction::ChangeEffect(effect, *v));
                    } else {
                        self.compile_expression(&args[1], instrs);
                        instrs.push(Instruction::ChangeEffect(effect, 0.0));
                    }
                }
            }
            "设置特效" | "设特效" | "设置图形特效" => {
                if args.len() >= 2 {
                    let effect = match &args[0] {
                        Expression::String(s) => match s.as_str() {
                            "颜色" | "color" => RuntimeEffectType::Color,
                            "鱼眼" | "fisheye" => RuntimeEffectType::Fisheye,
                            "漩涡" | "whirl" => RuntimeEffectType::Whirl,
                            "像素化" | "pixelate" => RuntimeEffectType::Pixelate,
                            "马赛克" | "mosaic" => RuntimeEffectType::Mosaic,
                            "亮度" | "brightness" => RuntimeEffectType::Brightness,
                            "虚像" | "ghost" => RuntimeEffectType::Ghost,
                            _ => RuntimeEffectType::Color,
                        },
                        _ => RuntimeEffectType::Color,
                    };
                    if let Expression::Number(v) = &args[1] {
                        instrs.push(Instruction::SetEffect(effect, *v));
                    } else {
                        self.compile_expression(&args[1], instrs);
                        instrs.push(Instruction::SetEffect(effect, 0.0));
                    }
                }
            }
            "清除图形特效" | "清除特效" => instrs.push(Instruction::ClearEffects),
            "移到最前面" => instrs.push(Instruction::GoToFront),
            "移到最后面" => instrs.push(Instruction::GoToBack),
            "改变图层" => {
                if let Some(Expression::Number(n)) = args.first() {
                    instrs.push(Instruction::GoLayers(*n as i32));
                }
            }

            // ========== 声音 ==========
            "播放声音" | "播放" => {
                if let Some(snd) = args.first() {
                    if let Expression::String(s) = snd {
                        instrs.push(Instruction::PlaySound(s.clone(), false));
                    }
                }
            }
            "播放声音直到结束" => {
                if let Some(snd) = args.first() {
                    if let Expression::String(s) = snd {
                        instrs.push(Instruction::PlaySound(s.clone(), true));
                    }
                }
            }
            "停止所有声音" => instrs.push(Instruction::StopAllSounds),
            "改变音量" => {
                if let Some(Expression::Number(n)) = args.first() {
                    instrs.push(Instruction::ChangeVolume(*n));
                }
            }
            "设置音量" => {
                if let Some(Expression::Number(n)) = args.first() {
                    instrs.push(Instruction::SetVolume(*n));
                }
            }
            "清除音效" => instrs.push(Instruction::ClearSoundEffects),
            "改变音效" => {
                if args.len() >= 2 {
                    let effect = match &args[0] {
                        Expression::String(s) => s.clone(),
                        _ => "pitch".to_string(),
                    };
                    if let Expression::Number(v) = &args[1] {
                        instrs.push(Instruction::ChangeSoundEffect(effect, *v));
                    }
                }
            }
            "设置音效" => {
                if args.len() >= 2 {
                    let effect = match &args[0] {
                        Expression::String(s) => s.clone(),
                        _ => "pitch".to_string(),
                    };
                    if let Expression::Number(v) = &args[1] {
                        instrs.push(Instruction::SetSoundEffect(effect, *v));
                    }
                }
            }

            // ========== 侦测 ==========
            "碰到" => {
                if let Some(target) = args.first() {
                    if let Expression::String(s) = target {
                        if s == "鼠标" {
                            instrs.push(Instruction::TouchingMouse);
                        } else if s == "舞台边缘" || s == "边缘" {
                            instrs.push(Instruction::TouchingEdge);
                        } else {
                            instrs.push(Instruction::Touching(s.clone()));
                        }
                    }
                }
            }
            "按键按下" | "按下键" | "按键" => {
                if let Some(k_expr) = args.first() {
                    match k_expr {
                        Expression::String(k) => {
                            instrs.push(Instruction::KeyPressed(k.clone()));
                        }
                        Expression::Identifier(k) => {
                            instrs.push(Instruction::KeyPressed(k.clone()));
                        }
                        _ => {
                            self.compile_expression(k_expr, instrs);
                            instrs.push(Instruction::KeyPressed("space".to_string()));
                        }
                    }
                }
            }
            "鼠标按下" => instrs.push(Instruction::MouseDown),
            "鼠标x" | "鼠标X" => instrs.push(Instruction::MouseX),
            "鼠标y" | "鼠标Y" => instrs.push(Instruction::MouseY),
            "计时器" => instrs.push(Instruction::Timer),
            "重置计时器" => instrs.push(Instruction::ResetTimer),
            "询问" | "询问并等待" => {
                if let Some(q) = args.first() {
                    if let Expression::String(s) = q {
                        instrs.push(Instruction::Ask(s.clone()));
                    } else {
                        self.compile_expression(q, instrs);
                        instrs.push(Instruction::Ask(String::new()));
                    }
                }
            }
            "回答" => instrs.push(Instruction::GetAnswer),
            "设置拖动模式" => {
                if let Some(dm) = args.first() {
                    let draggable = match dm {
                        Expression::String(s) => s == "draggable" || s == "可拖动",
                        Expression::Boolean(b) => *b,
                        _ => true,
                    };
                    instrs.push(Instruction::SetDragMode(draggable));
                }
            }

            // ========== 列表操作 ==========
            "添加到列表" | "列表添加" => {
                if args.len() >= 2 {
                    self.compile_expression(&args[0], instrs);
                    if let Expression::Identifier(name) = &args[1] {
                        instrs.push(Instruction::ListAdd(name.clone()));
                    }
                }
            }
            "从列表删除" | "删除列表项" => {
                if args.len() >= 2 {
                    if let Expression::Identifier(name) = &args[1] {
                        if let Expression::Number(idx) = &args[0] {
                            instrs.push(Instruction::ListDelete(name.clone(), ListIndex::Index(*idx as usize)));
                        }
                    }
                }
            }
            "清空列表" => {
                if let Some(Expression::Identifier(name)) = args.first() {
                    instrs.push(Instruction::ListClear(name.clone()));
                }
            }
            "插入到列表" => {
                if args.len() >= 3 {
                    self.compile_expression(&args[0], instrs);
                    let pos = if let Expression::Number(n) = &args[1] { *n as usize } else { 1 };
                    if let Expression::Identifier(name) = &args[2] {
                        instrs.push(Instruction::ListInsert(name.clone(), pos));
                    }
                }
            }
            "替换列表项" => {
                if args.len() >= 3 {
                    self.compile_expression(&args[1], instrs);
                    let pos = if let Expression::Number(n) = &args[0] { *n as usize } else { 1 };
                    if let Expression::Identifier(name) = &args[2] {
                        instrs.push(Instruction::ListReplace(name.clone(), pos));
                    }
                }
            }
            "获取列表项" | "列表项" => {
                if args.len() >= 2 {
                    if let Expression::Identifier(name) = &args[1] {
                        if let Expression::Number(idx) = &args[0] {
                            instrs.push(Instruction::ListGet(name.clone(), ListIndex::Index(*idx as usize)));
                        } else {
                            self.compile_expression(&args[0], instrs);
                            instrs.push(Instruction::ListGet(name.clone(), ListIndex::Index(0)));
                        }
                    }
                }
            }
            "列表长度" => {
                if let Some(Expression::Identifier(name)) = args.first() {
                    instrs.push(Instruction::ListLength(name.clone()));
                }
            }
            "列表包含" => {
                if args.len() >= 2 {
                    self.compile_expression(&args[1], instrs);
                    if let Expression::Identifier(name) = &args[0] {
                        instrs.push(Instruction::ListContains(name.clone()));
                    }
                }
            }

            // ========== 字符串与数学 ==========
            "连接" | "字符串连接" => {
                if args.len() >= 2 {
                    self.compile_expression(&args[0], instrs);
                    self.compile_expression(&args[1], instrs);
                    instrs.push(Instruction::StringJoin);
                }
            }
            "第几个字符" | "字符" => {
                if args.len() >= 2 {
                    self.compile_expression(&args[0], instrs);
                    self.compile_expression(&args[1], instrs);
                    instrs.push(Instruction::LetterOf);
                }
            }
            "字符串长度" => {
                if let Some(s) = args.first() {
                    self.compile_expression(s, instrs);
                    instrs.push(Instruction::StringLength);
                }
            }
            "字符串包含" => {
                if args.len() >= 2 {
                    self.compile_expression(&args[0], instrs);
                    self.compile_expression(&args[1], instrs);
                    instrs.push(Instruction::StringContains);
                }
            }
            "随机数" | "在和之间取随机数" => {
                if args.len() >= 2 {
                    self.compile_expression(&args[0], instrs);
                    self.compile_expression(&args[1], instrs);
                    instrs.push(Instruction::Random);
                }
            }
            "四舍五入" => {
                if let Some(n) = args.first() {
                    self.compile_expression(n, instrs);
                    instrs.push(Instruction::Round);
                }
            }
            "绝对值" | "向下取整" | "向上取整" | "平方根" | "正弦" | "余弦" | "正切" => {
                if let Some(n) = args.first() {
                    self.compile_expression(n, instrs);
                    let op = match name {
                        "绝对值" => "abs",
                        "向下取整" => "floor",
                        "向上取整" => "ceiling",
                        "平方根" => "sqrt",
                        "正弦" => "sin",
                        "余弦" => "cos",
                        "正切" => "tan",
                        _ => "abs",
                    };
                    instrs.push(Instruction::MathOp(op.to_string()));
                }
            }

            // ========== 画笔 ==========
            "清空画笔" | "全部擦除" => instrs.push(Instruction::PenClear),
            "落笔" => instrs.push(Instruction::PenDown),
            "抬笔" => instrs.push(Instruction::PenUp),
            "设置画笔颜色" => {
                if let Some(c) = args.first() {
                    self.compile_expression(c, instrs);
                    instrs.push(Instruction::PenSetColor);
                }
            }
            "设置画笔粗细" | "设置画笔尺寸" => {
                if let Some(s) = args.first() {
                    self.compile_expression(s, instrs);
                    instrs.push(Instruction::PenSetSize);
                }
            }
            "改变画笔尺寸" => {
                if let Some(d) = args.first() {
                    self.compile_expression(d, instrs);
                    instrs.push(Instruction::PenChangeSize);
                }
            }
            "设置画笔透明度" => {
                if let Some(t) = args.first() {
                    self.compile_expression(t, instrs);
                    instrs.push(Instruction::PenSetTransparency);
                }
            }
            "改变画笔透明度" => {
                if let Some(t) = args.first() {
                    self.compile_expression(t, instrs);
                    instrs.push(Instruction::PenChangeTransparency);
                }
            }
            "设置画笔参数" => {
                if args.len() >= 2 {
                    self.compile_expression(&args[1], instrs);
                    let param = match &args[0] {
                        Expression::String(s) => match s.as_str() {
                            "颜色" | "color" => snapx_runtime::thread::PenParam::Color,
                            "饱和度" | "saturation" => snapx_runtime::thread::PenParam::Saturation,
                            "亮度" | "brightness" => snapx_runtime::thread::PenParam::Brightness,
                            "透明度" | "transparency" => snapx_runtime::thread::PenParam::Transparency,
                            _ => snapx_runtime::thread::PenParam::Color,
                        },
                        _ => snapx_runtime::thread::PenParam::Color,
                    };
                    instrs.push(Instruction::PenSetParam(param));
                }
            }
            "改变画笔参数" => {
                if args.len() >= 2 {
                    self.compile_expression(&args[1], instrs);
                    let param = match &args[0] {
                        Expression::String(s) => match s.as_str() {
                            "颜色" | "color" => snapx_runtime::thread::PenParam::Color,
                            "饱和度" | "saturation" => snapx_runtime::thread::PenParam::Saturation,
                            "亮度" | "brightness" => snapx_runtime::thread::PenParam::Brightness,
                            "透明度" | "transparency" => snapx_runtime::thread::PenParam::Transparency,
                            _ => snapx_runtime::thread::PenParam::Color,
                        },
                        _ => snapx_runtime::thread::PenParam::Color,
                    };
                    instrs.push(Instruction::PenChangeParam(param));
                }
            }
            "盖章" => instrs.push(Instruction::PenStamp),

            // ========== 克隆 ==========
            "创建克隆" | "创建克隆体" | "克隆" | "创建自身克隆" => {
                if let Some(target) = args.first() {
                    if let Expression::String(s) = target {
                        instrs.push(Instruction::CreateClone(s.clone()));
                    } else if let Expression::Identifier(s) = target {
                        instrs.push(Instruction::CreateClone(s.clone()));
                    } else {
                        instrs.push(Instruction::CreateClone("_myself_".to_string()));
                    }
                } else {
                    instrs.push(Instruction::CreateClone("_myself_".to_string()));
                }
            }
            "删除克隆" | "删除此克隆体" | "删除克隆体" | "删除自身克隆" => {
                instrs.push(Instruction::DeleteThisClone);
            }

            // ========== 侦测扩展 ==========
            "属性读取" | "的" | "...的..." => {
                if args.len() >= 2 {
                    let prop = match &args[0] {
                        Expression::String(s) => s.clone(),
                        Expression::Identifier(s) => s.clone(),
                        _ => "x坐标".to_string(),
                    };
                    let target = match &args[1] {
                        Expression::String(s) => s.clone(),
                        Expression::Identifier(s) => s.clone(),
                        _ => "_stage_".to_string(),
                    };
                    instrs.push(Instruction::AttributeOf(prop, target));
                }
            }
            "距2000年的天数" | "2000年以来的天数" => {
                instrs.push(Instruction::DaysSince2000);
            }
            "当前时间" | "当前" => {
                if let Some(comp) = args.first() {
                    let comp_str = match comp {
                        Expression::String(s) => s.clone(),
                        Expression::Identifier(s) => s.clone(),
                        _ => "second".to_string(),
                    };
                    instrs.push(Instruction::CurrentTime(comp_str));
                } else {
                    instrs.push(Instruction::CurrentTime("second".to_string()));
                }
            }

            // ========== 音乐扩展 ==========
            "演奏鼓" | "演奏鼓声" => {
                if args.len() >= 2 {
                    self.compile_expression(&args[0], instrs);
                    self.compile_expression(&args[1], instrs);
                    instrs.push(Instruction::MusicPlayDrum(0.0, 0.0));
                }
            }
            "演奏音符" => {
                if args.len() >= 2 {
                    self.compile_expression(&args[0], instrs);
                    self.compile_expression(&args[1], instrs);
                    instrs.push(Instruction::MusicPlayNote(0.0, 0.0));
                }
            }
            "休止" | "休息节拍" => {
                if let Some(b) = args.first() {
                    self.compile_expression(b, instrs);
                    instrs.push(Instruction::MusicRest(0.0));
                }
            }
            "设置乐器" => {
                if let Some(i) = args.first() {
                    self.compile_expression(i, instrs);
                    instrs.push(Instruction::MusicSetInstrument(0.0));
                }
            }
            "设置节拍" => {
                if let Some(t) = args.first() {
                    self.compile_expression(t, instrs);
                    instrs.push(Instruction::MusicSetTempo(0.0));
                }
            }
            "改变节拍" => {
                if let Some(d) = args.first() {
                    self.compile_expression(d, instrs);
                    instrs.push(Instruction::MusicChangeTempo(0.0));
                }
            }
            "当前节拍" | "节拍" => {
                instrs.push(Instruction::MusicGetTempo);
            }

            // ========== 视频侦测扩展 ==========
            "开启视频" => instrs.push(Instruction::VideoSetState("on".to_string())),
            "关闭视频" => instrs.push(Instruction::VideoSetState("off".to_string())),
            "切换视频" => instrs.push(Instruction::VideoSetState("on-flipped".to_string())),
            "设置视频透明度" => {
                if let Some(t) = args.first() {
                    self.compile_expression(t, instrs);
                    instrs.push(Instruction::VideoSetTransparency(0.0));
                }
            }

            // 自定义过程调用
            _ => {
                for arg in args {
                    self.compile_expression(arg, instrs);
                }
                instrs.push(Instruction::CallCustomBlock(name.to_string()));
            }
        }
    }
}

/// 编译后的整个程序
#[derive(Debug, Clone, Default)]
pub struct CompiledProgram {
    pub stage_events: Vec<(EventType, Vec<Instruction>)>,
    pub sprites: Vec<CompiledSprite>,
}

/// 编译后的单个角色
#[derive(Debug, Clone)]
pub struct CompiledSprite {
    pub name: String,
    pub event_handlers: Vec<(EventType, Vec<Instruction>)>,
    pub methods: HashMap<String, Vec<Instruction>>,
}
