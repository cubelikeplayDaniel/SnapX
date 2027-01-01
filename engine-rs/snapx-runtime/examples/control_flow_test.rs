//! 循环和控制流测试

use snapx_runtime::{
    runtime::Runtime,
    sprite::Sprite,
    stage::Stage,
    thread::{Instruction, ScriptThread},
    value::Value,
};

fn main() {
    println!("=== SnapX 循环和控制流测试 ===\n");

    let mut runtime = Runtime::new(Stage::default());

    // 创建测试角色
    let mut sprite = Sprite::new("Cat".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;
    runtime.sprites.insert("Cat".to_string(), sprite);

    // 测试1: 简单循环 - 重复5次，每次移动10步
    println!("测试1: 重复5次移动10步");
    let loop_instructions = vec![
        Instruction::StartRepeat(5),                 // 开始重复5次
        Instruction::Move(10.0),                     // 移动10步
        Instruction::EndLoop,                        // 结束循环
    ];

    let thread = ScriptThread::new(0, Some("Cat".to_string()), loop_instructions);
    runtime.threads.push(thread);

    println!("  初始位置: ({}, {})", runtime.sprites["Cat"].x, runtime.sprites["Cat"].y);
    runtime.update(0.016);
    println!("  执行后位置: ({}, {})", runtime.sprites["Cat"].x, runtime.sprites["Cat"].y);
    println!("  预期: (50, ~0) - {}", if (runtime.sprites["Cat"].x - 50.0).abs() < 0.1 { "✓" } else { "✗" });

    // 重置位置
    runtime.sprites.get_mut("Cat").unwrap().x = 0.0;
    runtime.sprites.get_mut("Cat").unwrap().y = 0.0;

    // 测试2: 条件判断
    println!("\n测试2: 条件判断 (如果 x < 10 则移动20步)");
    let condition_instructions = vec![
        Instruction::LoadVar("x".to_string()),       // 加载 x
        Instruction::PushConst(Value::Number(10.0)), // 10
        Instruction::Less,                            // x < 10 ?
        Instruction::JumpIfFalse(2),                  // 如果假则跳过2条指令
        Instruction::Move(20.0),                      // 移动20步
        Instruction::PushConst(Value::String("Moved!".to_string())),
        Instruction::StoreVar("status".to_string()),
    ];

    // 设置 x = 5 (< 10，应该移动)
    runtime.stage.variables.insert("x".to_string(), Value::Number(5.0));
    let thread = ScriptThread::new(1, Some("Cat".to_string()), condition_instructions.clone());
    runtime.threads.push(thread);

    println!("  x = 5 (< 10)");
    println!("  初始位置: ({}, {})", runtime.sprites["Cat"].x, runtime.sprites["Cat"].y);
    runtime.update(0.016);
    println!("  执行后位置: ({}, {})", runtime.sprites["Cat"].x, runtime.sprites["Cat"].y);
    println!("  预期: 移动到 (20, ~0) - {}", if (runtime.sprites["Cat"].x - 20.0).abs() < 0.1 { "✓" } else { "✗" });
    println!("  status: {:?}", runtime.stage.variables.get("status"));

    // 重置
    runtime.sprites.get_mut("Cat").unwrap().x = 0.0;
    runtime.stage.variables.insert("x".to_string(), Value::Number(15.0));
    runtime.stage.variables.remove("status");

    println!("\n  x = 15 (>= 10)");
    let thread = ScriptThread::new(2, Some("Cat".to_string()), condition_instructions);
    runtime.threads.push(thread);
    println!("  初始位置: ({}, {})", runtime.sprites["Cat"].x, runtime.sprites["Cat"].y);
    runtime.update(0.016);
    println!("  执行后位置: ({}, {})", runtime.sprites["Cat"].x, runtime.sprites["Cat"].y);
    println!("  预期: 保持在 (0, 0) - {}", if runtime.sprites["Cat"].x.abs() < 0.1 { "✓" } else { "✗" });
    println!("  status: {:?}", runtime.stage.variables.get("status"));

    println!("\n✅ 循环和控制流测试完成！");
}
