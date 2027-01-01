use snapx_lang::ast::*;

pub struct SnapXCodeGenerator {
    indent_level: usize,
}

impl SnapXCodeGenerator {
    pub fn new() -> Self {
        Self { indent_level: 0 }
    }

    pub fn generate(&mut self, program: &Program) -> String {
        let mut code = String::new();

        // 生成舞台代码
        if let Some(stage) = &program.stage {
            code.push_str(&self.generate_stage(stage));
            code.push_str("\n\n");
        }

        // 生成角色代码
        for sprite in &program.sprites {
            code.push_str(&self.generate_sprite(sprite));
            code.push_str("\n\n");
        }

        code
    }

    fn generate_stage(&mut self, stage: &StageNode) -> String {
        let mut code = String::new();

        code.push_str("舞台 {\n");
        self.indent_level += 1;

        // 舞台尺寸 - 使用解析器支持的格式
        code.push_str(&self.indent());
        code.push_str(&format!("宽度: {}\n", stage.width as i32));
        code.push_str(&self.indent());
        code.push_str(&format!("高度: {}\n", stage.height as i32));

        // 背景
        for backdrop in &stage.backdrops {
            code.push_str(&self.indent());
            if backdrop.file.is_empty() {
                code.push_str(&format!("背景: \"{}\"\n", backdrop.name));
            } else {
                code.push_str(&format!("背景: \"{}\" (\"{}\")\n", backdrop.name, backdrop.file));
            }
        }

        // 声音
        for sound in &stage.sounds {
            code.push_str(&self.indent());
            if sound.file.is_empty() {
                code.push_str(&format!("声音: \"{}\"\n", sound.name));
            } else {
                code.push_str(&format!("声音: \"{}\" (\"{}\")\n", sound.name, sound.file));
            }
        }

        // 全局变量
        if !stage.variables.is_empty() {
            code.push_str("\n");
            code.push_str(&self.indent());
            code.push_str("全局变量 {\n");
            self.indent_level += 1;
            for (name, value) in &stage.variables {
                code.push_str(&self.indent());
                code.push_str(&format!("{} = {}\n", name, self.expr_to_string(value)));
            }
            self.indent_level -= 1;
            code.push_str(&self.indent());
            code.push_str("}\n");
        }

        // 全局列表
        if !stage.lists.is_empty() {
            code.push_str("\n");
            code.push_str(&self.indent());
            code.push_str("全局列表 {\n");
            self.indent_level += 1;
            for (name, items) in &stage.lists {
                code.push_str(&self.indent());
                let items_str: Vec<String> = items.iter()
                    .map(|e| self.expr_to_string(e))
                    .collect();
                code.push_str(&format!("{} = [{}]\n", name, items_str.join(", ")));
            }
            self.indent_level -= 1;
            code.push_str(&self.indent());
            code.push_str("}\n");
        }

        // 事件处理器
        for handler in &stage.event_handlers {
            code.push_str("\n");
            code.push_str(&self.generate_event_handler(handler));
        }

        self.indent_level -= 1;
        code.push_str("}\n");

        code
    }

    fn generate_sprite(&mut self, sprite: &SpriteNode) -> String {
        let mut code = String::new();

        code.push_str(&format!("角色 {} {{\n", sprite.name));
        self.indent_level += 1;

        // 初始属性
        code.push_str(&self.indent());
        code.push_str(&format!("初始位置: ({}, {})\n", sprite.initial_x, sprite.initial_y));
        code.push_str(&self.indent());
        code.push_str(&format!("方向: {}\n", sprite.initial_direction));
        code.push_str(&self.indent());
        code.push_str(&format!("大小: {}\n", sprite.initial_size));

        // 造型
        if !sprite.costumes.is_empty() {
            code.push_str("\n");
            code.push_str(&self.indent());
            code.push_str("造型列表: [\n");
            self.indent_level += 1;
            for costume in &sprite.costumes {
                code.push_str(&self.indent());
                code.push_str(&format!("\"{}\" ({}),\n", costume.name, costume.file));
            }
            self.indent_level -= 1;
            code.push_str(&self.indent());
            code.push_str("]\n");
        }

        // 声音
        for sound in &sprite.sounds {
            code.push_str(&self.indent());
            if sound.file.is_empty() {
                code.push_str(&format!("声音: \"{}\"\n", sound.name));
            } else {
                code.push_str(&format!("声音: \"{}\" (\"{}\")\n", sound.name, sound.file));
            }
        }

        // 私有变量
        if !sprite.private_variables.is_empty() {
            code.push_str("\n");
            code.push_str(&self.indent());
            code.push_str("私有变量 {\n");
            self.indent_level += 1;
            for (name, value) in &sprite.private_variables {
                code.push_str(&self.indent());
                code.push_str(&format!("{} = {}\n", name, self.expr_to_string(value)));
            }
            self.indent_level -= 1;
            code.push_str(&self.indent());
            code.push_str("}\n");
        }

        // 私有列表
        if !sprite.private_lists.is_empty() {
            code.push_str("\n");
            code.push_str(&self.indent());
            code.push_str("私有列表 {\n");
            self.indent_level += 1;
            for (name, items) in &sprite.private_lists {
                code.push_str(&self.indent());
                let items_str: Vec<String> = items.iter()
                    .map(|e| self.expr_to_string(e))
                    .collect();
                code.push_str(&format!("{} = [{}]\n", name, items_str.join(", ")));
            }
            self.indent_level -= 1;
            code.push_str(&self.indent());
            code.push_str("}\n");
        }

        // 事件处理器
        for handler in &sprite.event_handlers {
            code.push_str("\n");
            code.push_str(&self.generate_event_handler(handler));
        }

        // 自定义方法
        for method in &sprite.custom_methods {
            code.push_str("\n");
            code.push_str(&self.generate_custom_method(method));
        }

        self.indent_level -= 1;
        code.push_str("}\n");

        code
    }

