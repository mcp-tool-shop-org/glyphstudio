/**
 * Pure in-memory Tool Compass (v2.6.0+) gateway & MCP client snippet builders
 * for `@glyphstudio/mcp-sprite-server` (76 sprite MCP tools).
 *
 * Purity contract:
 *   - Zero filesystem reads or writes (CLI prints JSON to stdout)
 *   - Zero shell execution or child processes
 *   - Zero network egress
 *   - Exact schema parity with `tool-compass >= 2.6.0` (`CompassConfig.from_dict()`,
 *     `embedding_provider`, `default_timeout`, `TOOL_COMPASS_CONFIG`, `tool-compass serve`)
 */

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const COMPASS_MODES = ['pixel-worlds', 'solo', 'full-studio'] as const;
export type CompassMode = (typeof COMPASS_MODES)[number];

export const COMPASS_EMBEDDERS = ['ollama', 'npu', 'openai-compatible', 'hash'] as const;
export type CompassEmbedder = (typeof COMPASS_EMBEDDERS)[number];

export const COMPASS_CLIENTS = ['claude', 'antigravity', 'cursor', 'vscode'] as const;
export type CompassClient = (typeof COMPASS_CLIENTS)[number];

export const COMPASS_RUNNERS = ['npx', 'uvx', 'python', 'docker'] as const;
export type CompassRunner = (typeof COMPASS_RUNNERS)[number];

export const GLYPH_STUDIO_SERVER_IDS = [
  'glyph',
  'world',
  'storyboard',
  'voice',
  'humor',
  'jam',
  'intern',
  'knowledge',
  'polyglot',
] as const;
export type GlyphStudioServerId = (typeof GLYPH_STUDIO_SERVER_IDS)[number];

export const PIXEL_WORLDS_SERVER_IDS: readonly GlyphStudioServerId[] = Object.freeze([
  'glyph',
  'world',
  'storyboard',
  'voice',
  'humor',
  'intern',
]);

/**
 * Curated intent & domain keywords spanning all 76 GlyphStudio sprite MCP tools
 * across sessions, documents, frames, layers, palettes, pixel/line/flood-fill
 * raster ops, selections/clipboard, brush & onion-skin settings, playback/preview,
 * multimodal PNG rendering, undo/redo/batch history, bounds/color/frame-diff
 * analysis, canvas transforms, and PNG/spritesheet/GIF/metadata import & export.
 */
export const GLYPHSTUDIO_COMPASS_KEYWORDS: readonly string[] = Object.freeze([
  'sprite',
  'pixel-art',
  'glyphstudio',
  'animation',
  'spritesheet',
  'palette',
  'canvas',
  'layer',
  'frame',
  'onion-skin',
  'dither',
  'outline',
  'export-png',
  'tile',
  'character-sprite',
  '2d-art',
  'gif',
  'flood-fill',
  'bresenham',
  'selection',
  'clipboard',
  'marquee',
  'brush',
  'pixel-perfect',
  'undo',
  'redo',
  'batch',
  'bounds',
  'histogram',
  'frame-diff',
  'rotate',
  'flip',
  'resize',
  'playback',
  'preview',
  'thumbnail',
]);

export interface CompassStdioBackend {
  readonly type: 'stdio';
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly default_timeout: number;
  readonly description: string;
  readonly category: string;
  readonly keywords: readonly string[];
}

export interface CompassGatewayConfig {
  readonly embedding_provider: 'ollama' | 'openai-compatible' | 'hash';
  readonly ollama_url?: string;
  readonly embedding_base_url?: string;
  readonly embedding_model?: string;
  readonly embedding_query_prefix?: string;
  readonly embedding_document_prefix?: string;
  readonly default_top_k: number;
  readonly min_confidence: number;
  readonly hybrid_search: boolean;
  readonly progressive_disclosure: boolean;
  readonly compass_inline_schemas_top_n: number;
  readonly auto_sync: boolean;
  readonly backends: Readonly<Record<string, CompassStdioBackend>>;
}

