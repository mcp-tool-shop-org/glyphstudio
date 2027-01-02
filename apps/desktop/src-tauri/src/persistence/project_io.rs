use serde::{Deserialize, Serialize};
use std::path::Path;

use crate::engine::canvas_state::{AnimationFrame, CanvasState};
use crate::types::domain::ColorMode;

const SCHEMA_VERSION: u32 = 2;

/// A layer as stored on disk — pixel data is raw RGBA bytes.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SerializedLayer {
    pub id: String,
    pub name: String,
    pub visible: bool,
    pub locked: bool,
    pub opacity: f32,
    pub pixel_data: Vec<u8>,
}

/// A single animation frame as stored on disk.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SerializedFrame {
    pub id: String,
    pub name: String,
    pub layers: Vec<SerializedLayer>,
    pub active_layer_id: Option<String>,
    /// Optional per-frame duration override in ms. None = use global FPS.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u32>,
    /// Frame-local anchors for part-aware motion.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub anchors: Vec<crate::engine::anchor::Anchor>,
    /// Frame-local slice regions for sprite sheet export.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub slice_regions: Vec<crate::engine::slice::SliceRegion>,
}

/// Serialized project document — the on-disk format for .pxs files.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDocument {
    pub schema_version: u32,
    pub project_id: String,
    pub name: String,
    pub canvas_width: u32,
    pub canvas_height: u32,
    pub color_mode: ColorMode,
    /// V1 compat: single-frame projects stored layers here.
    #[serde(default)]
    pub layers: Vec<SerializedLayer>,
    /// V1 compat: single-frame active layer.
    #[serde(default)]
    pub active_layer_id: Option<String>,
    /// V2+: multi-frame animation data.
    #[serde(default)]
    pub frames: Vec<SerializedFrame>,
    /// V2+: which frame is active.
    #[serde(default)]
    pub active_frame_index: usize,
    /// Project-level clip definitions.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub clips: Vec<crate::engine::clip::Clip>,
    /// Package identity metadata for bundles/manifests.
    #[serde(default, skip_serializing_if = "is_default_package_metadata")]
    pub package_metadata: crate::engine::canvas_state::PackageMetadata,
    pub created_at: String,
    pub updated_at: String,
}

fn is_default_package_metadata(m: &crate::engine::canvas_state::PackageMetadata) -> bool {
    m.package_name.is_empty()
        && m.version == "0.1.0"
        && m.author.is_empty()
        && m.description.is_empty()
        && m.tags.is_empty()
}

fn serialize_layers(layers: &[crate::engine::canvas_state::Layer]) -> Vec<SerializedLayer> {
    layers.iter().map(|l| SerializedLayer {
        id: l.id.clone(),
        name: l.name.clone(),
        visible: l.visible,
        locked: l.locked,
        opacity: l.opacity,
        pixel_data: l.buffer.to_bytes(),
    }).collect()
}

fn deserialize_layers(
    serialized: &[SerializedLayer],
    width: u32,
    height: u32,
) -> Vec<crate::engine::canvas_state::Layer> {
    use crate::engine::canvas_state::Layer;
    use crate::engine::pixel_buffer::PixelBuffer;

    serialized.iter().map(|sl| Layer {
        id: sl.id.clone(),
        name: sl.name.clone(),
        visible: sl.visible,
        locked: sl.locked,
        opacity: sl.opacity,
        buffer: PixelBuffer::from_bytes(width, height, sl.pixel_data.clone()),
    }).collect()
}

