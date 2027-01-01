use snapx_runtime::{
    runtime::Runtime,
    stage::Stage,
    sprite::Sprite,
    thread::{Instruction, EffectType},
    value::Value,
};

/// 辅助工具：创建一个带测试角色的标准运行时，并在单帧内更新
fn create_test_env() -> (Runtime, String) {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let mut sprite = Sprite::new("测试角色".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;
    sprite.direction = 90.0;
    sprite.size = 100.0;
    sprite.visible = true;
    runtime.add_sprite(sprite);
    (runtime, "测试角色".to_string())
}

// ==========================================
// 1. 运动类功能块测试 (Motion Blocks)
// ==========================================
#[test]
fn test_motion_move_and_turn() {
    let (mut runtime, sprite_name) = create_test_env();

    // 测试 移动(10)、右转(90)、左转(45)、面向方向(180)
    let instrs = vec![
        Instruction::Move(10.0),
        Instruction::Turn(90.0),
        Instruction::Turn(-45.0),
        Instruction::PointInDirection(180.0),
    ];
    runtime.start_thread(Some(sprite_name.clone()), instrs);
    runtime.update(0.016);

    let sprite = runtime.get_sprite(&sprite_name).unwrap();
    println!("[运动-移动与转向] 最终坐标: ({}, {}), 方向: {}", sprite.x, sprite.y, sprite.direction);
    assert_eq!(sprite.x, 10.0);
    assert_eq!(sprite.direction, 180.0);
}

#[test]
fn test_motion_position_set_and_change() {
    let (mut runtime, sprite_name) = create_test_env();

    // 测试 SetX, SetY, ChangeX, ChangeY, GoTo
    let instrs = vec![
        Instruction::SetX(100.0),
        Instruction::SetY(50.0),
        Instruction::ChangeX(-20.0),
        Instruction::ChangeY(10.0),
        Instruction::GoTo(0.0, 0.0),
    ];
    runtime.start_thread(Some(sprite_name.clone()), instrs);
    runtime.update(0.016);

    let sprite = runtime.get_sprite(&sprite_name).unwrap();
    println!("[运动-坐标设定] 最终坐标: ({}, {})", sprite.x, sprite.y);
    assert_eq!(sprite.x, 0.0);
    assert_eq!(sprite.y, 0.0);
}

#[test]
fn test_motion_bounce_on_edge() {
    let (mut runtime, sprite_name) = create_test_env();
    {
        let sprite = runtime.get_sprite_mut(&sprite_name).unwrap();
        sprite.x = 240.0; // 处于右边界
        sprite.direction = 90.0;
    }

    let instrs = vec![
        Instruction::BounceOnEdge,
    ];
    runtime.start_thread(Some(sprite_name.clone()), instrs);
    runtime.update(0.016);

    let sprite = runtime.get_sprite(&sprite_name).unwrap();
    println!("[运动-边缘反弹] 反弹后方向: {}", sprite.direction);
    assert_eq!(sprite.direction, -90.0);
}

// ==========================================
// 2. 外观类功能块测试 (Looks Blocks)
// ==========================================
#[test]
fn test_looks_visibility_and_size() {
    let (mut runtime, sprite_name) = create_test_env();

    let instrs = vec![
        Instruction::Hide,
        Instruction::ChangeSize(20.0),
        Instruction::SetSize(150.0),
        Instruction::Show,
    ];
    runtime.start_thread(Some(sprite_name.clone()), instrs);
    runtime.update(0.016);

    let sprite = runtime.get_sprite(&sprite_name).unwrap();
    println!("[外观-可见性与大小] 可见: {}, 大小: {}", sprite.visible, sprite.size);
    assert_eq!(sprite.visible, true);
    assert_eq!(sprite.size, 150.0);
}

#[test]
fn test_looks_effects_and_clear() {
    let (mut runtime, sprite_name) = create_test_env();

    let instrs = vec![
        Instruction::SetEffect(EffectType::Color, 50.0),
        Instruction::ChangeEffect(EffectType::Ghost, 25.0),
        Instruction::ClearEffects,
    ];
    runtime.start_thread(Some(sprite_name.clone()), instrs);
    runtime.update(0.016);

    let sprite = runtime.get_sprite(&sprite_name).unwrap();
    println!("[外观-图形特效] 清除后颜色特效: {}, 虚像特效: {}", sprite.effects.color, sprite.effects.ghost);
    assert_eq!(sprite.effects.color, 0.0);
    assert_eq!(sprite.effects.ghost, 0.0);
}

// ==========================================
// 3. 画笔类功能块测试 (Pen Blocks)
// ==========================================
#[test]
fn test_pen_down_up_and_color() {
    let (mut runtime, sprite_name) = create_test_env();

    let instrs = vec![
        Instruction::PenDown,
        Instruction::PushConst(Value::Number(0xFF0000 as f64)),
        Instruction::PenSetColor,
        Instruction::PushConst(Value::Number(5.0)),
        Instruction::PenSetSize,
        Instruction::Move(20.0),
        Instruction::PenUp,
        Instruction::Move(20.0), // 抬笔移动不应生成新轨迹
    ];
    runtime.start_thread(Some(sprite_name.clone()), instrs);
    runtime.update(0.016);

    println!("[画笔-绘制轨迹] 生成画笔线段数: {}", runtime.stage.pen_trails.len());
    assert_eq!(runtime.stage.pen_trails.len(), 1);
    let trail = &runtime.stage.pen_trails[0];
    assert_eq!(trail.x1, 0.0);
    assert_eq!(trail.x2, 20.0);
    assert_eq!(trail.size, 5.0);
}

// ==========================================
// 4. 变量与列表功能块测试 (Variable & List Blocks)
// ==========================================
#[test]
fn test_variables_global_and_local() {
    let (mut runtime, sprite_name) = create_test_env();

    let instrs = vec![
        Instruction::PushConst(Value::Number(42.0)),
        Instruction::StoreVar("全局得分".to_string()),
        Instruction::PushConst(Value::Number(100.0)),
        Instruction::StoreLocal("局部临时".to_string()),
    ];
    runtime.start_thread(Some(sprite_name.clone()), instrs);
    runtime.update(0.016);

    let global_val = runtime.stage.variables.get("全局得分").unwrap();
    println!("[变量-全局与局部] 全局得分: {:?}", global_val);
    assert!(global_val.equals(&Value::Number(42.0)));
}

#[test]
fn test_list_crud_operations() {
    let (mut runtime, sprite_name) = create_test_env();
    // 初始化一个空列表
    runtime.stage.variables.insert("背包".to_string(), Value::List(Vec::new()));

    let instrs = vec![
        Instruction::PushConst(Value::String("金币".to_string())),
        Instruction::ListAdd("背包".to_string()),
        Instruction::PushConst(Value::String("宝剑".to_string())),
        Instruction::ListAdd("背包".to_string()),
        Instruction::PushConst(Value::String("药水".to_string())),
        Instruction::ListInsert("背包".to_string(), 1), // 插入到第1项
    ];
    runtime.start_thread(Some(sprite_name.clone()), instrs);
    runtime.update(0.016);

    if let Some(Value::List(list)) = runtime.stage.variables.get("背包") {
        println!("[列表-CRUD] 列表长度: {}, 内容: {:?}", list.len(), list);
        assert_eq!(list.len(), 3);
        assert!(list[0].equals(&Value::String("药水".to_string())));
        assert!(list[1].equals(&Value::String("金币".to_string())));
        assert!(list[2].equals(&Value::String("宝剑".to_string())));
    } else {
        panic!("列表 Backpack 未找到");
    }
}

// ==========================================
// 5. 运算类功能块测试 (Operators Blocks)
// ==========================================
#[test]
fn test_operators_math_and_logic() {
    let (mut runtime, _) = create_test_env();

    let instrs = vec![
        // (10 + 20) * 2
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::PushConst(Value::Number(20.0)),
        Instruction::Add,
        Instruction::PushConst(Value::Number(2.0)),
        Instruction::Mul,
        Instruction::StoreVar("计算结果".to_string()),
        // 10 > 5 && 3 < 4
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::PushConst(Value::Number(5.0)),
        Instruction::Greater,
        Instruction::PushConst(Value::Number(3.0)),
        Instruction::PushConst(Value::Number(4.0)),
        Instruction::Less,
        Instruction::And,
        Instruction::StoreVar("逻辑结果".to_string()),
    ];
    runtime.start_thread(None, instrs);
    runtime.update(0.016);

    let calc = runtime.stage.variables.get("计算结果").unwrap();
    let logic = runtime.stage.variables.get("逻辑结果").unwrap();
    println!("[运算-算术与逻辑] 计算结果: {:?}, 逻辑结果: {:?}", calc, logic);
    assert!(calc.equals(&Value::Number(60.0)));
    assert!(logic.equals(&Value::Boolean(true)));
}

// ==========================================
// 6. 控制流功能块测试 (Control Flow Blocks)
// ==========================================
#[test]
fn test_control_repeat_loop() {
    let (mut runtime, _) = create_test_env();
    runtime.stage.variables.insert("计数器".to_string(), Value::Number(0.0));

    // 重复 5 次: 计数器 += 1
    let instrs = vec![
        Instruction::StartRepeat(5),
        Instruction::LoadVar("计数器".to_string()),
        Instruction::PushConst(Value::Number(1.0)),
        Instruction::Add,
        Instruction::StoreVar("计数器".to_string()),
        Instruction::EndLoop,
    ];
    runtime.start_thread(None, instrs);
    // 执行足够多的帧直到循环结束
    for _ in 0..10 {
        runtime.update(0.016);
    }

    let count = runtime.stage.variables.get("计数器").unwrap();
    println!("[控制-循环] 计数器最终值: {:?}", count);
    assert!(count.equals(&Value::Number(5.0)));
}

#[test]
fn test_pen_stamp_and_clear_operation() {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let mut sprite = Sprite::new("StampSprite".to_string());
    sprite.x = 100.0;
    sprite.y = 50.0;
    sprite.direction = 45.0;
    sprite.size = 120.0;
    runtime.add_sprite(sprite);

    // 盖章 2 次并移动
    runtime.start_thread(Some("StampSprite".to_string()), vec![
        Instruction::PenStamp,
        Instruction::Move(50.0),
        Instruction::PenStamp,
    ]);
    runtime.update(0.016);

    assert_eq!(runtime.stage.pen_stamps.len(), 2);
    assert_eq!(runtime.stage.pen_stamps[0].x, 100.0);
    assert_eq!(runtime.stage.pen_stamps[0].y, 50.0);
    assert_eq!(runtime.stage.pen_stamps[0].direction, 45.0);
    assert_eq!(runtime.stage.pen_stamps[0].size, 120.0);

    // 全部擦除
    runtime.start_thread(Some("StampSprite".to_string()), vec![Instruction::PenClear]);
    runtime.update(0.016);
    assert_eq!(runtime.stage.pen_stamps.len(), 0);
    assert_eq!(runtime.stage.pen_trails.len(), 0);
}
