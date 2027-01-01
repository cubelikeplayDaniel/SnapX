use snapx_parser::{Sb3Project, Sb3Target, Sb3Block, Sb3Input, Sb3BlockOrMonitor};
use snapx_lang::{Program, StageNode, SpriteNode, EventHandler, EventType, Statement, Expression, BinaryOp, UnaryOp, BackdropNode, CostumeNode, SoundNode, MethodDefinition};
use anyhow::Result;
use std::collections::HashMap;

/// Scratch 3.0 到 SnapLang AST 转换器
pub struct Sb3Converter {
    /// 块 ID 到块的映射（只包含实际的块，不包含监视器）
    blocks: HashMap<String, Sb3Block>,
    /// 当前角色名称
    current_sprite: Option<String>,
}

impl Sb3Converter {
    pub fn new() -> Self {
        Self {
            blocks: HashMap::new(),
            current_sprite: None,
        }
    }

    /// 转换整个项目
    pub fn convert(&mut self, sb3: Sb3Project) -> Result<Program> {
        let mut program = Program::new();

        for target in sb3.targets {
            if target.is_stage {
                program.stage = Some(self.convert_stage(target)?);
            } else {
                program.sprites.push(self.convert_sprite(target)?);
            }
        }

        Ok(program)
    }

    /// 辅助函数：将表达式转为字符串表示
    fn expr_to_string_repr(&self, expr: &Expression) -> String {
        match expr {
            Expression::String(s) => s.clone(),
            Expression::Identifier(s) => s.clone(),
            Expression::Number(n) => n.to_string(),
            Expression::Boolean(b) => if *b { "true".to_string() } else { "false".to_string() },
            _ => String::new(),
        }
    }

    /// 将 serde_json::Value 转为 AST Expression
    fn json_value_to_expr(&self, val: &serde_json::Value) -> Expression {
        match val {
            serde_json::Value::Number(n) => {
                if let Some(f) = n.as_f64() {
                    Expression::Number(f)
                } else {
                    Expression::Number(0.0)
                }
            }
            serde_json::Value::Bool(b) => Expression::Boolean(*b),
            serde_json::Value::String(s) => {
                if let Ok(n) = s.parse::<f64>() {
                    Expression::Number(n)
                } else {
                    Expression::String(s.clone())
                }
            }
            serde_json::Value::Array(arr) => {
                let items = arr.iter().map(|v| self.json_value_to_expr(v)).collect();
                Expression::List(items)
            }
            _ => Expression::String(String::new()),
        }
    }

    /// 转换舞台
    fn convert_stage(&mut self, target: Sb3Target) -> Result<StageNode> {
        // 过滤出实际的块（忽略监视器和变量引用）
        self.blocks = target.blocks.iter()
            .filter_map(|(id, block_or_monitor)| {
                match block_or_monitor {
                    Sb3BlockOrMonitor::Block(block) => Some((id.clone(), block.clone())),
                    Sb3BlockOrMonitor::Monitor(..) | Sb3BlockOrMonitor::VarRef3(..) => None,
                }
            })
            .collect();

        // 解析事件处理器
        let event_handlers = self.extract_event_handlers(&target)?;

        // 转换变量
        let mut variables = HashMap::new();
        for (_id, var) in target.variables {
            let (name, value) = match var {
                snapx_parser::Sb3Variable::Normal(n, v) => (n, v),
                snapx_parser::Sb3Variable::Cloud(n, v, _) => (n, v),
            };
            variables.insert(name, self.json_value_to_expr(&value));
        }

        // 转换列表
        let mut lists = HashMap::new();
        for (_id, list) in target.lists {
            let items: Vec<Expression> = list.values().iter()
                .map(|v| self.json_value_to_expr(v))
                .collect();
            lists.insert(list.name().to_string(), items);
        }

        // 转换背景
        let backdrops = target.costumes.iter().map(|costume| {
            BackdropNode {
                name: costume.name.clone(),
                file: costume.md5ext.clone(),
                rotation_center: (costume.rotation_center_x, costume.rotation_center_y),
            }
        }).collect();

        // 转换声音
        let sounds = target.sounds.iter().map(|sound| {
            SoundNode {
                name: sound.name.clone(),
                file: sound.md5ext.clone(),
                sample_rate: Some(sound.rate),
            }
        }).collect();

        Ok(StageNode {
            width: 480.0,
            height: 360.0,
            backdrops,
            current_backdrop: target.current_costume,
            sounds,
            volume: target.volume,
            variables,
            lists,
            event_handlers,
        })
    }

    /// 转换角色
    fn convert_sprite(&mut self, target: Sb3Target) -> Result<SpriteNode> {
        self.current_sprite = Some(target.name.clone());
        // 过滤出实际的块（忽略监视器和变量引用）
        self.blocks = target.blocks.iter()
            .filter_map(|(id, block_or_monitor)| {
                match block_or_monitor {
                    Sb3BlockOrMonitor::Block(block) => Some((id.clone(), block.clone())),
                    Sb3BlockOrMonitor::Monitor(..) | Sb3BlockOrMonitor::VarRef3(..) => None,
                }
            })
            .collect();

        // 解析事件处理器
        let event_handlers = self.extract_event_handlers(&target)?;

        // 提取自定义方法
        let custom_methods = self.extract_custom_methods(&target)?;

        // 转换变量
        let mut private_variables = HashMap::new();
        for (_id, var) in target.variables {
            let (name, value) = match var {
                snapx_parser::Sb3Variable::Normal(n, v) => (n, v),
                snapx_parser::Sb3Variable::Cloud(n, v, _) => (n, v),
            };
            private_variables.insert(name, self.json_value_to_expr(&value));
        }

        // 转换列表
        let mut private_lists = HashMap::new();
        for (_id, list) in target.lists {
            let items: Vec<Expression> = list.values().iter()
                .map(|v| self.json_value_to_expr(v))
                .collect();
            private_lists.insert(list.name().to_string(), items);
        }

        // 转换造型
        let costumes = target.costumes.iter().map(|costume| {
            CostumeNode {
                name: costume.name.clone(),
                file: costume.md5ext.clone(),
                rotation_center: (costume.rotation_center_x, costume.rotation_center_y),
                resolution: Some(costume.bitmap_resolution),
            }
        }).collect();

        // 转换声音
        let sounds = target.sounds.iter().map(|sound| {
            SoundNode {
                name: sound.name.clone(),
                file: sound.md5ext.clone(),
                sample_rate: Some(sound.rate),
            }
        }).collect();

        Ok(SpriteNode {
            name: target.name,
            costumes,
            initial_x: target.x,
            initial_y: target.y,
            initial_direction: target.direction,
            initial_size: target.size,
            visible: target.visible,
            draggable: target.draggable,
            rotation_style: target.rotation_style,
            sounds,
            volume: target.volume,
            private_variables,
            private_lists,
            event_handlers,
            custom_methods,
        })
    }