impl ProjectDocument {
    /// Validate canvas dimensions, frame/layer counts, and per-layer RGBA buffer lengths.
    pub fn validate(&self) -> Result<(), String> {
        let expected_len = crate::engine::pixel_buffer::validate_canvas_dimensions(
            self.canvas_width,
            self.canvas_height,
        )?;
        if self.frames.len() > crate::engine::pixel_buffer::MAX_PROJECT_FRAMES {
            return Err(format!(
                "Project frame count {} exceeds maximum allowed ({})",
                self.frames.len(),
                crate::engine::pixel_buffer::MAX_PROJECT_FRAMES
            ));
        }
        if !self.frames.is_empty() {
            for (fi, frame) in self.frames.iter().enumerate() {
                if frame.layers.len() > crate::engine::pixel_buffer::MAX_LAYERS_PER_FRAME {
                    return Err(format!(
                        "Frame {} layer count {} exceeds maximum allowed ({})",
                        fi,
                        frame.layers.len(),
                        crate::engine::pixel_buffer::MAX_LAYERS_PER_FRAME
                    ));
                }
                for layer in &frame.layers {
                    if layer.pixel_data.len() != expected_len {
                        return Err(format!(
                            "Frame {} layer '{}' pixel data length {} does not match {}x{} RGBA (expected {})",
                            fi, layer.id, layer.pixel_data.len(), self.canvas_width, self.canvas_height, expected_len
                        ));
                    }
                }
            }
        } else {
            if self.layers.len() > crate::engine::pixel_buffer::MAX_LAYERS_PER_FRAME {
                return Err(format!(
                    "Project layer count {} exceeds maximum allowed ({})",
                    self.layers.len(),
                    crate::engine::pixel_buffer::MAX_LAYERS_PER_FRAME
                ));
            }
            for layer in &self.layers {
                if layer.pixel_data.len() != expected_len {
                    return Err(format!(
                        "Layer '{}' pixel data length {} does not match {}x{} RGBA (expected {})",
                        layer.id, layer.pixel_data.len(), self.canvas_width, self.canvas_height, expected_len
                    ));
                }
            }
        }
        Ok(())
    }

    /// Build a document from live canvas state for serialization.
    pub fn from_canvas_state(
        canvas: &CanvasState,
        project_id: &str,
        name: &str,
        color_mode: ColorMode,
        created_at: &str,
    ) -> Self {
        let now = crate::time::utc_now_rfc3339();

        // Serialize all frames. Active frame's data is in top-level fields,
        // inactive frames have their data stashed inside the frame structs.
        let mut frames = Vec::new();
        for (i, f) in canvas.frames.iter().enumerate() {
            if i == canvas.active_frame_index {
                // Active frame: layers are in canvas top-level fields
                frames.push(SerializedFrame {
                    id: f.id.clone(),
                    name: f.name.clone(),
                    layers: serialize_layers(&canvas.layers),
                    active_layer_id: canvas.active_layer_id.clone(),
                    duration_ms: f.duration_ms,
                    anchors: f.anchors.clone(),
                    slice_regions: f.slice_regions.clone(),
                });
            } else {
                // Stashed frame: layers are inside the frame struct
                frames.push(SerializedFrame {
                    id: f.id.clone(),
                    name: f.name.clone(),
                    layers: serialize_layers(&f.layers),
                    active_layer_id: f.active_layer_id.clone(),
                    duration_ms: f.duration_ms,
                    anchors: f.anchors.clone(),
                    slice_regions: f.slice_regions.clone(),
                });
            }
        }

        Self {
            schema_version: SCHEMA_VERSION,
            project_id: project_id.to_string(),
            name: name.to_string(),
            canvas_width: canvas.width,
            canvas_height: canvas.height,
            color_mode,
            layers: Vec::new(), // V2 uses frames instead
            active_layer_id: None,
            frames,
            active_frame_index: canvas.active_frame_index,
            clips: canvas.clips.clone(),
            package_metadata: canvas.package_metadata.clone(),
            created_at: created_at.to_string(),
            updated_at: now,
        }
    }

