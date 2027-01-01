use crate::token::{Token, TokenKind, get_keyword};

/// 词法分析器
pub struct Lexer {
    /// 源代码
    source: Vec<char>,
    /// 当前位置
    current: usize,
    /// 当前行号
    line: usize,
    /// 当前列号
    column: usize,
    /// Token 列表
    tokens: Vec<Token>,
}

impl Lexer {
    /// 创建新的词法分析器
    pub fn new(source: &str) -> Self {
        Self {
            source: source.chars().collect(),
            current: 0,
            line: 1,
            column: 1,
            tokens: Vec::new(),
        }
    }

    /// 进行词法分析
    pub fn tokenize(mut self) -> Result<Vec<Token>, String> {
        while !self.is_at_end() {
            self.scan_token()?;
        }

        self.tokens.push(Token::new(
            TokenKind::Eof,
            String::new(),
            self.line,
            self.column,
        ));

        Ok(self.tokens)
    }

    /// 扫描单个 token
    fn scan_token(&mut self) -> Result<(), String> {
        self.skip_whitespace();

        if self.is_at_end() {
            return Ok(());
        }

        let start_line = self.line;
        let start_column = self.column;
        let ch = self.advance();

        match ch {
            // 单字符符号
            '{' => self.add_token(TokenKind::LeftBrace, "{".to_string(), start_line, start_column),
            '}' => self.add_token(TokenKind::RightBrace, "}".to_string(), start_line, start_column),
            '(' | '（' => self.add_token(TokenKind::LeftParen, "(".to_string(), start_line, start_column),
            ')' | '）' => self.add_token(TokenKind::RightParen, ")".to_string(), start_line, start_column),
            '[' => self.add_token(TokenKind::LeftBracket, "[".to_string(), start_line, start_column),
            ']' => self.add_token(TokenKind::RightBracket, "]".to_string(), start_line, start_column),
            ',' | '，' => self.add_token(TokenKind::Comma, ",".to_string(), start_line, start_column),
            ':' | '：' => self.add_token(TokenKind::Colon, ":".to_string(), start_line, start_column),
            ';' | '；' => self.add_token(TokenKind::Semicolon, ";".to_string(), start_line, start_column),
            '.' => self.add_token(TokenKind::Dot, ".".to_string(), start_line, start_column),
            '+' => self.add_token(TokenKind::Plus, "+".to_string(), start_line, start_column),
            '*' => self.add_token(TokenKind::Star, "*".to_string(), start_line, start_column),
            '/' => {
                // 检查是否是注释
                if self.peek() == '/' {
                    // 单行注释，跳过到行尾
                    while self.peek() != '\n' && !self.is_at_end() {
                        self.advance();
                    }
                } else {
                    self.add_token(TokenKind::Slash, "/".to_string(), start_line, start_column);
                }
            }
            '%' => self.add_token(TokenKind::Percent, "%".to_string(), start_line, start_column),

            // 可能是多字符的符号
            '-' => {
                if self.peek() == '>' {
                    self.advance();
                    self.add_token(TokenKind::Arrow, "->".to_string(), start_line, start_column);
                } else {
                    self.add_token(TokenKind::Minus, "-".to_string(), start_line, start_column);
                }
            }

            '=' => {
                if self.peek() == '=' {
                    self.advance();
                    self.add_token(TokenKind::EqualEqual, "==".to_string(), start_line, start_column);
                } else {
                    self.add_token(TokenKind::Equal, "=".to_string(), start_line, start_column);
                }
            }

            '!' => {
                if self.peek() == '=' {
                    self.advance();
                    self.add_token(TokenKind::NotEqual, "!=".to_string(), start_line, start_column);
                } else {
                    return Err(format!("意外的字符 '!' 在 {}:{}", start_line, start_column));
                }
            }

            '>' => {
                if self.peek() == '=' {
                    self.advance();
                    self.add_token(TokenKind::GreaterEqual, ">=".to_string(), start_line, start_column);
                } else {
                    self.add_token(TokenKind::Greater, ">".to_string(), start_line, start_column);
                }
            }

            '<' => {
                if self.peek() == '=' {
                    self.advance();
                    self.add_token(TokenKind::LessEqual, "<=".to_string(), start_line, start_column);
                } else {
                    self.add_token(TokenKind::Less, "<".to_string(), start_line, start_column);
                }
            }

            // 字符串
            '"' | '“' | '”' => self.scan_string(start_line, start_column)?,

            // 颜色值（十六进制）
            '#' => self.scan_color(start_line, start_column)?,

            // 数字
            _ if ch.is_ascii_digit() => self.scan_number(ch, start_line, start_column)?,

            // 标识符或关键字（支持中文）
            _ if is_identifier_start(ch) => self.scan_identifier(ch, start_line, start_column),

            '\n' => {
                self.line += 1;
                self.column = 1;
            }

            _ => {
                return Err(format!("未知字符 '{}' 在 {}:{}", ch, start_line, start_column));
            }
        }

        Ok(())
    }

