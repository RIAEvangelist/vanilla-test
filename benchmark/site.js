import { languageTimingContract } from './language-contract.js';

const state = document.querySelector('[data-benchmark-state]');
const machine = document.querySelector('[data-benchmark-machine]');
const provenance = document.querySelector('[data-benchmark-provenance]');
const languageBenchmarkState = document.querySelector('[data-language-benchmark-state]');
const languageBenchmarkResults = document.querySelector('[data-language-benchmark-results]');
const scalingState = document.querySelector('[data-scaling-state]');
const scalingProvenance = document.querySelector('[data-scaling-provenance]');
const scalingBody = document.querySelector('[data-scaling-points]');
const rustState = document.querySelector('[data-rust-benchmark-state]');
const rustResults = document.querySelector('[data-rust-benchmark-results]');
const rustLive = {
    button: document.querySelector('[data-rust-wasm-benchmark-run]'),
    state: document.querySelector('[data-rust-wasm-benchmark-state]'),
    samples: document.querySelector('[data-rust-wasm-benchmark-samples]'),
    median: document.querySelector('[data-rust-wasm-benchmark-median]'),
    throughput: document.querySelector('[data-rust-wasm-benchmark-throughput]')
};
const javascriptLive = {
    button: document.querySelector('[data-javascript-browser-benchmark-run]'),
    state: document.querySelector('[data-javascript-browser-benchmark-state]'),
    samples: document.querySelector('[data-javascript-browser-benchmark-samples]'),
    median: document.querySelector('[data-javascript-browser-benchmark-median]'),
    throughput: document.querySelector('[data-javascript-browser-benchmark-throughput]')
};
const csharpState = document.querySelector('[data-csharp-benchmark-state]');
const csharpResults = document.querySelector('[data-csharp-benchmark-results]');
const csharpLive = {
    button: document.querySelector('[data-csharp-wasm-benchmark-run]'),
    state: document.querySelector('[data-csharp-wasm-benchmark-state]'),
    samples: document.querySelector('[data-csharp-wasm-benchmark-samples]'),
    median: document.querySelector('[data-csharp-wasm-benchmark-median]'),
    throughput: document.querySelector('[data-csharp-wasm-benchmark-throughput]')
};
const dialog = document.querySelector('[data-source-dialog]');
const sourceCode = dialog?.querySelector('[data-source-code]');
const sourceTitle = dialog?.querySelector('[data-source-title]');
const sourceStatus = dialog?.querySelector('[data-source-status]');
const sourceLink = dialog?.querySelector('[data-source-github]');
let benchmark;
let currentSource = '';
let javascriptBenchmarkPromise;
let javascriptBrowserRunPromise;
let rustBenchmarkPromise;
let rustWasmRunPromise;
let csharpBenchmarkPromise;
let csharpWasmRunPromise;

function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function duration(milliseconds) {
    if (!Number.isFinite(milliseconds)) return '—';
    return milliseconds >= 1_000 ? `${(milliseconds / 1_000).toFixed(2)} s` : `${milliseconds.toFixed(1)} ms`;
}

function throughput(value) {
    if (!Number.isFinite(value)) return '—';
    return `${Math.round(value).toLocaleString()} /s`;
}

function preciseDuration(milliseconds) {
    if (!Number.isFinite(milliseconds)) return '—';
    return `${milliseconds.toFixed(3)} ms`;
}

function casesPerSecond(value) {
    if (!Number.isFinite(value)) return '—';
    return `${Math.round(value).toLocaleString()} cases/s`;
}

function bytes(value) {
    if (!Number.isFinite(value)) return '—';
    return `${(value / (1024 ** 3)).toFixed(2)} GiB`;
}

function memorySize(value) {
    if (!Number.isFinite(value)) return '—';
    return `${(value / (1024 ** 2)).toFixed(0)} MiB`;
}

function renderMachine(value) {
    machine.replaceChildren();
    const fields = [
        ['Machine', value.model],
        ['CPU', `${value.cpu.model} · ${value.cpu.logicalCores} logical cores`],
        ['Memory', bytes(value.memory.totalBytes)],
        ['Operating system', `${value.os.version} · ${value.os.release} · ${value.os.architecture}`],
        ['Node / V8', `${value.node.version} · V8 ${value.node.v8}`],
        ['Chrome / V8', `${value.chrome?.product ?? 'not run'} · V8 ${value.chrome?.jsVersion ?? 'not run'}`],
        ['Power / affinity', `${value.powerPlan} · ${value.affinity}`]
    ];
    for (const [label, content] of fields) {
        const item = element('div', 'benchmark-machine__item');
        item.append(element('span', '', label), element('strong', '', content));
        machine.append(item);
    }
}

