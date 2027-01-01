use snapx_core::{Sb3Converter, SnapXCodeGenerator, ResourceExtractor, DiagnosticEngine, DiagnosticSeverity, Compiler, BytecodeCompiler};
use snapx_runtime::{Runtime, Stage, Sprite, Script, Value, bytecode::serialize_instructions};
use std::env;
use std::process;
use std::fs;
use std::path::Path;

fn print_help(program_name: &str) {
    println!("SnapX CLI 命令行工具 (v0.1.0)");
    println!();
    println!("用法:");
    println!("  {} <子命令> [参数]", program_name);
    println!();
    println!("子命令:");
    println!("  convert <项目.sb3> [输出目录]   将 Scratch 3.0 (.sb3) 项目转换为 SnapX 中文 DSL 源码及素材");
    println!("  check   <源码.snapx>          对 SnapX 代码进行深度语法和兼容性静态诊断 (LSP 规范)");
    println!("  run     <源码.snapx> [--ticks N] 在原生字节码虚拟机中高速运行 SnapX 项目并输出统计");
    println!();
    println!("快捷方式:");
    println!("  {} project.sb3                等同于 convert project.sb3", program_name);
    println!("  {} main.snapx                 等同于 run main.snapx", program_name);
}

fn handle_convert(file_path: &str, custom_output_dir: Option<&str>) {
    let output_path = if let Some(dir) = custom_output_dir {
        std::path::PathBuf::from(dir)
    } else {
        let output_dir = Path::new(file_path)
            .with_extension("")
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();

        Path::new(file_path)
            .parent()
            .unwrap_or(Path::new("."))
            .join(&output_dir)
    };

    println!("正在转换: {}", file_path);
    println!("输出目录: {}", output_path.display());
    println!();

    // 1. 提取资源文件
    println!("正在提取资源素材...");
    let extractor = ResourceExtractor::new(&output_path);
    let resources = match extractor.extract_from_sb3(file_path) {
        Ok(r) => {
            println!("✓ 资源提取成功");
            println!("  图片: {} 个", r.images.len());
            println!("  音频: {} 个", r.sounds.len());
            r
        }
        Err(e) => {
            eprintln!("✗ 资源提取失败: {:?}", e);
            process::exit(1);
        }
    };
    println!();

    // 2. 使用提取的 JSON 解析项目
    println!("正在解析 SB3 项目结构...");
    let project: snapx_parser::Sb3Project = match serde_json::from_str(&resources.project_json) {
        Ok(p) => {
            println!("✓ SB3 解析成功");
            p
        }
        Err(e) => {
            eprintln!("✗ 解析失败: {:?}", e);
            process::exit(1);
        }
    };

    let mut total_blocks = 0;
    let mut total_costumes = 0;
    let mut total_sounds = 0;
    let mut total_variables = 0;
    let mut total_lists = 0;

    for target in &project.targets {
        total_blocks += target.blocks.len();
        total_costumes += target.costumes.len();
        total_sounds += target.sounds.len();
        total_variables += target.variables.len();
        total_lists += target.lists.len();
    }

    println!("  总块数: {}", total_blocks);
    println!("  总造型数: {}", total_costumes);
    println!("  总声音数: {}", total_sounds);
    println!("  总变量数: {}", total_variables);
    println!("  总列表数: {}", total_lists);
    println!();

    // 3. 转换为 SnapX AST
    println!("正在转换为 SnapX AST 语法树...");
    let mut converter = Sb3Converter::new();
    let program = match converter.convert(project) {
        Ok(p) => {
            println!("✓ 语法树转换成功");
            p
        }
        Err(e) => {
            eprintln!("✗ 转换失败: {:?}", e);
            process::exit(1);
        }
    };

    // 4. 生成 SnapX 规范代码
    println!("正在生成 SnapX 中文 DSL 源码...");
    let mut codegen = SnapXCodeGenerator::new();
    let snapx_code = codegen.generate(&program);

    let snapx_file = output_path.join("main.snapx");
    if let Err(e) = fs::write(&snapx_file, &snapx_code) {
        eprintln!("✗ 保存 main.snapx 失败: {:?}", e);
        process::exit(1);
    }

    println!("✓ 转换完成！SnapX 源码已输出至: {}", snapx_file.display());
}

