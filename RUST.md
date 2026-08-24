# vanilla-test for Rust

[Project overview](https://github.com/RIAEvangelist/vanilla-test#readme) · [Rust documentation](https://riaevangelist.github.io/vanilla-test/rust/) · [Guide](https://riaevangelist.github.io/vanilla-test/rust/guide/) · [Examples](https://riaevangelist.github.io/vanilla-test/rust/example/) · [API](https://riaevangelist.github.io/vanilla-test/rust/api/) · [Coverage](https://riaevangelist.github.io/vanilla-test/rust/coverage/) · [docs.rs](https://docs.rs/vanilla-test) · [crates.io](https://crates.io/crates/vanilla-test) · [Live browser WASM test](https://riaevangelist.github.io/vanilla-test/rust/browser/)

[![crates.io version](https://img.shields.io/crates/v/vanilla-test.svg)](https://crates.io/crates/vanilla-test)
[![crates.io downloads](https://img.shields.io/crates/d/vanilla-test.svg)](https://crates.io/crates/vanilla-test)
[![Rust >=1.85](https://img.shields.io/badge/Rust-%3E%3D1.85-000000?logo=rust&logoColor=white)](https://doc.rust-lang.org/stable/releases.html)
[![browser WebAssembly](https://img.shields.io/badge/browser-wasm32--unknown--unknown-654ff0?logo=webassembly&logoColor=white)](https://riaevangelist.github.io/vanilla-test/rust/browser/)

A small, dependency-free Rust implementation of the Vanilla Test lifecycle whose library and CLI forbid unsafe code. It runs natively with Cargo and compiles the same Rust unit tests into browser WebAssembly without `wasm-bindgen`, generated glue, or a wrapper crate.

## Install

```sh
cargo add vanilla-test
```

Rust 1.85 or newer is supported. The library and CLI have no dependencies and forbid unsafe code. The optional packaged browser benchmark contains no unsafe blocks; it uses one scoped edition-2024 linkage attribute solely to expose the namespaced, safe `vanilla_test_benchmark_run_v1()` entry.

## Use

```rust
use vanilla_test::VanillaTest;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut test = VanillaTest::new();

    test.expects("addition preserves the total")?;
    if 1 + 2 == 3 {
        test.pass()?;
    } else {
        test.fail()?;
    }
    test.done()?;

    let result = test.report()?;
    assert!(result.ok);
    assert_eq!(result.total, 1);
    Ok(())
}
```

The suite is sequential. One `VanillaTest` instance owns one active case; create separate instances for independent concurrent work.

## Lifecycle

1. `expects(description)` starts one uniquely named case.
2. `pass()` or `fail()` records the first decision.
3. `done()` closes the case; no decision means failure.
4. Repeat as needed.
5. `report()` seals the suite and returns its cached immutable result.

An empty suite passes. Exact, case-sensitive descriptions are unique within one suite. Reporting while a case is active is an error, and a reported suite cannot start another case.

## API

| Item | Contract |
| --- | --- |
| `VanillaTest::new()` | Creates an empty isolated suite. |
| `expects(&str)` | Starts one uniquely described case. |
| `pass()` | Records the first decision as passed. |
| `fail()` | Records the first decision as failed. |
| `done()` | Completes the case, defaulting an undecided case to failed. |
| `report()` | Seals the suite and returns the same borrowed `TestResult` thereafter. |
| `TestResult` | Owns passed/failed descriptions, totals, `ok`, and the plain-text report. |
| `TestError` | A typed lifecycle error that leaves the suite unchanged. |

`TestError` distinguishes `SuiteAlreadyReported`, `TestAlreadyActive`, `DuplicateDescription`, `NoActiveTest`, and `ActiveTestNotDone`.

Rust intentionally does not copy JavaScript-only runtime validators, completion events, ANSI rendering, busy-loop helpers, or process behavior. The shared value is the lifecycle; the API remains native Rust.

## Native tests

```sh
cargo fmt --check
RUSTFLAGS="-D warnings" cargo test
cargo test behavioral
cargo package
```

Native Cargo is the canonical detailed diagnostic path. Focused library tests and this README's doctest verify the native contract. The `behavioral` module contains the Given/When/Then consumer journey that is also compiled into the browser harness.

## Native source coverage

CI instruments the ten native tests with `rustc -C instrument-coverage`, merges their profiles once with Rust's bundled `llvm-profdata`, and publishes region, executable-line, and function results through `llvm-cov`. The artifact includes LLVM summary JSON, LCOV, and detailed source HTML without a coverage crate or Cargo plugin.

The [Rust coverage page](https://riaevangelist.github.io/vanilla-test/rust/coverage/) displays the latest successful `main` result. Browser WebAssembly stays a separate pass/fail gate because native source coverage and browser delivery answer different questions.

## Browser WebAssembly

Cargo can compile the existing `#[test]` inventory into a browser-loadable libtest harness:

```sh
rustup target add wasm32-unknown-unknown
cargo install vanilla-test --version 2.1.0
cargo vanilla-test --browser
```

`cargo vanilla-test --browser` compiles the selected package's existing library tests and emits a deployable `dist/vanilla-test/` directory containing `index.html`, `browser.js`, and `vanilla-test-tests.wasm`. Use `--out-dir PATH` to change the destination or `--manifest-path crates/name/Cargo.toml` to select a workspace member. The generated page performs passive rendered-text and WebAssembly delivery checks, then calls the Cargo-generated Rust harness once. Those named browser rows are host checks, not copies of the Rust tests.

Add passive rendered-text checks to a compatible custom page when observable page output is part of the test:

```sh
cargo vanilla-test --browser --page tests/browser.html
```

`--page` reads the file relative to the selected package directory, or from an absolute path, and copies its bytes into the deployable directory as `index.html`. It does not parse or validate the HTML, copy referenced assets, call JavaScript functions, or wait for dynamic content. Start from the [built-in runner](https://github.com/RIAEvangelist/vanilla-test/blob/main/rust/browser/runner.html), keep its `./browser.js` module and the `data-rust-browser-result`, `data-rust-browser-status`, `data-rust-browser-detail`, `data-rust-browser-score`, `data-rust-browser-target`, `data-rust-browser-checks`, `data-rust-browser-passed`, `data-rust-browser-failed`, `data-rust-browser-skipped`, and `data-rust-browser-harness` result hooks, then mark visible text:

```html
<h1
  data-rust-browser-site-check="browser site renders its heading"
  data-rust-browser-expected="Dashboard"
>Dashboard</h1>
```

For each marker, the host adapter takes one snapshot when `browser.js` starts. It requires a connected element with a layout rectangle, computed visibility `visible`, opacity other than `0`, and nonempty `innerText.trim()`. `data-rust-browser-expected` adds an exact, case-sensitive text match. Site-check failures do not suppress the Rust harness; a failed WASM delivery step skips only the dependent delivery checks.

This adapter does not click, type, focus, navigate, wait, retry, make custom network assertions, or call JavaScript functions from Rust. Test JavaScript functions directly in the JavaScript lane; Rust browser mode can only observe text they rendered before the adapter started.

Under the hood, the dependency-free Cargo subcommand runs:

```sh
cargo test --release --lib --target wasm32-unknown-unknown --no-run
```

That standard Cargo command compiles the tests but does not execute them. `--bench lifecycle` adds the named benchmark to that same Cargo invocation and copies its artifact as `vanilla-test-benchmark.wasm`; it does not create a wrapper crate. The generated harness exports a safe `main()`; the emitted page needs only the native WebAssembly API:

```js
const { instance } = await WebAssembly.instantiateStreaming(
    fetch('./vanilla-test-tests.wasm')
);
const exitCode = instance.exports.main();
if (exitCode !== 0) throw new Error(`Rust tests exited with ${exitCode}`);
```

The repository's deploy workflow resolves that generated artifact, runs it in real Chrome, verifies the visible checks, and publishes it at the [live Rust browser path](https://riaevangelist.github.io/vanilla-test/rust/browser/). The project's seven focused Rust `#[test]` functions—including the Behavioral consumer journey—appear once in `src/lib.rs`; native Cargo and browser WASM execute those exact same functions.

The exact target name is `wasm32-unknown-unknown`. This repository's module has zero host imports, and the browser supplies no import object, so Rust cannot call JavaScript, the DOM, the browser console, or other browser APIs. Standard output is inert, and the generated libtest harness exposes aggregate status rather than per-test console lines. The adapter reports its own browser checks separately from the real Rust harness status; native Cargo remains responsible for individual Rust test names, full libtest diagnostics, and doctests. This crate's `String`, `Vec`, `HashSet`, `Arc`, formatting, and result paths are supported; a panic traps the WASM run, and operating-system or thread-dependent tests do not belong in this browser lane. See Rust's [`wasm32-unknown-unknown` target documentation](https://doc.rust-lang.org/stable/rustc/platform-support/wasm32-unknown-unknown.html).

Deploy the output directory and any assets referenced by a custom page to the same static HTTP host. Serve `.wasm` with `application/wasm` so the browser can compile it while streaming.

## Benchmark

```sh
cargo bench --bench lifecycle
cargo vanilla-test --browser --bench lifecycle
```

The second command builds `vanilla-test-benchmark.wasm`; the repository recorder and live benchmark page supply the browser timing host that calls its repeat-safe export. Use `npm run benchmark:languages` from this repository to build and record all six equivalent lanes together. The generated Rust test page continues to run the ordinary Cargo test artifact and does not silently mix benchmark timing into correctness results.

One shared Rust function executes 1,000,000 globally named passing cases across 1,000 fresh suites, including the arithmetic/checksum workload, `expects()` → `pass()` → `done()`, report materialization, per-suite checks, and final validation. Native Rust and browser WASM each initialize first, discard one warmup, and record five samples. The browser compiles and instantiates the module once, resolves the namespaced repeat-call-safe `vanilla_test_benchmark_run_v1()` export, and reuses that instance while every call recreates all logical workload state. This is the same measured boundary used by the JavaScript and C# rows; startup, initial module compilation and instantiation, coverage, memory probes, report encoding and file output, warmup, and teardown stay outside every timer. Runtime-managed work triggered during a measured call remains in its elapsed time. Shared results and methodology live in the [project README](https://github.com/RIAEvangelist/vanilla-test#benchmarks).

## Versions and releases

Rust follows the project's shared major/minor line while retaining language-specific patch versions. Every GitHub release contains the current package for every supported language. See the canonical [multi-language release policy](https://github.com/RIAEvangelist/vanilla-test#multi-language-releases).
