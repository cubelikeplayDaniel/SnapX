//! 事件系统测试 - 验证绿旗、广播、循环等功能

use snapx_runtime::{
    runtime::Runtime,
    sprite::{Sprite, Script, EventType},
    stage::Stage,
    thread::Instruction,
    value::Value,
    bytecode::serialize_instructions,
};

fn main() {
    println!("=== SnapX 事件系统测试 ===\n");

    // 创建运行时
    let mut runtime = Runtime::new(Stage::default());

    // 创建测试角色
    let mut sprite = Sprite::new("Cat".to_string());
    sprite.x = 0.0;
    sprite.y = 0.0;

    // 脚本1: 当绿旗被点击 - 初始化变量
    let flag_script_instructions = vec![
        Instruction::PushConst(Value::Number(0.0)),
        Instruction::StoreVar("counter".to_string()),
        Instruction::PushConst(Value::String("Started!".to_string())),
        Instruction::StoreVar("status".to_string()),
    ];
    let flag_script = Script {
        id: "script1".to_string(),
        event_type: EventType::WhenFlagClicked,
        bytecode: serialize_instructions(&flag_script_instructions),
    };
    sprite.scripts.push(flag_script);

    // 脚本2: 当收到消息 "increment" - 计数器加1
    let increment_instructions = vec![
        Instruction::LoadVar("counter".to_string()),
        Instruction::PushConst(Value::Number(1.0)),
        Instruction::Add,
        Instruction::StoreVar("counter".to_string()),
    ];
    let increment_script = Script {
        id: "script2".to_string(),
        event_type: EventType::WhenMessageReceived("increment".to_string()),
        bytecode: serialize_instructions(&increment_instructions),
    };
    sprite.scripts.push(increment_script);

    runtime.sprites.insert("Cat".to_string(), sprite);

    println!("初始状态:");
    println!("  counter: {:?}", runtime.stage.variables.get("counter"));
    println!("  status: {:?}", runtime.stage.variables.get("status"));

    // 触发绿旗事件
    println!("\n触发绿旗事件...");
    runtime.green_flag_clicked();
    runtime.update(0.016);

    println!("\n绿旗执行后:");
    println!("  counter: {:?}", runtime.stage.variables.get("counter"));
    println!("  status: {:?}", runtime.stage.variables.get("status"));
    println!("  活跃线程: {}", runtime.threads.len());

    // 触发广播事件 3 次
    println!("\n广播 'increment' 消息 3 次...");
    for i in 1..=3 {
        runtime.broadcast("increment", false);
        runtime.update(0.016);
        println!("  第 {} 次后 counter: {:?}", i, runtime.stage.variables.get("counter"));
    }

    println!("\n✅ 事件系统测试完成！");
}
