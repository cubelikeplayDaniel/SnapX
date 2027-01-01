// 直接从文件测试大型项目的反序列化

use snapx_core::Sb3Converter;
use std::fs;

#[test]
fn test_large_project_from_file() {
    let test_path = "/tmp/large_test.json";
    if !std::path::Path::new(test_path).exists() {
        println!("跳过测试：{} 不存在", test_path);
        return;
    }
    // 读取提取的 JSON 文件
    let json = fs::read_to_string(test_path)
        .expect("无法读取 /tmp/large_test.json");

    println!("JSON 长度: {} 字节", json.len());

    // 尝试反序列化
    let sb3_project: serde_json::Result<snapx_parser::Sb3Project> = serde_json::from_str(&json);

    match &sb3_project {
        Ok(project) => {
            println!("反序列化成功!");
            println!("目标数: {}", project.targets.len());
            for (i, target) in project.targets.iter().enumerate() {
                println!("  目标 {}: {} (stage: {}, blocks: {})",
                    i, target.name, target.is_stage, target.blocks.len());
            }
        }
        Err(e) => {
            println!("反序列化失败: {}", e);
            panic!("反序列化失败");
        }
    }

    // 转换
    let mut converter = Sb3Converter::new();
    let result = converter.convert(sb3_project.unwrap());

    match &result {
        Ok(program) => {
            println!("\n转换成功!");
            if let Some(stage) = &program.stage {
                println!("  Stage: 变量={}, 列表={}, 事件={}",
                    stage.variables.len(), stage.lists.len(), stage.event_handlers.len());
            }
            println!("  Sprites: {}", program.sprites.len());
            for sprite in &program.sprites {
                println!("    - {}: 事件={}, 变量={}",
                    sprite.name, sprite.event_handlers.len(), sprite.private_variables.len());
            }
        }
        Err(e) => {
            println!("\n转换失败: {:?}", e);
            panic!("转换失败");
        }
    }

    assert!(result.is_ok());
}