function renderLane(lane, value) {
    const body = document.querySelector(`[data-benchmark-lane="${lane}"]`);
    body.replaceChildren();
    const entries = [...(value?.entries ?? [])].sort((left, right) => left.summary.coldWall.medianMs - right.summary.coldWall.medianMs);
    for (const [index, entry] of entries.entries()) {
        const row = document.createElement('tr');
        const runner = document.createElement('th');
        runner.scope = 'row';
        const name = element('span', 'benchmark-runner', `${index + 1}. ${entry.name}`);
        const detail = element('small', '', `${entry.version} · ${entry.kind === 'subject' ? 'subject' : 'richer competitor'} · ${entry.summary.verifiedSamples}/${benchmark.protocol.measuredSamples} verified`);
        runner.append(name, detail);
        const wall = element('td', 'metric-value', duration(entry.summary.coldWall.medianMs));
        wall.append(element('small', '', `range ${duration(entry.summary.coldWall.minimumMs)}–${duration(entry.summary.coldWall.maximumMs)}`));
        const pipeline = element('td', '', duration(entry.summary.pipeline.medianMs));
        const runnerPhase = element('td', '', duration(entry.summary.runner.medianMs));
        const rate = element('td', '', throughput(entry.summary.coldWall.medianCasesPerSecond));
        const memory = element('td', '', memorySize(entry.summary.peakMemoryBytes));
        row.append(runner, wall, pipeline, runnerPhase, rate, memory);
        body.append(row);
    }
    if (entries.length === 0) {
        const row = document.createElement('tr');
        const cell = element('td', '', 'This runtime lane was not included in the published run.');
        cell.colSpan = 6;
        row.append(cell);
        body.append(row);
    }
}

function renderScaling(value) {
    scalingBody.replaceChildren();
    const [baseline, candidate] = value.series;
    for (const [index, candidatePoint] of candidate.points.entries()) {
        const baselinePoint = baseline.points[index];
        if (baselinePoint.caseCount !== candidatePoint.caseCount) {
            throw new Error('Scaling series case counts do not align.');
        }
        const row = document.createElement('tr');
        const cases = document.createElement('th');
        cases.scope = 'row';
        cases.textContent = candidatePoint.caseCount.toLocaleString();
        const measurement = (point) => {
            const cell = element('td', 'metric-value', duration(point.summary.medianMs));
            cell.append(element('small', '', `range ${duration(point.summary.minimumMs)}–${duration(point.summary.maximumMs)}`));
            return cell;
        };
        const baselinePerCase = element('td', '', `${((baselinePoint.summary.medianMs / baselinePoint.caseCount) * 1_000).toFixed(2)} µs`);
        const candidatePerCase = element('td', '', `${((candidatePoint.summary.medianMs / candidatePoint.caseCount) * 1_000).toFixed(2)} µs`);
        const improvement = element('td', '', `${(baselinePoint.summary.medianMs / candidatePoint.summary.medianMs).toFixed(1)}×`);
        row.append(cases, measurement(baselinePoint), measurement(candidatePoint), baselinePerCase, candidatePerCase, improvement);
        scalingBody.append(row);
    }
}

const timingContractId = languageTimingContract.timingContractId;
const logicalWorkloadId = languageTimingContract.logicalWorkloadId;
const languageWorkload = Object.freeze({
    offset: 17,
    mask: 1_515_870_810,
    checksumSeed: 2_166_136_261,
    checksumPrime: 16_777_619,
    expectedChecksum: 1_910_647_429
});

