use std::fs;
use std::path::{Path, PathBuf};
use zip::ZipArchive;
use anyhow::{Result, Context};

/// 资源提取器 - 从 SB3 文件中提取所有资源文件
pub struct ResourceExtractor {
    output_dir: PathBuf,
}

impl ResourceExtractor {
    pub fn new(output_dir: impl AsRef<Path>) -> Self {
        Self {
            output_dir: output_dir.as_ref().to_path_buf(),
        }
    }

    /// 从 SB3 文件中提取所有资源
    pub fn extract_from_sb3(&self, sb3_path: impl AsRef<Path>) -> Result<ExtractedResources> {
        let sb3_path = sb3_path.as_ref();
        let file = fs::File::open(sb3_path)
            .context(format!("无法打开 SB3 文件: {:?}", sb3_path))?;

        let mut archive = ZipArchive::new(file)
            .context("无法解析 SB3 压缩包")?;

        // 创建输出目录
        let assets_dir = self.output_dir.join("assets");
        fs::create_dir_all(&assets_dir)
            .context("无法创建资源目录")?;

        let mut extracted = ExtractedResources {
            images: Vec::new(),
            sounds: Vec::new(),
            project_json: String::new(),
        };

        // 遍历所有文件
        for i in 0..archive.len() {
            let mut file = archive.by_index(i)?;
            let filename = file.name().to_string();

            if filename == "project.json" {
                // 读取项目 JSON
                use std::io::Read;
                let mut content = String::new();
                file.read_to_string(&mut content)?;
                extracted.project_json = content;
            } else if is_image(&filename) {
                // 提取图片资源
                let output_path = assets_dir.join(&filename);
                extract_file(&mut file, &output_path)?;
                extracted.images.push(ResourceFile {
                    filename: filename.clone(),
                    path: output_path,
                    size: file.size(),
                });
            } else if is_sound(&filename) {
                // 提取音频资源
                let output_path = assets_dir.join(&filename);
                extract_file(&mut file, &output_path)?;
                extracted.sounds.push(ResourceFile {
                    filename: filename.clone(),
                    path: output_path,
                    size: file.size(),
                });
            }
        }

        Ok(extracted)
    }
}

/// 提取的资源信息
#[derive(Debug)]
pub struct ExtractedResources {
    pub images: Vec<ResourceFile>,
    pub sounds: Vec<ResourceFile>,
    pub project_json: String,
}

/// 资源文件信息
#[derive(Debug, Clone)]
pub struct ResourceFile {
    pub filename: String,
    pub path: PathBuf,
    pub size: u64,
}

/// 检查是否是图片文件
fn is_image(filename: &str) -> bool {
    let lower = filename.to_ascii_lowercase();
    lower.ends_with(".png") ||
    lower.ends_with(".svg") ||
    lower.ends_with(".jpg") ||
    lower.ends_with(".jpeg")
}

/// 检查是否是音频文件
fn is_sound(filename: &str) -> bool {
    let lower = filename.to_ascii_lowercase();
    lower.ends_with(".wav") ||
    lower.ends_with(".mp3") ||
    lower.ends_with(".ogg")
}

/// 提取单个文件
fn extract_file(source: &mut zip::read::ZipFile, dest_path: &Path) -> Result<()> {
    use std::io::Read;

    let mut buffer = Vec::new();
    source.read_to_end(&mut buffer)?;

    fs::write(dest_path, buffer)
        .context(format!("无法写入文件: {:?}", dest_path))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_image() {
        assert!(is_image("test.png"));
        assert!(is_image("test.svg"));
        assert!(!is_image("test.wav"));
    }

    #[test]
    fn test_is_sound() {
        assert!(is_sound("test.wav"));
        assert!(is_sound("test.mp3"));
        assert!(!is_sound("test.png"));
    }
}
