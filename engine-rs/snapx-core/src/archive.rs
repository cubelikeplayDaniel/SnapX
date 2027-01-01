use serde::{Deserialize, Serialize};

/// SnapX Project Manifest (`manifest.json`)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectManifest {
    pub version: String,
    pub title: String,
    pub stage: StageMeta,
    pub targets: Vec<SpriteMeta>,
    pub monitors: Vec<MonitorMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StageMeta {
    pub width: u32,
    pub height: u32,
    pub current_backdrop: usize,
    pub backdrops: Vec<AssetRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpriteMeta {
    pub name: String,
    pub initial_x: f64,
    pub initial_y: f64,
    pub direction: f64,
    pub size: f64,
    pub visible: bool,
    pub draggable: bool,
    pub rotation_style: String,
    pub current_costume: usize,
    pub costumes: Vec<CostumeMeta>,
    pub sounds: Vec<AssetRef>,
    pub layer_order: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CostumeMeta {
    pub name: String,
    pub path: String,
    pub rotation_center_x: f64,
    pub rotation_center_y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssetRef {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonitorMeta {
    pub id: String,
    pub mode: String, // "default" | "large" | "slider" | "list"
    pub target: Option<String>,
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub visible: bool,
}

impl Default for ProjectManifest {
    fn default() -> Self {
        Self {
            version: "1.0.0".to_string(),
            title: "SnapX Project".to_string(),
            stage: StageMeta {
                width: 480,
                height: 360,
                current_backdrop: 0,
                backdrops: vec![AssetRef {
                    name: "背景1".to_string(),
                    path: "assets/舞台_背景1.svg".to_string(),
                }],
            },
            targets: vec![],
            monitors: vec![],
        }
    }
}
