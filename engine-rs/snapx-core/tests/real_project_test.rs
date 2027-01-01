// 真实大型 Scratch 项目测试

use snapx_core::Sb3Converter;
use snapx_parser::Sb3Parser;

#[test]
fn test_getting_over_it_project() {
    let path = "fixtures/sample.sb3";
    if !std::path::Path::new(path).exists() {
        println!("跳过测试：{} 不存在", path);
        return;
    }

    println!("开始解析大型项目: {}", path);

    // 解析 SB3 文件
    let parse_result = Sb3Parser::parse_file(path);

    match &parse_result {
        Ok(project) => {
            println!("✓ SB3 解析成功");
            println!("  目标数量: {}", project.targets.len());

            // 统计信息
            let mut total_blocks = 0;
            let mut total_costumes = 0;
            let mut total_sounds = 0;
            let mut total_variables = 0;
            let mut total_lists = 0;

            for (i, target) in project.targets.iter().enumerate() {
                let blocks = target.blocks.len();
                let costumes = target.costumes.len();
                let sounds = target.sounds.len();
                let variables = target.variables.len();
                let lists = target.lists.len();

                total_blocks += blocks;
                total_costumes += costumes;
                total_sounds += sounds;
                total_variables += variables;
                total_lists += lists;

                println!("  目标 {}: {} (stage: {})",
                    i, target.name, target.is_stage);
                println!("    块: {}, 造型: {}, 声音: {}, 变量: {}, 列表: {}",
                    blocks, costumes, sounds, variables, lists);
            }

            println!("\n总计:");
            println!("  块: {}", total_blocks);
            println!("  造型: {}", total_costumes);
            println!("  声音: {}", total_sounds);
            println!("  变量: {}", total_variables);
            println!("  列表: {}", total_lists);
        }
        Err(e) => {
            println!("✗ SB3 解析失败: {:?}", e);
            panic!("解析失败");
        }
    }

    let sb3_project = parse_result.unwrap();

    // 转换为 SnapX AST
    println!("\n开始转换为 SnapX AST...");
    let mut converter = Sb3Converter::new();
    let convert_result = converter.convert(sb3_project);

    match &convert_result {
        Ok(program) => {
            println!("✓ 转换成功");

            if let Some(stage) = &program.stage {
                println!("  舞台:");
                println!("    背景: {}", stage.backdrops.len());
                println!("    声音: {}", stage.sounds.len());
                println!("    变量: {}", stage.variables.len());
                println!("    列表: {}", stage.lists.len());
                println!("    事件处理器: {}", stage.event_handlers.len());
            }

            println!("  角色数量: {}", program.sprites.len());

            for (i, sprite) in program.sprites.iter().enumerate().take(5) {
                println!("  角色 {}: {}", i, sprite.name);
                println!("    造型: {}", sprite.costumes.len());
                println!("    声音: {}", sprite.sounds.len());
                println!("    变量: {}", sprite.private_variables.len());
                println!("    列表: {}", sprite.private_lists.len());
                println!("    事件处理器: {}", sprite.event_handlers.len());
            }

            if program.sprites.len() > 5 {
                println!("  ... 还有 {} 个角色", program.sprites.len() - 5);
            }
        }
        Err(e) => {
            println!("✗ 转换失败: {:?}", e);
            panic!("转换失败");
        }
    }

    assert!(convert_result.is_ok(), "转换应该成功");
}
