use snapx_runtime::{
    Runtime, Stage, Sprite,
    thread::{Instruction, EffectType, ListIndex},
    value::Value,
};

fn setup_system_runtime() -> Runtime {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));

    // 添加两个背景
    runtime.stage.backdrops.push(snapx_runtime::sprite::Costume {
        name: "背景1".to_string(),
        asset_id: "bg1.svg".to_string(),
        data_format: snapx_runtime::sprite::ImageFormat::SVG,
        bitmap_resolution: 1,
        rotation_center_x: 240.0,
        rotation_center_y: 180.0,
        texture: None,
    });
    runtime.stage.backdrops.push(snapx_runtime::sprite::Costume {
        name: "背景2".to_string(),
        asset_id: "bg2.svg".to_string(),
        data_format: snapx_runtime::sprite::ImageFormat::SVG,
        bitmap_resolution: 1,
        rotation_center_x: 240.0,
        rotation_center_y: 180.0,
        texture: None,
    });

    let mut sprite = Sprite::new("测试主角".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;
    sprite.direction = 90.0;
    sprite.size = 100.0;
    sprite.visible = true;

    // 添加两个造型
    sprite.costumes.push(snapx_runtime::sprite::Costume {
        name: "造型1".to_string(),
        asset_id: "c1.svg".to_string(),
        data_format: snapx_runtime::sprite::ImageFormat::SVG,
        bitmap_resolution: 1,
        rotation_center_x: 50.0,
        rotation_center_y: 50.0,
        texture: None,
    });
    sprite.costumes.push(snapx_runtime::sprite::Costume {
        name: "造型2".to_string(),
        asset_id: "c2.svg".to_string(),
        data_format: snapx_runtime::sprite::ImageFormat::SVG,
        bitmap_resolution: 1,
        rotation_center_x: 50.0,
        rotation_center_y: 50.0,
        texture: None,
    });

    runtime.add_sprite(sprite);
    runtime
}

// =========================================================================
// 批次 1: 运动核心五积木验证 (Move, Turn, PointInDir, PointTowardsMouse, GoTo)
// =========================================================================
#[test]
fn test_batch_1_motion_core_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    // 1. Move(100.0) -> (100, 0)
    // 2. Turn(-90.0) -> direction = 0.0
    // 3. Move(50.0) -> (100, 50)
    // 4. PointInDirection(180.0) -> direction = 180.0
    // 5. GoTo(-50.0, -50.0) -> (-50, -50)
    let instrs = vec![
        Instruction::Move(100.0),
        Instruction::Turn(-90.0),
        Instruction::Move(50.0),
        Instruction::PointInDirection(180.0),
        Instruction::GoTo(-50.0, -50.0),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    let s = runtime.get_sprite(&name).unwrap();
    assert!((s.x - (-50.0)).abs() < 1e-4);
    assert!((s.y - (-50.0)).abs() < 1e-4);
    assert!((s.direction - 180.0).abs() < 1e-4);
}

// =========================================================================
// 批次 2: 外观核心五积木验证 (Say, Think, SwitchCostume, NextCostume, SwitchBackdrop)
// =========================================================================
#[test]
fn test_batch_2_looks_core_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    // 1. Say "你好"
    // 2. Think "世界"
    // 3. SwitchCostume "造型2"
    // 4. NextCostume -> 回到造型1
    // 5. SwitchBackdrop "背景2"
    let instrs = vec![
        Instruction::Say("你好".to_string(), None),
        Instruction::Think("世界".to_string(), None),
        Instruction::SwitchCostume("造型2".to_string()),
        Instruction::NextCostume,
        Instruction::SwitchBackdrop("背景2".to_string()),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    let s = runtime.get_sprite(&name).unwrap();
    assert_eq!(s.speech_bubble, Some("你好".to_string()));
    assert_eq!(s.thought_bubble, Some("世界".to_string()));
    assert_eq!(s.current_costume, 0); // 造型1
    assert_eq!(runtime.stage.current_backdrop, 1); // 背景2
}

// =========================================================================
// 批次 3: 外观特效与图层五积木 (SetEffect, ChangeEffect, ClearEffects, SetSize, GoToFront)
// =========================================================================
#[test]
fn test_batch_3_effects_and_layers_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    let instrs = vec![
        Instruction::SetEffect(EffectType::Ghost, 50.0),
        Instruction::ChangeEffect(EffectType::Ghost, 20.0), // 70.0
        Instruction::SetSize(150.0),
        Instruction::GoToFront,
        Instruction::ClearEffects, // ghost 回到 0.0
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    let s = runtime.get_sprite(&name).unwrap();
    assert_eq!(s.effects.ghost, 0.0);
    assert_eq!(s.size, 150.0);
    assert_eq!(s.layer_order, 1);
}

// =========================================================================
// 批次 4: 画笔扩展五积木 (PenDown, PenUp, PenSetColor, PenSetSize, PenStamp)
// =========================================================================
#[test]
fn test_batch_4_pen_extension_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    let instrs = vec![
        Instruction::PenDown,
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::PenSetSize,
        Instruction::Move(50.0), // 产生轨迹
        Instruction::PenStamp,   // 盖章
        Instruction::PenUp,
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    let s = runtime.get_sprite(&name).unwrap();
    assert_eq!(s.pen_down, false);
    assert_eq!(s.pen_size, 10.0);
    assert_eq!(runtime.stage.pen_trails.len(), 1);
    assert_eq!(runtime.stage.pen_stamps.len(), 1);
}

