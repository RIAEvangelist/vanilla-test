import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseAnsi } from '../assets/ansi-console.js';
import { HELP, main, parseArguments } from '../lib/coverage/cli.js';
import {
    buildChromeLaunchArguments,
    chromeNoSandboxFromEnvironment
} from '../lib/coverage/chrome-session.js';
import { isCoverageRequestAllowed } from '../lib/coverage/chrome.js';
import { loadConfig, packagePathFromModule } from '../lib/coverage/config.js';
import { createIncludeMatcher, globToRegExp, toPosix } from '../lib/coverage/glob.js';
import { createHarness } from '../lib/coverage/harness.js';
import { getThresholdFailures } from '../lib/coverage/native-report.js';
import { runNodeCoverage } from '../lib/coverage/node.js';
import { selectRun, summarizeResult, validateResult } from '../lib/coverage/result.js';
import { startServer } from '../lib/coverage/server.js';
import { mergeV8ScriptCoverage } from '../lib/coverage/v8-merge.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entryRunner = path.join(projectRoot, 'lib', 'coverage', 'entry-runner.js');
const packageVersion = JSON.parse(await fs.readFile(path.join(projectRoot, 'package.json'), 'utf8')).version;

test('ANSI console parser preserves plain text without wrapper classes', () => {
    assert.deepEqual(parseAnsi('plain output'), [{ text: 'plain output', classes: [] }]);
});

test('ANSI console parser maps foreground color and reset boundaries', () => {
    assert.deepEqual(parseAnsi('\u001b[92mpass\u001b[39m plain'), [
        { text: 'pass', classes: ['ansi-fg-green-bright'] },
        { text: ' plain', classes: [] }
    ]);
});

test('ANSI console parser composes package modifiers and backgrounds', () => {
    assert.deepEqual(parseAnsi('\u001b[104m\u001b[30m\u001b[1m UNIT \u001b[22m\u001b[39m\u001b[49m'), [{
        text: ' UNIT ',
        classes: ['ansi-fg-black', 'ansi-bg-blue-bright', 'ansi-mod-bold']
    }]);
});

test('ANSI console parser drops unsupported terminal and text controls', () => {
    assert.deepEqual(parseAnsi('\u001b[2Jclean\u0007 text'), [{ text: 'clean text', classes: [] }]);
});

async function temporaryDirectory(context) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vanilla-test-tooling-'));
    context.after(() => fs.rm(directory, { recursive: true, force: true }));
    return directory;
}

function request(origin, requestPath, method = 'GET') {
    const target = new URL(origin);
    return new Promise((resolve, reject) => {
        const outgoing = http.request({
            host: target.hostname,
            port: target.port,
            path: requestPath,
            method
        }, (response) => {
            const chunks = [];
            response.on('data', (chunk) => chunks.push(chunk));
            response.on('end', () => resolve({
                status: response.statusCode,
                headers: response.headers,
                body: Buffer.concat(chunks).toString('utf8')
            }));
        });
        outgoing.once('error', reject);
        outgoing.end();
    });
}

function runRunner(argumentsList, wallTimeoutMs = 3_000) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [entryRunner, ...argumentsList], {
            cwd: projectRoot,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true
        });
        let stdout = '';
        let stderr = '';
        child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
        child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
        const timer = setTimeout(() => {
            child.kill();
            reject(new Error(`Entry runner exceeded its ${wallTimeoutMs} ms test deadline.`));
        }, wallTimeoutMs);
        child.once('error', (error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.once('close', (code, signal) => {
            clearTimeout(timer);
            resolve({ code, signal, stdout, stderr });
        });
    });
}

async function runEntry(context, source, timeoutMs = 200) {
    const directory = await temporaryDirectory(context);
    const entry = path.join(directory, 'entry.mjs');
    await fs.writeFile(entry, source, 'utf8');
    return runRunner([entry, String(timeoutMs)]);
}

test('CLI argument parsing is strict and deterministic', () => {
    assert.deepEqual(parseArguments([
        'coverage', 'chrome', '--config', 'custom.json', '--chrome-path', 'chrome.exe',
        '--headed', '--timeout-ms', '250', '--help'
    ]), {
        target: 'chrome',
        config: 'custom.json',
        chromePath: 'chrome.exe',
        headed: true,
        timeoutMs: 250,
        help: true
    });
    assert.deepEqual(parseArguments(['coverage']), { target: 'all' });
    assert.throws(() => parseArguments(['coverage', '--config']), /requires a value/);
    assert.throws(() => parseArguments(['coverage', '--headed', '--headed']), /Duplicate option/);
    assert.throws(() => parseArguments(['coverage', '--unknown']), /Unknown argument/);
    assert.throws(() => parseArguments(['coverage', '--timeout-ms', '0']), /positive integer/);
    assert.throws(() => parseArguments(['coverage', '--timeout-ms', '1.5']), /positive integer/);
    assert.throws(() => parseArguments(['coverage', '--timeout-ms', '999999999999999999999']), /positive integer/);
});

test('CLI help, version, and usage errors have stable exit codes', async () => {
    const log = [];
    const errors = [];
    const originalLog = console.log;
    const originalError = console.error;
    console.log = (...values) => log.push(values.join(' '));
    console.error = (...values) => errors.push(values.join(' '));
    try {
        assert.equal(await main([]), 0);
        assert.equal(log.at(-1), HELP);
        assert.equal(await main(['--version']), 0);
        assert.equal(log.at(-1), packageVersion);
        assert.equal(await main(['coverage', '--no-such-option']), 2);
        assert.match(errors.at(-1), /Unknown argument/);
    } finally {
        console.log = originalLog;
        console.error = originalError;
    }
});

test('result selection and validation reject ambiguous failure states', () => {
    const passing = Object.freeze({ ok: true, failureCount: 0 });
    assert.equal(validateResult(passing), passing);
    assert.equal(selectRun({ default: () => 1, run: () => 2 })(), 1);
    assert.equal(selectRun({ run: () => 2 })(), 2);

    for (const value of [null, [], {}, { ok: true, failureCount: -1 }, { ok: false, failureCount: 0 }]) {
        assert.throws(() => validateResult(value, 'fixture'), /fixture/);
    }
    assert.throws(() => selectRun({}, 'fixture'), /default function or named run function/);

    assert.deepEqual(summarizeResult({
        ok: false,
        failureCount: 1,
        total: 2,
        passed: ['\u001B[32mpass\u001B[39m', 42, null],
        failed: [false, '\u001B[31mfail\u001B[39m', {}]
    }, 'node'), {
        schemaVersion: 1,
        runtime: 'node',
        ok: false,
        total: 2,
        passedCount: 1,
        failureCount: 1,
        passed: ['pass'],
        failed: ['fail']
    });
    assert.deepEqual(summarizeResult({ ok: false, failureCount: 2 }, 'chrome'), {
        schemaVersion: 1,
        runtime: 'chrome',
        ok: false,
        total: 2,
        passedCount: 0,
        failureCount: 2,
        passed: [],
        failed: []
    });
});

test('glob helpers match only positive project-relative paths', () => {
    const recursive = globToRegExp('src/**/*.js');
    assert.equal(recursive.test('src/index.js'), true);
    assert.equal(recursive.test('src/deep/module.js'), true);
    assert.equal(recursive.test('src/deep/module.css'), false);
    assert.equal(globToRegExp('test/file?.js').test('test/file1.js'), true);
    assert.equal(globToRegExp('literal/[x].js').test('literal/[x].js'), true);

    const matcher = createIncludeMatcher(projectRoot, ['index.js', 'lib/**/*.js']);
    assert.equal(matcher(path.join(projectRoot, 'index.js')), true);
    assert.equal(matcher(path.join(projectRoot, 'lib', 'coverage', 'cli.js')), true);
    assert.equal(matcher(path.resolve(projectRoot, '..', 'index.js')), false);
    assert.equal(toPosix(path.join('lib', 'coverage', 'cli.js')), 'lib/coverage/cli.js');
});

test('configuration resolves, freezes, and validates project-local inputs', async (context) => {
    const root = await temporaryDirectory(context);
    const entry = path.join(root, 'entry.js');
    const browserDependency = path.join(root, 'browser.js');
    const configPath = path.join(root, 'vanilla-test.config.json');
    await fs.writeFile(entry, 'export default () => ({ ok: true, failureCount: 0 });\n');
    await fs.writeFile(browserDependency, 'export const ready = true;\n');

    const base = {
        entry: './entry.js',
        reportsDirectory: './coverage',
        thresholds: { statements: 90, branches: 80, functions: 70, lines: 60 },
        node: { include: ['entry.js'] },
        chrome: {
            include: ['entry.js'],
            imports: { fixture: './browser.js' },
            scopes: { './': { scopedFixture: './browser.js' } },
            headless: true,
            executablePath: null
        },
        timeoutMs: 500
    };
    const write = (value) => fs.writeFile(configPath, `${JSON.stringify(value)}\n`, 'utf8');
    await write(base);

    const chromePath = path.join(root, 'chrome.exe');
    const config = loadConfig(configPath, { headed: true, timeoutMs: 750, chromePath });
    assert.equal(config.root, root);
    assert.equal(config.entry, entry);
    assert.equal(config.entryUrl, '/entry.js');
    assert.equal(config.reportsDirectory, path.join(root, 'coverage'));
    assert.equal(config.timeoutMs, 750);
    assert.deepEqual(config.thresholds, { statements: 90, branches: 80, functions: 70, lines: 60 });
    assert.deepEqual(config.node.include, ['entry.js']);
    assert.equal(config.chrome.imports.fixture, '/browser.js');
    assert.equal(config.chrome.scopes['/'].scopedFixture, '/browser.js');
    assert.equal(config.chrome.headless, false);
    assert.equal(config.chrome.executablePath, chromePath);
    assert.equal(Object.isFrozen(config), true);
    assert.equal(Object.isFrozen(config.chrome.imports), true);
    assert.equal(Object.isFrozen(config.chrome.scopes), true);
    assert.equal(Object.isFrozen(config.chrome.scopes['/']), true);
    assert.match(createHarness(config), /"imports".+"scopes"/s);
    assert.equal(packagePathFromModule(new URL('../lib/coverage/config.js', import.meta.url).href), path.join(projectRoot, 'package.json'));

    await write({ ...base, unexpected: true });
    assert.throws(() => loadConfig(configPath), /unknown key/);
    await write({ ...base, entry: '../outside.js' });
    assert.throws(() => loadConfig(configPath), /must stay inside/);
    await write({ ...base, node: { include: ['!entry.js'] } });
    assert.throws(() => loadConfig(configPath), /positive project-relative glob/);
    await write({ ...base, thresholds: { ...base.thresholds, lines: 101 } });
    assert.throws(() => loadConfig(configPath), /0 through 100/);
    await write({ ...base, chrome: { ...base.chrome, scopes: { 'https://example.test/': {} } } });
    assert.throws(() => loadConfig(configPath), /must refer to a directory inside the project/);

    const { chrome, ...nodeOnly } = base;
    await write(nodeOnly);
    assert.deepEqual(loadConfig(configPath, { target: 'node' }).node.include, ['entry.js']);
    assert.throws(() => loadConfig(configPath), /chrome must be an object/);

    const { node, ...chromeOnly } = base;
    await write(chromeOnly);
    assert.deepEqual(loadConfig(configPath, { target: 'chrome' }).chrome.include, ['entry.js']);
    assert.throws(() => loadConfig(configPath), /node must be an object/);
});

