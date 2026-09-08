import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
    benchmarkProtocol,
    languageTimingContract,
    measurePipelines
} from '../benchmark/language-contract.js';
import {
    prepareJavascriptPipeline,
    runJavascriptBenchmark
} from '../benchmark/javascript-lifecycle.js';
import { expectedChecksum } from '../benchmark/workload.js';
import {
    parseArguments,
    parseNativeOutput,
    validateBrowserResult
} from '../benchmark/record-languages.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const recordFiles = Object.freeze({
    javascript: 'javascript-benchmark.json',
    rust: 'rust-benchmark.json',
    csharp: 'csharp-benchmark.json'
});

test('language timing contract fixes one initialized-runtime boundary', async () => {
    assert.equal(languageTimingContract.timingContractId, 'initialized-runtime-one-warmup-five-pipelines-v1');
    assert.equal(languageTimingContract.logicalWorkloadId, 'million-sync-pass-1000x1000-v1');
    assert.equal(languageTimingContract.caseCount, 1_000_000);
    assert.equal(languageTimingContract.batchSize, 1_000);
    assert.equal(languageTimingContract.batchCount, 1_000);
    assert.equal(languageTimingContract.warmups, 1);
    assert.equal(languageTimingContract.measuredSamples, 5);
    assert.match(languageTimingContract.boundary, /final aggregate validation/);
    assert.match(languageTimingContract.boundary, /coverage.*excluded/);

    const protocol = benchmarkProtocol({ caseCount: 101, batchSize: 17, warmups: 1, measuredSamples: 2 });
    let calls = 0;
    let clock = 0;
    const result = await measurePipelines(
        () => { calls += 1; clock += 3; },
        { protocol, clock: () => clock }
    );
    assert.equal(calls, 3);
    assert.deepEqual(result.samplesMs, [3, 3]);
    assert.equal(result.medianMs, 3);
    assert.throws(() => benchmarkProtocol({ warmups: 0 }), /positive safe integer/);
});

test('JavaScript native and browser code share the instrument-free lifecycle pipeline', async () => {
    const protocol = benchmarkProtocol({ caseCount: 101, batchSize: 17, warmups: 1, measuredSamples: 2 });
    const pipeline = prepareJavascriptPipeline(protocol);
    assert.deepEqual(pipeline, {
        caseCount: 101,
        batchSize: 17,
        expectedChecksum: expectedChecksum(101)
    });

    const result = await runJavascriptBenchmark({
        caseCount: 101,
        batchSize: 17,
        warmups: 1,
        measuredSamples: 2
    });
    assert.equal(result.protocol.batchCount, 6);
    assert.equal(result.samplesMs.length, 2);
    assert.ok(result.samplesMs.every((sample) => Number.isFinite(sample) && sample > 0));
    assert.ok(result.medianCasesPerSecond > 0);
});

test('language recorder validates native and browser results before publication', () => {
    assert.deepEqual(parseArguments(['--preview', '--skip-build']), {
        preview: true,
        skipBuild: true,
        help: false
    });
    assert.throws(() => parseArguments(['--unknown']), /Unknown language benchmark option/);
    const native = parseNativeOutput(
        'sample_1_ms=1\nsample_2_ms=2\nsample_3_ms=3\nsample_4_ms=4\nsample_5_ms=5\n'
        + 'cases=1000000\nsuites=1000\nsamples=5\n',
        'JavaScript'
    );
    assert.equal(native.result.medianMs, 3);
    const browser = validateBrowserResult({
        protocol: languageTimingContract,
        samplesMs: [5, 4, 3, 2, 1]
    }, 'JavaScript');
    assert.equal(browser.result.medianMs, 3);
});

