// 简单的 Scratch 3.0 项目转换测试

use snapx_core::Sb3Converter;

#[test]
fn test_simple_sb3_conversion() {
    let json = r#"{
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

    match &sb3_project {
        Ok(_) => println!("JSON 解析成功"),
        Err(e) => {
            println!("JSON 解析失败: {}", e);
            panic!("解析失败");
        }
    }

    let sb3_project = sb3_project.unwrap();
    let mut converter = Sb3Converter::new();
    let result = converter.convert(sb3_project);

    assert!(result.is_ok(), "转换失败: {:?}", result.err());
}