// =========================================================================
// 批次 5: 数据与列表五积木 (ListAdd, ListInsert, ListReplace, ListGet, ListDelete)
// =========================================================================
#[test]
fn test_batch_5_data_list_crud_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    // 1. ListAdd "A"
    // 2. ListAdd "C"
    // 3. ListInsert "B" at 2 -> [A, B, C]
    // 4. ListReplace "B_mod" at 2 -> [A, B_mod, C]
    // 5. ListDelete at 1 -> [B_mod, C]
    let instrs = vec![
        Instruction::PushConst(Value::String("A".to_string())),
        Instruction::ListAdd("清单".to_string()),
        Instruction::PushConst(Value::String("C".to_string())),
        Instruction::ListAdd("清单".to_string()),
        Instruction::PushConst(Value::String("B".to_string())),
        Instruction::ListInsert("清单".to_string(), 2),
        Instruction::PushConst(Value::String("B_mod".to_string())),
        Instruction::ListReplace("清单".to_string(), 2),
        Instruction::ListDelete("清单".to_string(), ListIndex::Index(1)),
        // 读取第 1 项
        Instruction::ListGet("清单".to_string(), ListIndex::Index(1)),
        Instruction::StoreVar("结果项".to_string()),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    assert_eq!(runtime.stage.variables.get("结果项").unwrap(), &Value::String("B_mod".to_string()));
}

// =========================================================================
// 批次 6: 逻辑与运算五积木 (And, Or, Not, Mod, Random)
// =========================================================================
#[test]
fn test_batch_6_logic_and_operators_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    // 1. (True And False) -> False
    // 2. (False Or True) -> True
    // 3. Not(True) -> False
    // 4. 23 Mod 5 -> 3
    // 5. Random(10, 10) -> 10
    let instrs = vec![
        Instruction::PushConst(Value::Boolean(true)),
        Instruction::PushConst(Value::Boolean(false)),
        Instruction::And,
        Instruction::StoreVar("res_and".to_string()),

        Instruction::PushConst(Value::Boolean(false)),
        Instruction::PushConst(Value::Boolean(true)),
        Instruction::Or,
        Instruction::StoreVar("res_or".to_string()),

        Instruction::PushConst(Value::Boolean(true)),
        Instruction::Not,
        Instruction::StoreVar("res_not".to_string()),

        Instruction::PushConst(Value::Number(23.0)),
        Instruction::PushConst(Value::Number(5.0)),
        Instruction::Mod,
        Instruction::StoreVar("res_mod".to_string()),

        Instruction::PushConst(Value::Number(10.0)),
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::Random,
        Instruction::StoreVar("res_random".to_string()),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    assert_eq!(runtime.stage.variables.get("res_and").unwrap(), &Value::Boolean(false));
    assert_eq!(runtime.stage.variables.get("res_or").unwrap(), &Value::Boolean(true));
    assert_eq!(runtime.stage.variables.get("res_not").unwrap(), &Value::Boolean(false));
    assert_eq!(runtime.stage.variables.get("res_mod").unwrap(), &Value::Number(3.0));
    assert_eq!(runtime.stage.variables.get("res_random").unwrap(), &Value::Number(10.0));
}

// =========================================================================
// 批次 7: 侦测核心五积木 (TouchingEdge, TouchingMouse, KeyPressed, MouseDown, Timer)
// =========================================================================
#[test]
fn test_batch_7_sensing_core_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    // 设置输入状态模拟
    runtime.input.press_key(snapx_runtime::input::Key::Space);
    runtime.input.press_mouse();
    runtime.input.mouse_x = 0.0;
    runtime.input.mouse_y = 0.0;

    let instrs = vec![
        Instruction::TouchingEdge,
        Instruction::StoreVar("touch_edge".to_string()),

        Instruction::TouchingMouse,
        Instruction::StoreVar("touch_mouse".to_string()),

        Instruction::KeyPressed("space".to_string()),
        Instruction::StoreVar("key_space".to_string()),

        Instruction::MouseDown,
        Instruction::StoreVar("mouse_down".to_string()),

        Instruction::Timer,
        Instruction::StoreVar("timer_val".to_string()),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    assert_eq!(runtime.stage.variables.get("touch_edge").unwrap(), &Value::Boolean(false));
    assert_eq!(runtime.stage.variables.get("touch_mouse").unwrap(), &Value::Boolean(true));
    assert_eq!(runtime.stage.variables.get("key_space").unwrap(), &Value::Boolean(true));
    assert_eq!(runtime.stage.variables.get("mouse_down").unwrap(), &Value::Boolean(true));
    assert!(runtime.stage.variables.get("timer_val").unwrap().as_number() >= 0.016);
}

// =========================================================================
// 批次 8: 音频与距离感知五积木 (DistanceTo, SetVolume, ChangeVolume, PlaySound, StopAllSounds)
// =========================================================================
#[test]
fn test_batch_8_sound_and_distance_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    // 1. DistanceTo(Mouse)
    runtime.input.mouse_x = 30.0;
    runtime.input.mouse_y = 40.0; // 原点 (0,0) 到 (30,40) 距离应为 50.0

    let instrs = vec![
        Instruction::DistanceTo(snapx_runtime::thread::DistanceTarget::Mouse),
        Instruction::StoreVar("mouse_dist".to_string()),
        Instruction::SetVolume(80.0),
        Instruction::ChangeVolume(-15.0),
        Instruction::PlaySound("喵.mp3".to_string(), false),
        Instruction::StopAllSounds,
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    let dist = runtime.stage.variables.get("mouse_dist").unwrap().as_number();
    assert!((dist - 50.0).abs() < 1e-4);
    assert_eq!(runtime.audio.master_volume, 65.0);
}

