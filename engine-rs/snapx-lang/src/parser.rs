use crate::{
    ast::*,
    token::{Token, TokenKind},
};

/// 语法分析器
pub struct Parser {
    tokens: Vec<Token>,
    current: usize,
}

/// 解析错误
#[derive(Debug)]
pub struct ParseError {
    pub message: String,
    pub line: usize,
    pub column: usize,
}

impl ParseError {
    fn new(message: String, token: &Token) -> Self {
        Self {
            message,
            line: token.line,
            column: token.column,
        }
    }
}

type ParseResult<T> = Result<T, ParseError>;

impl Parser {
    pub fn new(tokens: Vec<Token>) -> Self {
        Self { tokens, current: 0 }
    }

    /// 解析整个程序
    pub fn parse(mut self) -> ParseResult<Program> {
        let mut program = Program::new();

        while !self.is_at_end() {
            // 解析顶层声明
            if self.check(&TokenKind::Stage) {
                program.stage = Some(self.parse_stage()?);
            } else if self.check(&TokenKind::Sprite) {
                program.sprites.push(self.parse_sprite()?);
            } else {
                return Err(self.error("期望 '舞台' 或 '角色' 声明"));
            }
        }

        Ok(program)
    }

    /// 解析舞台定义
    fn parse_stage(&mut self) -> ParseResult<StageNode> {
        self.consume(&TokenKind::Stage, "期望 '舞台'")?;
        self.consume(&TokenKind::LeftBrace, "期望 '{'")?;

        let mut width = 480.0;
        let mut height = 360.0;
        let mut backdrops = Vec::new();
        let current_backdrop = 0;
        let mut sounds = Vec::new();
        let volume = 100.0;
        let mut variables = std::collections::HashMap::new();
        let mut lists = std::collections::HashMap::new();
        let mut event_handlers = Vec::new();

        while !self.check(&TokenKind::RightBrace) && !self.is_at_end() {
            // 解析舞台属性
            if self.check(&TokenKind::Backdrop) {
                self.advance();
                let bname = if let TokenKind::String(s) = &self.peek().kind {
                    let name = s.clone();
                    self.advance();
                    name
                } else if let TokenKind::Identifier(s) = &self.peek().kind {
                    let name = s.clone();
                    self.advance();
                    name
                } else {
                    "backdrop".to_string()
                };

                let file = if let TokenKind::String(s) = &self.peek().kind {
                    let f = s.clone();
                    self.advance();
                    f
                } else if let TokenKind::Identifier(s) = &self.peek().kind {
                    let f = s.clone();
                    self.advance();
                    f
                } else {
                    String::new()
                };

                backdrops.push(BackdropNode {
                    name: bname,
                    file,
                    rotation_center: (0.0, 0.0),
                });
            } else if self.check(&TokenKind::Sound) {
                self.advance();
                let sname = if let TokenKind::String(s) = &self.peek().kind {
                    let name = s.clone();
                    self.advance();
                    name
                } else if let TokenKind::Identifier(s) = &self.peek().kind {
                    let name = s.clone();
                    self.advance();
                    name
                } else {
                    "sound".to_string()
                };

                let file = if let TokenKind::String(s) = &self.peek().kind {
                    let f = s.clone();
                    self.advance();
                    f
                } else if let TokenKind::Identifier(s) = &self.peek().kind {
                    let f = s.clone();
                    self.advance();
                    f
                } else {
                    String::new()
                };

                sounds.push(SoundNode {
                    name: sname,
                    file,
                    sample_rate: None,
                });
            } else if let TokenKind::Identifier(name) = &self.peek().kind.clone() {
                match name.as_str() {
                    "宽度" => {
                        self.advance();
                        self.consume(&TokenKind::Colon, "期望 ':'")?;
                        width = self.parse_number()?;
                    }
                    "高度" => {
                        self.advance();
                        self.consume(&TokenKind::Colon, "期望 ':'")?;
                        height = self.parse_number()?;
                    }
                    _ => {
                        // 跳过未知属性
                        self.advance();
                        self.skip_until_newline();
                    }
                }
            } else if self.check(&TokenKind::When) || self.check(&TokenKind::WhenFlagClicked) {
                event_handlers.push(self.parse_event_handler()?);
            } else if self.check(&TokenKind::Variable) {
                self.advance();
                if let TokenKind::Identifier(var_name) = &self.peek().kind {
                    let var_name = var_name.clone();
                    self.advance();
                    if self.check(&TokenKind::Equal) {
                        self.advance();
                        let value = self.parse_expression()?;
                        variables.insert(var_name, value);
                    } else {
                        variables.insert(var_name, Expression::Number(0.0));
                    }
                }
            } else if self.check(&TokenKind::List) {
                self.advance();
                if self.check(&TokenKind::LeftBrace) {
                    self.advance();
                    while !self.check(&TokenKind::RightBrace) && !self.is_at_end() {
                        if let TokenKind::Identifier(list_name) = &self.peek().kind {
                            let list_name = list_name.clone();
                            self.advance();
                            self.consume(&TokenKind::Equal, "期望 '='")?;
                            let expr = self.parse_expression()?;
                            if let Expression::List(items) = expr {
                                lists.insert(list_name, items);
                            } else {
                                lists.insert(list_name, vec![expr]);
                            }
                        } else {
                            self.advance();
                        }
                    }
                    self.consume(&TokenKind::RightBrace, "期望 '}'")?;
                }
            } else {
                self.advance();
            }
        }

        self.consume(&TokenKind::RightBrace, "期望 '}'")?;

        Ok(StageNode {
            width,
            height,
            backdrops,
            current_backdrop,
            sounds,
            volume,
            variables,
            lists,
            event_handlers,
        })
    }

