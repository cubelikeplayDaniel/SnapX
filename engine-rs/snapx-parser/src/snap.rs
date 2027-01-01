use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::Read;
use crate::error::{ParseError, ParseResult};
use quick_xml::events::Event;
use quick_xml::Reader;

/// Snap! (.xml) 文件解析器
pub struct SnapParser;

impl SnapParser {
    /// 从文件路径解析 Snap! 文件
    pub fn parse_file(path: &str) -> ParseResult<SnapProject> {
        let mut file = File::open(path)?;
        let mut content = String::new();
        file.read_to_string(&mut content)?;
        Self::parse_str(&content)
    }

    /// 从字符串解析 Snap! XML
    pub fn parse_str(xml: &str) -> ParseResult<SnapProject> {
        let mut reader = Reader::from_str(xml);
        reader.trim_text(true);

        let mut project = SnapProject {
            name: "Untitled".to_string(),
            app: "Snap! 8.0".to_string(),
            version: "1".to_string(),
            stage: SnapStage::default(),
            sprites: Vec::new(),
            variables: Vec::new(),
            blocks: Vec::new(),
        };

        let mut buf = Vec::new();

        loop {
            match reader.read_event_into(&mut buf) {
                Ok(Event::Start(e)) => {
                    match e.name().as_ref() {
                        b"project" => {
                            // 读取项目属性
                            for attr in e.attributes() {
                                if let Ok(attr) = attr {
                                    match attr.key.as_ref() {
                                        b"name" => {
                                            project.name = String::from_utf8_lossy(&attr.value).to_string();
                                        }
                                        b"app" => {
                                            project.app = String::from_utf8_lossy(&attr.value).to_string();
                                        }
                                        b"version" => {
                                            project.version = String::from_utf8_lossy(&attr.value).to_string();
                                        }
                                        _ => {}
                                    }
                                }
                            }
                        }
                        b"stage" => {
                            project.stage = Self::parse_stage(&mut reader)?;
                        }
                        b"sprite" => {
                            project.sprites.push(Self::parse_sprite(&mut reader)?);
                        }
                        b"variables" => {
                            project.variables = Self::parse_variables(&mut reader)?;
                        }
                        _ => {}
                    }
                }
                Ok(Event::Eof) => break,
                Err(e) => return Err(ParseError::Xml(format!("XML parse error: {}", e))),
                _ => {}
            }
            buf.clear();
        }

        Ok(project)
    }

    /// 解析舞台
    fn parse_stage(reader: &mut Reader<&[u8]>) -> ParseResult<SnapStage> {
        let mut stage = SnapStage::default();
        let mut buf = Vec::new();

        loop {
            match reader.read_event_into(&mut buf) {
                Ok(Event::Start(e)) => {
                    match e.name().as_ref() {
                        b"pentrails" => {
                            // 跳过画笔轨迹数据
                            Self::skip_element(reader, b"pentrails")?;
                        }
                        b"costumes" => {
                            stage.costumes = Self::parse_costumes(reader)?;
                        }
                        b"sounds" => {
                            stage.sounds = Self::parse_sounds(reader)?;
                        }
                        b"variables" => {
                            stage.variables = Self::parse_variables(reader)?;
                        }
                        b"blocks" => {
                            stage.custom_blocks = Self::parse_block_definitions(reader)?;
                        }
                        b"scripts" => {
                            stage.scripts = Self::parse_scripts(reader)?;
                        }
                        _ => {}
                    }
                }
                Ok(Event::End(e)) if e.name().as_ref() == b"stage" => break,
                Ok(Event::Eof) => break,
                Err(e) => return Err(ParseError::Xml(format!("Stage parse error: {}", e))),
                _ => {}
            }
            buf.clear();
        }

        Ok(stage)
    }