test('default browser import map preserves a consumer package dependency boundary', async (context) => {
    const root = await temporaryDirectory(context);
    const packageRoot = path.join(root, 'node_modules', 'vanilla-test');
    const nestedAnsi = path.join(packageRoot, 'node_modules', 'ansi-colors-es6');
    const rootAnsi = path.join(root, 'node_modules', 'ansi-colors-es6');
    const rootStrongType = path.join(root, 'node_modules', 'strong-type');
    await Promise.all([
        fs.mkdir(nestedAnsi, { recursive: true }),
        fs.mkdir(rootAnsi, { recursive: true }),
        fs.mkdir(rootStrongType, { recursive: true })
    ]);
    await Promise.all([
        fs.writeFile(path.join(root, 'entry.js'), 'export default () => ({ ok: true, failureCount: 0 });\n'),
        fs.writeFile(path.join(packageRoot, 'index.js'), 'export default class VanillaTest {}\n'),
        fs.writeFile(path.join(nestedAnsi, 'index.js'), 'export default {};\n'),
        fs.writeFile(path.join(rootAnsi, 'index.js'), 'throw new Error("consumer root ansi");\n'),
        fs.writeFile(path.join(rootStrongType, 'index.js'), 'export default class StrongType {}\n')
    ]);
    const configPath = path.join(root, 'vanilla-test.config.json');
    await fs.writeFile(configPath, `${JSON.stringify({
        entry: './entry.js',
        reportsDirectory: './coverage',
        thresholds: { statements: 0, branches: 0, functions: 0, lines: 0 },
        node: { include: ['entry.js'] },
        chrome: { include: ['entry.js'], imports: {}, scopes: {}, headless: true, executablePath: null }
    })}\n`);

    const config = loadConfig(configPath);
    assert.deepEqual(config.chrome.imports, {
        'vanilla-test': '/node_modules/vanilla-test/index.js',
        'ansi-colors-es6': '/node_modules/ansi-colors-es6/index.js',
        'strong-type': '/node_modules/strong-type/index.js'
    });
    assert.deepEqual(config.chrome.scopes, {
        '/node_modules/vanilla-test/': {
            'ansi-colors-es6': '/node_modules/vanilla-test/node_modules/ansi-colors-es6/index.js',
            'strong-type': '/node_modules/strong-type/index.js'
        }
    });
    assert.equal(config.chrome.imports['ansi-colors-es6'], '/node_modules/ansi-colors-es6/index.js');
    assert.notEqual(
        config.chrome.imports['ansi-colors-es6'],
        config.chrome.scopes['/node_modules/vanilla-test/']['ansi-colors-es6']
    );
});

