#![deny(unsafe_code)]

#[cfg(not(target_arch = "wasm32"))]
use std::time::Instant;

use vanilla_test::VanillaTest;

const CASES: usize = 1_000_000;
const BATCH_SIZE: usize = 1_000;
const SUITES: usize = CASES / BATCH_SIZE;
#[cfg(not(target_arch = "wasm32"))]
const SAMPLES: usize = 5;
const OFFSET: u32 = 17;
const MASK: u32 = 0x5a5a5a5a;
const CHECKSUM_SEED: u32 = 2_166_136_261;
const CHECKSUM_PRIME: u32 = 16_777_619;
const EXPECTED_CHECKSUM: u32 = 1_910_647_429;

#[cfg(not(target_arch = "wasm32"))]
fn main() {
    run_pipeline();

    let mut durations = Vec::with_capacity(SAMPLES);
    for _ in 0..SAMPLES {
        let started = Instant::now();
        run_pipeline();
        durations.push(started.elapsed());
    }
    for (index, duration) in durations.iter().enumerate() {
        println!(
            "sample_{}_ms={:.3}",
            index + 1,
            duration.as_secs_f64() * 1_000.0
        );
    }
    durations.sort_unstable();
    let seconds = durations[durations.len() / 2].as_secs_f64();

    println!("cases={CASES}");
    println!("suites={SUITES}");
    println!("samples={SAMPLES}");
    println!("median_ms={:.3}", seconds * 1_000.0);
    println!("median_cases_per_second={:.0}", CASES as f64 / seconds);
}

#[cfg(target_arch = "wasm32")]
fn main() {
    run_pipeline();
}

#[cfg(target_arch = "wasm32")]
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn vanilla_test_benchmark_run_v1() -> i32 {
    run_pipeline();
    0
}

fn run_pipeline() {
    let mut checksum = CHECKSUM_SEED;
    let mut executed = 0;
    let mut report_bytes = 0;

    for suite in 0..SUITES {
        let offset = suite * BATCH_SIZE;
        let end = offset + BATCH_SIZE;
        let mut test = VanillaTest::new();

        for index in offset..end {
            test.expects(&format!("case {index}")).unwrap();

            let actual = (index as u32).wrapping_add(OFFSET) ^ MASK;
            let expected = (index as u32).wrapping_add(17) ^ 0x5a5a5a5a;
            assert_eq!(actual, expected);

            checksum = (checksum ^ actual).wrapping_mul(CHECKSUM_PRIME);
            executed += 1;
            test.pass().unwrap();
            test.done().unwrap();
        }

        let result = test.report().unwrap();
        report_bytes += result.report.len();
        assert!(result.ok);
        assert_eq!(result.total, BATCH_SIZE);
        assert_eq!(result.failure_count, 0);
    }

    assert_eq!(executed, CASES);
    assert_eq!(checksum, EXPECTED_CHECKSUM);
    assert!(report_bytes > 0);
}