function validateLanguageBenchmark(value, label, language) {
    const protocol = value?.protocol;
    if (value?.schemaVersion !== 3 || value.publishable !== true
        || value.source?.dirty !== false || !value.lanes || !value.machine) {
        throw new Error(`${label} benchmark data has an unsupported schema.`);
    }
    if (protocol.id !== `${language}-million-sync-pass-lifecycle-v3`
        || protocol.timingContractId !== timingContractId
        || protocol.logicalWorkloadId !== logicalWorkloadId
        || protocol.caseCount !== 1_000_000 || protocol.batchSize !== 1_000
        || protocol.batchCount !== 1_000 || protocol.warmups !== 1
        || protocol.measuredSamples !== 5
        || protocol.boundary !== languageTimingContract.boundary
        || JSON.stringify(protocol.workload) !== JSON.stringify(languageWorkload)) {
        throw new Error(`${label} benchmark data does not describe the equivalent one-million-case protocol.`);
    }
    for (const name of ['native', 'browser']) {
        const lane = value.lanes[name];
        if (!lane || !Array.isArray(lane.samplesMs)
            || lane.samplesMs.length !== protocol.measuredSamples
            || lane.samplesMs.some((sample) => !Number.isFinite(sample) || sample <= 0)
            || !Number.isFinite(lane.result?.medianMs) || lane.result.medianMs <= 0
            || !Number.isFinite(lane.result?.medianCasesPerSecond)
            || lane.result.medianCasesPerSecond <= 0) {
            throw new Error(`${label} ${name} benchmark data is incomplete.`);
        }
        const sorted = [...lane.samplesMs].sort((left, right) => left - right);
        if (sorted[Math.floor(sorted.length / 2)] !== lane.result.medianMs) {
            throw new Error(`${label} ${name} benchmark median does not match its raw samples.`);
        }
        if (Math.round(protocol.caseCount / (lane.result.medianMs / 1_000))
            !== lane.result.medianCasesPerSecond) {
            throw new Error(`${label} ${name} benchmark throughput does not match its median.`);
        }
        const timing = lane.timing;
        if (timing?.timingContractId !== timingContractId
            || timing.processStartupIncluded !== false
            || timing.browserStartupIncluded !== false
            || timing.pageStartupIncluded !== false
            || timing.hostInitializationIncluded !== false
            || timing.moduleLoadingIncluded !== false
            || timing.initialModuleCompilationIncluded !== false
            || timing.instantiationIncluded !== false
            || timing.runtimeInitializationIncluded !== false
            || timing.runnerEntryResolutionIncluded !== false
            || timing.runnerEntryInvocationIncluded !== true
            || timing.runtimeManagedWorkIncluded !== true
            || timing.warmupIncluded !== false
            || timing.coverageIncluded !== false
            || timing.memoryInstrumentationIncluded !== false
            || timing.reportEncodingIncluded !== false
            || timing.reportFileIoIncluded !== false
            || timing.teardownIncluded !== false
            || timing.hostReusedAcrossSamples !== true
            || timing.runtimeReusedAcrossSamples !== true
            || timing.freshWorkloadPerSample !== true) {
            throw new Error(`${label} ${name} benchmark does not use the shared timing contract.`);
        }
    }
    return value;
}

function validateJavascriptBenchmark(value) {
    return validateLanguageBenchmark(value, 'JavaScript', 'javascript');
}

function validateRustBenchmark(value) {
    return validateLanguageBenchmark(value, 'Rust', 'rust');
}

function validateCsharpBenchmark(value) {
    return validateLanguageBenchmark(value, 'C#', 'csharp');
}

function loadJavascriptBenchmark() {
    javascriptBenchmarkPromise ??= fetch('../data/javascript-benchmark.json', { cache: 'no-store' })
        .then((response) => {
            if (!response.ok) throw new Error(`JavaScript benchmark data request returned ${response.status}.`);
            return response.json();
        })
        .then(validateJavascriptBenchmark);
    return javascriptBenchmarkPromise;
}

function liveProtocolMatches(result, data) {
    return result?.protocol?.timingContractId === data.protocol.timingContractId
        && result.protocol.logicalWorkloadId === data.protocol.logicalWorkloadId
        && result.protocol.caseCount === data.protocol.caseCount
        && result.protocol.batchSize === data.protocol.batchSize
        && result.protocol.batchCount === data.protocol.batchCount
        && result.protocol.warmups === data.protocol.warmups
        && result.protocol.measuredSamples === data.protocol.measuredSamples
        && result.samplesMs.length === data.protocol.measuredSamples;
}