test('published language records were generated together with identical timing fields', async () => {
    const [entries, readme] = await Promise.all([
        Promise.all(Object.entries(recordFiles).map(async ([language, file]) => [
            language,
            JSON.parse(await fs.readFile(path.join(projectRoot, 'data', file), 'utf8'))
        ])),
        fs.readFile(path.join(projectRoot, 'readme.md'), 'utf8')
    ]);
    const generated = new Set(entries.map(([, record]) => record.generatedAt));
    const commits = new Set(entries.map(([, record]) => record.source.commit));
    const machines = new Set(entries.map(([, record]) => JSON.stringify(record.machine)));
    assert.equal(generated.size, 1);
    assert.equal(commits.size, 1);
    assert.equal(machines.size, 1);

    for (const [language, record] of entries) {
        assert.equal(record.schemaVersion, 3);
        assert.equal(record.publishable, true);
        assert.equal(record.source.dirty, false);
        assert.match(record.source.commit, /^[0-9a-f]{40}$/);
        assert.equal(record.protocol.id, `${language}-million-sync-pass-lifecycle-v3`);
        assert.equal(record.protocol.timingContractId, languageTimingContract.timingContractId);
        assert.equal(record.protocol.logicalWorkloadId, languageTimingContract.logicalWorkloadId);
        assert.equal(record.protocol.caseCount, languageTimingContract.caseCount);
        assert.equal(record.protocol.batchSize, languageTimingContract.batchSize);
        assert.equal(record.protocol.batchCount, languageTimingContract.batchCount);
        assert.equal(record.protocol.warmups, languageTimingContract.warmups);
        assert.equal(record.protocol.measuredSamples, languageTimingContract.measuredSamples);
        assert.equal(record.protocol.boundary, languageTimingContract.boundary);
        assert.deepEqual(record.protocol.workload, {
            offset: 17,
            mask: 1_515_870_810,
            checksumSeed: 2_166_136_261,
            checksumPrime: 16_777_619,
            expectedChecksum: 1_910_647_429
        });
        for (const laneName of ['native', 'browser']) {
            const lane = record.lanes[laneName];
            assert.equal(lane.samplesMs.length, languageTimingContract.measuredSamples);
            const sorted = [...lane.samplesMs].sort((left, right) => left - right);
            assert.equal(sorted[Math.floor(sorted.length / 2)], lane.result.medianMs);
            assert.equal(
                lane.result.medianCasesPerSecond,
                Math.round(record.protocol.caseCount / (lane.result.medianMs / 1_000))
            );
            const median = lane.result.medianMs.toLocaleString('en-US', {
                minimumFractionDigits: 3,
                maximumFractionDigits: 3
            });
            assert.ok(readme.includes(`${median} ms`));
            assert.ok(readme.includes(`${lane.result.medianCasesPerSecond.toLocaleString('en-US')} cases/s`));
            assert.deepEqual({
                contract: lane.timing.timingContractId,
                processStartupIncluded: lane.timing.processStartupIncluded,
                browserStartupIncluded: lane.timing.browserStartupIncluded,
                pageStartupIncluded: lane.timing.pageStartupIncluded,
                hostInitializationIncluded: lane.timing.hostInitializationIncluded,
                moduleLoadingIncluded: lane.timing.moduleLoadingIncluded,
                initialModuleCompilationIncluded: lane.timing.initialModuleCompilationIncluded,
                instantiationIncluded: lane.timing.instantiationIncluded,
                runtimeInitializationIncluded: lane.timing.runtimeInitializationIncluded,
                runnerEntryResolutionIncluded: lane.timing.runnerEntryResolutionIncluded,
                runnerEntryInvocationIncluded: lane.timing.runnerEntryInvocationIncluded,
                runtimeManagedWorkIncluded: lane.timing.runtimeManagedWorkIncluded,
                warmupIncluded: lane.timing.warmupIncluded,
                coverageIncluded: lane.timing.coverageIncluded,
                memoryInstrumentationIncluded: lane.timing.memoryInstrumentationIncluded,
                reportEncodingIncluded: lane.timing.reportEncodingIncluded,
                reportFileIoIncluded: lane.timing.reportFileIoIncluded,
                teardownIncluded: lane.timing.teardownIncluded,
                hostReusedAcrossSamples: lane.timing.hostReusedAcrossSamples,
                runtimeReusedAcrossSamples: lane.timing.runtimeReusedAcrossSamples,
                freshWorkloadPerSample: lane.timing.freshWorkloadPerSample
            }, {
                contract: languageTimingContract.timingContractId,
                processStartupIncluded: false,
                browserStartupIncluded: false,
                pageStartupIncluded: false,
                hostInitializationIncluded: false,
                moduleLoadingIncluded: false,
                initialModuleCompilationIncluded: false,
                instantiationIncluded: false,
                runtimeInitializationIncluded: false,
                runnerEntryResolutionIncluded: false,
                runnerEntryInvocationIncluded: true,
                runtimeManagedWorkIncluded: true,
                warmupIncluded: false,
                coverageIncluded: false,
                memoryInstrumentationIncluded: false,
                reportEncodingIncluded: false,
                reportFileIoIncluded: false,
                teardownIncluded: false,
                hostReusedAcrossSamples: true,
                runtimeReusedAcrossSamples: true,
                freshWorkloadPerSample: true
            });
        }
    }

    const resultDirectory = path.join(projectRoot, 'benchmark', 'results');
    const combinedFiles = (await fs.readdir(resultDirectory))
        .filter((file) => /^languages-.+Z\.json$/.test(file))
        .sort();
    assert.ok(combinedFiles.length > 0);
    const combined = JSON.parse(await fs.readFile(
        path.join(resultDirectory, combinedFiles.at(-1)),
        'utf8'
    ));
    assert.equal(combined.schemaVersion, 1);
    assert.equal(combined.generatedAt, entries[0][1].generatedAt);
    assert.equal(combined.timingContractId, languageTimingContract.timingContractId);
    assert.deepEqual(combined.records, Object.fromEntries(entries));
});

test('language recorder uses the pinned node-http-server and one Chrome host', async () => {
    const [recorder, javascriptHarness, rustHarness, site, page, csharpBrowser] = await Promise.all([
        fs.readFile(path.join(projectRoot, 'benchmark', 'record-languages.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'benchmark', 'javascript-lifecycle.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'benchmark', 'rust-lifecycle.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'benchmark', 'site.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'benchmark', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'csharp', 'benchmark', 'benchmark.js'), 'utf8')
    ]);
    assert.match(recorder, /node-http-server@10\.0\.0/);
    assert.equal([...recorder.matchAll(/launchChrome\(/g)].length, 1);
    assert.match(recorder, /data\/javascript-benchmark\.json/);
    assert.match(recorder, /data\/rust-benchmark\.json/);
    assert.match(recorder, /data\/csharp-benchmark\.json/);
    const preparation = javascriptHarness.indexOf('const pipeline = prepareJavascriptPipeline(protocol);');
    const measurement = javascriptHarness.indexOf('return await measurePipelines(', preparation);
    assert.ok(preparation >= 0 && measurement > preparation);
    assert.equal([...rustHarness.matchAll(/new WebAssembly\.Instance/g)].length, 1);
    assert.match(rustHarness, /instance\.exports\.vanilla_test_benchmark_run_v1/);
    assert.match(site, /data-language-benchmark-results/);
    assert.match(page, /"ansi-colors-es6": "\.\.\/node_modules\/ansi-colors-es6\/index\.js"/);
    assert.match(page, /"strong-type": "\.\.\/node_modules\/strong-type\/index\.js"/);
    assert.match(csharpBrowser, /timingContractId: 'initialized-runtime-one-warmup-five-pipelines-v1'/);
});