// =========================================================================
// 批次 9: 克隆与高级控制流五积木 (CreateClone, DeleteThisClone, Stop(All), Stop(ThisScript), Stop(OtherScriptsInSprite))
// =========================================================================
#[test]
fn test_batch_9_clone_and_stop_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    // 1. 创建克隆体
    let instrs1 = vec![
        Instruction::CreateClone("测试主角".to_string()),
        Instruction::PushConst(Value::Number(100.0)),
        Instruction::StoreVar("克隆后变量".to_string()),
    ];

    runtime.start_thread(Some(name.clone()), instrs1);
    runtime.update(0.016);

    assert!(runtime.sprites.contains_key("测试主角_clone_1"));
    assert_eq!(runtime.stage.variables.get("克隆后变量").unwrap(), &Value::Number(100.0));

    // 2. 克隆体执行 DeleteThisClone
    let clone_name = "测试主角_clone_1".to_string();
    let instrs2 = vec![
        Instruction::DeleteThisClone,
    ];
    runtime.start_thread(Some(clone_name.clone()), instrs2);
    runtime.update(0.016);

    assert!(!runtime.sprites.contains_key("测试主角_clone_1"));

    // 3. 验证 Stop(OtherScriptsInSprite)
    let t1 = runtime.start_thread(Some(name.clone()), vec![
        Instruction::Wait(10.0),
        Instruction::StoreVar("t1_done".to_string()),
    ]);
    let _t2 = runtime.start_thread(Some(name.clone()), vec![
        Instruction::Stop(snapx_runtime::thread::StopTarget::OtherScriptsInSprite),
    ]);
    runtime.update(0.016);

    assert!(runtime.is_thread_finished(t1));
}

// =========================================================================
// 批次 10: 字符串与单目数学扩展五积木 (StringJoin, LetterOf, StringLength, StringContains, Round, MathOp)
// =========================================================================
#[test]
fn test_batch_10_string_and_math_ops_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    let instrs = vec![
        // 1. StringJoin ("Hello", " World") -> "Hello World"
        Instruction::PushConst(Value::String("Hello".to_string())),
        Instruction::PushConst(Value::String(" World".to_string())),
        Instruction::StringJoin,
        Instruction::StoreVar("res_join".to_string()),

        // 2. LetterOf (2, "SnapX") -> "n"
        Instruction::PushConst(Value::Number(2.0)),
        Instruction::PushConst(Value::String("SnapX".to_string())),
        Instruction::LetterOf,
        Instruction::StoreVar("res_letter".to_string()),

        // 3. StringLength ("Rust") -> 4
        Instruction::PushConst(Value::String("Rust".to_string())),
        Instruction::StringLength,
        Instruction::StoreVar("res_len".to_string()),

        // 4. StringContains ("Programming", "gram") -> true
        Instruction::PushConst(Value::String("Programming".to_string())),
        Instruction::PushConst(Value::String("gram".to_string())),
        Instruction::StringContains,
        Instruction::StoreVar("res_contains".to_string()),

        // 5. MathOp ("abs", -42.0) -> 42.0
        Instruction::PushConst(Value::Number(-42.0)),
        Instruction::MathOp("abs".to_string()),
        Instruction::StoreVar("res_abs".to_string()),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    assert_eq!(runtime.stage.variables.get("res_join").unwrap(), &Value::String("Hello World".to_string()));
    assert_eq!(runtime.stage.variables.get("res_letter").unwrap(), &Value::String("n".to_string()));
    assert_eq!(runtime.stage.variables.get("res_len").unwrap(), &Value::Number(4.0));
    assert_eq!(runtime.stage.variables.get("res_contains").unwrap(), &Value::Boolean(true));
    assert_eq!(runtime.stage.variables.get("res_abs").unwrap(), &Value::Number(42.0));
}

// =========================================================================
// 批次 11: 侦测坐标/计时器与图层堆叠五积木 (MouseX, MouseY, ResetTimer, GoToBack, GoLayers)
// =========================================================================
#[test]
fn test_batch_11_sensing_and_layer_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    runtime.input.mouse_x = -120.0;
    runtime.input.mouse_y = 85.0;
    runtime.timer = 15.5;

    let instrs = vec![
        // 1. MouseX
        Instruction::MouseX,
        Instruction::StoreVar("m_x".to_string()),

        // 2. MouseY
        Instruction::MouseY,
        Instruction::StoreVar("m_y".to_string()),

        // 3. ResetTimer
        Instruction::ResetTimer,

        // 4. GoToBack (layer_order = 0)
        Instruction::GoToBack,

        // 5. GoLayers(5)
        Instruction::GoLayers(5),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    assert_eq!(runtime.stage.variables.get("m_x").unwrap(), &Value::Number(-120.0));
    assert_eq!(runtime.stage.variables.get("m_y").unwrap(), &Value::Number(85.0));
    // ResetTimer 后经过了 0.016s 的当前帧 update
    assert!(runtime.timer <= 0.02);

    let s = runtime.get_sprite(&name).unwrap();
    assert_eq!(s.layer_order, 5);
}