    /// 解析角色定义
    fn parse_sprite(&mut self) -> ParseResult<SpriteNode> {
        self.consume(&TokenKind::Sprite, "期望 '角色'")?;

        let name = match &self.peek().kind {
            TokenKind::Identifier(n) => {
                let name = n.clone();
                self.advance();
                name
            }
            TokenKind::String(n) => {
                let name = n.clone();
                self.advance();
                name
            }
            _ => return Err(self.error("期望角色名称")),
        };

        self.consume(&TokenKind::LeftBrace, "期望 '{'")?;

        let mut costumes = Vec::new();
        let mut initial_x = 0.0;
        let mut initial_y = 0.0;
        let mut initial_direction = 90.0;
        let mut initial_size = 100.0;
        let visible = true;
        let draggable = false;
        let rotation_style = "全方向".to_string();
        let mut sounds = Vec::new();
        let volume = 100.0;
        let mut private_variables = std::collections::HashMap::new();
        let mut private_lists = std::collections::HashMap::new();
        let mut event_handlers = Vec::new();
        let mut custom_methods = Vec::new();

        while !self.check(&TokenKind::RightBrace) && !self.is_at_end() {
            if self.check(&TokenKind::When) || self.check(&TokenKind::WhenFlagClicked) {
                event_handlers.push(self.parse_event_handler()?);
            } else if self.check(&TokenKind::Define) {
                custom_methods.push(self.parse_method_definition()?);
            } else if self.check(&TokenKind::Costume) {
                self.advance();
                let cname = if let TokenKind::String(s) = &self.peek().kind {
                    let name = s.clone();
                    self.advance();
                    name
                } else if let TokenKind::Identifier(s) = &self.peek().kind {
                    let name = s.clone();
                    self.advance();
                    name
                } else {
                    "costume".to_string()
                };

                let file = if let TokenKind::String(s) = &self.peek().kind {
                    let f = s.clone();
                    self.advance();
                    f
                } else if let TokenKind::Identifier(s) = &self.peek().kind {
                    let f = s.clone();
                    self.advance();
                    f
                } else {
                    String::new()
                };

                costumes.push(CostumeNode {
                    name: cname,
                    file,
                    rotation_center: (0.0, 0.0),
                    resolution: None,
                });
            } else if self.check(&TokenKind::Sound) {
                self.advance();
                let sname = if let TokenKind::String(s) = &self.peek().kind {
                    let name = s.clone();
                    self.advance();
                    name
                } else if let TokenKind::Identifier(s) = &self.peek().kind {
                    let name = s.clone();
                    self.advance();
                    name
                } else {
                    "sound".to_string()
                };

                let file = if let TokenKind::String(s) = &self.peek().kind {
                    let f = s.clone();
                    self.advance();
                    f
                } else if let TokenKind::Identifier(s) = &self.peek().kind {
                    let f = s.clone();
                    self.advance();
                    f
                } else {
                    String::new()
                };

                sounds.push(SoundNode {
                    name: sname,
                    file,
                    sample_rate: None,
                });
            } else if let TokenKind::Identifier(prop) = &self.peek().kind.clone() {
                match prop.as_str() {
                    "初始位置" => {
                        self.advance();
                        self.consume(&TokenKind::Colon, "期望 ':'")?;
                        self.consume(&TokenKind::LeftParen, "期望 '('")?;
                        initial_x = self.parse_number()?;
                        self.consume(&TokenKind::Comma, "期望 ','")?;
                        initial_y = self.parse_number()?;
                        self.consume(&TokenKind::RightParen, "期望 ')'")?;
                    }
                    "x" => {
                        self.advance();
                        self.consume(&TokenKind::Colon, "期望 ':'")?;
                        initial_x = self.parse_number()?;
                    }
                    "y" => {
                        self.advance();
                        self.consume(&TokenKind::Colon, "期望 ':'")?;
                        initial_y = self.parse_number()?;
                    }
                    "方向" => {
                        self.advance();
                        self.consume(&TokenKind::Colon, "期望 ':'")?;
                        initial_direction = self.parse_number()?;
                    }
                    "大小" => {
                        self.advance();
                        self.consume(&TokenKind::Colon, "期望 ':'")?;
                        initial_size = self.parse_number()?;
                    }
                    "造型列表" => {
                        self.advance();
                        self.consume(&TokenKind::Colon, "期望 ':'")?;
                        self.consume(&TokenKind::LeftBracket, "期望 '['")?;
                        while !self.check(&TokenKind::RightBracket) && !self.is_at_end() {
                            if let TokenKind::String(costume_name) = &self.peek().kind {
                                let cname = costume_name.clone();
                                self.advance();
                                let file = if self.check(&TokenKind::LeftParen) {
                                    self.advance();
                                    let f = if let TokenKind::Identifier(fname) = &self.peek().kind {
                                        let f = fname.clone();
                                        self.advance();
                                        f
                                    } else if let TokenKind::String(fname) = &self.peek().kind {
                                        let f = fname.clone();
                                        self.advance();
                                        f
                                    } else {
                                        String::new()
                                    };
                                    self.consume(&TokenKind::RightParen, "期望 ')'")?;
                                    f
                                } else {
                                    String::new()
                                };
                                costumes.push(CostumeNode {
                                    name: cname,
                                    file,
                                    rotation_center: (0.0, 0.0),
                                    resolution: None,
                                });
                                if self.check(&TokenKind::Comma) {
                                    self.advance();
                                }
                            } else {
                                self.advance();
                            }
                        }
                        self.consume(&TokenKind::RightBracket, "期望 ']'")?;
                    }
                    _ => {
                        self.advance();
                        self.skip_until_newline();
                    }
                }
            } else if self.check(&TokenKind::Variable) {
                self.advance();
                if let TokenKind::Identifier(var_name) = &self.peek().kind {
                    let var_name = var_name.clone();
                    self.advance();
                    if self.check(&TokenKind::Equal) {
                        self.advance();
                        let value = self.parse_expression()?;
                        private_variables.insert(var_name, value);
                    } else {
                        private_variables.insert(var_name, Expression::Number(0.0));
                    }
                }
            } else if self.check(&TokenKind::PrivateVariable) {
                self.advance();
                if self.check(&TokenKind::LeftBrace) {
                    self.advance();
                    while !self.check(&TokenKind::RightBrace) && !self.is_at_end() {
                        if let TokenKind::Identifier(var_name) = &self.peek().kind {
                            let var_name = var_name.clone();
                            self.advance();
                            self.consume(&TokenKind::Equal, "期望 '='")?;
                            let value = self.parse_expression()?;
                            private_variables.insert(var_name, value);
                        } else {
                            self.advance();
                        }
                    }
                    self.consume(&TokenKind::RightBrace, "期望 '}'")?;
                }
            } else if self.check(&TokenKind::PrivateList) {
                self.advance();
                if self.check(&TokenKind::LeftBrace) {
                    self.advance();
                    while !self.check(&TokenKind::RightBrace) && !self.is_at_end() {
                        if let TokenKind::Identifier(list_name) = &self.peek().kind {
                            let list_name = list_name.clone();
                            self.advance();
                            self.consume(&TokenKind::Equal, "期望 '='")?;
                            let expr = self.parse_expression()?;
                            if let Expression::List(items) = expr {
                                private_lists.insert(list_name, items);
                            } else {
                                private_lists.insert(list_name, vec![expr]);
                            }
                        } else {
                            self.advance();
                        }
                    }
                    self.consume(&TokenKind::RightBrace, "期望 '}'")?;
                }
            } else if self.check(&TokenKind::Private) {
                self.advance();
                if self.check(&TokenKind::Variable) {
                    self.advance();
                    if self.check(&TokenKind::LeftBrace) {
                        self.advance();
                        while !self.check(&TokenKind::RightBrace) && !self.is_at_end() {
                            if let TokenKind::Identifier(var_name) = &self.peek().kind {
                                let var_name = var_name.clone();
                                self.advance();
                                self.consume(&TokenKind::Equal, "期望 '='")?;
                                let value = self.parse_expression()?;
                                private_variables.insert(var_name, value);
                            } else {
                                self.advance();
                            }
                        }
                        self.consume(&TokenKind::RightBrace, "期望 '}'")?;
                    } else if let TokenKind::Identifier(var_name) = &self.peek().kind {
                        let var_name = var_name.clone();
                        self.advance();
                        if self.check(&TokenKind::Equal) {
                            self.advance();
                            let value = self.parse_expression()?;
                            private_variables.insert(var_name, value);
                        } else {
                            private_variables.insert(var_name, Expression::Number(0.0));
                        }
                    }
                } else if self.check(&TokenKind::List) {
                    self.advance();
                    if self.check(&TokenKind::LeftBrace) {
                        self.advance();
                        while !self.check(&TokenKind::RightBrace) && !self.is_at_end() {
                            if let TokenKind::Identifier(list_name) = &self.peek().kind {
                                let list_name = list_name.clone();
                                self.advance();
                                self.consume(&TokenKind::Equal, "期望 '='")?;
                                let expr = self.parse_expression()?;
                                if let Expression::List(items) = expr {
                                    private_lists.insert(list_name, items);
                                } else {
                                    private_lists.insert(list_name, vec![expr]);
                                }
                            } else {
                                self.advance();
                            }
                        }
                        self.consume(&TokenKind::RightBrace, "期望 '}'")?;
                    }
                } else {
                    self.advance();
                }
            } else {
                self.advance();
            }
        }

        self.consume(&TokenKind::RightBrace, "期望 '}'")?;

        Ok(SpriteNode {
            name,
            costumes,
            initial_x,
            initial_y,
            initial_direction,
            initial_size,
            visible,
            draggable,
            rotation_style,
            sounds,
            volume,
            private_variables,
            private_lists,
            event_handlers,
            custom_methods,
        })
    }