export interface BuildGlyphStudioCompassConfigOptions {
  /**
   * Preset server bundle:
   * - `pixel-worlds` (default): `glyph`, `world`, `storyboard`, `voice`, `humor`, `intern`
   * - `solo`: `glyph` only
   * - `full-studio`: `glyph` + all 8 sibling studio MCP servers
   */
  readonly mode?: CompassMode;
  /** Optional explicit subset of server IDs. Overrides `mode` when provided. */
  readonly servers?: readonly string[];
  /** Embedding backend (`ollama`, `npu` on `127.0.0.1:11491`, `openai-compatible`, or `hash`). Default: `ollama`. */
  readonly embedder?: CompassEmbedder;
  /** Optional custom embedding endpoint URL. */
  readonly embedUrl?: string;
  /** Optional custom embedding model identifier. */
  readonly embedModel?: string;
  /** Top-N `compass()` matches that inline full JSON schemas automatically (`0..10`). Default: `2`. */
  readonly inlineSchemasTopN?: number;
  /**
   * Use `npx -y @glyphstudio/mcp-sprite-server` instead of local `node <packages/mcp-sprite-server/dist/cli.js>`.
   * Defaults to `false` so monorepo builds work out-of-the-box before npm publication.
   */
  readonly npx?: boolean;
  /** Explicit local `cli.js` path override when `npx` is `false`. */
  readonly localServerPath?: string;
}

export interface BuildGlyphStudioCompassClientOptions {
  /** Target MCP client (`claude`, `antigravity`, `cursor`, or `vscode`). Default: `claude`. */
  readonly client?: CompassClient;
  /** Gateway launcher (`npx`, `uvx`, `python`, or `docker`). Default: `npx`. */
  readonly runner?: CompassRunner;
  /** Path to `compass_config.json` injected via `TOOL_COMPASS_CONFIG`. Default: `./compass_config.json`. */
  readonly configPath?: string;
  /** Server key registered in the client manifest. Default: `tool-compass`. */
  readonly serverName?: string;
}

export class CompassOptionError extends Error {
  readonly exitCode = 2;

  constructor(message: string) {
    super(message);
    this.name = 'CompassOptionError';
  }
}

/**
 * Resolve the default local built CLI path (`<packages/mcp-sprite-server>/dist/cli.js`).
 * Works identically whether executed from `src/compass.ts` or compiled `dist/cli.js`.
 */
export function defaultLocalGlyphServerPath(metaUrl: string = import.meta.url): string {
  const here = dirname(fileURLToPath(metaUrl));
  return resolve(join(here, '..', 'dist', 'cli.js'));
}

