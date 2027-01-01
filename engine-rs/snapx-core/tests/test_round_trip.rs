use snapx_core::{codegen::SnapXCodeGenerator, compiler::Compiler};
use snapx_lang::ast::*;

#[test]
fn test_round_trip_codegen_and_reparse() {
    let mut program = Program::new();
    let stage = StageNode {
        width: 480.0,
        height: 360.0,
        backdrops: vec![],
        current_backdrop: 0,
        sounds: vec![],
        volume: 100.0,
        variables: std::collections::HashMap::new(),
        lists: std::collections::HashMap::new(),
        event_handlers: vec![],
    };

    let sprite = SpriteNode {
        name: "Cat".to_string(),
        costumes: vec![],
        initial_x: 0.0,
        initial_y: 0.0,
        initial_direction: 90.0,
        initial_size: 100.0,
        visible: true,
        draggable: false,
        rotation_style: "全方向".to_string(),
        sounds: vec![],
        volume: 100.0,
        private_variables: std::collections::HashMap::new(),
        private_lists: std::collections::HashMap::new(),
        event_handlers: vec![
            EventHandler {
                event: EventType::WhenFlagClicked,
                body: vec![
                    Statement::VarAssignment {
                        name: "得分".to_string(),
                        value: Expression::Number(100.0),
                    },
                    Statement::VarChange {
                        name: "得分".to_string(),
                        delta: Expression::Number(10.0),
                    },
                    Statement::Repeat {
                        times: Expression::Number(5.0),
                        body: vec![
                            Statement::Expression(Expression::Call {
                                name: "移动".to_string(),
                                args: vec![Expression::Number(10.0)],
                            }),
                        ],
                    },
                    Statement::Forever {
                        body: vec![
                            Statement::Expression(Expression::Call {
                                name: "下一个造型".to_string(),
                                args: vec![],
                            }),
                            Statement::Wait {
                                seconds: Expression::Number(0.1),
                            },
                        ],
                    },
                ],
            },
        ],
        custom_methods: vec![],
    };

    program.stage = Some(stage);
    program.sprites.push(sprite);

    // 1. 生成代码
    let mut codegen = SnapXCodeGenerator::new();
    let generated_code = codegen.generate(&program);
    println!("=== 生成的 SnapX 代码 ===\n{}", generated_code);

    // 2. 重新编译生成的代码
    let compiler = Compiler::new();
    let reparsed_program = compiler.compile_from_source(&generated_code);

    assert!(reparsed_program.is_ok(), "生成的代码应该能被成功重新解析: {:?}", reparsed_program.err());
    let reparsed = reparsed_program.unwrap();
    assert_eq!(reparsed.sprites.len(), 1);
    assert_eq!(reparsed.sprites[0].name, "Cat");
    assert_eq!(reparsed.sprites[0].event_handlers.len(), 1);
    println!("✓ Round-Trip 验证成功！");
}

#[test]
fn test_round_trip_with_custom_methods_and_variables() {
    let mut program = Program::new();
    let stage = StageNode {
        width: 480.0,
        height: 360.0,
        backdrops: vec![],
        current_backdrop: 0,
        sounds: vec![],
        volume: 100.0,
        variables: std::collections::HashMap::new(),
        lists: std::collections::HashMap::new(),
        event_handlers: vec![],
    };

    let mut sprite = SpriteNode {
        name: "CustomSprite".to_string(),
        costumes: vec![],
        initial_x: 10.0,
        initial_y: 20.0,
        initial_direction: 90.0,
        initial_size: 100.0,
        visible: true,
        draggable: false,
        rotation_style: "全方向".to_string(),
        sounds: vec![],
        volume: 100.0,
        private_variables: std::collections::HashMap::new(),
        private_lists: std::collections::HashMap::new(),
        event_handlers: vec![],
        custom_methods: vec![
            MethodDefinition {
                name: "jump".to_string(),
                params: vec!["height".to_string()],
                return_type: None,
                body: vec![
                    Statement::VarAssignment {
                        name: "y".to_string(),
                        value: Expression::Binary {
                            left: Box::new(Expression::Identifier("y".to_string())),
                            operator: BinaryOp::Add,
                            right: Box::new(Expression::Identifier("height".to_string())),
                        },
                    },
                    Statement::Wait {
                        seconds: Expression::Number(0.2),
                    },
                ],
            },
        ],
    };
    sprite.private_variables.insert("speed".to_string(), Expression::Number(5.0));

    program.stage = Some(stage);
    program.sprites.push(sprite);

    let mut codegen = SnapXCodeGenerator::new();
    let code = codegen.generate(&program);
    println!("=== Custom Methods Codegen ===\n{}", code);

    let compiler = Compiler::new();
    let reparsed_res = compiler.compile_from_source(&code);
    assert!(reparsed_res.is_ok(), "含自定义方法和私有变量的代码应该能重新解析: {:?}", reparsed_res.err());
    let reparsed = reparsed_res.unwrap();
    assert_eq!(reparsed.sprites[0].custom_methods.len(), 1);
    assert_eq!(reparsed.sprites[0].custom_methods[0].name, "jump");
    assert_eq!(reparsed.sprites[0].custom_methods[0].params, vec!["height"]);
}
