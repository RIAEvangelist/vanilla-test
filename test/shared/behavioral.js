import VanillaTest from '../../index.js';
import { assert, equal } from './assertions.js';

export default Object.freeze({
    name: 'Behavioral',
    description: 'Given/When/Then user journeys through the public lifecycle and report.',
    tests: Object.freeze([
        {
            name: 'Given/When/Then user flow reports success in step order',
            run() {
                const test = new VanillaTest();
                const steps = [
                    'Given a visitor opens the sign-in page',
                    'When the visitor signs in with valid credentials',
                    'Then the visitor reaches the dashboard'
                ];

                for (const step of steps) {
                    test.expects(step);
                    test.pass();
                    test.done();
                }

                const snapshot = test.report();
                equal(snapshot.ok, true);
                equal(snapshot.total, 3);
                equal(snapshot.failureCount, 0);
                equal(snapshot.failed.length, 0);

                for (const [index, step] of steps.entries()) {
                    equal(snapshot.passed[index], `${index + 1}) .expects ${step}`);
                }

                const plainReport = snapshot.report.replace(/\u001b\[[0-9;]*m/g, '');
                equal(
                    plainReport,
                    '\n\nResult : PASSED\n\nTest Total : 3\nPassed : 3\nFailed : 0\n\nFAILED TESTS :\n\nPASSED TESTS :\n1) .expects Given a visitor opens the sign-in page\n2) .expects When the visitor signs in with valid credentials\n3) .expects Then the visitor reaches the dashboard\n'
                );
                const reportPositions = steps.map((step) => plainReport.indexOf(step));
                assert(
                    reportPositions.every((position, index) => position >= 0
                        && (index === 0 || position > reportPositions[index - 1])),
                    'The report must preserve the Given/When/Then step order.'
                );
            }
        }
    ])
});
