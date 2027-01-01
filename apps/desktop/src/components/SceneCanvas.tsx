import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { DirectionButtons } from './DirectionButtons';
import { PanControls } from './PanControls';
import type {
  SceneAssetInstance, SceneCamera, SceneCameraKeyframe, SceneInfo, SourceAssetFrames,
  PersistedSceneProvenanceEntry, PersistedSceneProvenanceDrilldownSource,
} from '@glyphstudio/domain';
import { useScenePlaybackStore, useProjectStore, useSceneEditorStore } from '@glyphstudio/state';
import type { SceneProvenanceEntry, SceneProvenanceDrilldownSource } from '@glyphstudio/state';

/** Response shape from get_scene_provenance IPC command. */
interface SceneProvenancePayload {
  provenance: PersistedSceneProvenanceEntry[];
  provenanceDrilldown: Record<string, PersistedSceneProvenanceDrilldownSource>;
}

/** Convert persisted provenance payload to runtime store types. */
function hydrateProvenancePayload(payload: SceneProvenancePayload): {
  provenance: SceneProvenanceEntry[];
  drilldownBySequence: Record<number, SceneProvenanceDrilldownSource>;
} {
  // Persisted entries are structurally identical to runtime entries (same shape, same kind strings)
  const provenance = payload.provenance as unknown as SceneProvenanceEntry[];
  // Convert string-keyed drilldown map to number-keyed
  const drilldownBySequence: Record<number, SceneProvenanceDrilldownSource> = {};
  for (const [key, value] of Object.entries(payload.provenanceDrilldown)) {
    const seq = Number(key);
    if (!isNaN(seq)) {
      drilldownBySequence[seq] = value as unknown as SceneProvenanceDrilldownSource;
    }
  }
  return { provenance, drilldownBySequence };
}

/** Cached frame images for a source asset + clip combination. */
interface CachedFrames {
  blobUrls: string[];
  width: number;
  height: number;
  frameCount: number;
}

/** Cache key for frame data: sourcePath::clipId */
function frameCacheKey(sourcePath: string, clipId: string | null | undefined): string {
  return `${sourcePath}::${clipId ?? 'static'}`;
}

