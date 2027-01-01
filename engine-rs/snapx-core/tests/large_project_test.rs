// 大型 Scratch 3.0 项目测试 - 模拟一个完整的游戏项目

use snapx_core::Sb3Converter;
use std::fs;

#[test]
fn test_large_sb3_project_conversion() {
    // 创建一个模拟的大型 sb3 项目
    let json_content = create_large_test_project();

    // 写入临时文件（使用安全跨平台的 temp_dir）
    let temp_path = std::env::temp_dir().join("test_large_project.json");
    fs::write(&temp_path, json_content).unwrap();

    // 解析项目
    let sb3_project = serde_json::from_str(&fs::read_to_string(&temp_path).unwrap()).unwrap();

    // 转换为 AST
    let mut converter = Sb3Converter::new();
    let result = converter.convert(sb3_project);

    assert!(result.is_ok(), "Failed to convert large project");

    let program = result.unwrap();

    // 验证转换结果
    assert!(program.stage.is_some());
    assert!(program.sprites.len() > 0);

    // 清理
    let _ = fs::remove_file(&temp_path);
}

fn create_large_test_project() -> String {
    r#"{
  "targets": [
    {
      "isStage": true,
      "name": "Stage",
      "variables": {
        "score": ["分数", 0],
        "level": ["关卡", 1],
        "highScore": ["最高分", 0],
        "gameState": ["游戏状态", "menu"]
      },
      "lists": {
        "enemies": ["敌人列表", []],
        "powerups": ["道具列表", []]
      },
      "broadcasts": {
        "gameStart": "游戏开始",
        "gameOver": "游戏结束",
        "levelUp": "升级",
        "enemySpawn": "生成敌人"
      },
      "blocks": {
        "init_game": {
          "opcode": "event_whenflagclicked",
          "next": "set_score",
          "parent": null,
          "inputs": {},
          "fields": {},
          "shadow": false,
          "topLevel": true,
          "x": 100,
          "y": 100
        },
        "set_score": {
          "opcode": "data_setvariableto",
          "next": "set_level",
          "parent": "init_game",
          "inputs": {
            "VALUE": [1, [10, "0"]]
          },
          "fields": {
            "VARIABLE": ["score", "score"]
          },
          "shadow": false,
          "topLevel": false
        },
        "set_level": {
          "opcode": "data_setvariableto",
          "next": "broadcast_start",
          "parent": "set_score",
          "inputs": {
            "VALUE": [1, [10, "1"]]
          },
          "fields": {
            "VARIABLE": ["level", "level"]
          },
          "shadow": false,
          "topLevel": false
        },
        "broadcast_start": {
          "opcode": "event_broadcast",
          "next": null,
          "parent": "set_level",
          "inputs": {
            "BROADCAST_INPUT": [1, [11, "游戏开始", "gameStart"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "game_loop": {
          "opcode": "event_whenbroadcastreceived",
          "next": "forever_loop",
          "parent": null,
          "inputs": {},
          "fields": {
            "BROADCAST_OPTION": ["gameStart", "gameStart"]
          },
          "shadow": false,
          "topLevel": true,
          "x": 300,
          "y": 100
        },
        "forever_loop": {
          "opcode": "control_forever",
          "next": null,
          "parent": "game_loop",
          "inputs": {
            "SUBSTACK": [2, "check_score"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "check_score": {
          "opcode": "control_if",
          "next": "wait_frame",
          "parent": "forever_loop",
          "inputs": {
            "CONDITION": [2, "score_threshold"],
            "SUBSTACK": [2, "broadcast_levelup"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "score_threshold": {
          "opcode": "operator_gt",
          "next": null,
          "parent": "check_score",
          "inputs": {
            "OPERAND1": [3, "score", [10, "0"]],
            "OPERAND2": [1, [10, "100"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "broadcast_levelup": {
          "opcode": "event_broadcast",
          "next": null,
          "parent": "check_score",
          "inputs": {
            "BROADCAST_INPUT": [1, [11, "升级", "levelUp"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "wait_frame": {
          "opcode": "control_wait",
          "next": null,
          "parent": "check_score",
          "inputs": {
            "DURATION": [1, [5, "0.016"]]
          },
          "fields": {},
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
    },
    {
      "isStage": false,
      "name": "Player",
      "variables": {
        "health": ["生命值", 100],
        "speed": ["速度", 5],
        "jumpPower": ["跳跃力", 15],
        "velocityY": ["垂直速度", 0],
        "onGround": ["在地面", true]
      },
      "lists": {},
      "broadcasts": {},
      "blocks": {
        "player_init": {
          "opcode": "event_whenbroadcastreceived",
          "next": "init_health",
          "parent": null,
          "inputs": {},
          "fields": {
            "BROADCAST_OPTION": ["游戏开始", "gameStart"]
          },
          "shadow": false,
          "topLevel": true,
          "x": 100,
          "y": 300
        },
        "init_health": {
          "opcode": "data_setvariableto",
          "next": "init_position",
          "parent": "player_init",
          "inputs": {
            "VALUE": [1, [10, "100"]]
          },
          "fields": {
            "VARIABLE": ["health", "health"]
          },
          "shadow": false,
          "topLevel": false
        },
        "init_position": {
          "opcode": "motion_gotoxy",
          "next": "show_player",
          "parent": "init_health",
          "inputs": {
            "X": [1, [4, "0"]],
            "Y": [1, [4, "-100"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "show_player": {
          "opcode": "looks_show",
          "next": null,
          "parent": "init_position",
          "inputs": {},
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "movement_loop": {
          "opcode": "event_whenflagclicked",
          "next": "forever_movement",
          "parent": null,
          "inputs": {},
          "fields": {},
          "shadow": false,
          "topLevel": true,
          "x": 400,
          "y": 300
        },
        "forever_movement": {
          "opcode": "control_forever",
          "next": null,
          "parent": "movement_loop",
          "inputs": {
            "SUBSTACK": [2, "check_left"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "check_left": {
          "opcode": "control_if",
          "next": "check_right",
          "parent": "forever_movement",
          "inputs": {
            "CONDITION": [2, "key_left"],
            "SUBSTACK": [2, "move_left"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "key_left": {
          "opcode": "sensing_keypressed",
          "next": null,
          "parent": "check_left",
          "inputs": {
            "KEY_OPTION": [1, [11, "left arrow", null]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "move_left": {
          "opcode": "motion_changexby",
          "next": null,
          "parent": "check_left",
          "inputs": {
            "DX": [2, "negative_speed"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "negative_speed": {
          "opcode": "operator_multiply",
          "next": null,
          "parent": "move_left",
          "inputs": {
            "NUM1": [3, "speed", [4, "5"]],
            "NUM2": [1, [4, "-1"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "check_right": {
          "opcode": "control_if",
          "next": "check_jump",
          "parent": "check_left",
          "inputs": {
            "CONDITION": [2, "key_right"],
            "SUBSTACK": [2, "move_right"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "key_right": {
          "opcode": "sensing_keypressed",
          "next": null,
          "parent": "check_right",
          "inputs": {
            "KEY_OPTION": [1, [11, "right arrow", null]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "move_right": {
          "opcode": "motion_changexby",
          "next": null,
          "parent": "check_right",
          "inputs": {
            "DX": [3, "speed", [4, "5"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "check_jump": {
          "opcode": "control_if",
          "next": "apply_gravity",
          "parent": "check_right",
          "inputs": {
            "CONDITION": [2, "can_jump"],
            "SUBSTACK": [2, "do_jump"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "can_jump": {
          "opcode": "operator_and",
          "next": null,
          "parent": "check_jump",
          "inputs": {
            "OPERAND1": [2, "key_space"],
            "OPERAND2": [3, "onGround", [10, "true"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "key_space": {
          "opcode": "sensing_keypressed",
          "next": null,
          "parent": "can_jump",
          "inputs": {
            "KEY_OPTION": [1, [11, "space", null]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "do_jump": {
          "opcode": "data_setvariableto",
          "next": "set_not_ground",
          "parent": "check_jump",
          "inputs": {
            "VALUE": [3, "jumpPower", [10, "15"]]
          },
          "fields": {
            "VARIABLE": ["velocityY", "velocityY"]
          },
          "shadow": false,
          "topLevel": false
        },
        "set_not_ground": {
          "opcode": "data_setvariableto",
          "next": null,
          "parent": "do_jump",
          "inputs": {
            "VALUE": [1, [10, "false"]]
          },
          "fields": {
            "VARIABLE": ["onGround", "onGround"]
          },
          "shadow": false,
          "topLevel": false
        },
        "apply_gravity": {
          "opcode": "data_changevariableby",
          "next": "move_y",
          "parent": "check_jump",
          "inputs": {
            "VALUE": [1, [4, "-1"]]
          },
          "fields": {
            "VARIABLE": ["velocityY", "velocityY"]
          },
          "shadow": false,
          "topLevel": false
        },
        "move_y": {
          "opcode": "motion_changeyby",
          "next": "ground_check",
          "parent": "apply_gravity",
          "inputs": {
            "DY": [3, "velocityY", [4, "0"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "ground_check": {
          "opcode": "control_if",
          "next": "frame_wait",
          "parent": "move_y",
          "inputs": {
            "CONDITION": [2, "below_ground"],
            "SUBSTACK": [2, "land_on_ground"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "below_ground": {
          "opcode": "operator_lt",
          "next": null,
          "parent": "ground_check",
          "inputs": {
            "OPERAND1": [3, "ypos", [10, "0"]],
            "OPERAND2": [1, [10, "-100"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "ypos": {
          "opcode": "motion_yposition",
          "next": null,
          "parent": "below_ground",
          "inputs": {},
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "land_on_ground": {
          "opcode": "motion_sety",
          "next": "reset_velocity",
          "parent": "ground_check",
          "inputs": {
            "Y": [1, [4, "-100"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "reset_velocity": {
          "opcode": "data_setvariableto",
          "next": "set_on_ground",
          "parent": "land_on_ground",
          "inputs": {
            "VALUE": [1, [10, "0"]]
          },
          "fields": {
            "VARIABLE": ["velocityY", "velocityY"]
          },
          "shadow": false,
          "topLevel": false
        },
        "set_on_ground": {
          "opcode": "data_setvariableto",
          "next": null,
          "parent": "reset_velocity",
          "inputs": {
            "VALUE": [1, [10, "true"]]
          },
          "fields": {
            "VARIABLE": ["onGround", "onGround"]
          },
          "shadow": false,
          "topLevel": false
        },
        "frame_wait": {
          "opcode": "control_wait",
          "next": null,
          "parent": "ground_check",
          "inputs": {
            "DURATION": [1, [5, "0.016"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        }
      },
      "comments": {},
      "currentCostume": 0,
      "costumes": [],
      "sounds": [],
      "volume": 100,
      "layerOrder": 1,
      "visible": true,
      "x": 0,
      "y": -100,
      "size": 100,
      "direction": 90,
      "draggable": false,
      "rotationStyle": "left-right"
    },
    {
      "isStage": false,
      "name": "Enemy",
      "variables": {
        "direction": ["方向", -1],
        "patrol_speed": ["巡逻速度", 2]
      },
      "lists": {},
      "broadcasts": {},
      "blocks": {
        "enemy_spawn": {
          "opcode": "control_start_as_clone",
          "next": "enemy_show",
          "parent": null,
          "inputs": {},
          "fields": {},
          "shadow": false,
          "topLevel": true,
          "x": 100,
          "y": 500
        },
        "enemy_show": {
          "opcode": "looks_show",
          "next": "enemy_patrol",
          "parent": "enemy_spawn",
          "inputs": {},
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "enemy_patrol": {
          "opcode": "control_forever",
          "next": null,
          "parent": "enemy_show",
          "inputs": {
            "SUBSTACK": [2, "patrol_move"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "patrol_move": {
          "opcode": "motion_changexby",
          "next": "check_edge",
          "parent": "enemy_patrol",
          "inputs": {
            "DX": [2, "patrol_dx"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "patrol_dx": {
          "opcode": "operator_multiply",
          "next": null,
          "parent": "patrol_move",
          "inputs": {
            "NUM1": [3, "direction", [4, "-1"]],
            "NUM2": [3, "patrol_speed", [4, "2"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "check_edge": {
          "opcode": "control_if",
          "next": "check_collision",
          "parent": "patrol_move",
          "inputs": {
            "CONDITION": [2, "touching_edge"],
            "SUBSTACK": [2, "reverse_direction"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "touching_edge": {
          "opcode": "sensing_touchingobject",
          "next": null,
          "parent": "check_edge",
          "inputs": {
            "TOUCHINGOBJECTMENU": [1, [11, "_edge_", null]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "reverse_direction": {
          "opcode": "data_setvariableto",
          "next": null,
          "parent": "check_edge",
          "inputs": {
            "VALUE": [2, "negate_direction"]
          },
          "fields": {
            "VARIABLE": ["direction", "direction"]
          },
          "shadow": false,
          "topLevel": false
        },
        "negate_direction": {
          "opcode": "operator_multiply",
          "next": null,
          "parent": "reverse_direction",
          "inputs": {
            "NUM1": [3, "direction", [4, "-1"]],
            "NUM2": [1, [4, "-1"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "check_collision": {
          "opcode": "control_if",
          "next": "patrol_wait",
          "parent": "check_edge",
          "inputs": {
            "CONDITION": [2, "touching_player"],
            "SUBSTACK": [2, "damage_player"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "touching_player": {
          "opcode": "sensing_touchingobject",
          "next": null,
          "parent": "check_collision",
          "inputs": {
            "TOUCHINGOBJECTMENU": [1, [11, "Player", null]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "damage_player": {
          "opcode": "data_changevariableby",
          "next": null,
          "parent": "check_collision",
          "inputs": {
            "VALUE": [1, [4, "-10"]]
          },
          "fields": {
            "VARIABLE": ["health", "health"]
          },
          "shadow": false,
          "topLevel": false
        },
        "patrol_wait": {
          "opcode": "control_wait",
          "next": null,
          "parent": "check_collision",
          "inputs": {
            "DURATION": [1, [5, "0.016"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        }
      },
      "comments": {},
      "currentCostume": 0,
      "costumes": [],
      "sounds": [],
      "volume": 100,
      "layerOrder": 2,
      "visible": false,
      "x": 200,
      "y": -80,
      "size": 80,
      "direction": 90,
      "draggable": false,
      "rotationStyle": "left-right"
    }
  ],
  "monitors": [],
  "extensions": [],
  "meta": {
    "semver": "3.0.0",
    "vm": "0.2.0",
    "agent": "SnapX Large Test"
  }
}"#.to_string()
}