    /// 解析事件处理器
    fn parse_event_handler(&mut self) -> ParseResult<EventHandler> {
        let event = if self.check(&TokenKind::WhenFlagClicked) {
            self.advance();
            EventType::WhenFlagClicked
        } else {
            self.consume(&TokenKind::When, "期望 '当'")?;

            if self.check(&TokenKind::Clicked) {
                self.advance();
                EventType::WhenClicked
            } else if self.check(&TokenKind::As) {
                self.advance();
                if let TokenKind::Identifier(_) = &self.peek().kind {
                    self.advance();
                } else if self.check(&TokenKind::Clone) {
                    self.advance();
                    if let TokenKind::Identifier(_) = &self.peek().kind {
                        self.advance();
                    }
                }
                EventType::WhenCloneStarts
            } else if self.check(&TokenKind::Clone) {
                self.advance();
                if let TokenKind::Identifier(_) = &self.peek().kind {
                    self.advance();
                }
                EventType::WhenCloneStarts
            } else if self.check(&TokenKind::LeftBracket) {
                // 当 [空格] 键被按下 或 当 [a] 键被按下
                self.advance();
                let key_name = match &self.peek().kind {
                    TokenKind::Identifier(k) => k.clone(),
                    TokenKind::String(k) => k.clone(),
                    _ => "space".to_string(),
                };
                self.advance();
                self.consume(&TokenKind::RightBracket, "期望 ']'")?;
                // 消耗可能跟随的 "键" / "被按下"
                if let TokenKind::Identifier(w) = &self.peek().kind {
                    if w == "键" || w == "键被按下" || w == "被按下" {
                        self.advance();
                    }
                }
                if self.check(&TokenKind::Pressed) {
                    self.advance();
                }
                EventType::WhenKeyPressed(key_name)
            } else if self.check(&TokenKind::Received) {
                // 当 收到消息("xxx") 或 当 收到消息 "xxx"
                self.advance();
                let msg = if self.check(&TokenKind::LeftParen) {
                    self.advance();
                    let m = if let TokenKind::String(s) = &self.peek().kind {
                        s.clone()
                    } else if let TokenKind::Identifier(s) = &self.peek().kind {
                        s.clone()
                    } else {
                        "message".to_string()
                    };
                    self.advance();
                    self.consume(&TokenKind::RightParen, "期望 ')'")?;
                    m
                } else if let TokenKind::String(s) = &self.peek().kind {
                    let m = s.clone();
                    self.advance();
                    m
                } else if let TokenKind::Identifier(s) = &self.peek().kind {
                    let m = s.clone();
                    self.advance();
                    m
                } else {
                    return Err(self.error("期望消息名称"));
                };
                EventType::WhenMessageReceived(msg)
            } else if let TokenKind::Identifier(name) = &self.peek().kind {
                let name_str = name.clone();
                match name_str.as_str() {
                    "绿旗被点击" => {
                        self.advance();
                        EventType::WhenFlagClicked
                    }
                    "角色被点击" => {
                        self.advance();
                        EventType::WhenClicked
                    }
                    "克隆体启动" | "作为克隆体启动" | "作为克隆体" => {
                        self.advance();
                        EventType::WhenCloneStarts
                    }
                    "按下键" | "按键" | "按下" => {
                        self.advance();
                        if self.check(&TokenKind::LeftBracket) {
                            self.advance();
                            let key = match &self.peek().kind {
                                TokenKind::Identifier(k) => k.clone(),
                                TokenKind::String(k) => k.clone(),
                                _ => "space".to_string(),
                            };
                            self.advance();
                            self.consume(&TokenKind::RightBracket, "期望 ']'")?;
                            if let TokenKind::Identifier(w) = &self.peek().kind {
                                if w == "键" || w == "键被按下" || w == "被按下" {
                                    self.advance();
                                }
                            }
                            if self.check(&TokenKind::Pressed) {
                                self.advance();
                            }
                            EventType::WhenKeyPressed(key)
                        } else if self.check(&TokenKind::LeftParen) {
                            self.advance();
                            let key = match &self.peek().kind {
                                TokenKind::Identifier(k) => k.clone(),
                                TokenKind::String(k) => k.clone(),
                                _ => "space".to_string(),
                            };
                            self.advance();
                            self.consume(&TokenKind::RightParen, "期望 ')'")?;
                            EventType::WhenKeyPressed(key)
                        } else if let TokenKind::String(s) = &self.peek().kind {
                            let key = s.clone();
                            self.advance();
                            EventType::WhenKeyPressed(key)
                        } else if let TokenKind::Identifier(s) = &self.peek().kind {
                            let key = s.clone();
                            self.advance();
                            EventType::WhenKeyPressed(key)
                        } else {
                            EventType::WhenKeyPressed("space".to_string())
                        }
                    }
                    "收到消息" | "收到" => {
                        self.advance();
                        let msg = if self.check(&TokenKind::LeftParen) {
                            self.advance();
                            let m = if let TokenKind::String(s) = &self.peek().kind {
                                s.clone()
                            } else if let TokenKind::Identifier(s) = &self.peek().kind {
                                s.clone()
                            } else {
                                "message".to_string()
                            };
                            self.advance();
                            self.consume(&TokenKind::RightParen, "期望 ')'")?;
                            m
                        } else if let TokenKind::String(s) = &self.peek().kind {
                            let m = s.clone();
                            self.advance();
                            m
                        } else if let TokenKind::Identifier(s) = &self.peek().kind {
                            let m = s.clone();
                            self.advance();
                            m
                        } else {
                            return Err(self.error("期望消息名称"));
                        };
                        EventType::WhenMessageReceived(msg)
                    }
                    "背景换成" | "换成背景" | "切换背景到" => {
                        self.advance();
                        let bg = if self.check(&TokenKind::LeftParen) {
                            self.advance();
                            let b = if let TokenKind::String(s) = &self.peek().kind {
                                s.clone()
                            } else if let TokenKind::Identifier(s) = &self.peek().kind {
                                s.clone()
                            } else {
                                "".to_string()
                            };
                            self.advance();
                            self.consume(&TokenKind::RightParen, "期望 ')'")?;
                            b
                        } else if let TokenKind::String(s) = &self.peek().kind {
                            let b = s.clone();
                            self.advance();
                            b
                        } else if let TokenKind::Identifier(s) = &self.peek().kind {
                            let b = s.clone();
                            self.advance();
                            b
                        } else {
                            "".to_string()
                        };
                        EventType::WhenBackdropSwitches(bg)
                    }
                    s if s.ends_with("键被按下") => {
                        self.advance();
                        let key = s.trim_end_matches("键被按下").to_string();
                        EventType::WhenKeyPressed(key)
                    }
                    _ => {
                        self.advance();
                        // 检查下一个 token 是否是 "键被按下"
                        if self.check(&TokenKind::Pressed) {
                            self.advance();
                            EventType::WhenKeyPressed(name_str)
                        } else {
                            return Err(self.error("未知事件类型"));
                        }
                    }
                }
            } else {
                return Err(self.error("期望事件类型"));
            }
        };

        self.consume(&TokenKind::LeftBrace, "期望 '{'")?;
        let body = self.parse_block()?;
        self.consume(&TokenKind::RightBrace, "期望 '}'")?;

        Ok(EventHandler { event, body })
    }

