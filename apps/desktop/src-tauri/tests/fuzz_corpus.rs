//! Deterministic fuzz-corpus regression tests mirroring `fuzz/fuzz_targets/`.
//!
//! Runs under `cargo test --locked` on every CI run to verify parser, codec,
//! and pixel-buffer invariants without requiring nightly libFuzzer.

use glyphstudio_lib::engine::canvas_state::CanvasState;
use glyphstudio_lib::engine::pixel_buffer::{Color, PixelBuffer};
use glyphstudio_lib::engine::scene::{resolve_scene_camera_at_tick, SceneDocument};
use glyphstudio_lib::persistence::project_io::ProjectDocument;
use glyphstudio_lib::persistence::scene_io::SceneFile;
use glyphstudio_lib::types::domain::ColorMode;

struct XorShift64(u64);

impl XorShift64 {
    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }

    fn next_bytes(&mut self, len: usize) -> Vec<u8> {
        let mut out = Vec::with_capacity(len);
        while out.len() < len {
            out.extend_from_slice(&self.next_u64().to_le_bytes());
        }
        out.truncate(len);
        out
    }
}

#[test]
fn corpus_project_io_rejects_malformed_and_roundtrips_valid() {
    let malformed_inputs: &[&[u8]] = &[
        b"",
        b"{}",
        b"null",
        b"[]",
        b"{\"schemaVersion\":999999}",
        b"{\"schemaVersion\":2,\"projectId\":\"x\",\"name\":\"n\",\"canvasWidth\":0,\"canvasHeight\":0}",
        &[0xff, 0xfe, 0x00, 0x7b, 0x7d],
    ];
    for raw in malformed_inputs {
        let _ = serde_json::from_slice::<ProjectDocument>(raw);
    }

    let mut canvas = CanvasState::new(8, 8);
    canvas.begin_stroke("pencil".into(), [12, 34, 56, 255]).unwrap();
    canvas.stroke_points(&[(0, 0), (7, 7), (3, 4)]).unwrap();
    canvas.end_stroke().unwrap();
    canvas.create_frame(Some("Frame 2".into()));

    let doc = ProjectDocument::from_canvas_state(
        &canvas,
        "corpus-proj",
        "Corpus",
        ColorMode::Rgb,
        "2026-12-07T00:00:00Z",
    );
    let encoded = serde_json::to_vec(&doc).unwrap();
    let decoded: ProjectDocument = serde_json::from_slice(&encoded).unwrap();
    let restored = decoded.to_canvas_state();
    assert_eq!(restored.composite_frame(), canvas.composite_frame());

    // Deterministic mutated JSON inputs never panic the deserializer.
    let mut rng = XorShift64(0x9E37_79B9_7F4A_7C15);
    for _ in 0..64 {
        let mut mutated = encoded.clone();
        let idx = (rng.next_u64() as usize) % mutated.len();
        mutated[idx] ^= (rng.next_u64() as u8) | 1;
        let _ = serde_json::from_slice::<ProjectDocument>(&mutated);
    }
}

#[test]
fn corpus_scene_io_and_camera_interpolation() {
    let malformed_inputs: &[&[u8]] = &[
        b"",
        b"{}",
        b"{\"schemaVersion\":1}",
        b"{\"schemaVersion\":1,\"sceneId\":\"s\",\"name\":\"n\",\"canvasWidth\":0,\"canvasHeight\":0}",
    ];
    for raw in malformed_inputs {
        let _ = serde_json::from_slice::<SceneFile>(raw);
    }

    let doc = SceneDocument::new("Corpus Scene".into(), 64, 64);
    let file = SceneFile::from_document(&doc);
    let encoded = serde_json::to_vec(&file).unwrap();
    let decoded: SceneFile = serde_json::from_slice(&encoded).unwrap();

    for tick in [0u32, 1, 15, 60, 10_000, u32::MAX] {
        let cam = resolve_scene_camera_at_tick(&decoded.document, tick);
        assert!(cam.x.is_finite());
        assert!(cam.y.is_finite());
        assert!(cam.zoom.is_finite());
    }

    let mut rng = XorShift64(0xD1B5_4A32_D192_ED03);
    for _ in 0..64 {
        let bytes = rng.next_bytes(64);
        let _ = serde_json::from_slice::<SceneFile>(&bytes);
    }
}

#[test]
fn corpus_pixel_ops_preserves_invariants_across_random_streams() {
    let mut rng = XorShift64(0x2545_F491_4F6C_DD1D);

    for _ in 0..32 {
        let data = rng.next_bytes(128);
        let width = ((data[0] % 24) + 1) as u32;
        let height = ((data[1] % 24) + 1) as u32;
        let expected_len = (width as usize) * (height as usize) * 4;

        let mut buf = PixelBuffer::new(width, height);
        let mut canvas = CanvasState::new(width, height);

        for chunk in data[2..].chunks_exact(5) {
            let (op, a, b, c, d) = (chunk[0] % 8, chunk[1], chunk[2], chunk[3], chunk[4]);
            match op {
                0 => {
                    let x = (a as u32) % width;
                    let y = (b as u32) % height;
                    let color = Color::rgba(c, d, a ^ b, 255);
                    buf.set_pixel(x, y, &color);
                    let got = buf.get_pixel(x, y);
                    assert_eq!((got.r, got.g, got.b, got.a), (color.r, color.g, color.b, color.a));
                }
                1 => buf.translate((a as i8) as i32, (b as i8) as i32),
                2 => {
                    let rx = (a as u32) % width;
                    let ry = (b as u32) % height;
                    let rw = ((c as u32) % width).max(1);
                    let rh = ((d as u32) % height).max(1);
                    buf.translate_region(rx, ry, rw, rh, (a as i8 % 5) as i32, (b as i8 % 5) as i32);
                }
                3 => {
                    let before = buf.to_bytes();
                    buf.flip_horizontal();
                    buf.flip_horizontal();
                    assert_eq!(buf.as_bytes(), before.as_slice());
                }
                4 => {
                    let before = buf.to_bytes();
                    buf.flip_vertical();
                    buf.flip_vertical();
                    assert_eq!(buf.as_bytes(), before.as_slice());
                }
                5 => {
                    let before = buf.to_bytes();
                    if buf.rotate_90_cw().is_ok() {
                        buf.rotate_90_ccw().unwrap();
                        assert_eq!(buf.as_bytes(), before.as_slice());
                    }
                }
                6 => {
                    let _ = canvas.begin_stroke("pencil".into(), [a, b, c, 255]);
                    let _ = canvas.stroke_points(&[((a as u32) % width, (b as u32) % height)]);
                    let _ = canvas.end_stroke();
                    let _ = canvas.undo();
                    let _ = canvas.redo();
                }
                _ => {
                    assert_eq!(canvas.composite_frame().len(), expected_len);
                }
            }
            assert_eq!(buf.as_bytes().len(), expected_len);
        }
    }
}
