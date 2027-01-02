use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{command, State};
use uuid::Uuid;

use crate::engine::canvas_state::{CanvasState, ManagedCanvasState, ManagedProjectMeta, ProjectMeta};
use crate::engine::asset_catalog::{AssetCatalog, AssetCatalogEntry, AssetKind};
use crate::engine::motion::ManagedMotionState;
use crate::errors::AppError;
use crate::persistence::project_io::{self, ProjectDocument};
use crate::types::api::RecentProjectItem;
use crate::types::domain::ColorMode;

use super::canvas::{build_frame, CanvasFrame};

/// Sync the current project state into the asset catalog.
/// Called after successful save or open. Silently ignores failures.
fn sync_to_catalog(canvas: &CanvasState, meta: &ProjectMeta) {
    let file_path = match &meta.file_path {
        Some(p) => p.clone(),
        None => return, // Not saved yet — nothing to catalog
    };

    let mut catalog = AssetCatalog::load();
    let now = crate::time::utc_now_rfc3339();

    // Preserve existing entry's user-managed fields (kind, tags, created_at)
    let existing = catalog.find_by_path(&file_path);
    let (id, kind, tags, created_at, old_thumbnail) = if let Some(e) = existing {
        (e.id.clone(), e.kind.clone(), e.tags.clone(), e.created_at.clone(), e.thumbnail_path.clone())
    } else {
        (uuid::Uuid::new_v4().to_string(), AssetKind::Custom, Vec::new(), now.clone(), None)
    };

    // Generate/refresh thumbnail (best-effort)
    let thumbnail = super::asset::generate_thumbnail_for_project(canvas)
        .or(old_thumbnail);

    let entry = AssetCatalogEntry {
        id,
        name: meta.name.clone(),
        file_path,
        kind,
        tags,
        created_at,
        updated_at: now,
        canvas_width: canvas.width,
        canvas_height: canvas.height,
        frame_count: canvas.frames.len(),
        clip_count: canvas.clips.len(),
        thumbnail_path: thumbnail,
    };

    catalog.upsert(entry);
    let _ = catalog.save(); // Best-effort — don't break the actual operation
}

