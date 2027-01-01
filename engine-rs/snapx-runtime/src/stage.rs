use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use crate::{value::Value, sprite::{Costume, Sound, Script, CustomBlock}};

/// 印章（Pen Stamp）数据
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PenStamp {
    pub x: f64,
    pub y: f64,
    pub direction: f64,
    pub size: f64,
    pub costume_index: usize,
    pub costume_name: Option<String>,
    pub ghost_effect: f64,
    pub color_effect: f64,
    pub brightness_effect: f64,
}

/// 舞台（Stage）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Stage {
    // ========== 基础属性 ==========
    pub width: f64,
    pub height: f64,

    // ========== 背景系统 ==========
    pub backdrops: Vec<Costume>, // 复用 Costume 结构
    pub current_backdrop: usize,

    // ========== 音频 ==========
    pub sounds: Vec<Sound>,
    pub volume: f64, // 0-100

    // ========== 全局数据 ==========
    pub variables: HashMap<String, Value>,
    pub lists: HashMap<String, Vec<Value>>,

    // ========== 脚本 ==========
    pub scripts: Vec<Script>,
    pub custom_blocks: HashMap<String, CustomBlock>,

    // ========== 画笔轨迹与印章 ==========
    pub pen_trails: Vec<PenTrail>,
    pub pen_stamps: Vec<PenStamp>,

    // ========== 广播消息 ==========
    pub broadcasts: HashMap<String, String>, // 消息名 -> 消息ID
}

/// 画笔轨迹
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PenTrail {
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
    pub color: crate::sprite::Color,
    pub size: f64,
}

impl Default for Stage {
    fn default() -> Self {
        Self {
            width: 480.0,
            height: 360.0,
            backdrops: Vec::new(),
            current_backdrop: 0,
            sounds: Vec::new(),
            volume: 100.0,
            variables: HashMap::new(),
            lists: HashMap::new(),
            scripts: Vec::new(),
            custom_blocks: HashMap::new(),
            pen_trails: Vec::new(),
            pen_stamps: Vec::new(),
            broadcasts: HashMap::new(),
        }
    }
}

impl Stage {
    /// 创建新舞台
    pub fn new(width: f64, height: f64) -> Self {
        Self {
            width,
            height,
            ..Default::default()
        }
    }

    /// 获取当前背景
    pub fn current_backdrop(&self) -> Option<&Costume> {
        self.backdrops.get(self.current_backdrop)
    }

    /// 切换背景
    pub fn switch_backdrop(&mut self, name: &str) -> bool {
        if let Some(index) = self.backdrops.iter().position(|b| b.name == name) {
            self.current_backdrop = index;
            true
        } else {
            false
        }
    }

    /// 下一个背景
    pub fn next_backdrop(&mut self) {
        if !self.backdrops.is_empty() {
            self.current_backdrop = (self.current_backdrop + 1) % self.backdrops.len();
        }
    }

    /// 注册广播消息
    pub fn register_broadcast(&mut self, message: String) -> String {
        if let Some(id) = self.broadcasts.get(&message) {
            id.clone()
        } else {
            let id = format!("broadcast_{}", self.broadcasts.len());
            self.broadcasts.insert(message, id.clone());
            id
        }
    }

    /// 获取变量
    pub fn get_variable(&self, name: &str) -> Option<&Value> {
        self.variables.get(name)
    }

    /// 设置变量
    pub fn set_variable(&mut self, name: String, value: Value) {
        self.variables.insert(name, value);
    }

    /// 获取列表
    pub fn get_list(&self, name: &str) -> Option<&Vec<Value>> {
        self.lists.get(name)
    }

    /// 设置列表
    pub fn set_list(&mut self, name: String, value: Vec<Value>) {
        self.lists.insert(name, value);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_stage_creation() {
        let stage = Stage::new(640.0, 480.0);
        assert_eq!(stage.width, 640.0);
        assert_eq!(stage.height, 480.0);
    }

    #[test]
    fn test_stage_variables() {
        let mut stage = Stage::default();
        stage.set_variable("score".to_string(), Value::Number(100.0));
        assert_eq!(stage.get_variable("score").unwrap().as_number(), 100.0);
    }

    #[test]
    fn test_broadcast_registration() {
        let mut stage = Stage::default();
        let id1 = stage.register_broadcast("start".to_string());
        let id2 = stage.register_broadcast("start".to_string());
        assert_eq!(id1, id2); // 相同消息返回相同ID
    }
}
