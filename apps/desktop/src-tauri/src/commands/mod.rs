pub mod project;
pub mod canvas;
pub mod selection;
pub mod timeline;
pub mod ai;
pub mod motion;
pub mod anchor;
pub mod export;
pub mod asset;
pub mod sandbox;
pub mod secondary_motion;
pub mod preset;
pub mod clip;
pub mod bundle;
pub mod scene;
pub mod slice;
pub mod analysis;

/// Run CPU-heavy encoders and filesystem calls on the blocking pool.
async fn file_task<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, crate::errors::AppError> + Send + 'static,
) -> Result<T, crate::errors::AppError> {
    tauri::async_runtime::spawn_blocking(job).await
        .map_err(|e| crate::errors::AppError::Internal(format!("File worker failed: {}", e)))?
}

fn export_snapshot(
    state: &crate::engine::canvas_state::ManagedCanvasState,
) -> Result<crate::engine::canvas_state::CanvasState, crate::errors::AppError> {
    state.0.lock().unwrap().as_ref()
        .map(|canvas| canvas.export_snapshot())
        .ok_or_else(|| crate::errors::AppError::Internal("No canvas initialized".to_string()))
}
