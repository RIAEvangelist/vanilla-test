use std::{env, fs};

use vanilla_test::VanillaTest;

fn main() {
    let steps_path = env::var("VANILLA_TEST_LIFECYCLE_STEPS")
        .expect("VANILLA_TEST_LIFECYCLE_STEPS is required");
    let source = fs::read_to_string(steps_path).expect("release lifecycle must be readable");
    let steps: Vec<_> = source.lines().filter(|step| !step.is_empty()).collect();
    assert_eq!(steps.len(), 3, "release lifecycle must contain three steps");

    let mut test = VanillaTest::new();
    for step in &steps {
        test.expects(step).unwrap();
        test.pass().unwrap();
        test.done().unwrap();
    }

    let result = test.report().unwrap();
    let expected_passed: Vec<_> = steps
        .iter()
        .enumerate()
        .map(|(index, step)| format!("{}) .expects {step}", index + 1))
        .collect();
    assert!(result.ok);
    assert_eq!(result.total, steps.len());
    assert_eq!(result.failure_count, 0);
    assert!(result.failed.is_empty());
    assert_eq!(&*result.passed, expected_passed.as_slice());

    println!("vanilla-test exact Rust crate lifecycle passed");
}