function buildStudioBackendCatalog(opts: {
  npx: boolean;
  localServerPath?: string;
}): Record<GlyphStudioServerId, CompassStdioBackend> {
  const trimmedLocalPath = opts.localServerPath?.trim();
  if (opts.localServerPath !== undefined && (!trimmedLocalPath || trimmedLocalPath.length === 0)) {
    throw new CompassOptionError('--local-server-path must not be empty.');
  }
  if (opts.npx && trimmedLocalPath) {
    throw new CompassOptionError('Cannot combine --npx with --local-server-path.');
  }

  const glyphCommand = opts.npx ? 'npx' : 'node';
  const glyphArgs = opts.npx
    ? ['-y', '@glyphstudio/mcp-sprite-server']
    : [resolve(trimmedLocalPath ?? defaultLocalGlyphServerPath())];

  return {
    glyph: {
      type: 'stdio',
      command: glyphCommand,
      args: glyphArgs,
      env: {},
      default_timeout: 60.0,
      category: 'pixel-art',
      description:
        'GlyphStudio Sprite Server (76 sprite & pixel-art tools across session, document, frame, layer, palette, batch pixel/line/flood-fill drawing, marquee selection/clipboard, brush & onion-skin settings, playback/preview, native ImageContent PNG frame/sheet/overview rendering, undo/redo/batch history, bounds/histogram/frame-diff analysis, canvas transforms, and PNG/spritesheet/animated-GIF/metadata import & export).',
      keywords: [...GLYPHSTUDIO_COMPASS_KEYWORDS],
    },
    world: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', '@world-forge/mcp'],
      env: {},
      default_timeout: 30.0,
      category: 'worldbuilding',
      description:
        'World Forge: pure in-memory 2D/2.5D world scaffolding, 89-rule schema & presentation validation, Unreal 2.5D pack migration/diff, and AI RPG Engine 4.x / Godot 4 (.tscn) / Unreal Engine 5 compilers.',
      keywords: [
        'world',
        'world-forge',
        'worldbuilding',
        'rpg',
        '2d',
        '2.5d',
        'dungeon',
        'overworld',
        'tilemap',
        'godot',
        'unreal',
      ],
    },
    storyboard: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', '@storyboard-os/mcp'],
      env: {},
      default_timeout: 30.0,
      category: 'narrative',
      description:
        'Storyboard OS: narrative & cutscene inspection, validation, structural diff, Gold templates, C4 Handoff export, Godot/World Forge/Unreal/Fountain/Final Draft compilers, and contrastive patch proposals.',
      keywords: [
        'storyboard',
        'narrative',
        'cutscene',
        'quest',
        'screenplay',
        'cinematic',
        'fountain',
        'fdx',
        'handoff',
      ],
    },
    voice: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', '@mcptoolshop/voice-soundboard-mcp'],
      env: {},
      default_timeout: 30.0,
      category: 'voice',
      description:
        'Voice Soundboard: low-latency neural TTS table-reads, NPC dialogue synthesis, expressive presets, and -18 LUFS loudness-normalized voice playback.',
      keywords: ['tts', 'voice', 'speech', 'speak', 'dialogue', 'soundboard', 'prosody', 'narrate'],
    },
    humor: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', '@mcptoolshop/sensor-humor'],
      env: {},
      default_timeout: 30.0,
      category: 'creative',
      description:
        'Sensor Humor: character-first sidekick commentary, punch-up lines, mood direction, and utterance-adaptive voice prosody cues.',
      keywords: ['humor', 'comedy', 'joke', 'roast', 'sidekick', 'improv', 'banter', 'character'],
    },
    jam: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', '-p', '@mcptoolshop/ai-jam-sessions', 'ai-jam-sessions-mcp'],
      env: {},
      default_timeout: 60.0,
      category: 'music',
      description:
        'AI Jam Sessions (56 tools): piano, guitar & vocal synthesis, annotated MIDI songs, SVG piano rolls, CQT PNG spectrograms, and BS.1770-4 LUFS audio QA.',
      keywords: ['music', 'piano', 'guitar', 'midi', 'soundtrack', 'cue', 'spectrogram', 'lufs', 'singing'],
    },
    intern: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', 'ollama-intern-mcp'],
      env: {},
      default_timeout: 60.0,
      category: 'ai',
      description:
        'Ollama Intern: local-LLM delegation tools for bulk sprite-catalog summaries, lore analysis, and multi-pack comparison without burning frontier context.',
      keywords: ['ollama', 'intern', 'local-llm', 'summarize', 'batch', 'analyze', 'delegate', 'brief'],
    },
    knowledge: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', '-p', '@mcptoolshop/repo-knowledge', 'rk', 'mcp'],
      env: {},
      default_timeout: 30.0,
      category: 'knowledge',
      description:
        'Repo Knowledge: FTS5 full-text repository intelligence, architecture lookup, audit evidence, and cross-repo contract search.',
      keywords: ['repo-knowledge', 'search', 'fts5', 'audit', 'architecture', 'docs', 'index'],
    },
    polyglot: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', '@mcptoolshop/polyglot-mcp'],
      env: {},
      default_timeout: 60.0,
      category: 'translation',
      description:
        'Polyglot MCP: local GPU/CPU localization and multi-language translation for game dialogue, UI strings, and documentation.',
      keywords: ['translate', 'localization', 'i18n', 'l10n', 'polyglot', 'multilingual', 'language'],
    },
  };
}

/**
 * Build a `tool-compass` v2.6.0+ gateway configuration object matching `CompassConfig.from_dict()`.
 */
