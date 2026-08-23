import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const [, , sourceArgument, outputArgument] = process.argv;
if (!sourceArgument || !outputArgument) {
    console.error('usage: node dotnet/scripts/build-coverage-report.js COVERAGE_XML OUTPUT_DIRECTORY');
    process.exit(2);
}

const source = path.resolve(sourceArgument);
const outputDirectory = path.resolve(outputArgument);
const xml = fs.readFileSync(source, 'utf8');
const root = xml.match(/<coverage\b([^>]*)>/)?.[1];
if (!root) throw new Error('Cobertura coverage root is missing.');

function attribute(name) {
    const value = root.match(new RegExp(`\\b${name}="([^"]+)"`))?.[1];
    if (value === undefined) throw new Error(`Cobertura coverage attribute is missing: ${name}`);
    return value;
}

function integer(name) {
    const value = Number(attribute(name));
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid Cobertura count: ${name}`);
    return value;
}

function metric(kind) {
    const covered = integer(`${kind}-covered`);
    const total = integer(`${kind}-valid`);
    const rateName = kind === 'branches' ? 'branch-rate' : 'line-rate';
    const rate = Number(attribute(rateName));
    if (!Number.isFinite(rate) || rate < 0 || rate > 1) throw new Error(`Invalid Cobertura rate: ${kind}`);
    const percent = rate * 100;
    return { covered, total, percent };
}

const metrics = {
    lines: metric('lines'),
    branches: metric('branches')
};
for (const [name, value] of Object.entries(metrics)) {
    if (value.covered !== value.total || value.percent !== 100) {
        throw new Error(`C# ${name} coverage is ${value.covered}/${value.total} (${value.percent}%), expected 100%.`);
    }
}

fs.mkdirSync(outputDirectory, { recursive: true });
fs.copyFileSync(source, path.join(outputDirectory, 'coverage.cobertura.xml'));
fs.writeFileSync(path.join(outputDirectory, 'coverage-summary.json'), `${JSON.stringify({
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    runtime: 'dotnet',
    targetFramework: 'net10.0',
    metrics
}, null, 2)}\n`);
console.log(`C# coverage verified: ${metrics.lines.covered}/${metrics.lines.total} lines, ${metrics.branches.covered}/${metrics.branches.total} branches.`);
