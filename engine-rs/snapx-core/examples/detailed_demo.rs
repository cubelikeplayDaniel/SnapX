//! 详细的执行追踪演示

use snapx_core::sb3_converter::Sb3Converter;
use snapx_core::bytecode_compiler::BytecodeCompiler;
use snapx_runtime::{Runtime, Stage, Sprite, Script, bytecode::serialize_instructions};
use snapx_parser::sb3::Sb3Project;
use serde_json::json;

fn main() {
    println!("╔═══════════════════════════════════════════════════════════════╗");
    println!("║               SnapX 详细执行演示                              ║");
    println!("╚═══════════════════════════════════════════════════════════════╝\n");

    // 创建一个简单但清晰的程序：移动3次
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
                "name": "Sprite",
                "variables": {
                    "counter": ["计数器", 0]
                },
                "lists": {},
                "broadcasts": {},
                "blocks": {
                    "block1": {
                        "opcode": "event_whenflagclicked",
                        "next": "block2",
                        "parent": null,
                        "inputs": {},
                        "fields": {},
                        "topLevel": true
                    },
                    "block2": {
                        "opcode": "data_setvariableto",
                        "next": "block3",
                        "parent": "block1",
                        "inputs": {
                            "VALUE": [1, [10, "0"]]
                        },
                        "fields": {
                            "VARIABLE": ["计数器", "counter"]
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
                            "VARIABLE": ["计数器", "counter"]
                        },
                        "topLevel": false
                    },
                    "block5": {
                        "opcode": "motion_movesteps",
                        "next": null,
                        "parent": "block4",
                        "inputs": {
                            "STEPS": [1, [4, "30"]]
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
            "agent": "SnapX"
        }
    });

    println!("📝 Scratch 程序:");
    println!("   当绿旗被点击");
    println!("   将 [计数器] 设为 0");
    println!("   重复 3 次");
    println!("     将 [计数器] 增加 1");
    println!("     移动 30 步\n");

    // 转换和编译
    let sb3_project: Sb3Project = serde_json::from_value(sb3_json).expect("解析失败");
    let mut converter = Sb3Converter::new();
    let program = converter.convert(sb3_project).expect("转换失败");
    let mut compiler = BytecodeCompiler::new();
    let compiled = compiler.compile_program(&program);

    println!("✅ 转换和编译完成\n");

    // 创建 Runtime
    let mut runtime = Runtime::new(Stage::default());
    let mut sprite = Sprite::new("Sprite".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;

    // 初始化变量
    use snapx_runtime::Value;
    for (var_name, init_expr) in &program.sprites[0].private_variables {
        let init_value = match init_expr {
            snapx_lang::ast::Expression::Number(n) => Value::Number(*n),
            snapx_lang::ast::Expression::String(s) => Value::String(s.clone()),
            snapx_lang::ast::Expression::Boolean(b) => Value::Boolean(*b),
            _ => Value::Number(0.0),
        };
        sprite.variables.insert(var_name.clone(), init_value);
    }

    // 加载脚本
    for (event, instructions) in &compiled.sprites[0].event_handlers {
        let bytecode = serialize_instructions(instructions);
        let runtime_event_type = match event {
            snapx_lang::ast::EventType::WhenFlagClicked =>
                snapx_runtime::sprite::EventType::WhenFlagClicked,
            _ => continue,
        };
        let script = Script {
            id: "main".to_string(),
            event_type: runtime_event_type,
            bytecode,
        };
        sprite.scripts.push(script);
    }

    runtime.sprites.insert("Sprite".to_string(), sprite);

    println!("▶️  开始执行...\n");
    println!("┌────────┬─────────┬─────────┬──────────┐");
    println!("│  步骤  │  计数器 │  X 坐标 │  Y 坐标  │");
    println!("├────────┼─────────┼─────────┼──────────┤");

    // 打印初始状态
    if let Some(sprite) = runtime.sprites.get("Sprite") {
        let counter = sprite.variables.get("计数器")
            .and_then(|v| if let Value::Number(n) = v { Some(*n as i32) } else { None })
            .unwrap_or(0);
        println!("│ 初始   │   {:>5} │  {:>6.1} │  {:>6.1} │", counter, sprite.x, sprite.y);
    }

    // 触发绿旗
    runtime.green_flag_clicked();

    // 逐帧执行
    let mut frame = 0;
    let mut last_x = 0.0;
    let mut last_counter = 0;

    for _ in 0..100 {
        runtime.update(0.016);
        frame += 1;

        // 检查状态变化
        if let Some(sprite) = runtime.sprites.get("Sprite") {
            let counter = sprite.variables.get("计数器")
                .and_then(|v| if let Value::Number(n) = v { Some(*n as i32) } else { None })
                .unwrap_or(0);

            if (sprite.x - last_x).abs() > 0.1 || counter != last_counter {
                println!("│ 第{:<2}帧 │   {:>5} │  {:>6.1} │  {:>6.1} │",
                    frame, counter, sprite.x, sprite.y);
                last_x = sprite.x;
                last_counter = counter;
            }
        }

        if runtime.threads.is_empty() {
            break;
        }
    }

    println!("└────────┴─────────┴─────────┴──────────┘\n");

    // 最终状态
    if let Some(sprite) = runtime.sprites.get("Sprite") {
        let counter = sprite.variables.get("计数器")
            .and_then(|v| if let Value::Number(n) = v { Some(*n as i32) } else { None })
            .unwrap_or(0);

        println!("✅ 执行完成!\n");
        println!("📊 最终状态:");
        println!("   • 计数器: {}", counter);
        println!("   • 位置: ({:.1}, {:.1})", sprite.x, sprite.y);
        println!("   • 方向: {:.0}°", sprite.direction);

        println!("\n💡 验证:");
        if counter == 3 && (sprite.x - 90.0).abs() < 0.1 {
            println!("   ✓ 计数器正确增加了 3 次");
            println!("   ✓ 角色移动了 90 步 (30 × 3)");
            println!("   ✓ 循环执行正确!");
        } else {
            println!("   ✗ 结果不符合预期");
        }
    }

    println!("\n🎨 可视化轨迹:");
    println!("   起点 ──────────────────────> 终点");
    println!("   (0,0)  (30,0)  (60,0)  (90,0)");
    println!("     •      •       •       •");
}