    /// 解析方法定义
    fn parse_method_definition(&mut self) -> ParseResult<MethodDefinition> {
        self.consume(&TokenKind::Define, "期望 '定义'")?;

        let name = if let TokenKind::Identifier(n) = &self.peek().kind {
            let name = n.clone();
            self.advance();
            name
        } else {
            return Err(self.error("期望方法名称"));
        };

        self.consume(&TokenKind::LeftParen, "期望 '('")?;

        let mut params = Vec::new();
        while !self.check(&TokenKind::RightParen) && !self.is_at_end() {
            if let TokenKind::Identifier(param) = &self.peek().kind {
                params.push(param.clone());
                self.advance();

                if !self.check(&TokenKind::RightParen) {
                    self.consume(&TokenKind::Comma, "期望 ','")?;
                }
            } else {
                return Err(self.error("期望参数名称"));
            }
        }

        self.consume(&TokenKind::RightParen, "期望 ')'")?;

        let return_type = if self.check(&TokenKind::Arrow) {
            self.advance();
            if let TokenKind::Identifier(t) = &self.peek().kind {
                let t = t.clone();
                self.advance();
                Some(t)
            } else {
                None
            }
        } else {
            None
        };

        self.consume(&TokenKind::LeftBrace, "期望 '{'")?;
        let body = self.parse_block()?;
        self.consume(&TokenKind::RightBrace, "期望 '}'")?;

        Ok(MethodDefinition {
            name,
            params,
            return_type,
            body,
        })
    }

