use std::collections::HashSet;

/// 输入状态管理
#[derive(Debug, Clone, Default)]
pub struct InputState {
    /// 当前按下的键
    pub keys_pressed: HashSet<Key>,

    /// 本帧按下的键（边缘触发）
    pub keys_just_pressed: HashSet<Key>,

    /// 本帧释放的键
    pub keys_just_released: HashSet<Key>,

    /// 鼠标位置（舞台坐标系，中心为原点）
    pub mouse_x: f64,
    pub mouse_y: f64,

    /// 鼠标按钮状态
    pub mouse_down: bool,
    pub mouse_just_pressed: bool,
    pub mouse_just_released: bool,

    /// 最后一次询问的答案
    pub answer: String,
}

/// 键码（支持中文键名）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Key {
    // 字母键
    A, B, C, D, E, F, G, H, I, J, K, L, M,
    N, O, P, Q, R, S, T, U, V, W, X, Y, Z,

    // 数字键
    Num0, Num1, Num2, Num3, Num4,
    Num5, Num6, Num7, Num8, Num9,

    // 方向键
    Up, Down, Left, Right,

    // 功能键
    Space,
    Enter,
    Escape,
    Backspace,
    Tab,
    Shift,
    Control,
    Alt,

    // 其他
    Any,
}

impl Key {
    /// 从字符串解析键（支持中文）
    pub fn from_str(s: &str) -> Option<Self> {
        match s.to_lowercase().as_str() {
            // 中文键名
            "空格" | " " | "space" => Some(Key::Space),
            "上" | "上箭头" | "up" | "arrowup" => Some(Key::Up),
            "下" | "下箭头" | "down" | "arrowdown" => Some(Key::Down),
            "左" | "左箭头" | "left" | "arrowleft" => Some(Key::Left),
            "右" | "右箭头" | "right" | "arrowright" => Some(Key::Right),
            "回车" | "enter" => Some(Key::Enter),
            "退格" | "backspace" => Some(Key::Backspace),

            // 字母
            "a" => Some(Key::A),
            "b" => Some(Key::B),
            "c" => Some(Key::C),
            "d" => Some(Key::D),
            "e" => Some(Key::E),
            "f" => Some(Key::F),
            "g" => Some(Key::G),
            "h" => Some(Key::H),
            "i" => Some(Key::I),
            "j" => Some(Key::J),
            "k" => Some(Key::K),
            "l" => Some(Key::L),
            "m" => Some(Key::M),
            "n" => Some(Key::N),
            "o" => Some(Key::O),
            "p" => Some(Key::P),
            "q" => Some(Key::Q),
            "r" => Some(Key::R),
            "s" => Some(Key::S),
            "t" => Some(Key::T),
            "u" => Some(Key::U),
            "v" => Some(Key::V),
            "w" => Some(Key::W),
            "x" => Some(Key::X),
            "y" => Some(Key::Y),
            "z" => Some(Key::Z),

            // 数字
            "0" => Some(Key::Num0),
            "1" => Some(Key::Num1),
            "2" => Some(Key::Num2),
            "3" => Some(Key::Num3),
            "4" => Some(Key::Num4),
            "5" => Some(Key::Num5),
            "6" => Some(Key::Num6),
            "7" => Some(Key::Num7),
            "8" => Some(Key::Num8),
            "9" => Some(Key::Num9),

            "任意" | "any" => Some(Key::Any),

            _ => None,
        }
    }

    /// 转换为显示名称（中文）
    pub fn to_display_name(&self) -> &str {
        match self {
            Key::Space => "空格",
            Key::Up => "上箭头",
            Key::Down => "下箭头",
            Key::Left => "左箭头",
            Key::Right => "右箭头",
            Key::Enter => "回车",
            Key::Backspace => "退格",
            Key::Any => "任意键",
            _ => "键",
        }
    }
}

impl InputState {
    pub fn new() -> Self {
        Self::default()
    }

    /// 开始新的一帧（清除边缘触发状态）
    pub fn begin_frame(&mut self) {
        self.keys_just_pressed.clear();
        self.keys_just_released.clear();
        self.mouse_just_pressed = false;
        self.mouse_just_released = false;
    }

    /// 按下键
    pub fn press_key(&mut self, key: Key) {
        if !self.keys_pressed.contains(&key) {
            self.keys_just_pressed.insert(key);
        }
        self.keys_pressed.insert(key);
    }

    /// 释放键
    pub fn release_key(&mut self, key: Key) {
        if self.keys_pressed.contains(&key) {
            self.keys_just_released.insert(key);
        }
        self.keys_pressed.remove(&key);
    }

    /// 检查键是否被按住
    pub fn is_key_down(&self, key: Key) -> bool {
        if key == Key::Any {
            !self.keys_pressed.is_empty()
        } else {
            self.keys_pressed.contains(&key)
        }
    }

    /// 检查键是否刚被按下
    pub fn is_key_just_pressed(&self, key: Key) -> bool {
        if key == Key::Any {
            !self.keys_just_pressed.is_empty()
        } else {
            self.keys_just_pressed.contains(&key)
        }
    }

    /// 更新鼠标位置
    pub fn update_mouse(&mut self, x: f64, y: f64) {
        self.mouse_x = x;
        self.mouse_y = y;
    }

    /// 按下鼠标
    pub fn press_mouse(&mut self) {
        if !self.mouse_down {
            self.mouse_just_pressed = true;
        }
        self.mouse_down = true;
    }

    /// 释放鼠标
    pub fn release_mouse(&mut self) {
        if self.mouse_down {
            self.mouse_just_released = true;
        }
        self.mouse_down = false;
    }

    /// 设置答案
    pub fn set_answer(&mut self, answer: String) {
        self.answer = answer;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_key_parsing() {
        assert_eq!(Key::from_str("空格"), Some(Key::Space));
        assert_eq!(Key::from_str("上"), Some(Key::Up));
        assert_eq!(Key::from_str("a"), Some(Key::A));
    }

    #[test]
    fn test_key_press() {
        let mut input = InputState::new();
        input.press_key(Key::Space);
        assert!(input.is_key_down(Key::Space));
        assert!(input.is_key_just_pressed(Key::Space));

        input.begin_frame();
        assert!(input.is_key_down(Key::Space));
        assert!(!input.is_key_just_pressed(Key::Space));
    }

    #[test]
    fn test_any_key() {
        let mut input = InputState::new();
        input.press_key(Key::A);
        assert!(input.is_key_down(Key::Any));
    }
}