export function SceneCanvas() {
  const [sceneInfo, setSceneInfo] = useState<SceneInfo | null>(null);
  const instances = useSceneEditorStore((s) => s.instances);
  const loadInstances = useSceneEditorStore((s) => s.loadInstances);
  const applyEdit = useSceneEditorStore((s) => s.applyEdit);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState<{
    instanceId: string; startX: number; startY: number; origX: number; origY: number;
    x: number; y: number;
  } | null>(null);
  const [panning, setPanning] = useState<{
    startX: number; startY: number; origCamX: number; origCamY: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Frame cache: cacheKey → CachedFrames
  const frameCacheRef = useRef<Map<string, CachedFrames>>(new Map());
  // Track loading keys to avoid duplicate requests
  const loadingKeysRef = useRef<Set<string>>(new Set());
  // Force re-render when cache updates
  const [cacheVersion, setCacheVersion] = useState(0);

  // Scene clock tick — drives animated frame selection per instance
  const sceneTick = useScenePlaybackStore((s) => s.currentTick);
  const playbackState = useScenePlaybackStore((s) => s.playbackState);
  const cameraX = useScenePlaybackStore((s) => s.cameraX);
  const cameraY = useScenePlaybackStore((s) => s.cameraY);
  const cameraZoom = useScenePlaybackStore((s) => s.cameraZoom);
  const setCameraPosition = useScenePlaybackStore((s) => s.setCameraPosition);
  const setCameraZoom = useScenePlaybackStore((s) => s.setCameraZoom);
  const resetCamera = useScenePlaybackStore((s) => s.resetCamera);

  // Clear all cached frame blob URLs
  const clearFrameCache = useCallback(() => {
    for (const cached of frameCacheRef.current.values()) {
      for (const url of cached.blobUrls) {
        URL.revokeObjectURL(url);
      }
    }
    frameCacheRef.current.clear();
    loadingKeysRef.current.clear();
    setCacheVersion((v) => v + 1);
  }, []);

  // Load scene info and instances
  const refresh = useCallback(async () => {
    try {
      const info = await invoke<SceneInfo>('get_scene_info');
      // If scene changed (different ID), clear caches, reset playback, and clear history/provenance
      if (sceneInfo && info.sceneId !== sceneInfo.sceneId) {
        clearFrameCache();
        useScenePlaybackStore.getState().resetClock();
        useScenePlaybackStore.getState().setPlaying(false);
        useSceneEditorStore.getState().resetHistory();
      }
      setSceneInfo(info);
      // Sync base camera from backend → store
      const cam: SceneCamera = { x: info.cameraX, y: info.cameraY, zoom: info.cameraZoom };
      useScenePlaybackStore.getState().setCamera(cam.x, cam.y, cam.zoom);
      useSceneEditorStore.getState().loadCamera(cam);
      // Load keyframes so tick-based camera resolution works
      const kfs = await invoke<SceneCameraKeyframe[]>('list_scene_camera_keyframes');
      useScenePlaybackStore.getState().setCameraKeyframes(kfs);
      const insts = await invoke<SceneAssetInstance[]>('get_scene_instances');
      loadInstances(insts);
      // Hydrate persisted provenance after instances are loaded
      try {
        const payload = await invoke<SceneProvenancePayload>('get_scene_provenance');
        const { provenance, drilldownBySequence } = hydrateProvenancePayload(payload);
        useSceneEditorStore.getState().loadPersistedProvenance(provenance, drilldownBySequence);
      } catch {
        // Scene may not have provenance (legacy) — leave empty
      }
    } catch {
      setSceneInfo(null);
      loadInstances([]);
    }
  }, [sceneInfo, clearFrameCache]);

  useEffect(() => { refresh(); }, []);

  // Load frame images for instances when they change or clip assignments change
  useEffect(() => {
    let cancelled = false;

    for (const inst of instances) {
      const key = frameCacheKey(inst.sourcePath, inst.clipId);
      if (frameCacheRef.current.has(key) || loadingKeysRef.current.has(key)) {
        continue;
      }

      loadingKeysRef.current.add(key);

      invoke<SourceAssetFrames>('get_source_asset_frames', {
        sourcePath: inst.sourcePath,
        clipId: inst.clipId ?? null,
      })
        .then((result) => {
          if (cancelled) return;
          // Convert base64 PNGs to blob URLs
          const blobUrls = result.frames.map((b64) => {
            const binary = atob(b64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) {
              bytes[i] = binary.charCodeAt(i);
            }
            const blob = new Blob([bytes], { type: 'image/png' });
            return URL.createObjectURL(blob);
          });

          frameCacheRef.current.set(key, {
            blobUrls,
            width: result.width,
            height: result.height,
            frameCount: result.frameCount,
          });
          loadingKeysRef.current.delete(key);
          setCacheVersion((v) => v + 1);
        })
        .catch(() => {
          loadingKeysRef.current.delete(key);
        });
    }

    return () => { cancelled = true; };
  }, [instances]);

  // Cleanup blob URLs on unmount
  useEffect(() => {
    return () => {
      for (const cached of frameCacheRef.current.values()) {
        for (const url of cached.blobUrls) {
          URL.revokeObjectURL(url);
        }
      }
      frameCacheRef.current.clear();
    };
  }, []);

  // Clear selection when selected instance is removed
  useEffect(() => {
    if (selectedId && !instances.some((i) => i.instanceId === selectedId)) {
      setSelectedId(null);
    }
  }, [instances, selectedId]);

  // Add asset to scene
  const handleAddAsset = useCallback(async (sourcePath: string, assetId?: string, name?: string) => {
    try {
      const added = await invoke<SceneAssetInstance>('add_scene_instance', {
        sourcePath,
        assetId: assetId ?? null,
        name: name ?? null,
        x: null,
        y: null,
        clipId: null,
      });
      // Refresh and record history
      const refreshed = await invoke<SceneAssetInstance[]>('get_scene_instances');
      applyEdit('add-instance', refreshed, { instanceId: added.instanceId });
      // Refresh scene info (instance count etc)
      const info = await invoke<SceneInfo>('get_scene_info');
      setSceneInfo(info);
    } catch (err) {
      setError(String(err));
    }
  }, [applyEdit]);

  const [moving, setMoving] = useState(false);
  const selected = instances.find(i => i.instanceId === selectedId && i.visible);

  // Keep drag previews local so the store retains the true undo position.
  const moveInstance = useCallback(async (instanceId: string, x: number, y: number) => {
    const before = useSceneEditorStore.getState().instances.find(i => i.instanceId === instanceId);
    if (moving || !before || (before.x === x && before.y === y)) return;
    const projectId = useProjectStore.getState().projectId;
    setMoving(true);
    setError('');
    try {
      const moved = await invoke<SceneAssetInstance>('move_scene_instance', { instanceId, x, y });
      const current = useSceneEditorStore.getState().instances;
      if (useProjectStore.getState().projectId !== projectId || !containerRef.current ||
          !current.some(i => i.instanceId === instanceId && i.x === before.x && i.y === before.y)) return;
      applyEdit('move-instance', current.map(i => i.instanceId === instanceId
        ? { ...i, x: moved.x, y: moved.y } : i), { instanceId });
      useProjectStore.getState().markDirty();
      invoke('mark_dirty').catch(() => {});
    } catch (err) {
      if (useProjectStore.getState().projectId === projectId) setError(String(err));
    } finally {
      setMoving(false);
    }
  }, [applyEdit, moving]);

  // Drag handlers — allowed during playback
  const handleMouseDown = useCallback((e: React.MouseEvent, instanceId: string) => {
    if (e.button !== 0 || moving) return;
    e.stopPropagation();
    const inst = instances.find((i) => i.instanceId === instanceId);
    if (!inst) return;
    setSelectedId(instanceId);
    setDragging({
      instanceId,
      startX: e.clientX,
      startY: e.clientY,
      origX: inst.x,
      origY: inst.y,
      x: inst.x, y: inst.y,
    });
  }, [instances, moving]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    // Camera panning (middle-click drag)
    if (panning) {
      const dx = e.clientX - panning.startX;
      const dy = e.clientY - panning.startY;
      const zoom = useScenePlaybackStore.getState().cameraZoom;
      setCameraPosition(panning.origCamX - dx / zoom, panning.origCamY - dy / zoom);
      return;
    }
    // Instance dragging
    if (!dragging) return;
    const zoom = useScenePlaybackStore.getState().cameraZoom;
    const dx = (e.clientX - dragging.startX) / zoom;
    const dy = (e.clientY - dragging.startY) / zoom;
    const newX = Math.round(dragging.origX + dx);
    const newY = Math.round(dragging.origY + dy);
    setDragging({ ...dragging, x: newX, y: newY });
  }, [dragging, panning, setCameraPosition]);

  const commitPan = useCallback(async (origin: Pick<SceneCamera, 'x' | 'y'>, target: Pick<SceneCamera, 'x' | 'y'>) => {
    if (moving || (origin.x === target.x && origin.y === target.y)) return;
    // The displayed camera may be interpolated. Only the destination position
    // is written by a pan. Undo and redo must replay the persisted cameras.
    const { baseCameraX, baseCameraY } = useScenePlaybackStore.getState();
    const projectId = useProjectStore.getState().projectId;
    const current = () => containerRef.current && useProjectStore.getState().projectId === projectId;
    setMoving(true);
    setError('');
    try {
      const after = await invoke<SceneCamera>('set_scene_camera_position', { x: target.x, y: target.y });
      if (!current()) return;
      // The native position command returns the saved camera without changing
      // zoom, including any zoom saved since the last playback refresh.
      const before: SceneCamera = { x: baseCameraX, y: baseCameraY, zoom: after.zoom };
      const playback = useScenePlaybackStore.getState();
      playback.setBaseCamera(after.x, after.y, after.zoom);
      playback.setCameraPosition(after.x, after.y);
      const editor = useSceneEditorStore.getState();
      editor.loadCamera(before);
      applyEdit('set-scene-camera', editor.instances, {
        changedFields: ['x', 'y'], beforeCamera: before, afterCamera: after,
      }, after);
      useProjectStore.getState().markDirty();
      invoke('mark_dirty').catch(() => {});
    } catch (err) {
      if (!current()) return;
      setCameraPosition(origin.x, origin.y);
      setError(String(err));
    } finally {
      setMoving(false);
    }
  }, [moving, setCameraPosition, applyEdit]);

  const cancelDrag = useCallback(() => {
    if (panning) setCameraPosition(panning.origCamX, panning.origCamY);
    setPanning(null);
    setDragging(null);
  }, [panning, setCameraPosition]);

  const handleMouseUp = useCallback(async () => {
    if (panning) {
      const cam = useScenePlaybackStore.getState();
      setPanning(null);
      await commitPan(
        { x: panning.origCamX, y: panning.origCamY },
        { x: cam.cameraX, y: cam.cameraY },
      );
      return;
    }
    if (!dragging) return;
    setDragging(null);
    await moveInstance(dragging.instanceId, dragging.x, dragging.y);
  }, [dragging, panning, moveInstance, commitPan]);

  const handleCanvasClick = useCallback(() => {
    if (!dragging && !panning) setSelectedId(null);
  }, [dragging, panning]);

  // Middle-click to start camera pan
  const handleViewportMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button === 1 && !moving && !dragging) {
      // Middle click — pan
      e.preventDefault();
      const cam = useScenePlaybackStore.getState();
      setPanning({
        startX: e.clientX,
        startY: e.clientY,
        origCamX: cam.cameraX,
        origCamY: cam.cameraY,
      });
    }
  }, [moving, dragging]);

  // Wheel zoom (centered on mouse position)
  const handleWheel = useCallback(async (e: React.WheelEvent) => {
    e.preventDefault();
    if (moving || panning || dragging) return;
    const cam = useScenePlaybackStore.getState();
    const oldZoom = cam.cameraZoom;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const newZoom = Math.max(0.1, Math.min(10.0, oldZoom * factor));
    setCameraZoom(newZoom);
    const beforeCam: SceneCamera = { x: cam.cameraX, y: cam.cameraY, zoom: oldZoom };
    const afterCam: SceneCamera = { x: cam.cameraX, y: cam.cameraY, zoom: newZoom };
    try {
      await invoke('set_scene_camera_zoom', { zoom: newZoom });
      useProjectStore.getState().markDirty();
      invoke('mark_dirty').catch(() => {});
      useSceneEditorStore.getState().loadCamera(beforeCam);
      applyEdit('set-scene-camera', instances, {
        changedFields: ['zoom'],
        beforeCamera: beforeCam,
        afterCamera: afterCam,
      }, afterCam);
    } catch {
      setCameraZoom(oldZoom);
    }
  }, [setCameraZoom, instances, applyEdit, moving, panning, dragging]);

  // Reset camera handler
  const handleResetCamera = useCallback(async () => {
    const cam = useScenePlaybackStore.getState();
    const beforeCam: SceneCamera = { x: cam.cameraX, y: cam.cameraY, zoom: cam.cameraZoom };
    const afterCam: SceneCamera = { x: 0, y: 0, zoom: 1.0 };
    resetCamera();
    try {
      await invoke('reset_scene_camera');
      useProjectStore.getState().markDirty();
      invoke('mark_dirty').catch(() => {});
      useSceneEditorStore.getState().loadCamera(beforeCam);
      applyEdit('set-scene-camera', instances, {
        changedFields: ['x', 'y', 'zoom'],
        beforeCamera: beforeCam,
        afterCamera: afterCam,
      }, afterCam);
    } catch {
      // Restore camera on failure
      useScenePlaybackStore.getState().setCamera(beforeCam.x, beforeCam.y, beforeCam.zoom);
    }
  }, [resetCamera, instances, applyEdit]);

  // Scene undo/redo keyboard shortcuts
  const sceneUndo = useSceneEditorStore((s) => s.undo);
  const sceneRedo = useSceneEditorStore((s) => s.redo);
  const sceneCanUndo = useSceneEditorStore((s) => s.canUndo);
  const sceneCanRedo = useSceneEditorStore((s) => s.canRedo);

  useEffect(() => {
    const handler = async (e: KeyboardEvent) => {
      // Skip when focus is in a text input
      const target = e.target as HTMLElement;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target.isContentEditable
      ) return;

      if (e.key === 'Escape' && (dragging || panning)) {
        cancelDrag();
        return;
      }
      if (moving || dragging || panning) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      if (e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        const result = sceneUndo();
        if (result) {
          try {
            await invoke('restore_scene_instances', { instances: result.instances });
            if (result.camera) {
              useScenePlaybackStore.getState().setCamera(result.camera.x, result.camera.y, result.camera.zoom);
              await invoke('set_scene_camera_position', { x: result.camera.x, y: result.camera.y });
              await invoke('set_scene_camera_zoom', { zoom: result.camera.zoom });
            }
            useProjectStore.getState().markDirty();
            invoke('mark_dirty').catch(() => {});
          } catch {
            result.rollback();
          }
        }
      } else if ((e.key === 'z' && e.shiftKey) || e.key === 'y') {
        e.preventDefault();
        const result = sceneRedo();
        if (result) {
          try {
            await invoke('restore_scene_instances', { instances: result.instances });
            if (result.camera) {
              useScenePlaybackStore.getState().setCamera(result.camera.x, result.camera.y, result.camera.zoom);
              await invoke('set_scene_camera_position', { x: result.camera.x, y: result.camera.y });
              await invoke('set_scene_camera_zoom', { zoom: result.camera.zoom });
            }
            useProjectStore.getState().markDirty();
            invoke('mark_dirty').catch(() => {});
          } catch {
            result.rollback();
          }
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [sceneUndo, sceneRedo, moving, dragging, panning, cancelDrag]);

  // Sort instances by z-order for rendering
  const sortedInstances = [...instances].sort((a, b) => a.zOrder - b.zOrder);
  const editing = moving || !!dragging || !!panning;

  if (!sceneInfo) {
    return (
      <main id="workspace-main" tabIndex={-1} aria-label="Scene canvas" className="scene-canvas-empty">
        <div className="scene-canvas-empty-msg">
          <span>No scene open</span>
          <button className="scene-create-btn" onClick={async () => {
            try {
              await invoke('new_scene', { name: 'Untitled Scene', width: 320, height: 240 });
              clearFrameCache();
              useScenePlaybackStore.getState().clearAll();
              useProjectStore.getState().markDirty();
              invoke('mark_dirty').catch(() => {});
              refresh();
            } catch (err) {
              setError(String(err));
            }
          }}>
            New Scene
          </button>
          {error && <span role="alert" className="scene-error">{error}</span>}
        </div>
      </main>
    );
  }

  return (
    <main id="workspace-main" tabIndex={-1} aria-label="Scene canvas"
      className="scene-canvas-container"
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onPointerCancel={cancelDrag}
    >
      <div className="scene-canvas-header">
        <span className="scene-canvas-name">
          {sceneInfo.name}{sceneInfo.dirty ? ' \u2022' : ''}
        </span>
        <span className="scene-canvas-dims">{sceneInfo.canvasWidth} x {sceneInfo.canvasHeight}</span>
        <span className="scene-canvas-count">{sceneInfo.instanceCount} instance{sceneInfo.instanceCount !== 1 ? 's' : ''}</span>
      </div>

      <div
        className="scene-viewport"
        onClick={handleCanvasClick}
        onMouseDown={handleViewportMouseDown}
        onWheel={handleWheel}
      >
        <div
          className="scene-stage"
          style={{
            width: sceneInfo.canvasWidth,
            height: sceneInfo.canvasHeight,
            transform: `scale(${cameraZoom}) translate(${-cameraX}px, ${-cameraY}px)`,
            transformOrigin: '0 0',
          }}
        >
          {/* Grid overlay */}
          <div className="scene-grid" />

          {/* Instances */}
          {sortedInstances.map((inst) => {
            const isSelected = selectedId === inst.instanceId;
            if (!inst.visible) return null;

            const key = frameCacheKey(inst.sourcePath, inst.clipId);
            const cached = frameCacheRef.current.get(key);
            const clipState = playbackState?.instances.find(
              (c) => c.instanceId === inst.instanceId,
            );
            const status = clipState?.status ?? 'no_clip';
            const isMissingSource = status === 'missing_source';
            const isMissingClip = status === 'missing_clip' || status === 'no_clips_in_source';

            // Compute current frame index from scene tick
            let frameUrl: string | null = null;
            if (cached && cached.blobUrls.length > 0) {
              if (cached.frameCount <= 1) {
                frameUrl = cached.blobUrls[0];
              } else {
                const clipLoop = clipState?.clipLoop ?? true;
                const frameIdx = clipLoop
                  ? sceneTick % cached.frameCount
                  : Math.min(sceneTick, cached.frameCount - 1);
                frameUrl = cached.blobUrls[frameIdx] ?? cached.blobUrls[0];
              }
            }

            // Missing source → always show missing placeholder
            const showMissingPlaceholder = isMissingSource;
            const instanceClass = [
              'scene-instance',
              isSelected ? 'scene-instance-selected' : '',
              showMissingPlaceholder ? 'scene-instance-missing' : '',
              isMissingClip ? 'scene-instance-clip-warn' : '',
            ].filter(Boolean).join(' ');

            // Parallax: offset instance position relative to camera.
            // The stage already translates by -cameraX/-cameraY (parallax=1.0 plane).
            // Additional offset for this instance: cameraX * (1 - parallax), same for Y.
            const pFactor = inst.parallax ?? 1.0;
            const parallaxOffsetX = cameraX * (1 - pFactor);
            const parallaxOffsetY = cameraY * (1 - pFactor);

            return (
              <button
                type="button"
                key={inst.instanceId}
                className={instanceClass}
                aria-label={`Select instance ${inst.name}`}
                aria-pressed={isSelected}
                onClick={(event) => {
                  event.stopPropagation();
                  setSelectedId(inst.instanceId);
                }}
                style={{
                  left: (dragging?.instanceId === inst.instanceId ? dragging.x : inst.x) + parallaxOffsetX,
                  top: (dragging?.instanceId === inst.instanceId ? dragging.y : inst.y) + parallaxOffsetY,
                  opacity: inst.opacity,
                  zIndex: inst.zOrder + 10,
                }}
                onMouseDown={(e) => handleMouseDown(e, inst.instanceId)}
              >
                {showMissingPlaceholder ? (
                  <span className="scene-instance-placeholder scene-instance-placeholder-missing">
                    <span>{'\u26A0'}</span>
                    <span className="scene-instance-placeholder-label">{inst.name.slice(0, 6)}</span>
                  </span>
                ) : frameUrl ? (
                  <img
                    className="scene-instance-img"
                    src={frameUrl}
                    alt={inst.name}
                    draggable={false}
                    style={{ imageRendering: 'pixelated' }}
                  />
                ) : (
                  <span className="scene-instance-placeholder">
                    <span>{inst.name.slice(0, 3).toUpperCase()}</span>
                  </span>
                )}
                {isSelected && <span className="scene-instance-outline" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Toolbar: add asset + undo/redo + camera controls */}
      <div className="scene-canvas-toolbar">
        <SceneAddAssetButton onAdd={handleAddAsset} />
        {selected && (
          <DirectionButtons action={`Move ${selected.name}`} busy={editing}
            onStep={(dx, dy) => moveInstance(selected.instanceId, selected.x + dx, selected.y + dy)}
          />
        )}
        <div className="scene-history-controls">
          <button
            aria-label="Undo scene change"
            className="scene-history-btn"
            title="Undo (Ctrl+Z)"
            disabled={editing || !sceneCanUndo}
            onClick={async () => {
              const result = sceneUndo();
              if (result) {
                try {
                  await invoke('restore_scene_instances', { instances: result.instances });
                  if (result.camera) {
                    useScenePlaybackStore.getState().setCamera(result.camera.x, result.camera.y, result.camera.zoom);
                    await invoke('set_scene_camera_position', { x: result.camera.x, y: result.camera.y });
                    await invoke('set_scene_camera_zoom', { zoom: result.camera.zoom });
                  }
                  useProjectStore.getState().markDirty();
                  invoke('mark_dirty').catch(() => {});
                } catch {
                  result.rollback();
                }
              }
            }}
          >{'\u21A9'}</button>
          <button
            aria-label="Redo scene change"
            className="scene-history-btn"
            title="Redo (Ctrl+Shift+Z)"
            disabled={editing || !sceneCanRedo}
            onClick={async () => {
              const result = sceneRedo();
              if (result) {
                try {
                  await invoke('restore_scene_instances', { instances: result.instances });
                  if (result.camera) {
                    useScenePlaybackStore.getState().setCamera(result.camera.x, result.camera.y, result.camera.zoom);
                    await invoke('set_scene_camera_position', { x: result.camera.x, y: result.camera.y });
                    await invoke('set_scene_camera_zoom', { zoom: result.camera.zoom });
                  }
                  useProjectStore.getState().markDirty();
                  invoke('mark_dirty').catch(() => {});
                } catch {
                  result.rollback();
                }
              }
            }}
          >{'\u21AA'}</button>
        </div>
        <PanControls view="scene camera" busy={editing}
          onPan={(dx, dy) => {
            void commitPan(
              { x: cameraX, y: cameraY },
              { x: cameraX + dx / cameraZoom, y: cameraY + dy / cameraZoom },
            );
          }}
        />
        <div className="scene-camera-controls">
          <span className="scene-camera-label">{Math.round(cameraZoom * 100)}%</span>
          <button
            aria-label="Zoom in on scene"
            disabled={editing}
            className="scene-camera-btn"
            title="Zoom in"
            onClick={async () => {
              const cam = useScenePlaybackStore.getState();
              const oldZoom = cam.cameraZoom;
              const newZoom = Math.min(10.0, oldZoom * 1.25);
              setCameraZoom(newZoom);
              const beforeCam: SceneCamera = { x: cam.cameraX, y: cam.cameraY, zoom: oldZoom };
              const afterCam: SceneCamera = { x: cam.cameraX, y: cam.cameraY, zoom: newZoom };
              try {
                await invoke('set_scene_camera_zoom', { zoom: newZoom });
                useProjectStore.getState().markDirty();
                invoke('mark_dirty').catch(() => {});
                useSceneEditorStore.getState().loadCamera(beforeCam);
                applyEdit('set-scene-camera', instances, {
                  changedFields: ['zoom'],
                  beforeCamera: beforeCam,
                  afterCamera: afterCam,
                }, afterCam);
              } catch {
                setCameraZoom(oldZoom);
              }
            }}
          >+</button>
          <button
            aria-label="Zoom out of scene"
            disabled={editing}
            className="scene-camera-btn"
            title="Zoom out"
            onClick={async () => {
              const cam = useScenePlaybackStore.getState();
              const oldZoom = cam.cameraZoom;
              const newZoom = Math.max(0.1, oldZoom / 1.25);
              setCameraZoom(newZoom);
              const beforeCam: SceneCamera = { x: cam.cameraX, y: cam.cameraY, zoom: oldZoom };
              const afterCam: SceneCamera = { x: cam.cameraX, y: cam.cameraY, zoom: newZoom };
              try {
                await invoke('set_scene_camera_zoom', { zoom: newZoom });
                useProjectStore.getState().markDirty();
                invoke('mark_dirty').catch(() => {});
                useSceneEditorStore.getState().loadCamera(beforeCam);
                applyEdit('set-scene-camera', instances, {
                  changedFields: ['zoom'],
                  beforeCamera: beforeCam,
                  afterCamera: afterCam,
                }, afterCam);
              } catch {
                setCameraZoom(oldZoom);
              }
            }}
          >{'\u2212'}</button>
          <button
            aria-label="Reset scene camera"
            disabled={editing}
            className="scene-camera-btn"
            title="Reset camera"
            onClick={handleResetCamera}
          >{'\u2302'}</button>
        </div>
      </div>

      {error && <span role="alert" className="scene-error">{error}</span>}
    </main>
  );
}

/** Simple "Add Asset" button that invokes asset catalog. */
function SceneAddAssetButton({ onAdd }: { onAdd: (sourcePath: string, assetId?: string, name?: string) => void }) {
  const [assets, setAssets] = useState<Array<{ id: string; name: string; filePath: string; status: string }>>([]);
  const [open, setOpen] = useState(false);

  const loadAssets = useCallback(async () => {
    try {
      const result = await invoke<Array<{ id: string; name: string; filePath: string; status: string }>>('list_assets');
      setAssets(result.filter((a) => a.status !== 'missing'));
    } catch {
      setAssets([]);
    }
  }, []);

  return (
    <div className="scene-add-asset">
      <button
        className="scene-add-asset-btn"
        onClick={() => {
          if (!open) loadAssets();
          setOpen(!open);
        }}
      >
        + Add Asset
      </button>
      {open && (
        <div className="scene-add-asset-list">
          {assets.length === 0 && <span className="scene-add-asset-empty">No assets in catalog</span>}
          {assets.map((a) => (
            <button
              key={a.id}
              className="scene-add-asset-item"
              onClick={() => {
                onAdd(a.filePath, a.id, a.name);
                setOpen(false);
              }}
            >
              {a.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