function renderLanguageBenchmarkOverview(records) {
    languageBenchmarkResults?.replaceChildren();
    for (const [language, value] of records) {
        for (const laneName of ['native', 'browser']) {
            const lane = value.lanes[laneName];
            const row = document.createElement('tr');
            const runtime = document.createElement('th');
            runtime.scope = 'row';
            runtime.append(
                element('span', 'benchmark-runner', `${language} · ${laneName}`),
                element('small', '', lane.runtime.label)
            );
            const samples = element('td', '', lane.samplesMs.map((sample) => preciseDuration(sample)).join(', '));
            const median = element('td', 'metric-value', preciseDuration(lane.result.medianMs));
            const rate = element('td', '', casesPerSecond(lane.result.medianCasesPerSecond));
            row.append(runtime, samples, median, rate);
            languageBenchmarkResults?.append(row);
        }
    }
    const generated = new Date(records[0][1].generatedAt);
    const commit = records[0][1].source.commit.slice(0, 12);
    const sharedMachine = records[0][1].machine;
    if (languageBenchmarkState) {
        languageBenchmarkState.textContent = `One timing contract · commit ${commit} · ${sharedMachine.model} · ${sharedMachine.cpu.model} · ${generated.toLocaleString()}`;
    }
}

function setJavascriptLiveState(state, message) {
    document.documentElement.dataset.javascriptBrowserBenchmark = state;
    if (javascriptLive.state) javascriptLive.state.textContent = message;
}

async function executeJavascriptBenchmark() {
    const [data, browserBenchmark] = await Promise.all([
        loadJavascriptBenchmark(),
        import('./javascript-lifecycle.js')
    ]);
    const result = await browserBenchmark.runJavascriptBenchmark();
    if (!liveProtocolMatches(result, data)) {
        throw new Error('JavaScript live benchmark protocol does not match published provenance.');
    }
    if (javascriptLive.samples) javascriptLive.samples.textContent = result.samplesMs.map((sample) => preciseDuration(sample)).join(', ');
    if (javascriptLive.median) javascriptLive.median.textContent = preciseDuration(result.medianMs);
    if (javascriptLive.throughput) javascriptLive.throughput.textContent = casesPerSecond(result.medianCasesPerSecond);
    setJavascriptLiveState('passed', `Passed · ${data.protocol.caseCount.toLocaleString()} JavaScript cases · one warmup and five measured samples in this initialized page.`);
}

function runJavascriptBenchmark() {
    if (javascriptBrowserRunPromise) return javascriptBrowserRunPromise;
    setJavascriptLiveState('running', 'Running one warmup and five measured samples…');
    if (javascriptLive.button) {
        javascriptLive.button.disabled = true;
        javascriptLive.button.setAttribute('aria-busy', 'true');
    }
    javascriptBrowserRunPromise = executeJavascriptBenchmark()
        .catch((error) => {
            setJavascriptLiveState('failed', `Failed · ${error?.message || String(error)}`);
        })
        .finally(() => {
            if (javascriptLive.button) {
                javascriptLive.button.disabled = false;
                javascriptLive.button.removeAttribute('aria-busy');
            }
            javascriptBrowserRunPromise = undefined;
        });
    return javascriptBrowserRunPromise;
}

function loadRustBenchmark() {
    rustBenchmarkPromise ??= fetch('../data/rust-benchmark.json', { cache: 'no-store' })
        .then((response) => {
            if (!response.ok) throw new Error(`Rust benchmark data request returned ${response.status}.`);
            return response.json();
        })
        .then(validateRustBenchmark);
    return rustBenchmarkPromise;
}

function rustRuntimeLabel(name, value, lane) {
    if (lane.runtime?.label) return lane.runtime.label;
    const version = lane.runtime?.rustc?.version ?? value.machine?.rustc?.version ?? '1.85';
    if (name === 'native') return `Rust ${version} · native optimized`;
    const browser = typeof lane.runtime?.browser === 'string'
        ? lane.runtime.browser
        : lane.runtime?.browser?.product ?? lane.runtime?.browser?.name ?? 'browser';
    return `Rust ${version} · ${browser} WASM`;
}

