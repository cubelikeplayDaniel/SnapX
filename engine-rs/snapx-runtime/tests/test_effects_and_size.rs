use snapx_lang::{Lexer, Parser};
use snapx_core::bytecode_compiler::BytecodeCompiler;
use snapx_runtime::{Runtime, Stage, Sprite, Script, sprite::EventType, bytecode::serialize_instructions};

#[test]
fn test_looks_and_effects_execution() {
    let source = r#"
角色 角色1 {
    当绿旗被点击 {
        思考("看我变大变小变颜色...")
        改变大小(-10)
        变大
        变小
        改变特效("颜色", 25)
        设置特效("虚像", 50)
    }
}
"#;

    println!("=== 1. Parsing ===");
    let lexer = Lexer::new(source);
    let tokens = lexer.tokenize().expect("Lexing failed");
    let parser = Parser::new(tokens);
    let program = parser.parse().expect("Parsing failed");

    println!("=== 2. Compiling ===");
    let mut compiler = BytecodeCompiler::new();
    let compiled = compiler.compile_program(&program);
    let sprite_compiled = &compiled.sprites[0];

    println!("=== 3. Executing in Runtime ===");
    let stage = Stage::new(480.0, 360.0);
    let mut runtime = Runtime::new(stage);
    let mut sprite = Sprite::new("角色1".to_string());
    sprite.size = 100.0;

    for (_event, instrs) in &sprite_compiled.event_handlers {
        let bytecode = serialize_instructions(instrs);
        let script = Script {
            id: "script_0".to_string(),
            event_type: EventType::WhenFlagClicked,
            bytecode,
        };
        sprite.scripts.push(script);
    }
    runtime.add_sprite(sprite);

    // Trigger green flag
    runtime.green_flag_clicked();
    assert_eq!(runtime.threads.len(), 1, "Thread should be created on green flag");

    // Step until finished
    let mut steps = 0;
    while !runtime.threads.is_empty() && steps < 100 {
        runtime.update(0.016);
        steps += 1;
    }

    println!("Executed in {} steps", steps);
    let sprite = runtime.sprites.get("角色1").expect("Sprite should exist");
    println!("Final sprite state:");
    println!("  thought_bubble: {:?}", sprite.thought_bubble);
    println!("  size: {:?}", sprite.size);
    println!("  effects.color: {:?}", sprite.effects.color);
    println!("  effects.ghost: {:?}", sprite.effects.ghost);

    assert_eq!(sprite.thought_bubble, Some("看我变大变小变颜色...".to_string()));
    // Initial 100 - 10 (改变大小) + 10 (变大) - 10 (变小) = 90
    assert_eq!(sprite.size, 90.0, "Sprite size should be 90");
    assert_eq!(sprite.effects.color, 25.0, "Color effect should be 25");
    assert_eq!(sprite.effects.ghost, 50.0, "Ghost effect should be 50");
    println!("=== ALL ASSERTIONS PASSED SUCCESSFULLY! ===");
}
