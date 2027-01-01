use eframe::egui;
use snapx_parser::Sb3Parser;
use snapx_core::{Sb3Converter, SnapXCodeGenerator, BytecodeCompiler};
use snapx_runtime::{Runtime, Stage, Sprite, Script, Value as RuntimeValue, bytecode::serialize_instructions};
use std::path::PathBuf;

fn main() -> Result<(), eframe::Error> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1280.0, 850.0])
            .with_title("SnapX - Scratch/Snap! 智能编译器与运行环境"),
        ..Default::default()
    };

    eframe::run_native(
        "SnapX",
        options,
        Box::new(|cc| {
            let mut fonts = egui::FontDefinitions::default();

            #[cfg(target_os = "macos")]
            {
                let font_paths = vec![
                    "/System/Library/Fonts/PingFang.ttc",
                    "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
                ];

                for font_path in font_paths {
                    if let Ok(font_data) = std::fs::read(font_path) {
                        fonts.font_data.insert(
                            "chinese".to_owned(),
                            egui::FontData::from_owned(font_data),
                        );
                        fonts.families.get_mut(&egui::FontFamily::Proportional)
                            .unwrap()
                            .insert(0, "chinese".to_owned());
                        fonts.families.get_mut(&egui::FontFamily::Monospace)
                            .unwrap()
                            .push("chinese".to_owned());
                        break;
                    }
                }
            }

            cc.egui_ctx.set_fonts(fonts);
            Ok(Box::new(SnapXApp::default()))
        }),
    )
}

#[derive(Default)]
struct SnapXApp {
    selected_file: Option<PathBuf>,
    conversion_result: Option<ConversionResult>,
    processing: bool,
    ast_json: String,
    snapx_code: String,
    // 运行仿真状态
    runtime: Option<Runtime>,
    is_running: bool,
    status_msg: String,
}

struct ConversionResult {
    success: bool,
    message: String,
    stats: ProjectStats,
    output: String,
}

#[derive(Default)]
struct ProjectStats {
    targets: usize,
    blocks: usize,
    costumes: usize,
    sounds: usize,
    variables: usize,
    lists: usize,
}

impl SnapXApp {
    fn process_file(&mut self, path: PathBuf) {
        self.processing = true;
        self.selected_file = Some(path.clone());

        let (result, json, code) = self.convert_file(&path);
        self.conversion_result = Some(result);
        self.ast_json = json;
        self.snapx_code = code;
        self.processing = false;
    }

    fn convert_file(&self, path: &PathBuf) -> (ConversionResult, String, String) {
        let filename = path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_lowercase();

        if filename.ends_with(".sb3") {
            self.convert_sb3(path)
        } else {
            (ConversionResult {
                success: false,
                message: "Unsupported file format. Please select .sb3 file".to_string(),
                stats: ProjectStats::default(),
                output: String::new(),
            }, String::new(), String::new())
        }
    }

