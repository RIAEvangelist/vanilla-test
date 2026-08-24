# Changelog

All notable changes to this project are documented here.

## Unreleased

### Added

- The browser contract now states plainly: vanilla-test works with bundlers and without a bundler. Its no-bundler half is proven by running the same bare-package Given/When/Then inventory in Node and real Chrome, while a packed-consumer gate poisons conflicting root dependencies and verifies the declared exact nested copies execute.
- Import-map `scopes` support in the Chrome coverage harness, explicit browser entry metadata, complete normal/nested no-bundler maps, and static deployment assertions that keep package and dependency mappings present.
- Release CI now builds each language artifact once, runs one shared Given/When/Then lifecycle against the exact `.tgz`, `.crate`, and `.nupkg` bytes, verifies the C# tool, and publishes a checked `SHA256SUMS` manifest. C# distribution is described accurately as GitHub-release-only until its package IDs exist on NuGet.org.
- One equivalent Given/When/Then Behavioral scenario implemented in JavaScript, Rust, and C#, with each language's implementation reused unchanged by its native and browser test lanes.
- An aligned one-million-case C# benchmark that executes one shared managed workload natively and in a dedicated .NET browser WebAssembly AppBundle.
- `dotnet vanilla-test --browser --bench`, which publishes a benchmark executable with a managed browser export, standalone runner, Node runner, and complete `_framework/` tree.
- A live C# browser benchmark with raw samples, median throughput, one warmup, five managed measurements, and real-Chrome CI verification.
- Explicit native `cargo test` and `dotnet test` commands in the Rust and C# CLI documentation before their browser-builder paths.
- An aligned one-million-case Rust benchmark that mirrors the JavaScript logical workload across 1,000 fresh suites and executes one shared Rust pipeline natively and as zero-import browser WebAssembly.
- `cargo vanilla-test --browser --bench lifecycle`, which emits the existing Rust test harness and benchmark WASM from one Cargo invocation without a wrapper crate or added dependency.
- A live Rust browser-WASM benchmark with raw samples, median throughput, one warmup, five repeat calls on one initialized instance, and real-Chrome CI verification.

### Changed

- JavaScript runtime dependencies are pinned to exact versions and remain bare package imports; native browser scopes now preserve the same package boundary as Node and bundlers without a build or transpilation step.
- JavaScript, Rust, and C# native/browser benchmark rows now share one initialized-runtime timing contract: one discarded warmup, five fresh timed lifecycle pipelines, and identical inclusions/exclusions. A single recorder publishes all six lanes from one machine and source commit.
- The Rust browser benchmark now reuses one compiled and instantiated module through a repeat-call-safe workload export instead of creating a fresh instance for every sample.
- Rust lifecycle coverage now explicitly verifies repeated same-direction decisions and cached nonempty reports; the Behavioral scenario raises the shared native/browser inventory to seven functions.
- Rust browser documentation now distinguishes Rust assertions from passive host-adapter checks and states the zero-import JavaScript/DOM boundary precisely.

## [2.1.3] - 2026-08-22

Package snapshot: JavaScript/npm `2.1.3`; Rust/crates.io `2.1.0`; C#/NuGet library and tool `2.1.0`.

### Added