function renderRustBenchmark(value) {
    rustResults?.replaceChildren();
    for (const name of ['native', 'browser']) {
        const lane = value.lanes[name];
        const row = document.createElement('tr');
        const runtime = document.createElement('th');
        runtime.scope = 'row';
        runtime.textContent = rustRuntimeLabel(name, value, lane);
        const workload = element(
            'td',
            '',
            `${value.protocol.caseCount.toLocaleString()} cases · ${value.protocol.batchCount.toLocaleString()} suites`
        );
        const samples = element('td', '', lane.samplesMs.map((sample) => preciseDuration(sample)).join(', '));
        const median = element('td', 'metric-value', preciseDuration(lane.result.medianMs));
        const rate = element('td', '', casesPerSecond(lane.result.medianCasesPerSecond));
        row.append(runtime, workload, samples, median, rate);
        rustResults?.append(row);
    }
    const generated = new Date(value.generatedAt);
    const commit = value.source.commit?.slice(0, 12) ?? 'unknown';
    if (rustState) {
        rustState.textContent = `${value.publishable ? 'Verified publishable run' : 'Preview run'} · ${generated.toLocaleString()} · commit ${commit}`;
    }
}

function setRustLiveState(state, message) {
    document.documentElement.dataset.rustWasmBenchmark = state;
    if (rustLive.state) rustLive.state.textContent = message;
}

async function executeRustBenchmark() {
    const [data, browserBenchmark] = await Promise.all([
        loadRustBenchmark(),
        import('./rust-lifecycle.js')
    ]);
    const result = await browserBenchmark.runRustBrowserBenchmark('../rust/browser/vanilla-test-benchmark.wasm');
    if (!liveProtocolMatches(result, data)) {
        throw new Error('Rust live benchmark protocol does not match published provenance.');
    }
    if (rustLive.samples) rustLive.samples.textContent = result.samplesMs.map((sample) => preciseDuration(sample)).join(', ');
    if (rustLive.median) rustLive.median.textContent = preciseDuration(result.medianMs);
    if (rustLive.throughput) rustLive.throughput.textContent = casesPerSecond(result.medianCasesPerSecond);
    setRustLiveState('passed', `Passed · ${data.protocol.caseCount.toLocaleString()} Rust cases · status 0 for one warmup and five measured samples.`);
}

function runRustBenchmark() {
    if (rustWasmRunPromise) return rustWasmRunPromise;
    setRustLiveState('running', 'Running one warmup and five measured samples…');
    if (rustLive.button) {
        rustLive.button.disabled = true;
        rustLive.button.setAttribute('aria-busy', 'true');
    }
    rustWasmRunPromise = executeRustBenchmark()
        .catch((error) => {
            setRustLiveState('failed', `Failed · ${error?.message || String(error)}`);
        })
        .finally(() => {
            if (rustLive.button) {
                rustLive.button.disabled = false;
                rustLive.button.removeAttribute('aria-busy');
            }
            rustWasmRunPromise = undefined;
        });
    return rustWasmRunPromise;
}

function loadCsharpBenchmark() {
    csharpBenchmarkPromise ??= fetch('../data/csharp-benchmark.json', { cache: 'no-store' })
        .then((response) => {
            if (!response.ok) throw new Error(`C# benchmark data request returned ${response.status}.`);
            return response.json();
        })
        .then(validateCsharpBenchmark);
    return csharpBenchmarkPromise;
}

function renderCsharpBenchmark(value) {
    csharpResults?.replaceChildren();
    for (const name of ['native', 'browser']) {
        const lane = value.lanes[name];
        const row = document.createElement('tr');
        const runtime = document.createElement('th');
        runtime.scope = 'row';
        runtime.textContent = lane.runtime?.label ?? (name === 'native' ? '.NET 10 · native Release' : '.NET 10 · browser WASM');
        const workload = element(
            'td',
            '',
            `${value.protocol.caseCount.toLocaleString()} cases · ${value.protocol.batchCount.toLocaleString()} suites`
        );
        const samples = element('td', '', lane.samplesMs.map((sample) => preciseDuration(sample)).join(', '));
        const median = element('td', 'metric-value', preciseDuration(lane.result.medianMs));
        const rate = element('td', '', casesPerSecond(lane.result.medianCasesPerSecond));
        row.append(runtime, workload, samples, median, rate);
        csharpResults?.append(row);
    }
    const generated = new Date(value.generatedAt);
    const commit = value.source.commit?.slice(0, 12) ?? 'unknown';
    if (csharpState) {
        csharpState.textContent = `${value.publishable ? 'Verified publishable run' : 'Preview run'} · ${generated.toLocaleString()} · commit ${commit}`;
    }
}