// --- Input/Response types ---

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewProjectInput {
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub color_mode: ColorMode,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInfo {
    pub project_id: String,
    pub name: String,
    pub file_path: Option<String>,
    pub is_dirty: bool,
    pub frame: CanvasFrame,
}

// --- Commands ---

/// Create a new blank project and initialize canvas state.
#[command]
pub fn new_project(
    input: NewProjectInput,
    canvas_state: State<'_, ManagedCanvasState>,
    project_meta: State<'_, ManagedProjectMeta>,
    motion_state: State<'_, ManagedMotionState>,
) -> Result<ProjectInfo, AppError> {
    crate::engine::pixel_buffer::validate_canvas_dimensions(input.width, input.height)
        .map_err(AppError::InvalidProjectFormat)?;

    // Clear any active motion session — project topology is changing
    {
        let mut mg = motion_state.0.lock().unwrap();
        mg.session = None;
        mg.last_commit = None;
    }

    let project_id = Uuid::new_v4().to_string();
    let now = crate::time::utc_now_rfc3339();

    let canvas = CanvasState::new(input.width, input.height);
    let frame = build_frame(&canvas);

    *canvas_state.0.lock().unwrap() = Some(canvas);
    *project_meta.0.lock().unwrap() = Some(ProjectMeta {
        revision: 0,
        project_id: project_id.clone(),
        name: input.name.clone(),
        file_path: None,
        color_mode: input.color_mode,
        created_at: now,
        is_dirty: false,
    });

    Ok(ProjectInfo {
        project_id,
        name: input.name,
        file_path: None,
        is_dirty: false,
        frame,
    })
}

// Prevent overlapping writes to the same project or recovery file. A permit
// travels with the blocking worker even if the WebView drops its request.
struct WritePermit(&'static std::sync::atomic::AtomicBool);

impl WritePermit {
    fn take(flag: &'static std::sync::atomic::AtomicBool) -> Option<Self> {
        use std::sync::atomic::Ordering;
        flag.compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .ok().map(|_| Self(flag))
    }
}

impl Drop for WritePermit {
    fn drop(&mut self) {
        self.0.store(false, std::sync::atomic::Ordering::Release);
    }
}

fn project_snapshot(
    canvas_state: &ManagedCanvasState,
    project_meta: &ManagedProjectMeta,
    dirty_only: bool,
) -> Option<(CanvasState, ProjectMeta)> {
    let canvas_guard = canvas_state.0.lock().unwrap();
    let canvas = canvas_guard.as_ref()?;
    let meta = project_meta.0.lock().unwrap().as_ref()?.clone();
    if dirty_only && !meta.is_dirty {
        return None;
    }
    Some((canvas.export_snapshot(), meta))
}

/// Save the current project to disk. Only clear dirty state for the saved revision.
#[command]
pub async fn save_project(
    file_path: Option<String>,
    canvas_state: State<'_, ManagedCanvasState>,
    project_meta: State<'_, ManagedProjectMeta>,
) -> Result<String, AppError> {
    static SAVING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    let permit = WritePermit::take(&SAVING)
        .ok_or_else(|| AppError::SaveFailed("Save already in progress".into()))?;
    let (canvas, mut meta) = project_snapshot(&canvas_state, &project_meta, false)
        .ok_or_else(|| AppError::Internal("No project initialized".into()))?;
    let save_path = file_path.or_else(|| meta.file_path.clone())
        .ok_or_else(|| AppError::SaveFailed("No file path specified".into()))?;
    let path = PathBuf::from(&save_path);
    meta.file_path = Some(save_path.clone());
    let (saved, _permit) = super::file_task(move || {
        let doc = ProjectDocument::from_canvas_state(
            &canvas, &meta.project_id, &meta.name, meta.color_mode, &meta.created_at,
        );
        project_io::save_to_file(&doc, &path).map_err(AppError::SaveFailed)?;
        sync_to_catalog(&canvas, &meta);
        Ok((meta, permit))
    }).await?;
    if let Some(current) = project_meta.0.lock().unwrap().as_mut() {
        current.finish_save(&saved);
    }
    Ok(save_path)
}

/// Open a project from disk, replacing the current canvas state.
#[command]
pub async fn open_project(
    file_path: String,
    canvas_state: State<'_, ManagedCanvasState>,
    project_meta: State<'_, ManagedProjectMeta>,
    motion_state: State<'_, ManagedMotionState>,
) -> Result<ProjectInfo, AppError> {
    let fp = file_path.clone();
    let (canvas, open_meta, frame) = super::file_task(move || {
        let path = PathBuf::from(&fp);
        let doc = project_io::load_from_file(&path)
            .map_err(AppError::InvalidProjectFormat)?;

        let canvas = doc.to_canvas_state();
        let frame = build_frame(&canvas);

        let open_meta = ProjectMeta {
            revision: 0,
            project_id: doc.project_id,
            name: doc.name,
            file_path: Some(fp),
            color_mode: doc.color_mode,
            created_at: doc.created_at,
            is_dirty: false,
        };
        sync_to_catalog(&canvas, &open_meta);
        Ok((canvas, open_meta, frame))
    })
    .await?;

    // Clear any active motion session — project topology is changing
    {
        let mut mg = motion_state.0.lock().unwrap();
        mg.session = None;
        mg.last_commit = None;
    }

    let project_id = open_meta.project_id.clone();
    let name = open_meta.name.clone();

    *canvas_state.0.lock().unwrap() = Some(canvas);
    *project_meta.0.lock().unwrap() = Some(open_meta);

    Ok(ProjectInfo {
        project_id,
        name,
        file_path: Some(file_path),
        is_dirty: false,
        frame,
    })
}

/// Get current project metadata (for frontend state sync).
#[command]
pub fn get_project_info(
    canvas_state: State<'_, ManagedCanvasState>,
    project_meta: State<'_, ManagedProjectMeta>,
) -> Result<ProjectInfo, AppError> {
    let canvas_guard = canvas_state.0.lock().unwrap();
    let canvas = canvas_guard.as_ref()
        .ok_or_else(|| AppError::Internal("No canvas initialized".to_string()))?;

    let meta_guard = project_meta.0.lock().unwrap();
    let meta = meta_guard.as_ref()
        .ok_or_else(|| AppError::Internal("No project initialized".to_string()))?;

    Ok(ProjectInfo {
        project_id: meta.project_id.clone(),
        name: meta.name.clone(),
        file_path: meta.file_path.clone(),
        is_dirty: meta.is_dirty,
        frame: build_frame(canvas),
    })
}

/// Mark the project as dirty (called after mutations).
#[command]
pub fn mark_dirty(
    project_meta: State<'_, ManagedProjectMeta>,
) -> Result<bool, AppError> {
    let mut guard = project_meta.0.lock().unwrap();
    if let Some(meta) = guard.as_mut() {
        meta.mark_dirty();
        Ok(true)
    } else {
        Ok(false)
    }
}

/// List recently opened projects.
#[command]
pub fn list_recent_projects() -> Result<Vec<RecentProjectItem>, AppError> {
    let recents_path = get_recents_path();
    if !recents_path.exists() {
        return Ok(vec![]);
    }
    let json = std::fs::read_to_string(&recents_path)
        .map_err(|e| AppError::Internal(format!("Failed to read recents: {}", e)))?;
    let items: Vec<RecentProjectItem> = serde_json::from_str(&json)
        .unwrap_or_default();
    Ok(items)
}

/// Export the composited frame as PNG.
#[command]
pub async fn export_png(
    file_path: String,
    canvas_state: State<'_, ManagedCanvasState>,
) -> Result<String, AppError> {
    let snapshot = super::export_snapshot(&canvas_state)?;
    super::file_task(move || export_png_worker(&snapshot, file_path)).await
}

fn export_png_worker(
    canvas: &crate::engine::canvas_state::CanvasState,
    file_path: String,
) -> Result<String, AppError> {

    let frame = canvas.composite_frame();
    let path = std::path::Path::new(&file_path);

    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| AppError::Io(e))?;
    }

    let file = std::fs::File::create(path)
        .map_err(|e| AppError::Io(e))?;
    let w = std::io::BufWriter::new(file);

    let mut encoder = png::Encoder::new(w, canvas.width, canvas.height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);

    let mut writer = encoder.write_header()
        .map_err(|e| AppError::Internal(format!("PNG header error: {}", e)))?;
    writer.write_image_data(&frame)
        .map_err(|e| AppError::Internal(format!("PNG write error: {}", e)))?;

    Ok(file_path)
}