    /// 扫描字符串
    fn scan_string(&mut self, start_line: usize, start_column: usize) -> Result<(), String> {
        let mut value = String::new();

        while self.peek() != '"' && self.peek() != '”' && !self.is_at_end() {
            let ch = self.advance();
            if ch == '\n' {
                self.line += 1;
                self.column = 1;
            }
            if ch == '\\' && !self.is_at_end() {
                // 转义字符
                let escaped = self.advance();
                match escaped {
                    'n' => value.push('\n'),
                    't' => value.push('\t'),
                    'r' => value.push('\r'),
                    '\\' => value.push('\\'),
                    '"' => value.push('"'),
                    _ => {
                        value.push('\\');
                        value.push(escaped);
                    }
                }
            } else {
                value.push(ch);
            }
        }

        if self.is_at_end() {
            return Err(format!("未闭合的字符串在 {}:{}", start_line, start_column));
        }

        // 消耗结束的引号
        self.advance();

        let lexeme = format!("\"{}\"", value);
        self.add_token(TokenKind::String(value), lexeme, start_line, start_column);

        Ok(())
    }

    /// 扫描数字
    fn scan_number(&mut self, first: char, start_line: usize, start_column: usize) -> Result<(), String> {
        let mut lexeme = String::new();
        lexeme.push(first);

        while self.peek().is_ascii_digit() {
            lexeme.push(self.advance());
        }

        // 检查小数点
        if self.peek() == '.' && self.peek_next().is_ascii_digit() {
            lexeme.push(self.advance()); // 消耗 '.'

            while self.peek().is_ascii_digit() {
                lexeme.push(self.advance());
            }
        }

        let value = lexeme.parse::<f64>()
            .map_err(|_| format!("无效的数字 '{}' 在 {}:{}", lexeme, start_line, start_column))?;

        self.add_token(TokenKind::Number(value), lexeme, start_line, start_column);

        Ok(())
    }

    /// 扫描颜色值（#RRGGBB 或 #RGB）
    fn scan_color(&mut self, start_line: usize, start_column: usize) -> Result<(), String> {
        let mut lexeme = String::new();
        lexeme.push('#');

        // 读取十六进制数字
        while self.peek().is_ascii_hexdigit() && lexeme.len() <= 7 {
            lexeme.push(self.advance());
        }

        // 验证长度（#RGB 或 #RRGGBB）
        if lexeme.len() != 4 && lexeme.len() != 7 {
            return Err(format!("无效的颜色值 '{}' 在 {}:{}", lexeme, start_line, start_column));
        }

        // 解析为数字（去掉 # 前缀）
        let hex_str = &lexeme[1..];
        let color_value = u32::from_str_radix(hex_str, 16)
            .map_err(|_| format!("无效的颜色值 '{}' 在 {}:{}", lexeme, start_line, start_column))?;

        // 如果是 #RGB 格式，转换为 #RRGGBB
        let full_color = if lexeme.len() == 4 {
            let r = (color_value >> 8) & 0xF;
            let g = (color_value >> 4) & 0xF;
            let b = color_value & 0xF;
            (r << 20) | (r << 16) | (g << 12) | (g << 8) | (b << 4) | b
        } else {
            color_value
        };

        self.add_token(TokenKind::Number(full_color as f64), lexeme, start_line, start_column);

        Ok(())
    }

    /// 扫描标识符或关键字
    fn scan_identifier(&mut self, first: char, start_line: usize, start_column: usize) {
        let mut lexeme = String::new();
        lexeme.push(first);

        while is_identifier_continue(self.peek()) {
            lexeme.push(self.advance());
        }

        // 检查是否是关键字
        let kind = if let Some(keyword) = get_keyword(&lexeme) {
            keyword
        } else {
            TokenKind::Identifier(lexeme.clone())
        };

        self.add_token(kind, lexeme, start_line, start_column);
    }