    fn generate_event_handler(&mut self, handler: &EventHandler) -> String {
        let mut code = String::new();

        code.push_str(&self.indent());
        code.push_str(&format!("{} {{\n", self.event_to_string(&handler.event)));

        self.indent_level += 1;
        for stmt in &handler.body {
            code.push_str(&self.generate_statement(stmt));
        }
        self.indent_level -= 1;

        code.push_str(&self.indent());
        code.push_str("}\n");

        code
    }

    fn generate_custom_method(&mut self, method: &MethodDefinition) -> String {
        let mut code = String::new();

        code.push_str(&self.indent());
        code.push_str(&format!("定义 {}(", method.name));

        code.push_str(&method.params.join(", "));
        code.push_str(") {\n");

        self.indent_level += 1;
        for stmt in &method.body {
            code.push_str(&self.generate_statement(stmt));
        }
        self.indent_level -= 1;

        code.push_str(&self.indent());
        code.push_str("}\n");

        code
    }

    fn generate_statement(&mut self, stmt: &Statement) -> String {
        let mut code = String::new();
        code.push_str(&self.indent());

        match stmt {
            Statement::Expression(expr) => {
                code.push_str(&self.expr_to_string(expr));
                code.push_str("\n");
            }
            Statement::VarAssignment { name, value } => {
                code.push_str(&format!("设 {} = {}\n", name, self.expr_to_string(value)));
            }
            Statement::VarChange { name, delta } => {
                code.push_str(&format!("设 {} = {} + {}\n", name, name, self.expr_to_string(delta)));
            }
            Statement::If { condition, then_body, else_body } => {
                code.push_str(&format!("如果 {} {{\n", self.expr_to_string(condition)));
                self.indent_level += 1;
                for s in then_body {
                    code.push_str(&self.generate_statement(s));
                }
                self.indent_level -= 1;

                if let Some(else_stmts) = else_body {
                    code.push_str(&self.indent());
                    code.push_str("} 否则 {\n");
                    self.indent_level += 1;
                    for s in else_stmts {
                        code.push_str(&self.generate_statement(s));
                    }
                    self.indent_level -= 1;
                }

                code.push_str(&self.indent());
                code.push_str("}\n");
            }
            Statement::Repeat { times, body } => {
                code.push_str(&format!("重复 {} 次 {{\n", self.expr_to_string(times)));
                self.indent_level += 1;
                for s in body {
                    code.push_str(&self.generate_statement(s));
                }
                self.indent_level -= 1;
                code.push_str(&self.indent());
                code.push_str("}\n");
            }
            Statement::Forever { body } => {
                code.push_str("无限 {\n");
                self.indent_level += 1;
                for s in body {
                    code.push_str(&self.generate_statement(s));
                }
                self.indent_level -= 1;
                code.push_str(&self.indent());
                code.push_str("}\n");
            }
            Statement::RepeatUntil { condition, body } => {
                code.push_str(&format!("重复直到 {} {{\n", self.expr_to_string(condition)));
                self.indent_level += 1;
                for s in body {
                    code.push_str(&self.generate_statement(s));
                }
                self.indent_level -= 1;
                code.push_str(&self.indent());
                code.push_str("}\n");
            }
            Statement::ForEach { variable, count, body } => {
                code.push_str(&format!("重复 {} 从 1 到 {} {{\n", variable, self.expr_to_string(count)));
                self.indent_level += 1;
                for s in body {
                    code.push_str(&self.generate_statement(s));
                }
                self.indent_level -= 1;
                code.push_str(&self.indent());
                code.push_str("}\n");
            }
            Statement::Stop { target } => {
                let target_str = match target {
                    StopTarget::All => "全部",
                    StopTarget::ThisScript => "此脚本",
                    StopTarget::OtherScripts => "其他脚本",
                };
                code.push_str(&format!("停止 {}\n", target_str));
            }
            Statement::Return { value } => {
                if let Some(e) = value {
                    code.push_str(&format!("返回 {}\n", self.expr_to_string(e)));
                } else {
                    code.push_str("返回\n");
                }
            }
            Statement::Broadcast { message, wait } => {
                if *wait {
                    code.push_str(&format!("广播并等待 {}\n", message));
                } else {
                    code.push_str(&format!("广播 {}\n", message));
                }
            }
            Statement::Wait { seconds } => {
                code.push_str(&format!("等待({})\n", self.expr_to_string(seconds)));
            }
            Statement::WaitFrame => {
                code.push_str("等待一帧\n");
            }
            Statement::Break => {
                code.push_str("跳出循环\n");
            }
            Statement::Continue => {
                code.push_str("继续循环\n");
            }
            Statement::CreateClone { sprite } => {
                code.push_str(&format!("创建 {} 的克隆体\n", sprite));
            }
            Statement::DeleteClone => {
                code.push_str("删除此克隆体\n");
            }
        }

        code
    }

