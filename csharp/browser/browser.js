const root = document.documentElement;
const result = document.querySelector('[data-csharp-browser-result]');
const score = document.querySelector('[data-csharp-browser-score]');
const checks = document.querySelector('[data-csharp-browser-checks]');
const output = document.querySelector('[data-csharp-browser-console]');
const records = [];
const consoleLines = [];

function writeOutput(values) {
    const line = values.map((value) => {
        if (typeof value === 'string') return value;
        try { return JSON.stringify(value); } catch { return String(value); }
    }).join(' ');
    consoleLines.push(line);
    if (output) output.textContent = `${consoleLines.join('\n')}\n`;
}

for (const level of ['log', 'info', 'warn', 'error']) {
    const original = console[level].bind(console);
    console[level] = (...values) => {
        writeOutput(values);
        original(...values);
    };
}

function record(status, name, detail = '') {
    records.push({ status, name, detail });
    if (!checks) return;
    const item = document.createElement('li');
    item.dataset.checkStatus = status;
    item.textContent = `${status === 'passed' ? 'PASS' : 'FAIL'} · ${name}${detail ? ` — ${detail}` : ''}`;
    checks.append(item);
}

function visible(element) {
    return element.getClientRects().length > 0;
}

function runSiteChecks() {
    for (const element of document.querySelectorAll('[data-csharp-browser-site-check]')) {
        const name = element.dataset.csharpBrowserSiteCheck;
        const expected = element.dataset.csharpBrowserExpected;
        const actual = element.innerText.trim();
        const matches = visible(element) && (expected === undefined || actual === expected);
        record(matches ? 'passed' : 'failed', name, matches ? actual : `expected ${expected ?? 'visible content'}, received ${actual || 'nothing'}`);
    }

    const target = document.querySelector('[data-csharp-browser-target]')?.textContent.trim();
    record(target === 'browser-wasm' ? 'passed' : 'failed', 'canonical .NET browser target is visible', target ?? 'missing');
}

function summary() {
    const text = consoleLines.join('\n');
    const total = Number(text.match(/\btotal:\s*(\d+)/i)?.[1]);
    const succeeded = Number(text.match(/\bsucceeded:\s*(\d+)/i)?.[1]);
    const failed = Number(text.match(/\bfailed:\s*(\d+)/i)?.[1]);
    return {
        total: Number.isFinite(total) ? total : undefined,
        succeeded: Number.isFinite(succeeded) ? succeeded : undefined,
        failed: Number.isFinite(failed) ? failed : undefined
    };
}

async function run() {
    runSiteChecks();

    try {
        const { dotnet } = await import('./_framework/dotnet.js');
        record('passed', '.NET WebAssembly runtime bundle imports');

        const queryArguments = new URLSearchParams(location.search).getAll('arg');
        const applicationArguments = queryArguments.length > 0
            ? queryArguments
            : ['--output', 'Detailed'];
        const { runMain } = await dotnet
            .withApplicationArguments(...applicationArguments)
            .create();
        const exitCode = await runMain();
        globalThis.vanillaTestExitCode = exitCode;

        const tests = summary();
        const testsPassed = exitCode === 0
            && tests.total !== undefined
            && tests.total > 0
            && tests.succeeded === tests.total
            && tests.failed === 0;
        record(
            testsPassed ? 'passed' : 'failed',
            'existing C# MSTest inventory executes once',
            tests.total === undefined ? `exit ${exitCode}; summary unavailable` : `${tests.succeeded}/${tests.total} passed; exit ${exitCode}`);

        const browserFailures = records.filter((item) => item.status === 'failed').length;
        const ok = browserFailures === 0;
        root.dataset.csharpBrowser = ok ? 'passed' : 'failed';
        if (result) result.textContent = ok ? 'C# browser tests passed.' : `${browserFailures} browser check(s) failed.`;
        if (score) {
            const testScore = tests.total === undefined ? '?/? C# tests' : `${tests.succeeded}/${tests.total} C# tests`;
            score.textContent = `${testScore} · ${records.length - browserFailures}/${records.length} browser checks`;
        }
        document.title = `${ok ? 'PASS' : 'FAIL'} · C# browser tests`;
    } catch (error) {
        const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        record('failed', 'C# browser harness completes', detail);
        root.dataset.csharpBrowser = 'failed';
        if (result) result.textContent = `C# browser harness failed: ${detail}`;
        if (score) score.textContent = `${records.filter((item) => item.status === 'passed').length}/${records.length} browser checks`;
        document.title = 'FAIL · C# browser tests';
        console.error(error);
    }
}

run();
