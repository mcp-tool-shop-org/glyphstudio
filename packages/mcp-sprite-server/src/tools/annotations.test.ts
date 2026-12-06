/**
 * Tool-annotation conformance: every registered MCP tool must advertise all
 * four explicit boolean behavior hints (readOnlyHint, destructiveHint,
 * idempotentHint, openWorldHint) on `tools/list`, and those hints must match
 * each tool's actual behavior (the "anti-Caution" rule — a tool that mutates,
 * draws, saves/exports, or runs a subprocess must never claim readOnlyHint).
 *
 * The expected values below are an INDEPENDENT source of truth, hardcoded here
 * rather than imported from annotations.ts, so this test genuinely verifies
 * what the server emits — not merely that the server emits what it declares.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createGlyphStudioServer } from '../server.js';

/** The four hints every tool must declare, keyed by behavior profile. */
const PROFILES = {
  READ_ONLY: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  IDEMPOTENT_WRITE: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  ACCUMULATING_WRITE: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  DESTRUCTIVE_WRITE: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  DESTRUCTIVE_IDEMPOTENT_WRITE: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
} as const;

const HINT_KEYS = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'] as const;

/** Every registered tool name -> its expected behavior profile. */
const EXPECTED: Record<string, keyof typeof PROFILES> = {
  // session
  sprite_session_new: 'ACCUMULATING_WRITE',
  sprite_session_list: 'READ_ONLY',
  sprite_session_close: 'DESTRUCTIVE_IDEMPOTENT_WRITE',
  // document
  sprite_document_new: 'DESTRUCTIVE_WRITE',
  sprite_document_open: 'DESTRUCTIVE_IDEMPOTENT_WRITE',
  sprite_document_save: 'IDEMPOTENT_WRITE',
  sprite_document_close: 'DESTRUCTIVE_IDEMPOTENT_WRITE',
  sprite_document_summary: 'READ_ONLY',
  // frame
  sprite_frame_add: 'ACCUMULATING_WRITE',
  sprite_frame_remove: 'DESTRUCTIVE_IDEMPOTENT_WRITE',
  sprite_frame_set_active: 'IDEMPOTENT_WRITE',
  sprite_frame_set_duration: 'ACCUMULATING_WRITE',
  // layer
  sprite_layer_add: 'ACCUMULATING_WRITE',
  sprite_layer_remove: 'DESTRUCTIVE_IDEMPOTENT_WRITE',
  sprite_layer_set_active: 'IDEMPOTENT_WRITE',
  sprite_layer_toggle_visibility: 'ACCUMULATING_WRITE',
  sprite_layer_rename: 'ACCUMULATING_WRITE',
  // palette
  sprite_palette_set_foreground: 'ACCUMULATING_WRITE',
  sprite_palette_set_background: 'ACCUMULATING_WRITE',
  sprite_palette_swap: 'ACCUMULATING_WRITE',
  sprite_palette_list: 'READ_ONLY',
  // drawing
  sprite_draw_pixels: 'DESTRUCTIVE_WRITE',
  sprite_draw_line: 'DESTRUCTIVE_WRITE',
  sprite_fill: 'DESTRUCTIVE_WRITE',
  sprite_erase_pixels: 'DESTRUCTIVE_WRITE',
  sprite_sample_pixel: 'READ_ONLY',
  // analysis
  sprite_analyze_bounds: 'READ_ONLY',
  sprite_analyze_colors: 'READ_ONLY',
  sprite_compare_frames: 'READ_ONLY',
  // selection
  sprite_selection_set_rect: 'IDEMPOTENT_WRITE',
  sprite_selection_clear: 'IDEMPOTENT_WRITE',
  sprite_selection_get: 'READ_ONLY',
  sprite_selection_copy: 'IDEMPOTENT_WRITE',
  sprite_selection_cut: 'DESTRUCTIVE_WRITE',
  sprite_selection_paste: 'IDEMPOTENT_WRITE',
  sprite_selection_flip_horizontal: 'ACCUMULATING_WRITE',
  sprite_selection_flip_vertical: 'ACCUMULATING_WRITE',
  sprite_selection_commit: 'DESTRUCTIVE_WRITE',
  // tool settings / view
  sprite_tool_set: 'IDEMPOTENT_WRITE',
  sprite_tool_get: 'READ_ONLY',
  sprite_tool_set_brush_size: 'IDEMPOTENT_WRITE',
  sprite_tool_set_brush_shape: 'IDEMPOTENT_WRITE',
  sprite_tool_set_pixel_perfect: 'IDEMPOTENT_WRITE',
  sprite_onion_set: 'IDEMPOTENT_WRITE',
  sprite_onion_get: 'READ_ONLY',
  sprite_canvas_set_zoom: 'IDEMPOTENT_WRITE',
  sprite_canvas_set_pan: 'IDEMPOTENT_WRITE',
  sprite_canvas_reset_view: 'IDEMPOTENT_WRITE',
  // playback
  sprite_playback_get_config: 'READ_ONLY',
  sprite_playback_set_config: 'IDEMPOTENT_WRITE',
  sprite_preview_play: 'IDEMPOTENT_WRITE',
  sprite_preview_stop: 'IDEMPOTENT_WRITE',
  sprite_preview_get_state: 'READ_ONLY',
  sprite_preview_set_frame: 'IDEMPOTENT_WRITE',
  sprite_preview_step_next: 'ACCUMULATING_WRITE',
  sprite_preview_step_prev: 'ACCUMULATING_WRITE',
  // render / import / export
  sprite_render_frame: 'READ_ONLY',
  sprite_render_sheet: 'READ_ONLY',
  sprite_render_overview: 'READ_ONLY',
  sprite_import_sheet: 'DESTRUCTIVE_WRITE',
  sprite_export_frame_png: 'IDEMPOTENT_WRITE',
  sprite_export_sheet_png: 'IDEMPOTENT_WRITE',
  sprite_export_gif: 'IDEMPOTENT_WRITE',
  sprite_export_metadata_json: 'IDEMPOTENT_WRITE',
  // history
  sprite_history_get_summary: 'READ_ONLY',
  sprite_history_undo: 'ACCUMULATING_WRITE',
  sprite_history_redo: 'ACCUMULATING_WRITE',
  sprite_batch_apply: 'DESTRUCTIVE_WRITE',
  // transforms / primitives
  sprite_flip_canvas: 'ACCUMULATING_WRITE',
  sprite_rotate_canvas: 'ACCUMULATING_WRITE',
  sprite_resize_canvas: 'DESTRUCTIVE_IDEMPOTENT_WRITE',
  sprite_frame_duplicate: 'ACCUMULATING_WRITE',
  sprite_frame_move: 'ACCUMULATING_WRITE',
  sprite_layer_duplicate: 'ACCUMULATING_WRITE',
  sprite_layer_move: 'ACCUMULATING_WRITE',
  // catalog
  sprite_tools_get_catalog: 'READ_ONLY',
};

