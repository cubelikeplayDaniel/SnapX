//! 简单变量测试

use snapx_core::sb3_converter::Sb3Converter;
use snapx_parser::sb3::Sb3Project;
use serde_json::json;

fn main() {
    println!("=== 变量块转换测试 ===\n");

    // 创建只有变量操作的简单项目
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
                            "VALUE": [1, [10, "5"]]
                        },
                        "fields": {
                            "VARIABLE": ["counter", "var1"]
                        },
                        "topLevel": false
                    },
                    "block3": {
                        "opcode": "data_changevariableby",
                        "next": null,
                        "parent": "block2",
                        "inputs": {
                            "VALUE": [1, [4, "10"]]
                        },
                        "fields": {
                            "VARIABLE": ["counter", "var1"]
                        },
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

    let sb3_project: Sb3Project = serde_json::from_value(sb3_json).expect("Failed to parse JSON");
    let mut converter = Sb3Converter::new();
    let ast_result = converter.convert(sb3_project);

    match ast_result {
        Ok(program) => {
            println!("✓ 转换成功\n");
            if !program.sprites.is_empty() {
                let sprite = &program.sprites[0];
                println!("角色: {}", sprite.name);
                println!("事件处理器数: {}", sprite.event_handlers.len());

                if !sprite.event_handlers.is_empty() {
                    let handler = &sprite.event_handlers[0];
                    println!("\n事件类型: {:?}", handler.event);
                    println!("语句数: {}", handler.body.len());
                    println!("\n语句:");
                    for (i, stmt) in handler.body.iter().enumerate() {
                        println!("  [{}] {:?}", i, stmt);
                    }
                }
            }
        }
        Err(e) => {
            println!("✗ 转换失败: {:?}", e);
        }
    }
}
