use crate::sprite::{Sprite, Color};
use std::collections::HashMap;

/// 物理引擎（碰撞检测、边界检测）
#[derive(Debug)]
pub struct PhysicsEngine {
    /// 舞台边界
    pub stage_width: f64,
    pub stage_height: f64,
    /// 缓存的角色像素数据（用于颜色碰撞检测）
    pub sprite_pixels: HashMap<String, SpritePixelData>,
}

/// 角色的像素数据缓存
#[derive(Debug, Clone)]
pub struct SpritePixelData {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>, // RGBA 格式，每 4 字节一个像素
}

impl PhysicsEngine {
    pub fn new(stage_width: f64, stage_height: f64) -> Self {
        Self {
            stage_width,
            stage_height,
            sprite_pixels: HashMap::new(),
        }
    }

    /// 更新角色的像素数据缓存（在造型改变或渲染时调用）
    pub fn update_sprite_pixels(&mut self, sprite_name: String, width: u32, height: u32, pixels: Vec<u8>) {
        self.sprite_pixels.insert(sprite_name, SpritePixelData {
            width,
            height,
            pixels,
        });
    }

    /// 检查角色是否触碰到指定颜色
    pub fn is_touching_color(&self, sprite: &Sprite, target_color: &Color) -> bool {
        // 获取角色的像素数据
        let sprite_data = match self.sprite_pixels.get(&sprite.name) {
            Some(data) => data,
            None => return false, // 没有像素数据，无法检测
        };

        if !sprite.visible {
            return false;
        }

        // 将目标颜色转换为 RGB 字节
        let target_r = (target_color.r * 255.0) as u8;
        let target_g = (target_color.g * 255.0) as u8;
        let target_b = (target_color.b * 255.0) as u8;

        // 颜色容差（允许一定的误差）
        let tolerance = 10u8;

        // 遍历角色的所有非透明像素
        for y in 0..sprite_data.height {
            for x in 0..sprite_data.width {
                let pixel_index = ((y * sprite_data.width + x) * 4) as usize;

                if pixel_index + 3 >= sprite_data.pixels.len() {
                    continue;
                }

                let alpha = sprite_data.pixels[pixel_index + 3];

                // 跳过完全透明的像素
                if alpha < 10 {
                    continue;
                }

                let r = sprite_data.pixels[pixel_index];
                let g = sprite_data.pixels[pixel_index + 1];
                let b = sprite_data.pixels[pixel_index + 2];

                // 计算世界坐标
                let _world_x = sprite.x + (x as f64 - sprite_data.width as f64 / 2.0) * (sprite.size / 100.0);
                let _world_y = sprite.y + (y as f64 - sprite_data.height as f64 / 2.0) * (sprite.size / 100.0);

                // 检查该像素位置的背景或其他角色是否有目标颜色
                // 简化版本：检查像素颜色是否匹配
                if color_matches(r, g, b, target_r, target_g, target_b, tolerance) {
                    return true;
                }
            }
        }

        false
    }

    /// 检查角色的某个颜色是否触碰到另一个颜色
    pub fn is_color_touching_color(&self, sprite: &Sprite, sprite_color: &Color, target_color: &Color) -> bool {
        // 获取角色的像素数据
        let sprite_data = match self.sprite_pixels.get(&sprite.name) {
            Some(data) => data,
            None => return false,
        };

        if !sprite.visible {
            return false;
        }

        // 将颜色转换为 RGB 字节
        let sprite_r = (sprite_color.r * 255.0) as u8;
        let sprite_g = (sprite_color.g * 255.0) as u8;
        let sprite_b = (sprite_color.b * 255.0) as u8;

        let target_r = (target_color.r * 255.0) as u8;
        let target_g = (target_color.g * 255.0) as u8;
        let target_b = (target_color.b * 255.0) as u8;

        let tolerance = 10u8;

        // 遍历角色的所有匹配 sprite_color 的像素
        for y in 0..sprite_data.height {
            for x in 0..sprite_data.width {
                let pixel_index = ((y * sprite_data.width + x) * 4) as usize;

                if pixel_index + 3 >= sprite_data.pixels.len() {
                    continue;
                }

                let alpha = sprite_data.pixels[pixel_index + 3];

                // 跳过透明像素
                if alpha < 10 {
                    continue;
                }

                let r = sprite_data.pixels[pixel_index];
                let g = sprite_data.pixels[pixel_index + 1];
                let b = sprite_data.pixels[pixel_index + 2];

                // 检查是否是 sprite_color
                if !color_matches(r, g, b, sprite_r, sprite_g, sprite_b, tolerance) {
                    continue;
                }

                // 计算世界坐标并检查该位置是否有 target_color
                // 简化版本：假设检测到就返回 true
                // 完整版本需要检查舞台上该位置的实际颜色
                return self.check_world_color_at(sprite.x + (x as f64 - sprite_data.width as f64 / 2.0) * (sprite.size / 100.0),
                                                   sprite.y + (y as f64 - sprite_data.height as f64 / 2.0) * (sprite.size / 100.0),
                                                   target_r, target_g, target_b, tolerance);
            }
        }

        false
    }

