//! 可视化演示：显示 Sprite 的移动轨迹

use snapx_core::sb3_converter::Sb3Converter;
use snapx_core::bytecode_compiler::BytecodeCompiler;
use snapx_runtime::{Runtime, Stage, Sprite, Script, Value, bytecode::serialize_instructions};
use snapx_parser::sb3::Sb3Project;
use serde_json::json;

fn main() {
    println!("=== SnapX 可视化演示 ===\n");

    // 创建一个更有趣的测试：画正方形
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
                    "var1": ["side", 4]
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
                        "opcode": "control_repeat",
                        "next": null,
                        "parent": "block1",
                        "inputs": {
                            "TIMES": [1, [4, "4"]],
                            "SUBSTACK": [2, "block3"]
                        },
                        "fields": {},
                        "topLevel": false
                    },
                    "block3": {
                        "opcode": "motion_movesteps",
                        "next": "block4",
                        "parent": "block2",
                        "inputs": {
                            "STEPS": [1, [4, "50"]]
                        },
                        "fields": {},
                        "topLevel": false
                    },
                    "block4": {
                        "opcode": "motion_turnright",
                        "next": null,
                        "parent": "block3",
                        "inputs": {
                            "DEGREES": [1, [4, "90"]]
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

    // 转换和编译
    let sb3_project: Sb3Project = serde_json::from_value(sb3_json).expect("解析 JSON 失败");
    let mut converter = Sb3Converter::new();
    let program = converter.convert(sb3_project).expect("转换失败");
    let mut compiler = BytecodeCompiler::new();
    let compiled = compiler.compile_program(&program);

    // 创建 Runtime
    let mut runtime = Runtime::new(Stage::default());
    let mut sprite = Sprite::new("Sprite1".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;

    // 初始化变量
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
            id: format!("script_{:?}", event),
            event_type: runtime_event_type,
            bytecode,
        };
        sprite.scripts.push(script);
    }

    runtime.sprites.insert("Sprite1".to_string(), sprite);

    println!("程序：重复4次 {{ 移动50步，右转90度 }}");
    println!("绘制正方形的轨迹：\n");

    // 触发绿旗
    runtime.green_flag_clicked();

    // 记录轨迹
    let mut positions = vec![(0.0, 0.0)];

    for _step in 0..100 {
        runtime.update(0.016);

        if let Some(sprite) = runtime.sprites.get("Sprite1") {
            positions.push((sprite.x, sprite.y));
        }

        if runtime.threads.is_empty() {
            break;
        }
    }

    // 显示轨迹
    println!("角色移动轨迹：");
    for (i, (x, y)) in positions.iter().enumerate() {
        if i % 10 == 0 || i == positions.len() - 1 {
            println!("  步骤 {}: ({:.1}, {:.1})", i, x, y);
        }
    }

    // ASCII 艺术图
    println!("\n简化的轨迹图 (不按比例)：");
    draw_path(&positions);

    if let Some(sprite) = runtime.sprites.get("Sprite1") {
        println!("\n最终状态：");
        println!("  位置: ({:.1}, {:.1})", sprite.x, sprite.y);
        println!("  方向: {:.1}°", sprite.direction);
    }
}

fn draw_path(positions: &[(f64, f64)]) {
    // 找到边界
    let min_x = positions.iter().map(|(x, _)| *x).fold(f64::INFINITY, f64::min);
    let max_x = positions.iter().map(|(x, _)| *x).fold(f64::NEG_INFINITY, f64::max);
    let min_y = positions.iter().map(|(_, y)| *y).fold(f64::INFINITY, f64::min);
    let max_y = positions.iter().map(|(_, y)| *y).fold(f64::NEG_INFINITY, f64::max);

    let width = 60;
    let height = 30;

    let mut grid = vec![vec![' '; width]; height];

    // 映射坐标到网格
    for (x, y) in positions {
        let grid_x = if max_x > min_x {
            ((x - min_x) / (max_x - min_x) * (width - 1) as f64) as usize
        } else {
            width / 2
        };
        let grid_y = if max_y > min_y {
            ((y - min_y) / (max_y - min_y) * (height - 1) as f64) as usize
        } else {
            height / 2
        };

        if grid_y < height && grid_x < width {
            grid[height - 1 - grid_y][grid_x] = '*';
        }
    }

    // 标记起点
    if let Some((x, y)) = positions.first() {
        let grid_x = ((x - min_x) / (max_x - min_x) * (width - 1) as f64) as usize;
        let grid_y = ((y - min_y) / (max_y - min_y) * (height - 1) as f64) as usize;
        if grid_y < height && grid_x < width {
            grid[height - 1 - grid_y][grid_x] = 'S';
        }
    }

    // 打印网格
    for row in &grid {
        println!("  {}", row.iter().collect::<String>());
    }
}