    /// Reconstruct live canvas state from a loaded document.
    pub fn to_canvas_state(&self) -> CanvasState {
        if !self.frames.is_empty() {
            // V2 multi-frame path
            let anim_frames: Vec<AnimationFrame> = self.frames.iter().map(|sf| {
                let layers = deserialize_layers(&sf.layers, self.canvas_width, self.canvas_height);
                let layer_counter = layers.len() as u32;
                AnimationFrame {
                    id: sf.id.clone(),
                    name: sf.name.clone(),
                    layers,
                    active_layer_id: sf.active_layer_id.clone(),
                    undo_stack: Vec::new(),
                    redo_stack: Vec::new(),
                    layer_counter,
                    duration_ms: sf.duration_ms,
                    anchors: sf.anchors.clone(),
                    slice_regions: sf.slice_regions.clone(),
                }
            }).collect();

            let mut cs = CanvasState::from_frames(
                self.canvas_width,
                self.canvas_height,
                anim_frames,
                self.active_frame_index,
            );
            cs.clips = self.clips.clone();
            cs.package_metadata = self.package_metadata.clone();
            cs
        } else {
            // V1 migration: single-frame project, layers at top level
            let layers = deserialize_layers(&self.layers, self.canvas_width, self.canvas_height);
            CanvasState::from_layers(
                self.canvas_width,
                self.canvas_height,
                layers,
                self.active_layer_id.clone(),
            )
        }
    }
}

/// Save a project document to a .pxs file (JSON).
pub fn save_to_file(doc: &ProjectDocument, path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directory: {}", e))?;
    }
    let json = serde_json::to_vec(doc)
        .map_err(|e| format!("Serialization failed: {}", e))?;
    std::fs::write(path, json)
        .map_err(|e| format!("Failed to write file: {}", e))?;
    Ok(())
}

/// Lightweight preview projection of a .pxs project file that skips
/// deserializing and allocating per-layer RGBA pixel buffers.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPreviewMetadata {
    pub schema_version: u32,
    pub project_id: String,
    pub canvas_width: u32,
    pub canvas_height: u32,
    #[serde(default)]
    pub frames: Vec<serde::de::IgnoredAny>,
    #[serde(default)]
    pub clips: Vec<crate::engine::clip::Clip>,
}

impl ProjectPreviewMetadata {
    /// Total frame count matching `ProjectDocument::to_canvas_state()` (V1 projects have 1 frame).
    pub fn frame_count(&self) -> usize {
        if !self.frames.is_empty() {
            self.frames.len()
        } else {
            1
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        crate::engine::pixel_buffer::validate_canvas_dimensions(
            self.canvas_width,
            self.canvas_height,
        )?;
        if self.frames.len() > crate::engine::pixel_buffer::MAX_PROJECT_FRAMES {
            return Err(format!(
                "Project frame count {} exceeds maximum allowed ({})",
                self.frames.len(),
                crate::engine::pixel_buffer::MAX_PROJECT_FRAMES
            ));
        }
        Ok(())
    }
}

/// Load only clip definitions and frame counts from a .pxs file without decoding pixel buffers.
pub fn load_preview_metadata(path: &Path) -> Result<ProjectPreviewMetadata, String> {
    if !path.exists() {
        return Err(format!("File not found: {}", path.display()));
    }
    let json = std::fs::read_to_string(path)
        .map_err(|e| format!("Failed to read file: {}", e))?;
    let meta: ProjectPreviewMetadata = serde_json::from_str(&json)
        .map_err(|e| format!("Invalid project format: {}", e))?;

    super::names::validate(&meta.project_id)?;
    if meta.schema_version > SCHEMA_VERSION {
        return Err(format!(
            "Project file version {} is newer than supported version {}",
            meta.schema_version, SCHEMA_VERSION
        ));
    }
    meta.validate()?;

    Ok(meta)
}

/// Load a project document from a .pxs file.
pub fn load_from_file(path: &Path) -> Result<ProjectDocument, String> {
    if !path.exists() {
        return Err(format!("File not found: {}", path.display()));
    }
    let json = std::fs::read_to_string(path)
        .map_err(|e| format!("Failed to read file: {}", e))?;
    let doc: ProjectDocument = serde_json::from_str(&json)
        .map_err(|e| format!("Invalid project format: {}", e))?;

    super::names::validate(&doc.project_id)?;
    if doc.schema_version > SCHEMA_VERSION {
        return Err(format!(
            "Project file version {} is newer than supported version {}",
            doc.schema_version, SCHEMA_VERSION
        ));
    }
    doc.validate()?;

    Ok(doc)
}

// ==========================================================================
// Tests
// ==========================================================================

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::canvas_state::CanvasState;
    use crate::types::domain::ColorMode;