/// Write a recovery snapshot of the current state.
#[command]
pub async fn autosave_recovery(
    canvas_state: State<'_, ManagedCanvasState>,
    project_meta: State<'_, ManagedProjectMeta>,
) -> Result<bool, AppError> {
    static WRITING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    let Some(permit) = WritePermit::take(&WRITING) else { return Ok(false) };
    let Some((canvas, meta)) = project_snapshot(&canvas_state, &project_meta, true)
        else { return Ok(false) };
    super::file_task(move || {
        let _permit = permit;
        crate::persistence::autosave::write_recovery(&canvas, &meta)
            .map_err(|e| AppError::Internal(format!("Autosave failed: {}", e)))?;
        Ok(true)
    }).await
}

/// Check for recoverable projects from a previous session.
#[command]
pub async fn check_recovery() -> Result<Vec<crate::persistence::recovery::RecoverableProject>, AppError> {
    super::file_task(move || Ok(crate::persistence::recovery::detect_recoverable_projects())).await
}

/// Restore a project from a recovery file.
#[command]
pub async fn restore_recovery(
    project_id: String,
    canvas_state: State<'_, ManagedCanvasState>,
    project_meta: State<'_, ManagedProjectMeta>,
    motion_state: State<'_, ManagedMotionState>,
) -> Result<ProjectInfo, AppError> {
    let pid_for_task = project_id.clone();
    let (canvas, restored_meta, frame) = super::file_task(move || {
        let recovery_path = crate::persistence::autosave::recovery_path(&pid_for_task)
            .map_err(AppError::InvalidProjectFormat)?;
        let doc = crate::persistence::project_io::load_from_file(&recovery_path)
            .map_err(AppError::InvalidProjectFormat)?;

        if doc.project_id != pid_for_task {
            return Err(AppError::InvalidProjectFormat("Mismatched recovery identifier".into()));
        }

        let canvas = doc.to_canvas_state();
        let frame = build_frame(&canvas);

        let restored_meta = ProjectMeta {
            revision: 0,
            project_id: doc.project_id,
            name: doc.name,
            file_path: None, // Recovery doesn't know original file path
            color_mode: doc.color_mode,
            created_at: doc.created_at,
            is_dirty: true, // Recovered state is unsaved
        };

        // Clear the recovery file now that it's been restored
        crate::persistence::autosave::clear_recovery(&pid_for_task).map_err(AppError::Internal)?;

        Ok((canvas, restored_meta, frame))
    })
    .await?;

    // Clear any active motion session — project topology is changing
    {
        let mut mg = motion_state.0.lock().unwrap();
        mg.session = None;
        mg.last_commit = None;
    }

    let name = restored_meta.name.clone();
    let pid = restored_meta.project_id.clone();

    *canvas_state.0.lock().unwrap() = Some(canvas);
    *project_meta.0.lock().unwrap() = Some(restored_meta);

    Ok(ProjectInfo {
        project_id: pid,
        name,
        file_path: None,
        is_dirty: true,
        frame,
    })
}