export function buildGlyphStudioCompassConfig(
  options: BuildGlyphStudioCompassConfigOptions = {},
): CompassGatewayConfig {
  const mode = options.mode ?? 'pixel-worlds';
  if (!(COMPASS_MODES as readonly string[]).includes(mode)) {
    throw new CompassOptionError(
      `Unknown compass --mode "${String(mode)}". Expected one of: ${COMPASS_MODES.join(', ')}.`,
    );
  }

  const embedder = options.embedder ?? 'ollama';
  if (!(COMPASS_EMBEDDERS as readonly string[]).includes(embedder)) {
    throw new CompassOptionError(
      `Unknown compass --embedder "${String(embedder)}". Expected one of: ${COMPASS_EMBEDDERS.join(', ')}.`,
    );
  }

  const inlineSchemasTopN = options.inlineSchemasTopN ?? 2;
  if (!Number.isInteger(inlineSchemasTopN) || inlineSchemasTopN < 0 || inlineSchemasTopN > 10) {
    throw new CompassOptionError(
      `Invalid --inline-schemas "${String(inlineSchemasTopN)}". Expected an integer between 0 and 10.`,
    );
  }

  let selectedIds: GlyphStudioServerId[];
  if (options.servers !== undefined) {
    const cleaned = options.servers.map((s) => s.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      throw new CompassOptionError(
        `--servers must list at least one server ID. Available server IDs: ${GLYPH_STUDIO_SERVER_IDS.join(', ')}.`,
      );
    }
    selectedIds = [];
    for (const raw of cleaned) {
      if (!(GLYPH_STUDIO_SERVER_IDS as readonly string[]).includes(raw)) {
        throw new CompassOptionError(
          `Unknown studio server "${raw}" in --servers. Available server IDs: ${GLYPH_STUDIO_SERVER_IDS.join(', ')}.`,
        );
      }
      const typed = raw as GlyphStudioServerId;
      if (!selectedIds.includes(typed)) {
        selectedIds.push(typed);
      }
    }
  } else if (mode === 'solo') {
    selectedIds = ['glyph'];
  } else if (mode === 'pixel-worlds') {
    selectedIds = [...PIXEL_WORLDS_SERVER_IDS];
  } else {
    selectedIds = [...GLYPH_STUDIO_SERVER_IDS];
  }

  const catalog = buildStudioBackendCatalog({
    npx: Boolean(options.npx),
    localServerPath: options.localServerPath,
  });

  const backends: Record<string, CompassStdioBackend> = {};
  for (const id of selectedIds) {
    backends[id] = catalog[id];
  }

  const base = {
    default_top_k: 6,
    min_confidence: 0.25,
    hybrid_search: true,
    progressive_disclosure: true,
    compass_inline_schemas_top_n: inlineSchemasTopN,
    auto_sync: true,
    backends,
  };

  if (embedder === 'ollama') {
    return {
      embedding_provider: 'ollama',
      ollama_url: options.embedUrl ?? 'http://localhost:11434',
      embedding_model: options.embedModel ?? 'nomic-embed-text',
      ...base,
    };
  }

  if (embedder === 'npu') {
    return {
      embedding_provider: 'ollama',
      ollama_url: options.embedUrl ?? 'http://127.0.0.1:11491',
      embedding_model: options.embedModel ?? 'bge-base-en-v1.5',
      embedding_query_prefix: '',
      embedding_document_prefix: '',
      ...base,
    };
  }

  if (embedder === 'openai-compatible') {
    return {
      embedding_provider: 'openai-compatible',
      embedding_base_url: options.embedUrl ?? 'http://127.0.0.1:1234',
      embedding_model: options.embedModel ?? 'text-embedding-3-small',
      ...base,
    };
  }

  return {
    embedding_provider: 'hash',
    ...base,
  };
}

/** Alias of `buildGlyphStudioCompassConfig` for cross-package parity. */
export const buildCompassConfig = buildGlyphStudioCompassConfig;

/**
 * Build an MCP client configuration snippet (`mcpServers` or VS Code `mcp.servers`)
 * launching `tool-compass serve` with `TOOL_COMPASS_CONFIG`.
 */
