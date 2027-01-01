/// 音频引擎（占位符，将使用 rodio 实现）
#[derive(Debug)]
pub struct AudioEngine {
    pub master_volume: f64,
}

impl AudioEngine {
    pub fn new() -> Self {
        Self {
            master_volume: 100.0,
        }
    }

    /// 播放声音
    pub fn play_sound(&mut self, _sound_id: &str, _wait_until_done: bool) {
        // TODO: 使用 rodio 播放音频
    }

    /// 停止所有声音
    pub fn stop_all_sounds(&mut self) {
        // TODO: 停止所有正在播放的音频
    }

    /// 设置音量
    pub fn set_volume(&mut self, volume: f64) {
        self.master_volume = volume.clamp(0.0, 100.0);
    }
}

impl Default for AudioEngine {
    fn default() -> Self {
        Self::new()
    }
}