    fn convert_sb3(&self, path: &PathBuf) -> (ConversionResult, String, String) {
        let parse_result = Sb3Parser::parse_file(path.to_str().unwrap());

        let project = match parse_result {
            Ok(p) => p,
            Err(e) => {
                return (ConversionResult {
                    success: false,
                    message: format!("Parse failed: {:?}", e),
                    stats: ProjectStats::default(),
                    output: String::new(),
                }, String::new(), String::new());
            }
        };

        let mut stats = ProjectStats {
            targets: project.targets.len(),
            ..Default::default()
        };

        for target in &project.targets {
            stats.blocks += target.blocks.len();
            stats.costumes += target.costumes.len();
            stats.sounds += target.sounds.len();
            stats.variables += target.variables.len();
            stats.lists += target.lists.len();
        }

        let mut converter = Sb3Converter::new();
        let convert_result = converter.convert(project);

        match convert_result {
            Ok(program) => {
                let json = serde_json::to_string_pretty(&program).unwrap_or_default();

                // Generate SnapX code
                let mut codegen = SnapXCodeGenerator::new();
                let snapx_code = codegen.generate(&program);

                let mut output = String::new();
                output.push_str("=== SnapX Program ===\n\n");

                if let Some(stage) = &program.stage {
                    output.push_str(&format!("Stage: {}x{}\n", stage.width, stage.height));
                    output.push_str(&format!("  Backdrops: {}\n", stage.backdrops.len()));
                    output.push_str(&format!("  Sounds: {}\n", stage.sounds.len()));
                    output.push_str(&format!("  Variables: {}\n", stage.variables.len()));
                    output.push_str(&format!("  Lists: {}\n", stage.lists.len()));
                    output.push_str(&format!("  Event Handlers: {}\n\n", stage.event_handlers.len()));
                }

                output.push_str(&format!("Sprites: {}\n\n", program.sprites.len()));

                for (i, sprite) in program.sprites.iter().enumerate().take(20) {
                    output.push_str(&format!("Sprite {}: {}\n", i + 1, sprite.name));
                    output.push_str(&format!("  Position: ({}, {})\n", sprite.initial_x, sprite.initial_y));
                    output.push_str(&format!("  Direction: {}°, Size: {}%\n", sprite.initial_direction, sprite.initial_size));
                    output.push_str(&format!("  Visible: {}, Draggable: {}\n", sprite.visible, sprite.draggable));
                    output.push_str(&format!("  Costumes: {}, Sounds: {}\n", sprite.costumes.len(), sprite.sounds.len()));
                    output.push_str(&format!("  Variables: {}, Lists: {}\n", sprite.private_variables.len(), sprite.private_lists.len()));
                    output.push_str(&format!("  Event Handlers: {}\n\n", sprite.event_handlers.len()));
                }

                if program.sprites.len() > 20 {
                    output.push_str(&format!("... and {} more sprites\n", program.sprites.len() - 20));
                }

                (ConversionResult {
                    success: true,
                    message: "Conversion successful!".to_string(),
                    stats,
                    output,
                }, json, snapx_code)
            }
            Err(e) => (ConversionResult {
                success: false,
                message: format!("Conversion failed: {:?}", e),
                stats,
                output: String::new(),
            }, String::new(), String::new()),
        }
    }

    fn export_json(&self) {
        if self.ast_json.is_empty() {
            return;
        }

        if let Some(path) = rfd::FileDialog::new()
            .set_file_name("snapx_ast.json")
            .add_filter("JSON", &["json"])
            .save_file()
        {
            if let Err(e) = std::fs::write(&path, &self.ast_json) {
                eprintln!("Failed to save file: {}", e);
            }
        }
    }

    fn export_text(&self) {
        if let Some(result) = &self.conversion_result {
            if let Some(path) = rfd::FileDialog::new()
                .set_file_name("snapx_output.txt")
                .add_filter("Text", &["txt"])
                .save_file()
            {
                if let Err(e) = std::fs::write(&path, &result.output) {
                    eprintln!("Failed to save file: {}", e);
                }
            }
        }
    }

    fn export_snapx_code(&self) {
        if self.snapx_code.is_empty() {
            return;
        }

        if let Some(path) = rfd::FileDialog::new()
            .set_file_name("program.snapx")
            .add_filter("SnapX Code", &["snapx", "txt"])
            .save_file()
        {
            if let Err(e) = std::fs::write(&path, &self.snapx_code) {
                eprintln!("Failed to save file: {}", e);
            }
        }
    }

    fn export_resources(&self) {
        if let Some(path) = &self.selected_file {
            if let Some(output_dir) = rfd::FileDialog::new()
                .set_title("选择资源解压输出目录")
                .pick_folder()
            {
                let extractor = snapx_core::ResourceExtractor::new(&output_dir);
                match extractor.extract_from_sb3(path) {
                    Ok(r) => {
                        println!("✓ 资源成功解压到 {}: 图片 {} 个, 音频 {} 个", output_dir.display(), r.images.len(), r.sounds.len());
                    }
                    Err(e) => {
                        eprintln!("✗ 资源解压失败: {:?}", e);
                    }
                }
            }
        }
    }