export function buildGlyphStudioCompassClientConfig(
  options: BuildGlyphStudioCompassClientOptions = {},
): Record<string, unknown> {
  const client = options.client ?? 'claude';
  if (!(COMPASS_CLIENTS as readonly string[]).includes(client)) {
    throw new CompassOptionError(
      `Unknown --client "${String(client)}". Expected one of: ${COMPASS_CLIENTS.join(', ')}.`,
    );
  }

  const runner = options.runner ?? 'npx';
  if (!(COMPASS_RUNNERS as readonly string[]).includes(runner)) {
    throw new CompassOptionError(
      `Unknown --runner "${String(runner)}". Expected one of: ${COMPASS_RUNNERS.join(', ')}.`,
    );
  }

  const configPath =
    options.configPath && options.configPath.trim().length > 0
      ? options.configPath.trim()
      : './compass_config.json';
  const serverName =
    options.serverName && options.serverName.trim().length > 0
      ? options.serverName.trim()
      : 'tool-compass';

  let serverEntry: Record<string, unknown>;
  if (runner === 'npx') {
    serverEntry = {
      command: 'npx',
      args: ['-y', '@mcptoolshop/tool-compass', 'serve'],
      env: { TOOL_COMPASS_CONFIG: configPath },
    };
  } else if (runner === 'uvx') {
    serverEntry = {
      command: 'uvx',
      args: ['tool-compass', 'serve'],
      env: { TOOL_COMPASS_CONFIG: configPath },
    };
  } else if (runner === 'python') {
    serverEntry = {
      command: 'tool-compass',
      args: ['serve'],
      env: { TOOL_COMPASS_CONFIG: configPath },
    };
  } else {
    serverEntry = {
      command: 'docker',
      args: [
        'run',
        '--rm',
        '-i',
        '-v',
        `${configPath}:/app/compass_config.json:ro`,
        '-e',
        'TOOL_COMPASS_CONFIG=/app/compass_config.json',
        'ghcr.io/mcp-tool-shop-org/tool-compass:gateway',
      ],
    };
  }

  const serversBlock = { [serverName]: serverEntry };
  if (client === 'vscode') {
    return { mcp: { servers: serversBlock } };
  }
  return { mcpServers: serversBlock };
}

/** Alias of `buildGlyphStudioCompassClientConfig` for cross-package parity. */
export const buildCompassClientConfig = buildGlyphStudioCompassClientConfig;

export const COMPASS_HELP_TEXT = `Usage:
  glyphstudio-mcp compass [options]

Emit a Tool Compass (v2.6.0+) progressive MCP gateway manifest (or MCP client
snippet when --client is set) to stdout with zero disk writes. Collapses
GlyphStudio's 76 sprite tools (plus optional sibling studio servers) behind
Tool Compass's 13 gateway tools with 2-hop schema inlining and native MCP
ImageContent PNG passthrough.

Options:
  --mode <pixel-worlds|solo|full-studio>       Preset bundle (default: pixel-worlds)
  --servers <id1,id2,...>                      Explicit subset (${GLYPH_STUDIO_SERVER_IDS.join(', ')})
  --embedder <ollama|npu|openai-compatible|hash>  Embedding backend (default: ollama; npu uses 127.0.0.1:11491)
  --embed-url <url>                            Override embedding endpoint URL
  --embed-model <model>                        Override embedding model name
  --inline-schemas <0..10>                     Top-N matches with inlined schemas (default: 2)
  --local                                      Use local node dist/cli.js backend (default)
  --local-server-path <path>                   Explicit path to local dist/cli.js
  --npx                                        Use npx -y @glyphstudio/mcp-sprite-server instead of local build
  --client <claude|antigravity|cursor|vscode>  Emit MCP client config snippet instead of gateway config
  --runner <npx|uvx|python|docker>             Tool Compass launcher for --client (default: npx)
  --config-path <path>                         TOOL_COMPASS_CONFIG path for --client (default: ./compass_config.json)
  --server-name <name>                         Server key for --client (default: tool-compass)
  -h, --help                                   Show this help text and exit 0
`;

