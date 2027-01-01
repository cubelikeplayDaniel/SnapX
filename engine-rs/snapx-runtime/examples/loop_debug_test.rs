//! 调试循环执行

use snapx_runtime::{Runtime, Stage, Sprite, Script, Value};
use snapx_runtime::thread::Instruction;
use snapx_runtime::sprite::EventType;

fn main() {
    println!("=== 循环执行调试 ===\n");

    let mut runtime = Runtime::new(Stage::default());

    // 创建简单的循环测试：设置 counter=0, 重复3次 { counter+1 }
    let instructions = vec![
        Instruction::PushConst(Value::Number(0.0)),
        Instruction::StoreVar("counter".to_string()),
        Instruction::PushConst(Value::Number(3.0)),
        Instruction::StartRepeat(0),
        Instruction::LoadVar("counter".to_string()),
        Instruction::PushConst(Value::Number(1.0)),
        Instruction::Add,
        Instruction::StoreVar("counter".to_string()),
        Instruction::EndLoop,
    ];

    println!("指令序列:");
    for (i, instr) in instructions.iter().enumerate() {
        println!("  [{}] {:?}", i, instr);
    }

    let mut sprite = Sprite::new("TestSprite".to_string());
    let bytecode = snapx_runtime::bytecode::serialize_instructions(&instructions);
    let script = Script {
        id: "test_script".to_string(),
        event_type: EventType::WhenFlagClicked,
        bytecode,
    };
    sprite.scripts.push(script);
    runtime.sprites.insert("TestSprite".to_string(), sprite);

    println!("\n触发绿旗...");
    runtime.green_flag_clicked();

    println!("\n执行步骤:");
    let mut instruction_count = 0;
    for step in 0..20 {
        if runtime.threads.is_empty() {
            println!("  步骤 {}: 无活跃线程，共执行 {} 条指令", step, instruction_count);
            break;
        }

        let counter_before = runtime.stage.variables.get("counter").cloned();
        let pc_before = runtime.threads[0].program_counter;
        let loop_depth_before = runtime.threads[0].loop_stack.len();

        println!("  步骤 {} 前: PC={}, counter={:?}, loop_depth={}",
            step, pc_before, counter_before, loop_depth_before);

        runtime.update(0.016);
        instruction_count += 1;

        let counter_after = runtime.stage.variables.get("counter").cloned();
        println!("  步骤 {} 后: counter={:?}", step, counter_after);
    }

    let final_counter = runtime.stage.variables.get("counter");
    println!("\n最终 counter: {:?}", final_counter);
    println!("预期: Some(Number(3.0))");

    if let Some(Value::Number(n)) = final_counter {
        if (*n - 3.0).abs() < 0.01 {
            println!("✅ 测试通过！");
        } else {
            println!("✗ 测试失败：counter = {}", n);
        }
    } else {
        println!("✗ 测试失败：counter 未设置");
    }
}