/// Discard a recovery file without restoring it.
#[command]
pub fn discard_recovery(project_id: String) -> Result<(), AppError> {
    crate::persistence::recovery::discard_recovery(&project_id).map_err(AppError::Internal)
}

/// Helper: encode RGBA data as PNG bytes.
fn encode_png(data: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    {
        let mut encoder = png::Encoder::new(std::io::Cursor::new(&mut buf), width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header()
            .map_err(|e| format!("PNG header error: {}", e))?;
        writer.write_image_data(data)
            .map_err(|e| format!("PNG write error: {}", e))?;
    }
    Ok(buf)
}

/// Export all frames as numbered PNG files.
#[command]
pub async fn export_frame_sequence(
    dir_path: String,
    base_name: String,
    canvas_state: State<'_, ManagedCanvasState>,
) -> Result<Vec<String>, AppError> {
    let snapshot = super::export_snapshot(&canvas_state)?;
    super::file_task(move || export_frame_sequence_worker(&snapshot, dir_path, base_name)).await
}

fn export_frame_sequence_worker(
    canvas: &crate::engine::canvas_state::CanvasState,
    dir_path: String,
    base_name: String,
) -> Result<Vec<String>, AppError> {

    crate::persistence::names::validate(&base_name).map_err(AppError::Internal)?;
    let dir = std::path::Path::new(&dir_path);
    std::fs::create_dir_all(dir)
        .map_err(|e| AppError::Io(e))?;

    let mut paths = Vec::new();
    for i in 0..canvas.frames.len() {
        let frame_data = canvas.composite_frame_at(i)
            .ok_or_else(|| AppError::Internal(format!("Failed to composite frame {}", i)))?;
        let png_data = encode_png(&frame_data, canvas.width, canvas.height)
            .map_err(|e| AppError::Internal(e))?;
        let file_path = crate::persistence::names::file(dir, &base_name, &format!("_{:04}.png", i + 1))
            .map_err(AppError::Internal)?;
        std::fs::write(&file_path, &png_data)
            .map_err(|e| AppError::Io(e))?;
        paths.push(file_path.to_string_lossy().to_string());
    }

    Ok(paths)
}

/// Export all frames as a sprite strip PNG (horizontal or vertical).
#[command]
pub async fn export_sprite_strip(
    file_path: String,
    horizontal: Option<bool>,
    canvas_state: State<'_, ManagedCanvasState>,
) -> Result<String, AppError> {
    let snapshot = super::export_snapshot(&canvas_state)?;
    super::file_task(move || export_sprite_strip_worker(&snapshot, file_path, horizontal)).await
}

fn export_sprite_strip_worker(
    canvas: &crate::engine::canvas_state::CanvasState,
    file_path: String,
    horizontal: Option<bool>,
) -> Result<String, AppError> {

    let frame_count = canvas.frames.len();
    let fw = canvas.width as usize;
    let fh = canvas.height as usize;
    let is_horizontal = horizontal.unwrap_or(true);

    let (strip_w, strip_h) = if is_horizontal {
        (fw * frame_count, fh)
    } else {
        (fw, fh * frame_count)
    };

    let mut strip = vec![0u8; strip_w * strip_h * 4];

    for i in 0..frame_count {
        let frame_data = canvas.composite_frame_at(i)
            .ok_or_else(|| AppError::Internal(format!("Failed to composite frame {}", i)))?;

        let (offset_x, offset_y) = if is_horizontal {
            (i * fw, 0)
        } else {
            (0, i * fh)
        };

        for y in 0..fh {
            for x in 0..fw {
                let src_i = (y * fw + x) * 4;
                let dst_i = ((offset_y + y) * strip_w + (offset_x + x)) * 4;
                strip[dst_i..dst_i + 4].copy_from_slice(&frame_data[src_i..src_i + 4]);
            }
        }
    }

    let path = std::path::Path::new(&file_path);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| AppError::Io(e))?;
    }

    let png_data = encode_png(&strip, strip_w as u32, strip_h as u32)
        .map_err(|e| AppError::Internal(e))?;
    std::fs::write(path, &png_data)
        .map_err(|e| AppError::Io(e))?;

    Ok(file_path)
}

