/**
 * Shared helpers for MCP tool implementations.
 *
 * Centralizes session validation and result wrapping so tool files
 * stay focused on domain logic.
 */

import type { SessionManager } from '../session/sessionManager.js';
import { fail, ErrorCode } from '../schemas/result.js';
import type { ToolResult } from '../schemas/result.js';

type StoreType = NonNullable<ReturnType<SessionManager['getStore']>>;

interface SessionOk { store: StoreType }
interface SessionErr { error: ToolResult<never> }

/**
 * Validate that a session exists and return its store.
 * Returns `{ store }` on success or `{ error }` with a structured fail result.
 */
export function requireSession(sessions: SessionManager, sessionId: string): SessionOk | SessionErr {
  const store = sessions.getStore(sessionId);
  if (!store) return { error: fail(ErrorCode.NO_SESSION, `Session not found: ${sessionId}`) } as SessionErr;
  return { store } as SessionOk;
}

/**
 * Wrap a ToolResult as an MCP content response (single text block).
 */
export function jsonResult(result: ToolResult) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
}

/**
 * Resolve frameIndex from args that may contain either `frameIndex` (canonical)
 * or `index` (compatibility alias). Returns the resolved index or undefined.
 *
 * Canonical name: `frameIndex`
 * Compat alias: `index` (accepted but not published in schemas/catalog)
 */
export function resolveFrameIndex(args: { frameIndex?: number; index?: number }): number | undefined {
  return args.frameIndex ?? args.index;
}

/**
 * MCP tool call response shape from the SDK client.
 */
interface McpToolCallResponse {
  content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
  isError?: boolean;
}

/**
 * Normalize a raw MCP tool call response into structured JSON.
 *
 * Guarantees the returned object always has `ok`, `code`, and `message`
 * when the call failed — even for SDK-level validation errors that
 * return plain text with `isError: true`.
 */
export function normalizeToolCallResult(response: McpToolCallResponse): Record<string, unknown> {
  const contentBlocks = response.content;
  const text = contentBlocks.find((c) => c.type === 'text')?.text ?? '{}';

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Non-JSON text — wrap in structured error
    const code = response.isError && text.includes('validation error')
      ? ErrorCode.VALIDATION_ERROR
      : 'mcp_error';
    parsed = { ok: false, code, message: text };
  }

  // If the SDK flagged isError but the text was valid JSON without ok:false,
  // force it into a structured error shape
  if (response.isError && parsed.ok !== false) {
    parsed = { ok: false, code: ErrorCode.VALIDATION_ERROR, message: text };
  }

  // Attach image data if present
  const imageBlock = contentBlocks.find((c) => c.type === 'image');
  if (imageBlock?.data) {
    parsed._imageBase64 = imageBlock.data;
    parsed._imageMimeType = imageBlock.mimeType ?? 'image/png';
  }

  return parsed;
}

/**
 * The four explicit MCP tool behavior hints every registered tool declares.
 *
 * Structurally assignable to the SDK's `ToolAnnotations` (whose fields are all
 * optional). Defined locally — rather than importing `ToolAnnotations` — so no
 * new module edge is introduced; the profiles below ride the `./shared.js`
 * import that every tool file already has.
 */
export interface ToolHints {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
  readonly openWorldHint: boolean;
}

/**
 * Explicit tool-annotation profiles for every GlyphStudio sprite tool.
 *
 * The Model Context Protocol lets each tool advertise four optional boolean
 * behavior hints on `tools/list`. GlyphStudio declares ALL FOUR explicitly on
 * EVERY registered tool — never relying on SDK defaults — so a client knows
 * what a tool does before it calls it.
 *
 * The hints (per the MCP spec):
 *   - readOnlyHint    true => the tool does not modify any state.
 *   - destructiveHint  true => may delete/overwrite existing content
 *                              (only meaningful when readOnlyHint is false).
 *   - idempotentHint   true => repeating the call with the same arguments has
 *                              no additional effect (only meaningful when
 *                              readOnlyHint is false).
 *   - openWorldHint    true => reaches an open world of external entities
 *                              (network, filesystem, subprocess...).
 *
 * `openWorldHint` is `false` for every tool: this server operates entirely on
 * in-memory sprite sessions and documents. Nothing here spawns a subprocess,
 * opens a socket, or writes a file — the save/export tools return encoded
 * bytes/JSON for the *caller* to persist; they never touch the filesystem.
 * (`readOnlyHint` is still `false` for save/export: they are output operations,
 * and `save` additionally clears the document's dirty flag.)
 *
 * These are advisory metadata only: they never change a tool's runtime
 * behavior, input schema, or results.
 */

/**
 * Pure inspection / analysis / query / render. Reads current state (or
 * composites a preview image from it) and never mutates anything or writes a
 * file. e.g. `*_list`, `*_get`, `*_summary`, `analyze_*`, `compare_frames`,
 * `render_*`, `sample_pixel`, the tool catalog.
 */
export const READ_ONLY: ToolHints = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/**
 * Non-destructive mutation (or output operation) that is idempotent: repeating
 * it with the same arguments leaves the environment in the same state with no
 * additional effect. Covers set-to-value settings that push no undo entry
 * (active frame/layer, tool/brush/onion/view, playback config, preview scrub),
 * selection state set/clear/copy/paste, `document_save`, and the `export_*`
 * tools (deterministic reads encoded for the caller).
 */
export const IDEMPOTENT_WRITE: ToolHints = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/**
 * Non-destructive mutation whose repeats accumulate or alternate state — each
 * call adds/duplicates/moves an item, toggles a flag, steps a cursor, or pushes
 * a fresh undo entry — therefore NOT idempotent. Nothing existing is deleted or
 * overwritten (adds, duplicates, moves, renames, palette set/swap, selection
 * buffer flips, canvas flip/rotate, undo/redo, preview stepping, `session_new`).
 */
export const ACCUMULATING_WRITE: ToolHints = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

/**
 * Destructive mutation that is NOT idempotent: overwrites/clears pixel data or
 * replaces document content AND accumulates a new undo entry on every call.
 * e.g. draw/line/fill/erase, selection cut & commit, `import_sheet`,
 * `batch_apply`, and `document_new` (discards the current document for a fresh
 * one with new ids).
 */
export const DESTRUCTIVE_WRITE: ToolHints = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
};

/**
 * Destructive but idempotent: deletes/closes/replaces to a well-defined end
 * state, so repeating with the same arguments has no additional effect (the
 * entity is already gone, or already loaded/sized to the requested target).
 * e.g. `session_close`, `document_open`/`document_close`, `frame_remove`,
 * `layer_remove`, `resize_canvas` (no-ops when already at the target size).
 */
export const DESTRUCTIVE_IDEMPOTENT_WRITE: ToolHints = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
};
