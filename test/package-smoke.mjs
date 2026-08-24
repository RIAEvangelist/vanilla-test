import fs from 'node:fs';
import VanillaTest from 'vanilla-test';

const stepsPath = process.env.VANILLA_TEST_LIFECYCLE_STEPS;
if (!stepsPath) throw new Error('VANILLA_TEST_LIFECYCLE_STEPS is required.');

const steps = fs.readFileSync(stepsPath, 'utf8')
    .split(/\r?\n/)
    .filter((step) => step.length > 0);
if (steps.length !== 3) throw new Error('The release lifecycle must contain exactly three steps.');

const test = new VanillaTest();
for (const step of steps) {
    test.expects(step);
    test.pass();
    test.done();
}

const result = test.report();
const expectedPassed = steps.map((step, index) => `${index + 1}) .expects ${step}`);
if (!result.ok || result.total !== steps.length || result.failureCount !== 0
    || result.failed.length !== 0
    || JSON.stringify(result.passed) !== JSON.stringify(expectedPassed)) {
    throw new Error('The exact npm artifact failed the shared release lifecycle.');
}

console.log('vanilla-test exact npm artifact lifecycle passed');