// =========================================================================
// 批次 12: 列表高级查询与状态重置五积木 (ListLength, ListContains, ListItemNum, ListClear, PenClear)
// =========================================================================
#[test]
fn test_batch_12_list_query_and_clear_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    let instrs = vec![
        // 预设列表元素 [Apple, Banana, Orange]
        Instruction::PushConst(Value::String("Apple".to_string())),
        Instruction::ListAdd("水果".to_string()),
        Instruction::PushConst(Value::String("Banana".to_string())),
        Instruction::ListAdd("水果".to_string()),
        Instruction::PushConst(Value::String("Orange".to_string())),
        Instruction::ListAdd("水果".to_string()),

        // 1. ListLength -> 3
        Instruction::ListLength("水果".to_string()),
        Instruction::StoreVar("len_res".to_string()),

        // 2. ListContains ("Banana") -> true
        Instruction::PushConst(Value::String("Banana".to_string())),
        Instruction::ListContains("水果".to_string()),
        Instruction::StoreVar("contains_res".to_string()),

        // 3. ListItemNum ("Orange") -> 3
        Instruction::PushConst(Value::String("Orange".to_string())),
        Instruction::ListItemNum("水果".to_string()),
        Instruction::StoreVar("itemnum_res".to_string()),

        // 4. ListClear -> 清空列表
        Instruction::ListClear("水果".to_string()),
        Instruction::ListLength("水果".to_string()),
        Instruction::StoreVar("len_after_clear".to_string()),

        // 5. PenClear -> 清除舞台画笔与印章
        Instruction::PenDown,
        Instruction::Move(30.0),
        Instruction::PenStamp,
        Instruction::PenClear,
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    assert_eq!(runtime.stage.variables.get("len_res").unwrap(), &Value::Number(3.0));
    assert_eq!(runtime.stage.variables.get("contains_res").unwrap(), &Value::Boolean(true));
    assert_eq!(runtime.stage.variables.get("itemnum_res").unwrap(), &Value::Number(3.0));
    assert_eq!(runtime.stage.variables.get("len_after_clear").unwrap(), &Value::Number(0.0));
    assert_eq!(runtime.stage.pen_trails.len(), 0);
    assert_eq!(runtime.stage.pen_stamps.len(), 0);
}

// =========================================================================
// 批次 13: 角色相对运动与朝向定位五积木 (PointTowards, GoToSprite, GlideTo, ChangeX, ChangeY)
// =========================================================================
#[test]
fn test_batch_13_relative_motion_and_pointing_blocks() {
    let mut runtime = setup_system_runtime();
    let name1 = "测试主角".to_string();

    let mut target_sprite = snapx_runtime::Sprite::new("目标星星".to_string());
    target_sprite.x = 60.0;
    target_sprite.y = 80.0;
    runtime.add_sprite(target_sprite);

    let instrs = vec![
        // 1. PointTowards ("目标星星") -> (0,0) 到 (60,80) 角度 (Scratch坐标系下从0度正上方顺时针约为 36.87度)
        Instruction::PointTowards("目标星星".to_string()),

        // 2. ChangeX (10.0) -> x: 10.0
        Instruction::ChangeX(10.0),

        // 3. ChangeY (-20.0) -> y: -20.0
        Instruction::ChangeY(-20.0),

        // 4. GlideTo (50.0, 50.0, 1.0) -> (50, 50)
        Instruction::GlideTo(50.0, 50.0, 1.0),

        // 5. GoToSprite ("目标星星") -> (60, 80)
        Instruction::GoToSprite("目标星星".to_string()),
    ];

    runtime.start_thread(Some(name1.clone()), instrs);
    runtime.update(0.016);

    let s = runtime.get_sprite(&name1).unwrap();
    assert!((s.x - 60.0).abs() < 1e-4);
    assert!((s.y - 80.0).abs() < 1e-4);
    assert!((s.direction - 36.869897).abs() < 1e-3);
}

// =========================================================================
// 批次 14: 舞台背景切换与显示隐藏五积木 (NextBackdrop, Show, Hide, ChangeSize, PenChangeSize)
// =========================================================================
#[test]
fn test_batch_14_backdrop_visibility_and_resizing_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    let instrs = vec![
        // 1. NextBackdrop -> 舞台切到背景2 (index: 1)
        Instruction::NextBackdrop,

        // 2. Hide -> visible: false
        Instruction::Hide,

        // 3. Show -> visible: true
        Instruction::Show,

        // 4. ChangeSize (-25.0) -> size: 75.0
        Instruction::ChangeSize(-25.0),

        // 5. PenChangeSize (4.0) -> pen_size: 5.0
        Instruction::PushConst(Value::Number(4.0)),
        Instruction::PenChangeSize,
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    let s = runtime.get_sprite(&name).unwrap();
    assert_eq!(runtime.stage.current_backdrop, 1);
    assert_eq!(s.visible, true);
    assert_eq!(s.size, 75.0);
    assert_eq!(s.pen_size, 5.0);
}

