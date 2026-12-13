import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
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

describe('compass — constants & defaults', () => {
  it('exports modes, embedders, clients, runners, and studio server catalogs', () => {
    expect(COMPASS_MODES).toEqual(['pixel-worlds', 'solo', 'full-studio']);
    expect(COMPASS_EMBEDDERS).toEqual(['ollama', 'npu', 'openai-compatible', 'hash']);
    expect(COMPASS_CLIENTS).toEqual(['claude', 'antigravity', 'cursor', 'vscode']);
    expect(COMPASS_RUNNERS).toEqual(['npx', 'uvx', 'python', 'docker']);
    expect(GLYPH_STUDIO_SERVER_IDS).toEqual([
      'glyph',
      'world',
      'storyboard',
      'voice',
      'humor',
      'jam',
      'intern',
      'knowledge',
      'polyglot',
    ]);
    expect(PIXEL_WORLDS_SERVER_IDS).toEqual([
      'glyph',
      'world',
      'storyboard',
      'voice',
      'humor',
      'intern',
    ]);
    expect(buildCompassConfig).toBe(buildGlyphStudioCompassConfig);
    expect(buildCompassClientConfig).toBe(buildGlyphStudioCompassClientConfig);
  });

  it('includes rich domain keywords covering all 76 sprite tool domains', () => {
    for (const kw of [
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
    ]) {
      expect(GLYPHSTUDIO_COMPASS_KEYWORDS).toContain(kw);
    }
  });

  it('resolves defaultLocalGlyphServerPath identically from src/ and dist/', () => {
    const fromSrc = defaultLocalGlyphServerPath(
      pathToFileURL(resolve('/repo/packages/mcp-sprite-server/src/compass.ts')).href,
    );
    const fromDist = defaultLocalGlyphServerPath(
      pathToFileURL(resolve('/repo/packages/mcp-sprite-server/dist/cli.js')).href,
    );
    expect(fromSrc).toBe(resolve('/repo/packages/mcp-sprite-server/dist/cli.js'));
    expect(fromDist).toBe(fromSrc);
    expect(defaultLocalGlyphServerPath()).toMatch(/dist[\\/]cli\.js$/);
  });
});