    fn roundtrip(canvas: &CanvasState) -> CanvasState {
        let doc = ProjectDocument::from_canvas_state(
            canvas, "test-proj", "Test", ColorMode::Rgb, "2025-01-01T00:00:00Z",
        );
        doc.to_canvas_state()
    }

    // --- V2 round-trip ---

    #[test]
    fn roundtrip_preserves_dimensions() {
        let cs = CanvasState::new(16, 24);
        let cs2 = roundtrip(&cs);
        assert_eq!(cs2.width, 16);
        assert_eq!(cs2.height, 24);
    }

    #[test]
    fn roundtrip_preserves_layer_count() {
        let mut cs = CanvasState::new(4, 4);
        cs.create_layer(Some("Layer 2".into()));
        cs.create_layer(Some("Layer 3".into()));
        let cs2 = roundtrip(&cs);
        assert_eq!(cs2.layers.len(), 3);
    }

    #[test]
    fn roundtrip_preserves_pixel_data() {
        let mut cs = CanvasState::new(4, 4);
        cs.begin_stroke("brush".into(), [255, 0, 0, 255]).unwrap();
        cs.stroke_points(&[(0, 0), (1, 1)]).unwrap();
        cs.end_stroke().unwrap();

        let cs2 = roundtrip(&cs);
        let layer = &cs2.layers[0];
        let c = layer.buffer.get_pixel(0, 0);
        assert_eq!([c.r, c.g, c.b, c.a], [255, 0, 0, 255]);
        let c2 = layer.buffer.get_pixel(1, 1);
        assert_eq!([c2.r, c2.g, c2.b, c2.a], [255, 0, 0, 255]);
        // Untouched pixel stays transparent
        let c3 = layer.buffer.get_pixel(3, 3);
        assert_eq!([c3.r, c3.g, c3.b, c3.a], [0, 0, 0, 0]);
    }

    #[test]
    fn roundtrip_preserves_layer_properties() {
        let mut cs = CanvasState::new(4, 4);
        let id = cs.active_layer_id.clone().unwrap();
        cs.rename_layer(&id, "My Layer".to_string()).unwrap();
        cs.set_layer_opacity(&id, 0.5).unwrap();
        cs.set_layer_lock(&id, true).unwrap();

        let cs2 = roundtrip(&cs);
        let layer = &cs2.layers[0];
        assert_eq!(layer.name, "My Layer");
        assert!((layer.opacity - 0.5).abs() < 0.01);
        assert!(layer.locked);
    }

    #[test]
    fn roundtrip_preserves_frame_count() {
        let mut cs = CanvasState::new(4, 4);
        cs.create_frame(None);
        cs.create_frame(None);
        assert_eq!(cs.frames.len(), 3);

        let cs2 = roundtrip(&cs);
        assert_eq!(cs2.frames.len(), 3);
    }

    #[test]
    fn roundtrip_preserves_multiframe_pixels() {
        let mut cs = CanvasState::new(4, 4);

        // Draw red on frame 1
        cs.begin_stroke("brush".into(), [255, 0, 0, 255]).unwrap();
        cs.stroke_points(&[(0, 0)]).unwrap();
        cs.end_stroke().unwrap();

        // Create and draw green on frame 2
        cs.create_frame(None);
        cs.begin_stroke("brush".into(), [0, 255, 0, 255]).unwrap();
        cs.stroke_points(&[(1, 1)]).unwrap();
        cs.end_stroke().unwrap();

        let cs2 = roundtrip(&cs);

        // Should be on frame 2 (active_frame_index=1)
        let c = cs2.layers[0].buffer.get_pixel(1, 1);
        assert_eq!([c.r, c.g, c.b, c.a], [0, 255, 0, 255]);

        // Switch to frame 1 and check red pixel
        let mut cs2 = cs2;
        let f1_id = cs2.frames[0].id.clone();
        cs2.select_frame(&f1_id).unwrap();
        let c2 = cs2.layers[0].buffer.get_pixel(0, 0);
        assert_eq!([c2.r, c2.g, c2.b, c2.a], [255, 0, 0, 255]);
    }

