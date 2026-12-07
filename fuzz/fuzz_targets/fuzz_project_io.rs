#![no_main]

use glyphstudio_lib::persistence::project_io::ProjectDocument;
use libfuzzer_sys::fuzz_target;

const MAX_DIM: u32 = 256;
const MAX_FRAMES: usize = 16;
const MAX_LAYERS: usize = 16;

fuzz_target!(|data: &[u8]| {
    let Ok(doc) = serde_json::from_slice::<ProjectDocument>(data) else {
        return;
    };

    if doc.canvas_width == 0
        || doc.canvas_height == 0
        || doc.canvas_width > MAX_DIM
        || doc.canvas_height > MAX_DIM
        || doc.frames.len() > MAX_FRAMES
        || doc.layers.len() > MAX_LAYERS
    {
        return;
    }

    let expected_len = (doc.canvas_width as usize) * (doc.canvas_height as usize) * 4;

    if !doc.frames.is_empty() {
        for frame in &doc.frames {
            if frame.layers.len() > MAX_LAYERS {
                return;
            }
            if frame.layers.iter().any(|l| l.pixel_data.len() != expected_len) {
                return;
            }
        }
    } else if doc.layers.iter().any(|l| l.pixel_data.len() != expected_len) {
        return;
    }

    let canvas = doc.to_canvas_state();
    let composite = canvas.composite_frame();
    assert_eq!(composite.len(), expected_len);

    let roundtrip = ProjectDocument::from_canvas_state(
        &canvas,
        &doc.project_id,
        &doc.name,
        doc.color_mode.clone(),
        &doc.created_at,
    );
    let _ = serde_json::to_vec(&roundtrip);
});