    /// 解析语句块
    fn parse_block(&mut self) -> ParseResult<Vec<Statement>> {
        let mut statements = Vec::new();

        while !self.check(&TokenKind::RightBrace) && !self.is_at_end() {
            // 跳过可能的分号
            while self.check(&TokenKind::Semicolon) {
                self.advance();
            }
            if self.check(&TokenKind::RightBrace) || self.is_at_end() {
                break;
            }
            statements.push(self.parse_statement()?);
            // 语句后面如果跟着分号，跳过
            while self.check(&TokenKind::Semicolon) {
                self.advance();
            }
        }

        Ok(statements)
    }

    /// 解析语句
    fn parse_statement(&mut self) -> ParseResult<Statement> {
        // 如果当前是 标识符 且紧接着 '='，则解析为变量直接赋值（例如：结果 = 基数 * 2）
        if let TokenKind::Identifier(name) = &self.peek().kind {
            if self.peek_ahead(1).map(|t| &t.kind == &TokenKind::Equal).unwrap_or(false) {
                let var_name = name.clone();
                self.advance(); // 消耗标识符
                self.advance(); // 消耗 '='
                let value = self.parse_expression()?;
                return Ok(Statement::VarAssignment { name: var_name, value });
            }
        }

        match &self.peek().kind {
            TokenKind::Set => self.parse_var_assignment(),
            TokenKind::If => self.parse_if_statement(),
            TokenKind::Repeat => self.parse_repeat_statement(),
            TokenKind::Forever => {
                self.advance();
                if self.check(&TokenKind::Repeat) || self.check(&TokenKind::Times) {
                    self.advance();
                }
                self.consume(&TokenKind::LeftBrace, "期望 '{'")?;
                let body = self.parse_block()?;
                self.consume(&TokenKind::RightBrace, "期望 '}'")?;
                Ok(Statement::Forever { body })
            }
            TokenKind::Wait => self.parse_wait_statement(),
            TokenKind::Break => {
                self.advance();
                Ok(Statement::Break)
            }
            TokenKind::Continue => {
                self.advance();
                Ok(Statement::Continue)
            }
            TokenKind::Return => self.parse_return_statement(),
            TokenKind::Broadcast => self.parse_broadcast_statement(),
            TokenKind::Create => {
                self.advance();
                if self.check(&TokenKind::Clone) {
                    self.advance();
                }
                if self.check(&TokenKind::LeftParen) {
                    self.advance();
                    let target = if !self.check(&TokenKind::RightParen) {
                        let expr = self.parse_expression()?;
                        match expr {
                            Expression::String(s) => s,
                            Expression::Identifier(s) => s,
                            _ => "_myself_".to_string(),
                        }
                    } else {
                        "_myself_".to_string()
                    };
                    self.consume(&TokenKind::RightParen, "期望 ')'")?;
                    Ok(Statement::CreateClone { sprite: target })
                } else {
                    Ok(Statement::CreateClone { sprite: "_myself_".to_string() })
                }
            }
            TokenKind::Delete => {
                self.advance();
                if self.check(&TokenKind::Clone) {
                    self.advance();
                }
                if self.check(&TokenKind::LeftParen) {
                    self.advance();
                    self.consume(&TokenKind::RightParen, "期望 ')'")?;
                }
                Ok(Statement::DeleteClone)
            }

            // 内置函数作为语句
            TokenKind::Show | TokenKind::Hide | TokenKind::GoTo | TokenKind::GlideTo | TokenKind::PointTowards |
            TokenKind::Move | TokenKind::Turn | TokenKind::TurnRight | TokenKind::TurnLeft | TokenKind::Play |
            TokenKind::Stop | TokenKind::Switch | TokenKind::Next | TokenKind::Say |
            TokenKind::Think | TokenKind::Clear | TokenKind::Grow | TokenKind::Shrink |
            TokenKind::ChangeX | TokenKind::ChangeY => {
                let expr = self.parse_expression()?;
                Ok(Statement::Expression(expr))
            }

            _ => {
                let expr = self.parse_expression()?;
                Ok(Statement::Expression(expr))
            }
        }
    }

    /// 解析变量赋值
    fn parse_var_assignment(&mut self) -> ParseResult<Statement> {
        self.consume(&TokenKind::Set, "期望 '设'")?;

        let name = if let TokenKind::Identifier(n) = &self.peek().kind {
            let name = n.clone();
            self.advance();
            name
        } else {
            return Err(self.error("期望变量名"));
        };

        self.consume(&TokenKind::Equal, "期望 '='")?;

        let value = self.parse_expression()?;

        Ok(Statement::VarAssignment { name, value })
    }

