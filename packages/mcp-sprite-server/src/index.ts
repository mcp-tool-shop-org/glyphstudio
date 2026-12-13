/**
 * GlyphStudio MCP Server — programmable surface over the sprite editor.
 *
 * Exposes the full sprite editing API (session, document, frame, layer, palette)
 * as MCP tools, resources, and prompts. Calls real domain/state logic —
 * no reimplementation of raster ops or editor behavior.
 */

export { createGlyphStudioServer } from './server.js';
export type { GlyphStudioServer, GlyphStudioServerOptions } from './server.js';
export { SessionManager } from './session/sessionManager.js';
export type { SessionInfo } from './session/sessionManager.js';
export type { DocumentSummary, SessionStateSummary, PlaybackConfig, PreviewState, ChangedBounds, PixelEntry, RenderedFrame, HistorySummary, BatchOperation, BatchResult } from './adapters/storeAdapter.js';
export type { SpriteBounds, SpriteColorAnalysis, SpriteColorEntry, SpriteFrameDiff } from '@glyphstudio/state';
export { success, fail, ErrorCode } from './schemas/result.js';
export type { ToolResult } from './schemas/result.js';
export {
  COMPASS_MODES,
  COMPASS_EMBEDDERS,
  COMPASS_CLIENTS,
  COMPASS_RUNNERS,
  GLYPH_STUDIO_SERVER_IDS,
  PIXEL_WORLDS_SERVER_IDS,
  GLYPHSTUDIO_COMPASS_KEYWORDS,
  CompassOptionError,
  COMPASS_HELP_TEXT,
  defaultLocalGlyphServerPath,
  buildGlyphStudioCompassConfig,
  buildCompassConfig,
  buildGlyphStudioCompassClientConfig,
  buildCompassClientConfig,
  runCompassCliArgs,
} from './compass.js';
export type {
  CompassMode,
  CompassEmbedder,
  CompassClient,
  CompassRunner,
  GlyphStudioServerId,
  CompassStdioBackend,
  CompassGatewayConfig,
  BuildGlyphStudioCompassConfigOptions,
  BuildGlyphStudioCompassClientOptions,
} from './compass.js';
