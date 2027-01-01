use snapx_runtime::{
    Runtime, Stage, Sprite,
    thread::Instruction,
};

/// 辅助函数：创建处于原点、朝向 90 度的测试角色
fn setup_motion_sprite() -> (Runtime, String) {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let mut sprite = Sprite::new("MotionCat".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;
    sprite.direction = 90.0;
    runtime.add_sprite(sprite);
    (runtime, "MotionCat".to_string())
}

#[test]
fn test_motion_block_01_move_steps_multi_angles() {
    let (mut runtime, name) = setup_motion_sprite();

    // 1. 朝 90度（向右）移动 10 步 -> (10.0, 0.0)
    let instrs1 = vec![Instruction::Move(10.0)];
    runtime.start_thread(Some(name.clone()), instrs1);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    println!("[Motion:Move 90°] x={:.4}, y={:.4}", s.x, s.y);
    assert!((s.x - 10.0).abs() < 1e-6);
    assert!(s.y.abs() < 1e-6);

    // 2. 朝 0度（向上）移动 20 步 -> (10.0, 20.0)
    let instrs2 = vec![
        Instruction::PointInDirection(0.0),
        Instruction::Move(20.0),
    ];
    runtime.start_thread(Some(name.clone()), instrs2);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    println!("[Motion:Move 0°] x={:.4}, y={:.4}", s.x, s.y);
    assert!((s.x - 10.0).abs() < 1e-6);
    assert!((s.y - 20.0).abs() < 1e-6);

    // 3. 朝 180度（向下）移动 10 步 -> (10.0, 10.0)
    let instrs3 = vec![
        Instruction::PointInDirection(180.0),
        Instruction::Move(10.0),
    ];
    runtime.start_thread(Some(name.clone()), instrs3);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    println!("[Motion:Move 180°] x={:.4}, y={:.4}", s.x, s.y);
    assert!((s.x - 10.0).abs() < 1e-6);
    assert!((s.y - 10.0).abs() < 1e-6);

    // 4. 朝 -90度（向左）移动 15 步 -> (-5.0, 10.0)
    let instrs4 = vec![
        Instruction::PointInDirection(-90.0),
        Instruction::Move(15.0),
    ];
    runtime.start_thread(Some(name.clone()), instrs4);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    println!("[Motion:Move -90°] x={:.4}, y={:.4}", s.x, s.y);
    assert!((s.x - (-5.0)).abs() < 1e-6);
    assert!((s.y - 10.0).abs() < 1e-6);

    // 5. 负数步长移动（倒退移动）：向左面向，移动 -10 步 -> 向右倒退 -> (5.0, 10.0)
    let instrs5 = vec![
        Instruction::Move(-10.0),
    ];
    runtime.start_thread(Some(name.clone()), instrs5);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    println!("[Motion:Move Negative] x={:.4}, y={:.4}", s.x, s.y);
    assert!((s.x - 5.0).abs() < 1e-6);
    assert!((s.y - 10.0).abs() < 1e-6);
}

#[test]
fn test_motion_block_02_turn_normalization() {
    let (mut runtime, name) = setup_motion_sprite();

    // 初始 90度，右转 100度 -> 190度 -> 规范化为 -170度
    let instrs1 = vec![Instruction::Turn(100.0)];
    runtime.start_thread(Some(name.clone()), instrs1);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    println!("[Motion:Turn Right] direction={}", s.direction);
    assert!((s.direction - (-170.0)).abs() < 1e-6);

    // 从 -170度 左转 720度 -> 保持 -170度
    let instrs2 = vec![Instruction::Turn(-720.0)];
    runtime.start_thread(Some(name.clone()), instrs2);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    println!("[Motion:Turn 720°] direction={}", s.direction);
    assert!((s.direction - (-170.0)).abs() < 1e-6);
}

#[test]
fn test_motion_block_03_point_towards_coordinates() {
    let (mut runtime, name) = setup_motion_sprite();

    // 角色在 (0, 0)，面向 (0, 100) -> 正上方 -> 应为 0 度
    {
        let sprite = runtime.get_sprite_mut(&name).unwrap();
        sprite.point_towards(0.0, 100.0);
        assert!((sprite.direction - 0.0).abs() < 1e-6, "面向正上方应为0度");
    }

    // 角色在 (0, 0)，面向 (100, 0) -> 正右方 -> 应为 90 度
    {
        let sprite = runtime.get_sprite_mut(&name).unwrap();
        sprite.point_towards(100.0, 0.0);
        assert!((sprite.direction - 90.0).abs() < 1e-6, "面向正右方应为90度");
    }

    // 角色在 (0, 0)，面向 (0, -100) -> 正下方 -> 应为 180 度
    {
        let sprite = runtime.get_sprite_mut(&name).unwrap();
        sprite.point_towards(0.0, -100.0);
        assert!((sprite.direction - 180.0).abs() < 1e-6, "面向正下方应为180度");
    }

    // 角色在 (0, 0)，面向 (-100, 0) -> 正左方 -> 应为 -90 度
    {
        let sprite = runtime.get_sprite_mut(&name).unwrap();
        sprite.point_towards(-100.0, 0.0);
        assert!((sprite.direction - (-90.0)).abs() < 1e-6, "面向正左方应为-90度");
    }
}

#[test]
fn test_motion_block_04_set_and_change_xy_with_pen() {
    let (mut runtime, name) = setup_motion_sprite();

    // 落笔状态下测试单轴移动
    let instrs = vec![
        Instruction::PenDown,
        Instruction::SetX(100.0),
        Instruction::ChangeY(50.0),
        Instruction::SetY(-20.0),
        Instruction::ChangeX(-30.0),
    ];
    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    let s = runtime.get_sprite(&name).unwrap();
    println!("[Motion:Set/Change XY] 最终坐标: ({}, {})", s.x, s.y);
    assert_eq!(s.x, 70.0);
    assert_eq!(s.y, -20.0);

    // 检查画笔轨迹数量与每段起止点
    println!("[Motion:Pen Trails] 生成线段数: {}", runtime.stage.pen_trails.len());
    assert_eq!(runtime.stage.pen_trails.len(), 4, "落笔移动4次应生成4条线段");
    assert_eq!((runtime.stage.pen_trails[0].x1, runtime.stage.pen_trails[0].y1), (0.0, 0.0));
    assert_eq!((runtime.stage.pen_trails[0].x2, runtime.stage.pen_trails[0].y2), (100.0, 0.0));
    assert_eq!((runtime.stage.pen_trails[1].x1, runtime.stage.pen_trails[1].y1), (100.0, 0.0));
    assert_eq!((runtime.stage.pen_trails[1].x2, runtime.stage.pen_trails[1].y2), (100.0, 50.0));
    assert_eq!((runtime.stage.pen_trails[2].x1, runtime.stage.pen_trails[2].y1), (100.0, 50.0));
    assert_eq!((runtime.stage.pen_trails[2].x2, runtime.stage.pen_trails[2].y2), (100.0, -20.0));
    assert_eq!((runtime.stage.pen_trails[3].x1, runtime.stage.pen_trails[3].y1), (100.0, -20.0));
    assert_eq!((runtime.stage.pen_trails[3].x2, runtime.stage.pen_trails[3].y2), (70.0, -20.0));
}

#[test]
fn test_motion_block_05_bounce_on_edge_all_boundaries() {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let sprite = Sprite::new("BounceSprite".to_string());
    runtime.add_sprite(sprite);

    // 1. 右边缘 (x = 240, direction = 45°) -> 遇到右边缘反弹 -> direction 变为 -45°
    {
        let s = runtime.get_sprite_mut("BounceSprite").unwrap();
        s.x = 240.0;
        s.y = 0.0;
        s.direction = 45.0;
    }
    runtime.start_thread(Some("BounceSprite".to_string()), vec![Instruction::BounceOnEdge]);
    runtime.update(0.016);
    let s = runtime.get_sprite("BounceSprite").unwrap();
    println!("[Bounce:Right] direction={}", s.direction);
    assert_eq!(s.direction, -45.0);

    // 2. 上边缘 (y = 180, direction = 45°) -> 遇到上边缘反弹 -> direction 变为 135°
    {
        let s = runtime.get_sprite_mut("BounceSprite").unwrap();
        s.x = 0.0;
        s.y = 180.0;
        s.direction = 45.0;
    }
    runtime.start_thread(Some("BounceSprite".to_string()), vec![Instruction::BounceOnEdge]);
    runtime.update(0.016);
    let s = runtime.get_sprite("BounceSprite").unwrap();
    println!("[Bounce:Top] direction={}", s.direction);
    assert_eq!(s.direction, 135.0);
}