    /// 解析角色
    fn parse_sprite(reader: &mut Reader<&[u8]>) -> ParseResult<SnapSprite> {
        let mut sprite = SnapSprite {
            name: String::new(),
            x: 0.0,
            y: 0.0,
            heading: 90.0,
            scale: 1.0,
            visible: true,
            draggable: false,
            rotation_style: 0,
            costumes: Vec::new(),
            costume_index: 0,
            sounds: Vec::new(),
            scripts: Vec::new(),
            variables: Vec::new(),
            custom_blocks: Vec::new(),
        };

        let mut buf = Vec::new();

        loop {
            match reader.read_event_into(&mut buf) {
                Ok(Event::Start(e)) => {
                    match e.name().as_ref() {
                        b"costumes" => {
                            sprite.costumes = Self::parse_costumes(reader)?;
                        }
                        b"sounds" => {
                            sprite.sounds = Self::parse_sounds(reader)?;
                        }
                        b"variables" => {
                            sprite.variables = Self::parse_variables(reader)?;
                        }
                        b"blocks" => {
                            sprite.custom_blocks = Self::parse_block_definitions(reader)?;
                        }
                        b"scripts" => {
                            sprite.scripts = Self::parse_scripts(reader)?;
                        }
                        _ => {}
                    }
                }
                Ok(Event::Empty(e)) => {
                    // 处理自闭合标签属性
                    if e.name().as_ref() == b"sprite" {
                        for attr in e.attributes() {
                            if let Ok(attr) = attr {
                                match attr.key.as_ref() {
                                    b"name" => {
                                        sprite.name = String::from_utf8_lossy(&attr.value).to_string();
                                    }
                                    b"x" => {
                                        if let Ok(v) = String::from_utf8_lossy(&attr.value).parse() {
                                            sprite.x = v;
                                        }
                                    }
                                    b"y" => {
                                        if let Ok(v) = String::from_utf8_lossy(&attr.value).parse() {
                                            sprite.y = v;
                                        }
                                    }
                                    b"heading" => {
                                        if let Ok(v) = String::from_utf8_lossy(&attr.value).parse() {
                                            sprite.heading = v;
                                        }
                                    }
                                    b"scale" => {
                                        if let Ok(v) = String::from_utf8_lossy(&attr.value).parse() {
                                            sprite.scale = v;
                                        }
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                }
                Ok(Event::End(e)) if e.name().as_ref() == b"sprite" => break,
                Ok(Event::Eof) => break,
                Err(e) => return Err(ParseError::Xml(format!("Sprite parse error: {}", e))),
                _ => {}
            }
            buf.clear();
        }

        Ok(sprite)
    }

    /// 解析造型列表
    fn parse_costumes(_reader: &mut Reader<&[u8]>) -> ParseResult<Vec<SnapCostume>> {
        // TODO: 实现完整的造型解析
        Ok(Vec::new())
    }

    /// 解析声音列表
    fn parse_sounds(_reader: &mut Reader<&[u8]>) -> ParseResult<Vec<SnapSound>> {
        // TODO: 实现完整的声音解析
        Ok(Vec::new())
    }

    /// 解析变量列表
    fn parse_variables(_reader: &mut Reader<&[u8]>) -> ParseResult<Vec<SnapVariable>> {
        // TODO: 实现完整的变量解析
        Ok(Vec::new())
    }

    /// 解析自定义块定义
    fn parse_block_definitions(_reader: &mut Reader<&[u8]>) -> ParseResult<Vec<SnapBlockDefinition>> {
        // TODO: 实现完整的自定义块解析
        Ok(Vec::new())
    }

    /// 解析脚本列表
    fn parse_scripts(_reader: &mut Reader<&[u8]>) -> ParseResult<Vec<SnapScript>> {
        // TODO: 实现完整的脚本解析
        Ok(Vec::new())
    }

    /// 跳过一个元素
    fn skip_element(reader: &mut Reader<&[u8]>, tag: &[u8]) -> ParseResult<()> {
        let mut buf = Vec::new();
        let mut depth = 1;

        loop {
            match reader.read_event_into(&mut buf) {
                Ok(Event::Start(e)) if e.name().as_ref() == tag => depth += 1,
                Ok(Event::End(e)) if e.name().as_ref() == tag => {
                    depth -= 1;
                    if depth == 0 {
                        break;
                    }
                }
                Ok(Event::Eof) => break,
                Err(e) => return Err(ParseError::Xml(format!("Skip error: {}", e))),
                _ => {}
            }
            buf.clear();
        }

        Ok(())
    }
}

/// Snap! 项目结构
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapProject {
    /// 项目名称
    pub name: String,

    /// 应用名称和版本
    pub app: String,

    /// 项目版本
    pub version: String,

    /// 舞台
    pub stage: SnapStage,

    /// 角色列表
    pub sprites: Vec<SnapSprite>,

    /// 全局变量
    pub variables: Vec<SnapVariable>,

    /// 全局块定义
    pub blocks: Vec<SnapBlockDefinition>,
}

/// Snap! 舞台
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SnapStage {
    /// 名称
    pub name: String,

    /// 宽度
    pub width: f64,

    /// 高度
    pub height: f64,

    /// 背景列表
    pub costumes: Vec<SnapCostume>,

    /// 当前背景
    pub costume_index: usize,

    /// 声音列表
    pub sounds: Vec<SnapSound>,

    /// 脚本
    pub scripts: Vec<SnapScript>,

    /// 变量
    pub variables: Vec<SnapVariable>,

    /// 自定义块
    pub custom_blocks: Vec<SnapBlockDefinition>,
}

/// Snap! 角色
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapSprite {
    /// 名称
    pub name: String,

    /// 位置
    pub x: f64,
    pub y: f64,

    /// 朝向
    pub heading: f64,

    /// 大小
    pub scale: f64,

    /// 可见性
    pub visible: bool,

    /// 可拖拽
    pub draggable: bool,

    /// 旋转方式
    pub rotation_style: u8, // 0=all around, 1=left-right, 2=don't rotate

    /// 造型列表
    pub costumes: Vec<SnapCostume>,

    /// 当前造型
    pub costume_index: usize,

    /// 声音列表
    pub sounds: Vec<SnapSound>,

    /// 脚本
    pub scripts: Vec<SnapScript>,

    /// 角色变量
    pub variables: Vec<SnapVariable>,

    /// 自定义块
    pub custom_blocks: Vec<SnapBlockDefinition>,
}

/// Snap! 造型
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapCostume {
    /// 名称
    pub name: String,

    /// 中心点
    pub center_x: f64,
    pub center_y: f64,

    /// 图像数据（Base64 或文件路径）
    pub image: String,
}

/// Snap! 声音
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapSound {
    /// 名称
    pub name: String,

    /// 音频数据（Base64 或文件路径）
    pub audio: String,
}

/// Snap! 脚本
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapScript {
    /// 脚本位置
    pub x: f64,
    pub y: f64,

    /// 块列表
    pub blocks: Vec<SnapBlock>,
}

/// Snap! 块
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapBlock {
    /// 块类型（操作码）
    pub opcode: String,

    /// 参数
    pub args: Vec<SnapBlockArg>,

    /// 子块（嵌套）
    pub children: Vec<SnapBlock>,
}

/// Snap! 块参数
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum SnapBlockArg {
    Text(String),
    Number(f64),
    Boolean(bool),
    Block(Box<SnapBlock>),
    List(Vec<SnapBlockArg>),
}

/// Snap! 变量
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapVariable {
    /// 名称
    pub name: String,

    /// 值
    pub value: String,

    /// 是否可见
    pub visible: bool,
}

/// Snap! 自定义块定义
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapBlockDefinition {
    /// 块标签
    pub label: String,

    /// 参数
    pub parameters: Vec<String>,

    /// 块主体
    pub body: Vec<SnapBlock>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_snap_parser() {
        // 测试基本的解析功能
        let xml = r#"<project name="test" app="Snap! 8.0" version="1"></project>"#;
        let result = SnapParser::parse_str(xml);
        assert!(result.is_ok());
    }
}