    /// 跳过空白字符
    fn skip_whitespace(&mut self) {
        while !self.is_at_end() {
            match self.peek() {
                ' ' | '\r' | '\t' => {
                    self.advance();
                }
                '\n' => {
                    self.advance();
                    self.line += 1;
                    self.column = 1;
                }
                _ => break,
            }
        }
    }

    /// 添加 token
    fn add_token(&mut self, kind: TokenKind, lexeme: String, line: usize, column: usize) {
        self.tokens.push(Token::new(kind, lexeme, line, column));
    }

    /// 前进一个字符
    fn advance(&mut self) -> char {
        let ch = self.source[self.current];
        self.current += 1;
        self.column += 1;
        ch
    }

    /// 查看当前字符
    fn peek(&self) -> char {
        if self.is_at_end() {
            '\0'
        } else {
            self.source[self.current]
        }
    }

    /// 查看下一个字符
    fn peek_next(&self) -> char {
        if self.current + 1 >= self.source.len() {
            '\0'
        } else {
            self.source[self.current + 1]
        }
    }

    /// 是否到达末尾
    fn is_at_end(&self) -> bool {
        self.current >= self.source.len()
    }
}

/// 检查字符是否可以作为标识符开头
fn is_identifier_start(ch: char) -> bool {
    ch.is_alphabetic() || ch == '_' || is_cjk(ch)
}

/// 检查字符是否可以作为标识符的一部分
fn is_identifier_continue(ch: char) -> bool {
    ch.is_alphanumeric() || ch == '_' || is_cjk(ch)
}

/// 检查是否是中日韩字符
fn is_cjk(ch: char) -> bool {
    matches!(ch,
        '\u{4E00}'..='\u{9FFF}' |  // CJK Unified Ideographs
        '\u{3400}'..='\u{4DBF}' |  // CJK Extension A
        '\u{20000}'..='\u{2A6DF}' | // CJK Extension B
        '\u{2A700}'..='\u{2B73F}' | // CJK Extension C
        '\u{2B740}'..='\u{2B81F}'   // CJK Extension D
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_simple_tokens() {
        let source = "{ } ( ) + - * /";
        let lexer = Lexer::new(source);
        let tokens = lexer.tokenize().unwrap();

        assert_eq!(tokens[0].kind, TokenKind::LeftBrace);
        assert_eq!(tokens[1].kind, TokenKind::RightBrace);
        assert_eq!(tokens[2].kind, TokenKind::LeftParen);
        assert_eq!(tokens[3].kind, TokenKind::RightParen);
    }

    #[test]
    fn test_numbers() {
        let source = "123 45.67 0.5";
        let lexer = Lexer::new(source);
        let tokens = lexer.tokenize().unwrap();

        assert_eq!(tokens[0].kind, TokenKind::Number(123.0));
        assert_eq!(tokens[1].kind, TokenKind::Number(45.67));
        assert_eq!(tokens[2].kind, TokenKind::Number(0.5));
    }

    #[test]
    fn test_strings() {
        let source = r#""hello" "世界""#;
        let lexer = Lexer::new(source);
        let tokens = lexer.tokenize().unwrap();

        assert_eq!(tokens[0].kind, TokenKind::String("hello".to_string()));
        assert_eq!(tokens[1].kind, TokenKind::String("世界".to_string()));
    }

    #[test]
    fn test_chinese_keywords() {
        let source = "舞台 角色 如果 否则";
        let lexer = Lexer::new(source);
        let tokens = lexer.tokenize().unwrap();

        assert_eq!(tokens[0].kind, TokenKind::Stage);
        assert_eq!(tokens[1].kind, TokenKind::Sprite);
        assert_eq!(tokens[2].kind, TokenKind::If);
        assert_eq!(tokens[3].kind, TokenKind::Else);
    }

    #[test]
    fn test_identifiers() {
        let source = "变量名 speed 速度";
        let lexer = Lexer::new(source);
        let tokens = lexer.tokenize().unwrap();

        assert!(matches!(tokens[0].kind, TokenKind::Identifier(_)));
        assert!(matches!(tokens[1].kind, TokenKind::Identifier(_)));
        assert!(matches!(tokens[2].kind, TokenKind::Identifier(_)));
    }

    #[test]
    fn test_comments() {
        let source = "舞台 // 这是注释\n角色";
        let lexer = Lexer::new(source);
        let tokens = lexer.tokenize().unwrap();

        assert_eq!(tokens[0].kind, TokenKind::Stage);
        assert_eq!(tokens[1].kind, TokenKind::Sprite);
        assert_eq!(tokens.len(), 3); // 包括 EOF
    }
}
