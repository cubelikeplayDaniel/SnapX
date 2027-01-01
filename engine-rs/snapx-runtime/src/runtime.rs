use std::collections::HashMap;
use crate::{
    sprite::Sprite,
    stage::Stage,
    thread::{ScriptThread, ThreadState, Instruction, ThreadId, ListIndex},
    value::Value,
    input::InputState,
    physics::PhysicsEngine,
    renderer::Renderer,
    audio::AudioEngine,
};

/// SnapX 运行时
pub struct Runtime {
    /// 舞台
    pub stage: Stage,

    /// 所有角色（包括克隆体）
    pub sprites: HashMap<String, Sprite>,

    /// 所有运行中的线程
    pub threads: Vec<ScriptThread>,

    /// 下一个线程ID
    next_thread_id: ThreadId,

    /// 当前时间（秒）
    pub current_time: f64,

    /// 帧计数
    pub frame_count: u64,

    /// 计时器
    pub timer: f64,

    /// 输入状态
    pub input: InputState,

    /// 物理引擎
    pub physics: PhysicsEngine,

    /// 渲染器
    pub renderer: Renderer,

    /// 音频引擎
    pub audio: AudioEngine,

    /// 目标帧率
    pub target_fps: f64,

    /// 音乐节拍速度 BPM (默认 60)
    pub tempo: f64,

    /// 视频状态 ("on", "off", "on-flipped")
    pub video_state: String,

    /// 视频透明度 (0-100)
    pub video_transparency: f64,

    /// 询问回答暂存 (Answer)
    pub answer: String,
}

impl Runtime {
    /// 创建新的运行时
    pub fn new(stage: Stage) -> Self {
        let width = stage.width;
        let height = stage.height;

        Self {
            stage,
            sprites: HashMap::new(),
            threads: Vec::new(),
            next_thread_id: 0,
            current_time: 0.0,
            frame_count: 0,
            timer: 0.0,
            input: InputState::new(),
            physics: PhysicsEngine::new(width, height),
            renderer: Renderer::new(width as u32, height as u32),
            audio: AudioEngine::new(),
            target_fps: 60.0,
            tempo: 60.0,
            video_state: "off".to_string(),
            video_transparency: 50.0,
            answer: String::new(),
        }
    }

    /// 添加角色
    pub fn add_sprite(&mut self, sprite: Sprite) {
        self.sprites.insert(sprite.name.clone(), sprite);
    }

    /// 获取角色
    pub fn get_sprite(&self, name: &str) -> Option<&Sprite> {
        self.sprites.get(name)
    }

    /// 获取可变角色
    pub fn get_sprite_mut(&mut self, name: &str) -> Option<&mut Sprite> {
        self.sprites.get_mut(name)
    }

    /// 启动脚本线程
    pub fn start_thread(&mut self, sprite_id: Option<String>, instructions: Vec<Instruction>) -> ThreadId {
        let id = self.next_thread_id;
        self.next_thread_id += 1;

        let thread = ScriptThread::new(id, sprite_id, instructions);
        self.threads.push(thread);

        id
    }

    /// 停止所有线程
    pub fn stop_all_threads(&mut self) {
        for t in &mut self.threads {
            t.state = ThreadState::Finished;
        }
    }

    /// 停止特定角色的所有线程
    pub fn stop_sprite_threads(&mut self, sprite_name: &str) {
        for t in &mut self.threads {
            if t.sprite_id.as_deref() == Some(sprite_name) {
                t.state = ThreadState::Finished;
            }
        }
    }

    /// 重置计时器
    pub fn reset_timer(&mut self) {
        self.timer = 0.0;
    }

    /// 每帧更新
    pub fn update(&mut self, delta_time: f64) {
        // 更新时间
        self.current_time += delta_time;
        self.frame_count += 1;
        self.timer += delta_time;

        // 清除边缘触发输入
        self.input.begin_frame();

        // 执行所有就绪的线程
        self.execute_threads();

        // 更新物理
        self.update_physics();

        // 渲染
        self.renderer.render();
    }

    /// 执行所有线程
    fn execute_threads(&mut self) {
        let mut finished_threads = Vec::new();
        let mut i = 0;

        while i < self.threads.len() {
            // 如果处于等待广播状态，在当前帧执行前先检查是否已满足唤醒条件
            if let ThreadState::WaitingForBroadcast(ref target_thread_ids) = self.threads[i].state {
                let all_done = target_thread_ids.iter().all(|&tid| {
                    !self.threads.iter().any(|t| t.id == tid && t.state != ThreadState::Finished)
                });
                if all_done {
                    self.threads[i].state = ThreadState::Running;
                }
            } else if let ThreadState::Waiting(until_time) = self.threads[i].state {
                if self.current_time >= until_time {
                    self.threads[i].state = ThreadState::Running;
                }
            } else if let ThreadState::WaitingForFrame = self.threads[i].state {
                self.threads[i].state = ThreadState::Running;
            }

            // 调试输出
            if std::env::var("SNAPX_DEBUG").is_ok() {
                eprintln!("[Thread {}] PC={}, state={:?}, instrs_len={}", self.threads[i].id, self.threads[i].program_counter, self.threads[i].state, self.threads[i].instructions.len());
            }

            // 先检查状态，避免借用冲突
            let state = self.threads[i].state.clone();

            match state {
                ThreadState::Running => {
                    // 执行指令直到遇到让步点
                    let mut step_count = 0;
                    loop {
                        let instruction = if let Some(inst) = self.threads[i].current_instruction() {
                            inst.clone()
                        } else {
                            // 没有更多指令
                            finished_threads.push(i);
                            break;
                        };

                        // 调试输出
                        if std::env::var("SNAPX_DEBUG").is_ok() {
                            let pc = self.threads[i].program_counter;
                            let loop_depth = self.threads[i].loop_stack.len();
                            let stack_top = self.threads[i].peek().cloned();
                            eprintln!("    [PC={}] {:?} (loop_depth={}, stack_top={:?})",
                                pc, instruction, loop_depth, stack_top);

                            // 在 StoreVar 后显示变量值
                            if matches!(instruction, Instruction::StoreVar(_)) {
                                if let Instruction::StoreVar(ref var_name) = instruction {
                                    let val = self.stage.variables.get(var_name);
                                    eprintln!("      -> {} = {:?}", var_name, val);
                                }
                            }
                        }

                        let result = self.execute_instruction(i, &instruction);

                        // 调试输出：显示执行后的状态
                        if std::env::var("SNAPX_DEBUG").is_ok() {
                            if matches!(instruction, Instruction::StoreVar(_)) {
                                if let Instruction::StoreVar(ref var_name) = instruction {
                                    let val = self.stage.variables.get(var_name);
                                    eprintln!("      -> {} = {:?}", var_name, val);
                                }
                            } else if matches!(instruction, Instruction::LoadVar(_)) || matches!(instruction, Instruction::Add) {
                                let stack_top = self.threads[i].peek().cloned();
                                eprintln!("      -> stack_top after = {:?}", stack_top);
                            }
                        }

                        match result {
                            ExecutionResult::Continue => {
                                self.threads[i].advance();
                                if self.threads[i].is_finished() {
                                    finished_threads.push(i);
                                    break;
                                }
                                step_count += 1;
                                // 防止无限循环
                                if step_count > 500 {
                                    self.threads[i].state = ThreadState::WaitingForFrame;
                                    break;
                                }
                            }
                            ExecutionResult::Yield => {
                                if !matches!(self.threads[i].state, ThreadState::WaitingForAnswer) {
                                    self.threads[i].advance();
                                }
                                if self.threads[i].is_finished() {
                                    finished_threads.push(i);
                                }
                                break;
                            }
                            ExecutionResult::Finished => {
                                finished_threads.push(i);
                                break;
                            }
                        }
                    }
                }
                ThreadState::WaitingForCondition(_) => {
                    // TODO: 评估条件
                }
                _ => {}
            }

            i += 1;
        }

        // 清理已完成的线程
        self.threads.retain(|t| t.state != ThreadState::Finished && !t.is_finished());

        // 第二轮检查：如果子线程在当前帧结束，立即唤醒等待广播的主线程并允许其立即继续执行后续逻辑
        let active_thread_ids: Vec<usize> = self.threads.iter()
            .filter(|t| t.state != ThreadState::Finished && !t.is_finished())
            .map(|t| t.id)
            .collect();

        let mut newly_awakened = Vec::new();
        for (idx, thread) in self.threads.iter_mut().enumerate() {
            if let ThreadState::WaitingForBroadcast(ref target_thread_ids) = thread.state {
                let all_done = target_thread_ids.iter().all(|tid| !active_thread_ids.contains(tid));
                if all_done {
                    thread.state = ThreadState::Running;
                    newly_awakened.push(idx);
                }
            }
        }

        // 运行在同一帧内刚刚被唤醒的主线程
        for &idx in &newly_awakened {
            if idx >= self.threads.len() {
                continue;
            }
            let mut step_count = 0;
            while self.threads[idx].state == ThreadState::Running {
                let instruction = if let Some(inst) = self.threads[idx].current_instruction() {
                    inst.clone()
                } else {
                    self.threads[idx].state = ThreadState::Finished;
                    break;
                };

                let result = self.execute_instruction(idx, &instruction);
                match result {
                    ExecutionResult::Continue => {
                        self.threads[idx].advance();
                        if self.threads[idx].is_finished() {
                            self.threads[idx].state = ThreadState::Finished;
                            break;
                        }
                        step_count += 1;
                        if step_count > 10000 {
                            self.threads[idx].state = ThreadState::Finished;
                            break;
                        }
                    }
                    ExecutionResult::Yield => {
                        self.threads[idx].advance();
                        if self.threads[idx].is_finished() {
                            self.threads[idx].state = ThreadState::Finished;
                        }
                        break;
                    }
                    ExecutionResult::Finished => {
                        self.threads[idx].state = ThreadState::Finished;
                        break;
                    }
                }
            }
        }

        self.threads.retain(|t| t.state != ThreadState::Finished && !t.is_finished());
    }

