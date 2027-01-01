use std::fs;
use snapx_lang::{Lexer, Parser};
use snapx_core::bytecode_compiler::BytecodeCompiler;
use snapx_runtime::{Runtime, Stage, Sprite, Script, Value as RuntimeValue, bytecode::serialize_instructions};

#[test]
fn test_all_14_fallback_projects_parse_and_compile() {
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| ".".to_string());
    let path = std::path::Path::new(&manifest_dir).join("../snapx-web/fallback_projects.js");
    let js_content = fs::read_to_string(&path)
        .or_else(|_| fs::read_to_string("snapx-web/fallback_projects.js"))
        .expect("Failed to read fallback_projects.js");

    // Extract all JSON project objects using regex or simple parsing
    // In fallback_projects.js, window.FALLBACK_PROJECTS = [ { ... }, ... ];
    // Let's strip "window.FALLBACK_PROJECTS =" and trailing ";"
    let json_start = js_content.find('[').expect("Cannot find start of array");
    let json_end = js_content.rfind(']').expect("Cannot find end of array");
    let json_slice = &js_content[json_start..=json_end];

    let projects: Vec<serde_json::Value> = serde_json::from_str(json_slice)
        .expect("Failed to parse JSON array from fallback_projects.js");

    assert_eq!(projects.len(), 14, "Expected exactly 14 fallback projects");

    for (idx, project) in projects.iter().enumerate() {
        let id = project["id"].as_str().unwrap_or("unknown");
        let name = project["name"].as_str().unwrap_or("unknown");
        let code = project["code"].as_str().expect("Project code missing");

        println!("Verifying Project #{}: [{}] {}", idx + 1, id, name);

        // 1. Lexing
        let lexer = Lexer::new(code);
        let tokens = lexer.tokenize()
            .unwrap_or_else(|e| panic!("Project [{}] Lexer error: {:?}", id, e));

        // 2. Parsing
        let parser = Parser::new(tokens);
        let program = parser.parse()
            .unwrap_or_else(|e| panic!("Project [{}] Syntax error at {}:{}: {}", id, e.line, e.column, e.message));

        // 3. Bytecode Compilation
        let mut compiler = BytecodeCompiler::new();
        let compiled = compiler.compile_program(&program);

        // 4. Runtime instantiation
        let stage = if let Some(stage_node) = &program.stage {
            let mut s = Stage::new(stage_node.width, stage_node.height);
            for (var_name, init_expr) in &stage_node.variables {
                let init_value = match init_expr {
                    snapx_lang::ast::Expression::Number(n) => RuntimeValue::Number(*n),
                    snapx_lang::ast::Expression::String(s) => RuntimeValue::String(s.clone()),
                    snapx_lang::ast::Expression::Boolean(b) => RuntimeValue::Boolean(*b),
                    _ => RuntimeValue::Number(0.0),
                };
                s.variables.insert(var_name.clone(), init_value);
            }
            s
        } else {
            Stage::new(480.0, 360.0)
        };

        let mut runtime = Runtime::new(stage);

        for (sprite_node, compiled_sprite) in program.sprites.iter().zip(compiled.sprites.iter()) {
            let mut sprite = Sprite::new(sprite_node.name.clone());
            sprite.x = sprite_node.initial_x;
            sprite.y = sprite_node.initial_y;
            sprite.direction = sprite_node.initial_direction;
            sprite.size = sprite_node.initial_size;
            sprite.visible = sprite_node.visible;

            for (event, instructions) in &compiled_sprite.event_handlers {
                let bytecode = serialize_instructions(instructions);
                let runtime_event_type = match event {
                    snapx_lang::ast::EventType::WhenFlagClicked =>
                        snapx_runtime::sprite::EventType::WhenFlagClicked,
                    snapx_lang::ast::EventType::WhenKeyPressed(key) =>
                        snapx_runtime::sprite::EventType::WhenKeyPressed(key.clone()),
                    snapx_lang::ast::EventType::WhenClicked =>
                        snapx_runtime::sprite::EventType::WhenClicked,
                    snapx_lang::ast::EventType::WhenBackdropSwitches(name) =>
                        snapx_runtime::sprite::EventType::WhenBackdropSwitches(name.clone()),
                    snapx_lang::ast::EventType::WhenMessageReceived(msg) =>
                        snapx_runtime::sprite::EventType::WhenMessageReceived(msg.clone()),
                    snapx_lang::ast::EventType::WhenCloneStarts =>
                        snapx_runtime::sprite::EventType::WhenCloneStarts,
                };

                let script = Script {
                    id: format!("script_{:?}", event),
                    event_type: runtime_event_type,
                    bytecode,
                };
                sprite.scripts.push(script);
            }

            runtime.sprites.insert(sprite_node.name.clone(), sprite);
        }

        // 5. Trigger Green Flag & Run 10 ticks
        runtime.green_flag_clicked();
        for _ in 0..10 {
            runtime.update(0.016);
        }

        println!(" -> Successfully initialized and stepped Project [{}]!", id);
    }
}
