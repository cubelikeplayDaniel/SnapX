use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::File;
use std::io::Read;
use zip::ZipArchive;
use crate::error::ParseResult;

/// Scratch 3.0 (.sb3) 文件解析器
pub struct Sb3Parser;

impl Sb3Parser {
    /// 从文件路径解析 sb3 文件
    pub fn parse_file(path: &str) -> ParseResult<Sb3Project> {
        let file = File::open(path)?;
        Self::parse(file)
    }

    /// 从 Reader 解析 sb3 文件
    pub fn parse<R: Read + std::io::Seek>(reader: R) -> ParseResult<Sb3Project> {
        let mut archive = ZipArchive::new(reader)?;

        // 读取 project.json
        let mut project_json = archive.by_name("project.json")?;
        let mut json_content = String::new();
        project_json.read_to_string(&mut json_content)?;

        // 解析 JSON
        let project: Sb3Project = serde_json::from_str(&json_content)?;

        Ok(project)
    }
}

/// Scratch 3.0 项目结构
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Sb3Project {
    /// 项目元数据
    pub meta: Sb3Meta,

    /// 所有 Target（舞台 + 角色）
    pub targets: Vec<Sb3Target>,

    /// 监视器
    #[serde(default)]
    pub monitors: Vec<Sb3Monitor>,

    /// 扩展
    #[serde(default)]
    pub extensions: Vec<String>,
}

/// 项目元数据
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Sb3Meta {
    /// Scratch 版本
    pub semver: String,

    /// 虚拟机版本
    pub vm: String,

    /// 用户代理
    #[serde(default)]
    pub agent: String,
}

/// Target（舞台或角色）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sb3Target {
    /// 是否是舞台
    pub is_stage: bool,

    /// 名称
    pub name: String,

    /// 变量
    #[serde(default)]
    pub variables: HashMap<String, Sb3Variable>,

    /// 列表
    #[serde(default)]
    pub lists: HashMap<String, Sb3List>,

    /// 广播消息
    #[serde(default)]
    pub broadcasts: HashMap<String, String>,

    /// 块（脚本）或变量/列表监视器
    #[serde(default)]
    pub blocks: HashMap<String, Sb3BlockOrMonitor>,

    /// 注释
    #[serde(default)]
    pub comments: HashMap<String, Sb3Comment>,

    /// 当前造型索引
    pub current_costume: usize,

    /// 造型列表
    pub costumes: Vec<Sb3Costume>,

    /// 声音列表
    #[serde(default)]
    pub sounds: Vec<Sb3Sound>,

    /// 音量
    #[serde(default = "default_volume")]
    pub volume: f64,

    /// 图层顺序
    #[serde(default)]
    pub layer_order: i32,

    /// Sprite 特有属性
    #[serde(default)]
    pub visible: bool,

    #[serde(default)]
    pub x: f64,

    #[serde(default)]
    pub y: f64,

    #[serde(default = "default_size")]
    pub size: f64,

    #[serde(default = "default_direction")]
    pub direction: f64,

    #[serde(default)]
    pub draggable: bool,

    #[serde(default = "default_rotation_style")]
    pub rotation_style: String,

    /// Stage 特有属性
    #[serde(default = "default_tempo")]
    pub tempo: f64,

    #[serde(default = "default_video_transparency")]
    pub video_transparency: f64,

    #[serde(default = "default_video_state")]
    pub video_state: String,

    #[serde(default)]
    pub text_to_speech_language: Option<String>,
}

fn default_volume() -> f64 { 100.0 }
fn default_size() -> f64 { 100.0 }
fn default_direction() -> f64 { 90.0 }
fn default_rotation_style() -> String { "all around".to_string() }
fn default_tempo() -> f64 { 60.0 }
fn default_video_transparency() -> f64 { 50.0 }
fn default_video_state() -> String { "on".to_string() }

/// 变量（支持普通变量和云变量）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Sb3Variable {
    /// 普通变量：[name, value]
    Normal(String, serde_json::Value),
    /// 云变量：[name, value, isCloudVar]
    Cloud(String, serde_json::Value, bool),
}

/// 列表
#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum Sb3List {
    /// 带类型标识符的列表：[12, name, id, x, y]
    WithType(u32, String, String, f64, f64),
    /// 简单列表：[name, values]
    Simple(String, Vec<serde_json::Value>),
}

impl Sb3List {
    pub fn name(&self) -> &str {
        match self {
            Sb3List::WithType(_, name, _, _, _) => name,
            Sb3List::Simple(name, _) => name,
        }
    }

    pub fn values(&self) -> Vec<serde_json::Value> {
        match self {
            Sb3List::WithType(_, _, _, _, _) => vec![],
            Sb3List::Simple(_, values) => values.clone(),
        }
    }
}

impl Clone for Sb3List {
    fn clone(&self) -> Self {
        match self {
            Sb3List::WithType(t, n, i, x, y) => Sb3List::WithType(*t, n.clone(), i.clone(), *x, *y),
            Sb3List::Simple(n, v) => Sb3List::Simple(n.clone(), v.clone()),
        }
    }
}