test('JavaScript package, shared-suite, and browser-map boundaries stay explicit', async () => {
    const manifest = JSON.parse(await fs.readFile(path.join(projectRoot, 'package.json'), 'utf8'));
    assert.equal(manifest.main, 'index.js');
    assert.equal(manifest.browser, './index.js');
    assert.equal(manifest.exports['.'], './index.js');
    assert.deepEqual(manifest.dependencies, {
        'ansi-colors-es6': '5.0.0',
        'strong-type': '2.0.1'
    });

    const packageSource = await fs.readFile(path.join(projectRoot, 'index.js'), 'utf8');
    assert.match(packageSource, /import ansi from 'ansi-colors-es6';/);
    assert.match(packageSource, /import Is from 'strong-type';/);
    assert.doesNotMatch(packageSource, /from ['"]\.\.\//);

    const categories = ['unit', 'functional', 'integration', 'behavioral', 'regression'];
    for (const category of categories) {
        const source = await fs.readFile(path.join(projectRoot, 'test', 'shared', `${category}.js`), 'utf8');
        assert.match(source, /from 'vanilla-test';/);
        assert.doesNotMatch(source, /\.\.\/\.\.\/index\.js/);
    }

    const executableMaps = (source) => [...source.matchAll(
        /<script\s+type="importmap"[^>]*>([\s\S]*?)<\/script>/g
    )].map((match) => ({ index: match.index, end: match.index + match[0].length, value: JSON.parse(match[1]) }));
    const expectedPageImports = new Map([
        ['example/index.html', ['ansi-colors-es6', 'strong-type', 'vanilla-test']],
        ['test/index.html', ['ansi-colors-es6', 'strong-type', 'vanilla-test']],
        ['benchmark/index.html', ['ansi-colors-es6', 'strong-type']],
        ['benchmark/language-runner.html', ['ansi-colors-es6', 'strong-type']]
    ]);
    for (const [relative, expected] of expectedPageImports) {
        const source = await fs.readFile(path.join(projectRoot, ...relative.split('/')), 'utf8');
        const maps = executableMaps(source);
        assert.equal(maps.length, 1, `${relative} must contain one executable import map.`);
        assert.deepEqual(Object.keys(maps[0].value.imports ?? {}).sort(), expected);
        assert.doesNotMatch(JSON.stringify(maps[0].value), /"\/node_modules\//);
        const nextModule = source.indexOf('type="module"', maps[0].end);
        if (nextModule === -1) {
            assert.equal(relative, 'benchmark/language-runner.html');
        } else {
            assert.ok(nextModule > maps[0].end, `${relative} import map must precede its module scripts.`);
        }
    }

    const repositoryConfig = loadConfig(path.join(projectRoot, 'vanilla-test.config.json'), { target: 'chrome' });
    assert.deepEqual(repositoryConfig.chrome.imports, {
        'vanilla-test': '/index.js',
        'ansi-colors-es6': '/node_modules/ansi-colors-es6/index.js',
        'strong-type': '/node_modules/strong-type/index.js'
    });
    assert.deepEqual(repositoryConfig.chrome.scopes, {});

    const playgroundSource = await fs.readFile(path.join(projectRoot, 'playground', 'playground.js'), 'utf8');
    for (const specifier of ['vanilla-test', 'ansi-colors-es6', 'strong-type']) {
        assert.match(playgroundSource, new RegExp(`['"]${specifier.replaceAll('-', '\\-')}['"]`));
    }
    assert.match(playgroundSource, /scopes:\s*\{\s*\[vanillaTestUrl\]/);
    assert.ok(
        playgroundSource.indexOf('document.head.append(importMap)') < playgroundSource.indexOf('await import(sourceUrl)'),
        'Playground must append its explicit map before importing user code.'
    );

    const javascriptReadme = await fs.readFile(path.join(projectRoot, 'JAVASCRIPT.md'), 'utf8');
    const packageLock = JSON.parse(await fs.readFile(path.join(projectRoot, 'package-lock.json'), 'utf8'));
    assert.equal(packageLock.version, manifest.version);
    assert.equal(packageLock.packages[''].version, manifest.version);
    for (const [name, version] of Object.entries(manifest.dependencies)) {
        const locked = packageLock.packages[`node_modules/${name}`];
        assert.equal(locked.version, version);
        assert.match(locked.integrity, /^sha512-/);
        assert.ok(javascriptReadme.includes(locked.integrity), `${name} documented integrity is stale.`);
    }
    const documentedMaps = executableMaps(javascriptReadme);
    assert.equal(documentedMaps.length, 2);
    for (const { value } of documentedMaps) {
        assert.deepEqual(Object.keys(value.imports).sort(), ['ansi-colors-es6', 'strong-type', 'vanilla-test']);
        assert.deepEqual(Object.keys(value.scopes['./node_modules/vanilla-test/']).sort(), ['ansi-colors-es6', 'strong-type']);
    }
    assert.equal(
        documentedMaps[1].value.scopes['./node_modules/vanilla-test/']['strong-type'],
        './node_modules/vanilla-test/node_modules/strong-type/index.js'
    );

    const phrase = 'vanilla-test works with bundlers and without a bundler.';
    const contractSurfaces = [
        'readme.md',
        'JAVASCRIPT.md',
        'MIGRATION.md',
        'CHANGELOG.md',
        'index.html',
        'javascript/index.html',
        'guide/index.html',
        'example/index.html',
        'api/index.html',
        'cli/index.html',
        'playground/index.html',
        'testing/index.html',
        'coverage/index.html',
        'benchmark/index.html',
        'test/index.html'
    ];
    for (const relative of contractSurfaces) {
        const source = await fs.readFile(path.join(projectRoot, ...relative.split('/')), 'utf8');
        assert.ok(source.includes(phrase), `${relative} is missing the browser support contract.`);
    }
});

test('local coverage server serves only files inside its root', async (context) => {
    const root = await temporaryDirectory(context);
    await fs.writeFile(path.join(root, 'module.js'), 'export const answer = 42;\n', 'utf8');
    const server = await startServer(root, '<!doctype html><title>Harness</title>');
    context.after(server.close);

    const harness = await request(server.origin, '/__vanilla-test__/index.html');
    assert.equal(harness.status, 200);
    assert.match(harness.headers['content-type'], /^text\/html/);
    assert.match(harness.body, /Harness/);

    const module = await request(server.origin, '/module.js');
    assert.equal(module.status, 200);
    assert.match(module.headers['content-type'], /^text\/javascript/);
    assert.match(module.body, /answer = 42/);
    assert.equal(module.headers['cache-control'], 'no-store');
    assert.equal(module.headers['x-content-type-options'], 'nosniff');

    const head = await request(server.origin, '/module.js', 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.body, '');
    assert.equal((await request(server.origin, '/missing.js')).status, 404);
    assert.equal((await request(server.origin, '/module.js', 'POST')).status, 405);
    assert.equal((await request(server.origin, '/..%2Foutside.js')).status, 403);
    assert.equal((await request(server.origin, '/%E0%A4%A')).status, 400);
});

test('Chrome coverage permits only requests to its exact loopback origin', () => {
    const origin = 'http://127.0.0.1:43210';
    assert.equal(isCoverageRequestAllowed(`${origin}/entry.js`, origin), true);
    assert.equal(isCoverageRequestAllowed('http://127.0.0.1:43211/entry.js', origin), false);
    assert.equal(isCoverageRequestAllowed('https://example.com/entry.js', origin), false);
    assert.equal(isCoverageRequestAllowed('data:,favicon', origin), false);
    assert.equal(isCoverageRequestAllowed('not a URL', origin), false);
});

test('Chrome sandbox bypass requires an explicit validated environment opt-in', () => {
    assert.equal(chromeNoSandboxFromEnvironment({}), false);
    assert.equal(chromeNoSandboxFromEnvironment({ VANILLA_TEST_CHROME_NO_SANDBOX: '' }), false);
    assert.equal(chromeNoSandboxFromEnvironment({ VANILLA_TEST_CHROME_NO_SANDBOX: '0' }), false);
    assert.equal(chromeNoSandboxFromEnvironment({ VANILLA_TEST_CHROME_NO_SANDBOX: '1' }), true);
    assert.throws(
        () => chromeNoSandboxFromEnvironment({ VANILLA_TEST_CHROME_NO_SANDBOX: 'true' }),
        /must be 0, 1, empty, or unset/
    );

    const options = {
        userDataDirectory: '/temporary/chrome-profile',
        width: 1440,
        height: 1000,
        headless: true,
        args: []
    };
    assert.equal(buildChromeLaunchArguments({ ...options, noSandbox: false }).includes('--no-sandbox'), false);
    assert.equal(buildChromeLaunchArguments({ ...options, noSandbox: true }).includes('--no-sandbox'), true);
});

test('entry runner maps pass, failure, invalid output, timeout, and leaked handles', async (context) => {
    assert.equal((await runEntry(context, 'export default () => ({ ok: true, failureCount: 0 });\n')).code, 0);
    assert.equal((await runEntry(context, 'export const run = () => ({ ok: false, failureCount: 2 });\n')).code, 1);
    assert.equal((await runEntry(context, `export default () => {
        const result = { ok: true, failureCount: 0 };
        Object.defineProperty(result, 'passed', { get() { throw new Error('optional getter read'); } });
        return result;
    };\n`)).code, 0);

    const invalid = await runEntry(context, 'export default () => ({ ok: true, failureCount: 1 });\n');
    assert.equal(invalid.code, 2);
    assert.match(invalid.stderr, /inconsistent ok and failureCount/);

    const rejected = await runEntry(context, 'export default async () => { throw new Error("fixture rejection"); };\n');
    assert.equal(rejected.code, 2);
    assert.match(rejected.stderr, /fixture rejection/);

    const timedOut = await runEntry(context, 'export default () => new Promise(() => {});\n', 25);
    assert.equal(timedOut.code, 2);
    assert.match(timedOut.stderr, /timed out after 25 ms/);

    const leakedHandle = await runEntry(context, 'setInterval(() => {}, 10_000); export default () => ({ ok: true, failureCount: 0 });\n');
    assert.equal(leakedHandle.code, 0);
    assert.equal(leakedHandle.signal, null);

    const invalidArguments = await runRunner([]);
    assert.equal(invalidArguments.code, 2);
    assert.match(invalidArguments.stderr, /invalid arguments/);
});

test('native V8 records merge collapsed, missing, nested, and crossing executions', () => {
    const functionRecord = (ranges) => ({
        functionName: 'fixture',
        isBlockCoverage: ranges.length > 1,
        ranges
    });
    const root = (count) => ({ startOffset: 0, endOffset: 10, count });

    const collapsed = mergeV8ScriptCoverage([
        { functions: [functionRecord([root(1), { startOffset: 2, endOffset: 8, count: 0 }])] },
        { functions: [functionRecord([root(2)])] }
    ], 10);
    assert.deepEqual(collapsed.functions[0].ranges, [
        root(3),
        { startOffset: 2, endOffset: 8, count: 2 }
    ]);

    const missing = mergeV8ScriptCoverage([
        { functions: [functionRecord([root(1)])] },
        { functions: [] }
    ], 10);
    assert.deepEqual(missing.functions[0].ranges, [root(1)]);

    const nested = mergeV8ScriptCoverage([
        { functions: [functionRecord([
            root(1),
            { startOffset: 2, endOffset: 8, count: 0 },
            { startOffset: 3, endOffset: 7, count: 1 }
        ])] },
        { functions: [functionRecord([
            root(1),
            { startOffset: 2, endOffset: 8, count: 2 },
            { startOffset: 3, endOffset: 7, count: 0 }
        ])] }
    ], 10);
    assert.deepEqual(nested.functions[0].ranges, [
        root(2),
        { startOffset: 3, endOffset: 7, count: 1 }
    ]);

    const crossing = mergeV8ScriptCoverage([
        { functions: [functionRecord([root(1), { startOffset: 0, endOffset: 7, count: 0 }])] },
        { functions: [functionRecord([root(1), { startOffset: 3, endOffset: 10, count: 0 }])] }
    ], 10);
    assert.deepEqual(crossing.functions[0].ranges, [
        root(2),
        { startOffset: 0, endOffset: 3, count: 1 },
        { startOffset: 3, endOffset: 7, count: 0 },
        { startOffset: 7, endOffset: 10, count: 1 }
    ]);

    assert.throws(() => mergeV8ScriptCoverage([
        { functions: [functionRecord([
            root(1),
            { startOffset: 0, endOffset: 7, count: 0 },
            { startOffset: 3, endOffset: 10, count: 0 }
        ])] }
    ], 10), /partially overlapping/);
    assert.throws(() => mergeV8ScriptCoverage([
        { functions: [functionRecord([root(Number.MAX_SAFE_INTEGER)])] },
        { functions: [functionRecord([root(1)])] }
    ], 10), /MAX_SAFE_INTEGER/);
});

test('native coverage gates compare exact ratios independently of display precision', () => {
    const record = (total, covered) => Object.fromEntries(
        ['statements', 'branches', 'functions', 'lines']
            .map((metric) => [metric, { total, covered, skipped: 0, pct: 0 }])
    );

    const exactDecimal = { total: record(100, 57), 'exact.js': record(100, 57) };
    assert.deepEqual(getThresholdFailures(exactDecimal, { statements: 57 }), []);

    const repeatingDecimal = { total: record(3, 2), 'fraction.js': record(3, 2) };
    assert.deepEqual(getThresholdFailures(repeatingDecimal, { statements: 66.665 }), []);
    const failures = getThresholdFailures(repeatingDecimal, { statements: 66.667 });
    assert.equal(failures.length, 2);
    assert.ok(failures.every((failure) => failure.metric === 'statements'));
    assert.ok(failures.every((failure) => failure.reason === 'below-threshold'));
    assert.ok(failures.every((failure) => failure.message.includes('66.6666…% (required 66.667%)')));
});

test('Node coverage parent watchdog terminates a synchronous entry', async (context) => {
    const root = await temporaryDirectory(context);
    const entry = path.join(root, 'entry.js');
    const configPath = path.join(root, 'vanilla-test.config.json');
    await fs.writeFile(entry, 'for (;;) {}\nexport default () => ({ ok: true, failureCount: 0 });\n', 'utf8');
    await fs.writeFile(configPath, `${JSON.stringify({
        entry: './entry.js',
        reportsDirectory: './coverage',
        thresholds: { statements: 0, branches: 0, functions: 0, lines: 0 },
        timeoutMs: 25,
        node: { include: ['entry.js'] },
        chrome: { include: ['entry.js'], imports: {}, headless: true, executablePath: null }
    })}\n`, 'utf8');

    const errors = [];
    const originalError = console.error;
    const started = Date.now();
    console.error = (...values) => errors.push(values.join(' '));
    try {
        assert.equal(await runNodeCoverage(loadConfig(configPath)), 2);
    } finally {
        console.error = originalError;
    }
    assert.ok(Date.now() - started < 3_000, 'Parent watchdog did not stop the synchronous entry promptly.');
    assert.match(errors.join('\n'), /timed out after 25 ms/);
});

test('README and Pages documentation cover the public API, CLI, config, reports, benchmarks, playground, and console cues', async () => {
    const [readme, javascriptReadme, rustReadme, home, javascript, rust, rustBrowser, rustApi, rustGuide, rustExample, rustCoverage, rustBrowserScript, rustBrowserRunner, guide, api, cli, coverage, testing, benchmark, benchmarkScript, rustBenchmarkSource, rustBenchmarkHarness, rustBenchmarkBrowserHarness, rustBrowserBuilder, releaseWorkflow, ciWorkflow, example, playground, playgroundScript, siteCss, siteScript, browserVerification, harness] = await Promise.all([
        fs.readFile(path.join(projectRoot, 'readme.md'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'JAVASCRIPT.md'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'RUST.md'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'javascript', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'rust', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'rust', 'browser', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'rust', 'api', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'rust', 'guide', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'rust', 'example', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'rust', 'coverage', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'rust', 'browser', 'browser.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'rust', 'browser', 'runner.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'guide', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'api', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'cli', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'coverage', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'testing', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'benchmark', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'benchmark', 'site.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'data', 'rust-benchmark.json'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'benches', 'lifecycle.rs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'benchmark', 'rust-lifecycle.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'src', 'bin', 'cargo-vanilla-test.rs'), 'utf8'),
        fs.readFile(path.join(projectRoot, '.github', 'workflows', 'release.yml'), 'utf8'),
        fs.readFile(path.join(projectRoot, '.github', 'workflows', 'ci.yml'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'example', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'playground', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'playground', 'playground.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'assets', 'site.css'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'assets', 'site.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'test', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'lib', 'coverage', 'harness.js'), 'utf8')
    ]);
    const [
        csharpReadme,
        csharp,
        csharpBrowser,
        csharpApi,
        csharpGuide,
        csharpExample,
        csharpCoverage,
        csharpBrowserScript,
        csharpBrowserRunner,
        csharpLibraryProject,
        csharpLibrary,
        csharpResult,
        csharpError,
        csharpException,
        csharpToolProject,
        csharpToolProgram,
        csharpToolOptions,
        csharpToolBuilder,
        csharpToolProjectProperties,
        csharpToolTemplates,
        csharpBenchmarkProject,
        csharpBenchmarkProgram,
        csharpBenchmarkBrowserScript,
        csharpBenchmarkBrowserRunner,
        csharpBenchmarkNodeRunner,
        csharpBenchmarkSource,
        csharpCoverageScript,
        dotnetSolution,
        globalJson
    ] = await Promise.all([
        fs.readFile(path.join(projectRoot, 'CSHARP.md'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'csharp', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'csharp', 'browser', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'csharp', 'api', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'csharp', 'guide', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'csharp', 'example', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'csharp', 'coverage', 'index.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'csharp', 'browser', 'browser.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'csharp', 'browser', 'runner.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'src', 'VanillaTest', 'VanillaTest.csproj'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'src', 'VanillaTest', 'VanillaTest.cs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'src', 'VanillaTest', 'TestResult.cs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'src', 'VanillaTest', 'VanillaTestError.cs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'src', 'VanillaTest', 'VanillaTestException.cs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'tools', 'VanillaTest.Tool', 'VanillaTest.Tool.csproj'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'tools', 'VanillaTest.Tool', 'Program.cs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'tools', 'VanillaTest.Tool', 'BrowserOptions.cs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'tools', 'VanillaTest.Tool', 'BrowserBuilder.cs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'tools', 'VanillaTest.Tool', 'ProjectProperties.cs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'tools', 'VanillaTest.Tool', 'BrowserTemplates.cs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'benchmarks', 'VanillaTest.Benchmarks', 'VanillaTest.Benchmarks.csproj'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'benchmarks', 'VanillaTest.Benchmarks', 'Program.cs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'csharp', 'benchmark', 'benchmark.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'csharp', 'benchmark', 'runner.html'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'csharp', 'benchmark', 'runbenchmark.mjs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'data', 'csharp-benchmark.json'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'scripts', 'build-coverage-report.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'VanillaTest.slnx'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'global.json'), 'utf8')
    ]);
    const lifecycleSteps = (await fs.readFile(path.join(projectRoot, 'test', 'artifact-lifecycle.txt'), 'utf8'))
        .split(/\r?\n/)
        .filter((step) => step.length > 0);
    const lifecycleSources = await Promise.all([
        fs.readFile(path.join(projectRoot, 'test', 'shared', 'behavioral.js'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'src', 'lib.rs'), 'utf8'),
        fs.readFile(path.join(projectRoot, 'dotnet', 'tests', 'VanillaTest.Tests', 'VanillaTestTests.cs'), 'utf8')
    ]);
    assert.equal(lifecycleSteps.length, 3);
    for (const source of lifecycleSources) {
        for (const step of lifecycleSteps) {
            assert.ok(source.includes(step), `A native behavioral lane is missing shared lifecycle step: ${step}`);
        }
    }
    const apiDocumentation = `${javascriptReadme}\n${api}`;
    const cliDocumentation = `${javascriptReadme}\n${cli}`;
    const site = `${home}\n${javascript}\n${rust}\n${csharp}\n${rustBrowser}\n${csharpBrowser}\n${rustApi}\n${csharpApi}\n${rustGuide}\n${csharpGuide}\n${rustExample}\n${csharpExample}\n${rustCoverage}\n${csharpCoverage}\n${guide}\n${example}\n${api}\n${playground}\n${cli}\n${testing}\n${benchmark}\n${coverage}`;
    const rustBenchmark = JSON.parse(rustBenchmarkSource);
    const csharpBenchmark = JSON.parse(csharpBenchmarkSource);
    const navigationPages = [
        { page: home, current: 'Overview', prefix: './' },
        { page: javascript, current: 'JavaScript' },
        { page: rust, current: 'Rust', language: 'rust' },
        { page: csharp, current: 'C#', language: 'csharp' },
        { page: rustBrowser, current: 'Rust', prefix: '../../', language: 'rust' },
        { page: csharpBrowser, current: 'C#', prefix: '../../', language: 'csharp' },
        { page: rustGuide, current: 'Guide', prefix: '../../', language: 'rust' },
        { page: rustExample, current: 'Examples', prefix: '../../', language: 'rust' },
        { page: rustApi, current: 'API', prefix: '../../', language: 'rust' },
        { page: rustCoverage, current: 'Coverage', prefix: '../../', language: 'rust' },
        { page: csharpGuide, current: 'Guide', prefix: '../../', language: 'csharp' },
        { page: csharpExample, current: 'Examples', prefix: '../../', language: 'csharp' },
        { page: csharpApi, current: 'API', prefix: '../../', language: 'csharp' },
        { page: csharpCoverage, current: 'Coverage', prefix: '../../', language: 'csharp' },
        { page: guide, current: 'Guide' },
        { page: example, current: 'Examples' },
        { page: api, current: 'API' },
        { page: playground, current: 'Playground', legacy: true },
        { page: cli, current: 'CLI' },
        { page: testing, current: 'Testing' },
        { page: benchmark, current: 'Benchmarks' },
        { page: coverage, current: 'Coverage' },
        { page: browserVerification, current: 'Testing', legacy: true }
    ];
    const navigationRoutes = [
        ['', 'Overview'],
        ['javascript/', 'JavaScript'],
        ['rust/', 'Rust'],
        ['csharp/', 'C#'],
        ['guide/', 'Guide'],
        ['example/', 'Examples'],
        ['api/', 'API'],
        ['playground/', 'Playground'],
        ['cli/', 'CLI'],
        ['testing/', 'Testing'],
        ['benchmark/', 'Benchmarks'],
        ['coverage/', 'Coverage']
    ];
    const rustRouteOverrides = new Map([
        ['Overview', '#rust-overview'],
        ['Guide', 'rust/guide/'],
        ['Examples', 'rust/example/'],
        ['API', 'rust/api/'],
        ['CLI', 'cli/#rust-browser-builder'],
        ['Testing', 'testing/#rust-tests'],
        ['Benchmarks', 'benchmark/#rust-benchmark-heading'],
        ['Coverage', 'rust/coverage/']
    ]);
    const rustNavigationRoutes = navigationRoutes.map(([route, label]) => [rustRouteOverrides.get(label) ?? route, label]);
    const csharpRouteOverrides = new Map([
        ['Overview', '#csharp-overview'],
        ['Guide', 'csharp/guide/'],
        ['Examples', 'csharp/example/'],
        ['API', 'csharp/api/'],
        ['CLI', 'cli/#csharp-browser-builder'],
        ['Testing', 'testing/#csharp-tests'],
        ['Benchmarks', 'benchmark/#csharp-benchmark-heading'],
        ['Coverage', 'csharp/coverage/']
    ]);
    const csharpNavigationRoutes = navigationRoutes.map(([route, label]) => [csharpRouteOverrides.get(label) ?? route, label]);

    for (const { page, current, prefix = '../', language = 'javascript', legacy = false } of navigationPages) {
        const navigation = page.match(/<nav class="site-nav"[\s\S]*?<\/nav>/)?.[0];
        assert.ok(navigation, 'A documentation page is missing primary navigation.');
        const actual = [...navigation.matchAll(/<a\b([^>]*)>([^<]+)<\/a>/g)]
            .map((match) => ({
                href: match[1].match(/\bhref="([^"]+)"/)?.[1],
                label: match[2],
                current: /\baria-current="page"/.test(match[1])
            }));
        const routes = legacy
            ? navigationRoutes.filter(([, label]) => label !== 'C#')
            : language === 'rust'
                ? rustNavigationRoutes
                : language === 'csharp'
                    ? csharpNavigationRoutes
                    : navigationRoutes;
        const expected = routes.map(([route, label]) => ({
            href: `${prefix}${route}`,
            label,
            current: label === current
        }));
        assert.deepEqual(actual, expected, `${current} page has inconsistent primary navigation.`);
    }

    for (const apiName of [
        'new VanillaTest()',
        'test.is',
        'test.compare',
        'test.throw',
        'test.strict',
        'test.expects(description)',
        'test.pass(strict = false)',
        'test.fail(strict = false)',
        'test.done()',
        'test.report()',
        'test.onComplete(listener, options)',
        'test.delay(iterations = 1000)',
        'addEventListener()',
        'removeEventListener()',
        'dispatchEvent()',
        'VANILLA_TEST_COMPLETE_EVENT'
    ]) {
        assert.ok(apiDocumentation.includes(apiName), `Missing API documentation for ${apiName}`);
    }

    for (const cliOption of ['--config', '--chrome-path', '--headed', '--timeout-ms', '--help', '--version']) {
        assert.ok(cliDocumentation.includes(cliOption), `Missing CLI documentation for ${cliOption}`);
    }

    for (const configField of ['entry', 'reportsDirectory', 'thresholds', 'timeoutMs', 'node.include', 'chrome.include', 'chrome.imports', 'chrome.scopes', 'chrome.headless', 'chrome.executablePath']) {
        assert.ok(cliDocumentation.includes(configField), `Missing configuration documentation for ${configField}`);
    }

    assert.match(cliDocumentation, /vanilla-test coverage \[all\|node\|chrome\] \[options\]/);
    for (const alias of ['vanilla-test all', 'vanilla-test node', 'vanilla-test chrome']) {
        assert.ok(cli.includes(alias), `Dedicated CLI page is missing ${alias}.`);
    }
    assert.match(cli, /no arguments prints help and exits with status <code>0<\/code>/);
    assert.match(cliDocumentation, /"executablePath": null/);
    assert.match(cliDocumentation, /CHROME_PATH/);
    for (const script of [
        'test',
        'test:core',
        'test:unit',
        'test:functional',
        'test:integration',
        'test:behavioral',
        'test:regression',
        'test:tooling',
        'test:package-conformance',
        'benchmark',
        'benchmark:languages',
        'benchmark:smoke',
        'benchmark:scale',
        'benchmark:charts',
        'benchmark:charts:check',
        'coverage',
        'coverage:node',
        'coverage:chrome',
        'site:status',
        'screenshots',
        'start'
    ]) {
        const aliases = script === 'test'
            ? ['npm test', 'npm run test']
            : script === 'start'
                ? ['npm start', 'npm run start']
                : [`npm run ${script}`];
        assert.ok(aliases.some((alias) => cliDocumentation.includes(alias)), `Missing npm script documentation for ${script}`);
    }

    assert.match(readme, /^# vanilla-test$/m);
    assert.match(readme, /riaevangelist\.github\.io\/vanilla-test/);
    assert.match(readme, /npm\/dm\/vanilla-test/);
    assert.match(readme, /crates\/d\/vanilla-test/);
    assert.match(readme, /C%23%20packages-GitHub%20release/);
    assert.match(readme, /JavaScript · Node/);
    assert.match(readme, /Rust · browser/);
    assert.match(readme, /C# · browser/);
    assert.match(readme, /Behavioral testing in every language/);
    assert.match(readme, /six rows below now use one timing contract/i);
    assert.match(readme, /Multi-language releases/);
    assert.match(releaseWorkflow, /cargo metadata --no-deps --format-version 1/);
    assert.doesNotMatch(releaseWorkflow, /cargo pkgid/);
    assert.match(releaseWorkflow, /npm pack --silent --pack-destination release-assets/);
    assert.match(releaseWorkflow, /cargo package/);
    assert.match(releaseWorkflow, /read_project_version dotnet\/src\/VanillaTest\/VanillaTest\.csproj/);
    assert.match(releaseWorkflow, /read_project_version dotnet\/tools\/VanillaTest\.Tool\/VanillaTest\.Tool\.csproj/);
    assert.match(releaseWorkflow, /dotnet pack dotnet\/src\/VanillaTest\/VanillaTest\.csproj/);
    assert.match(releaseWorkflow, /dotnet pack dotnet\/tools\/VanillaTest\.Tool\/VanillaTest\.Tool\.csproj/);
    assert.match(releaseWorkflow, /Require successful main CI for the tagged commit/);
    assert.match(releaseWorkflow, /gh run watch "\$CI_RUN_ID"[\s\S]*--exit-status/);
    assert.match(releaseWorkflow, /Run one shared lifecycle against the exact artifacts/);
    assert.match(releaseWorkflow, /test\/artifact-lifecycle\.txt/);
    assert.match(releaseWorkflow, /test\/package-smoke\.mjs/);
    assert.match(releaseWorkflow, /test\/package-smoke\.rs/);
    assert.match(releaseWorkflow, /sha256sum --check SHA256SUMS/);
    assert.match(releaseWorkflow, /gh release create "\$TAG"[\s\S]*release-assets\/\$NODE_ASSET#[\s\S]*release-assets\/\$RUST_ASSET#[\s\S]*release-assets\/SHA256SUMS#[\s\S]*--title "\$TAG"/);
    assert.match(releaseWorkflow, /\$CSHARP_LIBRARY_ASSET#C#\/NuGet-compatible library \$CSHARP_LIBRARY_VERSION/);
    assert.match(releaseWorkflow, /\$CSHARP_TOOL_ASSET#C#\/NuGet-compatible browser tool \$CSHARP_TOOL_VERSION/);
    assert.doesNotMatch(releaseWorkflow, /v3-flatcontainer\/vanilla-test|crates\.io\/api\/v1|npm pack "vanilla-test@/);
    assert.match(javascriptReadme, /test-results\.json/);
    assert.match(javascriptReadme, /\.vanilla-test-coverage\.json/);
    assert.match(rustReadme, /wasm32-unknown-unknown/);
    assert.match(readme, /cargo vanilla-test --browser/);
    assert.match(rustReadme, /cargo vanilla-test --browser/);
    assert.match(rustReadme, /cargo test behavioral/);
    assert.match(rustReadme, /--page tests\/browser\.html/);
    assert.match(rustReadme, /cargo bench --bench lifecycle/);
    for (const route of ['rust/guide/', 'rust/example/', 'rust/api/', 'rust/coverage/']) {
        assert.ok(rustReadme.includes(route), `Rust README is missing ${route}.`);
    }
    assert.match(csharpReadme, /dotnet add package vanilla-test/);
    assert.match(csharpReadme, /dotnet tool install --global vanilla-test\.tool/);
    assert.match(csharpReadme, /GitHub release assets, not NuGet\.org packages/);
    assert.match(csharpReadme, /dotnet vanilla-test --browser/);
    assert.match(csharpReadme, /TestCategory=Behavioral/);
    assert.match(csharpReadme, /multi-file|multiple files|AppBundle/i);
    assert.match(csharpReadme, /MSTest[\s\S]*parameterless/i);
    for (const route of ['csharp/guide/', 'csharp/example/', 'csharp/api/', 'csharp/coverage/']) {
        assert.ok(csharpReadme.includes(route), `C# README is missing ${route}.`);
    }
    const languagePagePairs = [
        { name: 'API', route: 'api', javascript: api, rust: rustApi, csharp: csharpApi },
        { name: 'Guide', route: 'guide', javascript: guide, rust: rustGuide, csharp: csharpGuide },
        { name: 'Example', route: 'example', javascript: example, rust: rustExample, csharp: csharpExample },
        { name: 'Coverage', route: 'coverage', javascript: coverage, rust: rustCoverage, csharp: csharpCoverage }
    ];
    for (const pair of languagePagePairs) {
        assert.match(pair.javascript, /class="language-switcher"/);
        assert.match(pair.javascript, /<a href="\.\/" aria-current="page">JavaScript<\/a>/);
        assert.ok(pair.javascript.includes(`href="../rust/${pair.route}/">Rust</a>`), `${pair.name} JavaScript page does not link its Rust page.`);
        assert.ok(pair.javascript.includes(`href="../csharp/${pair.route}/">C#</a>`), `${pair.name} JavaScript page does not link its C# page.`);
        assert.match(pair.rust, /class="language-switcher"/);
        assert.match(pair.rust, /<a href="\.\.\/\.\.\/(?:api|guide|example|coverage)\/">JavaScript<\/a>/);
        assert.match(pair.rust, /<a href="\.\/" aria-current="page">Rust<\/a>/);
        assert.ok(pair.rust.includes(`href="../../csharp/${pair.route}/">C#</a>`), `${pair.name} Rust page does not link its C# page.`);
        assert.match(pair.csharp, /class="language-switcher"/);
        assert.ok(pair.csharp.includes(`href="../../${pair.route}/">JavaScript</a>`), `${pair.name} C# page does not link its JavaScript page.`);
        assert.ok(pair.csharp.includes(`href="../../rust/${pair.route}/">Rust</a>`), `${pair.name} C# page does not link its Rust page.`);
        assert.match(pair.csharp, /<a href="\.\/" aria-current="page">C#<\/a>/);
    }
    for (const mixedPage of [home, cli, testing, benchmark]) {
        assert.match(mixedPage, /<body[^>]*data-language-scope/);
        assert.match(mixedPage, /data-language-switcher/);
        assert.match(mixedPage, /data-language-switcher role="group"/);
        assert.match(mixedPage, /data-language-option="javascript" aria-pressed="true"/);
        assert.match(mixedPage, /data-language-option="rust" aria-pressed="false"/);
        assert.match(mixedPage, /data-language-option="csharp" aria-pressed="false"/);
        assert.match(mixedPage, /data-language-content="javascript"/);
        assert.match(mixedPage, /data-language-content="rust"[^>]* hidden/);
        assert.match(mixedPage, /data-language-content="csharp"[^>]* hidden/);
        assert.equal([...mixedPage.matchAll(/data-language-href-rust=/g)].length, 8);
        assert.equal([...mixedPage.matchAll(/data-language-href-csharp=/g)].length, 8);
        assert.match(mixedPage, /href="https:\/\/www\.npmjs\.com\/package\/vanilla-test" data-language-content="javascript"/);
        assert.match(mixedPage, /href="https:\/\/crates\.io\/crates\/vanilla-test" data-language-content="rust" hidden/);
        assert.match(mixedPage, /href="https:\/\/github\.com\/RIAEvangelist\/vanilla-test\/releases\/latest" data-language-content="csharp" hidden/);
    }
    assert.match(siteScript, /function enableLanguageSwitchers\(\)/);
    assert.match(siteScript, /element\.hidden = element\.dataset\.languageContent !== language/);
    assert.match(siteScript, /\[data-language-href-rust\], \[data-language-href-csharp\]/);
    assert.match(siteScript, /link\.setAttribute\('href', link\.getAttribute\(`data-language-href-\$\{language\}`\) \?\? javascriptHref\)/);
    assert.match(siteScript, /return id \? document\.getElementById\(id\) : null/);
    assert.match(siteScript, /select\('javascript'\);\s+selectHashLanguage\(\);/);
    assert.match(siteScript, /addEventListener\('hashchange', selectHashLanguage\)/);
    assert.match(siteScript, /requestAnimationFrame\(\(\) => target\.scrollIntoView\(\)\)/);
    assert.match(siteScript, /history\.replaceState\(null, '', `\$\{location\.pathname\}\$\{location\.search\}`\)/);
    assert.doesNotMatch(siteScript, /localStorage|sessionStorage/);
    assert.match(siteCss, /\[hidden\][\s\S]*display: none !important/);
    for (const rustApiContract of ['VanillaTest::new()', 'TestResult', 'TestError', 'SuiteAlreadyReported', 'ActiveTestNotDone']) {
        assert.ok(rustApi.includes(rustApiContract), `Rust API reference is missing ${rustApiContract}.`);
    }
    assert.match(rustApi, /zero host imports/i);
    assert.match(rustApi, /cannot call JavaScript functions, the DOM, browser APIs, or the console/i);
    assert.match(rustApi, /Clicks, typing, focus, navigation/);
    assert.match(rustReadme, /does not parse or validate the HTML, copy referenced assets, call JavaScript functions, or wait for dynamic content/);
    assert.match(testing, /seven focused <code>#\[test\]<\/code> functions/i);
    assert.match(testing, /Behavioral Given\/When\/Then consumer journey/);
    assert.match(rustGuide, /cargo vanilla-test --browser --page tests\/browser\.html/);
    assert.match(rustExample, /Complete passive rendered-text page/);
    assert.match(rustExample, /data-rust-browser-site-check/);
    for (const metric of ['regions', 'lines', 'functions']) {
        assert.match(rustCoverage, new RegExp(`data-rust-coverage-metric="${metric}\\.percent"`));
    }
    assert.doesNotMatch(rustCoverage, /branch/i);
    assert.match(siteScript, /for \(const name of \['regions', 'lines', 'functions'\]\)/);
    for (const csharpApiContract of ['VanillaTestSuite', 'TestResult', 'VanillaTestException', 'VanillaTestError', 'SuiteAlreadyReported', 'ActiveTestNotDone']) {
        assert.ok(csharpApi.includes(csharpApiContract), `C# API reference is missing ${csharpApiContract}.`);
    }
    assert.match(csharpGuide, /dotnet vanilla-test --browser[\s\S]*--page tests\/browser\.html/);
    assert.match(csharpGuide, /(?:multi-file[\s\S]*AppBundle|AppBundle[\s\S]*multi-file)/i);
    assert.match(csharpExample, /data-csharp-browser-site-check/);
    assert.match(csharpExample, /id="browser"/);
    for (const metric of ['lines', 'branches']) {
        assert.match(csharpCoverage, new RegExp(`data-csharp-coverage-metric="${metric}\\.percent"`));
        assert.match(csharpCoverage, new RegExp(`data-csharp-coverage-count="${metric}"`));
    }
    assert.match(csharpCoverage, /data-csharp-coverage-state/);
    assert.match(siteScript, /function loadCSharpCoverage\(\)/);
    assert.match(siteScript, /for \(const name of \['lines', 'branches'\]\)/);
    assert.match(cli, /C# native tests and browser builder/);
    assert.match(cli, /dotnet test/);
    assert.ok(
        cli.indexOf('dotnet test') < cli.indexOf('dotnet vanilla-test --browser'),
        'C# native test instructions must precede the browser builder.'
    );
    assert.match(cli, /coordinated multi-file AppBundle/);
    for (const page of [cli, testing, csharpGuide]) {
        assert.match(page, /npx --yes node-http-server@10\.0\.0[\s\S]*--root dist\/vanilla-test[\s\S]*--port 4173/);
    }
    assert.match(testing, /id="csharp-tests"/);
    assert.match(testing, /same 7 MSTest methods/i);
    assert.match(benchmark, /id="csharp-benchmark-heading"/);
    assert.match(benchmark, /VanillaTest\.Benchmarks/);
    assert.match(ciWorkflow, /--component llvm-tools-preview/);
    assert.match(ciWorkflow, /-C instrument-coverage/);
    assert.match(ciWorkflow, /cargo test --tests/);
    assert.match(ciWorkflow, /cargo test --doc/);
    assert.match(ciWorkflow, /llvm-profdata/);
    assert.match(ciWorkflow, /llvm-cov/);
    assert.match(ciWorkflow, /--show-branch-summary=false/);
    assert.match(ciWorkflow, /! grep --ignore-case --quiet 'Branch Coverage' rust-coverage\/html\/index\.html/);
    assert.match(ciWorkflow, /name: rust-coverage/);
    assert.match(ciWorkflow, /_site\/rust\/coverage/);
    assert.match(ciWorkflow, /_site\/reports\/rust\/html\/index\.html/);
    assert.doesNotMatch(ciWorkflow, /cargo llvm-cov/);
    assert.match(ciWorkflow, /^  csharp:\s*$/m);
    assert.match(ciWorkflow, /actions\/setup-dotnet@[0-9a-f]+/);
    assert.match(ciWorkflow, /dotnet-version: '10\.0\.400'/);
    assert.match(ciWorkflow, /dotnet workload install wasm-tools --skip-manifest-update/);
    assert.match(ciWorkflow, /dotnet build dotnet\/VanillaTest\.slnx --configuration Release --no-restore --warnaserror/);
    assert.match(ciWorkflow, /dotnet test dotnet\/tests\/VanillaTest\.Tests\/VanillaTest\.Tests\.csproj/);
    assert.match(ciWorkflow, /dotnet test dotnet\/tests\/VanillaTest\.Tool\.Tests\/VanillaTest\.Tool\.Tests\.csproj/);
    assert.match(ciWorkflow, /dotnet\/scripts\/build-coverage-report\.js/);
    assert.match(ciWorkflow, /dotnet pack dotnet\/src\/VanillaTest\/VanillaTest\.csproj/);
    assert.match(ciWorkflow, /dotnet pack dotnet\/tools\/VanillaTest\.Tool\/VanillaTest\.Tool\.csproj/);
    assert.match(ciWorkflow, /dotnet tool install vanilla-test\.tool/);
    assert.match(ciWorkflow, /Build the existing C# tests as a browser AppBundle/);
    assert.match(ciWorkflow, /node csharp-browser\/runtests\.mjs/);
    assert.match(ciWorkflow, /npx --yes node-http-server@10\.0\.0/);
    assert.match(ciWorkflow, /data-csharp-browser="passed"/);
    assert.match(ciWorkflow, /name: csharp-browser-appbundle/);
    assert.match(ciWorkflow, /name: csharp-coverage/);
    assert.match(ciWorkflow, /cp --recursive csharp-browser\/\. _site\/csharp\/browser\//);
    assert.match(ciWorkflow, /cp --recursive csharp-coverage\/\. _site\/reports\/csharp\//);
    assert.match(cli, /Rust native tests and browser builder/);
    assert.match(cli, /cargo test/);
    assert.ok(
        cli.indexOf('cargo test') < cli.indexOf('cargo vanilla-test --browser'),
        'Rust native test instructions must precede the browser builder.'
    );
    assert.match(cli, /--page &lt;path&gt;/);
    assert.match(cli, /copy it byte-for-byte as <code>index\.html<\/code>/);
    assert.match(cli, /--bench &lt;name&gt;/);
    assert.match(rustBrowser, /same dependency-free Rust test inventory/i);
    assert.match(rustBrowser, /A basic Rust suite/);
    assert.match(rustBrowser, /data-rust-browser-site-check/);
    assert.match(rustExample, /id="browser"/);
    for (const template of [rustBrowser, rustBrowserRunner]) {
        assert.match(template, /data-rust-browser-result/);
        assert.match(template, /data-rust-browser-score/);
        assert.match(template, /data-rust-browser-target[^>]*>wasm32-unknown-unknown/);
        assert.match(template, /data-rust-browser-checks/);
        assert.match(template, /data-rust-browser-skipped/);
        assert.match(template, /role="status" aria-live="polite" aria-atomic="true"/);
        assert.match(template, />0\/\?</);
        assert.doesNotMatch(template, /data-rust-browser-console/);
    }
    assert.match(rustBrowserScript, /const tests = \[/);
    assert.match(rustBrowserScript, /querySelectorAll\('\[data-rust-browser-site-check\]'\)/);
    assert.match(rustBrowserScript, /dataset\.rustBrowserExpected/);
    assert.match(rustBrowserScript, /element\.innerText\.trim\(\)/);
    assert.match(rustBrowserScript, /getClientRects\(\)/);
    assert.match(rustBrowserScript, /blocks: false/);
    assert.match(rustBrowserScript, /fetch\('\.\/vanilla-test-tests\.wasm'\)/);
    assert.match(rustBrowserScript, /WebAssembly\.instantiateStreaming/);
    assert.match(rustBrowserScript, /\.toLowerCase\(\)/);
    assert.match(rustBrowserScript, /typeof context\.instance\.exports\.main/);
    assert.match(rustBrowserScript, /const exitCode = context\.main\(\)/);
    assert.match(rustBrowserScript, /record\('skipped'/);
    assert.match(rustBrowserScript, /tests\.length/);
    assert.match(rustBrowserScript, /console\[level\]\(message\)/);
    assert.match(rustBrowserScript, /document\.createElement/);
    assert.match(rustBrowserScript, /item\.textContent =/);
    assert.doesNotMatch(rustBrowserScript, /innerHTML/);
    assert.doesNotMatch(rustBrowserScript, /dataset\.rustBrowserChecks\s*=/);
    assert.match(rustBrowserRunner, /src="\.\/browser\.js"/);
    for (const template of [csharpBrowser, csharpBrowserRunner]) {
        assert.match(template, /data-csharp-browser-result/);
        assert.match(template, /data-csharp-browser-score/);
        assert.match(template, /data-csharp-browser-target[^>]*>browser-wasm/);
        assert.match(template, /data-csharp-browser-checks/);
        assert.match(template, /data-csharp-browser-console/);
        assert.match(template, /role="status" aria-live="polite" aria-atomic="true"/);
        assert.match(template, /src="\.\/browser\.js"/);
    }
    assert.match(csharpBrowserScript, /import\('\.\/_framework\/dotnet\.js'\)/);
    assert.match(csharpBrowserScript, /querySelectorAll\('\[data-csharp-browser-site-check\]'\)/);
    assert.match(csharpBrowserScript, /dataset\.csharpBrowserExpected/);
    assert.match(csharpBrowserScript, /element\.innerText\.trim\(\)/);
    assert.match(csharpBrowserScript, /getClientRects\(\)/);
    assert.match(csharpBrowserScript, /\.withApplicationArguments/);
    assert.match(csharpBrowserScript, /const \{ runMain \} = await dotnet/);
    assert.match(csharpBrowserScript, /const exitCode = await runMain\(\)/);
    assert.match(csharpBrowserScript, /existing C# MSTest inventory executes once/);
    assert.match(csharpBrowserScript, /document\.createElement/);
    assert.match(csharpBrowserScript, /item\.textContent =/);
    assert.doesNotMatch(csharpBrowserScript, /innerHTML/);
    assert.match(csharpLibraryProject, /<TargetFramework>net8\.0<\/TargetFramework>/);
    assert.match(csharpLibraryProject, /<PackageId>vanilla-test<\/PackageId>/);
    assert.match(csharpLibraryProject, /<Version>2\.1\.0<\/Version>/);
    assert.match(csharpLibraryProject, /<IsAotCompatible>true<\/IsAotCompatible>/);
    assert.doesNotMatch(csharpLibraryProject, /<PackageReference\b/);
    assert.match(csharpLibrary, /public sealed class VanillaTestSuite/);
    for (const method of ['Expects', 'Pass', 'Fail', 'Done', 'Report']) {
        assert.match(csharpLibrary, new RegExp(`public (?:void|TestResult) ${method}\\(`));
    }
    assert.match(csharpLibrary, /StringComparer\.Ordinal/);
    assert.match(csharpResult, /public sealed class TestResult/);
    for (const property of ['Passed', 'Failed', 'Total', 'FailureCount', 'Ok', 'Report']) {
        assert.match(csharpResult, new RegExp(`public [^\\r\\n]+ ${property} \\{ get; \\}`));
    }
    for (const error of ['SuiteAlreadyReported', 'TestAlreadyActive', 'DuplicateDescription', 'NoActiveTest', 'ActiveTestNotDone']) {
        assert.match(csharpError, new RegExp(`\\b${error}\\b`));
    }
    assert.match(csharpException, /public VanillaTestException\(VanillaTestError error\)/);
    assert.match(csharpException, /public VanillaTestError Error \{ get; \}/);
    assert.match(csharpToolProject, /<TargetFramework>net10\.0<\/TargetFramework>/);
    assert.match(csharpToolProject, /<PackAsTool>true<\/PackAsTool>/);
    assert.match(csharpToolProject, /<ToolCommandName>dotnet-vanilla-test<\/ToolCommandName>/);
    assert.match(csharpToolProject, /<PackageId>vanilla-test\.tool<\/PackageId>/);
    assert.match(csharpToolProject, /<Version>2\.1\.0<\/Version>/);
    assert.match(csharpToolProject, /VanillaTest\.Tool\.benchmark\.js/);
    assert.match(csharpToolProject, /VanillaTest\.Tool\.benchmark-runner\.html/);
    assert.match(csharpToolProject, /VanillaTest\.Tool\.runbenchmark\.mjs/);
    assert.match(csharpToolProgram, /dotnet vanilla-test --browser \[--bench\]/);
    assert.match(csharpToolProgram, /--browser-sample/);
    assert.match(csharpToolOptions, /case "--bench":/);
    assert.match(csharpToolOptions, /benchmark \? "dist\/vanilla-test-benchmark" : "dist\/vanilla-test"/);
    assert.match(csharpToolOptions, /--page cannot be used with --bench/);
    assert.match(csharpToolBuilder, /properties\.OutputType, "Exe"/);
    assert.match(csharpToolBuilder, /VanillaTest\.Tool\.benchmark\.js/);
    assert.match(csharpToolBuilder, /VanillaTest\.Tool\.benchmark-runner\.html/);
    assert.match(csharpToolBuilder, /VanillaTest\.Tool\.runbenchmark\.mjs/);
    assert.match(csharpToolBuilder, /browser-benchmark-host/);
    assert.match(csharpToolProjectProperties, /-getProperty:OutputType/);
    assert.match(csharpToolTemplates, /<RuntimeIdentifier>browser-wasm<\/RuntimeIdentifier>/);
    assert.match(csharpToolTemplates, /<PackageReference Include="MSTest\.TestFramework" Version="\{\{MstestVersion\}\}" \/>/);
    assert.match(csharpToolTemplates, /public parameterless|parameterless test methods/i);
    assert.match(csharpToolTemplates, /typeof\(TestInitializeAttribute\)/);
    assert.match(csharpToolTemplates, /typeof\(TestCleanupAttribute\)/);
    assert.match(csharpToolTemplates, /IAsyncDisposable/);
    assert.match(csharpToolTemplates, /<WasmBuildNative>true<\/WasmBuildNative>/);
    assert.match(csharpToolTemplates, /<RunAOTCompilation>false<\/RunAOTCompilation>/);
    assert.match(csharpToolTemplates, /\[JSExport\]/);
    assert.match(csharpToolTemplates, /new\[\] \{ "--browser-sample" \}/);
    assert.doesNotMatch(csharpToolTemplates, /Microsoft\.Testing\.Platform/);
    assert.match(csharpBenchmarkProject, /<Optimize>true<\/Optimize>/);
    for (const sourceContract of [
        /private const int Cases = 1_000_000;/,
        /private const int BatchSize = 1_000;/,
        /private const int Suites = Cases \/ BatchSize;/,
        /private const int MeasuredSamples = 5;/,
        /private const uint ExpectedChecksum = 1_910_647_429;/,
        /args\.Length == 1 && args\[0\] == "--browser-sample"[\s\S]*RunPipeline\(\);[\s\S]*return 0;/,
        /long started = Stopwatch\.GetTimestamp\(\);\s*RunPipeline\(\);\s*long stopped = Stopwatch\.GetTimestamp\(\);/,
        /TestResult result = test\.Report\(\);/,
        /executed != Cases \|\| checksum != ExpectedChecksum \|\| reportCharacters <= 0/
    ]) {
        assert.match(csharpBenchmarkProgram, sourceContract);
    }
    assert.equal(csharpBenchmark.schemaVersion, 3);
    assert.equal(csharpBenchmark.publishable, true);
    assert.equal(csharpBenchmark.source.packageVersion, '2.1.0');
    assert.equal(csharpBenchmark.source.toolVersion, '2.1.0');
    assert.match(csharpBenchmark.source.commit, /^[0-9a-f]{40}$/);
    assert.equal(csharpBenchmark.source.dirty, false);
    assert.equal(csharpBenchmark.protocol.id, 'csharp-million-sync-pass-lifecycle-v3');
    assert.equal(csharpBenchmark.protocol.timingContractId, 'initialized-runtime-one-warmup-five-pipelines-v1');
    assert.equal(csharpBenchmark.protocol.logicalWorkloadId, 'million-sync-pass-1000x1000-v1');
    assert.equal(csharpBenchmark.protocol.caseCount, 1_000_000);
    assert.equal(csharpBenchmark.protocol.batchSize, 1_000);
    assert.equal(csharpBenchmark.protocol.batchCount, 1_000);
    assert.equal(csharpBenchmark.protocol.warmups, 1);
    assert.equal(csharpBenchmark.protocol.measuredSamples, 5);
    assert.match(csharpBenchmark.protocol.boundary, /report materialization/i);
    assert.deepEqual(csharpBenchmark.protocol.workload, {
        offset: 17,
        mask: 1_515_870_810,
        checksumSeed: 2_166_136_261,
        checksumPrime: 16_777_619,
        expectedChecksum: 1_910_647_429
    });
    assert.equal(csharpBenchmark.machine.dotnet.sdk, '10.0.400');
    assert.equal(csharpBenchmark.machine.dotnet.runtime, '10.0.11');
    for (const laneName of ['native', 'browser']) {
        const lane = csharpBenchmark.lanes[laneName];
        assert.equal(lane.samplesMs.length, csharpBenchmark.protocol.measuredSamples);
        assert.ok(lane.samplesMs.every((sample) => Number.isFinite(sample) && sample > 0));
        const sorted = [...lane.samplesMs].sort((left, right) => left - right);
        assert.equal(sorted[Math.floor(sorted.length / 2)], lane.result.medianMs);
        assert.equal(
            lane.result.medianCasesPerSecond,
            Math.round(csharpBenchmark.protocol.caseCount / (lane.result.medianMs / 1_000))
        );
    }
    assert.equal(csharpBenchmark.lanes.native.runtime.target, 'win-x64');
    assert.equal(csharpBenchmark.lanes.native.timing.clock, 'System.Diagnostics.Stopwatch');
    assert.equal(csharpBenchmark.lanes.native.timing.processStartupIncluded, false);
    assert.equal(csharpBenchmark.lanes.browser.runtime.target, 'browser-wasm');
    assert.match(csharpBenchmark.lanes.browser.runtime.browser.product, /Chrome\/151/);
    assert.equal(csharpBenchmark.lanes.browser.timing.clock, 'performance.now()');
    assert.equal(csharpBenchmark.lanes.browser.timing.runtimeInitializationIncluded, false);
    assert.equal(csharpBenchmark.lanes.browser.timing.runnerEntryResolutionIncluded, false);
    assert.equal(csharpBenchmark.lanes.browser.timing.runtimeReusedAcrossSamples, true);
    assert.equal(csharpBenchmark.lanes.browser.timing.freshWorkloadPerSample, true);
    assert.match(benchmark, /data\/csharp-benchmark\.json/);
    assert.match(ciWorkflow, /data\/csharp-benchmark\.json/);
    assert.match(csharpBenchmarkBrowserScript, /caseCount: 1_000_000/);
    assert.match(csharpBenchmarkBrowserScript, /timingContractId: 'initialized-runtime-one-warmup-five-pipelines-v1'/);
    assert.match(csharpBenchmarkBrowserScript, /batchSize: 1_000/);
    assert.match(csharpBenchmarkBrowserScript, /batchCount: 1_000/);
    assert.match(csharpBenchmarkBrowserScript, /warmups: 1/);
    assert.match(csharpBenchmarkBrowserScript, /measuredSamples: 5/);
    assert.match(csharpBenchmarkBrowserScript, /runtimePromise \?\?= createBenchmark\(\)/);
    assert.match(csharpBenchmarkBrowserScript, /import\('\.\/_framework\/dotnet\.js'\)/);
    assert.match(csharpBenchmarkBrowserScript, /getAssemblyExports/);
    assert.match(csharpBenchmarkBrowserScript, /VanillaTestBrowserBenchmark\?\.Run/);
    const csharpLoadIndex = csharpBenchmarkBrowserScript.indexOf('const benchmark = await loadBenchmark();');
    const csharpWarmupIndex = csharpBenchmarkBrowserScript.indexOf('benchmark.run();', csharpLoadIndex);
    const csharpTimerIndex = csharpBenchmarkBrowserScript.indexOf('const started = performance.now();', csharpWarmupIndex);
    const csharpRunIndex = csharpBenchmarkBrowserScript.indexOf('benchmark.run();', csharpTimerIndex);
    const csharpElapsedIndex = csharpBenchmarkBrowserScript.indexOf('performance.now() - started', csharpRunIndex);
    assert.ok(csharpLoadIndex >= 0
        && csharpWarmupIndex > csharpLoadIndex
        && csharpTimerIndex > csharpWarmupIndex
        && csharpRunIndex > csharpTimerIndex
        && csharpElapsedIndex > csharpRunIndex);
    for (const selector of [
        'data-csharp-wasm-benchmark-run',
        'data-csharp-wasm-benchmark-state',
        'data-csharp-wasm-benchmark-samples',
        'data-csharp-wasm-benchmark-median',
        'data-csharp-wasm-benchmark-throughput'
    ]) {
        assert.ok(csharpBenchmarkBrowserRunner.includes(selector), `C# standalone benchmark is missing ${selector}.`);
    }
    assert.match(csharpBenchmarkBrowserRunner, /dataset\.csharpWasmBenchmark = 'passed'/);
    assert.match(csharpBenchmarkBrowserRunner, /dataset\.csharpWasmBenchmark = 'failed'/);
    assert.match(csharpBenchmarkBrowserRunner, /void execute\(\)/);
    for (const output of ['sample_', 'cases=', 'suites=', 'samples=', 'median_ms=', 'median_cases_per_second=']) {
        assert.ok(csharpBenchmarkNodeRunner.includes(output), `C# benchmark Node runner is missing ${output}.`);
    }
    for (const selector of [
        'data-csharp-benchmark-results',
        'id="csharp-wasm-benchmark"',
        'data-csharp-wasm-benchmark-run',
        'data-csharp-wasm-benchmark-state',
        'data-csharp-wasm-benchmark-samples',
        'data-csharp-wasm-benchmark-median',
        'data-csharp-wasm-benchmark-throughput'
    ]) {
        assert.ok(benchmark.includes(selector), `C# browser benchmark UI is missing ${selector}.`);
    }
    assert.match(benchmarkScript, /function validateCsharpBenchmark/);
    assert.match(benchmarkScript, /fetch\('\.\.\/data\/csharp-benchmark\.json'/);
    assert.match(benchmarkScript, /import\('\.\.\/csharp\/benchmark\/benchmark\.js'\)/);
    assert.match(benchmarkScript, /dataset\.csharpWasmBenchmark = state/);
    assert.match(benchmarkScript, /location\.hash === '#csharp-wasm-benchmark'/);
    assert.match(benchmarkScript, /function liveProtocolMatches/);
    assert.match(benchmarkScript, /result\.protocol\.caseCount === data\.protocol\.caseCount/);
    assert.match(ciWorkflow, /--browser[\s\\]*--bench[\s\\]*--project "\$GITHUB_WORKSPACE\/dotnet\/benchmarks\/VanillaTest\.Benchmarks\/VanillaTest\.Benchmarks\.csproj"/);
    assert.match(ciWorkflow, /name: csharp-browser-benchmark-appbundle/);
    assert.match(ciWorkflow, /cp --recursive csharp-benchmark\/\. _site\/csharp\/benchmark\//);
    assert.match(ciWorkflow, /_site\/csharp\/benchmark\/runbenchmark\.mjs/);
    assert.match(ciWorkflow, /benchmark\/#csharp-wasm-benchmark/);
    const csharpBenchmarkStep = ciWorkflow.slice(
        ciWorkflow.indexOf('- name: Run the interactive C# WebAssembly benchmark in real Chrome'),
        ciWorkflow.indexOf('- name: Configure GitHub Pages')
    );
    assert.match(csharpBenchmarkStep, /launchChrome/);
    assert.match(csharpBenchmarkStep, /waitForFunction/);
    assert.match(csharpBenchmarkStep, /result\.state !== 'passed'/);
    assert.doesNotMatch(csharpBenchmarkStep, /virtual-time-budget/);
    for (const laneName of ['native', 'browser']) {
        const lane = csharpBenchmark.lanes[laneName];
        const median = `${lane.result.medianMs.toFixed(3)} ms`;
        const throughput = `${lane.result.medianCasesPerSecond.toLocaleString('en-US')} cases/s`;
        assert.ok(readme.includes(median), `C# benchmark median is stale: ${median}.`);
        assert.ok(readme.includes(throughput), `C# benchmark throughput is stale: ${throughput}.`);
    }
    for (const documentation of [readme, csharpReadme, benchmark]) {
        assert.doesNotMatch(documentation, /separate native 100,000-case|csharp-native-lifecycle-v1/i);
        assert.doesNotMatch(documentation, /--\s+100_?000\s+5/);
    }
    assert.match(csharpCoverageScript, /C# .* coverage/);
    assert.match(csharpCoverageScript, /expected 100%/);
    for (const project of [
        'src/VanillaTest/VanillaTest.csproj',
        'tests/VanillaTest.Tests/VanillaTest.Tests.csproj',
        'tests/VanillaTest.Tool.Tests/VanillaTest.Tool.Tests.csproj',
        'tools/VanillaTest.Tool/VanillaTest.Tool.csproj',
        'benchmarks/VanillaTest.Benchmarks/VanillaTest.Benchmarks.csproj'
    ]) {
        assert.ok(dotnetSolution.includes(project), `The .NET solution is missing ${project}.`);
    }
    assert.deepEqual(JSON.parse(globalJson).sdk, {
        version: '10.0.400',
        rollForward: 'latestPatch',
        allowPrerelease: false
    });
    assert.match(coverage, /screenshot-gallery/);
    assert.match(benchmark, /1,000,000 pipeline cases/);
    assert.match(benchmark, /benchmark-core-scaling\.svg/);
    assert.match(benchmark, /benchmark-native-pipelines\.svg/);
    assert.match(benchmark, /data\/scaling\.json/);
    assert.match(benchmark, /data\/rust-benchmark\.json/);
    assert.equal(rustBenchmark.schemaVersion, 3);
    assert.equal(rustBenchmark.publishable, true);
    assert.equal(rustBenchmark.source.dirty, false);
    assert.match(rustBenchmark.source.commit, /^[0-9a-f]{40}$/);
    assert.equal(rustBenchmark.protocol.id, 'rust-million-sync-pass-lifecycle-v3');
    assert.equal(rustBenchmark.protocol.timingContractId, 'initialized-runtime-one-warmup-five-pipelines-v1');
    assert.equal(rustBenchmark.protocol.logicalWorkloadId, 'million-sync-pass-1000x1000-v1');
    assert.equal(rustBenchmark.protocol.caseCount, 1_000_000);
    assert.equal(rustBenchmark.protocol.batchSize, 1_000);
    assert.equal(rustBenchmark.protocol.batchCount, 1_000);
    assert.equal(rustBenchmark.protocol.warmups, 1);
    assert.equal(rustBenchmark.protocol.measuredSamples, 5);
    assert.match(rustBenchmark.protocol.boundary, /report materialization/);
    assert.deepEqual(rustBenchmark.protocol.workload, {
        offset: 17,
        mask: 1_515_870_810,
        checksumSeed: 2_166_136_261,
        checksumPrime: 16_777_619,
        expectedChecksum: 1_910_647_429
    });
    for (const laneName of ['native', 'browser']) {
        const lane = rustBenchmark.lanes[laneName];
        assert.equal(lane.samplesMs.length, rustBenchmark.protocol.measuredSamples);
        assert.ok(lane.samplesMs.every((sample) => Number.isFinite(sample) && sample > 0));
        const sorted = [...lane.samplesMs].sort((left, right) => left - right);
        assert.equal(sorted[Math.floor(sorted.length / 2)], lane.result.medianMs);
        assert.equal(
            lane.result.medianCasesPerSecond,
            Math.round(rustBenchmark.protocol.caseCount / (lane.result.medianMs / 1_000))
        );
    }
    assert.equal(rustBenchmark.lanes.native.runtime.target, 'x86_64-pc-windows-msvc');
    assert.equal(rustBenchmark.lanes.browser.runtime.target, 'wasm32-unknown-unknown');
    assert.equal(rustBenchmark.lanes.browser.timing.initialModuleCompilationIncluded, false);
    assert.equal(rustBenchmark.lanes.browser.timing.instantiationIncluded, false);
    assert.equal(rustBenchmark.lanes.browser.timing.runtimeReusedAcrossSamples, true);
    assert.equal(rustBenchmark.lanes.browser.timing.freshWorkloadPerSample, true);
    for (const laneName of ['native', 'browser']) {
        const lane = rustBenchmark.lanes[laneName];
        const rustMedian = `${lane.result.medianMs.toFixed(3)} ms`;
        const rustThroughput = `${lane.result.medianCasesPerSecond.toLocaleString('en-US')} cases/s`;
        const documentation = readme;
        assert.ok(documentation.includes(rustMedian), `Rust benchmark median is stale: ${rustMedian}.`);
        assert.ok(documentation.includes(rustThroughput), `Rust benchmark throughput is stale: ${rustThroughput}.`);
    }
    for (const sourceContract of [
        /const CASES: usize = 1_000_000;/,
        /const BATCH_SIZE: usize = 1_000;/,
        /const EXPECTED_CHECKSUM: u32 = 1_910_647_429;/,
        /fn run_pipeline\(\)/,
        /#\[unsafe\(no_mangle\)\][\s\S]*pub extern "C" fn vanilla_test_benchmark_run_v1\(\) -> i32[\s\S]*run_pipeline\(\);\s*0/
    ]) {
        assert.match(rustBenchmarkHarness, sourceContract);
    }
    assert.match(rustBrowserBuilder, /--bench NAME/);
    assert.match(rustBrowserBuilder, /wasm_artifact\(&output\.stdout, "bench"\)/);
    for (const selector of [
        'data-rust-benchmark-results',
        'id="rust-wasm-benchmark"',
        'data-rust-wasm-benchmark-run',
        'data-rust-wasm-benchmark-state',
        'data-rust-wasm-benchmark-samples',
        'data-rust-wasm-benchmark-median',
        'data-rust-wasm-benchmark-throughput'
    ]) {
        assert.ok(benchmark.includes(selector), `Rust browser benchmark UI is missing ${selector}.`);
    }
    assert.equal([...rustBenchmarkBrowserHarness.matchAll(/WebAssembly\.compileStreaming/g)].length, 1);
    assert.equal([...rustBenchmarkBrowserHarness.matchAll(/new WebAssembly\.Instance/g)].length, 1);
    const instanceIndex = rustBenchmarkBrowserHarness.indexOf('const instance = new WebAssembly.Instance(module);');
    const exportIndex = rustBenchmarkBrowserHarness.indexOf('instance.exports.vanilla_test_benchmark_run_v1', instanceIndex);
    const measureIndex = rustBenchmarkBrowserHarness.indexOf('measurePipelines(benchmark.run', exportIndex);
    assert.ok(instanceIndex >= 0 && exportIndex > instanceIndex && measureIndex > exportIndex);
    assert.match(benchmarkScript, /dataset\.rustWasmBenchmark = state/);
    assert.match(benchmarkScript, /location\.hash === '#rust-wasm-benchmark'/);
    assert.match(ciWorkflow, /--browser --bench lifecycle --out-dir rust-browser/);
    assert.match(ciWorkflow, /rust-browser\/vanilla-test-benchmark\.wasm/);
    assert.match(ciWorkflow, /benchmark\/#rust-wasm-benchmark/);
    const rustBenchmarkStep = ciWorkflow.slice(
        ciWorkflow.indexOf('- name: Run the interactive Rust WebAssembly benchmark in real Chrome'),
        ciWorkflow.indexOf('- name: Configure GitHub Pages')
    );
    assert.match(rustBenchmarkStep, /launchChrome/);
    assert.match(rustBenchmarkStep, /waitForFunction/);
    assert.match(rustBenchmarkStep, /result\.state !== 'passed'/);
    assert.doesNotMatch(rustBenchmarkStep, /virtual-time-budget/);
    assert.match(benchmark, /node:test/);
    assert.match(benchmark, /Mocha/);
    assert.match(benchmark, /Download raw benchmark JSON/);
    assert.match(benchmark, /data-source-dialog/);
    assert.match(benchmarkScript, /showModal/);
    assert.match(benchmarkScript, /textContent = currentSource/);
    assert.doesNotMatch(benchmarkScript, /innerHTML/);
    const images = [
        'vanilla-test-chrome-v2.png',
        'vanilla-test-playground-v2.png',
        'vanilla-test-benchmark-v2.png',
        'vanilla-test-chrome-coverage-v2.png',
        'vanilla-test-node-coverage-v2.png'
    ];
    for (const image of images) {
        assert.ok(coverage.includes(image), `Coverage site does not link ${image}`);
        assert.ok(coverage.includes(`${image}" width="1425"`), `Coverage site is missing the stable width for ${image}`);
        assert.doesNotMatch(coverage, new RegExp(`${image.replaceAll('.', '\\.')}.+?height="`), `Coverage site hard-codes a platform-dependent height for ${image}`);
        const source = await fs.readFile(path.join(projectRoot, 'example', 'img', image));
        assert.equal(source.subarray(1, 4).toString('ascii'), 'PNG');
        assert.equal(source.readUInt32BE(16), 1425);
        assert.ok(source.readUInt32BE(20) > 1000, `${image} is unexpectedly short`);
    }

    assert.match(site, /Native V8|native V8/);
    assert.doesNotMatch(site, /\b(?:c8|Playwright|Monocart|Istanbul)\b/i);
    assert.match(home, /Badge information/);
    for (const badge of ['quality.json', 'node-coverage.json', 'chrome-coverage.json']) {
        assert.ok(home.includes(badge), `Homepage is missing badge information for ${badge}.`);
    }
    assert.match(example, /type="importmap"/);
    assert.match(example, /No build step/);
    assert.match(example, /Check the console or DevTools/i);
    assert.match(example, /Check the terminal/i);
    assert.match(playground, /sandbox="allow-scripts"/);
    assert.doesNotMatch(playground, /allow-same-origin/);
    assert.match(playground, /Check the console or DevTools/i);
    assert.match(playground, /role="log"/);
    assert.match(playgroundScript, /event\.source !== frame\.contentWindow/);
    assert.match(playgroundScript, /event\.origin !== 'null'/);
    assert.match(playgroundScript, /event\.source !== parent/);
    assert.match(playgroundScript, /event\.origin !== parentOrigin/);
    assert.match(playgroundScript, /default-src 'none'/);
    assert.match(playgroundScript, /connect-src 'none'/);
    assert.match(playgroundScript, /sourceBundlePromise = null/);
    assert.match(playgroundScript, /MAX_OUTPUT_CHARACTERS = 100_000/);
    assert.match(playgroundScript, /MAX_OUTPUT_LINE_CHARACTERS = 4_000/);
    assert.match(playgroundScript, /MAX_OUTPUT_LINES = 300/);
    assert.match(playgroundScript, /RUN_TIMEOUT_MS = 15_000/);
    assert.match(playgroundScript, /appendAnsiText/);
    assert.doesNotMatch(playgroundScript, /function stripAnsi/);
    assert.doesNotMatch(playgroundScript, /event\.key === ['"]Tab['"]/);
    assert.doesNotMatch(siteCss, /min-width:\s*20rem/);
    for (const engineeringContract of [
        'Execution model',
        'Precondition',
        'Returns',
        'Throws',
        'Console',
        'Result contract',
        'Error matrix',
        'strong-type 2.0.1 helper surface',
        'Common method catalogue'
    ]) {
        assert.ok(api.includes(engineeringContract), `API reference is missing ${engineeringContract}.`);
    }
    assert.match(home, /Less machinery between code and truth/);
    assert.match(browserVerification, /Chrome console/);
    assert.match(browserVerification, /Check the console or DevTools/);
    assert.match(browserVerification, /visible panel safely renders/);
    assert.match(browserVerification, /consoleOutput\.append/);
    assert.match(harness, /Check the console or DevTools/);
});
