use snapx_runtime::{
    Runtime, Stage, Sprite,
    thread::{Instruction, EffectType},
};

#[test]
fn test_motion_blocks_output_verification() {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let mut sprite = Sprite::new("Cat".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;
    sprite.direction = 90.0;
    runtime.add_sprite(sprite);

    // 逐个测试 Motion 积木实际执行输出
    // 1. Move(10.0) -> (10.0, 0.0)
    runtime.start_thread(Some("Cat".to_string()), vec![Instruction::Move(10.0)]);
    runtime.update(0.016);
    assert_eq!(runtime.get_sprite("Cat").unwrap().x, 10.0);
    assert!((runtime.get_sprite("Cat").unwrap().y - 0.0).abs() < 1e-10, "y 坐标应接近 0.0");

    // 2. SetX(100.0) -> (100.0, 0.0)
    runtime.start_thread(Some("Cat".to_string()), vec![Instruction::SetX(100.0)]);
    runtime.update(0.016);
    assert_eq!(runtime.get_sprite("Cat").unwrap().x, 100.0);

    // 3. ChangeY(50.0) -> (100.0, 50.0)
    runtime.start_thread(Some("Cat".to_string()), vec![Instruction::ChangeY(50.0)]);
    runtime.update(0.016);
    assert_eq!(runtime.get_sprite("Cat").unwrap().y, 50.0);

    // 4. PointInDirection(180.0) -> 180.0
    runtime.start_thread(Some("Cat".to_string()), vec![Instruction::PointInDirection(180.0)]);
    runtime.update(0.016);
    assert_eq!(runtime.get_sprite("Cat").unwrap().direction, 180.0);

    // 5. Turn(90.0) -> 180 + 90 = 270 -> 规范化为 -90.0
    runtime.start_thread(Some("Cat".to_string()), vec![Instruction::Turn(90.0)]);
    runtime.update(0.016);
    assert_eq!(runtime.get_sprite("Cat").unwrap().direction, -90.0);

    println!("✓ Motion 积木逐块输出检验通过");
}

#[test]
fn test_looks_blocks_output_verification() {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let sprite = Sprite::new("Cat".to_string());
    runtime.add_sprite(sprite);

    // 1. Say
    runtime.start_thread(Some("Cat".to_string()), vec![Instruction::Say("喵喵".to_string(), None)]);
    runtime.update(0.016);
    assert_eq!(runtime.get_sprite("Cat").unwrap().speech_bubble, Some("喵喵".to_string()));

    // 2. SetSize & ChangeSize
    runtime.start_thread(Some("Cat".to_string()), vec![Instruction::SetSize(120.0), Instruction::ChangeSize(-10.0)]);
    runtime.update(0.016);
    assert_eq!(runtime.get_sprite("Cat").unwrap().size, 110.0);

    // 3. Effects
    runtime.start_thread(Some("Cat".to_string()), vec![
        Instruction::SetEffect(EffectType::Ghost, 40.0),
        Instruction::ChangeEffect(EffectType::Color, 30.0),
    ]);
    runtime.update(0.016);
    assert_eq!(runtime.get_sprite("Cat").unwrap().effects.ghost, 40.0);
    assert_eq!(runtime.get_sprite("Cat").unwrap().effects.color, 30.0);

    println!("✓ Looks 积木逐块输出检验通过");
}

#[test]
fn test_operator_blocks_output_verification() {
    use snapx_runtime::value::Value;

    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let sprite = Sprite::new("Cat".to_string());
    runtime.add_sprite(sprite);

    // 1. 算术运算: 5 + 3 = 8
    runtime.start_thread(Some("Cat".to_string()), vec![
        Instruction::PushConst(Value::Number(5.0)),
        Instruction::PushConst(Value::Number(3.0)),
        Instruction::Add,
        Instruction::StoreVar("result1".to_string()),
    ]);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("result1").unwrap(), &Value::Number(8.0));

    // 2. Scratch 弱类型比较: "42" == 42.0 应为 true
    runtime.start_thread(Some("Cat".to_string()), vec![
        Instruction::PushConst(Value::String("42".to_string())),
        Instruction::PushConst(Value::Number(42.0)),
        Instruction::Equal,
        Instruction::StoreVar("result2".to_string()),
    ]);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("result2").unwrap(), &Value::Boolean(true));

    // 3. 字符串拼接: "Hello" + "World" = "HelloWorld"
    runtime.start_thread(Some("Cat".to_string()), vec![
        Instruction::PushConst(Value::String("Hello".to_string())),
        Instruction::PushConst(Value::String("World".to_string())),
        Instruction::StringJoin,
        Instruction::StoreVar("result3".to_string()),
    ]);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("result3").unwrap(), &Value::String("HelloWorld".to_string()));

    // 4. 欧几里得模运算: -1 % 5 = 4
    runtime.start_thread(Some("Cat".to_string()), vec![
        Instruction::PushConst(Value::Number(-1.0)),
        Instruction::PushConst(Value::Number(5.0)),
        Instruction::Mod,
        Instruction::StoreVar("result4".to_string()),
    ]);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("result4").unwrap(), &Value::Number(4.0));

    println!("✓ Operator 积木逐块输出检验通过");
}