/**
 * Parse `glyphstudio-mcp compass ...` CLI arguments and return either the
 * formatted JSON string (or help text) on `message`, or a usage error on
 * `exitCode = 2`. Pure function — never touches disk or network.
 */
export function runCompassCliArgs(argv: readonly string[]): {
  action: 'compass' | 'help' | 'error';
  message: string;
  exitCode: number;
} {
  let mode: CompassMode | undefined;
  let servers: string[] | undefined;
  let embedder: CompassEmbedder | undefined;
  let embedUrl: string | undefined;
  let embedModel: string | undefined;
  let inlineSchemasTopN: number | undefined;
  let explicitLocal = false;
  let npx = false;
  let localServerPath: string | undefined;
  let client: CompassClient | undefined;
  let runner: CompassRunner | undefined;
  let configPath: string | undefined;
  let serverName: string | undefined;

  const takeValue = (flag: string, index: number): string => {
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('-')) {
      throw new CompassOptionError(`Missing value for ${flag}.`);
    }
    return next;
  };

  try {
    for (let i = 0; i < argv.length; i += 1) {
      const arg = argv[i];
      if (!arg) continue;
      if (arg === '--help' || arg === '-h') {
        return { action: 'help', message: COMPASS_HELP_TEXT, exitCode: 0 };
      }
      if (arg === '--local') {
        explicitLocal = true;
      } else if (arg === '--npx') {
        npx = true;
      } else if (arg === '--local-server-path') {
        localServerPath = takeValue(arg, i);
        i += 1;
      } else if (arg === '--mode') {
        mode = takeValue(arg, i) as CompassMode;
        i += 1;
      } else if (arg === '--servers') {
        servers = takeValue(arg, i).split(',');
        i += 1;
      } else if (arg === '--embedder') {
        embedder = takeValue(arg, i) as CompassEmbedder;
        i += 1;
      } else if (arg === '--embed-url') {
        embedUrl = takeValue(arg, i);
        i += 1;
      } else if (arg === '--embed-model') {
        embedModel = takeValue(arg, i);
        i += 1;
      } else if (arg === '--inline-schemas') {
        const raw = takeValue(arg, i);
        i += 1;
        if (!/^-?\d+$/.test(raw.trim())) {
          throw new CompassOptionError(
            `Invalid --inline-schemas "${raw}". Expected an integer between 0 and 10.`,
          );
        }
        inlineSchemasTopN = Number.parseInt(raw.trim(), 10);
      } else if (arg === '--client') {
        client = takeValue(arg, i) as CompassClient;
        i += 1;
      } else if (arg === '--runner') {
        runner = takeValue(arg, i) as CompassRunner;
        i += 1;
      } else if (arg === '--config-path') {
        configPath = takeValue(arg, i);
        i += 1;
      } else if (arg === '--server-name') {
        serverName = takeValue(arg, i);
        i += 1;
      } else {
        throw new CompassOptionError(
          `Unknown compass argument: ${arg}\nRun "glyphstudio-mcp compass --help" for usage.`,
        );
      }
    }

    if (npx && explicitLocal) {
      throw new CompassOptionError('Cannot combine --npx with --local.');
    }

    // Always validate gateway options so bad flags fail even when --client is requested.
    const gatewayConfig = buildGlyphStudioCompassConfig({
      mode,
      servers,
      embedder,
      embedUrl,
      embedModel,
      inlineSchemasTopN,
      npx,
      localServerPath,
    });

    const payload = client
      ? buildGlyphStudioCompassClientConfig({
          client,
          runner,
          configPath,
          serverName,
        })
      : gatewayConfig;

    return {
      action: 'compass',
      message: `${JSON.stringify(payload, null, 2)}\n`,
      exitCode: 0,
    };
  } catch (err) {
    if (err instanceof CompassOptionError) {
      return {
        action: 'error',
        message: `[glyphstudio-mcp] ${err.message}\n`,
        exitCode: err.exitCode,
      };
    }
    throw err;
  }
}
