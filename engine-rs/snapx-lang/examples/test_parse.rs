use snapx_lang::lexer::Lexer;
use snapx_lang::parser::Parser;

fn main() {
    let source = r#"角色 Cat {
    x: -80
    y: -80
    方向: 90
    大小: 100
    私有 变量 计数器 = 0

    当 绿旗被点击 {
        设 计数器 = 0
        重复 4 次 {
            设 计数器 = 计数器 + 1
            移动(40)
            右转(90)
        }
    }
}"#;

    println!("=== 测试 SnapX 语法解析 ===\n");
    println!("源代码:\n{}\n", source);

    // 词法分析
    println!("--- 词法分析 ---");
    let lexer = Lexer::new(source);
    let tokens = match lexer.tokenize() {
        Ok(t) => {
            println!("✓ 词法分析成功，生成 {} 个 token", t.len());
            t
        }
        Err(e) => {
            eprintln!("❌ 词法分析失败: {:?}", e);
            return;
        }
    };

    // 打印所有 token
    println!("\n所有 token:");
    for (i, token) in tokens.iter().enumerate() {
        println!("  {}: {:?}", i, token);
    }

    // 语法分析
    println!("\n--- 语法分析 ---");
    let parser = Parser::new(tokens);
    match parser.parse() {
        Ok(program) => {
            println!("✓ 语法分析成功");
            println!("  角色数: {}", program.sprites.len());
            if let Some(sprite) = program.sprites.first() {
                println!("  第一个角色: {}", sprite.name);
                println!("  事件处理器数: {}", sprite.event_handlers.len());
            }
            println!("\n🎉 解析完全成功！");
        }
        Err(e) => {
            eprintln!("❌ 语法分析失败: {:?}", e);
        }
    }
}
