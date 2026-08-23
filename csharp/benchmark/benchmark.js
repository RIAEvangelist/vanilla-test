const protocol = Object.freeze({
    timingContractId: 'initialized-runtime-one-warmup-five-pipelines-v1',
    logicalWorkloadId: 'million-sync-pass-1000x1000-v1',
    caseCount: 1_000_000,
    batchSize: 1_000,
    batchCount: 1_000,
    warmups: 1,
    measuredSamples: 5
});

let runtimePromise;

export function loadBenchmark() {
    runtimePromise ??= createBenchmark();
    return runtimePromise;
}

async function createBenchmark() {
    const { dotnet } = await import('./_framework/dotnet.js');
    const { getAssemblyExports, getConfig } = await dotnet
        .withDiagnosticTracing(false)
        .create();
    const config = getConfig();
    const exports = await getAssemblyExports(config.mainAssemblyName);
    const run = exports.VanillaTestBrowserBenchmark?.Run;
    if (typeof run !== 'function') {
        throw new TypeError('C# browser benchmark export is unavailable.');
    }

    return Object.freeze({
        config,
        run() {
            const status = run();
            if (status !== 0) throw new Error(`C# browser benchmark returned status ${status}.`);
            return status;
        }
    });
}

export async function runBrowserBenchmark() {
    const benchmark = await loadBenchmark();
    for (let index = 0; index < protocol.warmups; index += 1) {
        benchmark.run();
        await Promise.resolve();
    }

    const samplesMs = [];
    for (let index = 0; index < protocol.measuredSamples; index += 1) {
        const started = performance.now();
        benchmark.run();
        const elapsed = performance.now() - started;
        if (!Number.isFinite(elapsed) || elapsed <= 0) {
            throw new Error('C# browser benchmark returned an invalid duration.');
        }
        samplesMs.push(elapsed);
        await Promise.resolve();
    }

    const sorted = [...samplesMs].sort((left, right) => left - right);
    const medianMs = sorted[Math.floor(sorted.length / 2)];
    return Object.freeze({
        protocol,
        samplesMs: Object.freeze(samplesMs),
        medianMs,
        medianCasesPerSecond: protocol.caseCount / (medianMs / 1_000),
        runtime: benchmark.config
    });
}

export { protocol };