#[test]
fn test_data_blocks_output_verification() {
    use snapx_runtime::value::Value;

    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let sprite = Sprite::new("Cat".to_string());
    runtime.add_sprite(sprite);

    // 1. 变量读写与自增
    runtime.start_thread(Some("Cat".to_string()), vec![
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::StoreVar("score".to_string()),
        Instruction::LoadVar("score".to_string()),
        Instruction::PushConst(Value::Number(5.0)),
        Instruction::Add,
        Instruction::StoreVar("score".to_string()),
    ]);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("score").unwrap(), &Value::Number(15.0));

    // 2. 列表 1-based 下标插入与读取
    runtime.stage.lists.insert("items".to_string(), vec![Value::String("A".to_string()), Value::String("B".to_string())]);
    runtime.start_thread(Some("Cat".to_string()), vec![
        Instruction::ListGet("items".to_string(), snapx_runtime::thread::ListIndex::Index(1)),
        Instruction::StoreVar("first_item".to_string()),
    ]);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("first_item").unwrap(), &Value::String("A".to_string()));

    println!("✓ Data 积木逐块输出检验通过");
}

#[test]
fn test_pen_blocks_output_verification() {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let mut sprite = Sprite::new("Cat".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;
    runtime.add_sprite(sprite);

    // 1. 测试 PenDown, Move, PenUp 产生轨迹
    runtime.start_thread(Some("Cat".to_string()), vec![
        Instruction::PenDown,
        Instruction::Move(50.0),
        Instruction::PenUp,
    ]);
    runtime.update(0.016);

    let cat = runtime.get_sprite("Cat").unwrap();
    assert_eq!(cat.pen_down, false);
    assert_eq!(runtime.stage.pen_trails.len(), 1);
    let trail = &runtime.stage.pen_trails[0];
    assert_eq!(trail.x1, 0.0);
    assert_eq!(trail.y1, 0.0);
    assert_eq!(trail.x2, 50.0);

    println!("✓ Pen 积木逐块输出检验通过");
}

#[test]
fn test_sensing_blocks_output_verification() {
    use snapx_runtime::thread::DistanceTarget;

    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let sprite1 = Sprite::new("Cat1".to_string());
    let mut sprite2 = Sprite::new("Cat2".to_string());
    sprite2.x = 30.0;
    sprite2.y = 40.0;
    runtime.add_sprite(sprite1);
    runtime.add_sprite(sprite2);

    // 1. DistanceTo Cat2 -> sqrt(30^2 + 40^2) = 50.0
    runtime.start_thread(Some("Cat1".to_string()), vec![
        Instruction::DistanceTo(DistanceTarget::Sprite("Cat2".to_string())),
        Instruction::StoreVar("dist".to_string()),
    ]);
    runtime.update(0.016);
    let dist = runtime.stage.variables.get("dist").unwrap().as_number();
    assert!((dist - 50.0).abs() < 1e-10, "Cat1 到 Cat2 距离应为 50.0，实际值: {}", dist);

    println!("✓ Sensing 积木逐块输出检验通过");
}

#[test]
fn test_custom_block_procedure_call_verification() {
    use snapx_core::{Compiler, BytecodeCompiler};
    use snapx_runtime::Value;

    // 编写包含自定义方法定义与调用的 SnapX 中文代码
    let source = r#"
角色 猫 {
    私有变量 {
        结果 = 0
    }

    定义 计算加倍(基数) {
        结果 = 基数 * 2
    }

    当绿旗被点击 {
        计算加倍(21)
    }
}
"#;

    let compiler = Compiler::new();
    let program = compiler.compile_from_source(source).expect("SnapX 代码解析失败");
    let mut bc_compiler = BytecodeCompiler::new();
    let compiled = bc_compiler.compile_program(&program);

    let stage = Stage::new(480.0, 360.0);
    let mut runtime = Runtime::new(stage);

    for (sprite_node, compiled_sprite) in program.sprites.iter().zip(compiled.sprites.iter()) {
        let mut sprite = Sprite::new(sprite_node.name.clone());
        sprite.variables.insert("结果".to_string(), Value::Number(0.0));

        // 注册自定义方法
        for (method_name, instructions) in &compiled_sprite.methods {
            let params = sprite_node.custom_methods.iter()
                .find(|m| &m.name == method_name)
                .map(|m| m.params.clone())
                .unwrap_or_default();
            let bytecode = snapx_runtime::bytecode::serialize_instructions(instructions);
            sprite.custom_blocks.insert(method_name.clone(), snapx_runtime::sprite::CustomBlock {
                name: method_name.clone(),
                params,
                bytecode,
            });
        }

        // 注册绿旗脚本
        for (event, instructions) in &compiled_sprite.event_handlers {
            let bytecode = snapx_runtime::bytecode::serialize_instructions(instructions);
            let runtime_event_type = match event {
                snapx_lang::ast::EventType::WhenFlagClicked =>
                    snapx_runtime::sprite::EventType::WhenFlagClicked,
                _ => snapx_runtime::sprite::EventType::WhenFlagClicked,
            };
            sprite.scripts.push(snapx_runtime::sprite::Script {
                id: format!("script_{:?}", event),
                event_type: runtime_event_type,
                bytecode,
            });
        }

        runtime.add_sprite(sprite);
    }

    // 运行绿旗
    runtime.green_flag_clicked();
    runtime.update(0.016);

    let res = runtime.get_sprite("猫").unwrap().variables.get("结果").unwrap().as_number();
    assert_eq!(res, 42.0, "自定义方法 计算加倍(21) 执行后 结果 应为 42.0，实际为: {}", res);

    println!("✓ 自定义方法/积木 (Procedures) 调用输出检验通过");
}