    fn expr_to_string(&self, expr: &Expression) -> String {
        match expr {
            Expression::Number(n) => n.to_string(),
            Expression::String(s) => format!("\"{}\"", s),
            Expression::Boolean(b) => if *b { "真".to_string() } else { "假".to_string() },
            Expression::Identifier(name) => name.clone(),
            Expression::List(items) => {
                let items_str: Vec<String> = items.iter()
                    .map(|e| self.expr_to_string(e))
                    .collect();
                format!("[{}]", items_str.join(", "))
            }
            Expression::Index { list, index } => {
                format!("{}[{}]", self.expr_to_string(list), self.expr_to_string(index))
            }
            Expression::Property { object, property } => {
                format!("{}.{}", self.expr_to_string(object), property)
            }
            Expression::Call { name, args } => {
                let args_str: Vec<String> = args.iter()
                    .map(|a| self.expr_to_string(a))
                    .collect();
                format!("{}({})", name, args_str.join(", "))
            }
            Expression::Binary { left, operator, right } => {
                let op_str = match operator {
                    BinaryOp::Add => "+",
                    BinaryOp::Sub => "-",
                    BinaryOp::Mul => "*",
                    BinaryOp::Div => "/",
                    BinaryOp::Mod => "%",
                    BinaryOp::Equal => "=",
                    BinaryOp::NotEqual => "!=",
                    BinaryOp::Greater => ">",
                    BinaryOp::GreaterEq => ">=",
                    BinaryOp::Less => "<",
                    BinaryOp::LessEq => "<=",
                    BinaryOp::And => "且",
                    BinaryOp::Or => "或",
                };
                format!("({} {} {})", self.expr_to_string(left), op_str, self.expr_to_string(right))
            }
            Expression::Unary { operator, operand } => {
                let op_str = match operator {
                    UnaryOp::Neg => "-",
                    UnaryOp::Not => "非 ",
                };
                format!("({}{})", op_str, self.expr_to_string(operand))
            }
            Expression::Lambda { params, body: _ } => {
                format!("函数({})", params.join(", "))
            }
        }
    }

    fn event_to_string(&self, event: &EventType) -> String {
        match event {
            EventType::WhenFlagClicked => "当绿旗被点击".to_string(),
            EventType::WhenKeyPressed(key) => format!("当按下 {} 键", key),
            EventType::WhenClicked => "当角色被点击".to_string(),
            EventType::WhenBackdropSwitches(name) => format!("当背景切换到 {}", name),
            EventType::WhenMessageReceived(msg) => format!("当收到消息 {}", msg),
            EventType::WhenCloneStarts => "当克隆体启动".to_string(),
        }
    }

    fn indent(&self) -> String {
        "    ".repeat(self.indent_level)
    }
}