/// Export all frames as an animated GIF.
///
/// `fps` defaults to 12 if not provided. Per-frame `duration_ms` overrides
/// take precedence when set. The GIF loops forever by default.
#[command]
pub async fn export_animated_gif(
    file_path: String,
    fps: Option<u32>,
    frame_indices: Option<Vec<usize>>,
    canvas_state: State<'_, ManagedCanvasState>,
) -> Result<String, AppError> {
    let snapshot = super::export_snapshot(&canvas_state)?;
    super::file_task(move || export_animated_gif_worker(&snapshot, file_path, fps, frame_indices)).await
}

fn export_animated_gif_worker(
    canvas: &crate::engine::canvas_state::CanvasState,
    file_path: String,
    fps: Option<u32>,
    frame_indices: Option<Vec<usize>>,
) -> Result<String, AppError> {

    let frame_count = canvas.frames.len();
    if frame_count == 0 {
        return Err(AppError::Internal("No frames to export".to_string()));
    }

    // Use specified indices or default to all frames
    let indices: Vec<usize> = frame_indices.unwrap_or_else(|| (0..frame_count).collect());
    if indices.is_empty() {
        return Err(AppError::Internal("No frames to export".to_string()));
    }

    let w = canvas.width as u16;
    let h = canvas.height as u16;
    let global_fps = fps.unwrap_or(12).max(1);
    let default_delay_cs = (100u32 / global_fps).max(1) as u16;

    let path = std::path::Path::new(&file_path);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(AppError::Io)?;
    }

    let file = std::fs::File::create(path).map_err(AppError::Io)?;
    let mut encoder = gif::Encoder::new(file, w, h, &[])
        .map_err(|e| AppError::Internal(format!("GIF encoder init error: {}", e)))?;
    encoder.set_repeat(gif::Repeat::Infinite)
        .map_err(|e| AppError::Internal(format!("GIF repeat error: {}", e)))?;

    for &i in &indices {
        let rgba = canvas.composite_frame_at(i)
            .ok_or_else(|| AppError::Internal(format!("Failed to composite frame {}", i)))?;

        // Convert RGBA → RGB (composite onto black background)
        let pixel_count = (w as usize) * (h as usize);
        let mut rgb = vec![0u8; pixel_count * 3];
        for p in 0..pixel_count {
            let si = p * 4;
            let di = p * 3;
            let a = rgba[si + 3] as f32 / 255.0;
            rgb[di]     = (rgba[si]     as f32 * a) as u8;
            rgb[di + 1] = (rgba[si + 1] as f32 * a) as u8;
            rgb[di + 2] = (rgba[si + 2] as f32 * a) as u8;
        }

        let delay_cs = canvas.frames[i].duration_ms
            .map(|ms| (ms / 10).max(1) as u16)
            .unwrap_or(default_delay_cs);

        let mut frame = gif::Frame::from_rgb(w, h, &rgb);
        frame.delay = delay_cs;
        encoder.write_frame(&frame)
            .map_err(|e| AppError::Internal(format!("GIF frame write error: {}", e)))?;
    }

    Ok(file_path)
}

// --- Helpers ---

fn get_recents_path() -> PathBuf {
    let base = dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("GlyphStudio").join("recent-projects.json")
}