type ListedTool = { name: string; annotations?: Record<string, unknown> };

async function listTools(): Promise<ListedTool[]> {
  const { server } = createGlyphStudioServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'annotations-test', version: '1.0.0' });
  await client.connect(clientTransport);
  const { tools } = await client.listTools();
  await client.close();
  return tools as ListedTool[];
}

describe('MCP tool annotations (behavior hints)', () => {
  let tools: ListedTool[];

  beforeEach(async () => {
    tools = await listTools();
  });

  afterEach(() => {
    tools = [];
  });

  it('registers exactly 76 tools, matching the expected set', () => {
    expect(tools.length).toBe(76);
    expect(tools.length).toBe(Object.keys(EXPECTED).length);

    const listed = tools.map((t) => t.name).sort();
    const expected = Object.keys(EXPECTED).sort();
    expect(listed).toEqual(expected);
  });

  it('exposes all four explicit boolean hints on 100% of registered tools', () => {
    for (const tool of tools) {
      expect(tool.annotations, `${tool.name} must declare annotations`).toBeDefined();
      for (const key of HINT_KEYS) {
        expect(
          typeof tool.annotations![key],
          `${tool.name}.${key} must be an explicit boolean`,
        ).toBe('boolean');
      }
    }
  });

  it('declares hint values that match each tool\'s behavior profile', () => {
    for (const tool of tools) {
      const profile = EXPECTED[tool.name];
      expect(profile, `${tool.name} is unexpected`).toBeDefined();
      const want = PROFILES[profile];
      for (const key of HINT_KEYS) {
        expect(
          tool.annotations![key],
          `${tool.name}.${key} should be ${want[key]} (${profile})`,
        ).toBe(want[key]);
      }
    }
  });

  it('operates entirely in a closed world: openWorldHint is false everywhere', () => {
    for (const tool of tools) {
      expect(tool.annotations!.openWorldHint, `${tool.name} is an in-memory tool`).toBe(false);
    }
  });

  it('never marks a read-only tool as destructive or non-idempotent', () => {
    for (const tool of tools) {
      if (tool.annotations!.readOnlyHint === true) {
        expect(tool.annotations!.destructiveHint, `${tool.name}`).toBe(false);
        expect(tool.annotations!.idempotentHint, `${tool.name}`).toBe(true);
      }
    }
  });

  it('anti-Caution: drawing / mutation / save / export / history tools are never read-only', () => {
    // Every tool that writes files-worth of output, mutates document/frame/
    // layer/history state, or draws must have readOnlyHint === false.
    const mustNotBeReadOnly = Object.entries(EXPECTED)
      .filter(([, profile]) => profile !== 'READ_ONLY')
      .map(([name]) => name);

    const byName = new Map(tools.map((t) => [t.name, t]));
    for (const name of mustNotBeReadOnly) {
      expect(byName.get(name)!.annotations!.readOnlyHint, `${name} must not be read-only`).toBe(false);
    }

    // Spot-check the highest-risk handlers explicitly.
    for (const name of [
      'sprite_draw_pixels',
      'sprite_fill',
      'sprite_erase_pixels',
      'sprite_selection_cut',
      'sprite_selection_commit',
      'sprite_import_sheet',
      'sprite_batch_apply',
      'sprite_document_new',
    ]) {
      const a = byName.get(name)!.annotations!;
      expect(a.readOnlyHint, `${name}`).toBe(false);
      expect(a.destructiveHint, `${name}`).toBe(true);
      expect(a.idempotentHint, `${name}`).toBe(false);
    }
  });

  it('marks pure query / render / analysis tools as read-only', () => {
    const byName = new Map(tools.map((t) => [t.name, t]));
    for (const name of [
      'sprite_session_list',
      'sprite_document_summary',
      'sprite_palette_list',
      'sprite_sample_pixel',
      'sprite_selection_get',
      'sprite_render_frame',
      'sprite_render_sheet',
      'sprite_analyze_bounds',
      'sprite_history_get_summary',
      'sprite_tools_get_catalog',
    ]) {
      expect(byName.get(name)!.annotations!.readOnlyHint, `${name} should be read-only`).toBe(true);
    }
  });
});