// =========================================================================
// 批次 15: 复杂关系比较与算术除法五积木 (Div, Less, Greater, Equal, NotEqual)
// =========================================================================
#[test]
fn test_batch_15_arithmetic_div_and_comparisons_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    let instrs = vec![
        // 1. Div (50.0 / 2.0) -> 25.0
        Instruction::PushConst(Value::Number(50.0)),
        Instruction::PushConst(Value::Number(2.0)),
        Instruction::Div,
        Instruction::StoreVar("res_div".to_string()),

        // 2. Less (10.0 < 20.0) -> true
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::PushConst(Value::Number(20.0)),
        Instruction::Less,
        Instruction::StoreVar("res_less".to_string()),

        // 3. Greater (5.0 > 100.0) -> false
        Instruction::PushConst(Value::Number(5.0)),
        Instruction::PushConst(Value::Number(100.0)),
        Instruction::Greater,
        Instruction::StoreVar("res_greater".to_string()),

        // 4. Equal ("abc" == "abc") -> true
        Instruction::PushConst(Value::String("abc".to_string())),
        Instruction::PushConst(Value::String("abc".to_string())),
        Instruction::Equal,
        Instruction::StoreVar("res_equal".to_string()),

        // 5. NotEqual (42 != 43) -> true
        Instruction::PushConst(Value::Number(42.0)),
        Instruction::PushConst(Value::Number(43.0)),
        Instruction::NotEqual,
        Instruction::StoreVar("res_notequal".to_string()),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    assert_eq!(runtime.stage.variables.get("res_div").unwrap(), &Value::Number(25.0));
    assert_eq!(runtime.stage.variables.get("res_less").unwrap(), &Value::Boolean(true));
    assert_eq!(runtime.stage.variables.get("res_greater").unwrap(), &Value::Boolean(false));
    assert_eq!(runtime.stage.variables.get("res_equal").unwrap(), &Value::Boolean(true));
    assert_eq!(runtime.stage.variables.get("res_notequal").unwrap(), &Value::Boolean(true));
}

// =========================================================================
// 批次 16: 执行栈操作与条件分支控制五积木 (Dup, Pop, GreaterEqual, LessEqual, JumpIfFalse)
// =========================================================================
#[test]
fn test_batch_16_stack_and_conditional_jump_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    let instrs = vec![
        // 1. Dup -> 复制常量
        Instruction::PushConst(Value::Number(99.0)),
        Instruction::Dup,
        Instruction::Pop, // 2. Pop -> 弹出一个 99.0
        Instruction::StoreVar("val_dup".to_string()), // 存入剩下的 99.0

        // 3. GreaterEqual (10.0 >= 10.0) -> true
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::GreaterEqual,
        Instruction::StoreVar("res_ge".to_string()),

        // 4. LessEqual (10.0 <= 5.0) -> false
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::PushConst(Value::Number(5.0)),
        Instruction::LessEqual,
        Instruction::StoreVar("res_le".to_string()),

        // 5. JumpIfFalse
        Instruction::PushConst(Value::Boolean(false)), // PC 12
        Instruction::JumpIfFalse(15),                  // PC 13 -> 跳转到 PC 15
        Instruction::PushConst(Value::String("没跳过".to_string())), // PC 14
        // PC 15:
        Instruction::PushConst(Value::String("已跳过".to_string())),
        Instruction::StoreVar("jump_flag".to_string()),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    assert_eq!(runtime.stage.variables.get("val_dup").unwrap(), &Value::Number(99.0));
    assert_eq!(runtime.stage.variables.get("res_ge").unwrap(), &Value::Boolean(true));
    assert_eq!(runtime.stage.variables.get("res_le").unwrap(), &Value::Boolean(false));
    assert_eq!(runtime.stage.variables.get("jump_flag").unwrap(), &Value::String("已跳过".to_string()));
}

// =========================================================================
// 批次 17: 跳转与循环打断控制五积木 (Jump, Break, Continue, StartForever, EndLoop)
// =========================================================================
#[test]
fn test_batch_17_jump_break_and_loop_flow_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    let instrs = vec![
        // 1. Jump 测试 -> 直接跳过无用赋值
        Instruction::Jump(3),
        Instruction::PushConst(Value::Number(111.0)),
        Instruction::StoreVar("skip_var".to_string()),

        // 2. StartForever + Break + Continue 循环流
        // 变量 sum 累加到 5 时 break
        Instruction::PushConst(Value::Number(0.0)),
        Instruction::StoreVar("sum".to_string()),

        Instruction::StartForever,
        Instruction::LoadVar("sum".to_string()),
        Instruction::PushConst(Value::Number(1.0)),
        Instruction::Add,
        Instruction::StoreVar("sum".to_string()),

        // if sum == 5 { break }
        Instruction::LoadVar("sum".to_string()), // PC 10
        Instruction::PushConst(Value::Number(5.0)), // PC 11
        Instruction::Equal,                         // PC 12
        Instruction::JumpIfFalse(15),               // PC 13 -> 跳转到 PC 15 (EndLoop)
        Instruction::Break,                         // PC 14

        Instruction::EndLoop,                       // PC 15
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    assert_eq!(runtime.stage.variables.get("skip_var"), None);
    assert_eq!(runtime.stage.variables.get("sum").unwrap(), &Value::Number(5.0));
}