- A dependency-free, unsafe-free core Rust library with the same single-active-test lifecycle, first-decision behavior, unique descriptions, automatic undecided failure, immutable results, and cached reporting as the JavaScript core.
- Focused Rust lifecycle, result, error, Unicode, thread-safety, documentation, formatting, and package verification.
- A zero-dependency Rust browser lane that compiles the same six unit tests into a zero-import `wasm32-unknown-unknown` harness, executes it in real Chrome, and deploys the verified artifact to GitHub Pages.
- A dependency-free `cargo vanilla-test --browser` subcommand that turns a consumer package's existing library tests into a deployable static WebAssembly test directory.
- A visible Rust browser example and generated runner that show the canonical target and report each site, delivery, instantiation, export, and aggregate harness check both on-page and in DevTools.
- A custom-page path and declarative text checks for testing a browser site and the Rust harness in the same generated run.
- A dependency-free optimized Rust lifecycle benchmark with raw samples, a recorded protocol, and machine provenance.
- A numeric-tag release workflow that validates the shared version line and attaches the exact published npm and crates.io artifacts before creating the GitHub release.
- Built-in Rust/LLVM source coverage for the native unit-test run, publishing region, executable-line, function, LCOV, JSON, and detailed HTML evidence without a coverage crate or Cargo plugin.
- A dependency-free C# `net8.0` library with the same sequential lifecycle, exact unique descriptions, first-decision behavior, automatic undecided failure, immutable results, typed lifecycle errors, and cached reporting.
- A companion `vanilla-test.tool` .NET tool that publishes an existing MSTest project as a complete `browser-wasm` AppBundle and executes its public parameterless test methods through a focused reflection host.
- Native C# lifecycle and tool tests, 100% line and branch coverage gates, clean NuGet library/tool smoke checks, and a real-Chrome run of the generated .NET AppBundle.
- A visible C# browser example plus custom-page checks that report the reused MSTest inventory, AppBundle target, site assertions, and captured .NET console output on-page.
- A dependency-free optimized C# lifecycle benchmark harness with the same warmup, five-sample, timed-lifecycle, and post-timer report-validation shape as the native Rust lane.

### Documentation

- Defined multi-language versioning: major and minor versions stay aligned, language-specific patches may differ, and every GitHub release includes the current artifact and exact version for every supported language.
- Split the project overview and three language READMEs by ownership; added persistent JavaScript/Rust/C# documentation selectors and dedicated language landing pages.
- Added npm, crates.io, and NuGet install/download badges, a six-runtime support matrix, per-language benchmark evidence, and native/browser test data to the project README.
- Added dedicated Rust Guide, Examples, API, and Coverage pages paired with the existing JavaScript pages; JavaScript remains the default documentation lane.
- Added one shared dependency-free JavaScript/Rust/C# selector to the mixed Overview, CLI, Testing, and Benchmark pages, with JavaScript visible by default and deep-linked language sections activated automatically.
- Split JavaScript V8, Rust LLVM, and C# .NET coverage evidence while keeping both browser WebAssembly paths as separate pass/fail compatibility gates.
- Added a C# README and dedicated landing, Guide, Examples, API, Coverage, and live browser pages; expanded shared language selectors, navigation, CLI, Testing, and Benchmark documentation to three languages.
- Documented that .NET browser WebAssembly ships as a coordinated multi-file AppBundle rather than a single standalone WASM file, and kept native .NET coverage separate from browser compatibility evidence.

## [2.1.2] - 2026-08-21

### Added

- A reproducible fresh-process core lifecycle scaling benchmark against the exact `2.1.1` implementation, with raw samples, source hashes, machine provenance, and immutable result archives.
- Deterministic accessible SVG charts for core scaling and the one-million-case native pipelines, published in the README and GitHub Pages with raw-data fallbacks.
- “Less machinery between code and truth” documentation explaining the control-surface benefits of standards-based JavaScript testing.

### Changed

- Updated `strong-type` from `2.0.0` to `2.0.1`, retaining bound `test.compare` and `test.throw` access while exposing the expanded isomorphic validator surface.
- Result artifacts now validate once and normalize each passed and failed list in one traversal, without the prior `filter().map()` intermediate arrays.
- Completion delivery is listener-aware: runners that never register a completion listener queue no completion microtask, while a first completion subscription before or after `report()` schedules the single asynchronous dispatch.

### Performance

- Replaced growing passed/failed history scans with per-active-test decision state. First-decision-wins, strict repeated-decision errors, and automatic undecided failure remain unchanged while lifecycle bookkeeping becomes constant-time per case.
- Final reports reuse and freeze the private result arrays directly and release the no-longer-needed description index after sealing.

## [2.1.1] - 2026-08-16

### Changed

- Updated the runtime dependency to `strong-type` v2 and retained bound helper access through `test.compare` and `test.throw`.
- Documented strong-type v2's exact-identity comparison behavior.

### Added

- A complete Examples page with runnable browser, Node, async, failure, type-check, CLI, and npm patterns.
- An editable browser Playground with a fresh opaque-origin sandbox, mirrored console output, run watchdog, and reset controls.
- A real-Chrome Playground smoke covering the default run, reset, timeout recovery, route base, and 320px reflow.
- Project badge explanations and direct links to package, test, workflow, and runtime-specific coverage evidence.

