import VanillaTest from '../index.js';
import { benchmarkProtocol, measurePipelines } from './language-contract.js';
import { caseName, executeCase, expectedChecksum as calculateExpectedChecksum, updateChecksum } from './workload.js';

const CHECKSUM_SEED = 2_166_136_261;

export function runJavascriptPipeline({
    caseCount = 1_000_000,
    batchSize = 1_000,
    expectedChecksum
} = {}) {
    let checksum = CHECKSUM_SEED;
    let executed = 0;
    let reportCharacters = 0;

    for (let offset = 0; offset < caseCount; offset += batchSize) {
        const test = new VanillaTest();
        const end = Math.min(offset + batchSize, caseCount);
        for (let index = offset; index < end; index += 1) {
            test.expects(caseName(index));
            checksum = updateChecksum(checksum, executeCase(index));
            executed += 1;
            test.pass();
            test.done();
        }

        const result = test.report();
        reportCharacters += result.report.length;
        if (!result.ok || result.total !== end - offset || result.failureCount !== 0) {
            throw new Error(`JavaScript benchmark suite validation failed at offset ${offset}.`);
        }
    }

    if (executed !== caseCount || checksum !== expectedChecksum || reportCharacters <= 0) {
        throw new Error('JavaScript benchmark aggregate validation failed.');
    }
}

export function prepareJavascriptPipeline(protocol) {
    return Object.freeze({
        caseCount: protocol.caseCount,
        batchSize: protocol.batchSize,
        expectedChecksum: calculateExpectedChecksum(protocol.caseCount)
    });
}

export async function runJavascriptBenchmark(overrides = {}) {
    const protocol = benchmarkProtocol(overrides);
    const pipeline = prepareJavascriptPipeline(protocol);
    const originalLog = console.log;
    console.log = () => {};
    try {
        return await measurePipelines(
            () => runJavascriptPipeline(pipeline),
            { protocol }
        );
    } finally {
        console.log = originalLog;
    }
}