impl Serialize for Sb3List {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        match self {
            Sb3List::WithType(t, n, i, x, y) => {
                use serde::ser::SerializeTuple;
                let mut tuple = serializer.serialize_tuple(5)?;
                tuple.serialize_element(t)?;
                tuple.serialize_element(n)?;
                tuple.serialize_element(i)?;
                tuple.serialize_element(x)?;
                tuple.serialize_element(y)?;
                tuple.end()
            }
            Sb3List::Simple(n, v) => {
                use serde::ser::SerializeTuple;
                let mut tuple = serializer.serialize_tuple(2)?;
                tuple.serialize_element(n)?;
                tuple.serialize_element(v)?;
                tuple.end()
            }
        }
    }
}

/// 块或监视器
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Sb3BlockOrMonitor {
    /// 正常的块
    Block(Sb3Block),
    /// 变量/列表监视器: [12, name, id, x, y]
    Monitor(u32, String, String, f64, f64),
    /// 变量引用（3元素）: [12, name, id]
    VarRef3(u32, String, String),
}

/// 块（指令）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sb3Block {
    /// 块操作码
    pub opcode: String,

    /// 下一个块ID
    pub next: Option<String>,

    /// 父块ID
    pub parent: Option<String>,

    /// 输入
    #[serde(default)]
    pub inputs: HashMap<String, Sb3Input>,

    /// 字段
    #[serde(default)]
    pub fields: HashMap<String, Sb3Field>,

    /// 是否为阴影块
    #[serde(default)]
    pub shadow: bool,

    /// 是否为顶层块
    #[serde(default)]
    pub top_level: bool,

    /// 位置（如果是顶层块）
    #[serde(default)]
    pub x: Option<f64>,

    #[serde(default)]
    pub y: Option<f64>,

    /// Mutation（用于自定义块等）
    #[serde(default)]
    pub mutation: Option<HashMap<String, serde_json::Value>>,
}

/// 输入（支持两种格式：[type, value] 或 [type, value, shadow]）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Sb3Input {
    /// 两个元素格式：[type, value]
    TwoElement(u8, serde_json::Value),
    /// 三个元素格式：[type, value, shadow]
    ThreeElement(u8, serde_json::Value, serde_json::Value),
}

/// 字段 - 可以是 1 个或 2 个元素
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Sb3Field {
    Single(serde_json::Value),
    Double(serde_json::Value, Option<String>),
}

impl Sb3Field {
    /// 获取字段的值
    pub fn value(&self) -> &serde_json::Value {
        match self {
            Sb3Field::Single(v) => v,
            Sb3Field::Double(v, _) => v,
        }
    }

    /// 获取字段的 ID（如果存在）
    pub fn id(&self) -> Option<&str> {
        match self {
            Sb3Field::Single(_) => None,
            Sb3Field::Double(_, id) => id.as_deref(),
        }
    }
}

/// 造型
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sb3Costume {
    /// 名称
    pub name: String,

    /// 位图分辨率
    #[serde(default = "default_bitmap_resolution")]
    pub bitmap_resolution: u32,

    /// 数据格式（svg, png, jpg）
    pub data_format: String,

    /// 资源 ID
    pub asset_id: String,

    /// MD5 扩展名
    pub md5ext: String,

    /// 旋转中心 X
    #[serde(default)]
    pub rotation_center_x: f64,

    /// 旋转中心 Y
    #[serde(default)]
    pub rotation_center_y: f64,
}

fn default_bitmap_resolution() -> u32 { 1 }

/// 声音
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sb3Sound {
    /// 名称
    pub name: String,

    /// 资源 ID
    pub asset_id: String,

    /// 数据格式（wav, mp3）
    pub data_format: String,

    /// 格式（空字符串或 adpcm）
    #[serde(default)]
    pub format: String,

    /// 采样率
    pub rate: u32,

    /// 采样数
    pub sample_count: u32,

    /// MD5 扩展名
    pub md5ext: String,
}

/// 监视器
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sb3Monitor {
    pub id: String,
    pub mode: String,
    pub opcode: String,
    pub params: HashMap<String, String>,
    pub sprite_name: Option<String>,
    pub value: serde_json::Value,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub x: f64,
    pub y: f64,
    pub visible: bool,
}

/// 注释
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sb3Comment {
    pub block_id: Option<String>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub minimized: bool,
    pub text: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_project_json() {
        let json = r#"{
            "meta": {
                "semver": "3.0.0",
                "vm": "0.2.0",
                "agent": "test"
            },
            "targets": [
                {
                    "isStage": true,
                    "name": "Stage",
                    "variables": {},
                    "lists": {},
                    "broadcasts": {},
                    "blocks": {},
                    "comments": {},
                    "currentCostume": 0,
                    "costumes": [
                        {
                            "name": "backdrop1",
                            "dataFormat": "svg",
                            "assetId": "cd21514d0531fdffb22204e0ec5ed84a",
                            "md5ext": "cd21514d0531fdffb22204e0ec5ed84a.svg",
                            "rotationCenterX": 240,
                            "rotationCenterY": 180
                        }
                    ],
                    "sounds": [],
                    "volume": 100,
                    "layerOrder": 0
                }
            ],
            "monitors": [],
            "extensions": []
        }"#;

        let project: Sb3Project = serde_json::from_str(json).unwrap();
        assert_eq!(project.targets.len(), 1);
        assert!(project.targets[0].is_stage);
        assert_eq!(project.targets[0].name, "Stage");
    }
}
