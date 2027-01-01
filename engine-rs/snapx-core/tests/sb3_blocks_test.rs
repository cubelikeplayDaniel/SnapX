// 测试带有变量和块的 Scratch 3.0 项目转换

use snapx_core::Sb3Converter;

#[test]
fn test_sb3_with_blocks_and_vars() {
    let json = r#"{
  "targets": [
    {
      "isStage": true,
      "name": "Stage",
      "variables": {
        "var1": ["score", 0]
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
          "shadow": false,
          "topLevel": true,
          "x": 100,
          "y": 100
        },
        "block2": {
          "opcode": "data_setvariableto",
          "next": null,
          "parent": "block1",
          "inputs": {
            "VALUE": [1, [10, "100"]]
          },
          "fields": {
            "VARIABLE": ["score", "var1"]
          },
          "shadow": false,
          "topLevel": false
        }
      },
      "comments": {},
      "currentCostume": 0,
      "costumes": [],
      "sounds": [],
      "volume": 100,
      "layerOrder": 0,
      "tempo": 60,
      "videoTransparency": 50,
      "videoState": "on",
      "textToSpeechLanguage": null
    }
  ],
  "monitors": [],
  "extensions": [],
  "meta": {
    "semver": "3.0.0",
    "vm": "0.2.0",
    "agent": "Test"
  }
}"#;

    let sb3_project: serde_json::Result<snapx_parser::Sb3Project> = serde_json::from_str(json);

    if let Err(e) = &sb3_project {
        println!("JSON 解析错误: {}", e);
        panic!("JSON 解析失败");
    }

    let sb3_project = sb3_project.unwrap();
    println!("Stage blocks: {}", sb3_project.targets[0].blocks.len());

    let mut converter = Sb3Converter::new();
    let result = converter.convert(sb3_project);

    match &result {
        Ok(program) => {
            println!("转换成功!");
            if let Some(stage) = &program.stage {
                println!("Stage 变量数: {}", stage.variables.len());
                println!("Stage 事件处理器数: {}", stage.event_handlers.len());
            }
        }
        Err(e) => {
            println!("转换失败: {:?}", e);
            panic!("转换失败");
        }
    }

    assert!(result.is_ok());
}
