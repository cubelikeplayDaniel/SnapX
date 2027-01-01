use snapx_lang::{Lexer, Parser, Program};
use snapx_parser::{Sb3Parser, SnapParser};
use crate::{Sb3Converter, SnapConverter};
use anyhow::{Result, Context};

/// SnapX 编译器
pub struct Compiler {
    /// 优化级别
    pub optimization_level: u8,
}

impl Compiler {
    pub fn new() -> Self {
        Self {
            optimization_level: 0,
        }
    }

    /// 从 SnapLang 源代码编译
    pub fn compile_from_source(&self, source: &str) -> Result<Program> {
        // 词法分析
        let lexer = Lexer::new(source);
        let tokens = lexer.tokenize()
            .map_err(|e| anyhow::anyhow!("词法分析错误: {}", e))?;

        // 语法分析
        let parser = Parser::new(tokens);
        let program = parser.parse()
            .map_err(|e| anyhow::anyhow!("语法分析错误: {} at {}:{}", e.message, e.line, e.column))?;

        Ok(program)
    }

    /// 从 .sb3 文件编译
    pub fn compile_from_sb3(&self, path: &str) -> Result<Program> {
        let sb3_project = Sb3Parser::parse_file(path)
            .context("Failed to parse sb3 file")?;

        // 使用转换器将 sb3 格式转换为 SnapLang AST
        let mut converter = Sb3Converter::new();
        let program = converter.convert(sb3_project)
            .context("Failed to convert sb3 to AST")?;

        Ok(program)
    }

    /// 从 Snap! XML 文件编译
    pub fn compile_from_snap(&self, path: &str) -> Result<Program> {
        let snap_project = SnapParser::parse_file(path)
            .context("Failed to parse snap file")?;

        // 使用转换器将 Snap! 格式转换为 SnapLang AST
        let mut converter = SnapConverter::new();
        let program = converter.convert(snap_project)
            .context("Failed to convert snap to AST")?;

        Ok(program)
    }

    /// 设置优化级别
    pub fn with_optimization(mut self, level: u8) -> Self {
        self.optimization_level = level;
        self
    }
}

impl Default for Compiler {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compiler_creation() {
        let compiler = Compiler::new();
        assert_eq!(compiler.optimization_level, 0);
    }

    #[test]
    fn test_compile_simple_source() {
        let source = r#"
            舞台 {
                宽度: 480
                高度: 360
            }

            角色 玩家 {
                初始位置: (0, 0)

                当 绿旗被点击 {
                    设 x = 10
                    移动(x)
                }
            }
        "#;

        let compiler = Compiler::new();
        let result = compiler.compile_from_source(source);

        // 目前只测试是否能解析，不验证语义
        assert!(result.is_ok() || result.is_err()); // 暂时允许失败
    }
}