    /// 执行单条指令
    fn execute_instruction(&mut self, thread_index: usize, instruction: &Instruction) -> ExecutionResult {
        let thread = &mut self.threads[thread_index];
        let sprite_id = thread.sprite_id.clone();

        match instruction {
            // ========== 栈操作 ==========
            Instruction::PushConst(value) => {
                thread.push(value.clone());
                ExecutionResult::Continue
            }

            Instruction::Pop => {
                thread.pop();
                ExecutionResult::Continue
            }

            Instruction::Dup => {
                if let Some(value) = thread.peek() {
                    let value = value.clone();
                    thread.push(value);
                }
                ExecutionResult::Continue
            }

            // ========== 运算 ==========
            Instruction::Add => {
                let b = thread.pop().unwrap_or(Value::Number(0.0));
                let a = thread.pop().unwrap_or(Value::Number(0.0));
                let result = Value::Number(a.as_number() + b.as_number());
                thread.push(result);
                ExecutionResult::Continue
            }

            Instruction::Sub => {
                let b = thread.pop().unwrap_or(Value::Number(0.0));
                let a = thread.pop().unwrap_or(Value::Number(0.0));
                let result = Value::Number(a.as_number() - b.as_number());
                thread.push(result);
                ExecutionResult::Continue
            }

            Instruction::Mul => {
                let b = thread.pop().unwrap_or(Value::Number(0.0));
                let a = thread.pop().unwrap_or(Value::Number(0.0));
                let result = Value::Number(a.as_number() * b.as_number());
                thread.push(result);
                ExecutionResult::Continue
            }

            Instruction::Div => {
                let b = thread.pop().unwrap_or(Value::Number(1.0));
                let a = thread.pop().unwrap_or(Value::Number(0.0));
                let b_num = b.as_number();
                let result = if b_num != 0.0 {
                    Value::Number(a.as_number() / b_num)
                } else {
                    Value::Number(f64::INFINITY)
                };
                thread.push(result);
                ExecutionResult::Continue
            }

            Instruction::Mod => {
                let b = thread.pop().unwrap_or(Value::Number(1.0));
                let a = thread.pop().unwrap_or(Value::Number(0.0));
                let a_num = a.as_number();
                let b_num = b.as_number();
                let result = if b_num != 0.0 {
                    Value::Number(a_num - (a_num / b_num).floor() * b_num)
                } else {
                    Value::Number(f64::NAN)
                };
                thread.push(result);
                ExecutionResult::Continue
            }

            Instruction::Greater => {
                let b = thread.pop().unwrap_or(Value::Number(0.0));
                let a = thread.pop().unwrap_or(Value::Number(0.0));
                thread.push(Value::Boolean(a.as_number() > b.as_number()));
                ExecutionResult::Continue
            }

            Instruction::Less => {
                let b = thread.pop().unwrap_or(Value::Number(0.0));
                let a = thread.pop().unwrap_or(Value::Number(0.0));
                thread.push(Value::Boolean(a.as_number() < b.as_number()));
                ExecutionResult::Continue
            }

            Instruction::Equal => {
                let b = thread.pop().unwrap_or(Value::Number(0.0));
                let a = thread.pop().unwrap_or(Value::Number(0.0));
                thread.push(Value::Boolean(a.equals(&b)));
                ExecutionResult::Continue
            }

            Instruction::NotEqual => {
                let b = thread.pop().unwrap_or(Value::Number(0.0));
                let a = thread.pop().unwrap_or(Value::Number(0.0));
                thread.push(Value::Boolean(!a.equals(&b)));
                ExecutionResult::Continue
            }

            Instruction::GreaterEqual => {
                let b = thread.pop().unwrap_or(Value::Number(0.0));
                let a = thread.pop().unwrap_or(Value::Number(0.0));
                thread.push(Value::Boolean(a.as_number() >= b.as_number()));
                ExecutionResult::Continue
            }

            Instruction::LessEqual => {
                let b = thread.pop().unwrap_or(Value::Number(0.0));
                let a = thread.pop().unwrap_or(Value::Number(0.0));
                thread.push(Value::Boolean(a.as_number() <= b.as_number()));
                ExecutionResult::Continue
            }

            Instruction::And => {
                let b = thread.pop().unwrap_or(Value::Boolean(false));
                let a = thread.pop().unwrap_or(Value::Boolean(false));
                thread.push(Value::Boolean(a.as_boolean() && b.as_boolean()));
                ExecutionResult::Continue
            }

            Instruction::Or => {
                let b = thread.pop().unwrap_or(Value::Boolean(false));
                let a = thread.pop().unwrap_or(Value::Boolean(false));
                thread.push(Value::Boolean(a.as_boolean() || b.as_boolean()));
                ExecutionResult::Continue
            }

            Instruction::Not => {
                let a = thread.pop().unwrap_or(Value::Boolean(false));
                thread.push(Value::Boolean(!a.as_boolean()));
                ExecutionResult::Continue
            }

            // ========== 变量操作 ==========
            Instruction::LoadVar(name) => {
                let value = if let Some(v) = thread.local_vars.get(name) {
                    if std::env::var("SNAPX_DEBUG").is_ok() {
                        eprintln!("      LoadVar: {} from local_vars = {:?}", name, v);
                    }
                    v.clone()
                } else if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get(sprite_name) {
                        if let Some(val) = sprite.variables.get(name) {
                            if std::env::var("SNAPX_DEBUG").is_ok() {
                                eprintln!("      LoadVar: {} from sprite.variables = {:?}", name, val);
                            }
                            val.clone()
                        } else {
                            let val = self.stage.variables.get(name).cloned().unwrap_or(Value::Number(0.0));
                            if std::env::var("SNAPX_DEBUG").is_ok() {
                                eprintln!("      LoadVar: {} from stage.variables = {:?}", name, val);
                            }
                            val
                        }
                    } else {
                        let val = self.stage.variables.get(name).cloned().unwrap_or(Value::Number(0.0));
                        if std::env::var("SNAPX_DEBUG").is_ok() {
                            eprintln!("      LoadVar: {} from stage.variables = {:?}", name, val);
                        }
                        val
                    }
                } else {
                    let val = self.stage.variables.get(name).cloned().unwrap_or(Value::Number(0.0));
                    if std::env::var("SNAPX_DEBUG").is_ok() {
                        eprintln!("      LoadVar: {} from stage.variables = {:?}", name, val);
                    }
                    val
                };
                thread.push(value);
                ExecutionResult::Continue
            }

            Instruction::StoreVar(name) => {
                let value = thread.pop().unwrap_or(Value::Number(0.0));
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        if sprite.variables.contains_key(name) {
                            sprite.variables.insert(name.clone(), value);
                        } else {
                            self.stage.variables.insert(name.clone(), value);
                        }
                    }
                } else {
                    self.stage.variables.insert(name.clone(), value);
                }
                ExecutionResult::Continue
            }

            Instruction::LoadLocal(name) => {
                let value = thread.local_vars.get(name).cloned().unwrap_or(Value::Number(0.0));
                thread.push(value);
                ExecutionResult::Continue
            }

            Instruction::StoreLocal(name) => {
                let value = thread.pop().unwrap_or(Value::Number(0.0));
                thread.local_vars.insert(name.clone(), value);
                ExecutionResult::Continue
            }

            // ========== 等待（让步点）==========
            Instruction::Yield => {
                ExecutionResult::Yield
            }

            Instruction::Wait(seconds) => {
                let actual_seconds = if *seconds == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *seconds
                };
                self.threads[thread_index].state = ThreadState::Waiting(self.current_time + actual_seconds);
                ExecutionResult::Yield
            }

            Instruction::WaitFrame => {
                self.threads[thread_index].state = ThreadState::WaitingForFrame;
                ExecutionResult::Yield
            }

            // ========== 运动 ==========
            Instruction::Move(steps) => {
                let actual_steps = if *steps == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *steps
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        let old_x = sprite.x;
                        let old_y = sprite.y;
                        sprite.move_steps(actual_steps);
                        let new_x = sprite.x;
                        let new_y = sprite.y;
                        if sprite.pen_down {
                            let color = sprite.pen_color;
                            let size = sprite.pen_size;
                            self.stage.pen_trails.push(crate::stage::PenTrail {
                                x1: old_x,
                                y1: old_y,
                                x2: new_x,
                                y2: new_y,
                                color,
                                size,
                            });
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::Turn(degrees) => {
                let actual_degrees = if *degrees == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *degrees
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.turn(actual_degrees);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::PointInDirection(dir) => {
                let actual_dir = if *dir == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *dir
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.point_in_direction(actual_dir);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::PointTowardsMouse => {
                let mx = self.input.mouse_x;
                let my = self.input.mouse_y;
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.point_towards(mx, my);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::GoTo(x, y) => {
                let (actual_x, actual_y) = if *x == 0.0 && *y == 0.0 && thread.stack.len() >= 2 {
                    let py = thread.pop().map(|v| v.as_number()).unwrap_or(0.0);
                    let px = thread.pop().map(|v| v.as_number()).unwrap_or(0.0);
                    (px, py)
                } else {
                    (*x, *y)
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        let old_x = sprite.x;
                        let old_y = sprite.y;
                        sprite.move_to(actual_x, actual_y);
                        if sprite.pen_down {
                            let color = sprite.pen_color;
                            let size = sprite.pen_size;
                            self.stage.pen_trails.push(crate::stage::PenTrail {
                                x1: old_x,
                                y1: old_y,
                                x2: actual_x,
                                y2: actual_y,
                                color,
                                size,
                            });
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::GoToSprite(target) => {
                if let Some(target_sprite) = self.sprites.get(target) {
                    let tx = target_sprite.x;
                    let ty = target_sprite.y;
                    if let Some(sprite_name) = &sprite_id {
                        if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                            let old_x = sprite.x;
                            let old_y = sprite.y;
                            sprite.move_to(tx, ty);
                            if sprite.pen_down {
                                let color = sprite.pen_color;
                                let size = sprite.pen_size;
                                self.stage.pen_trails.push(crate::stage::PenTrail {
                                    x1: old_x,
                                    y1: old_y,
                                    x2: tx,
                                    y2: ty,
                                    color,
                                    size,
                                });
                            }
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::GlideTo(x, y, _secs) => {
                let (actual_x, actual_y) = if *x == 0.0 && *y == 0.0 && thread.stack.len() >= 2 {
                    let py = thread.pop().map(|v| v.as_number()).unwrap_or(0.0);
                    let px = thread.pop().map(|v| v.as_number()).unwrap_or(0.0);
                    (px, py)
                } else {
                    (*x, *y)
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        let old_x = sprite.x;
                        let old_y = sprite.y;
                        sprite.move_to(actual_x, actual_y);
                        if sprite.pen_down {
                            let color = sprite.pen_color;
                            let size = sprite.pen_size;
                            self.stage.pen_trails.push(crate::stage::PenTrail {
                                x1: old_x,
                                y1: old_y,
                                x2: actual_x,
                                y2: actual_y,
                                color,
                                size,
                            });
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::BounceOnEdge => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        self.physics.bounce_on_edge(sprite);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::SetRotationStyle(style) => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.rotation_style = *style;
                    }
                }
                ExecutionResult::Continue
            }

            // ========== 列表操作 ==========
            Instruction::ListAdd(list_name) => {
                let value = thread.pop().unwrap_or(Value::Number(0.0));
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        if let Some(Value::List(list)) = sprite.variables.get_mut(list_name) {
                            list.push(value.clone());
                        } else if let Some(list) = sprite.lists.get_mut(list_name) {
                            list.push(value.clone());
                        } else if let Some(Value::List(list)) = self.stage.variables.get_mut(list_name) {
                            list.push(value.clone());
                        } else if let Some(list) = self.stage.lists.get_mut(list_name) {
                            list.push(value.clone());
                        } else {
                            // 默认在舞台创建全局列表
                            self.stage.variables.insert(list_name.clone(), Value::List(vec![value.clone()]));
                        }
                    }
                } else if let Some(Value::List(list)) = self.stage.variables.get_mut(list_name) {
                    list.push(value.clone());
                } else if let Some(list) = self.stage.lists.get_mut(list_name) {
                    list.push(value.clone());
                } else {
                    self.stage.variables.insert(list_name.clone(), Value::List(vec![value.clone()]));
                }
                ExecutionResult::Continue
            }

            Instruction::ListDelete(list_name, index_type) => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        if let Some(Value::List(list)) = sprite.variables.get_mut(list_name) {
                            Self::delete_from_list(list, index_type);
                        } else if let Some(list) = sprite.lists.get_mut(list_name) {
                            Self::delete_from_list(list, index_type);
                        } else if let Some(Value::List(list)) = self.stage.variables.get_mut(list_name) {
                            Self::delete_from_list(list, index_type);
                        } else if let Some(list) = self.stage.lists.get_mut(list_name) {
                            Self::delete_from_list(list, index_type);
                        }
                    }
                } else if let Some(Value::List(list)) = self.stage.variables.get_mut(list_name) {
                    Self::delete_from_list(list, index_type);
                } else if let Some(list) = self.stage.lists.get_mut(list_name) {
                    Self::delete_from_list(list, index_type);
                }
                ExecutionResult::Continue
            }

            Instruction::ListInsert(list_name, position) => {
                let value = thread.pop().unwrap_or(Value::Number(0.0));

                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        if let Some(Value::List(list)) = sprite.variables.get_mut(list_name) {
                            Self::insert_into_list(list, *position, value.clone());
                        } else if let Some(list) = sprite.lists.get_mut(list_name) {
                            Self::insert_into_list(list, *position, value.clone());
                        } else if let Some(Value::List(list)) = self.stage.variables.get_mut(list_name) {
                            Self::insert_into_list(list, *position, value.clone());
                        } else if let Some(list) = self.stage.lists.get_mut(list_name) {
                            Self::insert_into_list(list, *position, value.clone());
                        } else {
                            self.stage.variables.insert(list_name.clone(), Value::List(vec![value.clone()]));
                        }
                    }
                } else if let Some(Value::List(list)) = self.stage.variables.get_mut(list_name) {
                    Self::insert_into_list(list, *position, value.clone());
                } else if let Some(list) = self.stage.lists.get_mut(list_name) {
                    Self::insert_into_list(list, *position, value.clone());
                } else {
                    self.stage.variables.insert(list_name.clone(), Value::List(vec![value.clone()]));
                }
                ExecutionResult::Continue
            }

            Instruction::ListReplace(list_name, index) => {
                let value = thread.pop().unwrap_or(Value::Number(0.0));

                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        if let Some(Value::List(list)) = sprite.variables.get_mut(list_name) {
                            Self::replace_in_list(list, *index, value);
                        } else if let Some(list) = sprite.lists.get_mut(list_name) {
                            Self::replace_in_list(list, *index, value);
                        } else if let Some(Value::List(list)) = self.stage.variables.get_mut(list_name) {
                            Self::replace_in_list(list, *index, value);
                        } else if let Some(list) = self.stage.lists.get_mut(list_name) {
                            Self::replace_in_list(list, *index, value);
                        }
                    }
                } else if let Some(Value::List(list)) = self.stage.variables.get_mut(list_name) {
                    Self::replace_in_list(list, *index, value);
                } else if let Some(list) = self.stage.lists.get_mut(list_name) {
                    Self::replace_in_list(list, *index, value);
                }
                ExecutionResult::Continue
            }

            Instruction::ListGet(list_name, index_type) => {
                let list_slice: Option<&[Value]> = if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get(sprite_name) {
                        if let Some(Value::List(list)) = sprite.variables.get(list_name) {
                            Some(list.as_slice())
                        } else if let Some(list) = sprite.lists.get(list_name) {
                            Some(list.as_slice())
                        } else if let Some(Value::List(list)) = self.stage.variables.get(list_name) {
                            Some(list.as_slice())
                        } else {
                            self.stage.lists.get(list_name).map(|l| l.as_slice())
                        }
                    } else if let Some(Value::List(list)) = self.stage.variables.get(list_name) {
                        Some(list.as_slice())
                    } else {
                        self.stage.lists.get(list_name).map(|l| l.as_slice())
                    }
                } else if let Some(Value::List(list)) = self.stage.variables.get(list_name) {
                    Some(list.as_slice())
                } else {
                    self.stage.lists.get(list_name).map(|l| l.as_slice())
                };

                let result = if let Some(list) = list_slice {
                    if list.is_empty() {
                        Value::String(String::new())
                    } else {
                        match index_type {
                            ListIndex::Last => list.last().cloned().unwrap_or(Value::Number(0.0)),
                            ListIndex::Random => {
                                use rand::prelude::*;
                                let mut rng = rand::rng();
                                let idx = rng.random_range(0..list.len());
                                list[idx].clone()
                            }
                            ListIndex::Index(idx) => {
                                let actual_idx = if *idx == 0 && !thread.stack.is_empty() {
                                    thread.pop().map(|v| v.as_number() as usize).unwrap_or(0)
                                } else {
                                    *idx
                                };
                                if actual_idx > 0 && actual_idx <= list.len() {
                                    list[actual_idx - 1].clone()
                                } else {
                                    Value::String(String::new())
                                }
                            }
                            ListIndex::All => {
                                let items: Vec<String> = list.iter().map(|v| v.as_string()).collect();
                                Value::String(items.join(" "))
                            }
                        }
                    }
                } else {
                    Value::Number(0.0)
                };
                thread.push(result);
                ExecutionResult::Continue
            }

            Instruction::ListLength(list_name) => {
                let len = if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get(sprite_name) {
                        if let Some(Value::List(list)) = sprite.variables.get(list_name) {
                            list.len()
                        } else if let Some(list) = sprite.lists.get(list_name) {
                            list.len()
                        } else if let Some(Value::List(list)) = self.stage.variables.get(list_name) {
                            list.len()
                        } else if let Some(list) = self.stage.lists.get(list_name) {
                            list.len()
                        } else {
                            0
                        }
                    } else if let Some(Value::List(list)) = self.stage.variables.get(list_name) {
                        list.len()
                    } else if let Some(list) = self.stage.lists.get(list_name) {
                        list.len()
                    } else {
                        0
                    }
                } else if let Some(Value::List(list)) = self.stage.variables.get(list_name) {
                    list.len()
                } else if let Some(list) = self.stage.lists.get(list_name) {
                    list.len()
                } else {
                    0
                };

                thread.push(Value::Number(len as f64));
                ExecutionResult::Continue
            }

            Instruction::ListContains(list_name) => {
                let value = thread.pop().unwrap_or(Value::Number(0.0));

                let contains = if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get(sprite_name) {
                        if let Some(Value::List(list)) = sprite.variables.get(list_name) {
                            list.iter().any(|item| item.equals(&value))
                        } else if let Some(list) = sprite.lists.get(list_name) {
                            list.iter().any(|item| item.equals(&value))
                        } else if let Some(Value::List(list)) = self.stage.variables.get(list_name) {
                            list.iter().any(|item| item.equals(&value))
                        } else if let Some(list) = self.stage.lists.get(list_name) {
                            list.iter().any(|item| item.equals(&value))
                        } else {
                            false
                        }
                    } else if let Some(Value::List(list)) = self.stage.variables.get(list_name) {
                        list.iter().any(|item| item.equals(&value))
                    } else if let Some(list) = self.stage.lists.get(list_name) {
                        list.iter().any(|item| item.equals(&value))
                    } else {
                        false
                    }
                } else if let Some(Value::List(list)) = self.stage.variables.get(list_name) {
                    list.iter().any(|item| item.equals(&value))
                } else if let Some(list) = self.stage.lists.get(list_name) {
                    list.iter().any(|item| item.equals(&value))
                } else {
                    false
                };
                thread.push(Value::Boolean(contains));
                ExecutionResult::Continue
            }

            Instruction::ListItemNum(list_name) => {
                let value = thread.pop().unwrap_or(Value::Number(0.0));

                let index = if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get(sprite_name) {
                        if let Some(Value::List(list)) = sprite.variables.get(list_name) {
                            list.iter().position(|item| item.equals(&value)).map(|i| (i + 1) as f64).unwrap_or(0.0)
                        } else if let Some(list) = sprite.lists.get(list_name) {
                            list.iter().position(|item| item.equals(&value)).map(|i| (i + 1) as f64).unwrap_or(0.0)
                        } else if let Some(Value::List(list)) = self.stage.variables.get(list_name) {
                            list.iter().position(|item| item.equals(&value)).map(|i| (i + 1) as f64).unwrap_or(0.0)
                        } else if let Some(list) = self.stage.lists.get(list_name) {
                            list.iter().position(|item| item.equals(&value)).map(|i| (i + 1) as f64).unwrap_or(0.0)
                        } else {
                            0.0
                        }
                    } else if let Some(Value::List(list)) = self.stage.variables.get(list_name) {
                        list.iter().position(|item| item.equals(&value)).map(|i| (i + 1) as f64).unwrap_or(0.0)
                    } else if let Some(list) = self.stage.lists.get(list_name) {
                        list.iter().position(|item| item.equals(&value)).map(|i| (i + 1) as f64).unwrap_or(0.0)
                    } else {
                        0.0
                    }
                } else if let Some(Value::List(list)) = self.stage.variables.get(list_name) {
                    list.iter().position(|item| item.equals(&value)).map(|i| (i + 1) as f64).unwrap_or(0.0)
                } else if let Some(list) = self.stage.lists.get(list_name) {
                    list.iter().position(|item| item.equals(&value)).map(|i| (i + 1) as f64).unwrap_or(0.0)
                } else {
                    0.0
                };
                thread.push(Value::Number(index));
                ExecutionResult::Continue
            }

            Instruction::ListClear(list_name) => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        if let Some(Value::List(list)) = sprite.variables.get_mut(list_name) {
                            list.clear();
                        } else if let Some(list) = sprite.lists.get_mut(list_name) {
                            list.clear();
                        } else if let Some(Value::List(list)) = self.stage.variables.get_mut(list_name) {
                            list.clear();
                        } else if let Some(list) = self.stage.lists.get_mut(list_name) {
                            list.clear();
                        }
                    }
                } else if let Some(Value::List(list)) = self.stage.variables.get_mut(list_name) {
                    list.clear();
                } else if let Some(list) = self.stage.lists.get_mut(list_name) {
                    list.clear();
                }
                ExecutionResult::Continue
            }

            // ========== 字符串操作 ==========
            Instruction::StringJoin => {
                let b = thread.pop().unwrap_or(Value::String(String::new()));
                let a = thread.pop().unwrap_or(Value::String(String::new()));
                let result = format!("{}{}", a.as_string(), b.as_string());
                thread.push(Value::String(result));
                ExecutionResult::Continue
            }

            Instruction::LetterOf => {
                let string_val = thread.pop().unwrap_or(Value::String(String::new()));
                let index_val = thread.pop().unwrap_or(Value::Number(1.0));
                let s = string_val.as_string();
                let chars: Vec<char> = s.chars().collect();

                let idx = index_val.as_number() as isize;
                let len = chars.len() as isize;
                let real_idx = if idx > 0 { idx - 1 } else { len + idx };

                let result = if real_idx >= 0 && real_idx < len {
                    Value::String(chars[real_idx as usize].to_string())
                } else {
                    Value::String(String::new())
                };
                thread.push(result);
                ExecutionResult::Continue
            }

            Instruction::StringLength => {
                let s = thread.pop().unwrap_or(Value::String(String::new()));
                let len = s.as_string().chars().count() as f64;
                thread.push(Value::Number(len));
                ExecutionResult::Continue
            }

            Instruction::StringContains => {
                let substring = thread.pop().unwrap_or(Value::String(String::new()));
                let string = thread.pop().unwrap_or(Value::String(String::new()));
                let contains = string.as_string().contains(&substring.as_string());
                thread.push(Value::Boolean(contains));
                ExecutionResult::Continue
            }

            // ========== 外观 ==========
            Instruction::Show => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.visible = true;
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::Hide => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.visible = false;
                    }
                }
                ExecutionResult::Continue
            }

            // ========== 控制 ==========
            Instruction::Jump(target) => {
                // target 是绝对 PC，因为外层 loop 会调用 advance() (PC += 1)，所以这里减 1
                self.threads[thread_index].program_counter = target.saturating_sub(1);
                ExecutionResult::Continue
            }

            Instruction::JumpIfFalse(target) => {
                let condition = thread.pop().unwrap_or(Value::Boolean(false));
                if !condition.as_boolean() {
                    // target 是跳转的绝对 PC，提前减 1 抵消后续 advance()
                    self.threads[thread_index].program_counter = target.saturating_sub(1);
                }
                ExecutionResult::Continue
            }

            Instruction::Break => {
                if let Some(loop_ctx) = thread.loop_stack.pop() {
                    if loop_ctx.end_pc > 0 {
                        thread.program_counter = loop_ctx.end_pc;
                    } else {
                        // 如果 end_pc 尚未记录，向前搜索匹配的 EndLoop
                        let mut depth = 1;
                        for pc in (thread.program_counter + 1)..thread.instructions.len() {
                            match &thread.instructions[pc] {
                                Instruction::StartRepeat(_) | Instruction::StartForever | Instruction::StartRepeatUntil => depth += 1,
                                Instruction::EndLoop => {
                                    depth -= 1;
                                    if depth == 0 {
                                        thread.program_counter = pc;
                                        break;
                                    }
                                }
                                _ => {}
                            }
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::Continue => {
                if let Some(loop_ctx) = thread.loop_stack.last() {
                    if loop_ctx.end_pc > 0 {
                        thread.program_counter = loop_ctx.end_pc.saturating_sub(1);
                    } else {
                        // 寻找对应的 EndLoop 指令并跳到其前一条，使下一次循环判定生效
                        let mut depth = 1;
                        for pc in (thread.program_counter + 1)..thread.instructions.len() {
                            match &thread.instructions[pc] {
                                Instruction::StartRepeat(_) | Instruction::StartForever | Instruction::StartRepeatUntil => depth += 1,
                                Instruction::EndLoop => {
                                    depth -= 1;
                                    if depth == 0 {
                                        thread.program_counter = pc.saturating_sub(1);
                                        break;
                                    }
                                }
                                _ => {}
                            }
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::Label(_) => {
                ExecutionResult::Continue
            }

            // ========== 循环控制 ==========
            Instruction::StartRepeat(count) => {
                use crate::thread::{LoopContext, LoopType};

                // 如果 count 为 0，从栈中弹出实际次数
                let actual_count = if *count == 0 {
                    if let Some(val) = self.threads[thread_index].pop() {
                        val.as_number() as usize
                    } else {
                        0
                    }
                } else {
                    *count
                };

                let loop_ctx = LoopContext {
                    start_pc: self.threads[thread_index].program_counter + 1, // 跳到循环体第一条指令
                    end_pc: 0, // 在 EndLoop 时会被更新
                    loop_type: LoopType::Repeat(0, actual_count),
                };
                self.threads[thread_index].loop_stack.push(loop_ctx);
                ExecutionResult::Continue
            }

            Instruction::StartForever => {
                use crate::thread::{LoopContext, LoopType};
                let loop_ctx = LoopContext {
                    start_pc: self.threads[thread_index].program_counter + 1,
                    end_pc: 0,
                    loop_type: LoopType::Forever,
                };
                self.threads[thread_index].loop_stack.push(loop_ctx);
                ExecutionResult::Continue
            }

            Instruction::StartRepeatUntil => {
                use crate::thread::{LoopContext, LoopType};
                let loop_ctx = LoopContext {
                    start_pc: self.threads[thread_index].program_counter + 1,
                    end_pc: 0,
                    loop_type: LoopType::RepeatUntil,
                };
                self.threads[thread_index].loop_stack.push(loop_ctx);
                ExecutionResult::Continue
            }

            Instruction::EndLoop => {
                // 先从栈中获取需要的数据
                let need_condition = if let Some(top_loop) = thread.loop_stack.last() {
                    matches!(top_loop.loop_type, crate::thread::LoopType::RepeatUntil)
                } else {
                    false
                };

                let condition_value = if need_condition {
                    Some(thread.pop().unwrap_or(Value::Boolean(false)))
                } else {
                    None
                };

                // 处理循环逻辑
                if let Some(mut loop_ctx) = thread.loop_stack.pop() {
                    loop_ctx.end_pc = thread.program_counter;

                    use crate::thread::LoopType;
                    let should_continue = match &mut loop_ctx.loop_type {
                        LoopType::Repeat(current, total) => {
                            *current += 1;
                            *current < *total
                        }
                        LoopType::Forever => true,
                        LoopType::RepeatUntil => {
                            if let Some(cond) = condition_value {
                                !cond.as_boolean()
                            } else {
                                false
                            }
                        }
                    };

                    if should_continue {
                        // 继续循环，跳回到循环体开始
                        // 注意：因为外层会调用 advance()，所以这里要 -1
                        let start_pc = loop_ctx.start_pc;
                        thread.program_counter = start_pc.saturating_sub(1);
                        thread.loop_stack.push(loop_ctx);
                    }
                }
                ExecutionResult::Continue
            }

            // ========== 数学运算 ==========
            Instruction::Random => {
                let to = thread.pop().unwrap_or(Value::Number(10.0));
                let from = thread.pop().unwrap_or(Value::Number(1.0));
                let from_num = from.as_number();
                let to_num = to.as_number();

                use rand::prelude::*;
                let mut rng = rand::rng();

                let result = if from_num.floor() == from_num && to_num.floor() == to_num {
                    let min = from_num.min(to_num) as i64;
                    let max = from_num.max(to_num) as i64;
                    rng.random_range(min..=max) as f64
                } else {
                    let min = from_num.min(to_num);
                    let max = from_num.max(to_num);
                    rng.random_range(min..=max)
                };
                thread.push(Value::Number(result));
                ExecutionResult::Continue
            }

            Instruction::Round => {
                let val = thread.pop().unwrap_or(Value::Number(0.0));
                let result = val.as_number().round();
                thread.push(Value::Number(result));
                ExecutionResult::Continue
            }

            Instruction::MathOp(op) => {
                let val = thread.pop().unwrap_or(Value::Number(0.0));
                let num = val.as_number();
                let result = match op.as_str() {
                    "abs" => num.abs(),
                    "floor" => num.floor(),
                    "ceiling" => num.ceil(),
                    "sqrt" => num.sqrt(),
                    "sin" => num.to_radians().sin(),
                    "cos" => num.to_radians().cos(),
                    "tan" => num.to_radians().tan(),
                    "asin" => num.asin().to_degrees(),
                    "acos" => num.acos().to_degrees(),
                    "atan" => num.atan().to_degrees(),
                    "ln" => num.ln(),
                    "log" => num.log10(),
                    "e ^" => num.exp(),
                    "10 ^" => 10_f64.powf(num),
                    _ => num,
                };
                thread.push(Value::Number(result));
                ExecutionResult::Continue
            }

            Instruction::SetX(x) => {
                let actual_x = if *x == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *x
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        let old_x = sprite.x;
                        let old_y = sprite.y;
                        sprite.x = actual_x;
                        if sprite.pen_down {
                            let color = sprite.pen_color;
                            let size = sprite.pen_size;
                            self.stage.pen_trails.push(crate::stage::PenTrail {
                                x1: old_x,
                                y1: old_y,
                                x2: actual_x,
                                y2: old_y,
                                color,
                                size,
                            });
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::SetY(y) => {
                let actual_y = if *y == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *y
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        let old_x = sprite.x;
                        let old_y = sprite.y;
                        sprite.y = actual_y;
                        if sprite.pen_down {
                            let color = sprite.pen_color;
                            let size = sprite.pen_size;
                            self.stage.pen_trails.push(crate::stage::PenTrail {
                                x1: old_x,
                                y1: old_y,
                                x2: old_x,
                                y2: actual_y,
                                color,
                                size,
                            });
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::ChangeX(dx) => {
                let actual_dx = if *dx == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *dx
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        let old_x = sprite.x;
                        let old_y = sprite.y;
                        sprite.x += actual_dx;
                        if sprite.pen_down {
                            let color = sprite.pen_color;
                            let size = sprite.pen_size;
                            self.stage.pen_trails.push(crate::stage::PenTrail {
                                x1: old_x,
                                y1: old_y,
                                x2: sprite.x,
                                y2: old_y,
                                color,
                                size,
                            });
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::ChangeY(dy) => {
                let actual_dy = if *dy == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *dy
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        let old_x = sprite.x;
                        let old_y = sprite.y;
                        sprite.y += actual_dy;
                        if sprite.pen_down {
                            let color = sprite.pen_color;
                            let size = sprite.pen_size;
                            self.stage.pen_trails.push(crate::stage::PenTrail {
                                x1: old_x,
                                y1: old_y,
                                x2: old_x,
                                y2: sprite.y,
                                color,
                                size,
                            });
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::PointTowards(target) => {
                if let Some(sprite_name) = &sprite_id {
                    if self.sprites.contains_key(sprite_name) {
                        // 查找目标角色的坐标
                        if let Some(target_sprite) = self.sprites.get(target) {
                            let target_x = target_sprite.x;
                            let target_y = target_sprite.y;

                            if let Some(sprite_mut) = self.sprites.get_mut(sprite_name) {
                                sprite_mut.point_towards(target_x, target_y);
                            }
                        }
                    }
                }
                ExecutionResult::Continue
            }

            // ========== 外观（补充）==========
            Instruction::SwitchCostume(costume) => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.switch_costume(costume);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::NextCostume => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.next_costume();
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::Say(text, _duration) => {
                let actual_text = if text.is_empty() {
                    thread.pop().map(|v| v.as_string()).unwrap_or_default()
                } else {
                    text.clone()
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.speech_bubble = Some(actual_text);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::Think(text, _duration) => {
                let actual_text = if text.is_empty() && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.to_string()).unwrap_or_default()
                } else {
                    text.clone()
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.thought_bubble = Some(actual_text);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::SwitchBackdrop(backdrop) => {
                let actual_name = if backdrop.is_empty() && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_string()).unwrap_or_default()
                } else {
                    backdrop.clone()
                };
                self.stage.switch_backdrop(&actual_name);
                ExecutionResult::Continue
            }

            Instruction::NextBackdrop => {
                self.stage.next_backdrop();
                ExecutionResult::Continue
            }

            Instruction::SetSize(size) => {
                let actual_size = if *size == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(100.0)
                } else {
                    *size
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.size = actual_size.max(5.0);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::ChangeSize(delta) => {
                let actual_delta = if *delta == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *delta
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.size = (sprite.size + actual_delta).max(5.0);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::SetEffect(effect, value) => {
                let actual_value = if *value == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *value
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        use crate::thread::EffectType;
                        match effect {
                            EffectType::Color => sprite.effects.color = actual_value % 200.0,
                            EffectType::Fisheye => sprite.effects.fisheye = actual_value,
                            EffectType::Whirl => sprite.effects.whirl = actual_value,
                            EffectType::Pixelate => sprite.effects.pixelate = actual_value,
                            EffectType::Mosaic => sprite.effects.mosaic = actual_value,
                            EffectType::Brightness => sprite.effects.brightness = actual_value.clamp(-100.0, 100.0),
                            EffectType::Ghost => sprite.effects.ghost = actual_value.clamp(0.0, 100.0),
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::ChangeEffect(effect, delta) => {
                let actual_delta = if *delta == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *delta
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        use crate::thread::EffectType;
                        match effect {
                            EffectType::Color => sprite.effects.color = (sprite.effects.color + actual_delta) % 200.0,
                            EffectType::Fisheye => sprite.effects.fisheye += actual_delta,
                            EffectType::Whirl => sprite.effects.whirl += actual_delta,
                            EffectType::Pixelate => sprite.effects.pixelate += actual_delta,
                            EffectType::Mosaic => sprite.effects.mosaic += actual_delta,
                            EffectType::Brightness => sprite.effects.brightness = (sprite.effects.brightness + actual_delta).clamp(-100.0, 100.0),
                            EffectType::Ghost => sprite.effects.ghost = (sprite.effects.ghost + actual_delta).clamp(0.0, 100.0),
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::ClearEffects => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.clear_effects();
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::GoToFront => {
                if let Some(sprite_name) = &sprite_id {
                    let max_layer = self.sprites.values().map(|s| s.layer_order).max().unwrap_or(0);
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.go_to_front(max_layer);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::GoToBack => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.go_to_back();
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::GoLayers(n) => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.layer_order = (sprite.layer_order + n).max(0);
                    }
                }
                ExecutionResult::Continue
            }

            // ========== 画笔扩展 ==========
            Instruction::PenClear => {
                self.stage.pen_trails.clear();
                self.stage.pen_stamps.clear();
                ExecutionResult::Continue
            }

            Instruction::PenDown => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.pen_down = true;
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::PenUp => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.pen_down = false;
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::PenSetColor => {
                let color_val = thread.pop().unwrap_or(Value::Number(0.0));
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        match color_val {
                            Value::String(ref color_name) => {
                                // 支持颜色名称或 Hex / 中文颜色名
                                match color_name.as_str() {
                                    "红" | "红色" | "red" => {
                                        sprite.pen_color = crate::sprite::Color { r: 1.0, g: 0.0, b: 0.0, a: 1.0 };
                                        sprite.pen_hue = 0.0;
                                    }
                                    "橙" | "橙色" | "orange" => {
                                        sprite.pen_color = crate::sprite::Color { r: 1.0, g: 0.5, b: 0.0, a: 1.0 };
                                        sprite.pen_hue = 8.33;
                                    }
                                    "黄" | "黄色" | "yellow" => {
                                        sprite.pen_color = crate::sprite::Color { r: 1.0, g: 1.0, b: 0.0, a: 1.0 };
                                        sprite.pen_hue = 16.67;
                                    }
                                    "绿" | "绿色" | "green" => {
                                        sprite.pen_color = crate::sprite::Color { r: 0.0, g: 1.0, b: 0.0, a: 1.0 };
                                        sprite.pen_hue = 33.33;
                                    }
                                    "青" | "青色" | "cyan" => {
                                        sprite.pen_color = crate::sprite::Color { r: 0.0, g: 1.0, b: 1.0, a: 1.0 };
                                        sprite.pen_hue = 50.0;
                                    }
                                    "蓝" | "蓝色" | "blue" => {
                                        sprite.pen_color = crate::sprite::Color { r: 0.0, g: 0.0, b: 1.0, a: 1.0 };
                                        sprite.pen_hue = 66.67;
                                    }
                                    "紫" | "紫色" | "purple" => {
                                        sprite.pen_color = crate::sprite::Color { r: 0.5, g: 0.0, b: 1.0, a: 1.0 };
                                        sprite.pen_hue = 75.0;
                                    }
                                    _ => {
                                        let hue = color_val.as_number();
                                        sprite.pen_hue = (hue % 100.0 + 100.0) % 100.0;
                                        sprite.update_pen_color_from_params();
                                    }
                                }
                            }
                            _ => {
                                let hue = color_val.as_number();
                                sprite.pen_hue = (hue % 100.0 + 100.0) % 100.0;
                                sprite.update_pen_color_from_params();
                            }
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::PenSetParam(param) => {
                let val = thread.pop().unwrap_or(Value::Number(0.0)).as_number();
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        use crate::thread::PenParam;
                        match param {
                            PenParam::Color => sprite.pen_hue = (val % 100.0 + 100.0) % 100.0,
                            PenParam::Saturation => sprite.pen_saturation = val.clamp(0.0, 100.0),
                            PenParam::Brightness => sprite.pen_brightness = val.clamp(0.0, 100.0),
                            PenParam::Transparency => sprite.pen_transparency = val.clamp(0.0, 100.0),
                        }
                        sprite.update_pen_color_from_params();
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::PenChangeParam(param) => {
                let delta = thread.pop().unwrap_or(Value::Number(0.0)).as_number();
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        use crate::thread::PenParam;
                        match param {
                            PenParam::Color => sprite.pen_hue = ((sprite.pen_hue + delta) % 100.0 + 100.0) % 100.0,
                            PenParam::Saturation => sprite.pen_saturation = (sprite.pen_saturation + delta).clamp(0.0, 100.0),
                            PenParam::Brightness => sprite.pen_brightness = (sprite.pen_brightness + delta).clamp(0.0, 100.0),
                            PenParam::Transparency => sprite.pen_transparency = (sprite.pen_transparency + delta).clamp(0.0, 100.0),
                        }
                        sprite.update_pen_color_from_params();
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::PenSetSize => {
                let size = thread.pop().unwrap_or(Value::Number(1.0));
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.pen_size = size.as_number().max(1.0);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::PenChangeSize => {
                let delta = thread.pop().unwrap_or(Value::Number(1.0));
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.pen_size = (sprite.pen_size + delta.as_number()).max(1.0);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::PenSetTransparency => {
                let trans = thread.pop().unwrap_or(Value::Number(0.0));
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.pen_transparency = trans.as_number().clamp(0.0, 100.0);
                        sprite.update_pen_color_from_params();
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::PenChangeTransparency => {
                let delta = thread.pop().unwrap_or(Value::Number(0.0));
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.pen_transparency = (sprite.pen_transparency + delta.as_number()).clamp(0.0, 100.0);
                        sprite.update_pen_color_from_params();
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::PenStamp => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get(sprite_name) {
                        let costume_name = sprite.current_costume().map(|c| {
                            if !c.asset_id.is_empty() {
                                c.asset_id.clone()
                            } else {
                                c.name.clone()
                            }
                        });
                        self.stage.pen_stamps.push(crate::stage::PenStamp {
                            x: sprite.x,
                            y: sprite.y,
                            direction: sprite.direction,
                            size: sprite.size,
                            costume_index: sprite.current_costume,
                            costume_name,
                            ghost_effect: sprite.effects.ghost,
                            color_effect: sprite.effects.color,
                            brightness_effect: sprite.effects.brightness,
                        });
                    }
                }
                ExecutionResult::Continue
            }

            // ========== 音效 ==========
            Instruction::PlaySound(sound, wait) => {
                self.audio.play_sound(sound, *wait);
                ExecutionResult::Continue
            }

            Instruction::StopAllSounds => {
                self.audio.stop_all_sounds();
                ExecutionResult::Continue
            }

            Instruction::SetVolume(vol) => {
                let actual_vol = if *vol == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(100.0)
                } else {
                    *vol
                };
                self.audio.set_volume(actual_vol);
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.volume = actual_vol.clamp(0.0, 100.0);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::ChangeVolume(delta) => {
                let actual_delta = if *delta == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *delta
                };
                let new_vol = (self.audio.master_volume + actual_delta).clamp(0.0, 100.0);
                self.audio.set_volume(new_vol);
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.volume = (sprite.volume + actual_delta).clamp(0.0, 100.0);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::ClearSoundEffects => {
                ExecutionResult::Continue
            }

            Instruction::ChangeSoundEffect(_effect, _delta) => {
                ExecutionResult::Continue
            }

            Instruction::SetSoundEffect(_effect, _val) => {
                ExecutionResult::Continue
            }

            // ========== 侦测 ==========
            Instruction::Touching(target_name) => {
                let is_touching = if let Some(sprite_name) = &sprite_id {
                    if let Some(s1) = self.sprites.get(sprite_name) {
                        self.sprites.values().any(|s2| {
                            s2.name != *sprite_name
                                && (s2.name == *target_name || s2.parent.as_deref() == Some(target_name.as_str()))
                                && self.physics.is_touching_sprite(s1, s2)
                        })
                    } else {
                        false
                    }
                } else {
                    false
                };
                thread.push(Value::Boolean(is_touching));
                ExecutionResult::Continue
            }

            Instruction::TouchingMouse => {
                let is_touching = if let Some(sprite_name) = &sprite_id {
                    if let Some(s) = self.sprites.get(sprite_name) {
                        self.physics.is_touching_mouse(s, self.input.mouse_x, self.input.mouse_y)
                    } else {
                        false
                    }
                } else {
                    false
                };
                thread.push(Value::Boolean(is_touching));
                ExecutionResult::Continue
            }

            Instruction::TouchingEdge => {
                let is_touching = if let Some(sprite_name) = &sprite_id {
                    if let Some(s) = self.sprites.get(sprite_name) {
                        self.physics.is_touching_edge(s)
                    } else {
                        false
                    }
                } else {
                    false
                };
                thread.push(Value::Boolean(is_touching));
                ExecutionResult::Continue
            }

            Instruction::DistanceTo(target) => {
                use crate::thread::DistanceTarget;
                let dist = if let Some(sprite_name) = &sprite_id {
                    if let Some(s) = self.sprites.get(sprite_name) {
                        match target {
                            DistanceTarget::Mouse => {
                                crate::physics::PhysicsEngine::distance(s.x, s.y, self.input.mouse_x, self.input.mouse_y)
                            }
                            DistanceTarget::Sprite(other_name) => {
                                if let Some(other) = self.sprites.get(other_name) {
                                    crate::physics::PhysicsEngine::distance(s.x, s.y, other.x, other.y)
                                } else {
                                    0.0
                                }
                            }
                        }
                    } else {
                        0.0
                    }
                } else {
                    0.0
                };
                thread.push(Value::Number(dist));
                ExecutionResult::Continue
            }

            Instruction::Ask(question) => {
                let actual_question = if question.is_empty() && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_string()).unwrap_or_default()
                } else {
                    question.clone()
                };
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.speech_bubble = Some(actual_question);
                        sprite.is_asking = true;
                    }
                }
                self.threads[thread_index].state = ThreadState::WaitingForAnswer;
                ExecutionResult::Yield
            }

            Instruction::GetAnswer => {
                thread.push(Value::String(self.answer.clone()));
                ExecutionResult::Continue
            }

            Instruction::SetDragMode(draggable) => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get_mut(sprite_name) {
                        sprite.draggable = *draggable;
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::KeyPressed(key_name) => {
                use crate::input::Key;
                let pressed = if let Some(k) = Key::from_str(key_name) {
                    self.input.is_key_down(k)
                } else {
                    false
                };
                thread.push(Value::Boolean(pressed));
                ExecutionResult::Continue
            }

            Instruction::MouseDown => {
                thread.push(Value::Boolean(self.input.mouse_down));
                ExecutionResult::Continue
            }

            Instruction::MouseX => {
                thread.push(Value::Number(self.input.mouse_x));
                ExecutionResult::Continue
            }

            Instruction::MouseY => {
                thread.push(Value::Number(self.input.mouse_y));
                ExecutionResult::Continue
            }

            Instruction::Timer => {
                thread.push(Value::Number(self.timer));
                ExecutionResult::Continue
            }

            Instruction::ResetTimer => {
                self.reset_timer();
                ExecutionResult::Continue
            }

            Instruction::AttributeOf(property, target) => {
                let actual_target = if target.is_empty() || target == "_stage_" || target == "舞台" {
                    None
                } else {
                    Some(target.as_str())
                };

                let val = match actual_target {
                    Some(sname) => {
                        if let Some(sprite) = self.sprites.get(sname) {
                            match property.as_str() {
                                "x position" | "x坐标" | "x" => Value::Number(sprite.x),
                                "y position" | "y坐标" | "y" => Value::Number(sprite.y),
                                "direction" | "方向" => Value::Number(sprite.direction),
                                "costume number" | "造型编号" => Value::Number((sprite.current_costume + 1) as f64),
                                "costume name" | "造型名称" => {
                                    let name = sprite.current_costume().map(|c| c.name.clone()).unwrap_or_default();
                                    Value::String(name)
                                }
                                "size" | "大小" => Value::Number(sprite.size),
                                "volume" | "音量" => Value::Number(sprite.volume),
                                custom_var => sprite.variables.get(custom_var).cloned().unwrap_or(Value::Number(0.0)),
                            }
                        } else {
                            Value::Number(0.0)
                        }
                    }
                    None => {
                        // 舞台属性
                        match property.as_str() {
                            "backdrop number" | "背景编号" => Value::Number((self.stage.current_backdrop + 1) as f64),
                            "backdrop name" | "背景名称" => {
                                let name = self.stage.current_backdrop().map(|b| b.name.clone()).unwrap_or_default();
                                Value::String(name)
                            }
                            "volume" | "音量" => Value::Number(self.stage.volume),
                            custom_var => self.stage.variables.get(custom_var).cloned().unwrap_or(Value::Number(0.0)),
                        }
                    }
                };
                thread.push(val);
                ExecutionResult::Continue
            }

            Instruction::DaysSince2000 => {
                // 2000年1月1日 00:00:00 UTC 的 Unix 秒数是 946684800
                use std::time::{SystemTime, UNIX_EPOCH};
                let now_secs = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_secs_f64())
                    .unwrap_or(0.0);
                let days = (now_secs - 946684800.0) / 86400.0;
                thread.push(Value::Number(days));
                ExecutionResult::Continue
            }

            Instruction::CurrentTime(component) => {
                use std::time::{SystemTime, UNIX_EPOCH};
                let now_secs = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                // 简化本地时间计算（或UTC转换），以日历时间单位返回
                // 秒、分、小时、年、星期等
                let sec = (now_secs % 60) as f64;
                let min = ((now_secs / 60) % 60) as f64;
                let hour = ((now_secs / 3600) % 24) as f64;
                let days = now_secs / 86400;
                // 1970年1月1日是星期四 (dayofweek: 1=周日 .. 7=周六 或 Scratch约定: 1=周日..7=周六)
                let dayofweek = (((days + 4) % 7) + 1) as f64;
                let year = 1970.0 + (days as f64 / 365.2425).floor();

                let val = match component.to_lowercase().as_str() {
                    "year" | "年" => year,
                    "month" | "月" => (((days % 365) / 30) + 1) as f64,
                    "date" | "日" => ((days % 30) + 1) as f64,
                    "dayofweek" | "星期" => dayofweek,
                    "hour" | "时" | "小时" => hour,
                    "minute" | "分" | "分钟" => min,
                    "second" | "秒" => sec,
                    _ => sec,
                };
                thread.push(Value::Number(val));
                ExecutionResult::Continue
            }

            Instruction::Loudness => {
                thread.push(Value::Number(0.0));
                ExecutionResult::Continue
            }

            Instruction::Username => {
                thread.push(Value::String("SnapX User".to_string()));
                ExecutionResult::Continue
            }

            // ========== 音乐扩展 ==========
            Instruction::MusicPlayDrum(drum, beats) => {
                let _d = if *drum == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(1.0)
                } else {
                    *drum
                };
                let _b = if *beats == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.25)
                } else {
                    *beats
                };
                // 触发音频播放（如果启用）
                ExecutionResult::Continue
            }

            Instruction::MusicPlayNote(note, beats) => {
                let _n = if *note == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(60.0)
                } else {
                    *note
                };
                let _b = if *beats == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.5)
                } else {
                    *beats
                };
                ExecutionResult::Continue
            }

            Instruction::MusicRest(beats) => {
                let b = if *beats == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.25)
                } else {
                    *beats
                };
                let seconds = (60.0 / self.tempo) * b;
                self.threads[thread_index].state = ThreadState::Waiting(self.current_time + seconds);
                ExecutionResult::Yield
            }

            Instruction::MusicSetInstrument(inst) => {
                let _i = if *inst == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(1.0)
                } else {
                    *inst
                };
                ExecutionResult::Continue
            }

            Instruction::MusicSetTempo(t) => {
                let actual_tempo = if *t == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(60.0)
                } else {
                    *t
                };
                self.tempo = actual_tempo.clamp(20.0, 500.0);
                ExecutionResult::Continue
            }

            Instruction::MusicChangeTempo(delta) => {
                let actual_delta = if *delta == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(0.0)
                } else {
                    *delta
                };
                self.tempo = (self.tempo + actual_delta).clamp(20.0, 500.0);
                ExecutionResult::Continue
            }

            Instruction::MusicGetTempo => {
                thread.push(Value::Number(self.tempo));
                ExecutionResult::Continue
            }

            // ========== 视频侦测扩展 ==========
            Instruction::VideoSetState(state) => {
                self.video_state = state.clone();
                ExecutionResult::Continue
            }

            Instruction::VideoSetTransparency(trans) => {
                let actual_trans = if *trans == 0.0 && !thread.stack.is_empty() {
                    thread.pop().map(|v| v.as_number()).unwrap_or(50.0)
                } else {
                    *trans
                };
                self.video_transparency = actual_trans.clamp(0.0, 100.0);
                ExecutionResult::Continue
            }

            Instruction::TouchingColor(color_hex) => {
                let is_touching = if let Some(sprite_name) = &sprite_id {
                    if let Some(s) = self.sprites.get(sprite_name) {
                        let color = crate::sprite::Color::from_hex(*color_hex);
                        self.physics.is_touching_color(s, &color)
                    } else {
                        false
                    }
                } else {
                    false
                };
                thread.push(Value::Boolean(is_touching));
                ExecutionResult::Continue
            }

            Instruction::ColorTouchingColor(sprite_color_hex, target_color_hex) => {
                let is_touching = if let Some(sprite_name) = &sprite_id {
                    if let Some(s) = self.sprites.get(sprite_name) {
                        let sprite_color = crate::sprite::Color::from_hex(*sprite_color_hex);
                        let target_color = crate::sprite::Color::from_hex(*target_color_hex);
                        self.physics.is_color_touching_color(s, &sprite_color, &target_color)
                    } else {
                        false
                    }
                } else {
                    false
                };
                thread.push(Value::Boolean(is_touching));
                ExecutionResult::Continue
            }

            // ========== 传播 ==========
            Instruction::Broadcast(msg, wait) => {
                if *wait {
                    // 广播并等待所有响应线程完成
                    if let Some(spawned_tids) = self.broadcast(msg, true) {
                        self.threads[thread_index].state = ThreadState::WaitingForBroadcast(spawned_tids);
                        ExecutionResult::Yield
                    } else {
                        ExecutionResult::Continue
                    }
                } else {
                    // 广播但不等待
                    self.broadcast(msg, false);
                    ExecutionResult::Continue
                }
            }

            // ========== 自定义积木 ==========
            Instruction::CallCustomBlock(block_name) => {
                // 查找自定义方法/积木定义
                let custom_block_opt = if let Some(sprite_name) = &sprite_id {
                    self.sprites.get(sprite_name).and_then(|s| s.custom_blocks.get(block_name).cloned())
                        .or_else(|| self.stage.custom_blocks.get(block_name).cloned())
                } else {
                    self.stage.custom_blocks.get(block_name).cloned()
                };

                if let Some(custom_block) = custom_block_opt {
                    let method_instructions = crate::bytecode::deserialize_instructions(&custom_block.bytecode);
                    if !method_instructions.is_empty() {
                        let mut new_local_vars = HashMap::new();
                        // 栈顶弹出参数（由于传参时从左往右 push，弹出时逆序绑定）
                        for param_name in custom_block.params.iter().rev() {
                            let arg_val = thread.pop().unwrap_or(Value::Number(0.0));
                            new_local_vars.insert(param_name.clone(), arg_val);
                        }

                        // 保存当前栈帧：返回后执行下一条指令 (PC + 1)
                        let return_pc = thread.program_counter + 1;
                        let prev_locals = std::mem::replace(&mut thread.local_vars, new_local_vars);
                        let prev_instructions = std::mem::replace(&mut thread.instructions, method_instructions);

                        thread.call_stack.push(crate::thread::CallFrame {
                            return_pc,
                            local_vars: prev_locals,
                            instructions: Some(prev_instructions),
                        });

                        // 设置 PC 到新指令序列开始（抵消后续 advance() 的 PC += 1）
                        thread.program_counter = usize::MAX;
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::Return => {
                if let Some(frame) = thread.call_stack.pop() {
                    thread.local_vars = frame.local_vars;
                    if let Some(prev_instructions) = frame.instructions {
                        thread.instructions = prev_instructions;
                    }
                    // 抵消后续 advance() 的 PC += 1，使得返回后从 return_pc 继续执行
                    thread.program_counter = frame.return_pc.saturating_sub(1);
                } else {
                    return ExecutionResult::Finished;
                }
                ExecutionResult::Continue
            }

            Instruction::CreateClone(target_name) => {
                let actual_target = if target_name.is_empty()
                    || target_name == "_myself_"
                    || target_name == "自己"
                    || target_name == "自身"
                    || target_name == "self"
                    || target_name == "myself"
                {
                    if let Some(cur_name) = &sprite_id {
                        if let Some(cur_sprite) = self.sprites.get(cur_name) {
                            cur_sprite.parent.clone().unwrap_or_else(|| cur_name.clone())
                        } else {
                            cur_name.clone()
                        }
                    } else {
                        String::new()
                    }
                } else {
                    target_name.clone()
                };

                if let Some(parent_sprite) = self.sprites.get(&actual_target).cloned() {
                    let clone_idx = self.sprites.values().filter(|s| s.parent.as_deref() == Some(&actual_target)).count() + 1;
                    let clone_name = format!("{}_clone_{}", actual_target, clone_idx);
                    let mut clone_sprite = parent_sprite.clone();
                    clone_sprite.name = clone_name.clone();
                    clone_sprite.is_clone = true;
                    clone_sprite.parent = Some(actual_target.clone());

                    // 克隆体初始继承调用者当前属性（如果调用者存在）
                    if let Some(cur_name) = &sprite_id {
                        if let Some(cur_sprite) = self.sprites.get(cur_name) {
                            clone_sprite.x = cur_sprite.x;
                            clone_sprite.y = cur_sprite.y;
                            clone_sprite.direction = cur_sprite.direction;
                            clone_sprite.size = cur_sprite.size;
                            clone_sprite.visible = cur_sprite.visible;
                            clone_sprite.effects = cur_sprite.effects.clone();
                            clone_sprite.layer_order = cur_sprite.layer_order + 1;
                            clone_sprite.variables = cur_sprite.variables.clone();
                            clone_sprite.pen_down = cur_sprite.pen_down;
                            clone_sprite.pen_color = cur_sprite.pen_color;
                            clone_sprite.pen_size = cur_sprite.pen_size;
                            clone_sprite.pen_hue = cur_sprite.pen_hue;
                            clone_sprite.pen_transparency = cur_sprite.pen_transparency;
                        }
                    }

                    // 收集克隆体启动事件 (WhenCloneStarts)
                    let clone_scripts: Vec<Vec<u8>> = clone_sprite.scripts.iter()
                        .filter(|s| s.event_type == crate::sprite::EventType::WhenCloneStarts)
                        .map(|s| s.bytecode.clone())
                        .collect();

                    self.add_sprite(clone_sprite);

                    for bytecode in clone_scripts {
                        let instructions = crate::bytecode::deserialize_instructions(&bytecode);
                        let thread = ScriptThread::new(
                            self.next_thread_id(),
                            Some(clone_name.clone()),
                            instructions,
                        );
                        self.threads.push(thread);
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::DeleteThisClone => {
                if let Some(sprite_name) = &sprite_id {
                    if let Some(sprite) = self.sprites.get(sprite_name) {
                        if sprite.is_clone {
                            let name_to_remove = sprite_name.clone();
                            self.sprites.remove(&name_to_remove);
                            self.stop_sprite_threads(&name_to_remove);
                            return ExecutionResult::Finished;
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::Stop(target) => {
                use crate::thread::StopTarget;
                match target {
                    StopTarget::All => {
                        self.stop_all_threads();
                        return ExecutionResult::Finished;
                    }
                    StopTarget::ThisScript => {
                        return ExecutionResult::Finished;
                    }
                    StopTarget::OtherScriptsInSprite => {
                        let current_tid = thread.id;
                        if let Some(sprite_name) = &sprite_id {
                            for t in &mut self.threads {
                                if t.id != current_tid && t.sprite_id.as_deref() == Some(sprite_name) {
                                    t.state = ThreadState::Finished;
                                }
                            }
                        }
                    }
                }
                ExecutionResult::Continue
            }

            Instruction::WaitUntil(cond_bytecode) => {
                if !cond_bytecode.is_empty() {
                    let cond_instrs = crate::bytecode::deserialize_instructions(cond_bytecode);
                    if !cond_instrs.is_empty() {
                        let return_pc = thread.program_counter + 1;
                        let prev_instructions = std::mem::replace(&mut thread.instructions, cond_instrs);
                        thread.call_stack.push(crate::thread::CallFrame {
                            return_pc,
                            local_vars: thread.local_vars.clone(),
                            instructions: Some(prev_instructions),
                        });
                        thread.program_counter = usize::MAX;
                    }
                }
                ExecutionResult::Continue
            }

            // 其他指令暂时返回 Continue
            _ => ExecutionResult::Continue,
        }
    }

    /// 更新物理
    fn update_physics(&mut self) {
        // 边界检测等物理更新
    }

    /// 点击绿旗（启动项目）
    pub fn green_flag_clicked(&mut self) {
        // 停止所有现有线程
        self.stop_all_threads();

        // 重置计时器
        self.reset_timer();

        // 收集舞台的绿旗脚本
        let stage_scripts: Vec<Vec<u8>> = self.stage.scripts
            .iter()
            .filter(|s| s.event_type == crate::sprite::EventType::WhenFlagClicked)
            .map(|s| s.bytecode.clone())
            .collect();

        // 启动舞台脚本
        for bytecode in stage_scripts {
            let instructions = crate::bytecode::deserialize_instructions(&bytecode);
            let thread = ScriptThread::new(
                self.next_thread_id(),
                None,
                instructions,
            );
            self.threads.push(thread);
        }

        // 收集所有角色的绿旗脚本
        let sprite_scripts: Vec<(String, Vec<u8>)> = self.sprites
            .iter()
            .flat_map(|(name, sprite)| {
                sprite.scripts
                    .iter()
                    .filter(|s| s.event_type == crate::sprite::EventType::WhenFlagClicked)
                    .map(move |s| (name.clone(), s.bytecode.clone()))
            })
            .collect();

        // 启动角色脚本
        for (sprite_name, bytecode) in sprite_scripts {
            let instructions = crate::bytecode::deserialize_instructions(&bytecode);
            let thread = ScriptThread::new(
                self.next_thread_id(),
                Some(sprite_name),
                instructions,
            );
            self.threads.push(thread);
        }
    }

    /// 按键按下事件
    pub fn key_pressed(&mut self, key: &str) {
        let normalized_key = crate::input::Key::from_str(key);

        // 收集舞台的按键响应脚本
        let stage_scripts: Vec<Vec<u8>> = self.stage.scripts
            .iter()
            .filter_map(|s| {
                if let crate::sprite::EventType::WhenKeyPressed(script_key) = &s.event_type {
                    if script_key == key || normalized_key.is_some() && normalized_key == crate::input::Key::from_str(script_key) {
                        return Some(s.bytecode.clone());
                    }
                }
                None
            })
            .collect();

        // 启动舞台脚本
        for bytecode in stage_scripts {
            let instructions = crate::bytecode::deserialize_instructions(&bytecode);
            let thread = ScriptThread::new(
                self.next_thread_id(),
                None,
                instructions,
            );
            self.threads.push(thread);
        }

        // 收集所有角色的按键响应脚本
        let sprite_scripts: Vec<(String, Vec<u8>)> = self.sprites
            .iter()
            .flat_map(|(name, sprite)| {
                sprite.scripts
                    .iter()
                    .filter_map(move |s| {
                        if let crate::sprite::EventType::WhenKeyPressed(script_key) = &s.event_type {
                            if script_key == key || normalized_key.is_some() && normalized_key == crate::input::Key::from_str(script_key) {
                                return Some((name.clone(), s.bytecode.clone()));
                            }
                        }
                        None
                    })
            })
            .collect();

        // 启动角色脚本
        for (sprite_name, bytecode) in sprite_scripts {
            let instructions = crate::bytecode::deserialize_instructions(&bytecode);
            let thread = ScriptThread::new(
                self.next_thread_id(),
                Some(sprite_name),
                instructions,
            );
            self.threads.push(thread);
        }
    }

    /// 广播消息
    pub fn broadcast(&mut self, message: &str, wait: bool) -> Option<Vec<ThreadId>> {
        let mut spawned_threads = Vec::new();

        // 收集舞台的广播响应脚本
        let stage_scripts: Vec<Vec<u8>> = self.stage.scripts
            .iter()
            .filter_map(|s| {
                if let crate::sprite::EventType::WhenMessageReceived(script_msg) = &s.event_type {
                    if script_msg == message {
                        return Some(s.bytecode.clone());
                    }
                }
                None
            })
            .collect();

        // 启动舞台脚本
        for bytecode in stage_scripts {
            let thread_id = self.next_thread_id();
            let instructions = crate::bytecode::deserialize_instructions(&bytecode);
            let thread = ScriptThread::new(thread_id, None, instructions);
            self.threads.push(thread);
            spawned_threads.push(thread_id);
        }

        // 收集所有角色的广播响应脚本
        let sprite_scripts: Vec<(String, Vec<u8>)> = self.sprites
            .iter()
            .flat_map(|(name, sprite)| {
                sprite.scripts
                    .iter()
                    .filter_map(move |s| {
                        if let crate::sprite::EventType::WhenMessageReceived(script_msg) = &s.event_type {
                            if script_msg == message {
                                return Some((name.clone(), s.bytecode.clone()));
                            }
                        }
                        None
                    })
            })
            .collect();

        // 启动角色脚本
        for (sprite_name, bytecode) in sprite_scripts {
            let thread_id = self.next_thread_id();
            let instructions = crate::bytecode::deserialize_instructions(&bytecode);
            let thread = ScriptThread::new(thread_id, Some(sprite_name), instructions);
            self.threads.push(thread);
            spawned_threads.push(thread_id);
        }

        if wait && !spawned_threads.is_empty() {
            Some(spawned_threads)
        } else {
            None
        }
    }

    /// 角色点击事件
    pub fn sprite_clicked(&mut self, sprite_name: &str) {
        // 收集该角色的点击响应脚本
        let scripts: Vec<Vec<u8>> = if let Some(sprite) = self.sprites.get(sprite_name) {
            sprite.scripts
                .iter()
                .filter(|s| s.event_type == crate::sprite::EventType::WhenClicked)
                .map(|s| s.bytecode.clone())
                .collect()
        } else {
            Vec::new()
        };

        // 启动脚本
        for bytecode in scripts {
            let instructions = crate::bytecode::deserialize_instructions(&bytecode);
            let thread = ScriptThread::new(
                self.next_thread_id(),
                Some(sprite_name.to_string()),
                instructions,
            );
            self.threads.push(thread);
        }
    }

    /// 舞台点击事件
    pub fn stage_clicked(&mut self) {
        // 收集舞台的点击响应脚本
        let scripts: Vec<Vec<u8>> = self.stage.scripts
            .iter()
            .filter(|s| s.event_type == crate::sprite::EventType::WhenClicked)
            .map(|s| s.bytecode.clone())
            .collect();

        // 启动脚本
        for bytecode in scripts {
            let instructions = crate::bytecode::deserialize_instructions(&bytecode);
            let thread = ScriptThread::new(
                self.next_thread_id(),
                None,
                instructions,
            );
            self.threads.push(thread);
        }
    }

    /// 生成下一个线程 ID
    fn next_thread_id(&mut self) -> ThreadId {
        let id = self.next_thread_id;
        self.next_thread_id += 1;
        id
    }

    fn delete_from_list(list: &mut Vec<Value>, index_type: &crate::thread::ListIndex) {
        use crate::thread::ListIndex;
        match index_type {
            ListIndex::All => list.clear(),
            ListIndex::Last => {
                if !list.is_empty() {
                    list.pop();
                }
            }
            ListIndex::Random => {
                if !list.is_empty() {
                    use rand::prelude::*;
                    let mut rng = rand::rng();
                    let idx = rng.random_range(0..list.len());
                    list.remove(idx);
                }
            }
            ListIndex::Index(idx) => {
                if *idx > 0 && *idx <= list.len() {
                    list.remove(idx - 1);
                }
            }
        }
    }

    fn insert_into_list(list: &mut Vec<Value>, position: usize, value: Value) {
        let insert_pos = if position > 0 && position <= list.len() + 1 {
            position - 1
        } else {
            list.len()
        };
        list.insert(insert_pos, value);
    }

    fn replace_in_list(list: &mut Vec<Value>, index: usize, value: Value) {
        if index > 0 && index <= list.len() {
            list[index - 1] = value;
        }
    }

    /// 停止当前线程
    pub fn stop_this_thread(&mut self, thread_id: ThreadId) {
        self.threads.retain(|t| t.id != thread_id);
    }

    /// 检查线程是否完成
    pub fn is_thread_finished(&self, thread_id: ThreadId) -> bool {
        !self.threads.iter().any(|t| t.id == thread_id && t.state != ThreadState::Finished)
    }

    /// 等待多个线程完成
    pub fn wait_for_threads(&self, thread_ids: &[ThreadId]) -> bool {
        thread_ids.iter().all(|id| self.is_thread_finished(*id))
    }
}

/// 指令执行结果
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExecutionResult {
    /// 继续执行下一条指令
    Continue,
    /// 让步（暂停此线程）
    Yield,
    /// 线程完成
    Finished,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_runtime_creation() {
        let stage = Stage::default();
        let runtime = Runtime::new(stage);
        assert_eq!(runtime.frame_count, 0);
        assert_eq!(runtime.target_fps, 60.0);
    }

    #[test]
    fn test_add_sprite() {
        let stage = Stage::default();
        let mut runtime = Runtime::new(stage);

        let sprite = Sprite::new("test".to_string());
        runtime.add_sprite(sprite);

        assert!(runtime.get_sprite("test").is_some());
    }

    #[test]
    fn test_arithmetic_instructions() {
        let stage = Stage::default();
        let mut runtime = Runtime::new(stage);

        let instructions = vec![
            Instruction::PushConst(Value::Number(10.0)),
            Instruction::PushConst(Value::Number(5.0)),
            Instruction::Add,
        ];

        let _thread_id = runtime.start_thread(None, instructions);
        runtime.update(1.0 / 60.0);

        // 验证结果
        if let Some(thread) = runtime.threads.first() {
            if let Some(result) = thread.peek() {
                assert_eq!(result.as_number(), 15.0);
            }
        }
    }
}
