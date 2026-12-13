import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CLI_HELP_TEXT, parseCliArgs, runCli, isExecutedDirectly } from './cli.js';
import { NAME, VERSION } from './version.js';

describe('cli — parseCliArgs & runCli', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses default serve, --version, --help, compass, and unknown arguments', () => {
    expect(parseCliArgs([])).toEqual({ action: 'serve', exitCode: 0 });
    expect(parseCliArgs([''])).toEqual({ action: 'serve', exitCode: 0 });

    const ver = parseCliArgs(['--version']);
    expect(ver.action).toBe('version');
    expect(ver.exitCode).toBe(0);
    expect(ver.message).toBe(`${NAME} ${VERSION}\n`);
    expect(parseCliArgs(['-v']).action).toBe('version');

    const help = parseCliArgs(['--help']);
    expect(help.action).toBe('help');
    expect(help.exitCode).toBe(0);
    expect(help.message).toBe(CLI_HELP_TEXT);
    expect(parseCliArgs(['-h']).action).toBe('help');

    const compass = parseCliArgs(['compass', '--mode', 'solo', '--embedder', 'hash']);
    expect(compass.action).toBe('compass');
    expect(compass.exitCode).toBe(0);
    expect(JSON.parse(compass.message!).embedding_provider).toBe('hash');

    const err = parseCliArgs(['--wat']);
    expect(err.action).toBe('error');
    expect(err.exitCode).toBe(2);
    expect(err.message).toContain('unknown argument(s): --wat');
  });

  it('writes stdout for version/help/compass and stderr for error in runCli', async () => {
    const outChunks: string[] = [];
    const errChunks: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      outChunks.push(String(chunk));
      return true;
    });
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      errChunks.push(String(chunk));
      return true;
    });

    expect((await runCli(['--version'])).exitCode).toBe(0);
    expect(outChunks.join('')).toContain(VERSION);

    outChunks.length = 0;
    expect((await runCli(['compass', '--mode', 'solo'])).exitCode).toBe(0);
    expect(JSON.parse(outChunks.join('')).backends.glyph.command).toBe('node');

    expect((await runCli(['--bogus'])).exitCode).toBe(2);
    expect(errChunks.join('')).toContain('unknown argument(s): --bogus');
  });

  it('connects GlyphStudio MCP server over an injected transport and lists all 76 tools', async () => {
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'cli-test', version: '1.0.0' });

    const [cliRes] = await Promise.all([
      runCli([], { transport: serverTransport }),
      client.connect(clientTransport),
    ]);

    expect(cliRes.exitCode).toBe(0);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(76);

    await client.close();
    await cliRes.close?.();
  });

  it('detects direct CLI execution and bin shims accurately', () => {
    const meta = pathToFileURL(resolve('/repo/packages/mcp-sprite-server/dist/cli.js')).href;
    expect(isExecutedDirectly(undefined, meta)).toBe(false);
    expect(isExecutedDirectly(resolve('/repo/packages/mcp-sprite-server/dist/cli.js'), meta)).toBe(
      true,
    );
    expect(isExecutedDirectly('/usr/local/bin/glyphstudio-mcp', meta)).toBe(true);
    expect(isExecutedDirectly('C:\\bin\\glyphstudio-mcp', meta)).toBe(true);
    expect(isExecutedDirectly('/repo/node_modules/vitest/vitest.mjs', meta)).toBe(false);
  });
});