    /// 解析 if 语句
    fn parse_if_statement(&mut self) -> ParseResult<Statement> {
        self.consume(&TokenKind::If, "期望 '如果'")?;

        let condition = self.parse_expression()?;

        self.consume(&TokenKind::LeftBrace, "期望 '{'")?;
        let then_body = self.parse_block()?;
        self.consume(&TokenKind::RightBrace, "期望 '}'")?;

        let else_body = if self.check(&TokenKind::Else) {
            self.advance();
            if self.check(&TokenKind::If) {
                // 支持 `否则 如果 ... { }` 或 `否则如果 ... { }`
                let else_if_stmt = self.parse_if_statement()?;
                Some(vec![else_if_stmt])
            } else {
                self.consume(&TokenKind::LeftBrace, "期望 '{'")?;
                let body = self.parse_block()?;
                self.consume(&TokenKind::RightBrace, "期望 '}'")?;
                Some(body)
            }
        } else if self.check(&TokenKind::ElseIf) {
            self.advance();
            let condition = self.parse_expression()?;
            self.consume(&TokenKind::LeftBrace, "期望 '{'")?;
            let then_body = self.parse_block()?;
            self.consume(&TokenKind::RightBrace, "期望 '}'")?;
            let nested_else = if self.check(&TokenKind::Else) || self.check(&TokenKind::ElseIf) {
                let stmt = self.parse_if_statement()?;
                Some(vec![stmt])
            } else {
                None
            };
            Some(vec![Statement::If {
                condition,
                then_body,
                else_body: nested_else,
            }])
        } else {
            None
        };

        Ok(Statement::If {
            condition,
            then_body,
            else_body,
        })
    }

    /// 解析 repeat 语句
    fn parse_repeat_statement(&mut self) -> ParseResult<Statement> {
        self.consume(&TokenKind::Repeat, "期望 '重复'")?;

        if self.check(&TokenKind::Forever) {
            self.advance();
            if self.check(&TokenKind::Times) {
                self.advance();
            }
            self.consume(&TokenKind::LeftBrace, "期望 '{'")?;
            let body = self.parse_block()?;
            self.consume(&TokenKind::RightBrace, "期望 '}'")?;
            return Ok(Statement::Forever { body });
        }

        if self.check(&TokenKind::Until) {
            self.advance();
            let condition = self.parse_expression()?;
            self.consume(&TokenKind::LeftBrace, "期望 '{'")?;
            let body = self.parse_block()?;
            self.consume(&TokenKind::RightBrace, "期望 '}'")?;
            return Ok(Statement::RepeatUntil { condition, body });
        }

        // 如果紧接着是 '(' 并且里面是条件表达式，或者是 RepeatUntil 的表达式形式
        // 支持 `重复 (条件)` 形式由 Repeat 处理（如果结果是数字按次数，如果是布尔按逻辑）
        let times = self.parse_expression()?;
        if self.check(&TokenKind::Times) {
            self.advance();
        }
        self.consume(&TokenKind::LeftBrace, "期望 '{'")?;
        let body = self.parse_block()?;
        self.consume(&TokenKind::RightBrace, "期望 '}'")?;

        Ok(Statement::Repeat { times, body })
    }

    /// 解析 wait 语句
    fn parse_wait_statement(&mut self) -> ParseResult<Statement> {
        self.consume(&TokenKind::Wait, "期望 '等待'")?;

        if self.check(&TokenKind::Frame) {
            self.advance();
            self.consume(&TokenKind::LeftParen, "期望 '('")?;
            self.consume(&TokenKind::RightParen, "期望 ')'")?;
            return Ok(Statement::WaitFrame);
        }

        self.consume(&TokenKind::LeftParen, "期望 '('")?;
        let seconds = self.parse_expression()?;
        self.consume(&TokenKind::RightParen, "期望 ')'")?;

        Ok(Statement::Wait { seconds })
    }

    /// 解析 return 语句
    fn parse_return_statement(&mut self) -> ParseResult<Statement> {
        self.consume(&TokenKind::Return, "期望 '返回'")?;

        let value = if !self.check(&TokenKind::RightBrace) && !self.is_at_end() {
            Some(self.parse_expression()?)
        } else {
            None
        };

        Ok(Statement::Return { value })
    }

    /// 解析 broadcast 语句
    fn parse_broadcast_statement(&mut self) -> ParseResult<Statement> {
        self.consume(&TokenKind::Broadcast, "期望 '广播'")?;
        self.consume(&TokenKind::LeftParen, "期望 '('")?;

        let message = if let TokenKind::String(s) = &self.peek().kind {
            let s = s.clone();
            self.advance();
            s
        } else {
            return Err(self.error("期望消息字符串"));
        };

        self.consume(&TokenKind::RightParen, "期望 ')'")?;

        Ok(Statement::Broadcast {
            message,
            wait: false,
        })
    }

    /// 解析表达式
    fn parse_expression(&mut self) -> ParseResult<Expression> {
        self.parse_logical_or()
    }

    /// 解析逻辑或
    fn parse_logical_or(&mut self) -> ParseResult<Expression> {
        let mut left = self.parse_logical_and()?;

        while self.check(&TokenKind::Or) {
            self.advance();
            let right = self.parse_logical_and()?;
            left = Expression::Binary {
                left: Box::new(left),
                operator: BinaryOp::Or,
                right: Box::new(right),
            };
        }

        Ok(left)
    }

    /// 解析逻辑与
    fn parse_logical_and(&mut self) -> ParseResult<Expression> {
        let mut left = self.parse_equality()?;

        while self.check(&TokenKind::And) {
            self.advance();
            let right = self.parse_equality()?;
            left = Expression::Binary {
                left: Box::new(left),
                operator: BinaryOp::And,
                right: Box::new(right),
            };
        }

        Ok(left)
    }

