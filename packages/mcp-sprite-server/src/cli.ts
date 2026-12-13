#!/usr/bin/env node

/**
 * CLI entry point — starts the GlyphStudio MCP server over stdio, or emits
 * Tool Compass (v2.6.0+) gateway / client manifests via `glyphstudio-mcp compass`.
 */

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { createGlyphStudioServer } from './server.js';
import { NAME, VERSION } from './version.js';
import { runCompassCliArgs } from './compass.js';

export interface ParsedCliArgs {
  action: 'serve' | 'compass' | 'version' | 'help' | 'error';
  message?: string;
  exitCode: number;
}

export const CLI_HELP_TEXT = `${NAME} v${VERSION}

Headless stdio MCP server exposing GlyphStudio's sprite & pixel-art engine
(76 tools, 6 resources, explicit 4-hint ToolAnnotations, native PNG ImageContent).

Usage:
  glyphstudio-mcp                    Start the MCP server over stdio (default)
  glyphstudio-mcp compass [options]  Emit Tool Compass (v2.6.0+) gateway or client JSON to stdout
  glyphstudio-mcp --version          Print server version and exit 0
  glyphstudio-mcp --help             Print this help text and exit 0

Tip: Collapsing 76 sprite tools (plus World Forge, Storyboard OS, Voice Soundboard,
Sensor Humor, AI Jam Sessions, Ollama Intern, Repo Knowledge, or Polyglot) behind
Tool Compass's 13 progressive gateway tools? Run "glyphstudio-mcp compass --help".
`;

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  if (argv[0] === 'compass') {
    return runCompassCliArgs(argv.slice(1));
  }
  if (argv.includes('--version') || argv.includes('-v')) {
    return {
      action: 'version',
      message: `${NAME} ${VERSION}\n`,
      exitCode: 0,
    };
  }
  if (argv.includes('--help') || argv.includes('-h')) {
    return {
      action: 'help',
      message: CLI_HELP_TEXT,
      exitCode: 0,
    };
  }
  const unknown = argv.filter((arg) => arg.length > 0);
  if (unknown.length > 0) {
    return {
      action: 'error',
      message: `[glyphstudio-mcp] unknown argument(s): ${unknown.join(', ')}\nRun "glyphstudio-mcp --help" for usage.\n`,
      exitCode: 2,
    };
  }
  return { action: 'serve', exitCode: 0 };
}

export async function runCli(
  argv: readonly string[] = process.argv.slice(2),
  options?: { transport?: Transport },
): Promise<{ exitCode: number; close?: () => Promise<void> }> {
  const parsed = parseCliArgs(argv);
  if (parsed.action === 'version' || parsed.action === 'help' || parsed.action === 'compass') {
    process.stdout.write(parsed.message ?? '');
    return { exitCode: parsed.exitCode };
  }
  if (parsed.action === 'error') {
    process.stderr.write(parsed.message ?? '');
    return { exitCode: parsed.exitCode };
  }

  const { server } = createGlyphStudioServer();
  const transport = options?.transport ?? new StdioServerTransport();
  await server.connect(transport);
  return {
    exitCode: 0,
    close: async () => {
      await server.close();
    },
  };
}

export function isExecutedDirectly(
  argv1: string | undefined = process.argv[1],
  metaUrl: string = import.meta.url,
): boolean {
  if (!argv1) return false;
  const thisFile = resolve(fileURLToPath(metaUrl));
  const invoked = resolve(argv1);
  if (invoked === thisFile) return true;
  return invoked.endsWith('/glyphstudio-mcp') || invoked.endsWith('\\glyphstudio-mcp');
}

/* v8 ignore start */
if (isExecutedDirectly()) {
  const argv = process.argv.slice(2);
  runCli(argv).then(
    ({ exitCode }) => {
      if (exitCode !== 0) {
        process.exit(exitCode);
      }
      if (parseCliArgs(argv).action !== 'serve') {
        process.exit(0);
      }
    },
    (err) => {
      console.error('GlyphStudio MCP server failed to start:', err);
      process.exit(1);
    },
  );
}
/* v8 ignore stop */