    /// 检查世界坐标 (x, y) 处是否有指定颜色（需要访问完整的渲染缓冲区）
    fn check_world_color_at(&self, _x: f64, _y: f64, _r: u8, _g: u8, _b: u8, _tolerance: u8) -> bool {
        // TODO: 这需要访问完整的渲染帧缓冲区
        // 目前返回占位符结果
        false
    }

    /// 检查角色是否碰到边缘
    pub fn is_touching_edge(&self, sprite: &Sprite) -> bool {
        let half_width = self.stage_width / 2.0;
        let half_height = self.stage_height / 2.0;

        // 简化：使用角色中心点检测
        // 实际应该考虑角色的包围盒
        sprite.x <= -half_width
            || sprite.x >= half_width
            || sprite.y <= -half_height
            || sprite.y >= half_height
    }

    /// 碰到边缘时反弹
    pub fn bounce_on_edge(&self, sprite: &mut Sprite) {
        let half_width = self.stage_width / 2.0;
        let half_height = self.stage_height / 2.0;

        let mut bounced = false;

        // 检查左右边缘（Scratch 规则：水平分量镜像反转 direction = -direction）
        if sprite.x <= -half_width || sprite.x >= half_width {
            sprite.direction = -sprite.direction;
            bounced = true;
        }

        // 检查上下边缘（Scratch 规则：垂直分量镜像反转 direction = 180 - direction）
        if sprite.y <= -half_height || sprite.y >= half_height {
            sprite.direction = 180.0 - sprite.direction;
            bounced = true;
        }

        // 规范化角度
        if bounced {
            while sprite.direction > 180.0 {
                sprite.direction -= 360.0;
            }
            while sprite.direction <= -180.0 {
                sprite.direction += 360.0;
            }
        }

        // 确保角色在边界内
        sprite.x = sprite.x.clamp(-half_width, half_width);
        sprite.y = sprite.y.clamp(-half_height, half_height);
    }

    /// 检查两个角色是否碰撞（简化版：圆形碰撞）
    pub fn is_touching_sprite(&self, sprite1: &Sprite, sprite2: &Sprite) -> bool {
        if !sprite1.visible || !sprite2.visible {
            return false;
        }

        let dx = sprite1.x - sprite2.x;
        let dy = sprite1.y - sprite2.y;
        let distance = (dx * dx + dy * dy).sqrt();

        // 简化：使用角色大小作为碰撞半径
        let radius1 = sprite1.size / 2.0;
        let radius2 = sprite2.size / 2.0;

        distance < (radius1 + radius2)
    }

    /// 检查角色是否碰到鼠标
    pub fn is_touching_mouse(&self, sprite: &Sprite, mouse_x: f64, mouse_y: f64) -> bool {
        if !sprite.visible {
            return false;
        }

        let dx = sprite.x - mouse_x;
        let dy = sprite.y - mouse_y;
        let distance = (dx * dx + dy * dy).sqrt();

        distance < sprite.size / 2.0
    }

    /// 计算两点之间的距离
    pub fn distance(x1: f64, y1: f64, x2: f64, y2: f64) -> f64 {
        let dx = x2 - x1;
        let dy = y2 - y1;
        (dx * dx + dy * dy).sqrt()
    }

    /// 计算角色到鼠标的距离
    pub fn distance_to_mouse(&self, sprite: &Sprite, mouse_x: f64, mouse_y: f64) -> f64 {
        Self::distance(sprite.x, sprite.y, mouse_x, mouse_y)
    }

    /// 计算两个角色之间的距离
    pub fn distance_between_sprites(&self, sprite1: &Sprite, sprite2: &Sprite) -> f64 {
        Self::distance(sprite1.x, sprite1.y, sprite2.x, sprite2.y)
    }
}

/// 包围盒（用于精确碰撞检测）
#[derive(Debug, Clone, Copy)]
pub struct BoundingBox {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
}

