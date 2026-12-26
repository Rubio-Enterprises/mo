# Agent context

## Commands

Run every project command through `just`, which runs it in this repository's dev image; the host carries no project toolchain.

In a fresh checkout: `just build-dev`, then `just setup`. `just --list` shows the recipes.

Single Go test: `just exec go test ./internal/server/ -run TestHandleReorderFiles`. Single frontend test: `just exec pnpm --dir internal/frontend test src/utils/buildTree.test.ts`.

## Agent skills

### Issue tracker

Issues and PRDs are tracked in GitHub Issues for `Rubio-Enterprises/mo`.

### Triage labels

Issue states and Gates follow the organization standard: [triage labels](https://github.com/Rubio-Enterprises/standards/blob/main/docs/agents/triage-labels.md).

### Domain docs

This repository uses a single-context domain documentation layout. See `docs/agents/domain.md`.

- **Architecture decisions**: an ADR records why a rule exists. Before changing a decision, check
  `docs/adr/` for an accepted ADR; reversing one needs a superseding ADR. Write one only if a
  person approved it: in the session, or in an approved plan or `spec:agent` issue that
  names the ADR. Otherwise the PR description is the record. Follow
  [the format](docs/adr/0001-record-architecture-decisions.md), which states the ADR test.

## What is mo

This is a fork that agents sync with upstream. A change of behaviour that upstream does not have needs a row in `FORK.md` in the same pull request, or a later sync may drop it.

This repository is a fork of `k1LoW/mo`. `mo` is a CLI tool that opens Markdown files in a browser with live-reload. It runs a Go HTTP server that embeds a React SPA as a single binary. The Go module is `github.com/k1LoW/mo`.

## Build & Run

The dev image pins Go, Node and pnpm in `image/mise.toml`. `just setup` installs frontend and e2e dependencies. The Dev Container attaches to the same service.

- `just exec make build` builds the frontend and Go binary. `just exec make generate` builds only the frontend; `just exec go build -o mo .` requires the generated `internal/static/dist/`.
- `just run -- testdata/basic.md` runs the server on port 16275.
- `just exec pnpm --dir internal/frontend run dev` starts the Vite dev server, which proxies `/_/` to localhost:6275. Set `MO_DISABLE_AUTH=1` on the backend for this cross-origin flow.
- On the host, `make screenshot` regenerates README screenshots and requires Google Chrome and the host project toolchain.
- `just test` runs Go and frontend tests, with JUnit in `reports/test/` and coverage in `reports/coverage/`. For individual coverage runs, use `just exec go test ./... -coverprofile=coverage.out -covermode=count -count=1` or `just exec pnpm --dir internal/frontend run test:coverage`.
- `just test-e2e` runs the Playwright suite with JUnit in `reports/test-e2e/`; headed mode requires a display.
- `just check` runs shared checks, frontend checks and gostyle. When `origin/upstream` exists, fork-aware checks scope to the fork's changes; an explicit `BASE_SHA` selects the base instead. `just fmt` applies frontend formatting.
- `just exec lefthook run pre-commit --all-files` runs all pre-commit hooks.
- `just exec make ci` runs the upstream compatibility target.
- See the `run-mo` skill for driving a server and screenshots.

### CLI Flags

- `--port` / `-p` — Server port (default: 6275)
- `--target` / `-t` — Tab group name (default: `"default"`)
- `--bind` / `-b` — Bind address (default: `localhost`). Non-loopback addresses expose mo to the network **without authentication** (confirmation prompt shown).
- `--open` — Always open browser
- `--no-open` — Never open browser
- `--watch` / `-w` — Treat the directories and globs in the arguments as patterns to watch
- `--unwatch` — Stop watching the directories or globs in the arguments
- `--recursive` / `-R` — Include subdirectories when an argument is a directory
- `--no-ignore` — Include files that Git ignores when a directory or glob is expanded
- `--close` — Close files instead of opening them
- `--status` — Show status of all running mo servers
- `--shutdown` — Shut down the running mo server
- `--restart` — Restart the running mo server
- `--clear` — Clear saved session (restarts server if running)
- `--foreground` — Run mo server in foreground (do not background)
- `--json` — Output structured data as JSON to stdout
- `--dangerously-allow-remote-access` — Accept every `Host` name and skip the confirmation for a non-loopback bind (trusted networks only)
- `--trusted-host` — One more `Host` name to accept, for a reverse proxy in front of mo (repeatable)

A file piped to standard input is uploaded to the server (`cmd/stdin.go`).

## Architecture

**Go backend + embedded React SPA**, single binary.

- `cmd/root.go` — CLI entry point (Cobra). Handles single-instance detection: if a server is already running on the port, adds files via HTTP API instead of starting a new server.
- `internal/server/server.go` — HTTP server, state management (mutex-guarded), SSE for live-reload, file watcher (fsnotify). All API routes use `/_/` prefix to avoid collision with SPA route paths (group names).
- `internal/static/static.go` — `go:generate` runs the frontend build, then `go:embed` embeds the output from `internal/static/dist/`.
- `internal/frontend/` — Vite + React 19 + TypeScript + Tailwind CSS v4 SPA. Build output goes to `internal/static/dist/` (configured in `vite.config.ts`).
- `internal/gitignore/` — Answers whether Git ignores a path, by reading the ignore files and the index itself. It never runs `git`. Directories and patterns skip ignored files; a file named on the command line always opens.
- `internal/backup/` — State persistence for open files/groups using atomic JSON writes to `$XDG_STATE_HOME/mo/backup/`. Enables session restoration across server restarts.
- `internal/logfile/` — Rotating JSON logging to `$XDG_STATE_HOME/mo/log/` (max 10MB, 3 backups, 7-day retention).
- `internal/xdg/` — XDG Base Directory helper. `StateHome()` returns `$XDG_STATE_HOME` or default `~/.local/state`.
- `version/version.go` — the fork's version string (`Version`), bumped by the release commit; the release workflow refuses to publish a tag that disagrees with it. `Revision` is injected via ldflags at build time. Upstream's tagpr does **not** run in this fork.

## Frontend

- Package manager: **pnpm** (version specified in `internal/frontend/package.json` `packageManager` field)
- Markdown rendering: `react-markdown` + `remark-gfm` + `rehype-raw` + `rehype-slug` (heading IDs) + `@shikijs/rehype` (syntax highlighting) + `mermaid` (diagram rendering)
- SPA routing via `window.location.pathname` (no router library)
- Key components: `App.tsx` (routing/state), `Sidebar.tsx` (file list with flat/tree view, resizable, drag-and-drop reorder), `TreeView.tsx` (tree view with collapsible directories), `FileViewer.tsx` (loads a file and frames its renderer), `renderers/` (one renderer for each kind of file, listed in `registry.ts`), `TocPanel.tsx` (table of contents, resizable), `GroupDropdown.tsx` (group switcher), `FileContextMenu.tsx` (shared kebab menu for file operations), `WidthToggle.tsx` (wide/narrow content width toggle)
- Custom hooks: `useSSE.ts` (SSE subscription with auto-reconnect), `useApi.ts` (typed API fetch wrappers), `useActiveHeading.ts` (scroll-based active heading tracking via IntersectionObserver), `useScrollRestoration.ts` (keeps the place across reloads), `useHashNavigation.ts` (goes to the heading in the URL), `useNavigationHistory.ts` (the back and forward buttons)
- Utilities: `buildTree.ts` (converts flat file list to hierarchical tree with common prefix removal and single-child directory collapsing)
- Theme: GitHub-style light/dark via CSS custom properties (`--color-gh-*`) in `internal/frontend/src/styles/app.css`, toggled by `data-theme` attribute on `<html>`. UI components use Tailwind classes like `bg-gh-bg-sidebar`, `text-gh-text-secondary`, etc.
- Toggle button pattern: `RawToggle.tsx` and `TocToggle.tsx` follow the same style (`bg-transparent border border-gh-border rounded-md p-1.5 text-gh-text-secondary`). Header buttons (`ViewModeToggle`, `ThemeToggle`, `WidthToggle`, sidebar toggle) use `text-gh-header-text` instead. New buttons should match the appropriate variant.

## Key Design Patterns

- **Single instance**: CLI probes `/_/api/status` on the target port via `probeServer()`. If already running, pushes files via `POST /_/api/groups/{group}/files` and exits.
- **File IDs**: Files get deterministic string IDs derived from the SHA-256 hash of the absolute path (first 8 hex characters). IDs are stable across server restarts, enabling deep linking. The frontend primarily references files by ID. Absolute paths are available via `FileEntry.path` for display (e.g., tooltip, tree view).
- **Tab groups**: Files are organized into named groups. Group name maps to the URL path (e.g., `/design`). Default group name is `"default"`.
- **Live-reload via SSE**: fsnotify watches files; `file-changed` events trigger frontend to re-fetch content by file ID.
- **Sidebar view modes**: Flat (default, with drag-and-drop reorder via dnd-kit) and tree (hierarchical directory view). View mode is persisted per-group in localStorage. Collapsed directory state is managed inside `TreeView` and also persisted per-group.
- **Resizable panels**: Both `Sidebar.tsx` (left) and `TocPanel.tsx` (right) use the same drag-to-resize pattern with localStorage persistence. Left sidebar uses `e.clientX`, right panel uses `window.innerWidth - e.clientX`.
- **Toolbar buttons in content area**: The toolbar column (ToC + Raw toggles) lives inside `FileViewer.tsx`, positioned with `shrink-0 flex flex-col gap-2 -mr-4 -mt-4` to align with the header.
- **State persistence**: Server state (files, groups, patterns) is backed up to `$XDG_STATE_HOME/mo/backup/mo-<port>.json` via `internal/backup`. On `--restart`, the server reloads this state to preserve the session. When starting a new server, backup is always restored and merged with CLI-specified files/patterns (restored entries first, CLI entries appended, duplicates skipped). The backup file is preserved across clean `--shutdown` and is only removed via the `--clear` path in the CLI.
- **Glob pattern watching**: `--watch` registers glob patterns that are expanded to matching files and monitored for new files via fsnotify directory watches. Patterns are stored with reference-counted directory watches (`watchedDirs map[string]int`). `--unwatch` removes patterns and decrements watch ref counts. Each pattern remembers whether it was added with `--no-ignore`, also in the saved session. Groups persist as long as they have files or patterns.
- **localStorage conventions**: All keys use `mo-` prefix (e.g., `mo-sidebar-width`, `mo-sidebar-viewmode`, `mo-sidebar-tree-collapsed`, `mo-theme`). Read patterns use `try/catch` around `JSON.parse` with fallback defaults.
- **API authentication**: On startup the server mints a random per-server token (`internal/token`), persists it `0600` to `$XDG_STATE_HOME/mo/token/mo-<port>.token`, and calls `state.SetAuth()`. The `withAuth` middleware (in `NewHandler`) requires the token on all `/_/` requests via the `X-Mo-Token` header (used by the CLI, which injects it through a `tokenRoundTripper` on its `http.Client`) or the `mo_token` cookie (a `SameSite=Strict; HttpOnly` cookie issued to the same-origin SPA on any non-`/_/` response). This blocks cross-site/CSRF abuse of the localhost API (a malicious page can't read the token file or send the SameSite cookie) **without** restricting which local files can be opened — that arbitrary-path capability is core to mo. `withAuth` also enforces a loopback `Host` allowlist (DNS-rebinding defense) for non-remote binds, which `--trusted-host` extends. Upstream's `WithLoopbackHostOnly` stays unused, because it would refuse a trusted proxy. Behind `withAuth`, upstream's `http.CrossOriginProtection` also refuses changes that another site asks for. The token file is removed on `--clear`. Auth is disabled when no token is set (tests use `NewHandler` without `SetAuth`); `MO_DISABLE_AUTH=1` disables it at runtime for the cross-origin `pnpm run dev` proxy workflow (never set it otherwise).

## API Conventions

All internal endpoints use `/_/api/` prefix and SSE uses `/_/events`. The `/_/` prefix avoids collisions with user-facing group name routes. All `/_/` requests require authentication (see **API authentication** under Key Design Patterns).

Key endpoints:

- `GET /_/api/groups` — List all groups with files
- `POST /_/api/groups/{group}/files` — Add file
- `POST /_/api/groups/{group}/files/upload` — Add content without a file on disk
- `DELETE /_/api/groups/{group}/files/{id}` — Remove file
- `GET /_/api/groups/{group}/files/{id}/content` — File content (text)
- `GET /_/api/groups/{group}/files/{id}/raw` — The file itself; `/raw/{path}` serves a file next to it
- `/_/api/groups/{group}/files/{id}/checkboxes` — Read, set and clear ticks
- `PUT /_/api/groups/{group}/files/{id}/group` — Move file to another group
- `PUT /_/api/groups/{group}/reorder` — Reorder files in a group
- `POST /_/api/groups/{group}/files/open` — Open relative file link
- `GET /_/api/search` — Search the contents of open files
- `POST /_/api/patterns` — Add glob watch pattern
- `DELETE /_/api/patterns` — Remove glob watch pattern
- `GET /_/api/status` — Server status (version, pid, groups with patterns)
- `GET /_/events` — SSE (event types: `update`, `file-changed`, `checkbox-changed`, `restart`)

## Linting

Go linters (`.golangci.yml`): errorlint, godot, gosec, misspell (US locale), revive, funcorder, modernize. Type assertions must be checked (`check-type-assertions: true`). Comments preset exclusions are applied.

gostyle (`.gostyle.yml`): mixedcaps and funcfmt analyzers are disabled. errorstrings analysis excludes tests.

Frontend: Oxlint via `pnpm run lint` in `internal/frontend/`. Formatting via `pnpm run fmt` (check with `pnpm run fmt:check`).

## CI/CD

- **Lint**: the central Standards Check owns golangci-lint, gostyle, Oxlint and Oxfmt.
  Run the same Checks with `just check`.
- **Tests**: the central Test Gate runs Linux concerns and the declared macOS test leg.
  macOS executes `TestWatchedFile_RetainedAfterAtomicSaveRewrite` and
  `TestPathAliasRegisterAndUnregister`; cross-compilation does not replace them.
- **Coverage**: `.github/workflows/coverage.yml` reads the Test Gate's numeric summary
  and posts total coverage, the main diff, test/code ratio and Lifecycle timing.
  It stores the main baseline without rerunning tests. The per-file table is intentionally
  omitted. For reporting failures and the trust boundary, read `.github/scripts/README.md`.
- **Release**: tags matching `v*-strubio.*` trigger `.github/workflows/release.yml`. The `go generate` step (frontend build) runs before cross-platform Go builds; binaries are uploaded as a GitHub release and the `mo` formula in `Rubio-Enterprises/homebrew-tap` is rewritten in the same job. There is no tagpr and no goreleaser in this fork.
- **License check**: `bin/test.sh` runs `bin/check-licenses.sh` (Trivy's license scanner and the policy) on Linux and records it as the `licenses` JUnit case, so the required Test Gate fails a pull request that breaks the policy. `just check-licenses` runs it alone.
- Central checks use locked image tools and locked macOS provisioning. Frontend asset
  generation belongs to the package concern, not test setup.

### Release Tags

This fork tags releases **`v<X.Y.Z>-strubio.<N>`** (e.g. `v1.6.7-strubio.1`), where:

- `X.Y.Z` mirrors the **upstream `k1LoW/mo` version this fork carries** — read it off the top of `CHANGELOG.md`.
- `N` counts fork rebuilds against that same upstream version, starting at `1`.

So `v1.6.7-strubio.2` means "the second fork build of upstream 1.6.7". `mo --version` prints the whole string, which is the point: the old scheme's `0.27.0` was a fork-private counter that told you nothing about which upstream mo you were running.

The tag is a valid semver prerelease, so it needs no prefix-strip configuration anywhere; the Homebrew formula version is just the tag minus its leading `v` (`1.6.7-strubio.1`).

To release:

1. Set `Version` in `version/version.go` to the tag without its leading `v` (e.g. `1.6.7-strubio.1`)
2. Commit and push
3. Tag and push: `git tag v<X.Y.Z>-strubio.<N> && git push origin v<X.Y.Z>-strubio.<N>`

The workflow's `verify` job fails the release if step 1 was skipped, before any build runs or the tap is touched.

The workflow runs four jobs — `verify` → `build` (4-arch matrix) → `release` → `bump-tap`. The split is deliberate: `bump-tap` writes to another repository (`Rubio-Enterprises/homebrew-tap`) and can therefore fail for reasons that have nothing to do with this build, so it must be recoverable without burning a version number.

**If the tap bump fails but the release published**, re-drive just the bump — do not cut a new tag:

```bash
gh workflow run release.yml -f tag=v<X.Y.Z>-strubio.<N>
```

On `workflow_dispatch`, `verify`/`build`/`release` are skipped and `bump-tap` recomputes the four checksums from the **published release assets**, so it is correct standalone for any released tag. `release` is also idempotent (`gh release view` → `upload --clobber`, else `create`), so re-running that job is safe too. `bump-tap` runs in the `ci-release` environment, which accepts only the fork's release tags and `main`, so dispatch from `main`.

This path exists because it was needed: `v1.6.7-strubio.1`'s tap write lost a 71-second race with the rulesets apply that granted the `rubio-tap-push` App its bypass (`.github-private#192`), and the original single-job design left no way to retry — `gh release create` aborted on the release it had already published.

Two constraints worth not rediscovering the hard way:

- **The trigger glob must stay `v*-strubio.*`.** Origin already carries 44 upstream tags (`v0.1.0` … `v0.20.1`), and the local clone holds more up to `v1.6.7`; a bare `v*` glob would fire a full matrix build and a garbage tap write for every one of them.
- **Upstream syncs need review.** A newly arriving upstream `tagpr.yml` is not protected by the default-branch-wins resolver.

Tags from the retired `strubio-v*` scheme (`strubio-v0.1.0` … `strubio-v0.27.0`) stay on origin as tombstones — no history rewrite. Homebrew upgrades cleanly across the cutover because `1.6.7-strubio.1` outranks `0.27.0` on the first version token.
