# vanilla-test for C#

[Project overview](https://github.com/RIAEvangelist/vanilla-test#readme) · [C# documentation](https://riaevangelist.github.io/vanilla-test/csharp/) · [Guide](https://riaevangelist.github.io/vanilla-test/csharp/guide/) · [Examples](https://riaevangelist.github.io/vanilla-test/csharp/example/) · [API](https://riaevangelist.github.io/vanilla-test/csharp/api/) · [Coverage](https://riaevangelist.github.io/vanilla-test/csharp/coverage/) · [GitHub release packages](https://github.com/RIAEvangelist/vanilla-test/releases/latest) · [Live browser WASM test](https://riaevangelist.github.io/vanilla-test/csharp/browser/)

[![C# release assets](https://img.shields.io/badge/C%23%20packages-GitHub%20release-512bd4?logo=github)](https://github.com/RIAEvangelist/vanilla-test/releases/latest)
[![.NET 8 core](https://img.shields.io/badge/core-.NET%208-512bd4?logo=dotnet&logoColor=white)](https://github.com/RIAEvangelist/vanilla-test/releases/latest)
[![.NET browser WebAssembly](https://img.shields.io/badge/browser-.NET%2010%20browser--wasm-654ff0?logo=webassembly&logoColor=white)](https://riaevangelist.github.io/vanilla-test/csharp/browser/)

A small, dependency-free C# implementation of the Vanilla Test lifecycle. The `vanilla-test` 2.1.0 library targets .NET 8, and the `vanilla-test.tool` 2.1.0 command can publish an existing MSTest project as a .NET 10 browser WebAssembly AppBundle.

## Install

The C# packages are currently GitHub release assets, not NuGet.org packages. Download both verified `.nupkg` files into a local package source, then add the core package to an application or test project:

```sh
gh release download 2.1.3 --repo RIAEvangelist/vanilla-test --pattern '*.nupkg' --dir ./packages
dotnet add package vanilla-test --version 2.1.0 --source ./packages
```

The core targets `net8.0`, uses only the .NET base class library, and is marked as trimmable and AOT-compatible.

Install the browser builder only when a project needs a WebAssembly test or benchmark lane:

```sh
dotnet workload install wasm-tools
dotnet tool install --global vanilla-test.tool --version 2.1.0 --add-source ./packages
```

The browser builder targets .NET 10. It can publish an MSTest project or a benchmark executable as a complete AppBundle. The package and tool are versioned together at 2.1.0.

## Use

```csharp
using VanillaTest;

var test = new VanillaTestSuite();

test.Expects("addition preserves the total");
if (1 + 2 == 3)
{
    test.Pass();
}
else
{
    test.Fail();
}
test.Done();

TestResult result = test.Report();
if (!result.Ok)
{
    throw new InvalidOperationException(result.Report);
}
```

One `VanillaTestSuite` instance owns one sequential suite. Create separate instances for independent work rather than mutating one suite concurrently.

## Lifecycle

1. `Expects(description)` starts one uniquely named case.
2. `Pass()` or `Fail()` records the first decision.
3. `Done()` closes the case; no decision means failure.
4. Repeat as needed.
5. `Report()` seals the suite and returns its cached immutable result.

An empty suite passes. Descriptions are exact, case-sensitive, and unique within one suite. Reporting while a case is active is rejected, and a reported suite cannot start another case. Repeating `Pass()` or `Fail()` is allowed while a case is active, but only the first decision counts.

## API

| Item | Contract |
| --- | --- |
| `new VanillaTestSuite()` | Creates an empty isolated suite. |
| `Expects(string)` | Starts one exact, uniquely described case. |
| `Pass()` | Records the first decision as passed. |
| `Fail()` | Records the first decision as failed. |
| `Done()` | Completes the case, defaulting an undecided case to failed. |
| `Report()` | Seals the suite and returns the same `TestResult` instance thereafter. |
| `TestResult` | Exposes read-only passed and failed rows, totals, `Ok`, and the plain-text report. |
| `VanillaTestException` | Reports a rejected lifecycle transition without advancing the suite. |
| `VanillaTestError` | Supplies the stable lifecycle error code. |

`VanillaTestError` distinguishes `SuiteAlreadyReported`, `TestAlreadyActive`, `DuplicateDescription`, `NoActiveTest`, and `ActiveTestNotDone`. A null description is the ordinary .NET argument error `ArgumentNullException` rather than a lifecycle error.

C# intentionally keeps the PascalCase API native to the language. It does not copy JavaScript-only validators, completion events, ANSI rendering, process behavior, or comparison helpers.

## Native MSTest

The repository's core contract is expressed by seven ordinary `[TestMethod]` methods. They cover the empty cached report, first-decision and ordering behavior, a categorized Given/When/Then consumer journey, typed invalid transitions, isolated Unicode descriptions, stable error/null contracts, and read-only result snapshots.

```sh
dotnet test dotnet/tests/VanillaTest.Tests/VanillaTest.Tests.csproj \
  --configuration Release
```

Run only the Behavioral inventory while developing a consumer journey:

```sh
dotnet test dotnet/tests/VanillaTest.Tests/VanillaTest.Tests.csproj \
  --configuration Release \
  --filter TestCategory=Behavioral
```

The native test adapter remains the detailed diagnostic path. It owns standard MSTest discovery, filtering, runner integration, and full failure output.

## Browser WebAssembly

From a directory containing one MSTest project:

```sh
dotnet vanilla-test --browser
```

Or select a project and destination explicitly:

```sh
dotnet vanilla-test --browser \
  --project tests/MyProject.Tests.csproj \
  --out-dir dist/vanilla-test
```

The command inspects the selected project, creates a temporary host under that project's `obj/vanilla-test/browser-host/`, and runs a Release `dotnet publish` for `net10.0` with the `browser-wasm` runtime identifier. The output is a multi-file AppBundle. Its deployable directory includes `index.html`, `browser.js`, `runtests.mjs`, the `_framework/` runtime assets, and an ownership marker. Deploy the entire directory together; `index.html` and the JavaScript host are not standalone files.

The default output is `dist/vanilla-test/` relative to the selected project. To protect unrelated files, the builder refuses to reuse a nonempty destination unless its ownership marker shows that it was generated by this tool.

### Why the browser host is custom

Stable MSTest 4.3.3 does not provide the Microsoft.Testing.Platform browser path required by this lane. `dotnet vanilla-test --browser` therefore does **not** invoke MTP. It references MSTest 4.3.3's framework assembly and emits a small, auditable reflection host that discovers the selected assembly's existing tests.

The host:

- discovers public instance `[TestMethod]` methods on `[TestClass]` types in deterministic type-and-method order;
- creates a fresh test-class instance per method;
- runs parameterless tests, including methods returning `Task` or `ValueTask`;
- honors `[Ignore]`, `[TestInitialize]`, `[TestCleanup]`, `IDisposable`, and `IAsyncDisposable`;
- prints each result and a final total/succeeded/failed/skipped summary; and
- returns a nonzero exit code when a browser test fails.

The browser host deliberately does not emulate adapter or MTP services such as data-row expansion, parameter injection, or `TestContext` provisioning. Parameterized test methods are reported as unsupported. Keep suites that require the complete MSTest runner on the native path.

The repository's live page executes the same seven core MSTest methods in the AppBundle. Its JavaScript adapter captures .NET console output, renders every browser-side check, and verifies that the MSTest summary reports every discovered method successful.

### Use a compatible site page

When the page itself belongs in the browser evidence, pass a custom HTML file:

```sh
dotnet vanilla-test --browser --page tests/browser.html
```

The file is copied to the AppBundle as `index.html`. It must retain the result, score, check-list, target, and module hooks used by `browser.js`:

```html
<h1
  data-csharp-browser-site-check="browser site renders its heading"
  data-csharp-browser-expected="Dashboard tests"
>Dashboard tests</h1>

<code data-csharp-browser-target>browser-wasm</code>
<p data-csharp-browser-result>Starting…</p>
<strong data-csharp-browser-score>0/?</strong>
<ol data-csharp-browser-checks></ol>
<pre data-csharp-browser-console></pre>
<script type="module" src="./browser.js"></script>
```

Every `data-csharp-browser-site-check` element becomes one named, visible-text browser check. Add `data-csharp-browser-expected` when the text must match exactly. The canonical target marker must render `browser-wasm`.

The generated `runtests.mjs` entry is useful for CI execution of the AppBundle, while the browser page is the human-readable live result. Both load the same `_framework/dotnet.js` runtime and the same compiled application.

## Native source coverage

CI collects Cobertura coverage for the `VanillaTest` core assembly and enforces both line and branch coverage at exactly 100%:

```sh
dotnet test dotnet/tests/VanillaTest.Tests/VanillaTest.Tests.csproj \
  --configuration Release \
  --collect:"Code Coverage" \
  --settings dotnet/coverage.runsettings
```

The [C# coverage page](https://riaevangelist.github.io/vanilla-test/csharp/coverage/) links the generated summary and Cobertura artifact from the latest successful `main` run. Browser execution remains a separate compatibility gate; it proves delivery and runtime behavior, not source instrumentation.

## Benchmark

One C# pipeline supplies the native and browser measurements:

```sh
dotnet run \
  --project dotnet/benchmarks/VanillaTest.Benchmarks/VanillaTest.Benchmarks.csproj \
  --configuration Release

dotnet vanilla-test --browser --bench \
  --project dotnet/benchmarks/VanillaTest.Benchmarks/VanillaTest.Benchmarks.csproj \
  --out-dir dist/csharp-benchmark
```

| Runtime | Median | Throughput |
| --- | ---: | ---: |
| .NET 10.0.11 · native Release | 110.395 ms | 9,058,381 cases/s |
| .NET 10.0.11 · Chrome 151 WebAssembly | 630.800 ms | 1,585,289 cases/s |

The exact shared workload runs 1,000,000 globally named passing cases across 1,000 fresh suites. It includes the resolved runner-entry invocation, arithmetic and wrapping-checksum work, `Expects()` → `Pass()` → `Done()`, report materialization, per-suite checks, final aggregate validation, and any runtime-managed work triggered during the call. Both lanes initialize first, discard one warmup, and retain five samples. The browser resolves the managed export and reuses one .NET runtime while every measured call creates fresh workload state. This is the same measured boundary used by the JavaScript and Rust rows; startup, module loading, initial module compilation or instantiation, runtime initialization, coverage, memory probes, report encoding and file output, warmup, and teardown stay outside every timer. The [raw record](https://github.com/RIAEvangelist/vanilla-test/blob/main/data/csharp-benchmark.json) preserves both sample sets, runtime and browser provenance, exact source commit, and timing-contract ID. You can also [run the C# browser benchmark interactively](https://riaevangelist.github.io/vanilla-test/benchmark/#csharp-wasm-benchmark).

## Tool options

```text
dotnet vanilla-test --browser [--bench] [--project PATH] [--out-dir PATH] [--page PATH]
```

| Option | Meaning |
| --- | --- |
| `--browser` | Required explicit browser-build mode. |
| `--bench` | Builds a benchmark executable whose `--browser-sample` mode executes one validated workload and returns status `0`. |
| `--project PATH` | Selects an MSTest or benchmark project; otherwise the current directory must contain exactly one `.csproj`. |
| `--out-dir PATH` | Selects the AppBundle directory relative to the project; default `dist/vanilla-test`, or `dist/vanilla-test-benchmark` with `--bench`. |
| `--page PATH` | Selects a compatible custom test page relative to the project; cannot be combined with `--bench`. |
| `--help`, `-h` | Prints usage. |
| `--version`, `-V` | Prints the tool version. |

## Versions and releases

The C# package and browser tool are both 2.1.0. C# follows the project's shared major/minor release line while retaining language-specific patch versions. They are currently distributed only as GitHub `.nupkg` assets; NuGet.org does not host either ID. Verify the published SHA-256 digest before using the release directory as a local source. Every GitHub release represents the complete supported language set; see the [multi-language release policy](https://github.com/RIAEvangelist/vanilla-test#multi-language-releases).

## License

MIT. See [licence](licence).
