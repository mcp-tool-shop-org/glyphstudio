#![no_main]

use glyphstudio_lib::engine::scene::resolve_scene_camera_at_tick;
use glyphstudio_lib::persistence::scene_io::SceneFile;
use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    if data.len() >= 4 {
        let tick = u32::from_le_bytes([data[0], data[1], data[2], data[3]]);
        if let Ok(file) = serde_json::from_slice::<SceneFile>(&data[4..]) {
            let _ = resolve_scene_camera_at_tick(&file.document, tick);
            let _ = resolve_scene_camera_at_tick(&file.document, 0);
            let _ = serde_json::to_vec(&file);
        }
    }

    if let Ok(file) = serde_json::from_slice::<SceneFile>(data) {
        let _ = resolve_scene_camera_at_tick(&file.document, 0);
        let _ = resolve_scene_camera_at_tick(&file.document, 1);
        let _ = serde_json::to_vec(&file);
    }
});