describe('buildGlyphStudioCompassConfig', () => {
  it('builds default pixel-worlds config with local node glyph backend and ollama embedder', () => {
    const cfg = buildGlyphStudioCompassConfig();
    expect(cfg.embedding_provider).toBe('ollama');
    expect(cfg.ollama_url).toBe('http://localhost:11434');
    expect(cfg.embedding_model).toBe('nomic-embed-text');
    expect(cfg.default_top_k).toBe(6);
    expect(cfg.min_confidence).toBe(0.25);
    expect(cfg.hybrid_search).toBe(true);
    expect(cfg.progressive_disclosure).toBe(true);
    expect(cfg.compass_inline_schemas_top_n).toBe(2);
    expect(cfg.auto_sync).toBe(true);

    expect(Object.keys(cfg.backends)).toEqual([
      'glyph',
      'world',
      'storyboard',
      'voice',
      'humor',
      'intern',
    ]);

    const glyph = cfg.backends.glyph;
    expect(glyph.type).toBe('stdio');
    expect(glyph.command).toBe('node');
    expect(glyph.args).toEqual([defaultLocalGlyphServerPath()]);
    expect(glyph.default_timeout).toBe(60.0);
    expect(glyph.category).toBe('pixel-art');
    expect(glyph.keywords).toEqual([...GLYPHSTUDIO_COMPASS_KEYWORDS]);

    expect(cfg.backends.world.args).toEqual(['-y', '@world-forge/mcp']);
    expect(cfg.backends.storyboard.args).toEqual(['-y', '@storyboard-os/mcp']);
    expect(cfg.backends.voice.args).toEqual(['-y', '@mcptoolshop/voice-soundboard-mcp']);
    expect(cfg.backends.humor.args).toEqual(['-y', '@mcptoolshop/sensor-humor']);
    expect(cfg.backends.intern.args).toEqual(['-y', 'ollama-intern-mcp']);
  });

  it('supports solo mode and full-studio mode with all 9 servers', () => {
    const solo = buildGlyphStudioCompassConfig({ mode: 'solo' });
    expect(Object.keys(solo.backends)).toEqual(['glyph']);

    const full = buildGlyphStudioCompassConfig({ mode: 'full-studio' });
    expect(Object.keys(full.backends)).toEqual([...GLYPH_STUDIO_SERVER_IDS]);
    expect(full.backends.jam.args).toEqual([
      '-y',
      '-p',
      '@mcptoolshop/ai-jam-sessions',
      'ai-jam-sessions-mcp',
    ]);
    expect(full.backends.knowledge.args).toEqual([
      '-y',
      '-p',
      '@mcptoolshop/repo-knowledge',
      'rk',
      'mcp',
    ]);
    expect(full.backends.polyglot.args).toEqual(['-y', '@mcptoolshop/polyglot-mcp']);
  });

  it('supports explicit --servers subset with whitespace trimming and deduplication', () => {
    const cfg = buildGlyphStudioCompassConfig({
      mode: 'solo',
      servers: [' glyph ', 'world', 'glyph', '', 'polyglot '],
    });
    expect(Object.keys(cfg.backends)).toEqual(['glyph', 'world', 'polyglot']);
  });

  it('supports --npx and --local-server-path overrides on glyph backend', () => {
    const viaNpx = buildGlyphStudioCompassConfig({ mode: 'solo', npx: true });
    expect(viaNpx.backends.glyph.command).toBe('npx');
    expect(viaNpx.backends.glyph.args).toEqual(['-y', '@glyphstudio/mcp-sprite-server']);

    const customPath = '/opt/glyphstudio/dist/cli.js';
    const viaCustomLocal = buildGlyphStudioCompassConfig({
      mode: 'solo',
      localServerPath: `  ${customPath}  `,
    });
    expect(viaCustomLocal.backends.glyph.command).toBe('node');
    expect(viaCustomLocal.backends.glyph.args).toEqual([resolve(customPath)]);
  });

  it('supports npu, openai-compatible, and hash embedders plus custom URL/model/inlineSchemasTopN', () => {
    const npu = buildGlyphStudioCompassConfig({ mode: 'solo', embedder: 'npu' });
    expect(npu.embedding_provider).toBe('ollama');
    expect(npu.ollama_url).toBe('http://127.0.0.1:11491');
    expect(npu.embedding_model).toBe('bge-base-en-v1.5');
    expect(npu.embedding_query_prefix).toBe('');
    expect(npu.embedding_document_prefix).toBe('');

    const npuOverride = buildGlyphStudioCompassConfig({
      mode: 'solo',
      embedder: 'npu',
      embedUrl: 'http://127.0.0.1:11499',
      embedModel: 'custom-npu-embed',
      inlineSchemasTopN: 5,
    });
    expect(npuOverride.ollama_url).toBe('http://127.0.0.1:11499');
    expect(npuOverride.embedding_model).toBe('custom-npu-embed');
    expect(npuOverride.compass_inline_schemas_top_n).toBe(5);

    const oai = buildGlyphStudioCompassConfig({ mode: 'solo', embedder: 'openai-compatible' });
    expect(oai.embedding_provider).toBe('openai-compatible');
    expect(oai.embedding_base_url).toBe('http://127.0.0.1:1234');
    expect(oai.embedding_model).toBe('text-embedding-3-small');

    const oaiCustom = buildGlyphStudioCompassConfig({
      mode: 'solo',
      embedder: 'openai-compatible',
      embedUrl: 'http://localhost:8080/v1',
      embedModel: 'bge-small',
    });
    expect(oaiCustom.embedding_base_url).toBe('http://localhost:8080/v1');
    expect(oaiCustom.embedding_model).toBe('bge-small');

    const hash = buildGlyphStudioCompassConfig({
      mode: 'solo',
      embedder: 'hash',
      inlineSchemasTopN: 0,
    });
    expect(hash.embedding_provider).toBe('hash');
    expect(hash.ollama_url).toBeUndefined();
    expect(hash.embedding_base_url).toBeUndefined();
    expect(hash.compass_inline_schemas_top_n).toBe(0);
  });

  it('rejects invalid modes, embedders, inlineSchemasTopN, servers, and conflicting glyph flags', () => {
    expect(() =>
      buildGlyphStudioCompassConfig({ mode: 'bogus' as never }),
    ).toThrowError(CompassOptionError);
    expect(() =>
      buildGlyphStudioCompassConfig({ embedder: 'bogus' as never }),
    ).toThrowError(CompassOptionError);
    expect(() =>
      buildGlyphStudioCompassConfig({ inlineSchemasTopN: -1 }),
    ).toThrowError(CompassOptionError);
    expect(() =>
      buildGlyphStudioCompassConfig({ inlineSchemasTopN: 11 }),
    ).toThrowError(CompassOptionError);
    expect(() =>
      buildGlyphStudioCompassConfig({ inlineSchemasTopN: 1.5 }),
    ).toThrowError(CompassOptionError);
    expect(() =>
      buildGlyphStudioCompassConfig({ servers: [] }),
    ).toThrowError(CompassOptionError);
    expect(() =>
      buildGlyphStudioCompassConfig({ servers: ['   '] }),
    ).toThrowError(CompassOptionError);
    expect(() =>
      buildGlyphStudioCompassConfig({ servers: ['glyph', 'unknown'] }),
    ).toThrowError(CompassOptionError);
    expect(() =>
      buildGlyphStudioCompassConfig({ localServerPath: '   ' }),
    ).toThrowError(CompassOptionError);
    expect(() =>
      buildGlyphStudioCompassConfig({ npx: true, localServerPath: '/path/cli.js' }),
    ).toThrowError(CompassOptionError);
  });
});

