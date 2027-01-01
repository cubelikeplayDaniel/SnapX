use snapx_runtime::{
    Runtime, Stage,
    thread::Instruction,
    value::Value,
};

fn setup_control_runtime() -> Runtime {
    Runtime::new(Stage::new(480.0, 360.0))
}

#[test]
fn test_control_block_01_if_else_branches() {
    let mut runtime = setup_control_runtime();

    // 如果 10 > 5 设 r1 = "TrueBranch" 否则 设 r1 = "FalseBranch"
    // PC 0: Push 10.0
    // PC 1: Push 5.0
    // PC 2: Greater
    // PC 3: JumpIfFalse(7) (若为假跳到 PC 7 Else 分支)
    // PC 4: Push "TrueBranch"
    // PC 5: StoreVar "r1"
    // PC 6: Jump(9) (Then 完成跳到 PC 9 End)
    // PC 7: Push "FalseBranch"
    // PC 8: StoreVar "r1"
    // PC 9: 结束
    let instrs = vec![
        /* 0 */ Instruction::PushConst(Value::Number(10.0)),
        /* 1 */ Instruction::PushConst(Value::Number(5.0)),
        /* 2 */ Instruction::Greater,
        /* 3 */ Instruction::JumpIfFalse(7),
        /* 4 */ Instruction::PushConst(Value::String("TrueBranch".to_string())),
        /* 5 */ Instruction::StoreVar("r1".to_string()),
        /* 6 */ Instruction::Jump(9),
        /* 7 */ Instruction::PushConst(Value::String("FalseBranch".to_string())),
        /* 8 */ Instruction::StoreVar("r1".to_string()),
    ];

    runtime.start_thread(None, instrs);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("r1").unwrap(), &Value::String("TrueBranch".to_string()));
}

#[test]
fn test_control_block_02_repeat_until_loop() {
    let mut runtime = setup_control_runtime();

    // 计数器从 0 累加，直到 计数器 == 3 退出
    // 指令序列：
    // PC 0: 计数器 = 0
    // PC 1: StartRepeatUntil
    // PC 2: 计数器 += 1
    // PC 3: 计数器 == 3 ? (条件求值)
    // PC 4: EndLoop
    let instrs = vec![
        Instruction::PushConst(Value::Number(0.0)),
        Instruction::StoreVar("cnt".to_string()),
        Instruction::StartRepeatUntil,
        // 循环体: cnt += 1
        Instruction::LoadVar("cnt".to_string()),
        Instruction::PushConst(Value::Number(1.0)),
        Instruction::Add,
        Instruction::StoreVar("cnt".to_string()),
        // 条件: cnt == 3
        Instruction::LoadVar("cnt".to_string()),
        Instruction::PushConst(Value::Number(3.0)),
        Instruction::Equal,
        Instruction::EndLoop,
    ];

    runtime.start_thread(None, instrs);
    for _ in 0..10 {
        runtime.update(0.016);
    }

    let final_cnt = runtime.stage.variables.get("cnt").unwrap();
    println!("[Control:RepeatUntil] cnt={:?}", final_cnt);
    assert_eq!(final_cnt, &Value::Number(3.0));
}

#[test]
fn test_control_block_03_nested_repeats_multi_frame_yield() {
    let mut runtime = setup_control_runtime();

    // 双层循环: 外层 3 次, 内层 4 次, 每次加 1 -> 总共累加 12 次
    let instrs = vec![
        Instruction::PushConst(Value::Number(0.0)),
        Instruction::StoreVar("sum".to_string()),
        Instruction::StartRepeat(3),
            Instruction::StartRepeat(4),
                Instruction::LoadVar("sum".to_string()),
                Instruction::PushConst(Value::Number(1.0)),
                Instruction::Add,
                Instruction::StoreVar("sum".to_string()),
            Instruction::EndLoop,
            Instruction::Yield,
        Instruction::EndLoop,
    ];

    runtime.start_thread(None, instrs);
    for _ in 0..20 {
        runtime.update(0.016);
    }

    let final_sum = runtime.stage.variables.get("sum").unwrap();
    println!("[Control:NestedRepeat] sum={:?}", final_sum);
    assert_eq!(final_sum, &Value::Number(12.0));
}

#[test]
fn test_control_block_04_break_and_continue() {
    let mut runtime = setup_control_runtime();

    // 循环 10 次，当 i == 5 时执行 Break -> 最终 i 停在 5
    let instrs = vec![
        Instruction::PushConst(Value::Number(0.0)),
        Instruction::StoreVar("i".to_string()),
        Instruction::StartRepeat(10),
            Instruction::LoadVar("i".to_string()),
            Instruction::PushConst(Value::Number(1.0)),
            Instruction::Add,
            Instruction::StoreVar("i".to_string()),
            // 如果 i == 5 -> Break
            Instruction::LoadVar("i".to_string()),
            Instruction::PushConst(Value::Number(5.0)),
            Instruction::Equal,
            Instruction::JumpIfFalse(12),
            Instruction::Break,
        Instruction::EndLoop,
    ];

    runtime.start_thread(None, instrs);
    for _ in 0..15 {
        runtime.update(0.016);
    }

    let final_i = runtime.stage.variables.get("i").unwrap();
    println!("[Control:Break] i={:?}", final_i);
    assert_eq!(final_i, &Value::Number(5.0));
}