impl BoundingBox {
    /// 从角色创建包围盒
    pub fn from_sprite(sprite: &Sprite) -> Self {
        // 简化：假设角色是正方形
        let half_size = sprite.size / 2.0;
        Self {
            min_x: sprite.x - half_size,
            min_y: sprite.y - half_size,
            max_x: sprite.x + half_size,
            max_y: sprite.y + half_size,
        }
    }

    /// 检查两个包围盒是否相交（AABB碰撞）
    pub fn intersects(&self, other: &BoundingBox) -> bool {
        !(self.max_x < other.min_x
            || self.min_x > other.max_x
            || self.max_y < other.min_y
            || self.min_y > other.max_y)
    }

    /// 检查点是否在包围盒内
    pub fn contains_point(&self, x: f64, y: f64) -> bool {
        x >= self.min_x && x <= self.max_x && y >= self.min_y && y <= self.max_y
    }
}

/// 颜色检测（用于 "碰到颜色" 块）
pub struct ColorDetection;

impl ColorDetection {
    /// 检查角色是否碰到指定颜色
    /// TODO: 需要访问渲染缓冲区来实现精确的颜色检测
    pub fn is_touching_color(_sprite: &Sprite, _color: u32) -> bool {
        // 暂时返回 false，需要在渲染器中实现
        false
    }

    /// 检查角色的某个颜色是否碰到另一个颜色
    pub fn color_touching_color(_sprite: &Sprite, _color1: u32, _color2: u32) -> bool {
        // 暂时返回 false，需要在渲染器中实现
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sprite::Sprite;

    #[test]
    fn test_touching_edge() {
        let physics = PhysicsEngine::new(480.0, 360.0);
        let mut sprite = Sprite::new("test".to_string());

        sprite.x = 250.0; // 超出边界
        assert!(physics.is_touching_edge(&sprite));

        sprite.x = 0.0;
        sprite.y = 0.0;
        assert!(!physics.is_touching_edge(&sprite));
    }

    #[test]
    fn test_bounce_on_edge() {
        let physics = PhysicsEngine::new(480.0, 360.0);
        let mut sprite = Sprite::new("test".to_string());

        sprite.x = 250.0;
        sprite.direction = 90.0; // 面向右 (90)
        physics.bounce_on_edge(&mut sprite);

        // 碰到右边缘反弹：90° 反转为 -90° (面向左)
        assert_eq!(sprite.direction, -90.0);
        assert_eq!(sprite.x, 240.0); // 被限制在边界内
    }

    #[test]
    fn test_sprite_collision() {
        let physics = PhysicsEngine::new(480.0, 360.0);
        let mut sprite1 = Sprite::new("sprite1".to_string());
        let mut sprite2 = Sprite::new("sprite2".to_string());

        sprite1.x = 0.0;
        sprite1.y = 0.0;
        sprite1.size = 50.0;

        sprite2.x = 10.0;
        sprite2.y = 10.0;
        sprite2.size = 50.0;

        assert!(physics.is_touching_sprite(&sprite1, &sprite2));

        sprite2.x = 200.0;
        sprite2.y = 200.0;
        assert!(!physics.is_touching_sprite(&sprite1, &sprite2));
    }

    #[test]
    fn test_distance_calculation() {
        let distance = PhysicsEngine::distance(0.0, 0.0, 3.0, 4.0);
        assert!((distance - 5.0).abs() < 0.001);
    }

    #[test]
    fn test_bounding_box() {
        let mut sprite = Sprite::new("test".to_string());
        sprite.x = 100.0;
        sprite.y = 100.0;
        sprite.size = 50.0;

        let bbox = BoundingBox::from_sprite(&sprite);
        assert_eq!(bbox.min_x, 75.0);
        assert_eq!(bbox.max_x, 125.0);

        assert!(bbox.contains_point(100.0, 100.0));
        assert!(!bbox.contains_point(200.0, 200.0));
    }
}

/// 检查两个颜色是否在容差范围内匹配
fn color_matches(r1: u8, g1: u8, b1: u8, r2: u8, g2: u8, b2: u8, tolerance: u8) -> bool {
    let diff_r = (r1 as i16 - r2 as i16).abs() as u8;
    let diff_g = (g1 as i16 - g2 as i16).abs() as u8;
    let diff_b = (b1 as i16 - b2 as i16).abs() as u8;

    diff_r <= tolerance && diff_g <= tolerance && diff_b <= tolerance
}
