use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use crate::value::Value;

/// 角色（Sprite）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Sprite {
    // ========== 标识 ==========
    pub name: String,
    pub is_clone: bool,
    pub parent: Option<String>, // 克隆体的父角色名称

    // ========== 视觉 ==========
    pub costumes: Vec<Costume>,
    pub current_costume: usize,
    pub visible: bool,

    // ========== 变换 ==========
    pub x: f64,
    pub y: f64,
    pub direction: f64, // -179 到 180，0=上，90=右
    pub size: f64,      // 百分比，100 = 原始大小
    pub rotation_style: RotationStyle,

    // ========== 图形特效 ==========
    pub effects: GraphicEffects,

    // ========== 图层 ==========
    pub layer_order: i32,

    // ========== 交互 ==========
    pub draggable: bool,

    // ========== 对话气泡 ==========
    pub speech_bubble: Option<String>,
    pub thought_bubble: Option<String>,
    pub is_asking: bool, // 是否正在提问等待输入

    // ========== 音频 ==========
    pub sounds: Vec<Sound>,
    pub volume: f64, // 0-100

    // ========== 画笔（Scratch 扩展）==========
    pub pen_down: bool,
    pub pen_color: Color,
    pub pen_size: f64,
    pub pen_hue: f64,          // 0-100 色相
    pub pen_saturation: f64,   // 0-100 饱和度
    pub pen_brightness: f64,   // 0-100 亮度
    pub pen_transparency: f64, // 0=不透明, 100=完全透明

    // ========== 数据 ==========
    pub variables: HashMap<String, Value>,
    pub lists: HashMap<String, Vec<Value>>,

    // ========== 脚本（暂时存储为字节码）==========
    pub scripts: Vec<Script>,
    pub custom_blocks: HashMap<String, CustomBlock>,
}

/// 造型
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Costume {
    pub name: String,
    pub asset_id: String,
    pub data_format: ImageFormat,
    pub bitmap_resolution: u32, // 1 或 2（视网膜屏）
    pub rotation_center_x: f64,
    pub rotation_center_y: f64,
    #[serde(skip)]
    pub texture: Option<TextureHandle>, // GPU 纹理句柄（运行时加载）
}

/// 图像格式
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ImageFormat {
    SVG,
    PNG,
    JPG,
}

/// 纹理句柄（GPU）
#[derive(Debug, Clone)]
pub struct TextureHandle {
    pub width: u32,
    pub height: u32,
    // 实际的 wgpu 纹理会在渲染器中管理
}

/// 声音
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Sound {
    pub name: String,
    pub asset_id: String,
    pub data_format: AudioFormat,
    pub rate: u32,        // 采样率（如 44100, 48000）
    pub sample_count: u32,
}

/// 音频格式
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AudioFormat {
    WAV,
    MP3,
    OGG,
}

/// 旋转方式
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RotationStyle {
    AllAround,   // 全方向旋转
    LeftRight,   // 左右翻转（只镜像，不旋转）
    DontRotate,  // 不旋转
}

/// 图形特效
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GraphicEffects {
    pub color: f64,      // 颜色特效 -100 到 100
    pub fisheye: f64,    // 鱼眼特效 0 到 100
    pub whirl: f64,      // 漩涡特效 -100 到 100
    pub pixelate: f64,   // 像素化特效 0 到 100
    pub mosaic: f64,     // 马赛克特效 0 到 100
    pub brightness: f64, // 亮度特效 -100 到 100
    pub ghost: f64,      // 虚像特效（透明度）0=不透明, 100=透明
}

impl Default for GraphicEffects {
    fn default() -> Self {
        Self {
            color: 0.0,
            fisheye: 0.0,
            whirl: 0.0,
            pixelate: 0.0,
            mosaic: 0.0,
            brightness: 0.0,
            ghost: 0.0,
        }
    }
}

impl GraphicEffects {
    pub fn clear(&mut self) {
        *self = Self::default();
    }
}

/// 颜色（RGBA）
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Color {
    pub r: f32, // 0.0 - 1.0
    pub g: f32,
    pub b: f32,
    pub a: f32,
}

impl Color {
    pub fn from_hex(hex: u32) -> Self {
        Self {
            r: ((hex >> 16) & 0xFF) as f32 / 255.0,
            g: ((hex >> 8) & 0xFF) as f32 / 255.0,
            b: (hex & 0xFF) as f32 / 255.0,
            a: 1.0,
        }
    }

    pub fn black() -> Self {
        Self { r: 0.0, g: 0.0, b: 0.0, a: 1.0 }
    }

    /// 从 HSV（H: 0-360, S: 0-1, V: 0-1）转换
    pub fn from_hsv(h: f32, s: f32, v: f32, a: f32) -> Self {
        let c = v * s;
        let h_prime = (h.rem_euclid(360.0)) / 60.0;
        let x = c * (1.0 - (h_prime.rem_euclid(2.0) - 1.0).abs());
        let (r1, g1, b1) = if h_prime < 1.0 {
            (c, x, 0.0)
        } else if h_prime < 2.0 {
            (x, c, 0.0)
        } else if h_prime < 3.0 {
            (0.0, c, x)
        } else if h_prime < 4.0 {
            (0.0, x, c)
        } else if h_prime < 5.0 {
            (x, 0.0, c)
        } else {
            (c, 0.0, x)
        };
        let m = v - c;
        Self {
            r: (r1 + m).clamp(0.0, 1.0),
            g: (g1 + m).clamp(0.0, 1.0),
            b: (b1 + m).clamp(0.0, 1.0),
            a: a.clamp(0.0, 1.0),
        }
    }
}

/// 脚本（字节码序列）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Script {
    pub id: String,
    pub event_type: EventType,
    pub bytecode: Vec<u8>,
}

