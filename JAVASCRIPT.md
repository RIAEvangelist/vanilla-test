# vanilla-test for JavaScript

[Project overview](readme.md) · [JavaScript documentation](https://riaevangelist.github.io/vanilla-test/javascript/) · [Guide](https://riaevangelist.github.io/vanilla-test/guide/) · [Examples](https://riaevangelist.github.io/vanilla-test/example/) · [API](https://riaevangelist.github.io/vanilla-test/api/) · [Coverage](https://riaevangelist.github.io/vanilla-test/coverage/) · [CLI](https://riaevangelist.github.io/vanilla-test/cli/) · [Playground](https://riaevangelist.github.io/vanilla-test/playground/)

[![npm version](https://img.shields.io/npm/v/vanilla-test.svg)](https://www.npmjs.com/package/vanilla-test)
[![npm downloads](https://img.shields.io/npm/dm/vanilla-test.svg)](https://www.npmjs.com/package/vanilla-test)
[![Node.js >=22.12](https://img.shields.io/badge/Node.js-%3E%3D22.12-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Chrome](https://img.shields.io/badge/browser-native%20ESM-4285F4?logo=googlechrome&logoColor=white)](https://riaevangelist.github.io/vanilla-test/test/)

One untransformed ES module for Node.js and real browsers. The shared core uses Web standards and does not import Node modules, inspect `process`, choose an exit code, bundle source, or instrument it.

## Install

```sh
npm install vanilla-test
```

Node.js 22.12 or newer and native ES modules are supported.

## Write one shared suite

```js
import VanillaTest from 'vanilla-test';
import { add } from './src/add.js';

export default async function run() {
    const test = new VanillaTest();
    test.expects('addition preserves the total');

    try {
        test.compare(add(1, 2), 3);
        test.pass();
    } catch (error) {
        console.error(error);
        test.fail();
    } finally {
        test.done();
    }

    return test.report();
}
```

Cases run sequentially. One `VanillaTest` instance has one active-test slot, so running cases concurrently on the same instance would collide.

### Node adapter

```js
import run from './shared-test.js';

const result = await run();
process.exitCode = result.ok ? 0 : 1;
```

The adapter—not the shared core—maps the immutable result to the process exit status.

### Browser adapter

Browsers resolve package names with an import map:

```html
<script type="importmap">
{
    "imports": {
        "vanilla-test": "/node_modules/vanilla-test/index.js",
        "ansi-colors-es6": "/node_modules/ansi-colors-es6/index.js",
        "strong-type": "/node_modules/strong-type/index.js"
    }
}
</script>
<script type="module">
    import run from './shared-test.js';
    const result = await run();
    document.documentElement.dataset.test = result.ok ? 'passed' : 'failed';
</script>
```

Serve the project over HTTP. The suite remains the same source in Node and the browser; only the host adapter differs.

## Lifecycle

The normal sequence is `expects()` → assertion → `pass()` or `fail()` → `done()`, repeated as needed, then one `report()`.

| Rule | Contract |
| --- | --- |
| Active case | Only one test may be active on an instance. |
| Description | Exact, case-sensitive, and unique within the suite. |
| Decision | The first `pass()` or `fail()` wins. |
| Undecided completion | `done()` records a failure. |
| Report | Seals the suite and returns the same frozen result on later calls. |
| Completion | Optional listener-aware `CustomEvent`, dispatched once in a microtask. |

The result contains frozen `passed` and `failed` lists plus `total`, `failureCount`, `ok`, and the rendered `report`.

## Public API

```js
import VanillaTest, {
    VanillaTest as NamedVanillaTest,
    VANILLA_TEST_COMPLETE_EVENT
} from 'vanilla-test';
```

| Member | Purpose |
| --- | --- |
| `new VanillaTest()` | Create one isolated, single-use suite. |
| `test.expects(description)` | Start one uniquely described test. |
| `test.pass(strict = false)` | Record a pass; strict repeated decisions throw. |
| `test.fail(strict = false)` | Record a failure; strict repeated decisions throw. |
| `test.done()` | Close the active test; undecided means failed. |
| `test.report()` | Seal and return the frozen `TestResult`. |
| `test.onComplete(listener, options)` | Subscribe to the single asynchronous completion event. |
| `test.delay(iterations = 1000)` | Run the explicit synchronous busy-loop helper. |
| `test.is` | Use the full `strong-type` validation surface. |
| `test.compare` | Compare exact identity through `Object.is`. |
| `test.throw` | Call the low-level type-error helper. |
| `test.strict` | Select throwing or boolean validator failures. |

`VanillaTest` extends `EventTarget`, so native `addEventListener()`, `removeEventListener()`, and `dispatchEvent()` are available. See the [complete API reference](https://riaevangelist.github.io/vanilla-test/api/) for preconditions, returns, errors, result fields, events, and all type helpers.

## Native V8 coverage

```text
vanilla-test coverage [all|node|chrome] [options]
```

```sh
npx vanilla-test coverage
npx vanilla-test coverage node
npx vanilla-test coverage chrome
```

Node writes built-in V8 coverage. Chrome is launched directly through the Chrome DevTools Protocol and returns precise V8 coverage. The project reporter emits HTML, LCOV, JSON summaries, and normalized `test-results.json` without source instrumentation.

The configuration file is `vanilla-test.config.json`:

```json
{
    "entry": "./test/shared-test.js",
    "reportsDirectory": "./coverage",
    "thresholds": {
        "statements": 100,
        "branches": 100,
        "functions": 100,
        "lines": 100
    },
    "timeoutMs": 30000,
    "node": {
        "include": ["index.js", "src/**/*.js"]
    },
    "chrome": {
        "include": ["index.js", "src/**/*.js"],
        "imports": {
            "vanilla-test": "./index.js"
        },
        "headless": true,
        "executablePath": null
    }
}
```

The CLI supports `--config`, `--chrome-path`, `--headed`, `--timeout-ms`, `--help`, and `--version`. Set `CHROME_PATH` or the config's `chrome.executablePath` when automatic discovery is not appropriate. See the [CLI reference](https://riaevangelist.github.io/vanilla-test/cli/) for target selection, security boundaries, exact reports, and exit codes.

Coverage publishes a `.vanilla-test-coverage.json` ownership marker beside each report set so replacement stays confined to project-owned output.

## Project commands

```sh
npm test
npm run test:core
npm run test:unit
npm run test:functional
npm run test:integration
npm run test:behavioral
npm run test:regression
npm run test:tooling
npm run benchmark
npm run benchmark:languages
npm run benchmark:smoke
npm run benchmark:scale
npm run benchmark:charts
npm run benchmark:charts:check
npm run coverage
npm run coverage:node
npm run coverage:chrome
npm run site:status
npm run screenshots
npm start
```

`npm run benchmark:languages` records the aligned JavaScript, Rust, and C# native/browser lifecycle lanes together: initialized runtimes, one discarded warmup, five timed fresh workloads, and no startup, coverage, memory probes, encoding, file output, or teardown inside the timers. `npm run benchmark` remains the separate JavaScript framework pipeline with its intentional cold-start, coverage, report-file, and teardown costs.

Check the terminal, browser console, or DevTools for the corresponding result. Shared benchmarks, support evidence, release policy, and version alignment live only in the [project README](readme.md).