describe('buildGlyphStudioCompassClientConfig', () => {
  it('builds claude, antigravity, cursor, and vscode client snippets across all 4 runners', () => {
    const claudeNpx = buildGlyphStudioCompassClientConfig();
    expect(claudeNpx).toEqual({
      mcpServers: {
        'tool-compass': {
          command: 'npx',
          args: ['-y', '@mcptoolshop/tool-compass', 'serve'],
          env: { TOOL_COMPASS_CONFIG: './compass_config.json' },
        },
      },
    });

    const agyUvx = buildGlyphStudioCompassClientConfig({
      client: 'antigravity',
      runner: 'uvx',
      configPath: ' /etc/compass.json ',
      serverName: ' glyph-compass ',
    });
    expect(agyUvx).toEqual({
      mcpServers: {
        'glyph-compass': {
          command: 'uvx',
          args: ['tool-compass', 'serve'],
          env: { TOOL_COMPASS_CONFIG: '/etc/compass.json' },
        },
      },
    });

    const cursorPython = buildGlyphStudioCompassClientConfig({
      client: 'cursor',
      runner: 'python',
      configPath: '   ',
      serverName: '   ',
    });
    expect(cursorPython).toEqual({
      mcpServers: {
        'tool-compass': {
          command: 'tool-compass',
          args: ['serve'],
          env: { TOOL_COMPASS_CONFIG: './compass_config.json' },
        },
      },
    });

    const vscodeDocker = buildGlyphStudioCompassClientConfig({
      client: 'vscode',
      runner: 'docker',
      configPath: './my_compass.json',
    });
    expect(vscodeDocker).toEqual({
      mcp: {
        servers: {
          'tool-compass': {
            command: 'docker',
            args: [
              'run',
              '--rm',
              '-i',
              '-v',
              './my_compass.json:/app/compass_config.json:ro',
              '-e',
              'TOOL_COMPASS_CONFIG=/app/compass_config.json',
              'ghcr.io/mcp-tool-shop-org/tool-compass:gateway',
            ],
          },
        },
      },
    });
  });

  it('rejects unknown --client and --runner values', () => {
    expect(() =>
      buildGlyphStudioCompassClientConfig({ client: 'zed' as never }),
    ).toThrowError(CompassOptionError);
    expect(() =>
      buildGlyphStudioCompassClientConfig({ runner: 'podman' as never }),
    ).toThrowError(CompassOptionError);
  });
});

describe('runCompassCliArgs', () => {
  it('returns help text on --help and -h', () => {
    expect(runCompassCliArgs(['--help'])).toEqual({
      action: 'help',
      message: COMPASS_HELP_TEXT,
      exitCode: 0,
    });
    expect(runCompassCliArgs(['-h']).action).toBe('help');
  });

  it('emits gateway JSON and client JSON across full CLI option combinations', () => {
    const gatewayRes = runCompassCliArgs([
      '',
      '--mode',
      'solo',
      '--embedder',
      'npu',
      '--embed-url',
      'http://127.0.0.1:11491',
      '--embed-model',
      'bge-base-en-v1.5',
      '--inline-schemas',
      '3',
      '--local',
      '--local-server-path',
      '/custom/dist/cli.js',
    ]);
    expect(gatewayRes.action).toBe('compass');
    expect(gatewayRes.exitCode).toBe(0);
    const parsedGateway = JSON.parse(gatewayRes.message);
    expect(parsedGateway.compass_inline_schemas_top_n).toBe(3);
    expect(parsedGateway.backends.glyph.command).toBe('node');
    expect(parsedGateway.backends.glyph.args).toEqual([resolve('/custom/dist/cli.js')]);

    const serversRes = runCompassCliArgs(['--servers', 'glyph,jam', '--npx', '--embedder', 'hash']);
    expect(serversRes.exitCode).toBe(0);
    const parsedServers = JSON.parse(serversRes.message);
    expect(Object.keys(parsedServers.backends)).toEqual(['glyph', 'jam']);
    expect(parsedServers.backends.glyph.command).toBe('npx');

    const clientRes = runCompassCliArgs([
      '--client',
      'vscode',
      '--runner',
      'npx',
      '--config-path',
      './compass_config.json',
      '--server-name',
      'sprite-gateway',
    ]);
    expect(clientRes.exitCode).toBe(0);
    const parsedClient = JSON.parse(clientRes.message);
    expect(parsedClient.mcp.servers['sprite-gateway'].env.TOOL_COMPASS_CONFIG).toBe(
      './compass_config.json',
    );
  });

  it('returns exitCode 2 error messages for invalid or missing CLI flags', () => {
    for (const badArgs of [
      ['--unknown'],
      ['--mode'],
      ['--mode', '--embedder'],
      ['--mode', 'nope'],
      ['--inline-schemas', 'abc'],
      ['--inline-schemas', '99'],
      ['--npx', '--local'],
      ['--npx', '--local-server-path', '/tmp/cli.js'],
      ['--client', 'invalid'],
      ['--client', 'claude', '--runner', 'invalid'],
    ]) {
      const res = runCompassCliArgs(badArgs);
      expect(res.action).toBe('error');
      expect(res.exitCode).toBe(2);
      expect(res.message).toContain('[glyphstudio-mcp]');
    }
  });
});
