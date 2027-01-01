use snapx_lang::lexer::Lexer;
use snapx_lang::parser::Parser;
use snapx_core::bytecode_compiler::BytecodeCompiler;
use snapx_runtime::Runtime;
use snapx_runtime::stage::Stage;
use snapx_runtime::sprite::Sprite;

#[test]
fn test_ngon_script_multi_digit_parsing() {
    let source = r#"
角色 "画笔小助手" {
    当 [空格] 键被按下 {
        全部擦除()
        询问("请输入：边数，颜色，参数(0不擦除/1擦除)")
        用户输入 = 回答()

        字段 = 1
        边数 = ""
        颜色 = ""
        擦除参数 = ""
        下标 = 1
        总长度 = 字符串长度(用户输入)

        重复 (总长度) {
            当前字符 = 第几个字符(下标, 用户输入)
            如果 当前字符 == "，" 或 当前字符 == "," {
                字段 = 字段 + 1
            } 否则 {
                如果 字段 == 1 {
                    边数 = 连接(边数, 当前字符)
                }
                如果 字段 == 2 {
                    颜色 = 连接(颜色, 当前字符)
                }
                如果 字段 == 3 {
                    擦除参数 = 连接(擦除参数, 当前字符)
                }
            }
            下标 = 下标 + 1
        }

        设置画笔颜色(颜色)
        设置画笔粗细(3)
        落笔()

        重复 (边数) {
            移动(10)
            右转(360 / 边数)
        }

        抬笔()

        如果 擦除参数 == "1" {
            全部擦除()
        }
    }
}
"#;

    let lexer = Lexer::new(source);
    let tokens = lexer.tokenize().expect("Lexing failed");
    let parser = Parser::new(tokens);
    let program = parser.parse().expect("Parsing failed");

    assert_eq!(program.sprites.len(), 1);
    assert_eq!(program.sprites[0].name, "画笔小助手");
    assert_eq!(program.sprites[0].event_handlers.len(), 1);

    let mut compiler = BytecodeCompiler::new();
    let compiled = compiler.compile_program(&program);

    // 测试 1: 输入两位数 12，蓝，0 (不擦除)
    {
        let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
        let sprite = Sprite::new("画笔小助手".to_string());
        runtime.add_sprite(sprite);

        runtime.answer = "12，蓝，0".to_string();
        let (_, instrs) = &compiled.sprites[0].event_handlers[0];
        runtime.start_thread(Some("画笔小助手".to_string()), instrs.clone());

        for _ in 0..100 {
            for thread in &mut runtime.threads {
                if thread.state == snapx_runtime::thread::ThreadState::WaitingForAnswer {
                    thread.state = snapx_runtime::thread::ThreadState::Running;
                    thread.advance();
                }
            }
            runtime.update(0.016);
        }

        // 验证解析出的变量（全局/舞台变量）
        assert_eq!(runtime.stage.variables.get("边数").unwrap().as_string(), "12");
        assert_eq!(runtime.stage.variables.get("颜色").unwrap().as_string(), "蓝");
        assert_eq!(runtime.stage.variables.get("擦除参数").unwrap().as_string(), "0");

        let s = runtime.get_sprite("画笔小助手").unwrap();
        // 蓝色 RGB (0.0, 0.0, 1.0)
        assert_eq!(s.pen_color.r, 0.0);
        assert_eq!(s.pen_color.g, 0.0);
        assert_eq!(s.pen_color.b, 1.0);

        // 验证 12 条边轨迹（未擦除）
        assert_eq!(runtime.stage.pen_trails.len(), 12);
    }

    // 测试 2: 输入 100，红，1 (擦除)
    {
        let mut runtime = Runtime::new(Stage::new(480.0, 360.0));
        let sprite = Sprite::new("画笔小助手".to_string());
        runtime.add_sprite(sprite);

        runtime.answer = "100，红，1".to_string();
        let (_, instrs) = &compiled.sprites[0].event_handlers[0];
        runtime.start_thread(Some("画笔小助手".to_string()), instrs.clone());

        for _ in 0..200 {
            for thread in &mut runtime.threads {
                if thread.state == snapx_runtime::thread::ThreadState::WaitingForAnswer {
                    thread.state = snapx_runtime::thread::ThreadState::Running;
                    thread.advance();
                }
            }
            runtime.update(0.016);
        }

        assert_eq!(runtime.stage.variables.get("边数").unwrap().as_string(), "100");
        assert_eq!(runtime.stage.variables.get("颜色").unwrap().as_string(), "红");
        assert_eq!(runtime.stage.variables.get("擦除参数").unwrap().as_string(), "1");

        // 擦除后轨迹清空
        assert_eq!(runtime.stage.pen_trails.len(), 0);
    }
}
