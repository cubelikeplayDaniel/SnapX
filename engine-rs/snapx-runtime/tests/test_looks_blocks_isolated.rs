use snapx_runtime::{
    Runtime, Stage, Sprite,
    thread::{Instruction, EffectType},
    sprite::Costume,
};

fn setup_looks_sprite() -> (Runtime, String) {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let mut sprite = Sprite::new("LooksCat".to_string());
    sprite.size = 100.0;
    sprite.visible = true;

    // 添加两个测试造型
    sprite.costumes.push(Costume {
        name: "costume1".to_string(),
        asset_id: "id_1".to_string(),
        data_format: snapx_runtime::sprite::ImageFormat::SVG,
        bitmap_resolution: 1,
        rotation_center_x: 24.0,
        rotation_center_y: 24.0,
        texture: None,
    });
    sprite.costumes.push(Costume {
        name: "costume2".to_string(),
        asset_id: "id_2".to_string(),
        data_format: snapx_runtime::sprite::ImageFormat::SVG,
        bitmap_resolution: 1,
        rotation_center_x: 24.0,
        rotation_center_y: 24.0,
        texture: None,
    });

    runtime.add_sprite(sprite);
    (runtime, "LooksCat".to_string())
}

#[test]
fn test_looks_block_01_speech_and_thought_bubbles() {
    let (mut runtime, name) = setup_looks_sprite();

    // 说话测试
    let instrs1 = vec![Instruction::Say("Hello World!".to_string(), None)];
    runtime.start_thread(Some(name.clone()), instrs1);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    println!("[Looks:Say] bubble={:?}", s.speech_bubble);
    assert_eq!(s.speech_bubble, Some("Hello World!".to_string()));

    // 思考测试
    let instrs2 = vec![Instruction::Think("Thinking hard...".to_string(), None)];
    runtime.start_thread(Some(name.clone()), instrs2);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    println!("[Looks:Think] bubble={:?}", s.thought_bubble);
    assert_eq!(s.thought_bubble, Some("Thinking hard...".to_string()));
}

#[test]
fn test_looks_block_02_visibility_and_costume_switching() {
    let (mut runtime, name) = setup_looks_sprite();

    // 隐藏、切换下一个造型
    let instrs = vec![
        Instruction::Hide,
        Instruction::NextCostume,
    ];
    runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    println!("[Looks:Hide & Costume] visible={}, costume_index={}", s.visible, s.current_costume);
    assert_eq!(s.visible, false);
    assert_eq!(s.current_costume, 1, "NextCostume 应从 0 变到 1");

    // 再次 NextCostume 应该循环回 0，并显示
    let instrs2 = vec![
        Instruction::NextCostume,
        Instruction::Show,
    ];
    runtime.start_thread(Some(name.clone()), instrs2);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    println!("[Looks:Show & Loop Costume] visible={}, costume_index={}", s.visible, s.current_costume);
    assert_eq!(s.visible, true);
    assert_eq!(s.current_costume, 0, "Costume 应该循环回到第 0 项");
}

#[test]
fn test_looks_block_03_size_clamping_and_scaling() {
    let (mut runtime, name) = setup_looks_sprite();

    // 1. 设置大小为 150%
    let instrs1 = vec![Instruction::SetSize(150.0)];
    runtime.start_thread(Some(name.clone()), instrs1);
    runtime.update(0.016);
    assert_eq!(runtime.get_sprite(&name).unwrap().size, 150.0);

    // 2. 改变大小 -200%，应受到下限 5% 的钳制
    let instrs2 = vec![Instruction::ChangeSize(-200.0)];
    runtime.start_thread(Some(name.clone()), instrs2);
    runtime.update(0.016);
    let size = runtime.get_sprite(&name).unwrap().size;
    println!("[Looks:Size Clamp] size={}", size);
    assert_eq!(size, 5.0, "大小下限必须被钳制为 5.0");
}

#[test]
fn test_looks_block_04_graphic_effects_ranges_and_clearing() {
    let (mut runtime, name) = setup_looks_sprite();

    // 1. 设置虚像特效 80，亮度 50，颜色 250 (应取模 200 -> 50)
    let instrs1 = vec![
        Instruction::SetEffect(EffectType::Ghost, 80.0),
        Instruction::SetEffect(EffectType::Brightness, 50.0),
        Instruction::SetEffect(EffectType::Color, 250.0),
    ];
    runtime.start_thread(Some(name.clone()), instrs1);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    println!("[Looks:Effects] ghost={}, brightness={}, color={}",
        s.effects.ghost, s.effects.brightness, s.effects.color);
    assert_eq!(s.effects.ghost, 80.0);
    assert_eq!(s.effects.brightness, 50.0);
    assert_eq!(s.effects.color, 50.0, "颜色特效 250 % 200 应为 50.0");

    // 2. 清除全部图形特效
    let instrs2 = vec![Instruction::ClearEffects];
    runtime.start_thread(Some(name.clone()), instrs2);
    runtime.update(0.016);
    let s = runtime.get_sprite(&name).unwrap();
    assert_eq!(s.effects.ghost, 0.0);
    assert_eq!(s.effects.brightness, 0.0);
    assert_eq!(s.effects.color, 0.0);
}

#[test]
fn test_looks_block_05_layer_ordering() {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let mut s1 = Sprite::new("S1".to_string());
    s1.layer_order = 1;
    let mut s2 = Sprite::new("S2".to_string());
    s2.layer_order = 2;
    let mut s3 = Sprite::new("S3".to_string());
    s3.layer_order = 3;

    runtime.add_sprite(s1);
    runtime.add_sprite(s2);
    runtime.add_sprite(s3);

    // 将 S1 移到最前 (GoToFront) -> layer_order 应大于现有的最大值 3
    let instrs = vec![Instruction::GoToFront];
    runtime.start_thread(Some("S1".to_string()), instrs);
    runtime.update(0.016);

    let s1 = runtime.get_sprite("S1").unwrap();
    println!("[Looks:Layer] S1 layer_order={}", s1.layer_order);
    assert!(s1.layer_order >= 3, "S1 移到最前后的 layer_order 应当 >= 3");
}
