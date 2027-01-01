//! 最小 Runtime 测试 - 验证指令执行

use snapx_runtime::{
    runtime::Runtime,
    sprite::Sprite,
    stage::Stage,
    thread::{Instruction, ScriptThread},
    value::Value,
};

fn main() {
    println!("=== SnapX Runtime 简单测试 ===\n");

    // 创建运行时
    let mut runtime = Runtime::new(Stage::default());

    // 创建测试角色
    let mut sprite = Sprite::new("Cat".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;
    runtime.sprites.insert("Cat".to_string(), sprite);

    // 创建测试指令序列：
    // 1. 推入数字 10
    // 2. 推入数字 5
    // 3. 相加
    // 4. 存储到变量 "result"
    let instructions = vec![
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::PushConst(Value::Number(5.0)),
        Instruction::Add,
        Instruction::StoreVar("result".to_string()),

        // 测试移动
        Instruction::Move(50.0),

        // 测试字符串拼接
        Instruction::PushConst(Value::String("Hello".to_string())),
        Instruction::PushConst(Value::String(" World".to_string())),
        Instruction::StringJoin,
        Instruction::StoreVar("message".to_string()),
    ];

    // 创建线程
    let thread = ScriptThread::new(0, Some("Cat".to_string()), instructions);
    runtime.threads.push(thread);

    println!("初始状态:");
    println!("  Cat 位置: ({}, {})", runtime.sprites["Cat"].x, runtime.sprites["Cat"].y);
    println!("  变量 'result': {:?}", runtime.stage.variables.get("result"));
    println!("  变量 'message': {:?}", runtime.stage.variables.get("message"));

    // 执行一帧
    println!("\n执行线程...\n");
    runtime.update(0.016); // 模拟 60 FPS 的一帧

    println!("执行后状态:");
    println!("  Cat 位置: ({}, {})", runtime.sprites["Cat"].x, runtime.sprites["Cat"].y);
    println!("  变量 'result': {:?}", runtime.stage.variables.get("result"));
    println!("  变量 'message': {:?}", runtime.stage.variables.get("message"));
    println!("  活跃线程数: {}", runtime.threads.len());

    println!("\n✅ 测试完成！");
}
