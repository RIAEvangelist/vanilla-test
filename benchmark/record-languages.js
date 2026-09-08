import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { launchChrome } from '../lib/coverage/chrome-session.js';
import { languageTimingContract } from './language-contract.js';

const benchmarkRoot = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(benchmarkRoot, '..');
const browserTimeoutMs = 300_000;
const workload = Object.freeze({
    offset: 17,
    mask: 1_515_870_810,
    checksumSeed: 2_166_136_261,
    checksumPrime: 16_777_619,
    expectedChecksum: 1_910_647_429
});

function usage() {
    return `Usage: node benchmark/record-languages.js [--preview] [--skip-build]\n\n`
        + 'Build and run the equivalent JavaScript, Rust, and C# native/browser benchmark lanes.\n'
        + 'The default writes all three data records plus one immutable combined raw record.\n';
}

function parseArguments(argv) {
    const options = { preview: false, skipBuild: false, help: false };
    for (const argument of argv) {
        if (argument === '--preview') options.preview = true;
        else if (argument === '--skip-build') options.skipBuild = true;
        else if (argument === '--help') options.help = true;
        else throw new TypeError(`Unknown language benchmark option ${JSON.stringify(argument)}.`);
    }
    return Object.freeze(options);
}

function executable(name) {
    if (name === 'cargo' && process.env.CARGO) return process.env.CARGO;
    if ((name === 'cargo' || name === 'rustc') && process.platform === 'win32') {
        return path.join(os.homedir(), '.cargo', 'bin', `${name}.exe`);
    }
    if (name === 'dotnet' && process.env.DOTNET_HOST_PATH) return process.env.DOTNET_HOST_PATH;
    return name;
}

function runCommand(file, args, { environment = {}, timeoutMs = 600_000 } = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn(file, args, {
            cwd: projectRoot,
            env: { ...process.env, ...environment },
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
        });
        let stdout = '';
        let stderr = '';
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (chunk) => { stdout += chunk; });
        child.stderr.on('data', (chunk) => { stderr += chunk; });
        const timer = setTimeout(() => {
            child.kill();
            reject(new Error(`${path.basename(file)} timed out after ${timeoutMs} ms.`));
        }, timeoutMs);
        child.once('error', (error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.once('close', (code, signal) => {
            clearTimeout(timer);
            if (code === 0) resolve({ stdout, stderr });
            else reject(new Error(
                `${path.basename(file)} exited ${code ?? signal}.\n${stderr.trim() || stdout.trim()}`
            ));
        });
    });
}

function roundedSamples(samples) {
    if (!Array.isArray(samples) || samples.length !== languageTimingContract.measuredSamples) {
        throw new Error(`Expected ${languageTimingContract.measuredSamples} measured samples.`);
    }
    const values = samples.map((sample) => Number(Number(sample).toFixed(3)));
    if (values.some((sample) => !Number.isFinite(sample) || sample <= 0)) {
        throw new Error('Benchmark samples must be positive finite durations.');
    }
    return values;
}

function summarized(samples) {
    const samplesMs = roundedSamples(samples);
    const sorted = [...samplesMs].sort((left, right) => left - right);
    const medianMs = sorted[Math.floor(sorted.length / 2)];
    return Object.freeze({
        samplesMs,
        result: {
            medianMs,
            medianCasesPerSecond: Math.round(languageTimingContract.caseCount / (medianMs / 1_000))
        }
    });
}

function parseNativeOutput(output, language) {
    const samples = [...output.matchAll(/^sample_(\d+)_ms=([0-9]+(?:\.[0-9]+)?)$/gm)]
        .sort((left, right) => Number(left[1]) - Number(right[1]))
        .map((match) => Number(match[2]));
    const value = (name) => Number(output.match(new RegExp(`^${name}=([0-9]+)$`, 'm'))?.[1]);
    if (value('cases') !== languageTimingContract.caseCount
        || value('suites') !== languageTimingContract.batchCount
        || value('samples') !== languageTimingContract.measuredSamples) {
        throw new Error(`${language} native benchmark returned the wrong protocol counts.`);
    }
    return summarized(samples);
}