fn handle_check(file_path: &str) {
    println!("正在诊断文件: {}", file_path);
    let code = match fs::read_to_string(file_path) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("✗ 无法读取文件: {}", e);
            process::exit(1);
        }
    };

    let items = DiagnosticEngine::analyze(&code);
    let error_count = items.iter().filter(|i| matches!(i.severity, DiagnosticSeverity::Error)).count();
    let warn_count = items.iter().filter(|i| matches!(i.severity, DiagnosticSeverity::Warning)).count();

    if items.is_empty() {
        println!("✔ 语法检查通过 - 零语法错误与警告，完全兼容 Scratch 3.0 标准。");
        return;
    }

    println!();
    for diag in &items {
        let prefix = match diag.severity {
            DiagnosticSeverity::Error => "🔴 [错误]",
            DiagnosticSeverity::Warning => "⚠️  [警告]",
            DiagnosticSeverity::Info => "ℹ️  [信息]",
        };
        println!("{} [{}] 第 {} 行第 {} 列: {}", prefix, diag.code, diag.line, diag.column, diag.message);
    }
    println!();
    println!("诊断总结: 发现 {} 处错误, {} 处警告", error_count, warn_count);

    if error_count > 0 {
        process::exit(1);
    }
}

fn handle_run(file_path: &str, max_ticks: usize) {
    println!("正在运行 SnapX 项目: {}", file_path);
    let code = match fs::read_to_string(file_path) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("✗ 无法读取文件: {}", e);
            process::exit(1);
        }
    };

    // 1. 编译
    let compiler = Compiler::new();
    let program = match compiler.compile_from_source(&code) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("✗ 编译错误: {:?}", e);
            process::exit(1);
        }
    };

    let mut bytecode_compiler = BytecodeCompiler::new();
    let compiled = bytecode_compiler.compile_program(&program);

    // 2. 实例化 Stage
    let stage = if let Some(stage_node) = &program.stage {
        let mut s = Stage::new(stage_node.width, stage_node.height);
        for (var_name, init_expr) in &stage_node.variables {
            let init_val = match init_expr {
                snapx_lang::ast::Expression::Number(n) => Value::Number(*n),
                snapx_lang::ast::Expression::String(s) => Value::String(s.clone()),
                snapx_lang::ast::Expression::Boolean(b) => Value::Boolean(*b),
                _ => Value::Number(0.0),
            };
            s.variables.insert(var_name.clone(), init_val);
        }
        s
    } else {
        Stage::new(480.0, 360.0)
    };

    let mut runtime = Runtime::new(stage);

    // 3. 实例化角色与脚本
    for (sprite_node, compiled_sprite) in program.sprites.iter().zip(compiled.sprites.iter()) {
        let mut sprite = Sprite::new(sprite_node.name.clone());
        sprite.x = sprite_node.initial_x;
        sprite.y = sprite_node.initial_y;
        sprite.direction = sprite_node.initial_direction;
        sprite.size = sprite_node.initial_size;
        sprite.visible = sprite_node.visible;
        sprite.draggable = sprite_node.draggable;

        for (var_name, init_expr) in &sprite_node.private_variables {
            let init_val = match init_expr {
                snapx_lang::ast::Expression::Number(n) => Value::Number(*n),
                snapx_lang::ast::Expression::String(s) => Value::String(s.clone()),
                snapx_lang::ast::Expression::Boolean(b) => Value::Boolean(*b),
                _ => Value::Number(0.0),
            };
            sprite.variables.insert(var_name.clone(), init_val);
        }

        for (event, instructions) in &compiled_sprite.event_handlers {
            let bytecode = serialize_instructions(instructions);
            let runtime_event_type = match event {
                snapx_lang::ast::EventType::WhenFlagClicked =>
                    snapx_runtime::sprite::EventType::WhenFlagClicked,
                snapx_lang::ast::EventType::WhenKeyPressed(key) =>
                    snapx_runtime::sprite::EventType::WhenKeyPressed(key.clone()),
                snapx_lang::ast::EventType::WhenClicked =>
                    snapx_runtime::sprite::EventType::WhenClicked,
                snapx_lang::ast::EventType::WhenBackdropSwitches(name) =>
                    snapx_runtime::sprite::EventType::WhenBackdropSwitches(name.clone()),
                snapx_lang::ast::EventType::WhenMessageReceived(msg) =>
                    snapx_runtime::sprite::EventType::WhenMessageReceived(msg.clone()),
                snapx_lang::ast::EventType::WhenCloneStarts =>
                    snapx_runtime::sprite::EventType::WhenCloneStarts,
            };

            let script = Script {
                id: format!("script_{:?}", event),
                event_type: runtime_event_type,
                bytecode,
            };
            sprite.scripts.push(script);
        }

        runtime.sprites.insert(sprite_node.name.clone(), sprite);
    }

    println!("✓ 字节码加载成功，触发绿旗事件...");
    runtime.green_flag_clicked();

    let start_time = std::time::Instant::now();
    let mut tick = 0;

    while tick < max_ticks && !runtime.threads.is_empty() {
        runtime.update(0.016);
        tick += 1;
    }

    let elapsed = start_time.elapsed();
    println!();
    println!("=== 运行结束统计 ===");
    println!("  执行周期: {} ticks", tick);
    println!("  消耗时间: {:.2?} (平均 {:.2} µs/tick)", elapsed, if tick > 0 { elapsed.as_micros() as f64 / tick as f64 } else { 0.0 });
    println!("  活跃协程: {} 个", runtime.threads.len());
    println!();

    println!("=== 角色状态列表 ===");
    for (name, sprite) in &runtime.sprites {
        println!("  角色 [{}] 位置: ({:.1}, {:.1}) | 方向: {:.1}° | 大小: {:.1}% | 可见: {}", name, sprite.x, sprite.y, sprite.direction, sprite.size, sprite.visible);
        if let Some(msg) = &sprite.speech_bubble {
            println!("    💬 说话内容: \"{}\"", msg);
        }
        if !sprite.variables.is_empty() {
            println!("    私有变量:");
            for (k, v) in &sprite.variables {
                println!("      - {} = {:?}", k, v);
            }
        }
    }

    if !runtime.stage.variables.is_empty() {
        println!();
        println!("=== 全局变量列表 ===");
        for (k, v) in &runtime.stage.variables {
            println!("  - {} = {:?}", k, v);
        }
    }
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let prog = args.first().map(|s| s.as_str()).unwrap_or("snapx-cli");

    if args.len() < 2 || args[1] == "--help" || args[1] == "-h" {
        print_help(prog);
        process::exit(if args.len() < 2 { 1 } else { 0 });
    }

    let first_arg = &args[1];

    match first_arg.as_str() {
        "convert" => {
            if args.len() < 3 {
                eprintln!("错误: 缺少 .sb3 文件路径。用法: {} convert <项目.sb3> [输出目录]", prog);
                process::exit(1);
            }
            let out_dir = args.get(3).map(|s| s.as_str());
            handle_convert(&args[2], out_dir);
        }
        "check" => {
            if args.len() < 3 {
                eprintln!("错误: 缺少 .snapx 文件路径。用法: {} check <源码.snapx>", prog);
                process::exit(1);
            }
            handle_check(&args[2]);
        }
        "run" => {
            if args.len() < 3 {
                eprintln!("错误: 缺少 .snapx 文件路径。用法: {} run <源码.snapx>", prog);
                process::exit(1);
            }
            let ticks = args.get(3).and_then(|s| s.parse::<usize>().ok()).unwrap_or(1000);
            handle_run(&args[2], ticks);
        }
        _ => {
            // 根据文件后缀智能推断子命令
            if first_arg.ends_with(".sb3") {
                let out_dir = args.get(2).map(|s| s.as_str());
                handle_convert(first_arg, out_dir);
            } else if first_arg.ends_with(".snapx") {
                handle_run(first_arg, 1000);
            } else {
                eprintln!("未知的子命令或文件类型: {}", first_arg);
                print_help(prog);
                process::exit(1);
            }
        }
    }
}
