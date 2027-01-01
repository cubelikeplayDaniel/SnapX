use snapx_lang::{Program, Statement, Expression, EventHandler};
use serde::{Serialize, Deserialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum DiagnosticSeverity {
    Error,
    Warning,
    Info,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Diagnostic {
    pub line: usize,
    pub column: usize,
    pub end_line: usize,
    pub end_column: usize,
    pub severity: DiagnosticSeverity,
    pub code: String,
    pub message: String,
    pub can_convert_to_sb3: bool,
}

pub struct DiagnosticEngine;

impl DiagnosticEngine {
    /// 分析 DSL 代码并提取错误与警告（包括非官方块警告）
    pub fn analyze(source_code: &str) -> Vec<Diagnostic> {
        let mut diagnostics = Vec::new();

        // 1. 词法分析
        let lexer = snapx_lang::Lexer::new(source_code);
        let tokens = match lexer.tokenize() {
            Ok(toks) => toks,
            Err(e) => {
                diagnostics.push(Diagnostic {
                    line: 1,
                    column: 1,
                    end_line: 1,
                    end_column: 10,
                    severity: DiagnosticSeverity::Error,
                    code: "E001".to_string(),
                    message: format!("词法错误: {}", e),
                    can_convert_to_sb3: false,
                });
                return diagnostics;
            }
        };

        // 2. 语法分析
        let parser = snapx_lang::Parser::new(tokens);
        let program = match parser.parse() {
            Ok(p) => p,
            Err(e) => {
                diagnostics.push(Diagnostic {
                    line: e.line,
                    column: e.column,
                    end_line: e.line,
                    end_column: e.column + 5,
                    severity: DiagnosticSeverity::Error,
                    code: "E002".to_string(),
                    message: format!("语法错误: {}", e.message),
                    can_convert_to_sb3: false,
                });
                return diagnostics;
            }
        };

        // 3. 语义与 Scratch 兼容性静态检查（检测特有扩展/非官方块）
        Self::check_compatibility(&program, &mut diagnostics);

        diagnostics
    }

    fn check_compatibility(program: &Program, diagnostics: &mut Vec<Diagnostic>) {
        if let Some(stage) = &program.stage {
            for handler in &stage.event_handlers {
                Self::check_handler_compatibility(handler, diagnostics);
            }
        }

        for sprite in &program.sprites {
            for handler in &sprite.event_handlers {
                Self::check_handler_compatibility(handler, diagnostics);
            }
        }
    }

    fn check_handler_compatibility(handler: &EventHandler, diagnostics: &mut Vec<Diagnostic>) {
        for stmt in &handler.body {
            Self::check_stmt_compatibility(stmt, diagnostics);
        }
    }

    fn check_stmt_compatibility(stmt: &Statement, diagnostics: &mut Vec<Diagnostic>) {
        match stmt {
            Statement::Expression(expr) => {
                Self::check_expr_compatibility(expr, diagnostics);
            }
            Statement::If { condition, then_body, else_body } => {
                Self::check_expr_compatibility(condition, diagnostics);
                for s in then_body {
                    Self::check_stmt_compatibility(s, diagnostics);
                }
                if let Some(else_stmts) = else_body {
                    for s in else_stmts {
                        Self::check_stmt_compatibility(s, diagnostics);
                    }
                }
            }
            Statement::Repeat { times, body } => {
                Self::check_expr_compatibility(times, diagnostics);
                for s in body {
                    Self::check_stmt_compatibility(s, diagnostics);
                }
            }
            Statement::RepeatUntil { condition, body } => {
                Self::check_expr_compatibility(condition, diagnostics);
                for s in body {
                    Self::check_stmt_compatibility(s, diagnostics);
                }
            }
            Statement::Forever { body } => {
                for s in body {
                    Self::check_stmt_compatibility(s, diagnostics);
                }
            }
            _ => {}
        }
    }

    fn check_expr_compatibility(expr: &Expression, diagnostics: &mut Vec<Diagnostic>) {
        match expr {
            Expression::Call { name, args } => {
                // 检查是否为 SnapX 专有高级指令 / 非官方扩展块
                if name == "绘制多边形" || name == "设置多边形边数" || name == "ai_vision" || name == "physics_apply" {
                    diagnostics.push(Diagnostic {
                        line: 1, // 粗粒度定位
                        column: 1,
                        end_line: 1,
                        end_column: 10,
                        severity: DiagnosticSeverity::Warning,
                        code: "W001".to_string(),
                        message: format!("检测到 SnapX 特有指令 '{}'，该积木与 Scratch 3.0 官方规范不兼容（禁止转换为 .sb3，请保留为 .snapx）", name),
                        can_convert_to_sb3: false,
                    });
                }
                for arg in args {
                    Self::check_expr_compatibility(arg, diagnostics);
                }
            }
            Expression::Binary { left, right, .. } => {
                Self::check_expr_compatibility(left, diagnostics);
                Self::check_expr_compatibility(right, diagnostics);
            }
            Expression::Unary { operand, .. } => {
                Self::check_expr_compatibility(operand, diagnostics);
            }
            _ => {}
        }
    }
}