// =========================================================================
// 批次 18: 局部作用域与自定义函数五积木 (LoadLocal, StoreLocal, CallCustomBlock, Return, StartRepeatUntil)
// =========================================================================
#[test]
fn test_batch_18_custom_procedure_and_locals_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    // 在角色上注册一个自定义积木 "平方累加(x)" -> 全局累加器 sum += x * x
    let func_bytecode = snapx_runtime::bytecode::serialize_instructions(&[
        Instruction::LoadLocal("x".to_string()),
        Instruction::LoadLocal("x".to_string()),
        Instruction::Mul,
        Instruction::LoadVar("total_sum".to_string()),
        Instruction::Add,
        Instruction::StoreVar("total_sum".to_string()),
        Instruction::Return,
    ]);

    if let Some(s) = runtime.get_sprite_mut(&name) {
        s.custom_blocks.insert("平方累加".to_string(), snapx_runtime::sprite::CustomBlock {
            name: "平方累加".to_string(),
            params: vec!["x".to_string()],
            bytecode: func_bytecode,
        });
    }

    let instrs = vec![
        Instruction::PushConst(Value::Number(0.0)),
        Instruction::StoreVar("total_sum".to_string()),

        // 局部变量 i = 1
        Instruction::PushConst(Value::Number(1.0)),
        Instruction::StoreLocal("i".to_string()),

        // StartRepeatUntil: 直到 i > 3
        Instruction::StartRepeatUntil,

        // 调用自定义积木 平方累加(i)
        Instruction::LoadLocal("i".to_string()),
        Instruction::CallCustomBlock("平方累加".to_string()),

        // i = i + 1
        Instruction::LoadLocal("i".to_string()),
        Instruction::PushConst(Value::Number(1.0)),
        Instruction::Add,
        Instruction::StoreLocal("i".to_string()),

        // 循环判断条件: i > 3
        Instruction::LoadLocal("i".to_string()),
        Instruction::PushConst(Value::Number(3.0)),
        Instruction::Greater,
        Instruction::EndLoop,
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    // 1^2 + 2^2 + 3^2 = 1 + 4 + 9 = 14
    assert_eq!(runtime.stage.variables.get("total_sum").unwrap(), &Value::Number(14.0));
}

// =========================================================================
// 批次 19: 广播协同与多协程并发五积木 (Broadcast, Wait, WaitFrame, Touching(Sprite), DistanceTo(Sprite))
// =========================================================================
#[test]
fn test_batch_19_broadcast_sync_and_sprite_interaction_blocks() {
    let mut runtime = setup_system_runtime();
    let main_name = "测试主角".to_string();

    let mut follower = snapx_runtime::Sprite::new("跟随者".to_string());
    follower.x = 300.0;
    follower.y = 400.0;
    // 为跟随者添加广播响应脚本: 收到 "靠近" -> 移动到 (0, 0)
    let move_instrs = vec![
        Instruction::GoTo(0.0, 0.0),
    ];
    let bytecode = snapx_runtime::bytecode::serialize_instructions(&move_instrs);
    follower.scripts.push(snapx_runtime::Script {
        id: "s_follow".to_string(),
        event_type: snapx_runtime::sprite::EventType::WhenMessageReceived("靠近".to_string()),
        bytecode,
    });
    runtime.add_sprite(follower);

    let instrs = vec![
        // 1. DistanceTo(Sprite)
        Instruction::DistanceTo(snapx_runtime::thread::DistanceTarget::Sprite("跟随者".to_string())),
        Instruction::StoreVar("init_dist".to_string()),

        // 2. Broadcast and Wait
        Instruction::Broadcast("靠近".to_string(), true),

        // 3. WaitFrame
        Instruction::WaitFrame,

        // 4. Touching(Sprite) -> 此时二者都在 (0,0)
        Instruction::Touching("跟随者".to_string()),
        Instruction::StoreVar("touch_res".to_string()),

        // 5. Wait
        Instruction::Wait(0.05),
    ];

    runtime.start_thread(Some(main_name.clone()), instrs);
    runtime.update(0.016);
    runtime.update(0.016);

    let init_dist = runtime.stage.variables.get("init_dist").unwrap().as_number();
    assert!((init_dist - 500.0).abs() < 1e-4);
    assert_eq!(runtime.stage.variables.get("touch_res").unwrap(), &Value::Boolean(true));
}

// =========================================================================
// 批次 20: 画笔色彩参数与高级设置五积木 (PenSetParam, PenChangeParam, PenSetTransparency, PenChangeTransparency, PenSetColor)
// =========================================================================
#[test]
fn test_batch_20_pen_color_params_and_transparency_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    let instrs = vec![
        // 1. 设置画笔色相 (PenParam::Color) 为 50 (黄绿色)
        Instruction::PushConst(Value::Number(50.0)),
        Instruction::PenSetParam(snapx_runtime::thread::PenParam::Color),

        // 2. 设置画笔饱和度 (PenParam::Saturation) 为 80
        Instruction::PushConst(Value::Number(80.0)),
        Instruction::PenSetParam(snapx_runtime::thread::PenParam::Saturation),

        // 3. 设置画笔亮度 (PenParam::Brightness) 为 90
        Instruction::PushConst(Value::Number(90.0)),
        Instruction::PenSetParam(snapx_runtime::thread::PenParam::Brightness),

        // 4. 设置画笔透明度为 30
        Instruction::PushConst(Value::Number(30.0)),
        Instruction::PenSetTransparency,

        // 5. 改变画笔透明度 +10 -> 变为 40 (alpha 应为 0.6)
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::PenChangeTransparency,
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    let sprite = runtime.get_sprite(&name).unwrap();
    assert_eq!(sprite.pen_hue, 50.0);
    assert_eq!(sprite.pen_saturation, 80.0);
    assert_eq!(sprite.pen_brightness, 90.0);
    assert_eq!(sprite.pen_transparency, 40.0);
    assert!((sprite.pen_color.a - 0.6).abs() < 1e-3);
}