    /// 将当前转换出的 SnapX 程序编译并装载到虚拟机 Runtime
    fn launch_runtime(&mut self) {
        if self.snapx_code.is_empty() {
            return;
        }

        let lexer = snapx_lang::Lexer::new(&self.snapx_code);
        let tokens = match lexer.tokenize() {
            Ok(t) => t,
            Err(e) => {
                self.status_msg = format!("词法解析错误: {}", e);
                return;
            }
        };

        let parser = snapx_lang::Parser::new(tokens);
        let program = match parser.parse() {
            Ok(p) => p,
            Err(e) => {
                self.status_msg = format!("语法解析错误: {}:{}: {}", e.line, e.column, e.message);
                return;
            }
        };

        let mut compiler = BytecodeCompiler::new();
        let compiled = compiler.compile_program(&program);

        let stage_node = match program.stage.as_ref() {
            Some(s) => s,
            None => {
                self.status_msg = "缺少舞台定义".to_string();
                return;
            }
        };

        let mut stage = Stage::new(stage_node.width, stage_node.height);

        for backdrop in &stage_node.backdrops {
            stage.backdrops.push(snapx_runtime::sprite::Costume {
                name: backdrop.name.clone(),
                asset_id: backdrop.file.clone(),
                data_format: snapx_runtime::sprite::ImageFormat::SVG,
                bitmap_resolution: 1,
                rotation_center_x: backdrop.rotation_center.0,
                rotation_center_y: backdrop.rotation_center.1,
                texture: None,
            });
        }

        for (var_name, init_expr) in &stage_node.variables {
            let init_val = match init_expr {
                snapx_lang::ast::Expression::Number(n) => RuntimeValue::Number(*n),
                snapx_lang::ast::Expression::String(s) => RuntimeValue::String(s.clone()),
                snapx_lang::ast::Expression::Boolean(b) => RuntimeValue::Boolean(*b),
                _ => RuntimeValue::Number(0.0),
            };
            stage.variables.insert(var_name.clone(), init_val);
        }

        for (list_name, items_expr) in &stage_node.lists {
            let mut list_vals = Vec::new();
            for item in items_expr {
                let v = match item {
                    snapx_lang::ast::Expression::Number(n) => RuntimeValue::Number(*n),
                    snapx_lang::ast::Expression::String(s) => RuntimeValue::String(s.clone()),
                    snapx_lang::ast::Expression::Boolean(b) => RuntimeValue::Boolean(*b),
                    _ => RuntimeValue::Number(0.0),
                };
                list_vals.push(v);
            }
            stage.lists.insert(list_name.clone(), list_vals.clone());
            stage.variables.insert(list_name.clone(), RuntimeValue::List(list_vals));
        }

        let mut rt = Runtime::new(stage);

        for (event, instrs) in &compiled.stage_events {
            let runtime_event = match event {
                snapx_lang::ast::EventType::WhenFlagClicked => snapx_runtime::sprite::EventType::WhenFlagClicked,
                snapx_lang::ast::EventType::WhenKeyPressed(k) => snapx_runtime::sprite::EventType::WhenKeyPressed(k.clone()),
                snapx_lang::ast::EventType::WhenClicked => snapx_runtime::sprite::EventType::WhenClicked,
                snapx_lang::ast::EventType::WhenBackdropSwitches(n) => snapx_runtime::sprite::EventType::WhenBackdropSwitches(n.clone()),
                snapx_lang::ast::EventType::WhenMessageReceived(m) => snapx_runtime::sprite::EventType::WhenMessageReceived(m.clone()),
                snapx_lang::ast::EventType::WhenCloneStarts => snapx_runtime::sprite::EventType::WhenCloneStarts,
            };
            let bytecode = serialize_instructions(instrs);
            rt.stage.scripts.push(Script {
                id: format!("stage_script_{:?}", event),
                event_type: runtime_event,
                bytecode,
            });
        }

        for sprite_compiled in &compiled.sprites {
            let orig_sprite = program.sprites.iter().find(|s| s.name == sprite_compiled.name);
            let mut sprite = Sprite::new(sprite_compiled.name.clone());

            if let Some(orig) = orig_sprite {
                sprite.x = orig.initial_x;
                sprite.y = orig.initial_y;
                sprite.direction = orig.initial_direction;
                sprite.size = orig.initial_size;
                sprite.visible = orig.visible;
                sprite.draggable = orig.draggable;

                for c in &orig.costumes {
                    sprite.costumes.push(snapx_runtime::sprite::Costume {
                        name: c.name.clone(),
                        asset_id: c.file.clone(),
                        data_format: snapx_runtime::sprite::ImageFormat::SVG,
                        bitmap_resolution: 1,
                        rotation_center_x: c.rotation_center.0,
                        rotation_center_y: c.rotation_center.1,
                        texture: None,
                    });
                }

                for (vname, vexpr) in &orig.private_variables {
                    let vval = match vexpr {
                        snapx_lang::ast::Expression::Number(n) => RuntimeValue::Number(*n),
                        snapx_lang::ast::Expression::String(s) => RuntimeValue::String(s.clone()),
                        snapx_lang::ast::Expression::Boolean(b) => RuntimeValue::Boolean(*b),
                        _ => RuntimeValue::Number(0.0),
                    };
                    sprite.variables.insert(vname.clone(), vval);
                }

                for (lname, lexpr) in &orig.private_lists {
                    let mut list_vals = Vec::new();
                    for item in lexpr {
                        let v = match item {
                            snapx_lang::ast::Expression::Number(n) => RuntimeValue::Number(*n),
                            snapx_lang::ast::Expression::String(s) => RuntimeValue::String(s.clone()),
                            snapx_lang::ast::Expression::Boolean(b) => RuntimeValue::Boolean(*b),
                            _ => RuntimeValue::Number(0.0),
                        };
                        list_vals.push(v);
                    }
                    sprite.lists.insert(lname.clone(), list_vals.clone());
                    sprite.variables.insert(lname.clone(), RuntimeValue::List(list_vals));
                }
            }

            for (mname, minstrs) in &sprite_compiled.methods {
                let params = orig_sprite.and_then(|s| s.custom_methods.iter().find(|m| m.name == *mname))
                    .map(|m| m.params.clone())
                    .unwrap_or_default();
                let bytecode = serialize_instructions(minstrs);
                sprite.custom_blocks.insert(mname.clone(), snapx_runtime::sprite::CustomBlock {
                    name: mname.clone(),
                    params,
                    bytecode,
                });
            }

            for (event, instrs) in &sprite_compiled.event_handlers {
                let runtime_event = match event {
                    snapx_lang::ast::EventType::WhenFlagClicked => snapx_runtime::sprite::EventType::WhenFlagClicked,
                    snapx_lang::ast::EventType::WhenKeyPressed(k) => snapx_runtime::sprite::EventType::WhenKeyPressed(k.clone()),
                    snapx_lang::ast::EventType::WhenClicked => snapx_runtime::sprite::EventType::WhenClicked,
                    snapx_lang::ast::EventType::WhenBackdropSwitches(n) => snapx_runtime::sprite::EventType::WhenBackdropSwitches(n.clone()),
                    snapx_lang::ast::EventType::WhenMessageReceived(m) => snapx_runtime::sprite::EventType::WhenMessageReceived(m.clone()),
                    snapx_lang::ast::EventType::WhenCloneStarts => snapx_runtime::sprite::EventType::WhenCloneStarts,
                };
                let bytecode = serialize_instructions(instrs);
                sprite.scripts.push(Script {
                    id: format!("sprite_script_{:?}", event),
                    event_type: runtime_event,
                    bytecode,
                });
            }

            rt.add_sprite(sprite);
        }

        rt.green_flag_clicked();
        self.runtime = Some(rt);
        self.is_running = true;
        self.status_msg = "已成功装载虚拟机并启动绿旗！".to_string();
    }
}

