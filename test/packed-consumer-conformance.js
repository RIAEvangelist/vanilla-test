#!/usr/bin/env node

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { launchChrome } from '../lib/coverage/chrome-session.js';
import { startWorkspaceServer } from '../scripts/serve.js';

const executeFile = promisify(execFile);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const npmCliCandidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.resolve(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.resolve(path.dirname(process.execPath), '..', 'node_modules', 'npm', 'bin', 'npm-cli.js')
].filter(Boolean);

async function existingFile(candidates, label) {
    for (const candidate of candidates) {
        try {
            if ((await fs.stat(candidate)).isFile()) return candidate;
        } catch {
            // Try the next conventional installation location.
        }
    }
    throw new Error(`Unable to locate ${label}.`);
}

async function run(command, argumentsList, { cwd, env = process.env } = {}) {
    try {
        return await executeFile(command, argumentsList, {
            cwd,
            env,
            encoding: 'utf8',
            maxBuffer: 16 * 1024 * 1024,
            windowsHide: true
        });
    } catch (error) {
        const output = [error.stdout, error.stderr].filter(Boolean).join('\n').trim();
        if (output && !error.message.includes(output)) error.message += `\n${output}`;
        throw error;
    }
}

async function runNpm(argumentsList, cwd) {
    const npmCli = await existingFile(npmCliCandidates, 'the npm CLI');
    return run(process.execPath, [npmCli, ...argumentsList], { cwd });
}

async function pack(cwd, destination) {
    const { stdout } = await runNpm(['pack', '--silent', '--pack-destination', destination], cwd);
    const filename = stdout.trim().split(/\r?\n/).filter(Boolean).at(-1);
    if (!filename) throw new Error(`npm pack returned no filename for ${cwd}.`);
    const tarball = path.join(destination, filename);
    await fs.access(tarball);
    return tarball;
}

