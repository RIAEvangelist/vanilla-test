import { runBrowserBenchmark } from './benchmark.js';

const result = await runBrowserBenchmark();
for (const [index, sample] of result.samplesMs.entries()) {
    console.log(`sample_${index + 1}_ms=${sample.toFixed(3)}`);
}
console.log(`cases=${result.protocol.caseCount}`);
console.log(`suites=${result.protocol.batchCount}`);
console.log(`samples=${result.protocol.measuredSamples}`);
console.log(`median_ms=${result.medianMs.toFixed(3)}`);
console.log(`median_cases_per_second=${result.medianCasesPerSecond.toFixed(0)}`);