impl eframe::App for SnapXApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        // 如果虚拟机处于运行中，每帧调用 update
        if self.is_running {
            if let Some(rt) = &mut self.runtime {
                rt.update(1.0 / 60.0);
            }
            ctx.request_repaint();
        }

        egui::CentralPanel::default().show(ctx, |ui| {
            ui.heading("SnapX - Scratch/Snap! 智能编译器与可视化仿真环境");
            ui.add_space(8.0);

            ui.label("将 Scratch 3.0 (.sb3) 项目转换为高可读性 SnapX 语义代码，并支持 Native 实时执行与仿真调试");
            ui.add_space(12.0);

            // File selection area
            ui.group(|ui| {
                ui.set_min_height(70.0);
                ui.vertical_centered(|ui| {
                    if self.processing {
                        ui.spinner();
                        ui.label("正在解析并转换工程...");
                    } else {
                        ui.horizontal(|ui| {
                            if ui.button("📁 打开本地 .sb3 项目").clicked() {
                                if let Some(path) = rfd::FileDialog::new()
                                    .add_filter("Scratch Project", &["sb3"])
                                    .pick_file()
                                {
                                    self.process_file(path);
                                }
                            }

                            if ui.button("▶ 在本地启动仿真运行").clicked() {
                                self.launch_runtime();
                            }

                            if self.is_running {
                                if ui.button("⏹ 停止运行").clicked() {
                                    self.is_running = false;
                                    self.status_msg = "已停止执行".to_string();
                                }
                            }
                        });

                        if let Some(path) = &self.selected_file {
                            ui.add_space(4.0);
                            ui.label(format!("当前文件: {}", path.display()));
                        } else {
                            ui.add_space(4.0);
                            ui.label("提示：请点击上方按钮选择一个 .sb3 Scratch 项目包");
                        }

                        if !self.status_msg.is_empty() {
                            ui.colored_label(egui::Color32::LIGHT_BLUE, &self.status_msg);
                        }
                    }
                });
            });

            ui.add_space(10.0);

            // 如果已经启动了 Runtime，显示实时舞台与变量监视器
            if let Some(rt) = &self.runtime {
                ui.group(|ui| {
                    ui.heading("⚡ 虚拟机实时运行监视器 (Runtime Watcher)");
                    ui.add_space(4.0);

                    let active_threads = rt.threads.iter().filter(|t| t.is_running()).count();
                    ui.label(format!("活跃协程数: {} | 帧计数: {} | 计时器: {:.2}s", active_threads, rt.frame_count, rt.timer));

                    ui.horizontal(|ui| {
                        // 角色状态展示
                        ui.vertical(|ui| {
                            ui.label("【角色列表与属性】");
                            for (name, sprite) in &rt.sprites {
                                ui.label(format!("• {}: 坐标=({:.1}, {:.1}), 方向={:.1}°, 大小={:.0}%, 造型={}",
                                    name, sprite.x, sprite.y, sprite.direction, sprite.size,
                                    sprite.current_costume().map(|c| c.name.as_str()).unwrap_or("默认")
                                ));
                            }
                        });

                        ui.separator();

                        // 全局变量观察
                        ui.vertical(|ui| {
                            ui.label("【全局与私有变量】");
                            for (vname, val) in &rt.stage.variables {
                                ui.label(format!("  [全局] {} = {:?}", vname, val));
                            }
                            for (sname, sprite) in &rt.sprites {
                                for (vname, val) in &sprite.variables {
                                    ui.label(format!("  [{}] {} = {:?}", sname, vname, val));
                                }
                            }
                        });
                    });
                });
                ui.add_space(10.0);
            }

            // Show results
            if let Some(result) = &self.conversion_result {
                if result.success {
                    ui.colored_label(egui::Color32::GREEN, format!("✓ {}", result.message));
                } else {
                    ui.colored_label(egui::Color32::RED, format!("✗ {}", result.message));
                }

                ui.add_space(6.0);

                if result.success {
                    // Export buttons
                    ui.horizontal(|ui| {
                        if ui.button("💾 导出 SnapX 代码 (.snapx)").clicked() {
                            self.export_snapx_code();
                        }
                        if ui.button("📦 提取角色与背景资源到文件夹").clicked() {
                            self.export_resources();
                        }
                        if ui.button("💾 导出 JSON (AST)").clicked() {
                            self.export_json();
                        }
                        if ui.button("💾 导出统计信息").clicked() {
                            self.export_text();
                        }
                    });

                    ui.add_space(10.0);

                    // Statistics & Code tabs
                    ui.columns(2, |columns| {
                        columns[0].vertical(|ui| {
                            ui.heading("项目结构统计 (Project Statistics)");
                            ui.add_space(5.0);

                            egui::Grid::new("stats_grid")
                                .num_columns(2)
                                .spacing([40.0, 8.0])
                                .show(ui, |ui| {
                                    ui.label("角色数量 (Targets):");
                                    ui.label(result.stats.targets.to_string());
                                    ui.end_row();

                                    ui.label("积木总数 (Blocks):");
                                    ui.label(result.stats.blocks.to_string());
                                    ui.end_row();

                                    ui.label("造型素材 (Costumes):");
                                    ui.label(result.stats.costumes.to_string());
                                    ui.end_row();

                                    ui.label("音效素材 (Sounds):");
                                    ui.label(result.stats.sounds.to_string());
                                    ui.end_row();

                                    ui.label("变量数量 (Variables):");
                                    ui.label(result.stats.variables.to_string());
                                    ui.end_row();

                                    ui.label("列表数量 (Lists):");
                                    ui.label(result.stats.lists.to_string());
                                    ui.end_row();
                                });
                        });

                        columns[1].vertical(|ui| {
                            ui.heading("SnapX 中文代码预览");
                            ui.add_space(5.0);

                            egui::ScrollArea::vertical()
                                .max_height(350.0)
                                .show(ui, |ui| {
                                    ui.add(
                                        egui::TextEdit::multiline(&mut self.snapx_code.as_str())
                                            .font(egui::TextStyle::Monospace)
                                            .desired_width(f32::INFINITY)
                                            .desired_rows(18)
                                    );
                                });
                        });
                    });
                }
            }
        });
    }
}
