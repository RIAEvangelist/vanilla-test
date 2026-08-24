# vanilla-test

[Website](https://riaevangelist.github.io/vanilla-test/) · [JavaScript README](JAVASCRIPT.md) · [Rust README](RUST.md) · [C# README](CSHARP.md) · [Testing](https://riaevangelist.github.io/vanilla-test/testing/) · [Benchmarks](https://riaevangelist.github.io/vanilla-test/benchmark/) · [Changelog](CHANGELOG.md)

[![CI](https://github.com/RIAEvangelist/vanilla-test/actions/workflows/ci.yml/badge.svg)](https://github.com/RIAEvangelist/vanilla-test/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/vanilla-test.svg)](https://www.npmjs.com/package/vanilla-test)
[![npm downloads](https://img.shields.io/npm/dm/vanilla-test.svg?label=npm%20downloads)](https://www.npmjs.com/package/vanilla-test)
[![crates.io version](https://img.shields.io/crates/v/vanilla-test.svg)](https://crates.io/crates/vanilla-test)
[![crates.io downloads](https://img.shields.io/crates/d/vanilla-test.svg?label=crate%20downloads)](https://crates.io/crates/vanilla-test)
[![C# release assets](https://img.shields.io/badge/C%23%20packages-GitHub%20release-512BD4?logo=github)](https://github.com/RIAEvangelist/vanilla-test/releases/latest)
[![Node.js >=22.12](https://img.shields.io/badge/Node.js-%3E%3D22.12-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Chrome](https://img.shields.io/badge/JavaScript-browser%20native-4285F4?logo=googlechrome&logoColor=white)](https://riaevangelist.github.io/vanilla-test/test/)
[![Rust >=1.85](https://img.shields.io/badge/Rust-%3E%3D1.85-000000?logo=rust&logoColor=white)](https://crates.io/crates/vanilla-test)
[![Rust WebAssembly](https://img.shields.io/badge/Rust-browser%20WASM-654ff0?logo=webassembly&logoColor=white)](https://riaevangelist.github.io/vanilla-test/rust/browser/)
[![.NET 8+](https://img.shields.io/badge/.NET-%3E%3D8-512BD4?logo=dotnet&logoColor=white)](https://github.com/RIAEvangelist/vanilla-test/releases/latest)
[![C# WebAssembly](https://img.shields.io/badge/C%23-browser%20AppBundle-512BD4?logo=webassembly&logoColor=white)](https://riaevangelist.github.io/vanilla-test/csharp/browser/)
[![license](https://img.shields.io/github/license/RIAEvangelist/vanilla-test.svg)](licence)

Minimal testing in the language you already ship. JavaScript uses one native ES module in Node.js and browsers. Rust uses one dependency-free, unsafe-free implementation natively and compiles the same Rust unit tests into browser WebAssembly. C# uses one dependency-free .NET library natively and reuses the same parameterless MSTest inventory inside a browser-hosted .NET AppBundle.

## Choose your language

| Language | Native path | Browser path | Package | Language documentation |
| --- | --- | --- | --- | --- |
| JavaScript | Node.js 22.12+ native ESM | Standards-only browser modules | [npm](https://www.npmjs.com/package/vanilla-test) | [Node + browser](JAVASCRIPT.md) |
| Rust | Rust 1.85+ and Cargo | The same Rust unit-test harness compiled to `wasm32-unknown-unknown` | [crates.io](https://crates.io/crates/vanilla-test) | [Native + browser WASM](RUST.md) |
| C# | Dependency-free `net8.0` library; .NET 10 test/tool host | The same public parameterless MSTest methods in a complete `browser-wasm` AppBundle | [GitHub `.nupkg` assets](https://github.com/RIAEvangelist/vanilla-test/releases/latest) | [Native + browser AppBundle](CSHARP.md) |

JavaScript is the right lane when the application is JavaScript and needs identical source in Node and a real browser. Rust is the right lane when the application and tests should stay Rust across native and browser targets. C# is the right lane for ordinary .NET consumers that want the same focused MSTest methods executed through .NET WebAssembly. The APIs preserve the same sequential lifecycle and first-decision rule, but each implementation stays idiomatic to its language rather than wrapping another runtime.

## Install

### JavaScript

```sh
npm install vanilla-test
```

### Rust

```sh
cargo add vanilla-test
```

### C#

```sh
gh release download 2.1.3 --repo RIAEvangelist/vanilla-test --pattern '*.nupkg' --dir ./packages
dotnet add package vanilla-test --version 2.1.0 --source ./packages
dotnet tool install --global vanilla-test.tool --version 2.1.0 --add-source ./packages
```

Check the terminal for a successful exit. JavaScript, Rust, and C# package versions share the same major and minor line; patches may advance independently. The C# library and companion browser tool are separate NuGet-compatible packages at the same C# version. They are currently distributed as GitHub release assets, not through NuGet.org; verify their release SHA-256 values before adding the local source.

## One lifecycle, native implementations

### JavaScript

```js
import VanillaTest from 'vanilla-test';

const test = new VanillaTest();
test.expects('addition preserves the total');

try {
    test.compare(1 + 2, 3);
    test.pass();
} catch (error) {
    console.error(error);
    test.fail();
}

test.done();
const result = test.report();
```

The same module can run unchanged in Node and the browser. Host adapters decide how to display the immutable result or map it to an exit status. **vanilla-test works with bundlers and without a bundler.** Bundlers resolve the package's bare imports normally. Native browser ESM needs a standard import map; it needs no build or transpilation step.

For a normal npm layout, put this complete import map before the module script in an HTML document at the project root:

```html
<script type="importmap">
{
    "imports": {
        "vanilla-test": "./node_modules/vanilla-test/index.js",
        "ansi-colors-es6": "./node_modules/ansi-colors-es6/index.js",
        "strong-type": "./node_modules/strong-type/index.js"
    },
    "scopes": {
        "./node_modules/vanilla-test/": {
            "ansi-colors-es6": "./node_modules/ansi-colors-es6/index.js",
            "strong-type": "./node_modules/strong-type/index.js"
        }
    }
}
</script>
<script type="module" src="./browser-runner.js"></script>
```

These URLs are relative to the HTML document. Serve the app over HTTP(S), and configure the server to expose the mapped files; `file://` is not supported. If npm nests either dependency because the app has a conflicting root version, keep the package scope and point that dependency to `./node_modules/vanilla-test/node_modules/<dependency>/index.js`. That scope preserves the same importer boundary Node and bundlers use. The [JavaScript browser contract](JAVASCRIPT.md#browser-adapter) includes the complete conflicting-layout map.

The JavaScript runtime closure is pinned to `ansi-colors-es6@5.0.0` and `strong-type@2.0.1`; their immutable npm `sha512` values and the cache-backed offline workflow are listed in [JAVASCRIPT.md](JAVASCRIPT.md#install). GitHub release assets retain a separate `SHA256SUMS` manifest because a package version alone does not identify bytes from every distribution channel.

### Rust

```rust
use vanilla_test::VanillaTest;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut test = VanillaTest::new();
    test.expects("addition preserves the total")?;
    if 1 + 2 == 3 { test.pass()?; } else { test.fail()?; }
    test.done()?;

    let result = test.report()?;
    assert!(result.ok, "{}", result.report);
    Ok(())
}
```

Native Rust uses ordinary results and the type system. The browser lane compiles the existing Rust unit tests—there is no copied browser suite:

```sh
cargo test
rustup target add wasm32-unknown-unknown
cargo install vanilla-test --version 2.1.0
cargo vanilla-test --browser
```

The Cargo subcommand builds the current package's existing library tests and emits `dist/vanilla-test/` with the WASM harness and static loader. That page checks its visible browser UI, canonical `wasm32-unknown-unknown` target label, artifact response, WASM MIME type, streaming instantiation, and `main()` export before calling the generated Rust harness once. Every check appears on-page and in DevTools. Pass `--page tests/browser.html` to use a compatible site page whose marked visible-text checks run alongside the Rust harness. A zero harness status passes; a panic or nonzero status fails. Native `cargo test` prints the individual Rust names and assertion diagnostics because the bare browser target has no stdout. [Run and inspect the current Rust browser example](https://riaevangelist.github.io/vanilla-test/rust/browser/).

Boundary: Rust WASM runs Rust tests; the JavaScript host performs passive rendered-text and delivery checks. The zero-import Rust module cannot call JavaScript functions or the DOM. Test JavaScript functions in the JavaScript lane; this Rust browser path can only observe text they rendered before its adapter started.

### C#

```csharp
using VanillaTest;

var test = new VanillaTestSuite();
test.Expects("addition preserves the total");
if (1 + 2 == 3) test.Pass(); else test.Fail();
test.Done();

TestResult result = test.Report();
if (!result.Ok) throw new InvalidOperationException(result.Report);
```

The core library targets `net8.0`, has no package dependencies, and exposes `VanillaTestSuite`, immutable `TestResult`, `VanillaTestException`, and the stable `VanillaTestError` enum. Native projects use their normal test host; the repository uses MSTest:

```sh
dotnet test
dotnet vanilla-test --browser --project tests/App.Tests/App.Tests.csproj
```

The companion tool publishes the selected test project as `browser-wasm`, adds a focused reflection host for public parameterless `[TestMethod]` methods, and emits a complete directory containing `index.html`, `browser.js`, `runtests.mjs`, and `_framework/**`. Keep that AppBundle intact: .NET WebAssembly is not one standalone `.wasm` file. The browser path supports the documented initialize, cleanup, ignore, async, and disposal behaviors; native MSTest remains the full-featured diagnostic host. Pass `--page tests/browser.html` to keep a compatible site page whose visible checks run beside the same C# test assembly. [Run and inspect the current C# browser example](https://riaevangelist.github.io/vanilla-test/csharp/browser/).

## Behavioral testing in every language

Each implementation includes the same focused Behavioral scenario: `Given` a visitor opens the sign-in page, `When` the visitor signs in with valid credentials, `Then` the visitor reaches the dashboard. The scenario uses only the public lifecycle and requires a successful three-step result in exact order.

| Language | Focused command | Browser parity |
| --- | --- | --- |
| JavaScript | `npm run test:behavioral` | The same `test/shared/behavioral.js` case runs in Node and Chrome. |
| Rust | `cargo test behavioral` | The `src/lib.rs` Behavioral module is compiled into the same zero-import WASM test harness. |
| C# | `dotnet test dotnet/tests/VanillaTest.Tests/VanillaTest.Tests.csproj --filter TestCategory=Behavioral` | The same public parameterless MSTest method is discovered in the browser AppBundle. |

Behavioral is test-inventory organization, not production runtime state, so the core APIs remain small and unchanged.

## Why Vanilla Test

Vanilla is a control-surface choice: keep fewer test-specific layers between source and evidence.

- **One language end to end.** Choose JavaScript for Node + browser, Rust for native + browser WASM, or C# for native .NET + a browser AppBundle.
- **One test inventory per language.** Runtime adapters execute the same source instead of maintaining browser copies.
- **Native execution.** Node and Chrome run JavaScript directly; Cargo and WebAssembly run Rust directly; .NET and its browser runtime execute C# assemblies.
- **No build framework.** JavaScript needs no bundle or transpiler. Rust uses Cargo's standard target support. C# uses the .NET SDK's supported `browser-wasm` publish output and keeps its complete runtime AppBundle.
- **Small contracts.** One active test, exact unique descriptions, first decision wins, undecided completion fails, and reporting seals the suite.
- **Auditable evidence.** CI publishes runtime-specific tests, native V8 coverage for JavaScript, LLVM source coverage for Rust, .NET line/branch coverage for C#, package smoke checks, real-Chrome browser runs, and reproducible benchmarks.

The JavaScript package deliberately keeps its runtime validation and ANSI rendering dependencies focused. The Rust library and CLI have zero dependencies and forbid unsafe code; the packaged browser benchmark uses one scoped edition-2024 linkage attribute to expose a namespaced safe wrapper and contains no unsafe blocks. The C# core library has zero NuGet package dependencies.

## Benchmarks

The six rows below now use one timing contract, not merely the same logical workload. Every lane initializes its host and language runtime first, discards one warmup, and then times five fresh executions of 1,000,000 globally named passing cases across 1,000 suites. The resolved runner-entry invocation, case naming, identical arithmetic and wrapping-checksum work, every lifecycle call, report materialization, per-suite checks, final aggregate validation, and any GC, JIT, or tiering triggered during that call are inside every timer. Startup, imports or module loading, initial module compilation or instantiation, runtime initialization, coverage, memory probes, report encoding and file output, warmup, and teardown are outside every timer.

| Language/runtime | Verified workload | Median | Throughput |
| --- | --- | ---: | ---: |
| JavaScript · Node 24.18 | 1,000,000 passing cases across 1,000 suites, lifecycle + report | 2,312.566 ms | 432,420 cases/s |
| JavaScript · Chrome 151 | The same 1,000,000-case browser workload | 1,676.700 ms | 596,410 cases/s |
| Rust 1.85 · native optimized | The same logical 1,000,000-case workload, implemented in Rust | 257.576 ms | 3,882,349 cases/s |
| Rust 1.85 · Chrome 151 WASM | The exact same Rust function as the native Rust row | 148.200 ms | 6,747,638 cases/s |
| .NET 10.0.11 · native Release | The same logical 1,000,000-case workload, implemented in C# | 110.395 ms | 9,058,381 cases/s |
| .NET 10.0.11 · Chrome 151 WASM | The exact same C# pipeline as the native C# row | 630.800 ms | 1,585,289 cases/s |

All browser lanes reuse one initialized page/runtime and call a resolved runner entry; all native lanes reuse one initialized process. Every measured call recreates the logical workload state. The [JavaScript record](data/javascript-benchmark.json), [Rust record](data/rust-benchmark.json), and [C# record](data/csharp-benchmark.json) are generated together on one machine from one source commit and carry the same timing-contract ID. The older [JavaScript framework pipeline dataset](data/benchmarks.json) remains separate because it intentionally measures cold startup, coverage, report files, and teardown for within-JavaScript runner comparisons.

Record the six comparable lanes together, or run/build an individual language harness:

```sh
npm run benchmark
npm run benchmark:languages
cargo bench --bench lifecycle
cargo vanilla-test --browser --bench lifecycle
dotnet run --project dotnet/benchmarks/VanillaTest.Benchmarks -c Release
dotnet vanilla-test --browser --bench --project dotnet/benchmarks/VanillaTest.Benchmarks/VanillaTest.Benchmarks.csproj
```

`npm run benchmark:languages` is the authoritative joint recorder. The native commands print their own five samples. The Rust browser command builds the repeat-call-safe WASM artifact consumed by the joint recorder and live page; the C# browser command emits its standalone AppBundle and runners.

See the [benchmark methodology](benchmark/README.md), the [raw JavaScript record](data/javascript-benchmark.json), [raw Rust record](data/rust-benchmark.json), [raw C# record](data/csharp-benchmark.json), the [C# benchmark harness](dotnet/benchmarks/VanillaTest.Benchmarks/Program.cs), and the [benchmark site](https://riaevangelist.github.io/vanilla-test/benchmark/). The included work is now directly comparable; runtime and hardware behavior remain visible rather than normalized away.

## Test and support evidence

| Lane | Current verified support | CI evidence |
| --- | --- | --- |
| JavaScript · Node | 46 shared-core cases; tooling suite; packed npm install/import/CLI and poisoned-root dependency-conflict conformance | Node 22.12 and Node 24 jobs |
| JavaScript · browser | The same 46 shared-core cases in real Chrome; independent 100% native V8 gates; packed no-bundler Given/When/Then conformance through an explicit scoped import map | Chrome coverage, packed artifact, and live browser jobs |
| Rust · native | 7 library tests + 3 browser-build CLI tests + 1 doctest; LLVM region/line/function coverage; formatting; warning denial; package verification | Rust 1.85 job and [Rust coverage report](https://riaevangelist.github.io/vanilla-test/rust/coverage/) |
| Rust · browser | Passive rendered-text/delivery checks plus one aggregate check that executes the same 7 Rust tests as a zero-import WASM harness in real Chrome | Rust browser artifact, on-page result list, DevTools output, and live browser example |
| C# · native | 7 shared library tests + 4 browser-tool tests; 100% native line and branch gates; clean library/tool package smoke | .NET 10 test and package job plus [C# coverage](https://riaevangelist.github.io/vanilla-test/csharp/coverage/) |
| C# · browser | The same 7 parameterless MSTest methods plus 5 visible page/AppBundle checks in real Chrome | Complete AppBundle artifact, on-page and console output, and [live browser example](https://riaevangelist.github.io/vanilla-test/csharp/browser/) |

[![Quality gates](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FRIAEvangelist%2Fvanilla-test%2Fmain%2Fbadges%2Fquality.json)](https://riaevangelist.github.io/vanilla-test/testing/)
[![Node core tests](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FRIAEvangelist%2Fvanilla-test%2Fmain%2Fbadges%2Fnode-tests.json)](https://riaevangelist.github.io/vanilla-test/testing/)
[![Chrome core tests](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FRIAEvangelist%2Fvanilla-test%2Fmain%2Fbadges%2Fchrome-tests.json)](https://riaevangelist.github.io/vanilla-test/testing/)
[![Tooling tests](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FRIAEvangelist%2Fvanilla-test%2Fmain%2Fbadges%2Ftooling-tests.json)](https://riaevangelist.github.io/vanilla-test/testing/)
[![Node core coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FRIAEvangelist%2Fvanilla-test%2Fmain%2Fbadges%2Fnode-coverage.json)](https://riaevangelist.github.io/vanilla-test/coverage/)
[![Chrome core coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FRIAEvangelist%2Fvanilla-test%2Fmain%2Fbadges%2Fchrome-coverage.json)](https://riaevangelist.github.io/vanilla-test/coverage/)

JavaScript coverage stays split by Node and Chrome. Rust coverage reports LLVM source regions, executable lines, and functions. C# coverage reports native .NET lines and branches. Both browser WebAssembly paths remain separate compatibility gates.

The tables are a readable snapshot. The linked CI run, generated status, coverage reports, and browser pages remain the source of truth for a specific commit.

## Multi-language releases

One repository release represents the complete supported language set.

- Major versions always align across packages.
- Minor versions generally align and cannot move behind another language's release line.
- Patch versions may be language-specific.
- A GitHub release uses a bare numeric tag and title and attaches one exact tag-built npm-compatible `.tgz`, Cargo-compatible `.crate`, C# library `.nupkg`, and C# tool `.nupkg`, plus `SHA256SUMS`.
- Release CI waits for successful `main` CI on the tagged commit, runs one shared Given/When/Then lifecycle against those exact package bytes, verifies the tool version and hashes, and only then publishes the bundle.
- Registry publication is separate. npm and crates.io are supported online sources; the C# packages are currently GitHub release assets only.
- Adding a language means adding its README, documentation lane, CI/package gate, and release artifact to this same contract.

Example: GitHub release `2.1.3` contains JavaScript `2.1.3`, Rust `2.1.0`, and both C# packages at `2.1.0` because their shared `2.1` line is aligned. Artifact origin and hash still matter: a GitHub package and a registry package with the same version are not assumed to be byte-identical.

## Development

```sh
npm test
npm run coverage
cargo fmt --check
cargo test
cargo run --bin cargo-vanilla-test -- --browser
cargo package
dotnet test dotnet/VanillaTest.slnx
dotnet pack dotnet/src/VanillaTest/VanillaTest.csproj
dotnet pack dotnet/tools/VanillaTest.Tool/VanillaTest.Tool.csproj
```

Language-specific contracts live in [JAVASCRIPT.md](JAVASCRIPT.md), [RUST.md](RUST.md), and [CSHARP.md](CSHARP.md). Shared release history lives in [CHANGELOG.md](CHANGELOG.md).

## License

MIT. See [licence](licence).
