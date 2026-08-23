import { pathToFileURL } from 'node:url';

import { runJavascriptBenchmark } from './javascript-lifecycle.js';

export function printBenchmark(result, write = (line) => console.log(line)) {
    for (const [index, sample] of result.samplesMs.entries()) {
        write(`sample_${index + 1}_ms=${sample.toFixed(3)}`);
    }
    write(`cases=${result.protocol.caseCount}`);
    write(`suites=${result.protocol.batchCount}`);
    write(`samples=${result.protocol.measuredSamples}`);
    write(`median_ms=${result.medianMs.toFixed(3)}`);
    write(`median_cases_per_second=${result.medianCasesPerSecond.toFixed(0)}`);
}

const invokedDirectly = process.argv[1]
    && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) printBenchmark(await runJavascriptBenchmark());