    /// 解析相等性
    fn parse_equality(&mut self) -> ParseResult<Expression> {
        let mut left = self.parse_comparison()?;

        while matches!(self.peek().kind, TokenKind::EqualEqual | TokenKind::NotEqual) {
            let op = match self.peek().kind {
                TokenKind::EqualEqual => BinaryOp::Equal,
                TokenKind::NotEqual => BinaryOp::NotEqual,
                _ => unreachable!(),
            };
            self.advance();
            let right = self.parse_comparison()?;
            left = Expression::Binary {
                left: Box::new(left),
                operator: op,
                right: Box::new(right),
            };
        }

        Ok(left)
    }

    /// 解析比较
    fn parse_comparison(&mut self) -> ParseResult<Expression> {
        let mut left = self.parse_term()?;

        while matches!(
            self.peek().kind,
            TokenKind::Greater | TokenKind::GreaterEqual | TokenKind::Less | TokenKind::LessEqual
        ) {
            let op = match self.peek().kind {
                TokenKind::Greater => BinaryOp::Greater,
                TokenKind::GreaterEqual => BinaryOp::GreaterEq,
                TokenKind::Less => BinaryOp::Less,
                TokenKind::LessEqual => BinaryOp::LessEq,
                _ => unreachable!(),
            };
            self.advance();
            let right = self.parse_term()?;
            left = Expression::Binary {
                left: Box::new(left),
                operator: op,
                right: Box::new(right),
            };
        }

        Ok(left)
    }

    /// 解析加减
    fn parse_term(&mut self) -> ParseResult<Expression> {
        let mut left = self.parse_factor()?;

        while matches!(self.peek().kind, TokenKind::Plus | TokenKind::Minus) {
            let op = match self.peek().kind {
                TokenKind::Plus => BinaryOp::Add,
                TokenKind::Minus => BinaryOp::Sub,
                _ => unreachable!(),
            };
            self.advance();
            let right = self.parse_factor()?;
            left = Expression::Binary {
                left: Box::new(left),
                operator: op,
                right: Box::new(right),
            };
        }

        Ok(left)
    }

    /// 解析乘除
    fn parse_factor(&mut self) -> ParseResult<Expression> {
        let mut left = self.parse_unary()?;

        while matches!(
            self.peek().kind,
            TokenKind::Star | TokenKind::Slash | TokenKind::Percent
        ) {
            let op = match self.peek().kind {
                TokenKind::Star => BinaryOp::Mul,
                TokenKind::Slash => BinaryOp::Div,
                TokenKind::Percent => BinaryOp::Mod,
                _ => unreachable!(),
            };
            self.advance();
            let right = self.parse_unary()?;
            left = Expression::Binary {
                left: Box::new(left),
                operator: op,
                right: Box::new(right),
            };
        }

        Ok(left)
    }

    /// 解析一元运算
    fn parse_unary(&mut self) -> ParseResult<Expression> {
        if matches!(self.peek().kind, TokenKind::Minus | TokenKind::Not) {
            let op = match self.peek().kind {
                TokenKind::Minus => UnaryOp::Neg,
                TokenKind::Not => UnaryOp::Not,
                _ => unreachable!(),
            };
            self.advance();
            let operand = self.parse_unary()?;
            return Ok(Expression::Unary {
                operator: op,
                operand: Box::new(operand),
            });
        }

        self.parse_primary()
    }

    /// 解析基本表达式
    fn parse_primary(&mut self) -> ParseResult<Expression> {
        match &self.peek().kind {
            TokenKind::Number(n) => {
                let n = *n;
                self.advance();
                Ok(Expression::Number(n))
            }
            TokenKind::String(s) => {
                let s = s.clone();
                self.advance();
                Ok(Expression::String(s))
            }
            TokenKind::True => {
                self.advance();
                Ok(Expression::Boolean(true))
            }
            TokenKind::False => {
                self.advance();
                Ok(Expression::Boolean(false))
            }
            TokenKind::Identifier(name) => {
                let name = name.clone();
                self.advance();

                // 检查是否是函数调用
                if self.check(&TokenKind::LeftParen) {
                    self.advance();
                    let mut args = Vec::new();

                    while !self.check(&TokenKind::RightParen) && !self.is_at_end() {
                        args.push(self.parse_expression()?);
                        if !self.check(&TokenKind::RightParen) {
                            self.consume(&TokenKind::Comma, "期望 ','")?;
                        }
                    }

                    self.consume(&TokenKind::RightParen, "期望 ')'")?;
                    Ok(Expression::Call { name, args })
                } else if self.check(&TokenKind::LeftBracket) {
                    // 支持方括号形式，例如 随机数[min, max] 或 列表索引 列表[下标]
                    self.advance();
                    let mut args = Vec::new();
                    while !self.check(&TokenKind::RightBracket) && !self.is_at_end() {
                        args.push(self.parse_expression()?);
                        if !self.check(&TokenKind::RightBracket) {
                            self.consume(&TokenKind::Comma, "期望 ','")?;
                        }
                    }
                    self.consume(&TokenKind::RightBracket, "期望 ']'")?;

                    if name == "随机数" || name == "在和之间取随机数" {
                        Ok(Expression::Call { name: "随机数".to_string(), args })
                    } else if name == "按下键" || name == "按键按下" || name == "按键" {
                        Ok(Expression::Call { name: "按下键".to_string(), args })
                    } else if args.len() == 1 {
                        Ok(Expression::Index {
                            list: Box::new(Expression::Identifier(name)),
                            index: Box::new(args.remove(0)),
                        })
                    } else {
                        Ok(Expression::Call { name, args })
                    }
                } else {
                    Ok(Expression::Identifier(name))
                }
            }

            // 内置函数关键字也可以作为函数调用
            TokenKind::Show => self.parse_builtin_call("显示"),
            TokenKind::Hide => self.parse_builtin_call("隐藏"),
            TokenKind::GoTo => self.parse_builtin_call("移到"),
            TokenKind::GlideTo => self.parse_builtin_call("滑行到"),
            TokenKind::PointTowards => self.parse_builtin_call("面向"),
            TokenKind::Move => self.parse_builtin_call("移动"),
            TokenKind::Turn => self.parse_builtin_call("转动"),
            TokenKind::TurnRight => self.parse_builtin_call("右转"),
            TokenKind::TurnLeft => self.parse_builtin_call("左转"),
            TokenKind::Wait => self.parse_builtin_call("等待"),
            TokenKind::Say => self.parse_builtin_call("说"),
            TokenKind::Think => self.parse_builtin_call("思考"),
            TokenKind::Play => self.parse_builtin_call("播放"),
            TokenKind::Stop => self.parse_builtin_call("停止"),
            TokenKind::Switch => self.parse_builtin_call("切换"),
            TokenKind::Next => self.parse_builtin_call("下一个"),
            TokenKind::Clear => self.parse_builtin_call("清除"),
            TokenKind::Change => self.parse_builtin_call("改变"),
            TokenKind::Grow => self.parse_builtin_call("变大"),
            TokenKind::Shrink => self.parse_builtin_call("变小"),
            TokenKind::ChangeX => self.parse_builtin_call("改变x"),
            TokenKind::ChangeY => self.parse_builtin_call("改变y"),

            TokenKind::LeftParen => {
                self.advance();
                let expr = self.parse_expression()?;
                self.consume(&TokenKind::RightParen, "期望 ')'")?;
                Ok(expr)
            }
            TokenKind::LeftBracket => {
                self.advance();
                let mut items = Vec::new();

                while !self.check(&TokenKind::RightBracket) && !self.is_at_end() {
                    items.push(self.parse_expression()?);
                    if !self.check(&TokenKind::RightBracket) {
                        self.consume(&TokenKind::Comma, "期望 ','")?;
                    }
                }

                self.consume(&TokenKind::RightBracket, "期望 ']'")?;
                Ok(Expression::List(items))
            }
            _ => Err(self.error("期望表达式")),
        }
    }