/// Add a project to the recents list.
pub fn update_recents(file_path: &str, name: &str) {
    let recents_path = get_recents_path();
    let mut items: Vec<RecentProjectItem> = if recents_path.exists() {
        std::fs::read_to_string(&recents_path)
            .ok()
            .and_then(|json| serde_json::from_str(&json).ok())
            .unwrap_or_default()
    } else {
        vec![]
    };

    // Remove existing entry for this path
    items.retain(|i| i.file_path != file_path);

    // Add to front
    items.insert(0, RecentProjectItem {
        file_path: file_path.to_string(),
        name: name.to_string(),
        thumbnail_path: None,
        last_modified_at: crate::time::utc_now_rfc3339(),
    });

    // Keep only last 20
    items.truncate(20);

    if let Some(parent) = recents_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(&recents_path, serde_json::to_string_pretty(&items).unwrap_or_default());
}

// ---------------------------------------------------------------------------
// Package metadata
// ---------------------------------------------------------------------------

use crate::engine::canvas_state::PackageMetadata;

/// Get the current project's package metadata.
#[command]
pub fn get_asset_package_metadata(
    canvas_state: State<'_, ManagedCanvasState>,
) -> Result<PackageMetadata, AppError> {
    let guard = canvas_state.0.lock().unwrap();
    let canvas = guard
        .as_ref()
        .ok_or_else(|| AppError::Internal("No canvas initialized".to_string()))?;
    Ok(canvas.package_metadata.clone())
}

/// Update the current project's package metadata.
#[command]
pub fn set_asset_package_metadata(
    package_name: Option<String>,
    version: Option<String>,
    author: Option<String>,
    description: Option<String>,
    tags: Option<Vec<String>>,
    canvas_state: State<'_, ManagedCanvasState>,
    project_meta: State<'_, ManagedProjectMeta>,
) -> Result<PackageMetadata, AppError> {
    let mut guard = canvas_state.0.lock().unwrap();
    let canvas = guard
        .as_mut()
        .ok_or_else(|| AppError::Internal("No canvas initialized".to_string()))?;

    let meta = &mut canvas.package_metadata;

    if let Some(n) = package_name {
        meta.package_name = n;
    }
    if let Some(v) = version {
        meta.version = v;
    }
    if let Some(a) = author {
        meta.author = a;
    }
    if let Some(d) = description {
        // Clamp description to 500 chars
        meta.description = d.chars().take(500).collect();
    }
    if let Some(t) = tags {
        meta.tags = t.into_iter().take(20).collect();
    }

    // Mark project dirty since metadata changed
    if let Some(pm) = project_meta.0.lock().unwrap().as_mut() {
        pm.mark_dirty();
    }

    Ok(meta.clone())
}

#[cfg(test)]
mod file_worker_tests {
    use super::*;
    use std::sync::Mutex;

    #[test]
    fn snapshot_releases_both_locks_and_save_preserves_new_edits() {
        let mut canvas = CanvasState::new(8, 8);
        canvas.begin_stroke("pencil".into(), [1, 2, 3, 255]).unwrap();
        canvas.stroke_points(&[(0, 0)]).unwrap();
        canvas.end_stroke().unwrap();
        let live = ManagedCanvasState(Mutex::new(Some(canvas)));
        let meta = ManagedProjectMeta(Mutex::new(Some(ProjectMeta {
            project_id: "original".into(), name: "test".into(), file_path: None,
            color_mode: ColorMode::Rgb, created_at: "2026-01-01".into(),
            revision: 0, is_dirty: false,
        })));
        assert!(project_snapshot(&live, &meta, true).is_none());
        let (snapshot, mut saved) = project_snapshot(&live, &meta, false).unwrap();
        assert!(snapshot.undo_stack.is_empty());
        live.0.try_lock().unwrap().as_mut().unwrap().undo().unwrap();
        assert_eq!(&snapshot.composite_frame()[..4], &[1, 2, 3, 255]);
        saved.file_path = Some("test.pxs".into());
        let mut guard = meta.0.try_lock().unwrap();
        let current = guard.as_mut().unwrap();
        current.mark_dirty();
        current.finish_save(&saved);
        assert!(current.is_dirty);
        assert_eq!(current.file_path, saved.file_path);
        current.project_id = "other".into();
        current.file_path = None;
        current.finish_save(&saved);
        assert!(current.file_path.is_none());
    }

    #[test]
    fn overlapping_writes_are_excluded_until_drop() {
        static FLAG: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        let first = WritePermit::take(&FLAG).unwrap();
        assert!(WritePermit::take(&FLAG).is_none());
        drop(first);
        assert!(WritePermit::take(&FLAG).is_some());
    }
}
