export const languageTimingContract = Object.freeze({
    timingContractId: 'initialized-runtime-one-warmup-five-pipelines-v1',
    logicalWorkloadId: 'million-sync-pass-1000x1000-v1',
    caseCount: 1_000_000,
    batchSize: 1_000,
    batchCount: 1_000,
    warmups: 1,
    measuredSamples: 5,
    boundary: 'Each sample times one resolved runner-entry invocation and one fresh million-case lifecycle pipeline after the host and language runtime are ready. The timer includes case naming, arithmetic and wrapping checksum work, every lifecycle call, report materialization, per-suite checks, final aggregate validation, and any runtime-managed work triggered while that call executes. Startup, imports or module loading, initial module compilation or instantiation, runtime initialization, warmup, coverage, memory instrumentation, report encoding or file I/O, and teardown are excluded.'
});

function positiveInteger(value, label) {
    if (!Number.isSafeInteger(value) || value < 1) {
        throw new RangeError(`${label} must be a positive safe integer.`);
    }
    return value;
}

export function benchmarkProtocol(overrides = {}) {
    if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
        throw new TypeError('benchmark protocol overrides must be an object.');
    }
    const caseCount = positiveInteger(overrides.caseCount ?? languageTimingContract.caseCount, 'caseCount');
    const batchSize = positiveInteger(overrides.batchSize ?? languageTimingContract.batchSize, 'batchSize');
    const warmups = positiveInteger(overrides.warmups ?? languageTimingContract.warmups, 'warmups');
    const measuredSamples = positiveInteger(
        overrides.measuredSamples ?? languageTimingContract.measuredSamples,
        'measuredSamples'
    );
    if (batchSize > caseCount) throw new RangeError('batchSize cannot exceed caseCount.');
    return Object.freeze({
        ...languageTimingContract,
        caseCount,
        batchSize,
        batchCount: Math.ceil(caseCount / batchSize),
        warmups,
        measuredSamples
    });
}

export async function measurePipelines(run, {
    protocol = languageTimingContract,
    clock = () => performance.now()
} = {}) {
    if (typeof run !== 'function') throw new TypeError('run must be a function.');
    if (typeof clock !== 'function') throw new TypeError('clock must be a function.');

    for (let index = 0; index < protocol.warmups; index += 1) {
        run();
        await Promise.resolve();
    }
    const samplesMs = [];
    for (let index = 0; index < protocol.measuredSamples; index += 1) {
        const started = clock();
        run();
        const elapsed = clock() - started;
        if (!Number.isFinite(elapsed) || elapsed <= 0) {
            throw new Error('Language benchmark returned an invalid duration.');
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
        medianCasesPerSecond: protocol.caseCount / (medianMs / 1_000)
    });
}
