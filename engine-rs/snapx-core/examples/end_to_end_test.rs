//! 端到端测试：从 Scratch JSON → AST → Bytecode → Runtime 执行

use snapx_core::sb3_converter::Sb3Converter;
use snapx_core::bytecode_compiler::BytecodeCompiler;
use snapx_runtime::{Runtime, Stage, Sprite, Script, Value, bytecode::serialize_instructions};
use snapx_parser::sb3::Sb3Project;
use serde_json::json;

fn main() {
    println!("=== SnapX 端到端测试 ===\n");

    // 1. 创建一个简单的 Scratch 项目 JSON
    let sb3_json = json!({
        "targets": [
            {
                "isStage": true,
                "name": "Stage",
                "variables": {},
                "lists": {},
                "broadcasts": {},
                "blocks": {},
                "comments": {},
                "currentCostume": 0,
                "costumes": [],
                "sounds": [],
                "volume": 100
            },
            {
                "isStage": false,
                "name": "Sprite1",
                "variables": {
                    "var1": ["counter", 0]
                },
                "lists": {},
                "broadcasts": {
                    "msg1": "start"
                },
                "blocks": {
                    "block1": {
                        "opcode": "event_whenflagclicked",
                        "next": "block2",
                        "parent": null,
                        "inputs": {},
                        "fields": {},
                        "topLevel": true,
                        "x": 100,
                        "y": 100
                    },
                    "block2": {
                        "opcode": "data_setvariableto",
                        "next": "block3",
                        "parent": "block1",
                        "inputs": {
                            "VALUE": [1, [10, "0"]]
                        },
                        "fields": {
                            "VARIABLE": ["counter", "var1"]
                        },
                        "topLevel": false
                    },
                    "block3": {
                        "opcode": "control_repeat",
                        "next": null,
                        "parent": "block2",
                        "inputs": {
                            "TIMES": [1, [4, "3"]],
                            "SUBSTACK": [2, "block4"]
                        },
                        "fields": {},
                        "topLevel": false
                    },
                    "block4": {
                        "opcode": "data_changevariableby",
                        "next": "block5",
                        "parent": "block3",
                        "inputs": {
                            "VALUE": [1, [4, "1"]]
                        },
                        "fields": {
                            "VARIABLE": ["counter", "var1"]
                        },
                        "topLevel": false
                    },
                    "block5": {
                        "opcode": "motion_movesteps",
                        "next": null,
                        "parent": "block4",
                        "inputs": {
                            "STEPS": [1, [4, "10"]]
                        },
                        "fields": {},
                        "topLevel": false
                    }
                },
                "comments": {},
                "currentCostume": 0,
                "costumes": [{
                    "name": "costume1",
                    "bitmapResolution": 1,
                    "dataFormat": "svg",
                    "assetId": "test",
                    "md5ext": "test.svg",
                    "rotationCenterX": 48,
                    "rotationCenterY": 50
                }],
                "sounds": [],
                "volume": 100,
                "layerOrder": 1,
                "visible": true,
                "x": 0,
                "y": 0,
                "size": 100,
                "direction": 90,
                "draggable": false,
                "rotationStyle": "all around"
            }
        ],
        "meta": {
            "semver": "3.0.0",
            "vm": "0.2.0",
            "agent": "SnapX Test"
        }
    });

    println!("1️⃣  创建测试项目 JSON");
    println!("   - 1个角色 (Sprite1)");
    println!("   - 1个变量 (counter)");
    println!("   - 绿旗脚本: 设置 counter=0, 重复3次 {{ counter+1, 移动10步 }}\n");

    // 2. 转换为 AST
    println!("2️⃣  转换 JSON → AST...");
    let sb3_project: Sb3Project = serde_json::from_value(sb3_json).expect("Failed to parse JSON");
    let mut converter = Sb3Converter::new();
    let ast_result = converter.convert(sb3_project);
    match &ast_result {
        Ok(program) => {
            println!("   ✓ 转换成功");
            println!("   - Sprites: {}", program.sprites.len());
            if !program.sprites.is_empty() {
                println!("   - 事件处理器: {}", program.sprites[0].event_handlers.len());
                if !program.sprites[0].event_handlers.is_empty() {
                    println!("\n   AST 语句:");
                    for (i, stmt) in program.sprites[0].event_handlers[0].body.iter().enumerate() {
                        println!("     [{}] {:?}", i, stmt);
                    }
                }
            }
        }
        Err(e) => {
            println!("   ✗ 转换失败: {:?}", e);
            return;
        }
    }

    let program = ast_result.unwrap();

    // 3. 编译为 Bytecode
    println!("\n3️⃣  编译 AST → Bytecode...");
    let mut compiler = BytecodeCompiler::new();
    let compiled = compiler.compile_program(&program);

    println!("   ✓ 编译成功");
    println!("   - 角色数: {}", compiled.sprites.len());
    if !compiled.sprites.is_empty() {
        println!("   - 事件数: {}", compiled.sprites[0].event_handlers.len());
        if !compiled.sprites[0].event_handlers.is_empty() {
            let instrs = &compiled.sprites[0].event_handlers[0].1;
            println!("   - 指令数: {}", instrs.len());
            println!("\n   编译的指令:");
            for (i, instr) in instrs.iter().enumerate() {
                println!("     [{}] {:?}", i, instr);
            }
        }
    }

    // 4. 创建 Runtime 并加载
    println!("\n4️⃣  创建 Runtime 并加载...");
    let mut runtime = Runtime::new(Stage::default());

    // 创建 Sprite 并初始化变量
    let mut sprite = Sprite::new("Sprite1".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;

    // 初始化私有变量
    for (var_name, init_expr) in &program.sprites[0].private_variables {
        let init_value = match init_expr {
            snapx_lang::ast::Expression::Number(n) => Value::Number(*n),
            snapx_lang::ast::Expression::String(s) => Value::String(s.clone()),
            snapx_lang::ast::Expression::Boolean(b) => Value::Boolean(*b),
            _ => Value::Number(0.0),
        };
        sprite.variables.insert(var_name.clone(), init_value);
    }

    // 加载事件脚本
    for (event, instructions) in &compiled.sprites[0].event_handlers {
        let bytecode = serialize_instructions(instructions);

        // 转换 AST EventType 到 Runtime EventType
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

    runtime.sprites.insert("Sprite1".to_string(), sprite);
    println!("   ✓ Runtime 初始化完成\n");

    // 5. 执行
    println!("5️⃣  执行程序...");
    println!("   初始状态:");
    println!("     - 位置: ({}, {})", runtime.sprites["Sprite1"].x, runtime.sprites["Sprite1"].y);
    println!("     - counter: {:?}", runtime.stage.variables.get("counter"));

    // 触发绿旗
    runtime.green_flag_clicked();

    // 运行直到完成，添加每步调试
    for step in 0..100 {
        runtime.update(0.016);

        // 每5步打印一次状态
        if step % 5 == 0 {
            let counter_stage = runtime.stage.variables.get("counter");
            let counter_sprite = runtime.sprites.get("Sprite1")
                .and_then(|s| s.variables.get("counter"));
            let x = runtime.sprites.get("Sprite1").map(|s| s.x).unwrap_or(0.0);
            println!("   步骤 {}: x={:.1}, counter(stage)={:?}, counter(sprite)={:?}, 线程={}",
                step, x, counter_stage, counter_sprite, runtime.threads.len());
        }

        if runtime.threads.is_empty() {
            println!("   完成于步骤 {}", step);
            break;
        }
    }

    println!("\n   执行后状态:");
    println!("     - 位置: ({}, {})", runtime.sprites["Sprite1"].x, runtime.sprites["Sprite1"].y);
    println!("     - counter (stage): {:?}", runtime.stage.variables.get("counter"));
    println!("     - counter (sprite): {:?}", runtime.sprites["Sprite1"].variables.get("counter"));
    println!("     - 活跃线程: {}", runtime.threads.len());

    // 验证结果
    let x = runtime.sprites["Sprite1"].x;
    let counter = runtime.sprites["Sprite1"].variables.get("counter")
        .or_else(|| runtime.stage.variables.get("counter"));

    println!("\n6️⃣  验证结果:");
    println!("   预期: counter=3, 位置=(30, 0)");

    let counter_ok = if let Some(snapx_runtime::Value::Number(n)) = counter {
        (*n - 3.0).abs() < 0.1
    } else {
        false
    };

    let position_ok = (x - 30.0).abs() < 0.1;

    println!("   counter: {}", if counter_ok { "✓" } else { "✗" });
    println!("   position: {}", if position_ok { "✓" } else { "✗" });

    if counter_ok && position_ok {
        println!("\n✅ 端到端测试完全成功！");
    } else {
        println!("\n⚠️  测试部分成功，但结果不符合预期");
    }
}
