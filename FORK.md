# mo: our copy of k1LoW/mo

Upstream is [k1LoW/mo](https://github.com/k1LoW/mo), a command that opens Markdown files in the browser and reloads them when they change.
We use this copy as our Markdown viewer on macOS. It is installed from [our Homebrew tap](https://github.com/Rubio-Enterprises/homebrew-tap).

Mode: merge. Upstream branch: `main`.

## What differs on purpose

| Change | Where | Why | How to check |
| --- | --- | --- | --- |
| Checkboxes in a document can be ticked in the browser. The file itself never changes. The server keeps the ticks, shares them with every open browser and saves them with the session | `internal/server/checkbox.go` (`ExtractCheckboxes`), `server.go` (`checkboxOverrides`, `RestoreCheckboxOverrides`, `notifyFileChangedByPath`, the `/checkboxes` routes), `cmd/root.go` (`loadRestoreData`), `useCheckboxState.ts`, `rehypeCheckboxIndices.ts`, `CheckboxActionsButton.tsx`, `MarkdownRenderer.tsx` (`li`, `input`), `app.css` (`li.task-list-item:hover`) | All browsers show the same ticks, and they survive a restart ([design](https://github.com/Rubio-Enterprises/mo/blob/main/docs/superpowers/specs/2026-04-09-server-side-checkbox-state-design.md)). The server alone names the boxes, because two parsers disagreed and ticks got lost ([design](https://github.com/Rubio-Enterprises/mo/blob/main/docs/superpowers/specs/2026-04-10-checkbox-keys-single-source-of-truth-design.md)) | `checkbox_test.go`, `useCheckboxState.test.ts`, `rehypeCheckboxIndices.test.ts`, and "a tick shows in every browser, survives a restart and leaves the file alone" in `e2e/tests/fork.spec.ts` |
| PDF files, images and unknown binary files open too, where upstream refuses them. Each kind of file has its own renderer. Search skips these files | `internal/server/filetype.go` (`DetectFileType`), `server.go` (`AddFile`, `handleFileServe`, `handleFileContent`, `readSearchableContent`, `worker-src` in `withCSP`), `internal/frontend/src/renderers/`, `FileViewer.tsx`, `vite.config.ts` (`pdfjsWorkerPlugin`) | To show more than Markdown, starting with PDF ([design](https://github.com/Rubio-Enterprises/mo/blob/main/docs/superpowers/specs/2026-03-28-file-type-registry-pdf-support-design.md)) | `filetype_test.go`, `src/renderers/*.test.tsx`, "renders a PDF file through the pdf.js worker" in `browser.spec.ts`, "an image opened as a file still shows" in `served-files.spec.ts` |
| Back and forward buttons that return to the same place in the earlier file | `useNavigationHistory.ts`, `NavigationButtons.tsx`, `App.tsx` (`navigateToFile`, `handleBack`, `handleForward`, `wrappedOnContentRendered`) | To go back after following a link between files ([`006ee26`](https://github.com/Rubio-Enterprises/mo/commit/006ee2675c259c029fbd10627c31496795526eba)) | `useNavigationHistory.test.ts`, `NavigationButtons.test.tsx`, "back and forward return to the same place" in `fork.spec.ts` |
| A link to a heading in another file opens at that heading | `resolve.ts` (`resolveLink`), `groups.ts` (`buildRelativeOpenUrl`, `parseRelativeOpenFromSearch`), `MarkdownRenderer.tsx` (`handleLinkClick`), `App.tsx` (`navigateToFile`) | It opened at the top of the file ([`6e2234f`](https://github.com/Rubio-Enterprises/mo/commit/6e2234f5d673afe9c05f19d6590d1fdc09c6cbe5)) | `resolve.test.ts`, `groups.test.ts` |
| Every request needs a secret made at start. The command line reads it from a file, the page gets it as a cookie. A link or image that points outside the document's folder is refused | `internal/token/`, `server.go` (`withAuth`, and `resolveWithinBase` in `handleFileRaw` and `handleOpenFile`), `cmd/root.go` (`tokenRoundTripper`, `startServer`, `--clear` in `run`), `scripts/screenshots.mjs` (`apiHeaders`) | No other web page in the browser can use the local server ([#69 fix: resolve golangci-lint findings in internal/server](https://github.com/Rubio-Enterprises/mo/pull/69)) | `auth_test.go`, `internal/token/token_test.go`, `TestResolveWithinBase`, `TestHandleFileRaw_RejectsTraversal`, `TestHandleOpenFile_RejectsTraversal`, "a request needs the secret, and a name that is known" in `fork.spec.ts` |
| A file opened by its own address runs no scripts | `server.go` (`handleFileServe`) | The same rule as upstream's for files next to a document ([`4a13144`](https://github.com/k1LoW/mo/commit/4a13144fb63b2c81a4c5c8292431a218e0b97cf6)). Only we have this address | `TestHandleFileServe_SandboxesServedFiles`, `served-files.spec.ts` |
| `--trusted-host` lets a named reverse proxy through, and no one else | `cmd/root.go` (`allowedHostsForAddr`, `validateTrustedHosts`, `spawnNewProcess`) | The only other way was to turn the check off completely ([#159 feat(server): add --trusted-host to accept a reverse proxy Host header](https://github.com/Rubio-Enterprises/mo/pull/159)) | `TestAllowedHostsForAddr`, `TestValidateTrustedHosts`, `TestAuth_HostAllowlist`. On the started server: "--trusted-host lets the named proxy through, and no one else" and "a page opened under a trusted name works in full" in `fork.spec.ts` |
| Starting two servers at once is safe. The port is taken only after everything is loaded, and a start that fails leaves no process behind | `cmd/root.go` (`startServer`, `startBackground`, `stopSpawnedProcess`, `waitForReady`) | A losing start could replace the winner's secret, or go on serving later ([`4c7a016`](https://github.com/Rubio-Enterprises/mo/commit/4c7a0161fcb1061d28a770dfc8404be2a5e6299f), comments in the code) | `TestWaitForReady_ChildExitedWaitsForWinner`, `TestStopSpawnedProcess`, "two starts at once leave one server, with the files of both" in `fork.spec.ts` |
| Adding a file to a running server reports a failure, and says when that server is too old | `cmd/root.go` (`postFiles`, `postPatterns`, `addToRunningServer`, `groupedFileEndpointError`), `cmd/stdin.go` (`postUploadedFile`) | Failures only reached the log file ([`4c7a016`](https://github.com/Rubio-Enterprises/mo/commit/4c7a0161fcb1061d28a770dfc8404be2a5e6299f)) | `TestRun_ExistingServerAddFailures`, `TestAddToRunningServer_PartialFailure`, `TestPostFiles`, `TestPostPatterns` |
| `mo --status` also finds a server that runs with `--foreground` | `cmd/root.go` (`run`, the condition around `logfile.Setup`) | `--status` finds servers by their log files, and a foreground server wrote none ([`05d1099`](https://github.com/Rubio-Enterprises/mo/commit/05d1099c4d8c9c850edcbf78ecff61aaafa434d9)) | "--status prints the running server's address and pid" in `cli.spec.ts` |
| Our own releases, as `v<upstream version>-strubio.<N>`, to our own Homebrew tap | `.github/workflows/release.yml`, `version/version.go`, `AGENTS.md` ("Release Tags") | The version says which upstream it carries ([#222 chore(release)!: adopt v<upstream>-strubio.<N> tags](https://github.com/Rubio-Enterprises/mo/pull/222)). The tap step can run again by itself ([#227 fix(release): make the tap bump independently re-runnable](https://github.com/Rubio-Enterprises/mo/pull/227)) | `TestVersionAndReleaseTrigger` |
| The page keeps its place when a file is saved | `FileViewer.tsx` (`contentKey`, `loading`), `MarkdownRenderer.tsx` (`previousRenderedRef`) | Showing "loading" at each reload sent the reader back to the top ([`4ecf51f`](https://github.com/Rubio-Enterprises/mo/commit/4ecf51ff989a38ac782e41bb349aad24a64d7497)) | "the page keeps its place when the file is saved" in `fork.spec.ts` |
| Tests of the whole program: command line, server and browser | `e2e/`, `Makefile` (`e2e`) | To cover the flows that unit tests miss ([#14 Add comprehensive test coverage for CLI, frontend, and E2E](https://github.com/Rubio-Enterprises/mo/pull/14)) | `just test-e2e` |
| Our tooling | `bin/`, `image/`, `Dockerfile`, `compose.yaml`, `justfile`, `lefthook*.yml`, `renovate.json`, `.octocov-summary.yml`, `internal/frontend/src/test-setup.ts` (stand-ins that our Node and our tests need), `AGENTS.md` with `CLAUDE.md` as a link to it. In `README.md`: our tap, `--trusted-host`, and how to build here | Organization standards ([#415 chore(standards): adopt the 5.5.0 repository shape](https://github.com/Rubio-Enterprises/mo/pull/415)) | `just check` |

## Upstream files we removed

| Files | Why |
| --- | --- |
| `.github/workflows/ci.yml`, `trivy.yml`, `.octocov.yml` | Our own checks replace them ([#414 ci: remove duplicate test execution](https://github.com/Rubio-Enterprises/mo/pull/414)). `bin/check-licenses.sh` does the licence check ([#478 ci(test): run the licence scan in the test gate](https://github.com/Rubio-Enterprises/mo/pull/478)) |
| `.github/workflows/tagpr.yml` | Upstream's release robot. We tag by hand ([#222 chore(release)!: adopt v<upstream>-strubio.<N> tags](https://github.com/Rubio-Enterprises/mo/pull/222)) |
| `internal/frontend/src/components/MarkdownViewer.tsx` | Split into `FileViewer.tsx` and `renderers/` ([design](https://github.com/Rubio-Enterprises/mo/blob/main/docs/superpowers/specs/2026-03-28-file-type-registry-pdf-support-design.md)). Its test stays, and tests `FileViewer` |
| `.github/dependabot.yml` | Renovate updates our dependencies ([#221 chore: let renovate own dependency automation](https://github.com/Rubio-Enterprises/mo/pull/221)) |

## Versions we hold

| What | Held at | Why, and until when |
| --- | --- | --- |
| `github.com/yuin/goldmark` | 1.x | Version 2 names some checkboxes differently, so saved ticks would be lost. Until version 1 gets no more fixes, or a change carries the names over ([#468 chore(renovate): hold goldmark v2](https://github.com/Rubio-Enterprises/mo/pull/468)) |

## What a merge reaches

- **Nothing by itself.** Someone sets `Version`, tags `v<X.Y.Z>-strubio.<N>`, and the workflow publishes it to the tap. Each computer takes it with its next `brew upgrade`.
- The program only reads documents. It saves the list of open files and the ticks in `$XDG_STATE_HOME/mo/`.

## After merging upstream

- Upstream's `MarkdownViewer.tsx` is `renderers/MarkdownRenderer.tsx` here. The part around it (loading, label, buttons) is `components/FileViewer.tsx`. Check that upstream's changes landed there, and that the old file did not come back.
- Every new way to call the server must go through `newTokenTransport`. A plain `http.Client` gets "unauthorized".
- When `RestoreData` changes, keep `CheckboxOverrides` in it, and pass it through `loadRestoreData`, `startServer` and `startBackground`.
- Set `Version` to the new upstream version with `-strubio.1`.
- Do not call `WithLoopbackHostOnly`. Upstream's host check knows no `--trusted-host`, and it would refuse the proxy. Ours covers what it does.
- Take upstream's `package.json`, `go.mod` and locks, add the packages that only we use (`renovate.json` names them), then make the locks new.