function setCsharpLiveState(state, message) {
    document.documentElement.dataset.csharpWasmBenchmark = state;
    if (csharpLive.state) csharpLive.state.textContent = message;
}

async function executeCsharpBenchmark() {
    const [data, browserBenchmark] = await Promise.all([
        loadCsharpBenchmark(),
        import('../csharp/benchmark/benchmark.js')
    ]);
    const result = await browserBenchmark.runBrowserBenchmark();
    if (!liveProtocolMatches(result, data)) {
        throw new Error('C# live benchmark protocol does not match published provenance.');
    }
    if (csharpLive.samples) csharpLive.samples.textContent = result.samplesMs.map((sample) => preciseDuration(sample)).join(', ');
    if (csharpLive.median) csharpLive.median.textContent = preciseDuration(result.medianMs);
    if (csharpLive.throughput) csharpLive.throughput.textContent = casesPerSecond(result.medianCasesPerSecond);
    setCsharpLiveState('passed', `Passed · ${data.protocol.caseCount.toLocaleString()} C# cases · one warmup and five measured samples in one initialized .NET runtime.`);
}

function runCsharpBenchmark() {
    if (csharpWasmRunPromise) return csharpWasmRunPromise;
    setCsharpLiveState('running', 'Loading .NET, then running one warmup and five measured samples…');
    if (csharpLive.button) {
        csharpLive.button.disabled = true;
        csharpLive.button.setAttribute('aria-busy', 'true');
    }
    csharpWasmRunPromise = executeCsharpBenchmark()
        .catch((error) => {
            setCsharpLiveState('failed', `Failed · ${error?.message || String(error)}`);
        })
        .finally(() => {
            if (csharpLive.button) {
                csharpLive.button.disabled = false;
                csharpLive.button.removeAttribute('aria-busy');
            }
            csharpWasmRunPromise = undefined;
        });
    return csharpWasmRunPromise;
}

async function loadSource(pathname) {
    sourceTitle.textContent = pathname;
    sourceCode.textContent = 'Loading source…';
    sourceStatus.textContent = '';
    dialog.showModal();
    try {
        const response = await fetch(`./${pathname}`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`Source request returned ${response.status}.`);
        currentSource = await response.text();
        sourceCode.textContent = currentSource;
        const commit = benchmark?.source?.commit || 'main';
        sourceLink.href = `https://github.com/RIAEvangelist/vanilla-test/blob/${encodeURIComponent(commit)}/benchmark/${pathname}`;
    } catch (error) {
        currentSource = '';
        sourceCode.textContent = error?.message || String(error);
    }
}

for (const button of document.querySelectorAll('[data-benchmark-source]')) {
    button.addEventListener('click', () => void loadSource(button.dataset.benchmarkSource));
}

dialog?.querySelector('[data-source-copy]')?.addEventListener('click', async () => {
    if (!currentSource) return;
    try {
        await navigator.clipboard.writeText(currentSource);
        sourceStatus.textContent = 'Copied.';
    } catch {
        sourceStatus.textContent = 'Copy unavailable; select the source text manually.';
    }
});

