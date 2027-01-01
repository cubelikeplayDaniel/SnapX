// 测试真实项目的 JSON 解析

use std::fs::File;
use std::io::Read;

#[test]
fn test_parse_real_project_json() {
    let path = "/tmp/project.json";
    if !std::path::Path::new(path).exists() {
        println!("跳过测试：{} 不存在", path);
        return;
    }

    let mut file = File::open(path).expect("无法打开 project.json");
    let mut content = String::new();
    file.read_to_string(&mut content).expect("无法读取文件");

    println!("JSON 长度: {} 字节", content.len());

    // 先尝试解析为通用 JSON
    match serde_json::from_str::<serde_json::Value>(&content) {
        Ok(v) => {
            println!("✓ 通用 JSON 解析成功");
            if let Some(obj) = v.as_object() {
                if let Some(targets) = obj.get("targets") {
                    if let Some(arr) = targets.as_array() {
                        println!("  目标数: {}", arr.len());
                    }
                }
            }
        }
        Err(e) => {
            println!("✗ 通用 JSON 解析失败: {}", e);
            println!("  错误位置: 行 {}, 列 {}", e.line(), e.column());
            panic!("JSON 解析失败");
        }
    }

    // 尝试解析为 Sb3Project
    use snapx_parser::Sb3Project;
    match serde_json::from_str::<Sb3Project>(&content) {
        Ok(project) => {
            println!("✓ Sb3Project 解析成功");
            println!("  目标数: {}", project.targets.len());
        }
        Err(e) => {
            println!("✗ Sb3Project 解析失败: {}", e);
            println!("  错误位置: 行 {}, 列 {}", e.line(), e.column());
            panic!("Sb3Project 解析失败");
        }
    }
}