// =========================================================================
// 批次 21: 角色与舞台属性侦测五积木 (AttributeOf x坐标/方向/造型名称, DaysSince2000, CurrentTime)
// =========================================================================
#[test]
fn test_batch_21_attribute_sensing_and_time_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    if let Some(s) = runtime.get_sprite_mut(&name) {
        s.x = 123.0;
        s.y = -45.0;
        s.direction = 45.0;
        s.costumes[0].name = "酷炫造型1".to_string();
        s.current_costume = 0;
    }

    let instrs = vec![
        // 1. 读取角色 x坐标
        Instruction::AttributeOf("x坐标".to_string(), name.clone()),
        Instruction::StoreVar("read_x".to_string()),

        // 2. 读取角色 方向
        Instruction::AttributeOf("方向".to_string(), name.clone()),
        Instruction::StoreVar("read_dir".to_string()),

        // 3. 读取角色 造型名称
        Instruction::AttributeOf("造型名称".to_string(), name.clone()),
        Instruction::StoreVar("read_costume".to_string()),

        // 4. 距2000年的天数
        Instruction::DaysSince2000,
        Instruction::StoreVar("read_days".to_string()),

        // 5. 当前年份
        Instruction::CurrentTime("year".to_string()),
        Instruction::StoreVar("read_year".to_string()),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    assert_eq!(runtime.stage.variables.get("read_x").unwrap(), &Value::Number(123.0));
    assert_eq!(runtime.stage.variables.get("read_dir").unwrap(), &Value::Number(45.0));
    assert_eq!(runtime.stage.variables.get("read_costume").unwrap(), &Value::String("酷炫造型1".to_string()));

    let days = runtime.stage.variables.get("read_days").unwrap().as_number();
    assert!(days > 8000.0); // 2000年之后至少8000多天

    let year = runtime.stage.variables.get("read_year").unwrap().as_number();
    assert!(year >= 2024.0);
}

// =========================================================================
// 批次 22: 音乐与节拍控制五积木 (MusicSetTempo, MusicChangeTempo, MusicGetTempo, MusicSetInstrument, MusicPlayNote)
// =========================================================================
#[test]
fn test_batch_22_music_and_tempo_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    let instrs = vec![
        // 1. 设置节拍为 120
        Instruction::PushConst(Value::Number(120.0)),
        Instruction::MusicSetTempo(0.0),

        // 2. 改变节拍 +20 -> 140
        Instruction::PushConst(Value::Number(20.0)),
        Instruction::MusicChangeTempo(0.0),

        // 3. 读取当前节拍
        Instruction::MusicGetTempo,
        Instruction::StoreVar("current_bpm".to_string()),

        // 4. 设置乐器
        Instruction::PushConst(Value::Number(2.0)), // 电钢琴
        Instruction::MusicSetInstrument(0.0),

        // 5. 演奏音符 (Note 60, 0.5拍)
        Instruction::MusicPlayNote(60.0, 0.5),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    assert_eq!(runtime.tempo, 140.0);
    assert_eq!(runtime.stage.variables.get("current_bpm").unwrap(), &Value::Number(140.0));
}

// =========================================================================
// 批次 23: 视频侦测与环境扩展五积木 (VideoSetState(on), VideoSetState(off), VideoSetTransparency, Loudness, Username)
// =========================================================================
#[test]
fn test_batch_23_video_sensing_and_environment_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    let instrs = vec![
        // 1. 开启视频
        Instruction::VideoSetState("on".to_string()),

        // 2. 设置视频透明度 75
        Instruction::PushConst(Value::Number(75.0)),
        Instruction::VideoSetTransparency(0.0),

        // 3. 读取响度
        Instruction::Loudness,
        Instruction::StoreVar("loudness_val".to_string()),

        // 4. 读取用户名
        Instruction::Username,
        Instruction::StoreVar("user_val".to_string()),

        // 5. 切换视频为 on-flipped
        Instruction::VideoSetState("on-flipped".to_string()),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    assert_eq!(runtime.video_state, "on-flipped");
    assert_eq!(runtime.video_transparency, 75.0);
    assert_eq!(runtime.stage.variables.get("loudness_val").unwrap(), &Value::Number(0.0));
    assert_eq!(runtime.stage.variables.get("user_val").unwrap(), &Value::String("SnapX User".to_string()));
}

// =========================================================================
// 批次 24: 运动模式与音效控制五积木 (SetRotationStyle, SetVolume, ChangeVolume, ClearSoundEffects, SetSoundEffect)
// =========================================================================
#[test]
fn test_batch_24_rotation_style_and_sound_effects_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    let instrs = vec![
        // 1. 设置旋转方式为 LeftRight
        Instruction::SetRotationStyle(snapx_runtime::sprite::RotationStyle::LeftRight),

        // 2. 设置音量为 85
        Instruction::PushConst(Value::Number(85.0)),
        Instruction::SetVolume(0.0),

        // 3. 改变音量 -15 -> 70
        Instruction::PushConst(Value::Number(-15.0)),
        Instruction::ChangeVolume(0.0),

        // 4. 设置音效 pitch = 10
        Instruction::SetSoundEffect("pitch".to_string(), 10.0),

        // 5. 清除音效
        Instruction::ClearSoundEffects,
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    let sprite = runtime.get_sprite(&name).unwrap();
    assert_eq!(sprite.rotation_style, snapx_runtime::sprite::RotationStyle::LeftRight);
    assert_eq!(sprite.volume, 70.0);
    assert_eq!(runtime.audio.master_volume, 70.0);
}