    /// 提取所有事件处理器
    fn extract_event_handlers(&mut self, target: &Sb3Target) -> Result<Vec<EventHandler>> {
        let mut handlers = Vec::new();

        // 找到所有顶层块（事件帽子块）
        for (block_id, block_or_monitor) in &target.blocks {
            // 只处理实际的块，忽略监视器
            if let Sb3BlockOrMonitor::Block(block) = block_or_monitor {
                if block.top_level && self.is_event_hat(&block.opcode) {
                    let event = self.parse_event_type(&block)?;
                    let body = self.convert_script(block_id)?;

                    handlers.push(EventHandler { event, body });
                }
            }
        }

        Ok(handlers)
    }

    /// 提取所有自定义方法
    fn extract_custom_methods(&mut self, target: &Sb3Target) -> Result<Vec<MethodDefinition>> {
        let mut methods = Vec::new();

        // 找到所有 procedures_definition 块
        for (_block_id, block_or_monitor) in &target.blocks {
            // 只处理实际的块，忽略监视器
            if let Sb3BlockOrMonitor::Block(block) = block_or_monitor {
                if block.opcode == "procedures_definition" && block.top_level {
                    // 获取 prototype 块
                    if let Some(proto_input) = block.inputs.get("custom_block") {
                        let proto_value = match proto_input {
                            Sb3Input::TwoElement(_, value) => value,
                            Sb3Input::ThreeElement(_, value, _) => value,
                        };

                        if let Some(proto_id) = self.extract_block_id(proto_value) {
                            if let Some(proto_block) = self.blocks.get(&proto_id) {
                                // 从 mutation 中提取信息
                                if let Some(mutation) = &proto_block.mutation {
                                    let proccode = mutation.get("proccode")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("");

                                    let arg_names: Vec<String> = mutation.get("argumentnames")
                                        .and_then(|v| v.as_str())
                                        .and_then(|s| serde_json::from_str(s).ok())
                                        .unwrap_or_default();

                                    let _warp = mutation.get("warp")
                                        .and_then(|v| v.as_str())
                                        .map(|s| s == "true")
                                        .unwrap_or(false);

                                    // 清理方法名：移除占位符 %s, %b, %n
                                    let clean_name = proccode
                                        .replace("%s", "")
                                        .replace("%b", "")
                                        .replace("%n", "")
                                        .trim()
                                        .to_string();

                                    // 转换方法体（从 definition 块的 next 开始）
                                    let body = if let Some(next_id) = &block.next {
                                        self.convert_script(next_id)?
                                    } else {
                                        vec![]
                                    };

                                    methods.push(MethodDefinition {
                                        name: clean_name,
                                        params: arg_names,
                                        return_type: None,
                                        body,
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }

        Ok(methods)
    }

    /// 判断是否是事件帽子块
    fn is_event_hat(&self, opcode: &str) -> bool {
        matches!(opcode,
            "event_whenflagclicked" |
            "event_whenstageclicked" |
            "event_whenkeypressed" |
            "event_whenthisspriteclicked" |
            "event_whenbackdropswitchesto" |
            "event_whengreaterthan" |
            "event_whenbroadcastreceived" |
            "control_start_as_clone"
        )
    }

    /// 解析事件类型
    fn parse_event_type(&self, block: &Sb3Block) -> Result<EventType> {
        match block.opcode.as_str() {
            "event_whenflagclicked" | "event_whenstageclicked" => Ok(EventType::WhenFlagClicked),

            "event_whenkeypressed" => {
                let key = self.get_field_value(block, "KEY_OPTION")
                    .unwrap_or("space".to_string());
                Ok(EventType::WhenKeyPressed(key))
            }

            "event_whenthisspriteclicked" => Ok(EventType::WhenClicked),

            "event_whenbackdropswitchesto" => {
                let backdrop = self.get_field_value(block, "BACKDROP")
                    .unwrap_or_default();
                Ok(EventType::WhenBackdropSwitches(backdrop))
            }

            "event_whenbroadcastreceived" => {
                let message = self.get_field_value(block, "BROADCAST_OPTION")
                    .unwrap_or_default();
                Ok(EventType::WhenMessageReceived(message))
            }

            "control_start_as_clone" => Ok(EventType::WhenCloneStarts),

            _ => Ok(EventType::WhenFlagClicked),
        }
    }

    /// 转换脚本（从块ID开始）
    fn convert_script(&self, block_id: &str) -> Result<Vec<Statement>> {
        let mut statements = Vec::new();
        let mut current_id = Some(block_id.to_string());

        while let Some(id) = current_id {
            if let Some(block) = self.blocks.get(&id) {
                if let Some(stmt) = self.convert_block(block)? {
                    statements.push(stmt);
                }
                current_id = block.next.clone();
            } else {
                break;
            }
        }

        Ok(statements)
    }

    /// 转换单个块为语句
    fn convert_block(&self, block: &Sb3Block) -> Result<Option<Statement>> {
        // 跳过事件帽子块（它们在 extract_event_handlers 中处理）
        if self.is_event_hat(&block.opcode) {
            return Ok(None);
        }

        let stmt = match block.opcode.as_str() {
            // === 运动类 ===
            "motion_movesteps" => {
                let steps = self.get_input_expr(block, "STEPS")?;
                Some(Statement::Expression(Expression::Call {
                    name: "移动".to_string(),
                    args: vec![steps],
                }))
            }

            "motion_turnright" => {
                let degrees = self.get_input_expr(block, "DEGREES")?;
                Some(Statement::Expression(Expression::Call {
                    name: "右转".to_string(),
                    args: vec![degrees],
                }))
            }

            "motion_turnleft" => {
                let degrees = self.get_input_expr(block, "DEGREES")?;
                Some(Statement::Expression(Expression::Call {
                    name: "左转".to_string(),
                    args: vec![degrees],
                }))
            }

            "motion_goto" => {
                // TODO: 处理不同的 goto 模式
                Some(Statement::Expression(Expression::Call {
                    name: "移到".to_string(),
                    args: vec![Expression::Number(0.0), Expression::Number(0.0)],
                }))
            }

            "motion_gotoxy" => {
                let x = self.get_input_expr(block, "X")?;
                let y = self.get_input_expr(block, "Y")?;
                Some(Statement::Expression(Expression::Call {
                    name: "移到".to_string(),
                    args: vec![x, y],
                }))
            }

            "motion_setx" => {
                let x = self.get_input_expr(block, "X")?;
                Some(Statement::Expression(Expression::Call {
                    name: "设置x".to_string(),
                    args: vec![x],
                }))
            }

            "motion_sety" => {
                let y = self.get_input_expr(block, "Y")?;
                Some(Statement::Expression(Expression::Call {
                    name: "设置y".to_string(),
                    args: vec![y],
                }))
            }

            "motion_changexby" => {
                let dx = self.get_input_expr(block, "DX")?;
                Some(Statement::Expression(Expression::Call {
                    name: "改变x".to_string(),
                    args: vec![dx],
                }))
            }

            "motion_changeyby" => {
                let dy = self.get_input_expr(block, "DY")?;
                Some(Statement::Expression(Expression::Call {
                    name: "改变y".to_string(),
                    args: vec![dy],
                }))
            }

            "motion_pointtowards" => {
                let towards = self.get_input_expr(block, "TOWARDS")?;
                Some(Statement::Expression(Expression::Call {
                    name: "面向".to_string(),
                    args: vec![towards],
                }))
            }

            "motion_setrotationstyle" => {
                let style = self.get_field_value(block, "STYLE")
                    .unwrap_or_default();
                Some(Statement::VarAssignment {
                    name: "旋转方式".to_string(),
                    value: Expression::String(style),
                })
            }

            "motion_ifonedgebounce" => {
                Some(Statement::Expression(Expression::Call {
                    name: "碰到边缘就反弹".to_string(),
                    args: vec![],
                }))
            }

            "looks_goforwardbackwardlayers" => {
                let forward_backward = self.get_field_value(block, "FORWARD_BACKWARD")
                    .unwrap_or("forward".to_string());
                let num = self.get_input_expr(block, "NUM")?;
                Some(Statement::Expression(Expression::Call {
                    name: if forward_backward == "forward" { "上移图层".to_string() } else { "下移图层".to_string() },
                    args: vec![num],
                }))
            }

            "motion_pointindirection" => {
                let direction = self.get_input_expr(block, "DIRECTION")?;
                Some(Statement::Expression(Expression::Call {
                    name: "面向方向".to_string(),
                    args: vec![direction],
                }))
            }

            "motion_glideto" => {
                let secs = self.get_input_expr(block, "SECS")?;
                let to = self.get_field_value(block, "TO").unwrap_or_default();
                Some(Statement::Expression(Expression::Call {
                    name: "滑行到".to_string(),
                    args: vec![secs, Expression::String(to)],
                }))
            }

            "motion_glidesecstoxy" => {
                let secs = self.get_input_expr(block, "SECS")?;
                let x = self.get_input_expr(block, "X")?;
                let y = self.get_input_expr(block, "Y")?;
                Some(Statement::Expression(Expression::Call {
                    name: "在指定秒数内滑行到".to_string(),
                    args: vec![secs, x, y],
                }))
            }

            // === 外观类 ===
            "looks_show" => {
                Some(Statement::Expression(Expression::Call {
                    name: "显示".to_string(),
                    args: vec![],
                }))
            }

            "looks_hide" => {
                Some(Statement::Expression(Expression::Call {
                    name: "隐藏".to_string(),
                    args: vec![],
                }))
            }

            "looks_say" => {
                let message = self.get_input_expr(block, "MESSAGE")?;
                Some(Statement::Expression(Expression::Call {
                    name: "说".to_string(),
                    args: vec![message],
                }))
            }

            "looks_sayforsecs" => {
                let message = self.get_input_expr(block, "MESSAGE")?;
                let secs = self.get_input_expr(block, "SECS")?;
                Some(Statement::Expression(Expression::Call {
                    name: "说".to_string(),
                    args: vec![message, secs],
                }))
            }

            "looks_think" => {
                let message = self.get_input_expr(block, "MESSAGE")?;
                Some(Statement::Expression(Expression::Call {
                    name: "思考".to_string(),
                    args: vec![message],
                }))
            }

            "looks_thinkforsecs" => {
                let message = self.get_input_expr(block, "MESSAGE")?;
                let secs = self.get_input_expr(block, "SECS")?;
                Some(Statement::Expression(Expression::Call {
                    name: "思考".to_string(),
                    args: vec![message, secs],
                }))
            }

            "looks_switchcostumeto" => {
                let costume = self.get_input_expr(block, "COSTUME")?;
                Some(Statement::Expression(Expression::Call {
                    name: "切换造型".to_string(),
                    args: vec![costume],
                }))
            }

            "looks_nextcostume" => {
                Some(Statement::Expression(Expression::Call {
                    name: "下一个造型".to_string(),
                    args: vec![],
                }))
            }

            "looks_switchbackdropto" => {
                let backdrop = self.get_input_expr(block, "BACKDROP")?;
                Some(Statement::Expression(Expression::Call {
                    name: "切换背景".to_string(),
                    args: vec![backdrop],
                }))
            }

            "looks_nextbackdrop" => {
                Some(Statement::Expression(Expression::Call {
                    name: "下一个背景".to_string(),
                    args: vec![],
                }))
            }

            "looks_changeeffectby" => {
                let effect = self.get_field_value(block, "EFFECT").unwrap_or_default();
                let change = self.get_input_expr(block, "CHANGE")?;
                Some(Statement::Expression(Expression::Call {
                    name: "改变图形特效".to_string(),
                    args: vec![Expression::String(effect), change],
                }))
            }

            "looks_seteffectto" => {
                let effect = self.get_field_value(block, "EFFECT").unwrap_or_default();
                let value = self.get_input_expr(block, "VALUE")?;
                Some(Statement::Expression(Expression::Call {
                    name: "设置图形特效".to_string(),
                    args: vec![Expression::String(effect), value],
                }))
            }

            "looks_cleargraphiceffects" => {
                Some(Statement::Expression(Expression::Call {
                    name: "清除图形特效".to_string(),
                    args: vec![],
                }))
            }

            "looks_gotofrontback" => {
                let front_back = self.get_field_value(block, "FRONT_BACK")
                    .unwrap_or("front".to_string());
                Some(Statement::Expression(Expression::Call {
                    name: if front_back == "front" { "移到最前面".to_string() } else { "移到最后面".to_string() },
                    args: vec![],
                }))
            }

            "looks_changesizeby" => {
                let change = self.get_input_expr(block, "CHANGE")?;
                Some(Statement::Expression(Expression::Call {
                    name: "改变大小".to_string(),
                    args: vec![change],
                }))
            }

            "looks_setsizeto" => {
                let size = self.get_input_expr(block, "SIZE")?;
                Some(Statement::Expression(Expression::Call {
                    name: "设置大小".to_string(),
                    args: vec![size],
                }))
            }

            // === 声音类 ===
            "sound_play" => {
                let sound = self.get_input_expr(block, "SOUND_MENU")?;
                Some(Statement::Expression(Expression::Call {
                    name: "播放声音".to_string(),
                    args: vec![sound],
                }))
            }

            "sound_playuntildone" => {
                let sound = self.get_input_expr(block, "SOUND_MENU")?;
                Some(Statement::Expression(Expression::Call {
                    name: "播放声音并等待".to_string(),
                    args: vec![sound],
                }))
            }

            "sound_stopallsounds" => {
                Some(Statement::Expression(Expression::Call {
                    name: "停止所有声音".to_string(),
                    args: vec![],
                }))
            }

            "sound_setvolumeto" => {
                let volume = self.get_input_expr(block, "VOLUME")?;
                Some(Statement::Expression(Expression::Call {
                    name: "设置音量".to_string(),
                    args: vec![volume],
                }))
            }

            "sound_changevolumeby" => {
                let change = self.get_input_expr(block, "VOLUME")?;
                Some(Statement::Expression(Expression::Call {
                    name: "改变音量".to_string(),
                    args: vec![change],
                }))
            }

            "sound_changeeffectby" => {
                let effect = self.get_field_value(block, "EFFECT").unwrap_or_default();
                let change = self.get_input_expr(block, "VALUE")?;
                Some(Statement::Expression(Expression::Call {
                    name: "改变声音特效".to_string(),
                    args: vec![Expression::String(effect), change],
                }))
            }

            "sound_seteffectto" => {
                let effect = self.get_field_value(block, "EFFECT").unwrap_or_default();
                let value = self.get_input_expr(block, "VALUE")?;
                Some(Statement::Expression(Expression::Call {
                    name: "设置声音特效".to_string(),
                    args: vec![Expression::String(effect), value],
                }))
            }

            "sound_cleareffects" => {
                Some(Statement::Expression(Expression::Call {
                    name: "清除声音特效".to_string(),
                    args: vec![],
                }))
            }

            "procedures_call" => {
                // 自定义块调用
                let mutation = block.mutation.as_ref();
                let proccode = mutation
                    .and_then(|m| m.get("proccode"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");

                // 获取参数ID列表
                let arg_ids: Vec<String> = mutation
                    .and_then(|m| m.get("argumentids"))
                    .and_then(|v| v.as_str())
                    .and_then(|s| serde_json::from_str(s).ok())
                    .unwrap_or_default();

                // 按照 argumentids 的顺序提取参数
                let mut args = Vec::new();
                for arg_id in &arg_ids {
                    if let Ok(expr) = self.get_input_expr(block, arg_id) {
                        args.push(expr);
                    }
                }

                // 清理方法名：移除占位符 %s, %b, %n
                let clean_name = proccode
                    .replace("%s", "")
                    .replace("%b", "")
                    .replace("%n", "")
                    .trim()
                    .to_string();

                Some(Statement::Expression(Expression::Call {
                    name: clean_name,
                    args,
                }))
            }

            // === 事件类 ===
            "event_broadcast" => {
                let message = self.get_input_expr(block, "BROADCAST_INPUT")?;
                let msg_str = match &message {
                    Expression::String(s) => s.clone(),
                    Expression::Identifier(s) => s.clone(),
                    _ => self.expr_to_string_repr(&message),
                };
                Some(Statement::Broadcast {
                    message: msg_str,
                    wait: false,
                })
            }

            "event_broadcastandwait" => {
                let message = self.get_input_expr(block, "BROADCAST_INPUT")?;
                let msg_str = match &message {
                    Expression::String(s) => s.clone(),
                    Expression::Identifier(s) => s.clone(),
                    _ => self.expr_to_string_repr(&message),
                };
                Some(Statement::Broadcast {
                    message: msg_str,
                    wait: true,
                })
            }

            // === 控制类 ===
            "control_wait" => {
                let duration = self.get_input_expr(block, "DURATION")?;
                Some(Statement::Wait { seconds: duration })
            }

            "control_repeat" => {
                let times = self.get_input_expr(block, "TIMES")?;
                let body = self.convert_substack(block, "SUBSTACK")?;
                Some(Statement::Repeat { times, body })
            }

            "control_forever" => {
                let body = self.convert_substack(block, "SUBSTACK")?;
                Some(Statement::Forever { body })
            }

            "control_if" => {
                let condition = self.get_input_expr(block, "CONDITION")?;
                let then_body = self.convert_substack(block, "SUBSTACK")?;
                // 如果条件为空且没有子块，跳过该无意义代码
                if matches!(condition, Expression::Number(0.0) | Expression::Boolean(false)) && then_body.is_empty() {
                    None
                } else {
                    Some(Statement::If {
                        condition,
                        then_body,
                        else_body: None,
                    })
                }
            }

            "control_if_else" => {
                let condition = self.get_input_expr(block, "CONDITION")?;
                let then_body = self.convert_substack(block, "SUBSTACK")?;
                let else_body = self.convert_substack(block, "SUBSTACK2")?;
                if matches!(condition, Expression::Number(0.0) | Expression::Boolean(false))
                    && then_body.is_empty()
                    && else_body.is_empty() {
                    None
                } else {
                    Some(Statement::If {
                        condition,
                        then_body,
                        else_body: Some(else_body),
                    })
                }
            }

            "control_repeat_until" => {
                let condition = self.get_input_expr(block, "CONDITION")?;
                let body = self.convert_substack(block, "SUBSTACK")?;
                Some(Statement::RepeatUntil { condition, body })
            }

            "control_while" => {
                let condition = self.get_input_expr(block, "CONDITION")?;
                let body = self.convert_substack(block, "SUBSTACK")?;
                // while 循环等同于 repeat until (not condition)
                Some(Statement::RepeatUntil {
                    condition: Expression::Unary {
                        operator: snapx_lang::UnaryOp::Not,
                        operand: Box::new(condition),
                    },
                    body,
                })
            }

            "control_for_each" => {
                let variable = self.get_field_value(block, "VARIABLE")
                    .unwrap_or_default();
                // 清理变量名：移除 "sprite:" 前缀
                let variable = if let Some(colon_pos) = variable.rfind(':') {
                    variable[colon_pos + 1..].trim().to_string()
                } else {
                    variable
                };
                let count = self.get_input_expr(block, "VALUE")?;
                let body = self.convert_substack(block, "SUBSTACK")?;
                Some(Statement::ForEach {
                    variable,
                    count,
                    body,
                })
            }

            "control_wait_until" => {
                let condition = self.get_input_expr(block, "CONDITION")?;
                Some(Statement::Expression(Expression::Call {
                    name: "等待直到".to_string(),
                    args: vec![condition],
                }))
            }

            "control_stop" => {
                let stop_option = self.get_field_value(block, "STOP_OPTION")
                    .unwrap_or("all".to_string());
                let target = match stop_option.as_str() {
                    "all" => snapx_lang::StopTarget::All,
                    "this script" => snapx_lang::StopTarget::ThisScript,
                    "other scripts in sprite" => snapx_lang::StopTarget::OtherScripts,
                    _ => snapx_lang::StopTarget::All,
                };
                Some(Statement::Stop { target })
            }

            "control_create_clone_of" => {
                let clone_option = self.get_input_expr(block, "CLONE_OPTION")?;
                if let Expression::String(sprite) = clone_option {
                    Some(Statement::CreateClone { sprite })
                } else {
                    None
                }
            }

            "control_delete_this_clone" => {
                Some(Statement::DeleteClone)
            }

            // === 变量操作 ===
            "data_setvariableto" => {
                if let Some(var_name) = self.get_field_value(block, "VARIABLE") {
                    let value = self.get_input_expr(block, "VALUE")?;
                    Some(Statement::VarAssignment {
                        name: var_name,
                        value,
                    })
                } else {
                    None
                }
            }

            "data_changevariableby" => {
                if let Some(var_name) = self.get_field_value(block, "VARIABLE") {
                    let delta = self.get_input_expr(block, "VALUE")?;
                    Some(Statement::VarChange {
                        name: var_name,
                        delta,
                    })
                } else {
                    None
                }
            }

            // === 列表操作 ===
            "data_addtolist" => {
                let item = self.get_input_expr(block, "ITEM")?;
                if let Some(list_name) = self.get_field_value(block, "LIST") {
                    Some(Statement::Expression(Expression::Call {
                        name: "添加到列表".to_string(),
                        args: vec![item, Expression::Identifier(list_name)],
                    }))
                } else {
                    None
                }
            }

            "data_deleteoflist" => {
                let index = self.get_input_expr(block, "INDEX")?;
                if let Some(list_name) = self.get_field_value(block, "LIST") {
                    Some(Statement::Expression(Expression::Call {
                        name: "删除列表项".to_string(),
                        args: vec![index, Expression::Identifier(list_name)],
                    }))
                } else {
                    None
                }
            }

            "data_deletealloflist" => {
                if let Some(list_name) = self.get_field_value(block, "LIST") {
                    Some(Statement::Expression(Expression::Call {
                        name: "清空列表".to_string(),
                        args: vec![Expression::Identifier(list_name)],
                    }))
                } else {
                    None
                }
            }

            "data_insertatlist" => {
                let item = self.get_input_expr(block, "ITEM")?;
                let index = self.get_input_expr(block, "INDEX")?;
                if let Some(list_name) = self.get_field_value(block, "LIST") {
                    Some(Statement::Expression(Expression::Call {
                        name: "插入到列表".to_string(),
                        args: vec![item, index, Expression::Identifier(list_name)],
                    }))
                } else {
                    None
                }
            }

            "data_replaceitemoflist" => {
                let index = self.get_input_expr(block, "INDEX")?;
                let item = self.get_input_expr(block, "ITEM")?;
                if let Some(list_name) = self.get_field_value(block, "LIST") {
                    Some(Statement::Expression(Expression::Call {
                        name: "替换列表项".to_string(),
                        args: vec![index, item, Expression::Identifier(list_name)],
                    }))
                } else {
                    None
                }
            }

            // === 画笔扩展 ===
            "pen_clear" => {
                Some(Statement::Expression(Expression::Call {
                    name: "清空画笔".to_string(),
                    args: vec![],
                }))
            }

            "pen_penDown" => {
                Some(Statement::Expression(Expression::Call {
                    name: "落笔".to_string(),
                    args: vec![],
                }))
            }

            "pen_penUp" => {
                Some(Statement::Expression(Expression::Call {
                    name: "抬笔".to_string(),
                    args: vec![],
                }))
            }

            "pen_setPenColorToColor" => {
                let color = self.get_input_expr(block, "COLOR")?;
                Some(Statement::Expression(Expression::Call {
                    name: "设置画笔颜色".to_string(),
                    args: vec![color],
                }))
            }

            "pen_changePenSizeBy" => {
                let size = self.get_input_expr(block, "SIZE")?;
                Some(Statement::Expression(Expression::Call {
                    name: "改变画笔粗细".to_string(),
                    args: vec![size],
                }))
            }

            "pen_setPenSizeTo" => {
                let size = self.get_input_expr(block, "SIZE")?;
                Some(Statement::Expression(Expression::Call {
                    name: "设置画笔粗细".to_string(),
                    args: vec![size],
                }))
            }

            "pen_stamp" => {
                Some(Statement::Expression(Expression::Call {
                    name: "盖章".to_string(),
                    args: vec![],
                }))
            }

            "pen_setPenColorParamTo" => {
                let param = self.get_field_value(block, "colorParam")
                    .unwrap_or_default();
                let value = self.get_input_expr(block, "VALUE")?;
                Some(Statement::Expression(Expression::Call {
                    name: "设置画笔参数".to_string(),
                    args: vec![Expression::String(param), value],
                }))
            }

            "pen_changePenColorParamBy" => {
                let param = self.get_field_value(block, "colorParam")
                    .unwrap_or_default();
                let value = self.get_input_expr(block, "VALUE")?;
                Some(Statement::Expression(Expression::Call {
                    name: "改变画笔参数".to_string(),
                    args: vec![Expression::String(param), value],
                }))
            }

            // === 侦测类（作为语句）===
            "sensing_askandwait" => {
                let question = self.get_input_expr(block, "QUESTION")?;
                Some(Statement::Expression(Expression::Call {
                    name: "询问并等待".to_string(),
                    args: vec![question],
                }))
            }

            "sensing_resettimer" => {
                Some(Statement::Expression(Expression::Call {
                    name: "重置计时器".to_string(),
                    args: vec![],
                }))
            }

            // === 视频侦测扩展 ===
            "videoSensing_videoOn" => {
                Some(Statement::Expression(Expression::Call {
                    name: "开启视频".to_string(),
                    args: vec![],
                }))
            }

            "videoSensing_videoToggle" => {
                Some(Statement::Expression(Expression::Call {
                    name: "切换视频".to_string(),
                    args: vec![],
                }))
            }

            "videoSensing_setVideoTransparency" => {
                let transparency = self.get_input_expr(block, "TRANSPARENCY")?;
                Some(Statement::Expression(Expression::Call {
                    name: "设置视频透明度".to_string(),
                    args: vec![transparency],
                }))
            }

            // === 音乐扩展 ===
            "music_playDrumForBeats" => {
                let drum = self.get_input_expr(block, "DRUM")?;
                let beats = self.get_input_expr(block, "BEATS")?;
                Some(Statement::Expression(Expression::Call {
                    name: "演奏鼓".to_string(),
                    args: vec![drum, beats],
                }))
            }

            "music_playNoteForBeats" => {
                let note = self.get_input_expr(block, "NOTE")?;
                let beats = self.get_input_expr(block, "BEATS")?;
                Some(Statement::Expression(Expression::Call {
                    name: "演奏音符".to_string(),
                    args: vec![note, beats],
                }))
            }

            "music_setInstrument" => {
                let instrument = self.get_input_expr(block, "INSTRUMENT")?;
                Some(Statement::Expression(Expression::Call {
                    name: "设置乐器".to_string(),
                    args: vec![instrument],
                }))
            }

            "music_setTempo" => {
                let tempo = self.get_input_expr(block, "TEMPO")?;
                Some(Statement::Expression(Expression::Call {
                    name: "设置节拍".to_string(),
                    args: vec![tempo],
                }))
            }

            "music_changeTempo" => {
                let tempo = self.get_input_expr(block, "TEMPO")?;
                Some(Statement::Expression(Expression::Call {
                    name: "改变节拍".to_string(),
                    args: vec![tempo],
                }))
            }

            _ => {
                // 未知块类型，生成占位符注释
                eprintln!("警告: 未支持的块类型: {}", block.opcode);
                Some(Statement::Expression(Expression::Call {
                    name: format!("/* 未实现: {} */", block.opcode),
                    args: vec![],
                }))
            }
        };

        Ok(stmt)
    }

    /// 转换子栈（嵌套的块序列）
    fn convert_substack(&self, block: &Sb3Block, input_name: &str) -> Result<Vec<Statement>> {
        use snapx_parser::Sb3Input;

        if let Some(input) = block.inputs.get(input_name) {
            let value = match input {
                Sb3Input::TwoElement(_type, val) => val,
                Sb3Input::ThreeElement(_type, val, _shadow) => val,
            };
            if let Some(block_id) = self.extract_block_id(value) {
                return self.convert_script(&block_id);
            }
        }
        Ok(vec![])
    }

    /// 获取输入表达式
    fn get_input_expr(&self, block: &Sb3Block, input_name: &str) -> Result<Expression> {
        use snapx_parser::Sb3Input;

        if let Some(input) = block.inputs.get(input_name) {
            let value = match input {
                Sb3Input::TwoElement(_type, val) => val,
                Sb3Input::ThreeElement(_type, val, _shadow) => val,
            };
            return self.parse_input_value(value);
        }
        Ok(Expression::Number(0.0))
    }

    /// 解析输入值
    fn parse_input_value(&self, value: &serde_json::Value) -> Result<Expression> {
        // 处理直接的字符串块ID引用
        if let Some(block_id) = value.as_str() {
            return self.parse_block_expr(block_id);
        }

        if let Some(arr) = value.as_array() {
            if arr.is_empty() {
                return Ok(Expression::Number(0.0));
            }

            // Scratch 输入格式: [type, value] 或 [type, value, block_id]
            let input_type = arr[0].as_u64().unwrap_or(0);

            match input_type {
                1 => {
                    // 1 = shadow, 包含实际值
                    if arr.len() > 1 {
                        if arr[1].is_null() {
                            // 空值情况：[1, null]
                            return Ok(Expression::Number(0.0));
                        }
                        if let Some(inner) = arr[1].as_array() {
                            return self.parse_primitive_value(inner);
                        }
                    }
                }
                2 => {
                    // 2 = 没有 shadow，只有块ID
                    if arr.len() > 1 {
                        if let Some(block_id) = arr[1].as_str() {
                            return self.parse_block_expr(block_id);
                        }
                    }
                }
                3 => {
                    // 3 = shadow + 块ID
                    if arr.len() > 2 {
                        if let Some(block_id) = arr[1].as_str() {
                            if !block_id.is_empty() {
                                return self.parse_block_expr(block_id);
                            }
                        }
                        // 如果没有块ID，使用 shadow 值
                        if let Some(inner) = arr[2].as_array() {
                            return self.parse_primitive_value(inner);
                        }
                    }
                }
                // 直接是原始值数组（type 4-13）
                4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 => {
                    return self.parse_primitive_value(arr);
                }
                _ => {}
            }
        }

        Ok(Expression::Number(0.0))
    }

    /// 解析原始值
    fn parse_primitive_value(&self, arr: &[serde_json::Value]) -> Result<Expression> {
        if arr.is_empty() {
            return Ok(Expression::Number(0.0));
        }

        let value_type = arr[0].as_u64().unwrap_or(0);

        match value_type {
            4 | 5 | 6 | 7 | 8 => {
                // 数字
                if arr.len() > 1 {
                    if let Some(n) = arr[1].as_f64() {
                        return Ok(Expression::Number(n));
                    }
                    if let Some(s) = arr[1].as_str() {
                        // 处理空字符串的情况
                        if s.is_empty() {
                            return Ok(Expression::Number(0.0));
                        }
                        if let Ok(n) = s.parse::<f64>() {
                            return Ok(Expression::Number(n));
                        }
                    }
                }
            }
            10 => {
                // 字符串
                if arr.len() > 1 {
                    if let Some(s) = arr[1].as_str() {
                        return Ok(Expression::String(s.to_string()));
                    }
                }
            }
            11 => {
                // 广播消息: [11, name, id]
                if arr.len() > 1 {
                    if let Some(msg_name) = arr[1].as_str() {
                        return Ok(Expression::String(msg_name.to_string()));
                    }
                }
            }
            12 => {
                // 变量引用: [12, name, id]
                if arr.len() > 1 {
                    if let Some(var_name) = arr[1].as_str() {
                        return Ok(Expression::Identifier(var_name.to_string()));
                    }
                }
            }
            13 => {
                // 列表引用: [13, name, id]
                if arr.len() > 1 {
                    if let Some(list_name) = arr[1].as_str() {
                        return Ok(Expression::Identifier(list_name.to_string()));
                    }
                }
            }
            _ => {}
        }

        Ok(Expression::Number(0.0))
    }

    /// 解析块表达式
    fn parse_block_expr(&self, block_id: &str) -> Result<Expression> {
        if let Some(block) = self.blocks.get(block_id) {
            return self.convert_block_to_expr(block);
        }
        Ok(Expression::Number(0.0))
    }

    /// 转换块为表达式
    fn convert_block_to_expr(&self, block: &Sb3Block) -> Result<Expression> {
        let expr = match block.opcode.as_str() {
            // === 运算符 ===
            "operator_add" => {
                let left = self.get_input_expr(block, "NUM1")?;
                let right = self.get_input_expr(block, "NUM2")?;
                Expression::Binary {
                    left: Box::new(left),
                    operator: BinaryOp::Add,
                    right: Box::new(right),
                }
            }

            "operator_subtract" => {
                let left = self.get_input_expr(block, "NUM1")?;
                let right = self.get_input_expr(block, "NUM2")?;
                Expression::Binary {
                    left: Box::new(left),
                    operator: BinaryOp::Sub,
                    right: Box::new(right),
                }
            }

            "operator_multiply" => {
                let left = self.get_input_expr(block, "NUM1")?;
                let right = self.get_input_expr(block, "NUM2")?;
                Expression::Binary {
                    left: Box::new(left),
                    operator: BinaryOp::Mul,
                    right: Box::new(right),
                }
            }

            "operator_divide" => {
                let left = self.get_input_expr(block, "NUM1")?;
                let right = self.get_input_expr(block, "NUM2")?;
                Expression::Binary {
                    left: Box::new(left),
                    operator: BinaryOp::Div,
                    right: Box::new(right),
                }
            }

            "operator_mod" => {
                let left = self.get_input_expr(block, "NUM1")?;
                let right = self.get_input_expr(block, "NUM2")?;
                Expression::Binary {
                    left: Box::new(left),
                    operator: BinaryOp::Mod,
                    right: Box::new(right),
                }
            }

            "operator_equals" => {
                let left = self.get_input_expr(block, "OPERAND1")?;
                let right = self.get_input_expr(block, "OPERAND2")?;
                Expression::Binary {
                    left: Box::new(left),
                    operator: BinaryOp::Equal,
                    right: Box::new(right),
                }
            }

            "operator_gt" => {
                let left = self.get_input_expr(block, "OPERAND1")?;
                let right = self.get_input_expr(block, "OPERAND2")?;
                Expression::Binary {
                    left: Box::new(left),
                    operator: BinaryOp::Greater,
                    right: Box::new(right),
                }
            }

            "operator_lt" => {
                let left = self.get_input_expr(block, "OPERAND1")?;
                let right = self.get_input_expr(block, "OPERAND2")?;
                Expression::Binary {
                    left: Box::new(left),
                    operator: BinaryOp::Less,
                    right: Box::new(right),
                }
            }

            "operator_and" => {
                let left = self.get_input_expr(block, "OPERAND1")?;
                let right = self.get_input_expr(block, "OPERAND2")?;
                Expression::Binary {
                    left: Box::new(left),
                    operator: BinaryOp::And,
                    right: Box::new(right),
                }
            }

            "operator_or" => {
                let left = self.get_input_expr(block, "OPERAND1")?;
                let right = self.get_input_expr(block, "OPERAND2")?;
                Expression::Binary {
                    left: Box::new(left),
                    operator: BinaryOp::Or,
                    right: Box::new(right),
                }
            }

            "operator_not" => {
                // 如果没有提供 OPERAND（空布尔槽），Scratch 默认等同于 not(false) = true
                if let Ok(operand) = self.get_input_expr(block, "OPERAND") {
                    Expression::Unary {
                        operator: UnaryOp::Not,
                        operand: Box::new(operand),
                    }
                } else {
                    Expression::Boolean(true)
                }
            }

            // === 变量和属性 ===
            "data_variable" => {
                if let Some(var_name) = self.get_field_value(block, "VARIABLE") {
                    Expression::Identifier(var_name)
                } else {
                    Expression::Number(0.0)
                }
            }

            "argument_reporter_string_number" | "argument_reporter_boolean" => {
                // 方法参数引用
                if let Some(param_name) = self.get_field_value(block, "VALUE") {
                    Expression::Identifier(param_name)
                } else {
                    Expression::Number(0.0)
                }
            }

            "motion_xposition" => {
                Expression::Identifier("x坐标".to_string())
            }

            "motion_yposition" => {
                Expression::Identifier("y坐标".to_string())
            }

            "motion_direction" => {
                Expression::Identifier("方向".to_string())
            }

            "looks_size" => {
                Expression::Identifier("大小".to_string())
            }

            "looks_costumenumbername" => {
                Expression::Identifier("造型序号".to_string())
            }

            "looks_backdropnumbername" => {
                Expression::Identifier("背景序号".to_string())
            }

            "looks_costume" => {
                // 这是一个菜单块，返回造型名称
                if let Some(costume_name) = self.get_field_value(block, "COSTUME") {
                    Expression::String(costume_name)
                } else {
                    Expression::Number(0.0)
                }
            }

            // === 侦测类 ===
            "sensing_touchingobject" => {
                let object = self.get_input_expr(block, "TOUCHINGOBJECTMENU")?;
                Expression::Call {
                    name: "碰到".to_string(),
                    args: vec![object],
                }
            }

            "sensing_touchingcolor" => {
                let color = self.get_input_expr(block, "COLOR")?;
                Expression::Call {
                    name: "碰到颜色".to_string(),
                    args: vec![color],
                }
            }

            "sensing_coloristouchingcolor" => {
                let color1 = self.get_input_expr(block, "COLOR")?;
                let color2 = self.get_input_expr(block, "COLOR2")?;
                Expression::Call {
                    name: "颜色...碰到颜色...".to_string(),
                    args: vec![color1, color2],
                }
            }

            "sensing_distanceto" => {
                let target = self.get_input_expr(block, "DISTANCETOMENU")?;
                Expression::Call {
                    name: "到...的距离".to_string(),
                    args: vec![target],
                }
            }

            "sensing_askandwait" => {
                let question = self.get_input_expr(block, "QUESTION")?;
                Expression::Call {
                    name: "询问并等待".to_string(),
                    args: vec![question],
                }
            }

            "sensing_answer" => {
                Expression::Identifier("回答".to_string())
            }

            "sensing_keypressed" => {
                let key = self.get_input_expr(block, "KEY_OPTION")?;
                Expression::Call {
                    name: "按键...被按下".to_string(),
                    args: vec![key],
                }
            }

            "sensing_mousedown" => {
                Expression::Identifier("鼠标按下".to_string())
            }

            "sensing_mousex" => {
                Expression::Identifier("鼠标x坐标".to_string())
            }

            "sensing_mousey" => {
                Expression::Identifier("鼠标y坐标".to_string())
            }

            "sensing_setdragmode" => {
                let drag_mode = self.get_field_value(block, "DRAG_MODE").unwrap_or_default();
                Expression::Call {
                    name: "设置拖动模式".to_string(),
                    args: vec![Expression::String(drag_mode)],
                }
            }

            "sensing_loudness" => {
                Expression::Identifier("响度".to_string())
            }

            "sensing_current" => {
                let current_menu = self.get_field_value(block, "CURRENTMENU").unwrap_or_default();
                Expression::Call {
                    name: "当前时间".to_string(),
                    args: vec![Expression::String(current_menu)],
                }
            }

            "sensing_timer" => {
                Expression::Identifier("计时器".to_string())
            }

            "sensing_of" => {
                let property = self.get_field_value(block, "PROPERTY").unwrap_or_default();
                let object = self.get_input_expr(block, "OBJECT")?;
                Expression::Call {
                    name: "属性读取".to_string(),
                    args: vec![Expression::String(property), object],
                }
            }

            "sensing_dayssince2000" => {
                Expression::Identifier("距2000年的天数".to_string())
            }

            "sensing_username" => {
                Expression::Identifier("用户名".to_string())
            }

            "music_getTempo" => {
                Expression::Call {
                    name: "当前节拍".to_string(),
                    args: vec![],
                }
            }

            // === 列表操作 ===
            "data_listcontents" => {
                if let Some(list_name) = self.get_field_value(block, "LIST") {
                    Expression::Identifier(list_name)
                } else {
                    Expression::List(vec![])
                }
            }

            "data_itemoflist" => {
                let index = self.get_input_expr(block, "INDEX")?;
                if let Some(list_name) = self.get_field_value(block, "LIST") {
                    Expression::Index {
                        list: Box::new(Expression::Identifier(list_name)),
                        index: Box::new(index),
                    }
                } else {
                    Expression::Number(0.0)
                }
            }

            "data_lengthoflist" => {
                if let Some(list_name) = self.get_field_value(block, "LIST") {
                    Expression::Call {
                        name: "列表长度".to_string(),
                        args: vec![Expression::Identifier(list_name)],
                    }
                } else {
                    Expression::Number(0.0)
                }
            }

            "data_listcontainsitem" => {
                let item = self.get_input_expr(block, "ITEM")?;
                if let Some(list_name) = self.get_field_value(block, "LIST") {
                    Expression::Call {
                        name: "列表包含".to_string(),
                        args: vec![Expression::Identifier(list_name), item],
                    }
                } else {
                    Expression::Boolean(false)
                }
            }

            "data_itemnumoflist" => {
                let item = self.get_input_expr(block, "ITEM")?;
                if let Some(list_name) = self.get_field_value(block, "LIST") {
                    Expression::Call {
                        name: "项目索引".to_string(),
                        args: vec![item, Expression::Identifier(list_name)],
                    }
                } else {
                    Expression::Number(0.0)
                }
            }

            // === 更多运算符 ===
            "operator_random" => {
                let from = self.get_input_expr(block, "FROM")?;
                let to = self.get_input_expr(block, "TO")?;
                Expression::Call {
                    name: "随机数".to_string(),
                    args: vec![from, to],
                }
            }

            "operator_join" => {
                let str1 = self.get_input_expr(block, "STRING1")?;
                let str2 = self.get_input_expr(block, "STRING2")?;
                Expression::Call {
                    name: "连接".to_string(),
                    args: vec![str1, str2],
                }
            }

            "operator_letter_of" => {
                let letter = self.get_input_expr(block, "LETTER")?;
                let string = self.get_input_expr(block, "STRING")?;
                Expression::Call {
                    name: "字符".to_string(),
                    args: vec![letter, string],
                }
            }

            "operator_length" => {
                let string = self.get_input_expr(block, "STRING")?;
                Expression::Call {
                    name: "长度".to_string(),
                    args: vec![string],
                }
            }

            "operator_contains" => {
                let str1 = self.get_input_expr(block, "STRING1")?;
                let str2 = self.get_input_expr(block, "STRING2")?;
                Expression::Call {
                    name: "包含".to_string(),
                    args: vec![str1, str2],
                }
            }

            "operator_round" => {
                let num = self.get_input_expr(block, "NUM")?;
                Expression::Call {
                    name: "四舍五入".to_string(),
                    args: vec![num],
                }
            }

            "operator_mathop" => {
                let num = self.get_input_expr(block, "NUM")?;
                if let Some(op) = self.get_field_value(block, "OPERATOR") {
                    Expression::Call {
                        name: format!("数学运算:{}", op),
                        args: vec![num],
                    }
                } else {
                    Expression::Number(0.0)
                }
            }

            // === 菜单与选择块 (Shadow Menu Blocks) ===
            "sound_sounds_menu" => {
                if let Some(sound_name) = self.get_field_value(block, "SOUND_MENU") {
                    Expression::String(sound_name)
                } else {
                    Expression::String(String::new())
                }
            }

            "sensing_touchingobjectmenu" => {
                if let Some(target) = self.get_field_value(block, "TOUCHINGOBJECTMENU") {
                    Expression::String(target)
                } else {
                    Expression::String(String::new())
                }
            }

            "sensing_distancetomenu" => {
                if let Some(target) = self.get_field_value(block, "DISTANCETOMENU") {
                    Expression::String(target)
                } else {
                    Expression::String(String::new())
                }
            }

            "sensing_keyoptions" => {
                if let Some(key) = self.get_field_value(block, "KEY_OPTION") {
                    Expression::String(key)
                } else {
                    Expression::String(String::new())
                }
            }

            "motion_pointtowards_menu" => {
                if let Some(target) = self.get_field_value(block, "TOWARDS") {
                    Expression::String(target)
                } else {
                    Expression::String(String::new())
                }
            }

            "motion_glideto_menu" => {
                if let Some(target) = self.get_field_value(block, "TO") {
                    Expression::String(target)
                } else {
                    Expression::String(String::new())
                }
            }

            "motion_goto_menu" => {
                if let Some(target) = self.get_field_value(block, "TO") {
                    Expression::String(target)
                } else {
                    Expression::String(String::new())
                }
            }

            _ => {
                eprintln!("警告: 未支持的表达式块: {}", block.opcode);
                Expression::Number(0.0)
            }
        };

        Ok(expr)
    }

    /// 获取字段值
    fn get_field_value(&self, block: &Sb3Block, field_name: &str) -> Option<String> {
        if let Some(field) = block.fields.get(field_name) {
            let value = field.value();
            // 如果是数组，取第一个元素
            if let Some(arr) = value.as_array() {
                if let Some(first) = arr.get(0) {
                    return first.as_str().map(|s| s.to_string());
                }
            }
            // 否则直接作为字符串
            return value.as_str().map(|s| s.to_string());
        }
        None
    }

    /// 从输入值中提取块ID
    fn extract_block_id(&self, value: &serde_json::Value) -> Option<String> {
        // 直接是字符串的情况
        if let Some(id) = value.as_str() {
            if !id.is_empty() {
                return Some(id.to_string());
            }
        }
        // 数组的情况
        if let Some(arr) = value.as_array() {
            if arr.len() > 1 {
                if let Some(id) = arr[1].as_str() {
                    if !id.is_empty() {
                        return Some(id.to_string());
                    }
                }
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sb3_converter_creation() {
        let converter = Sb3Converter::new();
        assert!(converter.blocks.is_empty());
        assert!(converter.current_sprite.is_none());
    }

    #[test]
    fn test_is_event_hat() {
        let converter = Sb3Converter::new();

        assert!(converter.is_event_hat("event_whenflagclicked"));
        assert!(converter.is_event_hat("event_whenkeypressed"));
        assert!(converter.is_event_hat("event_whenthisspriteclicked"));
        assert!(converter.is_event_hat("control_start_as_clone"));

        assert!(!converter.is_event_hat("motion_movesteps"));
        assert!(!converter.is_event_hat("looks_show"));
    }

    #[test]
    fn test_parse_primitive_value_number() {
        let converter = Sb3Converter::new();

        let value = serde_json::json!([4, "42"]);
        let arr = value.as_array().unwrap();
        let result = converter.parse_primitive_value(arr).unwrap();

        if let Expression::Number(n) = result {
            assert_eq!(n, 42.0);
        } else {
            panic!("Expected Number expression");
        }
    }

    #[test]
    fn test_parse_primitive_value_string() {
        let converter = Sb3Converter::new();

        let value = serde_json::json!([10, "hello"]);
        let arr = value.as_array().unwrap();
        let result = converter.parse_primitive_value(arr).unwrap();

        if let Expression::String(s) = result {
            assert_eq!(s, "hello");
        } else {
            panic!("Expected String expression");
        }
    }
}

impl Default for Sb3Converter {
    fn default() -> Self {
        Self::new()
    }
}
