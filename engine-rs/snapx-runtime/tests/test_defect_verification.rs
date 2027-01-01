use snapx_runtime::{
    runtime::Runtime,
    stage::Stage,
    sprite::Sprite,
    thread::Instruction,
    value::Value,
};

#[test]
fn verify_defect_1_zero_move_execution() {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let mut sprite = Sprite::new("猫".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;
    sprite.direction = 90.0;
    runtime.add_sprite(sprite);

    let instructions = vec![
        Instruction::Move(0.0), // 移动 0 步
    ];

    runtime.start_thread(Some("猫".to_string()), instructions);
    runtime.update(0.016);

    let sprite = runtime.get_sprite("猫").unwrap();
    println!("角色坐标: ({}, {})", sprite.x, sprite.y);
    assert_eq!(sprite.x, 0.0, "移动0步后坐标应保持为0");
}

#[test]
fn verify_defect_2_size_negative_clamped() {
    // 验证缺陷 2 修复: ChangeSize 下限钳制为 5.0
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let mut sprite = Sprite::new("猫".to_string());
    sprite.size = 10.0;
    runtime.add_sprite(sprite);

    let instructions = vec![
        Instruction::ChangeSize(-20.0), // 减小 20，最小钳制在 5%
    ];

    runtime.start_thread(Some("猫".to_string()), instructions);
    runtime.update(0.016);

    let current_size = runtime.get_sprite("猫").unwrap().size;
    println!("改变大小后的 size: {}", current_size);
    assert_eq!(current_size, 5.0, "size 应被钳制在 5.0 以上");
}

#[test]
fn verify_defect_3_single_axis_change_records_pen_trail() {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let mut sprite = Sprite::new("猫".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;
    sprite.pen_down = true; // 落笔状态
    runtime.add_sprite(sprite);

    let instructions = vec![
        Instruction::ChangeX(50.0), // 改变 X 坐标
    ];

    runtime.start_thread(Some("猫".to_string()), instructions);
    runtime.update(0.016);

    println!("画笔轨迹段数: {}", runtime.stage.pen_trails.len());
    assert_eq!(runtime.stage.pen_trails.len(), 1, "ChangeX 期间落笔应记录画笔轨迹！");
}

#[test]
fn verify_defect_4_string_add_coercion_failure() {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let instructions = vec![
        Instruction::PushConst(Value::String("得分: ".to_string())),
        Instruction::PushConst(Value::Number(100.0)),
        Instruction::Add,
    ];

    let thread_id = runtime.start_thread(None, instructions);
    runtime.update(0.016);

    let thread = runtime.threads.iter().find(|t| t.id == thread_id);
    if let Some(t) = thread {
        let result = t.stack.last().cloned().unwrap();
        println!("'得分: ' + 100 运算结果: {:?}", result);
        assert!(result.equals(&Value::Number(100.0)));
    }
}