// =========================================================================
// 批次 25: 交互问答与拖动属性五积木 (Ask, GetAnswer, SetDragMode, MathOp("e^"), MathOp("10^"))
// =========================================================================
#[test]
fn test_batch_25_ask_answer_and_advanced_math_blocks() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();
    runtime.answer = "42".to_string();

    let instrs = vec![
        // 1. 询问 "你的名字？"
        Instruction::Ask("你的名字？".to_string()),

        // 2. 读取回答存入变量
        Instruction::GetAnswer,
        Instruction::StoreVar("ans".to_string()),

        // 3. 设置拖动模式为 false
        Instruction::SetDragMode(false),

        // 4. 数学运算 e^1
        Instruction::PushConst(Value::Number(1.0)),
        Instruction::MathOp("e ^".to_string()),
        Instruction::StoreVar("e_val".to_string()),

        // 5. 数学运算 10^2
        Instruction::PushConst(Value::Number(2.0)),
        Instruction::MathOp("10 ^".to_string()),
        Instruction::StoreVar("ten_squared".to_string()),
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);
    for thread in &mut runtime.threads {
        if thread.state == snapx_runtime::thread::ThreadState::WaitingForAnswer {
            thread.state = snapx_runtime::thread::ThreadState::Running;
            thread.advance();
        }
    }
    runtime.update(0.016);

    let sprite = runtime.get_sprite(&name).unwrap();
    assert_eq!(sprite.speech_bubble.as_deref(), Some("你的名字？"));
    assert_eq!(sprite.draggable, false);
    assert_eq!(runtime.stage.variables.get("ans").unwrap(), &Value::String("42".to_string()));

    let e_val = runtime.stage.variables.get("e_val").unwrap().as_number();
    assert!((e_val - std::f64::consts::E).abs() < 1e-4);

    let ten_sq = runtime.stage.variables.get("ten_squared").unwrap().as_number();
    assert_eq!(ten_sq, 100.0);
}

// =========================================================================
// 批次 26: 综合实战验证：N边形交互提问、字符串逗号解析与画笔绘制擦除全流程
// =========================================================================
#[test]
fn test_batch_26_polygon_draw_interactive_scenario() {
    let mut runtime = setup_system_runtime();
    let name = "测试主角".to_string();

    // 模拟用户输入: "6,蓝,1" (6边形, 蓝色, 绘制后擦除)
    runtime.answer = "6，蓝，1".to_string();

    // 在角色上注册解析与绘制流程
    let instrs = vec![
        // 1. 全部擦除并提问
        Instruction::PenClear,
        Instruction::Ask("请输入：边数，颜色，参数(0不擦除/1擦除)".to_string()),

        // 2. 读取回答
        Instruction::GetAnswer,
        Instruction::StoreVar("用户回答".to_string()),

        // 3. 解析字符串 (通过 LetterOf 提取字符)
        // 字符 1: 边数
        Instruction::PushConst(Value::Number(1.0)),
        Instruction::LoadVar("用户回答".to_string()),
        Instruction::LetterOf,
        Instruction::StoreVar("边数".to_string()),

        // 字符 3: 颜色
        Instruction::PushConst(Value::Number(3.0)),
        Instruction::LoadVar("用户回答".to_string()),
        Instruction::LetterOf,
        Instruction::StoreVar("颜色名".to_string()),

        // 字符 5: 是否擦除参数
        Instruction::PushConst(Value::Number(5.0)),
        Instruction::LoadVar("用户回答".to_string()),
        Instruction::LetterOf,
        Instruction::StoreVar("是否擦除".to_string()),

        // 4. 设置画笔颜色并落笔
        Instruction::LoadVar("颜色名".to_string()),
        Instruction::PenSetColor,
        Instruction::PushConst(Value::Number(3.0)),
        Instruction::PenSetSize,
        Instruction::PenDown,

        // 5. 循环绘制 6 次 (每次移动 30 步，旋转 360/6 = 60 度)
        Instruction::StartRepeat(6),
        Instruction::PushConst(Value::Number(30.0)),
        Instruction::Move(0.0),
        Instruction::PushConst(Value::Number(60.0)),
        Instruction::Turn(0.0),
        Instruction::EndLoop,

        Instruction::PenUp,

        // 6. 条件判断: 如果 是否擦除 == 1，则擦除画笔
        Instruction::LoadVar("是否擦除".to_string()),
        Instruction::PushConst(Value::Number(1.0)),
        Instruction::Equal,
        Instruction::JumpIfFalse(31), // 跳转到结尾
        Instruction::PenClear,
    ];

    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);
    for thread in &mut runtime.threads {
        if thread.state == snapx_runtime::thread::ThreadState::WaitingForAnswer {
            thread.state = snapx_runtime::thread::ThreadState::Running;
            thread.advance();
        }
    }
    runtime.update(0.016);

    let sprite = runtime.get_sprite(&name).unwrap();
    assert_eq!(runtime.stage.variables.get("边数").unwrap(), &Value::String("6".to_string()));
    assert_eq!(runtime.stage.variables.get("颜色名").unwrap(), &Value::String("蓝".to_string()));
    assert_eq!(runtime.stage.variables.get("是否擦除").unwrap(), &Value::String("1".to_string()));
    // 蓝色对应的 RGBA
    assert_eq!(sprite.pen_color.b, 1.0);
    // 最终清空画笔成功
    assert_eq!(runtime.stage.pen_trails.len(), 0);
}