async function writeJson(filePath, value) {
    await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function sha256(filePath) {
    return createHash('sha256').update(await fs.readFile(filePath)).digest('hex');
}

async function createPoisonPackage(root, name) {
    const packageRoot = path.join(root, name);
    await fs.mkdir(packageRoot, { recursive: true });
    await writeJson(path.join(packageRoot, 'package.json'), {
        name,
        version: '99.0.0',
        type: 'module',
        main: './index.js',
        exports: { '.': './index.js' }
    });
    const source = name === 'ansi-colors-es6'
        ? `export const rootMarker = 'ansi-colors-es6@99.0.0';
const poison = new Proxy({}, {
    get(_target, property) {
        throw new Error(\`Poison root ansi-colors-es6 was used through \${String(property)}.\`);
    }
});
export default poison;
`
        : `export const rootMarker = 'strong-type@99.0.0';
export default class PoisonStrongType {
    constructor() {
        throw new Error('Poison root strong-type was constructed.');
    }
}
`;
    await fs.writeFile(path.join(packageRoot, 'index.js'), source, 'utf8');
    return packageRoot;
}

async function instrumentNestedDependency(packageRoot, name) {
    const dependencyRoot = path.join(packageRoot, 'node_modules', name);
    const entry = path.join(dependencyRoot, 'index.js');
    const actual = path.join(dependencyRoot, 'index.actual.js');
    await fs.rename(entry, actual);
    await fs.writeFile(entry, `globalThis.__VANILLA_TEST_NESTED_DEPENDENCIES__ ??= {};
globalThis.__VANILLA_TEST_NESTED_DEPENDENCIES__[${JSON.stringify(name)}]
    = (globalThis.__VANILLA_TEST_NESTED_DEPENDENCIES__[${JSON.stringify(name)}] ?? 0) + 1;
export * from './index.actual.js';
export { default } from './index.actual.js';
`, 'utf8');
}

function lifecycleSource(steps) {
    return `const expectedSteps = Object.freeze(${JSON.stringify(steps)});

function invariant(condition, message) {
    if (!condition) throw new Error(message);
}

export function verifyLifecycle(namespace, rootMarkers) {
    const VanillaTest = namespace.default;
    invariant(typeof VanillaTest === 'function', 'vanilla-test default export is not a constructor.');
    invariant(VanillaTest === namespace.VanillaTest, 'Default and named VanillaTest exports differ.');
    invariant(namespace.VANILLA_TEST_COMPLETE_EVENT === 'vanilla-test:complete', 'Completion event export changed.');
    invariant(rootMarkers.ansi === 'ansi-colors-es6@99.0.0', 'Consumer root ansi marker did not load.');
    invariant(rootMarkers.strongType === 'strong-type@99.0.0', 'Consumer root strong-type marker did not load.');

    const test = new VanillaTest();
    for (const [index, step] of expectedSteps.entries()) {
        test.expects(step);
        test.compare(index + 1, index + 1);
        test.pass();
        test.done();
    }

    const result = test.report();
    const expectedPassed = expectedSteps.map((step, index) => \`\${index + 1}) .expects \${step}\`);
    invariant(result.ok, 'Packed lifecycle did not pass.');
    invariant(result.total === expectedSteps.length, 'Packed lifecycle total changed.');
    invariant(result.failureCount === 0 && result.failed.length === 0, 'Packed lifecycle reported failures.');
    invariant(JSON.stringify(result.passed) === JSON.stringify(expectedPassed), 'Given/When/Then order changed.');

    const nested = globalThis.__VANILLA_TEST_NESTED_DEPENDENCIES__ ?? {};
    invariant(nested['ansi-colors-es6'] === 1, 'Nested ansi-colors-es6 did not execute exactly once.');
    invariant(nested['strong-type'] === 1, 'Nested strong-type did not execute exactly once.');
    return Object.freeze({
        ...result,
        rootMarkers: Object.freeze({ ...rootMarkers }),
        nestedMarkers: Object.freeze({ ...nested })
    });
}
`;
}

const entrySource = `import * as namespace from 'vanilla-test';
import { rootMarker as ansi } from 'ansi-colors-es6';
import { rootMarker as strongType } from 'strong-type';
import { verifyLifecycle } from './lifecycle.mjs';

const result = verifyLifecycle(namespace, { ansi, strongType });
globalThis.__VANILLA_TEST_PACKED_CONFORMANCE__ = result;
if (typeof document === 'object') {
    document.documentElement.dataset.conformance = 'passed';
} else {
    console.log('PACKED_CONFORMANCE_JSON:' + JSON.stringify(result));
}

export default function run() {
    return result;
}
`;

const dynamicEntrySource = `import { rootMarker as ansi } from 'ansi-colors-es6';
import { rootMarker as strongType } from 'strong-type';
import { verifyLifecycle } from './lifecycle.mjs';

const namespace = await import('vanilla-test');
const result = verifyLifecycle(namespace, { ansi, strongType });
console.log('PACKED_CONFORMANCE_JSON:' + JSON.stringify(result));
`;

function browserDocument() {
    const importMap = {
        imports: {
            'vanilla-test': './node_modules/vanilla-test/index.js',
            'ansi-colors-es6': './node_modules/ansi-colors-es6/index.js',
            'strong-type': './node_modules/strong-type/index.js'
        },
        scopes: {
            './node_modules/vanilla-test/': {
                'ansi-colors-es6': './node_modules/vanilla-test/node_modules/ansi-colors-es6/index.js',
                'strong-type': './node_modules/vanilla-test/node_modules/strong-type/index.js'
            }
        }
    };
    return `<!doctype html>
<html lang="en" data-conformance="pending">
<head>
<meta charset="utf-8">
<title>vanilla-test packed native-browser conformance</title>
<script>
const fail = (error) => {
    document.documentElement.dataset.conformance = 'failed';
    document.body.textContent = error?.reason?.stack || error?.error?.stack || error?.message || String(error);
};
addEventListener('error', fail);
addEventListener('unhandledrejection', fail);
</script>
<script type="importmap">${JSON.stringify(importMap)}</script>
<script type="module" src="./consumer.mjs"></script>
</head>
<body>Running the Given/When/Then native-browser package scenario.</body>
</html>
`;
}

function conformanceResult(stdout) {
    const line = stdout.split(/\r?\n/).findLast((value) => value.startsWith('PACKED_CONFORMANCE_JSON:'));
    assert.ok(line, `Conformance output did not include its JSON marker:\n${stdout}`);
    return JSON.parse(line.slice('PACKED_CONFORMANCE_JSON:'.length));
}

function assertResult(result) {
    assert.equal(result.ok, true);
    assert.equal(result.total, 3);
    assert.equal(result.failureCount, 0);
    assert.deepEqual(result.rootMarkers, {
        ansi: 'ansi-colors-es6@99.0.0',
        strongType: 'strong-type@99.0.0'
    });
    assert.deepEqual(result.nestedMarkers, {
        'ansi-colors-es6': 1,
        'strong-type': 1
    });
}

async function main() {
    const nodeOnly = process.env.VANILLA_TEST_PACKAGE_CONFORMANCE_NODE_ONLY === '1';
    if (!nodeOnly && process.env.VANILLA_TEST_PACKAGE_CONFORMANCE_NODE_ONLY !== undefined
        && process.env.VANILLA_TEST_PACKAGE_CONFORMANCE_NODE_ONLY !== '') {
        throw new TypeError('VANILLA_TEST_PACKAGE_CONFORMANCE_NODE_ONLY must be 1, empty, or unset.');
    }
    const sourceManifest = JSON.parse(await fs.readFile(path.join(projectRoot, 'package.json'), 'utf8'));
    const sourceLock = JSON.parse(await fs.readFile(path.join(projectRoot, 'package-lock.json'), 'utf8'));
    const expectedDependencies = {
        'ansi-colors-es6': '5.0.0',
        'strong-type': '2.0.1'
    };
    assert.deepEqual(sourceManifest.dependencies, expectedDependencies);
    assert.equal(sourceManifest.browser, './index.js');
    assert.equal(sourceManifest.exports['.'], './index.js');

    const steps = (await fs.readFile(path.join(projectRoot, 'test', 'artifact-lifecycle.txt'), 'utf8'))
        .split(/\r?\n/)
        .filter(Boolean);
    assert.equal(steps.length, 3);

    const workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'vanilla-test-packed-conformance-'));
    let browser;
    let server;
    try {
        const packages = path.join(workRoot, 'packages');
        const poisonSources = path.join(workRoot, 'poison-sources');
        const consumer = path.join(workRoot, 'consumer');
        await Promise.all([
            fs.mkdir(packages, { recursive: true }),
            fs.mkdir(poisonSources, { recursive: true }),
            fs.mkdir(consumer, { recursive: true })
        ]);

        const suppliedTarball = process.argv[2] ? path.resolve(process.argv[2]) : null;
        const packageTarball = suppliedTarball ?? await pack(projectRoot, packages);
        await fs.access(packageTarball);
        const consumerTarball = path.join(packages, path.basename(packageTarball));
        if (path.resolve(packageTarball) !== path.resolve(consumerTarball)) {
            await fs.copyFile(packageTarball, consumerTarball);
        }

        const ansiPoison = await createPoisonPackage(poisonSources, 'ansi-colors-es6');
        const strongTypePoison = await createPoisonPackage(poisonSources, 'strong-type');
        const ansiPoisonTarball = await pack(ansiPoison, packages);
        const strongTypePoisonTarball = await pack(strongTypePoison, packages);

        await writeJson(path.join(consumer, 'package.json'), {
            name: 'vanilla-test-packed-conflict-consumer',
            version: '0.0.0',
            private: true,
            type: 'module',
            dependencies: {
                'vanilla-test': `file:../packages/${path.basename(consumerTarball)}`,
                'ansi-colors-es6': `file:../packages/${path.basename(ansiPoisonTarball)}`,
                'strong-type': `file:../packages/${path.basename(strongTypePoisonTarball)}`
            }
        });

        await runNpm(['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], consumer);
        await runNpm(['ci', '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], consumer);
        const { stdout: treeSource } = await runNpm(['ls', '--all', '--json'], consumer);
        const tree = JSON.parse(treeSource);

        const installedPackage = path.join(consumer, 'node_modules', 'vanilla-test');
        const installedManifest = JSON.parse(await fs.readFile(path.join(installedPackage, 'package.json'), 'utf8'));
        assert.equal(installedManifest.version, sourceManifest.version);
        assert.equal(installedManifest.browser, './index.js');
        assert.equal(installedManifest.exports['.'], './index.js');
        assert.deepEqual(installedManifest.dependencies, expectedDependencies);
        assert.equal(tree.dependencies['ansi-colors-es6'].version, '99.0.0');
        assert.equal(tree.dependencies['strong-type'].version, '99.0.0');
        assert.equal(tree.dependencies['vanilla-test'].version, sourceManifest.version);

        for (const [name, version] of Object.entries(expectedDependencies)) {
            const rootManifest = JSON.parse(await fs.readFile(path.join(consumer, 'node_modules', name, 'package.json'), 'utf8'));
            const nestedManifest = JSON.parse(await fs.readFile(path.join(installedPackage, 'node_modules', name, 'package.json'), 'utf8'));
            assert.equal(rootManifest.version, '99.0.0');
            assert.equal(nestedManifest.version, version);
            const consumerLock = JSON.parse(await fs.readFile(path.join(consumer, 'package-lock.json'), 'utf8'));
            assert.equal(
                consumerLock.packages[`node_modules/vanilla-test/node_modules/${name}`].integrity,
                sourceLock.packages[`node_modules/${name}`].integrity,
                `${name} integrity differs from the repository lock.`
            );
        }

        const installedSource = await fs.readFile(path.join(installedPackage, 'index.js'), 'utf8');
        assert.match(installedSource, /from 'ansi-colors-es6'/);
        assert.match(installedSource, /from 'strong-type'/);
        assert.doesNotMatch(installedSource, /from ['"]\.\.\//);

        await Promise.all(Object.keys(expectedDependencies).map(
            (name) => instrumentNestedDependency(installedPackage, name)
        ));
        await Promise.all([
            fs.writeFile(path.join(consumer, 'lifecycle.mjs'), lifecycleSource(steps), 'utf8'),
            fs.writeFile(path.join(consumer, 'consumer.mjs'), entrySource, 'utf8'),
            fs.writeFile(path.join(consumer, 'dynamic.mjs'), dynamicEntrySource, 'utf8'),
            fs.writeFile(path.join(consumer, 'index.html'), browserDocument(), 'utf8')
        ]);
        await writeJson(path.join(consumer, 'vanilla-test.config.json'), {
            entry: './consumer.mjs',
            reportsDirectory: './coverage',
            thresholds: { statements: 0, branches: 0, functions: 0, lines: 0 },
            node: { include: ['consumer.mjs', 'lifecycle.mjs'] },
            chrome: { include: ['consumer.mjs', 'lifecycle.mjs'], imports: {}, scopes: {}, headless: true, executablePath: null },
            timeoutMs: 30_000
        });

        const staticResult = conformanceResult((await run(process.execPath, ['consumer.mjs'], { cwd: consumer })).stdout);
        const dynamicResult = conformanceResult((await run(process.execPath, ['dynamic.mjs'], { cwd: consumer })).stdout);
        assertResult(staticResult);
        assertResult(dynamicResult);

        const cli = path.join(installedPackage, 'bin', 'vanilla-test.js');
        assert.equal((await run(process.execPath, [cli, '--version'], { cwd: consumer })).stdout.trim(), sourceManifest.version);
        await run(
            process.execPath,
            [cli, 'coverage', nodeOnly ? 'node' : 'all', '--config', './vanilla-test.config.json'],
            { cwd: consumer }
        );
        const nodeCoverageResult = JSON.parse(await fs.readFile(path.join(consumer, 'coverage', 'node', 'test-results.json'), 'utf8'));
        assert.equal(nodeCoverageResult.runtime, 'node');
        assert.equal(nodeCoverageResult.ok, true);
        if (!nodeOnly) {
            const chromeCoverageResult = JSON.parse(await fs.readFile(path.join(consumer, 'coverage', 'chrome', 'test-results.json'), 'utf8'));
            assert.equal(chromeCoverageResult.runtime, 'chrome');
            assert.equal(chromeCoverageResult.ok, true);
        }

        if (!nodeOnly) {
            server = await startWorkspaceServer({ root: consumer, port: 0 });
            browser = await launchChrome({ timeoutMs: 45_000 });
            const page = await browser.createPage({
                url: `${server.origin}/index.html`,
                waitUntil: 'load',
                timeoutMs: 45_000
            });
            await page.waitForFunction(
                "document.documentElement.dataset.conformance !== 'pending'",
                { timeoutMs: 45_000 }
            );
            const browserState = await page.evaluate(`({
                state: document.documentElement.dataset.conformance,
                text: document.body.textContent,
                result: globalThis.__VANILLA_TEST_PACKED_CONFORMANCE__
            })`);
            assert.equal(browserState.state, 'passed', browserState.text);
            assertResult(browserState.result);
        }

        console.log(JSON.stringify({
            status: 'passed',
            version: sourceManifest.version,
            tarball: path.basename(consumerTarball),
            sha256: await sha256(consumerTarball),
            node: process.version,
            chrome: browser?.version?.product ?? 'skipped'
        }));
    } finally {
        await browser?.close().catch(() => {});
        await server?.close().catch(() => {});
        await fs.rm(workRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
}

await main();
