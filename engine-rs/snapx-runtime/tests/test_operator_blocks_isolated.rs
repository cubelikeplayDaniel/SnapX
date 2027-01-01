use snapx_runtime::{
    Runtime, Stage,
    thread::Instruction,
    value::Value,
};

fn setup_op_runtime() -> Runtime {
    Runtime::new(Stage::new(480.0, 360.0))
}

#[test]
fn test_operators_block_01_arithmetic() {
    let mut runtime = setup_op_runtime();

    // 1. 加法: 10 + 25 = 35
    let instrs1 = vec![
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::PushConst(Value::Number(25.0)),
        Instruction::Add,
        Instruction::StoreVar("r1".to_string()),
    ];
    runtime.start_thread(None, instrs1);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("r1").unwrap(), &Value::Number(35.0));

    // 2. 除法与除以零保护: 10 / 2 = 5, 10 / 0 = Infinity
    let instrs2 = vec![
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::PushConst(Value::Number(2.0)),
        Instruction::Div,
        Instruction::StoreVar("r2".to_string()),
        Instruction::PushConst(Value::Number(10.0)),
        Instruction::PushConst(Value::Number(0.0)),
        Instruction::Div,
        Instruction::StoreVar("r2_inf".to_string()),
    ];
    runtime.start_thread(None, instrs2);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("r2").unwrap(), &Value::Number(5.0));
    let r2_inf = runtime.stage.variables.get("r2_inf").unwrap().as_number();
    assert!(r2_inf.is_infinite());

    // 3. 模运算: 17 % 5 = 2, -1 % 5 = 4 (Scratch 欧几里得取模)
    let instrs3 = vec![
        Instruction::PushConst(Value::Number(17.0)),
        Instruction::PushConst(Value::Number(5.0)),
        Instruction::Mod,
        Instruction::StoreVar("r3".to_string()),
        Instruction::PushConst(Value::Number(-1.0)),
        Instruction::PushConst(Value::Number(5.0)),
        Instruction::Mod,
        Instruction::StoreVar("r3_neg".to_string()),
    ];
    runtime.start_thread(None, instrs3);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("r3").unwrap(), &Value::Number(2.0));
    assert_eq!(runtime.stage.variables.get("r3_neg").unwrap(), &Value::Number(4.0));
}

#[test]
fn test_operators_block_02_scratch_weak_comparisons() {
    let mut runtime = setup_op_runtime();

    // 1. 字符串 "42" 与 数字 42.0 相等比较 -> true
    let instrs1 = vec![
        Instruction::PushConst(Value::String("42".to_string())),
        Instruction::PushConst(Value::Number(42.0)),
        Instruction::Equal,
        Instruction::StoreVar("eq1".to_string()),
    ];
    runtime.start_thread(None, instrs1);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("eq1").unwrap(), &Value::Boolean(true));

    // 2. 字符串 "100" > "20" (数值比较 100 > 20) -> true
    let instrs2 = vec![
        Instruction::PushConst(Value::String("100".to_string())),
        Instruction::PushConst(Value::String("20".to_string())),
        Instruction::Greater,
        Instruction::StoreVar("gt1".to_string()),
    ];
    runtime.start_thread(None, instrs2);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("gt1").unwrap(), &Value::Boolean(true));
}

#[test]
fn test_operators_block_03_string_operations() {
    let mut runtime = setup_op_runtime();

    // 1. 字符串连接: "Hello " + "World"
    let instrs1 = vec![
        Instruction::PushConst(Value::String("Hello ".to_string())),
        Instruction::PushConst(Value::String("World".to_string())),
        Instruction::StringJoin,
        Instruction::StoreVar("joined".to_string()),
    ];
    runtime.start_thread(None, instrs1);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("joined").unwrap(), &Value::String("Hello World".to_string()));

    // 2. 字符提取 (1-based): "Scratch" 的第 1 个字符 -> "S"
    let instrs2 = vec![
        Instruction::PushConst(Value::Number(1.0)),
        Instruction::PushConst(Value::String("Scratch".to_string())),
        Instruction::LetterOf,
        Instruction::StoreVar("letter1".to_string()),
    ];
    runtime.start_thread(None, instrs2);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("letter1").unwrap(), &Value::String("S".to_string()));

    // 3. 字符串包含: "apple" 包含 "pp" -> true
    let instrs3 = vec![
        Instruction::PushConst(Value::String("apple".to_string())),
        Instruction::PushConst(Value::String("pp".to_string())),
        Instruction::StringContains,
        Instruction::StoreVar("contains".to_string()),
    ];
    runtime.start_thread(None, instrs3);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("contains").unwrap(), &Value::Boolean(true));
}

#[test]
fn test_operators_block_04_advanced_math() {
    let mut runtime = setup_op_runtime();

    // sqrt(16) = 4, abs(-50) = 50, round(3.6) = 4
    let instrs = vec![
        Instruction::PushConst(Value::Number(16.0)),
        Instruction::MathOp("sqrt".to_string()),
        Instruction::StoreVar("sqrt_val".to_string()),

        Instruction::PushConst(Value::Number(-50.0)),
        Instruction::MathOp("abs".to_string()),
        Instruction::StoreVar("abs_val".to_string()),

        Instruction::PushConst(Value::Number(3.6)),
        Instruction::Round,
        Instruction::StoreVar("round_val".to_string()),
    ];
    runtime.start_thread(None, instrs);
    runtime.update(0.016);

    assert_eq!(runtime.stage.variables.get("sqrt_val").unwrap(), &Value::Number(4.0));
    assert_eq!(runtime.stage.variables.get("abs_val").unwrap(), &Value::Number(50.0));
    assert_eq!(runtime.stage.variables.get("round_val").unwrap(), &Value::Number(4.0));
}
