# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [1.1.0] - 2026-12-13

### Added
- **Tool Compass (`v2.6.0+`) Progressive Discovery (`@glyphstudio/mcp-sprite-server`):** Added pure in-memory `compass.ts` builders (`buildGlyphStudioCompassConfig`, `buildGlyphStudioCompassClientConfig`, `runCompassCliArgs`) and the `glyphstudio-mcp compass` CLI subcommand (`--version`, `--help`) for routing GlyphStudio's 76 sprite tools behind `@mcptoolshop/tool-compass` (13 gateway tools with 2-hop schema inlining and native MCP `ImageContent` PNG passthrough).
- **Multi-server studio presets & client snippets:** Added `pixel-worlds` (default: `glyph`, `world`, `storyboard`, `voice`, `humor`, `intern`), `solo` (`glyph`), and `full-studio` (all 9 creative studio MCP servers) presets, `--servers <csv>` subset filtering, `ollama` / Intel AI Boost `npu` (`127.0.0.1:11491`) / `openai-compatible` / `hash` embedder modes, and `claude` / `antigravity` / `cursor` / `vscode` client configuration generators across `npx`, `uvx`, `python`, and `docker` runners.

### Fixed
- **Standalone Node ESM MCP bundle:** Added `packages/mcp-sprite-server/scripts/bundle.mjs` to bundle workspace dependencies (`@glyphstudio/domain`, `@glyphstudio/api-contract`, `@glyphstudio/state`) into `packages/mcp-sprite-server/dist/`, allowing `node packages/mcp-sprite-server/dist/cli.js` to run natively under Node.js ESM without `tsx`.

### Security
- Overrode transitive `css-what` to `^8.1.0` in `site/package-lock.json` (`GHSA-2xp8-p559-r942`, `GHSA-4x64-245j-54h4`, `GHSA-9j36-46c5-8qff`), restoring 0 OSV advisories across all workspace lockfiles.

### Changed
- Bumped all workspace packages, desktop app, and Tauri manifests in lockstep to `1.1.0` and refreshed `atlas/`.

## [1.0.4] - 2026-12-07

### Security
- Upgraded Rust backend dependencies (`tauri` 2.13, `zip` 9.9, `reqwest` 0.13, `tokio` 1.54, `serde_json` 1.0.157+, `serde_with` 3.25, `glib` 0.22, `urlpattern` 0.6) and replaced direct `chrono` usage with pure-`std` RFC 3339 UTC formatting (`src/time.rs`), clearing all 30 RustSec vulnerabilities and 15 transitive advisories in `apps/desktop/src-tauri/Cargo.lock` (documented inactive weak-optional `chrono` lockfile entry in `apps/desktop/src-tauri/osv-scanner.toml`).
- Hardened GitHub Actions workflows (`ci.yml`, `dogfood.yml`, `pages.yml`) with top-level `permissions: {}` and explicit minimal job-level permissions, keeping all workflow actions 40-char SHA-pinned.
- Added security-updates-only `.github/dependabot.yml` (`open-pull-requests-limit: 0`) across `github-actions`, `cargo`, and `npm` (`/` and `/site`).
- Added standalone Rust `cargo-fuzz` harness (`fuzz/`) covering project IO, scene IO, and pixel buffer operations, backed by deterministic corpus tests in `apps/desktop/src-tauri/tests/fuzz_corpus.rs` and CI OSV/Rust checks.

### Changed
- Added OpenSSF Scorecard badge to `README.md`.
- Bumped all workspace packages, desktop app, and Tauri manifests in lockstep to `1.0.4` and refreshed `atlas/`.

## [1.0.3] - 2026-12-01

- fix(desktop): fix tsc errors, desktop tests, benchmark dirtying, and wire CI (#14) (#16)
- fix(deps): resolve 32 pnpm audit advisories incl. critical cross-spawn (#17)

## [1.0.2] - 2026-11-07

### Security
- Updated `devalue` in the documentation site to 5.9.3 or later, which fixes two published advisories (GHSA-j22f-vq7h-c4qm, GHSA-mcm9-63f2-9j32).
- Updated the MCP sprite server to the current MCP SDK (1.32.2) and Zod 4, which clears every known advisory in its dependencies, including a critical one in a web-server library it pulls in.
- Updated the documentation site's build tools to clear its known advisories.

### Changed
- The documentation site now builds on Astro 7.
- Added a beginner section to the handbook and refreshed the README and handbook pages.
- Checks now run on every pull request, and coverage and test results are reported to Codecov.
- Added the Atlas repository map, checked in CI.
- All version numbers (packages, desktop app, Tauri config) now agree at 1.0.2.

### Fixed
- Removed a personal home-directory path from a project brief and a test fixture.
- The MCP server's tool list advertises the same input schemas as 1.0.1 after the SDK and Zod update (every tool input again says `additionalProperties: false`), pinned by a snapshot test against 1.0.1's real output.
- `@glyphstudio/mcp-sprite-server` pins `@modelcontextprotocol/sdk` to exactly 1.32.2: the schema-contract shim reads an SDK internal, so a later SDK must come in through a tested release, not a caret range.

## [1.0.1] - 2026-03-25

### Fixed
- MCP sprite server no longer uses hardcoded version — reads dynamically from package.json

### Added
- `version.ts` module for MCP sprite server with dynamic version/name exports
- 3 new version tests for MCP sprite server

## [1.0.0] - 2026-03-16

### Added

- **Canvas Editor (Rust backend):** deterministic pixel canvas with layers, stroke-based drawing, undo/redo, rectangular selection, clipboard, transforms, multi-frame timeline, onion skin, playback, motion assistance, anchors, secondary motion, motion presets, clips, sprite sheet export, asset catalog, project save/load, autosave, crash recovery
- **Scene Compositor:** scene composition with asset instances, z-ordering, camera system with keyframe animation, character build system, scene undo/redo, persisted provenance, scene comparison and restore workflows
- **Sprite Editor (frontend-only):** pixel editor with pencil, eraser, fill, eyedropper tools, multi-layer editing with alpha compositing, frame management with onion skin and playback, rectangular selection with clipboard, sprite sheet import/export, palette panel, animation preview with per-frame duration editing
- **Sprite Persistence:** native .glyph file format with save/load/save-as via Tauri file dialogs (Ctrl+S/Ctrl+Shift+S/Ctrl+O)
- **Animation Export:** animated GIF export with authored timing, sprite sheet + JSON metadata export, PNG frame export
- **Desktop Shell:** Tauri v2 native window with 166 Rust commands
- **Documentation:** handbook with getting started, architecture, workspace, and API reference guides
- **Tests:** 2,658 tests across desktop app and state packages