    #[test]
    fn roundtrip_preserves_active_frame_index() {
        let mut cs = CanvasState::new(4, 4);
        cs.create_frame(None);
        // active_frame_index should be 1 (the new frame)
        let cs2 = roundtrip(&cs);
        assert_eq!(cs2.active_frame_index, 1);
    }

    #[test]
    fn roundtrip_preserves_package_metadata() {
        let mut cs = CanvasState::new(4, 4);
        cs.package_metadata.package_name = "my-sprite".to_string();
        cs.package_metadata.version = "1.2.3".to_string();
        cs.package_metadata.author = "tester".to_string();
        cs.package_metadata.description = "a test sprite".to_string();
        cs.package_metadata.tags = vec!["tag1".into(), "tag2".into()];

        let cs2 = roundtrip(&cs);
        assert_eq!(cs2.package_metadata.package_name, "my-sprite");
        assert_eq!(cs2.package_metadata.version, "1.2.3");
        assert_eq!(cs2.package_metadata.author, "tester");
        assert_eq!(cs2.package_metadata.tags, vec!["tag1", "tag2"]);
    }

    #[test]
    fn roundtrip_clears_undo_redo_stacks() {
        let mut cs = CanvasState::new(4, 4);
        cs.begin_stroke("brush".into(), [255, 0, 0, 255]).unwrap();
        cs.stroke_points(&[(0, 0)]).unwrap();
        cs.end_stroke().unwrap();
        assert_eq!(cs.undo_stack.len(), 1);

        let cs2 = roundtrip(&cs);
        // Undo/redo should not survive serialization
        assert!(cs2.undo_stack.is_empty());
        assert!(cs2.redo_stack.is_empty());
    }

    #[test]
    fn roundtrip_preserves_frame_duration() {
        let mut cs = CanvasState::new(4, 4);
        cs.frames[0].duration_ms = Some(200);
        cs.create_frame(None);
        cs.frames[1].duration_ms = Some(100);

        let cs2 = roundtrip(&cs);
        assert_eq!(cs2.frames[0].duration_ms, Some(200));
        assert_eq!(cs2.frames[1].duration_ms, Some(100));
    }

    // --- V1 migration ---

    #[test]
    fn v1_migration_creates_single_frame() {
        // Simulate a V1 document: layers at top level, no frames
        let doc = ProjectDocument {
            schema_version: 1,
            project_id: "v1-proj".into(),
            name: "V1 Test".into(),
            canvas_width: 4,
            canvas_height: 4,
            color_mode: ColorMode::Rgb,
            layers: vec![SerializedLayer {
                id: "l1".into(),
                name: "Layer 1".into(),
                visible: true,
                locked: false,
                opacity: 1.0,
                pixel_data: vec![0u8; 4 * 4 * 4],
            }],
            active_layer_id: Some("l1".into()),
            frames: Vec::new(), // V1: no frames field
            active_frame_index: 0,
            clips: Vec::new(),
            package_metadata: Default::default(),
            created_at: "2025-01-01T00:00:00Z".into(),
            updated_at: "2025-01-01T00:00:00Z".into(),
        };

        let cs = doc.to_canvas_state();
        assert_eq!(cs.width, 4);
        assert_eq!(cs.height, 4);
        assert_eq!(cs.frames.len(), 1);
        assert_eq!(cs.layers.len(), 1);
    }

    // --- JSON serialization ---