try {
    const response = await fetch('../data/benchmarks.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`Benchmark data request returned ${response.status}.`);
    benchmark = await response.json();
    if (benchmark?.schemaVersion !== 1 || !benchmark.protocol || !benchmark.machine || !benchmark.lanes) {
        throw new Error('Benchmark data has an unsupported schema.');
    }
    const generated = new Date(benchmark.generatedAt);
    state.textContent = `${benchmark.publishable ? 'Verified publishable run' : 'Preview run'} · ${generated.toLocaleString()} · commit ${benchmark.source.commit.slice(0, 12)}`;
    provenance.textContent = `${benchmark.protocol.caseCount.toLocaleString()} cases · ${benchmark.protocol.measuredSamples} measured samples · commit ${benchmark.source.commit.slice(0, 12)} · lock ${benchmark.source.benchmarkLockSha256.slice(0, 12)}`;
    renderMachine(benchmark.machine);
    renderLane('node', benchmark.lanes.node);
    renderLane('browser', benchmark.lanes.browser);
} catch (error) {
    state.textContent = `Benchmark data unavailable: ${error?.message || error}`;
    provenance.textContent = 'Run npm run benchmark to generate the verified dataset.';
    for (const body of document.querySelectorAll('[data-benchmark-lane]')) {
        const row = document.createElement('tr');
        const cell = element('td', '', 'No verified benchmark data is available yet.');
        cell.colSpan = 6;
        row.append(cell);
        body.replaceChildren(row);
    }
}

try {
    const response = await fetch('../data/scaling.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`Scaling data request returned ${response.status}.`);
    const scaling = await response.json();
    if (scaling?.schemaVersion !== 1 || scaling.protocol?.id !== 'core-suite-scaling-v1'
        || !Array.isArray(scaling.series) || scaling.series.length !== 2) {
        throw new Error('Scaling data has an unsupported schema.');
    }
    const generated = new Date(scaling.generatedAt);
    scalingState.textContent = `${scaling.publishable ? 'Verified publishable run' : 'Preview run'} · ${generated.toLocaleString()}`;
    scalingProvenance.textContent = `${scaling.protocol.measuredSamples} measured samples · baseline ${scaling.source.baseline.tag} @ ${scaling.source.baseline.commit.slice(0, 12)} · candidate ${scaling.source.candidate.packageVersion} @ ${scaling.source.candidate.commit.slice(0, 12)}`;
    renderScaling(scaling);
} catch (error) {
    scalingState.textContent = `Scaling data unavailable: ${error?.message || error}`;
    scalingProvenance.textContent = 'Run npm run benchmark:scale to generate the verified dataset.';
    const row = document.createElement('tr');
    const cell = element('td', '', 'No verified scaling data is available yet.');
    cell.colSpan = 6;
    row.append(cell);
    scalingBody?.replaceChildren(row);
}

void Promise.all([
    loadJavascriptBenchmark(),
    loadRustBenchmark(),
    loadCsharpBenchmark()
]).then(([javascript, rust, csharp]) => {
    const records = [['JavaScript', javascript], ['Rust', rust], ['C#', csharp]];
    const commits = new Set(records.map(([, value]) => value.source.commit));
    const generated = new Set(records.map(([, value]) => value.generatedAt));
    const machines = new Set(records.map(([, value]) => JSON.stringify(value.machine)));
    if (commits.size !== 1 || generated.size !== 1 || machines.size !== 1) {
        throw new Error('Language benchmark records were not generated together from one source commit and machine.');
    }
    renderLanguageBenchmarkOverview(records);
}).catch((error) => {
    if (languageBenchmarkState) languageBenchmarkState.textContent = `Equivalent benchmark data unavailable: ${error?.message || error}`;
    const row = document.createElement('tr');
    const cell = element('td', '', 'No verified equivalent language benchmark data is available yet.');
    cell.colSpan = 4;
    row.append(cell);
    languageBenchmarkResults?.replaceChildren(row);
});

void loadRustBenchmark()
    .then(renderRustBenchmark)
    .catch((error) => {
        if (rustState) rustState.textContent = `Rust benchmark data unavailable: ${error?.message || error}`;
        const row = document.createElement('tr');
        const cell = element('td', '', 'No verified native and browser Rust data is available yet.');
        cell.colSpan = 5;
        row.append(cell);
        rustResults?.replaceChildren(row);
    });

void loadCsharpBenchmark()
    .then(renderCsharpBenchmark)
    .catch((error) => {
        if (csharpState) csharpState.textContent = `C# benchmark data unavailable: ${error?.message || error}`;
        const row = document.createElement('tr');
        const cell = element('td', '', 'No verified native and browser C# data is available yet.');
        cell.colSpan = 5;
        row.append(cell);
        csharpResults?.replaceChildren(row);
    });

javascriptLive.button?.addEventListener('click', () => void runJavascriptBenchmark());
rustLive.button?.addEventListener('click', () => void runRustBenchmark());
csharpLive.button?.addEventListener('click', () => void runCsharpBenchmark());

function runHashJavascriptBenchmark() {
    if (location.hash === '#javascript-browser-benchmark') void runJavascriptBenchmark();
}

function runHashRustBenchmark() {
    if (location.hash === '#rust-wasm-benchmark') void runRustBenchmark();
}

function runHashCsharpBenchmark() {
    if (location.hash === '#csharp-wasm-benchmark') void runCsharpBenchmark();
}

runHashJavascriptBenchmark();
runHashRustBenchmark();
runHashCsharpBenchmark();
addEventListener('hashchange', () => {
    runHashJavascriptBenchmark();
    runHashRustBenchmark();
    runHashCsharpBenchmark();
});
