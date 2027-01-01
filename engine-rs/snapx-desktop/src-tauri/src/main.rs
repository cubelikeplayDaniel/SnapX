// SnapX Studio Native Desktop Application Shell
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use snapx_core::DiagnosticEngine;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct NativeDiagnosticResponse {
    pub valid: bool,
    pub can_export_sb3: bool,
    pub error_count: usize,
    pub warning_count: usize,
    pub diagnostics: Vec<snapx_core::Diagnostic>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ProjectFileResult {
    pub success: bool,
    pub title: String,
    pub code: String,
    pub message: String,
}

/// Tauri Command: 原生代码诊断与严格兼容性检查 (150ms 实时错误红点/警告及严格禁止转换)
pub fn check_dsl_diagnostics(source_code: &str) -> NativeDiagnosticResponse {
    let items = DiagnosticEngine::analyze(source_code);
    let mut err_count = 0;
    let mut warn_count = 0;
    let mut can_export = true;

    for item in &items {
        match item.severity {
            snapx_core::DiagnosticSeverity::Error => {
                err_count += 1;
                can_export = false;
            }
            snapx_core::DiagnosticSeverity::Warning => {
                warn_count += 1;
                if !item.can_convert_to_sb3 {
                    can_export = false;
                }
            }
            _ => {}
        }
    }

    NativeDiagnosticResponse {
        valid: err_count == 0,
        can_export_sb3: can_export && err_count == 0,
        error_count: err_count,
        warning_count: warn_count,
        diagnostics: items,
    }
}

/// Tauri Command: 本地 .snapx / .sb3 工程读取解析
pub fn load_local_project(file_path: &str) -> ProjectFileResult {
    match std::fs::read_to_string(file_path) {
        Ok(content) => ProjectFileResult {
            success: true,
            title: "SnapX Local Project".to_string(),
            code: content,
            message: "文件加载成功".to_string(),
        },
        Err(e) => ProjectFileResult {
            success: false,
            title: String::new(),
            code: String::new(),
            message: format!("打开本地文件失败: {}", e),
        },
    }
}

/// Tauri Command: 本地 .snapx 保存
pub fn save_local_project(file_path: &str, content: &str) -> Result<bool, String> {
    std::fs::write(file_path, content).map_err(|e| format!("保存失败: {}", e))?;
    Ok(true)
}

fn main() {
    println!("SnapX Studio Desktop Native Runtime Initialized.");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_native_diagnostics() {
        let code = "舞台 {\n    宽度: 480\n    高度: 360\n}\n\n角色 小猫 {\n    当 绿旗被点击 {\n        移动(10)\n    }\n}\n";
        let res = check_dsl_diagnostics(code);
        assert!(res.valid);
        assert_eq!(res.error_count, 0);
    }

    #[test]
    fn test_native_diagnostics_with_incompatible_warning() {
        let code = "舞台 {\n    宽度: 480\n    高度: 360\n}\n\n角色 小猫 {\n    当 绿旗被点击 {\n        绘制多边形(5, 50)\n    }\n}\n";
        let res = check_dsl_diagnostics(code);
        assert!(res.valid); // 语法有效
        assert_eq!(res.warning_count, 1);
        assert!(!res.can_export_sb3); // 严格禁止模糊转换为 .sb3
    }
}