### Changed

- Expanded the API page into an engineer-focused reference for state transitions, method contracts, results, events, errors, all type helpers, and host adapters.
- Made Guide, Examples, API, Playground, CLI, Testing, and Coverage distinct destinations in the shared navigation.
- Added visible console, DevTools, and terminal reminders beside runnable examples and commands.

### Security

- Playground code runs without same-origin access to the documentation page, storage, or cookies; parent/child messages validate their source and origin.
- The workspace server permits blob modules only for local documentation while the coverage server retains its stricter script policy.

## [2.1.0] - 2026-08-14

### Added

- Normalized, ANSI-free `test-results.json` artifacts for Node and Chrome coverage runs.
- Generated quality status data and Shields endpoints sourced from the tested runtime artifacts.
- Engineer-focused Overview, Guide, API, Testing, Coverage, and CLI documentation pages.
- Target-specific configuration so Node-only projects may omit `chrome` and Chrome-only projects may omit `node`.
- Project-owned native V8 range analysis and standalone HTML, LCOV, and JSON coverage reports.
- Direct Chrome DevTools Protocol launching, collection, console forwarding, and screenshots.
- Complete README references for the public API, CLI, npm scripts, configuration, and Chrome executable selection.
- An explicit, validated `VANILLA_TEST_CHROME_NO_SANDBOX=1` escape hatch for constrained Linux CI runners.

### Changed

- Coverage reports are built in a staging directory and published only after a valid run completes.
- Existing reports require a vanilla-test ownership marker before replacement; failed runs preserve the previous known-good report.
- GitHub Pages now deploys a curated documentation artifact rather than archiving the repository workspace.
- The npm package uses an explicit runtime/documentation allowlist and excludes site, test, and report assets.
- GitHub Actions dependencies are pinned to immutable release commits.
- Chrome verification screenshots now include a visible console panel.
- Package author is now `Roshi _ _`.

### Security

- The loopback coverage and workspace servers require the exact bound `Host`, preventing DNS-rebinding reads of project files.
- Both local servers deny dotfiles, common credential files, and private-key formats, and enforce real-path containment across links.
- Local responses now include CSP, CORP, no-referrer, no-sniff, frame-denial, and no-store headers.
- Chrome coverage blocks browser requests outside the bound coverage origin.

### Removed

- The `c8`, `playwright-core`, and `monocart-coverage-reports` dependencies, including the former Istanbul-branded report output.

## [2.0.0] - 2026-08-12

### Added

- Web-standard completion through `EventTarget`, `CustomEvent`, `onComplete()`, and the exported `VANILLA_TEST_COMPLETE_EVENT` name.
- Frozen report snapshots with `passed`, `failed`, `total`, `failureCount`, `ok`, and the rendered report.
- `vanilla-test coverage [all|node|chrome]` with configuration, Chrome-path, headed, and timeout options.
- Native V8 coverage for Node through c8 and for real Google Chrome through Playwright and Monocart.
- Independent per-file shared-core coverage thresholds and Node/Chrome HTML, LCOV, and JSON reports.
- Node 22.12 and Node 24 GitHub Actions coverage, package smoke testing, report artifacts, screenshots, and coverage badges.

### Changed

- Raised the minimum supported Node.js version to 22.12.
- Standardized Node imports on the `vanilla-test` package specifier and browser imports on native import maps.
- Made `report()` host-neutral and idempotent; process exit status is now handled only by the Node adapter.
- Replaced recursive copied-install emulation with direct ES-module execution and a built-in local server.
- Made the same untransformed test module the source of truth for Node and browser execution.

### Fixed

- `done()` now fails an active test that has no decision.
- Duplicate descriptions are detected from their original description strings.
- Active-test, repeated-decision, and post-report lifecycle errors are reported consistently.
- Runtime detection and coverage flushing no longer depend on an early `process.exit()` call.

### Removed

- Stale Travis CI and AppVeyor configuration and documentation.
- The `emulate` script, recursive dependency copies, and their supporting development dependencies.
- Host-specific `process` behavior from the shared test core.
- Source-instrumented Istanbul/nyc coverage assumptions.