function validateBrowserResult(value, language) {
    const protocol = value?.protocol;
    if (protocol?.timingContractId !== languageTimingContract.timingContractId
        || protocol.logicalWorkloadId !== languageTimingContract.logicalWorkloadId
        || protocol.caseCount !== languageTimingContract.caseCount
        || protocol.batchSize !== languageTimingContract.batchSize
        || protocol.batchCount !== languageTimingContract.batchCount
        || protocol.warmups !== languageTimingContract.warmups
        || protocol.measuredSamples !== languageTimingContract.measuredSamples) {
        throw new Error(`${language} browser benchmark returned the wrong timing contract.`);
    }
    return summarized(value.samplesMs);
}

function freePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            server.close((error) => error ? reject(error) : resolve(address.port));
        });
    });
}

function waitForProcessClose(child, timeoutMs) {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    return Promise.race([
        new Promise((resolve) => child.once('close', resolve)),
        new Promise((resolve) => setTimeout(resolve, timeoutMs))
    ]);
}

async function terminateProcessTree(child) {
    if (!child.pid) return;
    if (process.platform === 'win32') {
        await new Promise((resolve) => {
            const killer = spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], {
                windowsHide: true,
                stdio: 'ignore'
            });
            killer.once('error', resolve);
            killer.once('close', resolve);
        });
    } else {
        try {
            process.kill(-child.pid, 'SIGTERM');
        } catch {}
    }
    await waitForProcessClose(child, 5_000);
    if (child.exitCode === null && child.signalCode === null) {
        if (process.platform === 'win32') child.kill('SIGKILL');
        else {
            try {
                process.kill(-child.pid, 'SIGKILL');
            } catch {}
        }
        await waitForProcessClose(child, 5_000);
    }
}

async function resolveNpxCli() {
    const candidates = [
        process.env.npm_execpath
            ? path.join(path.dirname(process.env.npm_execpath), 'npx-cli.js')
            : undefined,
        path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js')
    ].filter(Boolean);
    for (const candidate of candidates) {
        try {
            await fs.access(candidate);
            return candidate;
        } catch {}
    }
    throw new Error(
        'Could not locate npm npx-cli.js. Run this recorder through npm run benchmark:languages.'
    );
}

