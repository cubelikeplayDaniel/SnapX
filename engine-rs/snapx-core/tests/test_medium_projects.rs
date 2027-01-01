use snapx_lang::lexer::Lexer;
use snapx_lang::parser::Parser;
use snapx_core::bytecode_compiler::BytecodeCompiler;
use snapx_runtime::Runtime;
use snapx_runtime::stage::Stage;
use snapx_runtime::sprite::Sprite;

#[test]
fn test_project_12_particle_fireworks() {
    let source = r#"
角色 "发射器" {
    当 绿旗被点击 {
        移到 x: 0 y: -100
        重复 (10) 次 {
            移动(10)
        }
    }
}

角色 "粒子" {
    当 绿旗被点击 {
        隐藏
    }
}
"#;
    let lexer = Lexer::new(source);
    let tokens = lexer.tokenize().expect("Lexing failed for project 12");
    let parser = Parser::new(tokens);
    let program = parser.parse().expect("Parsing failed for project 12");

    assert_eq!(program.sprites.len(), 2);
    let mut compiler = BytecodeCompiler::new();
    let compiled = compiler.compile_program(&program);

    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    for sprite_node in &program.sprites {
        runtime.add_sprite(Sprite::new(sprite_node.name.clone()));
    }

    // 启动绿旗
    for compiled_sprite in &compiled.sprites {
        for (event, instrs) in &compiled_sprite.event_handlers {
            if matches!(event, snapx_lang::ast::EventType::WhenFlagClicked) {
                runtime.start_thread(Some(compiled_sprite.name.clone()), instrs.clone());
            }
        }
    }

    // 模拟运行 50 帧
    for _ in 0..50 {
        runtime.update(0.016);
    }
}

#[test]
fn test_project_13_multirole_adventure() {
    let source = r#"
角色 "勇士" {
    当 绿旗被点击 {
        移到 x: -100 y: 0
        重复 (5) 次 {
            移动(20)
        }
    }
}

角色 "史莱姆" {
    当 绿旗被点击 {
        移到 x: 100 y: 0
    }
}

角色 "宝箱" {
    当 绿旗被点击 {
        移到 x: 0 y: 50
    }
}
"#;
    let lexer = Lexer::new(source);
    let tokens = lexer.tokenize().expect("Lexing failed for project 13");
    let parser = Parser::new(tokens);
    let program = parser.parse().expect("Parsing failed for project 13");

    assert_eq!(program.sprites.len(), 3);
    let mut compiler = BytecodeCompiler::new();
    let compiled = compiler.compile_program(&program);

    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    for sprite_node in &program.sprites {
        runtime.add_sprite(Sprite::new(sprite_node.name.clone()));
    }

    // 启动绿旗
    for compiled_sprite in &compiled.sprites {
        for (event, instrs) in &compiled_sprite.event_handlers {
            if matches!(event, snapx_lang::ast::EventType::WhenFlagClicked) {
                runtime.start_thread(Some(compiled_sprite.name.clone()), instrs.clone());
            }
        }
    }

    for _ in 0..50 {
        runtime.update(0.016);
    }
}

#[test]
fn test_project_14_underwater_ecosystem() {
    let source = r#"
角色 "小鱼" {
    当 绿旗被点击 {
        移到 x: -50 y: 0
        重复 (10) 次 {
            移动(5)
        }
    }
}

角色 "海藻" {
    当 绿旗被点击 {
        移到 x: 0 y: -120
    }
}
"#;
    let lexer = Lexer::new(source);
    let tokens = lexer.tokenize().expect("Lexing failed for project 14");
    let parser = Parser::new(tokens);
    let program = parser.parse().expect("Parsing failed for project 14");

    assert_eq!(program.sprites.len(), 2);
    let mut compiler = BytecodeCompiler::new();
    let compiled = compiler.compile_program(&program);

    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    for sprite_node in &program.sprites {
        runtime.add_sprite(Sprite::new(sprite_node.name.clone()));
    }

    for compiled_sprite in &compiled.sprites {
        for (event, instrs) in &compiled_sprite.event_handlers {
            if matches!(event, snapx_lang::ast::EventType::WhenFlagClicked) {
                runtime.start_thread(Some(compiled_sprite.name.clone()), instrs.clone());
            }
        }
    }

    for _ in 0..50 {
        runtime.update(0.016);
    }
}
