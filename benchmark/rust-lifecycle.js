import { languageTimingContract, measurePipelines } from './language-contract.js';

export async function loadRustBenchmark(url = '../rust/browser/vanilla-test-benchmark.wasm') {
    const module = await WebAssembly.compileStreaming(fetch(url, { cache: 'no-store' }));
    const instance = new WebAssembly.Instance(module);
    const run = instance.exports.vanilla_test_benchmark_run_v1;
    if (typeof run !== 'function') {
        throw new TypeError('Rust benchmark vanilla_test_benchmark_run_v1() export is unavailable.');
    }
    return Object.freeze({
        module,
        instance,
        run() {
            const status = run();
            if (status !== 0) throw new Error(`Rust benchmark returned status ${status}.`);
        }
    });
}

export async function runRustBrowserBenchmark(url) {
    const benchmark = await loadRustBenchmark(url);
    return measurePipelines(benchmark.run, { protocol: languageTimingContract });
}
