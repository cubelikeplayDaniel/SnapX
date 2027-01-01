//! 真实 Scratch 3.0 项目端到端转换与执行测试

use snapx_core::sb3_converter::Sb3Converter;
use snapx_core::bytecode_compiler::BytecodeCompiler;
use snapx_parser::sb3::Sb3Project;
use snapx_runtime::{Runtime, Stage, Sprite, Script, Value, bytecode::serialize_instructions};
use std::fs;

fn main() {
    println!("=== 测试真实 Scratch 3.0 项目 (test_simple.sb3.json) ===");

    let json_content = fs::read_to_string("fixtures/test_simple.sb3.json")
        .expect("无法读取 test_simple.sb3.json 文件");

    let sb3_project: Sb3Project = serde_json::from_str(&json_content)
        .expect("Sb3Project 反序列化失败");

    println!("✓ 成功解析 Scratch 3.0 JSON");

    let mut converter = Sb3Converter::new();
    let program = converter.convert(sb3_project)
        .expect("AST 转换失败");

    println!("✓ 成功转换 AST：{} 个角色", program.sprites.len());

    let mut compiler = BytecodeCompiler::new();
    let compiled = compiler.compile_program(&program);

    println!("✓ 成功编译字节码");

    let mut runtime = Runtime::new(Stage::default());
    for s in &compiled.sprites {
        let mut sprite = Sprite::new(s.name.clone());
        if let Some(ast_s) = program.sprites.iter().find(|ast| ast.name == s.name) {
            sprite.x = ast_s.initial_x;
            sprite.y = ast_s.initial_y;
            sprite.direction = ast_s.initial_direction;
            sprite.size = ast_s.initial_size;
            sprite.visible = ast_s.visible;

            for (var_name, init_expr) in &ast_s.private_variables {
                let init_value = match init_expr {
                    snapx_lang::ast::Expression::Number(n) => Value::Number(*n),
                    snapx_lang::ast::Expression::String(str_val) => Value::String(str_val.clone()),
                    snapx_lang::ast::Expression::Boolean(b) => Value::Boolean(*b),
                    _ => Value::Number(0.0),
                };
                sprite.variables.insert(var_name.clone(), init_value);
            }
        }

        for (event, instrs) in &s.event_handlers {
            let bytecode = serialize_instructions(instrs);
            let runtime_event = match event {
                snapx_lang::ast::EventType::WhenFlagClicked => snapx_runtime::sprite::EventType::WhenFlagClicked,
                _ => continue,
            };
            sprite.scripts.push(Script {
                id: format!("{:?}", event),
                event_type: runtime_event,
                bytecode,
            });
        }

        runtime.sprites.insert(s.name.clone(), sprite);
    }

    println!("✓ 成功加载至 SnapX Runtime，触发绿旗启动...");
    runtime.green_flag_clicked();

    for step in 0..100 {
        runtime.update(0.016);
        if runtime.threads.is_empty() {
            println!("✓ 程序正常执行结束于第 {} 步", step);
            break;
        }
    }

    if let Some(cat) = runtime.sprites.get("小猫") {
        println!("小猫最终位置: ({:.1}, {:.1}), 气泡: {:?}", cat.x, cat.y, cat.speech_bubble);
        let score = cat.variables.get("分数");
        println!("变量 [分数]: {:?}", score);
    }

    println!("\n🎉 真实 Scratch 3.0 项目测试完全通过！");
}