    /// 解析内置函数调用
    fn parse_builtin_call(&mut self, name: &str) -> ParseResult<Expression> {
        self.advance();
        if self.check(&TokenKind::LeftParen) {
            self.consume(&TokenKind::LeftParen, "期望 '('")?;

            let mut args = Vec::new();
            while !self.check(&TokenKind::RightParen) && !self.is_at_end() {
                args.push(self.parse_expression()?);
                if !self.check(&TokenKind::RightParen) {
                    self.consume(&TokenKind::Comma, "期望 ','")?;
                }
            }

            self.consume(&TokenKind::RightParen, "期望 ')'")?;
            Ok(Expression::Call {
                name: name.to_string(),
                args,
            })
        } else {
            // 无括号的内置动作调用，例如：变大、变小、显示、隐藏、下一个造型
            Ok(Expression::Call {
                name: name.to_string(),
                args: vec![],
            })
        }
    }

    /// 解析数字
    fn parse_number(&mut self) -> ParseResult<f64> {
        let mut negative = false;
        if self.check(&TokenKind::Minus) {
            negative = true;
            self.advance();
        }

        if let TokenKind::Number(n) = self.peek().kind {
            self.advance();
            Ok(if negative { -n } else { n })
        } else {
            Err(self.error("期望数字"))
        }
    }

    // === 辅助方法 ===

    fn peek(&self) -> &Token {
        &self.tokens[self.current]
    }

    fn peek_ahead(&self, distance: usize) -> Option<&Token> {
        let idx = self.current + distance;
        if idx < self.tokens.len() {
            Some(&self.tokens[idx])
        } else {
            None
        }
    }

    fn advance(&mut self) -> &Token {
        if !self.is_at_end() {
            self.current += 1;
        }
        &self.tokens[self.current - 1]
    }

    fn check(&self, kind: &TokenKind) -> bool {
        if self.is_at_end() {
            return false;
        }
        std::mem::discriminant(&self.peek().kind) == std::mem::discriminant(kind)
    }

    fn consume(&mut self, kind: &TokenKind, message: &str) -> ParseResult<&Token> {
        if self.check(kind) {
            Ok(self.advance())
        } else {
            Err(self.error(message))
        }
    }

    fn is_at_end(&self) -> bool {
        matches!(self.peek().kind, TokenKind::Eof)
    }

    fn error(&self, message: &str) -> ParseError {
        ParseError::new(message.to_string(), self.peek())
    }

    fn skip_until_newline(&mut self) {
        while !self.is_at_end() && !self.check(&TokenKind::Newline) {
            self.advance();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lexer::Lexer;

    #[test]
    fn test_parse_simple_program() {
        let source = r#"
            舞台 {
                宽度: 480
                高度: 360
            }
        "#;

        let lexer = Lexer::new(source);
        let tokens = lexer.tokenize().unwrap();
        let parser = Parser::new(tokens);
        let program = parser.parse().unwrap();

        assert!(program.stage.is_some());
    }

    #[test]
    fn test_parse_expression() {
        let source = "10 + 5 * 2";
        let lexer = Lexer::new(source);
        let tokens = lexer.tokenize().unwrap();
        let mut parser = Parser::new(tokens);
        let expr = parser.parse_expression().unwrap();

        // 应该是 Binary(10, Add, Binary(5, Mul, 2))
        match expr {
            Expression::Binary { operator, .. } => {
                assert_eq!(operator, BinaryOp::Add);
            }
            _ => panic!("Expected binary expression"),
        }
    }
}
