use snapx_core::{Compiler, ResourceExtractor, SnapXCodeGenerator, Sb3Converter};
use std::env;
use std::fs;
use std::path::Path;

fn main() {
    let args: Vec<String> = env::args().collect();

    if args.len() < 2 || args[1] == "--help" || args[1] == "-h" {
        println!("SnapX 编译器");
        println!();
        println!("用法:");
        println!("  snapx <文件路径>");
        println!();
        println!("支持的文件格式:");
        println!("  .snapx  - SnapLang 源代码");
        println!("  .sb3    - Scratch 3.0 项目");
        println!("  .xml    - Snap! 项目");
        std::process::exit(if args.len() < 2 { 1 } else { 0 });
    }

    let file_path = &args[1];

    // 如果是 .sb3 文件，使用新的资源提取流程
    if file_path.ends_with(".sb3") {
        compile_sb3_with_resources(file_path);
        return;
    }

    // 否则使用旧的编译器
    let compiler = Compiler::new();

    println!("正在编译: {}", file_path);

    let result = if file_path.ends_with(".snapx") {
        // 读取 SnapLang 源代码
        match fs::read_to_string(file_path) {
            Ok(source) => compiler.compile_from_source(&source),
            Err(e) => {
                eprintln!("错误: 无法读取文件: {}", e);
                std::process::exit(1);
            }
        }
    } else if file_path.ends_with(".xml") {
        compiler.compile_from_snap(file_path)
    } else {
        eprintln!("错误: 不支持的文件格式");
        std::process::exit(1);
    };

    match result {
        Ok(program) => {
            println!("✓ 编译成功！");
            println!();
            println!("项目信息:");
            if let Some(stage) = &program.stage {
                println!("  舞台: {}x{}", stage.width, stage.height);
                println!("  背景数量: {}", stage.backdrops.len());
                println!("  声音数量: {}", stage.sounds.len());
                println!("  事件处理器: {}", stage.event_handlers.len());
            }
            println!("  角色数量: {}", program.sprites.len());
            for sprite in &program.sprites {
                println!("    - {} (造型: {}, 事件: {})",
                    sprite.name,
                    sprite.costumes.len(),
                    sprite.event_handlers.len()
                );
            }
        }
        Err(e) => {
            eprintln!("✗ 编译失败: {}", e);
            std::process::exit(1);
        }
    }
}

fn compile_sb3_with_resources(file_path: &str) {
    // 创建输出目录
    let output_dir = Path::new(file_path)
        .with_extension("")
        .file_name()
        .unwrap()
        .to_string_lossy()
        .to_string();

    let output_path = Path::new(file_path)
        .parent()
        .unwrap_or(Path::new("."))
        .join(&output_dir);

    println!("正在编译: {}", file_path);
    println!("输出目录: {}", output_path.display());
    println!();

    // 提取资源文件
    println!("正在提取资源文件...");
    let extractor = ResourceExtractor::new(&output_path);
    let resources = match extractor.extract_from_sb3(file_path) {
        Ok(r) => {
            println!("✓ 资源提取成功");
            println!("  图片: {} 个", r.images.len());
            println!("  音频: {} 个", r.sounds.len());
            println!("  资源目录: {}/assets/", output_path.display());
            r
        }
        Err(e) => {
            eprintln!("✗ 资源提取失败: {:?}", e);
            std::process::exit(1);
        }
    };
    println!();

    // 解析项目 JSON
    println!("正在解析 SB3 项目...");
    let project: snapx_parser::Sb3Project = match serde_json::from_str(&resources.project_json) {
        Ok(p) => {
            println!("✓ SB3 解析成功");
            p
        }
        Err(e) => {
            eprintln!("✗ 解析失败: {:?}", e);
            std::process::exit(1);
        }
    };
    println!();

    // 转换为 SnapX AST
    println!("正在转换为 SnapX...");
    let mut converter = Sb3Converter::new();
    let program = match converter.convert(project) {
        Ok(p) => {
            println!("✓ 转换成功");
            p
        }
        Err(e) => {
            eprintln!("✗ 转换失败: {:?}", e);
            std::process::exit(1);
        }
    };
    println!();

    // 生成 SnapX 代码
    println!("正在生成 SnapX 代码...");
    let mut codegen = SnapXCodeGenerator::new();
    let snapx_code = codegen.generate(&program);

    // 编译为虚拟机字节码
    println!("正在编译虚拟机字节码...");
    let mut bc_compiler = snapx_core::BytecodeCompiler::new();
    let compiled_program = bc_compiler.compile_program(&program);
    let mut total_instrs = 0;
    for (_, instrs) in &compiled_program.stage_events {
        total_instrs += instrs.len();
    }
    for s in &compiled_program.sprites {
        for (_, instrs) in &s.event_handlers {
            total_instrs += instrs.len();
        }
        for (_, instrs) in &s.methods {
            total_instrs += instrs.len();
        }
    }
    println!("✓ 字节码编译成功 (总计 {} 条指令)", total_instrs);

    // 保存 SnapX 代码
    let snapx_file = output_path.join("main.snapx");
    match fs::write(&snapx_file, &snapx_code) {
        Ok(_) => {
            println!("✓ SnapX 代码已保存: {}", snapx_file.display());
        }
        Err(e) => {
            eprintln!("✗ 保存失败: {:?}", e);
            std::process::exit(1);
        }
    }
    println!();

    // 显示项目信息
    println!("=== 项目信息 ===");
    if let Some(stage) = &program.stage {
        println!("  舞台: {}x{}", stage.width, stage.height);
        println!("  背景数量: {}", stage.backdrops.len());
        println!("  声音数量: {}", stage.sounds.len());
        println!("  事件处理器: {}", stage.event_handlers.len());
    }
    println!("  角色数量: {}", program.sprites.len());
    for sprite in &program.sprites {
        println!("    - {} (造型: {}, 事件: {})",
            sprite.name,
            sprite.costumes.len(),
            sprite.event_handlers.len()
        );
    }
    println!();
    println!("✓ 转换完成！");
}