/// 事件类型
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum EventType {
    WhenFlagClicked,
    WhenKeyPressed(String),
    WhenClicked,
    WhenBackdropSwitches(String),
    WhenMessageReceived(String),
    WhenCloneStarts,
}

/// 自定义块定义
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomBlock {
    pub name: String,
    pub params: Vec<String>,
    pub bytecode: Vec<u8>,
}

impl Sprite {
    /// 创建新角色
    pub fn new(name: String) -> Self {
        Self {
            name,
            is_clone: false,
            parent: None,
            costumes: Vec::new(),
            current_costume: 0,
            visible: true,
            x: 0.0,
            y: 0.0,
            direction: 90.0,
            size: 100.0,
            rotation_style: RotationStyle::AllAround,
            effects: GraphicEffects::default(),
            layer_order: 0,
            draggable: false,
            speech_bubble: None,
            thought_bubble: None,
            is_asking: false,
            sounds: Vec::new(),
            volume: 100.0,
            pen_down: false,
            pen_color: Color::black(),
            pen_size: 1.0,
            pen_hue: 66.67, // 默认蓝色对应的 Scratch 色相 (240/360*100)
            pen_saturation: 100.0,
            pen_brightness: 100.0,
            pen_transparency: 0.0,
            variables: HashMap::new(),
            lists: HashMap::new(),
            scripts: Vec::new(),
            custom_blocks: HashMap::new(),
        }
    }

    /// 创建克隆体
    pub fn create_clone(&self) -> Self {
        let mut clone = self.clone();
        clone.is_clone = true;
        clone.parent = Some(self.name.clone());
        clone.name = format!("{}_clone_{}", self.name, uuid::Uuid::new_v4());
        clone
    }

    /// 移动到指定位置
    pub fn move_to(&mut self, x: f64, y: f64) {
        self.x = x;
        self.y = y;
    }

    /// 重新根据 HSV 和 Transparency 重新计算 RGBA 画笔颜色
    pub fn update_pen_color_from_params(&mut self) {
        let h = (self.pen_hue * 3.6) as f32; // 0..100 -> 0..360
        let s = (self.pen_saturation / 100.0) as f32;
        let v = (self.pen_brightness / 100.0) as f32;
        let a = ((100.0 - self.pen_transparency) / 100.0) as f32;
        self.pen_color = Color::from_hsv(h, s, v, a);
    }

    /// 朝当前方向移动
    pub fn move_steps(&mut self, steps: f64) {
        let radians = self.direction.to_radians();
        self.x += steps * radians.sin();
        self.y += steps * radians.cos();
    }

    /// 转动
    pub fn turn(&mut self, degrees: f64) {
        self.direction += degrees;
        // 规范化到 -179 到 180
        while self.direction > 180.0 {
            self.direction -= 360.0;
        }
        while self.direction <= -180.0 {
            self.direction += 360.0;
        }
    }

    /// 面向指定角度
    pub fn point_in_direction(&mut self, direction: f64) {
        self.direction = direction;
        while self.direction > 180.0 {
            self.direction -= 360.0;
        }
        while self.direction <= -180.0 {
            self.direction += 360.0;
        }
    }

    /// 面向某个点
    pub fn point_towards(&mut self, target_x: f64, target_y: f64) {
        let dx = target_x - self.x;
        let dy = target_y - self.y;
        if dx == 0.0 && dy == 0.0 {
            return;
        }
        // Scratch 坐标系：0度=上，90度=右
        // atan2 返回数学角度，需要转换
        let angle = dx.atan2(dy).to_degrees();
        self.direction = angle;
    }

    /// 获取当前造型
    pub fn current_costume(&self) -> Option<&Costume> {
        self.costumes.get(self.current_costume)
    }

    /// 切换造型
    pub fn switch_costume(&mut self, name: &str) -> bool {
        if let Some(index) = self.costumes.iter().position(|c| c.name == name) {
            self.current_costume = index;
            true
        } else {
            false
        }
    }

    /// 下一个造型
    pub fn next_costume(&mut self) {
        if !self.costumes.is_empty() {
            self.current_costume = (self.current_costume + 1) % self.costumes.len();
        }
    }

    /// 清除图形特效
    pub fn clear_effects(&mut self) {
        self.effects.clear();
    }

    /// 移动到最前面
    pub fn go_to_front(&mut self, max_layer: i32) {
        self.layer_order = max_layer + 1;
    }

    /// 移动到最后面
    pub fn go_to_back(&mut self) {
        self.layer_order = 0;
    }
}

// 添加 uuid 依赖的占位符（实际需要在 Cargo.toml 中添加）
mod uuid {
    pub struct Uuid;
    impl Uuid {
        pub fn new_v4() -> String {
            use std::time::{SystemTime, UNIX_EPOCH};
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            format!("{:x}", nanos)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sprite_movement() {
        let mut sprite = Sprite::new("test".to_string());
        sprite.point_in_direction(90.0); // 面向右
        sprite.move_steps(10.0);
        assert!((sprite.x - 10.0).abs() < 0.001);
        assert!((sprite.y - 0.0).abs() < 0.001);
    }

    #[test]
    fn test_sprite_rotation() {
        let mut sprite = Sprite::new("test".to_string());
        sprite.turn(90.0);
        assert_eq!(sprite.direction, 180.0);

        sprite.turn(90.0);
        assert_eq!(sprite.direction, -90.0);
    }

    #[test]
    fn test_point_towards() {
        let mut sprite = Sprite::new("test".to_string());
        sprite.point_towards(10.0, 0.0);
        assert!((sprite.direction - 90.0).abs() < 0.001);
    }
}
