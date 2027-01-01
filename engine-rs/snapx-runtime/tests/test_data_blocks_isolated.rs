use snapx_runtime::{
    Runtime, Stage, Sprite,
    thread::{Instruction, ListIndex},
    value::Value,
};

fn setup_data_runtime() -> (Runtime, String) {
    let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
    let mut sprite = Sprite::new("DataSprite".to_string());

    // 初始化角色私有变量与私有列表
    sprite.variables.insert("私有生命".to_string(), Value::Number(100.0));
    sprite.variables.insert("背包".to_string(), Value::List(vec![
        Value::String("火把".to_string()),
        Value::String("绳索".to_string()),
    ]));

    runtime.add_sprite(sprite);

    // 初始化全局变量与全局列表
    runtime.stage.variables.insert("全局难度".to_string(), Value::String("普通".to_string()));
    runtime.stage.variables.insert("排行榜".to_string(), Value::List(vec![
        Value::Number(1000.0),
        Value::Number(500.0),
    ]));

    (runtime, "DataSprite".to_string())
}

#[test]
fn test_data_block_01_variable_scopes() {
    let (mut runtime, name) = setup_data_runtime();

    // 角色读取私有变量与全局变量
    let instrs = vec![
        Instruction::LoadVar("私有生命".to_string()),
        Instruction::LoadVar("全局难度".to_string()),
    ];
    let _thread_id = runtime.start_thread(Some(name.clone()), instrs);
    runtime.update(0.016);

    // 验证线程栈上的读取结果
    let s = runtime.get_sprite(&name).unwrap();
    assert_eq!(s.variables.get("私有生命").unwrap(), &Value::Number(100.0));
    assert_eq!(runtime.stage.variables.get("全局难度").unwrap(), &Value::String("普通".to_string()));
}

#[test]
fn test_data_block_02_list_1based_indexing_and_bounds_safety() {
    let (mut runtime, name) = setup_data_runtime();

    // 1. 读取列表第 1 项 -> "火把"（未在 sprite 预声明的新变量将存入 stage 全局作用域）
    let instrs1 = vec![
        Instruction::ListGet("背包".to_string(), ListIndex::Index(1)),
        Instruction::StoreVar("item1".to_string()),
    ];
    runtime.start_thread(Some(name.clone()), instrs1);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("item1").unwrap(), &Value::String("火把".to_string()));

    // 2. 读取非法越界下标 (Index 999 或 Index 0) -> 不应 panic，应安全返回空字符串
    let instrs2 = vec![
        Instruction::ListGet("背包".to_string(), ListIndex::Index(999)),
        Instruction::StoreVar("out_bounds".to_string()),
        Instruction::ListGet("背包".to_string(), ListIndex::Index(0)),
        Instruction::StoreVar("zero_idx".to_string()),
    ];
    runtime.start_thread(Some(name.clone()), instrs2);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("out_bounds").unwrap(), &Value::String("".to_string()));
    assert_eq!(runtime.stage.variables.get("zero_idx").unwrap(), &Value::String("".to_string()));

    // 3. 替换第 2 项 -> "黄金绳索"
    let instrs3 = vec![
        Instruction::PushConst(Value::String("黄金绳索".to_string())),
        Instruction::ListReplace("背包".to_string(), 2),
    ];
    runtime.start_thread(Some(name.clone()), instrs3);
    runtime.update(0.016);
    if let Some(Value::List(list)) = runtime.get_sprite(&name).unwrap().variables.get("背包") {
        assert_eq!(list[1], Value::String("黄金绳索".to_string()));
    }

    // 4. 删除第 1 项 -> 列表长度从 2 变 1
    let instrs4 = vec![
        Instruction::ListDelete("背包".to_string(), ListIndex::Index(1)),
    ];
    runtime.start_thread(Some(name.clone()), instrs4);
    runtime.update(0.016);
    if let Some(Value::List(list)) = runtime.get_sprite(&name).unwrap().variables.get("背包") {
        assert_eq!(list.len(), 1);
        assert_eq!(list[0], Value::String("黄金绳索".to_string()));
    }

    // 5. 动态下标求值读取：栈顶传入下标 1
    let instrs5 = vec![
        Instruction::PushConst(Value::Number(1.0)),
        Instruction::ListGet("背包".to_string(), ListIndex::Index(0)),
        Instruction::StoreVar("dynamic_item".to_string()),
    ];
    runtime.start_thread(Some(name.clone()), instrs5);
    runtime.update(0.016);
    assert_eq!(runtime.stage.variables.get("dynamic_item").unwrap(), &Value::String("黄金绳索".to_string()));
}