async function startNodeHttpServer() {
    const port = await freePort();
    const origin = `http://127.0.0.1:${port}`;
    const npx = await resolveNpxCli();
    const child = spawn(process.execPath, [
        npx,
        '--yes',
        'node-http-server@10.0.0',
        '--host', '127.0.0.1',
        '--port', String(port),
        '--root', projectRoot,
        '--no-cache'
    ], {
        cwd: projectRoot,
        env: process.env,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe']
    });
    let diagnostic = '';
    for (const stream of [child.stdout, child.stderr]) {
        stream.setEncoding('utf8');
        stream.on('data', (chunk) => { diagnostic = `${diagnostic}${chunk}`.slice(-65_536); });
    }
    let exited;
    child.once('close', (code, signal) => { exited = `exit ${code ?? signal}`; });
    for (let attempt = 0; attempt < 100; attempt += 1) {
        if (exited) throw new Error(`node-http-server stopped before it was ready (${exited}).\n${diagnostic}`);
        try {
            const response = await fetch(`${origin}/benchmark/language-runner.html`, { cache: 'no-store' });
            if (response.ok) {
                return {
                    origin,
                    close: () => terminateProcessTree(child)
                };
            }
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await terminateProcessTree(child);
    throw new Error(`node-http-server did not become ready.\n${diagnostic}`);
}

async function browserEvaluation(browser, origin, expression, language) {
    const page = await browser.createPage({ timeoutMs: browserTimeoutMs });
    try {
        await page.goto(`${origin}/benchmark/language-runner.html`, { timeoutMs: browserTimeoutMs });
        const value = await page.evaluate(expression, { timeoutMs: browserTimeoutMs });
        return validateBrowserResult(value, language);
    } finally {
        await page.close({ timeoutMs: 30_000 }).catch(() => {});
    }
}

function standardTiming(clock, extra = {}) {
    return {
        timingContractId: languageTimingContract.timingContractId,
        clock,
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
        freshWorkloadPerSample: true,
        ...extra
    };
}

function protocol(language) {
    return {
        id: `${language}-million-sync-pass-lifecycle-v3`,
        ...languageTimingContract,
        boundary: languageTimingContract.boundary,
        workload
    };
}

function packageVersion(source, pattern, file) {
    const value = source.match(pattern)?.[1]?.trim();
    if (!value) throw new Error(`Could not read the package version from ${file}.`);
    return value;
}

function parseRustc(source) {
    const field = (name) => source.match(new RegExp(`^${name}: (.+)$`, 'm'))?.[1] ?? 'not reported';
    return {
        version: source.match(/^rustc ([^ ]+)/m)?.[1] ?? 'not reported',
        commit: field('commit-hash'),
        llvm: field('LLVM version'),
        host: field('host')
    };
}

function parseDotnetRuntime(source) {
    const versions = [...source.matchAll(/^Microsoft\.NETCore\.App ([^ ]+)/gm)].map((match) => match[1]);
    return versions.filter((version) => version.startsWith('10.')).sort().at(-1) ?? 'not reported';
}

async function machineInformation(browserVersion, rustc, dotnet) {
    const cpus = os.cpus();
    let model = 'not reported';
    let powerPlan = 'not reported';
    if (process.platform === 'win32') {
        model = (await runCommand('powershell.exe', [
            '-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_ComputerSystem).Model'
        ])).stdout.trim() || model;
        const power = await runCommand('powercfg.exe', ['/getactivescheme']);
        powerPlan = power.stdout.match(/\(([^)]+)\)/)?.[1] ?? power.stdout.replace(/\s+/g, ' ').trim();
    }
    return {
        model,
        os: {
            name: os.version(),
            release: os.release(),
            architecture: os.arch()
        },
        cpu: {
            model: cpus[0]?.model?.trim() || 'not reported',
            logicalCores: cpus.length
        },
        memoryBytes: os.totalmem(),
        powerPlan,
        node: { version: process.version, architecture: process.arch, v8: process.versions.v8 },
        rustc,
        dotnet,
        chrome: browserVersion
    };
}

async function sourceInformation() {
    const git = executable('git');
    const commit = (await runCommand(git, ['rev-parse', 'HEAD'])).stdout.trim();
    const status = (await runCommand(git, ['status', '--porcelain'])).stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .filter((line) => !line.slice(3).replaceAll('\\', '/').startsWith('.codex-locks/'));
    return { commit, dirty: status.length > 0 };
}

function record({ generatedAt, language, source, machine, native, browser, runtime }) {
    return {
        schemaVersion: 3,
        generatedAt,
        publishable: !source.dirty,
        source,
        protocol: protocol(language),
        machine,
        lanes: {
            native: {
                runtime: runtime.native,
                timing: standardTiming(runtime.nativeClock),
                ...native
            },
            browser: {
                runtime: runtime.browser,
                timing: standardTiming('performance.now()'),
                ...browser
            }
        }
    };
}

async function execute(options) {
    const cargo = executable('cargo');
    const dotnet = executable('dotnet');
    const rustEnvironment = { RUSTUP_TOOLCHAIN: '1.85.0' };
    const rustBrowserDirectory = path.join(projectRoot, 'rust-browser');
    const csharpBrowserDirectory = path.join(projectRoot, 'csharp-benchmark');

    if (!options.skipBuild) {
        console.error('Building Rust browser benchmark…');
        await runCommand(cargo, [
            'run', '--bin', 'cargo-vanilla-test', '--', '--browser', '--bench', 'lifecycle',
            '--out-dir', rustBrowserDirectory
        ], { environment: rustEnvironment });
        console.error('Building C# browser benchmark…');
        await runCommand(dotnet, [
            'run', '--project', 'dotnet/tools/VanillaTest.Tool/VanillaTest.Tool.csproj',
            '--configuration', 'Release', '--', '--browser', '--bench',
            '--project', path.join(projectRoot, 'dotnet/benchmarks/VanillaTest.Benchmarks/VanillaTest.Benchmarks.csproj'),
            '--out-dir', csharpBrowserDirectory
        ], { environment: { DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' } });
    }

    console.error('Running equivalent native lanes…');
    const javascriptNative = parseNativeOutput(
        (await runCommand(process.execPath, ['benchmark/javascript-native.js'])).stdout,
        'JavaScript'
    );
    const rustNative = parseNativeOutput(
        (await runCommand(cargo, ['bench', '--bench', 'lifecycle'], { environment: rustEnvironment })).stdout,
        'Rust'
    );
    const csharpNative = parseNativeOutput(
        (await runCommand(dotnet, [
            'run', '--project', 'dotnet/benchmarks/VanillaTest.Benchmarks/VanillaTest.Benchmarks.csproj',
            '--configuration', 'Release'
        ], { environment: { DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' } })).stdout,
        'C#'
    );

    console.error('Running equivalent browser lanes in one initialized Chrome host…');
    const server = await startNodeHttpServer();
    const browserHost = await launchChrome({ timeoutMs: 30_000 });
    let javascriptBrowser;
    let rustBrowser;
    let csharpBrowser;
    try {
        console.error('  JavaScript · Chrome');
        javascriptBrowser = await browserEvaluation(browserHost, server.origin, `
            import('/benchmark/javascript-lifecycle.js').then((module) => module.runJavascriptBenchmark())
        `, 'JavaScript');
        console.error('  Rust · Chrome WebAssembly');
        rustBrowser = await browserEvaluation(browserHost, server.origin, `
            import('/benchmark/rust-lifecycle.js').then((module) =>
                module.runRustBrowserBenchmark('/rust-browser/vanilla-test-benchmark.wasm'))
        `, 'Rust');
        console.error('  C# · Chrome WebAssembly');
        csharpBrowser = await browserEvaluation(browserHost, server.origin, `
            import('/csharp-benchmark/benchmark.js').then((module) => module.runBrowserBenchmark())
        `, 'C#');
        console.error('  Browser lanes complete');
    } finally {
        await browserHost.close().catch(() => {});
        await server.close().catch(() => {});
    }

    const [sourceBase, packageJson, cargoToml, csharpLibraryProject, csharpToolProject, rustVerbose, dotnetSdk, dotnetRuntimes] = await Promise.all([
        sourceInformation(),
        fs.readFile(path.join(projectRoot, 'package.json'), 'utf8').then(JSON.parse),
        fs.readFile(path.join(projectRoot, 'Cargo.toml'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet/src/VanillaTest/VanillaTest.csproj'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet/tools/VanillaTest.Tool/VanillaTest.Tool.csproj'), 'utf8'),
        runCommand(executable('rustc'), ['--version', '--verbose'], { environment: rustEnvironment }).then(({ stdout }) => stdout),
        runCommand(dotnet, ['--version']).then(({ stdout }) => stdout.trim()),
        runCommand(dotnet, ['--list-runtimes']).then(({ stdout }) => stdout)
    ]);
    const rustc = parseRustc(rustVerbose);
    const dotnetInfo = { sdk: dotnetSdk, runtime: parseDotnetRuntime(dotnetRuntimes) };
    const machine = await machineInformation(browserHost.version, rustc, dotnetInfo);
    const generatedAt = new Date().toISOString();
    const chromeProduct = browserHost.version.product.replace(/^Chrome\//, 'Google Chrome ');
    const javascript = record({
        generatedAt,
        language: 'javascript',
        source: {
            ...sourceBase,
            packageVersion: packageJson.version,
            harness: 'benchmark/javascript-lifecycle.js',
            browserHarness: 'benchmark/javascript-lifecycle.js'
        },
        machine,
        native: javascriptNative,
        browser: javascriptBrowser,
        runtime: {
            nativeClock: 'performance.now()',
            native: { label: `Node ${process.versions.node}`, target: `${process.platform}-${process.arch}` },
            browser: { label: `${chromeProduct} · JavaScript`, target: 'browser', browser: browserHost.version }
        }
    });
    const rustVersion = packageVersion(cargoToml, /^version\s*=\s*"([^"]+)"/m, 'Cargo.toml');
    const rust = record({
        generatedAt,
        language: 'rust',
        source: {
            ...sourceBase,
            packageVersion: rustVersion,
            harness: 'benches/lifecycle.rs',
            browserHarness: 'benchmark/rust-lifecycle.js'
        },
        machine,
        native: rustNative,
        browser: rustBrowser,
        runtime: {
            nativeClock: 'std::time::Instant',
            native: { label: `Rust ${rustc.version} · native optimized`, target: rustc.host, profile: 'bench' },
            browser: {
                label: `Rust ${rustc.version} · ${chromeProduct} WASM`,
                target: 'wasm32-unknown-unknown',
                browser: browserHost.version
            }
        }
    });
    const csharpVersion = packageVersion(csharpLibraryProject, /<Version>([^<]+)<\/Version>/, 'VanillaTest.csproj');
    const csharpToolVersion = packageVersion(csharpToolProject, /<Version>([^<]+)<\/Version>/, 'VanillaTest.Tool.csproj');
    const csharp = record({
        generatedAt,
        language: 'csharp',
        source: {
            ...sourceBase,
            packageVersion: csharpVersion,
            toolVersion: csharpToolVersion,
            harness: 'dotnet/benchmarks/VanillaTest.Benchmarks/Program.cs',
            browserHarness: 'csharp/benchmark/benchmark.js'
        },
        machine,
        native: csharpNative,
        browser: csharpBrowser,
        runtime: {
            nativeClock: 'System.Diagnostics.Stopwatch',
            native: {
                label: `.NET ${dotnetInfo.runtime} · native Release`,
                target: process.platform === 'win32' ? 'win-x64' : `${process.platform}-x64`,
                targetFramework: 'net10.0',
                coreTargetFramework: 'net8.0',
                configuration: 'Release'
            },
            browser: {
                label: `.NET ${dotnetInfo.runtime} · ${chromeProduct} WASM`,
                target: 'browser-wasm',
                targetFramework: 'net10.0',
                configuration: 'Release',
                browser: browserHost.version
            }
        }
    });

    const records = { javascript, rust, csharp };
    if (options.preview) {
        process.stdout.write(`${JSON.stringify(records, null, 2)}\n`);
    } else {
        if (Object.values(records).some((value) => !value.publishable)) {
            throw new Error('Refusing to publish language benchmark records from a dirty source checkout.');
        }
        const serialized = Object.fromEntries(Object.entries(records).map(([name, value]) => [
            name,
            `${JSON.stringify(value, null, 2)}\n`
        ]));
        const stamp = generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
        const raw = `${JSON.stringify({
            schemaVersion: 1,
            generatedAt,
            timingContractId: languageTimingContract.timingContractId,
            records
        }, null, 2)}\n`;
        await Promise.all([
            fs.writeFile(path.join(projectRoot, 'data/javascript-benchmark.json'), serialized.javascript, 'utf8'),
            fs.writeFile(path.join(projectRoot, 'data/rust-benchmark.json'), serialized.rust, 'utf8'),
            fs.writeFile(path.join(projectRoot, 'data/csharp-benchmark.json'), serialized.csharp, 'utf8'),
            fs.writeFile(path.join(benchmarkRoot, 'results', `languages-${stamp}.json`), raw, 'utf8')
        ]);
        console.error('Published equivalent JavaScript, Rust, and C# benchmark records.');
    }
    return records;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
    try {
        const options = parseArguments(process.argv.slice(2));
        if (options.help) process.stdout.write(usage());
        else await execute(options);
    } catch (error) {
        console.error(error?.stack || error);
        process.exitCode = 1;
    }
}

export { execute, parseArguments, parseNativeOutput, summarized, validateBrowserResult };