    #[test]
    fn json_roundtrip() {
        let mut cs = CanvasState::new(4, 4);
        cs.begin_stroke("brush".into(), [255, 0, 0, 255]).unwrap();
        cs.stroke_points(&[(2, 2)]).unwrap();
        cs.end_stroke().unwrap();

        let doc = ProjectDocument::from_canvas_state(
            &cs, "json-test", "JSON Test", ColorMode::Rgb, "2025-01-01T00:00:00Z",
        );

        let json = serde_json::to_string(&doc).unwrap();
        let doc2: ProjectDocument = serde_json::from_str(&json).unwrap();
        let cs2 = doc2.to_canvas_state();

        let c = cs2.layers[0].buffer.get_pixel(2, 2);
        assert_eq!([c.r, c.g, c.b, c.a], [255, 0, 0, 255]);
    }

    #[test]
    fn schema_version_is_current() {
        let cs = CanvasState::new(4, 4);
        let doc = ProjectDocument::from_canvas_state(
            &cs, "v-test", "Version", ColorMode::Rgb, "2025-01-01T00:00:00Z",
        );
        assert_eq!(doc.schema_version, SCHEMA_VERSION);
        assert_eq!(doc.schema_version, 2);
    }

    // --- File I/O ---

    #[test]
    fn save_and_load_roundtrip() {
        let mut cs = CanvasState::new(8, 8);
        cs.begin_stroke("brush".into(), [100, 200, 50, 255]).unwrap();
        cs.stroke_points(&[(3, 3)]).unwrap();
        cs.end_stroke().unwrap();

        let doc = ProjectDocument::from_canvas_state(
            &cs, "io-test", "IO Test", ColorMode::Rgb, "2025-01-01T00:00:00Z",
        );

        let dir = std::env::temp_dir().join("glyphstudio_test");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("save_load_test.pxs");

        save_to_file(&doc, &path).unwrap();
        let bytes = std::fs::read(&path).unwrap();
        assert_eq!(bytes, serde_json::to_vec(&doc).unwrap());
        let loaded = load_from_file(&path).unwrap();
        let cs2 = loaded.to_canvas_state();

        let c = cs2.layers[0].buffer.get_pixel(3, 3);
        assert_eq!([c.r, c.g, c.b, c.a], [100, 200, 50, 255]);

        // Cleanup
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_dir(&dir);
    }

    #[test]
    fn load_nonexistent_file_fails() {
        let result = load_from_file(Path::new("/tmp/nonexistent_glyphstudio_test.pxs"));
        assert!(result.is_err());
    }

    // --- Anchor serialization ---

    #[test]
    fn roundtrip_preserves_anchors() {
        use crate::engine::anchor::{Anchor, AnchorKind};

        let mut cs = CanvasState::new(8, 8);
        let anchor = Anchor::new("Head".to_string(), AnchorKind::Head, 4, 2);
        cs.frames[0].anchors.push(anchor);

        let cs2 = roundtrip(&cs);
        assert_eq!(cs2.frames[0].anchors.len(), 1);
        assert_eq!(cs2.frames[0].anchors[0].name, "Head");
        assert_eq!(cs2.frames[0].anchors[0].kind, AnchorKind::Head);
        assert_eq!(cs2.frames[0].anchors[0].x, 4);
        assert_eq!(cs2.frames[0].anchors[0].y, 2);
    }

    // --- Slice region serialization ---

    #[test]
    fn roundtrip_preserves_slice_regions() {
        use crate::engine::slice::SliceRegion;

        let mut cs = CanvasState::new(16, 16);
        let region = SliceRegion::new("head".to_string(), 2, 3, 8, 6);
        cs.frames[0].slice_regions.push(region);

        let cs2 = roundtrip(&cs);
        assert_eq!(cs2.frames[0].slice_regions.len(), 1);
        assert_eq!(cs2.frames[0].slice_regions[0].name, "head");
        assert_eq!(cs2.frames[0].slice_regions[0].x, 2);
        assert_eq!(cs2.frames[0].slice_regions[0].y, 3);
        assert_eq!(cs2.frames[0].slice_regions[0].width, 8);
        assert_eq!(cs2.frames[0].slice_regions[0].height, 6);
    }

