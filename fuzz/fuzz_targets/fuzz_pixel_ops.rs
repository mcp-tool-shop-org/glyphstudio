#![no_main]

use glyphstudio_lib::engine::canvas_state::CanvasState;
use glyphstudio_lib::engine::pixel_buffer::{Color, PixelBuffer};
use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    if data.len() < 2 {
        return;
    }

    let width = ((data[0] % 32) + 1) as u32;
    let height = ((data[1] % 32) + 1) as u32;
    let expected_len = (width as usize) * (height as usize) * 4;

    let mut buf = PixelBuffer::new(width, height);
    let mut canvas = CanvasState::new(width, height);

    let mut i = 2usize;
    while i + 5 <= data.len() {
        let op = data[i] % 8;
        let a = data[i + 1];
        let b = data[i + 2];
        let c = data[i + 3];
        let d = data[i + 4];
        i += 5;

        match op {
            0 => {
                let x = (a as u32) % width;
                let y = (b as u32) % height;
                let color = Color::rgba(c, d, a ^ b, 255);
                buf.set_pixel(x, y, &color);
                let got = buf.get_pixel(x, y);
                assert_eq!((got.r, got.g, got.b, got.a), (color.r, color.g, color.b, color.a));
            }
            1 => {
                let dx = (a as i8) as i32;
                let dy = (b as i8) as i32;
                buf.translate(dx, dy);
            }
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
                    let _ = buf.rotate_90_ccw();
                    assert_eq!(buf.as_bytes(), before.as_slice());
                }
            }
            6 => {
                let _ = canvas.begin_stroke("pencil".to_string(), [a, b, c, 255]);
                let _ = canvas.stroke_points(&[((a as u32) % width, (b as u32) % height)]);
                let _ = canvas.end_stroke();
                let _ = canvas.undo();
                let _ = canvas.redo();
            }
            _ => {
                let comp = canvas.composite_frame();
                assert_eq!(comp.len(), expected_len);
            }
        }

        assert_eq!(buf.as_bytes().len(), expected_len);
    }
});