    #[test]
    fn roundtrip_empty_slices_omitted() {
        use crate::types::domain::ColorMode;
        let cs = CanvasState::new(8, 8);
        let doc = ProjectDocument::from_canvas_state(&cs, "proj", "Test", ColorMode::Rgb, "2026-01-01");
        let json = serde_json::to_string(&doc).unwrap();
        // Empty slice_regions should be omitted from JSON (skip_serializing_if)
        assert!(!json.contains("sliceRegions"));
    }

    #[test]
    fn validate_rejects_unbounded_dimensions_and_mismatched_pixel_data() {
        let cs = CanvasState::new(4, 4);
        let mut doc = ProjectDocument::from_canvas_state(
            &cs,
            "val-proj",
            "Validate",
            ColorMode::Rgb,
            "2026-01-01T00:00:00Z",
        );
        assert!(doc.validate().is_ok());

        // Zero dimension
        doc.canvas_width = 0;
        assert!(doc.validate().is_err());
        doc.canvas_width = 4;

        // Oversized dimension
        doc.canvas_height = crate::engine::pixel_buffer::MAX_CANVAS_DIMENSION + 1;
        assert!(doc.validate().is_err());
        doc.canvas_height = 4;

        // Mismatched V2 layer pixel_data length
        doc.frames[0].layers[0].pixel_data = vec![0u8; 4];
        assert!(doc.validate().is_err());

        // Mismatched V1 layer pixel_data length
        let mut v1_doc = doc.clone();
        v1_doc.frames.clear();
        v1_doc.layers.push(SerializedLayer {
            id: "l1".into(),
            name: "L1".into(),
            visible: true,
            locked: false,
            opacity: 1.0,
            pixel_data: vec![0u8; 8],
        });
        assert!(v1_doc.validate().is_err());

        // load_from_file enforces validate()
        let dir = std::env::temp_dir().join(format!("gs_proj_val_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("bad.pxs");
        save_to_file(&doc, &path).unwrap();
        assert!(load_from_file(&path).is_err());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn load_preview_metadata_reads_clips_and_frame_count_without_pixel_buffers() {
        use crate::engine::clip::Clip;

        let mut cs = CanvasState::new(16, 16);
        cs.create_frame(None);
        cs.create_frame(None);
        cs.clips.push(Clip {
            id: "c1".into(),
            name: "Idle".into(),
            start_frame: 0,
            end_frame: 2,
            loop_clip: true,
            fps_override: None,
            tags: Vec::new(),
            pivot: None,
        });

        let doc = ProjectDocument::from_canvas_state(
            &cs,
            "preview-proj",
            "Preview",
            ColorMode::Rgb,
            "2027-01-01T00:00:00Z",
        );

        let dir = std::env::temp_dir().join(format!("gs_preview_meta_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("preview.pxs");
        save_to_file(&doc, &path).unwrap();

        let meta = load_preview_metadata(&path).unwrap();
        assert_eq!(meta.project_id, "preview-proj");
        assert_eq!(meta.canvas_width, 16);
        assert_eq!(meta.canvas_height, 16);
        assert_eq!(meta.frame_count(), 3);
        assert_eq!(meta.clips.len(), 1);
        assert_eq!(meta.clips[0].name, "Idle");

        // V1 project with empty frames reports 1 frame
        let mut v1_doc = doc.clone();
        v1_doc.schema_version = 1;
        v1_doc.frames.clear();
        let v1_path = dir.join("v1.pxs");
        save_to_file(&v1_doc, &v1_path).unwrap();
        let v1_meta = load_preview_metadata(&v1_path).unwrap();
        assert_eq!(v1_meta.frame_count(), 1);

        // Newer schema version and missing file are rejected
        let mut future_doc = doc.clone();
        future_doc.schema_version = SCHEMA_VERSION + 1;
        let future_path = dir.join("future.pxs");
        save_to_file(&future_doc, &future_path).unwrap();
        assert!(load_preview_metadata(&future_path).is_err());
        assert!(load_preview_metadata(&dir.join("missing.pxs")).is_err());

        std::fs::remove_dir_all(&dir).ok();
    }
}
