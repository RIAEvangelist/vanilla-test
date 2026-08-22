# vanilla-test for Rust

`vanilla-test` is a small, dependency-free native Rust test recorder. It keeps
the JavaScript implementation's essential lifecycle—one active test, unique
descriptions, first decision wins, undecided completion fails, and one cached
immutable report—without carrying JavaScript-specific runtime machinery into
Rust.

```sh
cargo add vanilla-test
```

Rust 1.85 or newer is required. The crate contains no third-party dependencies
and forbids unsafe code.

## Example

```rust
use vanilla_test::{TestError, VanillaTest};

fn main() -> Result<(), TestError> {
    let mut test = VanillaTest::new();

    test.expects("addition preserves the total")?;
    if 1 + 2 == 3 {
        test.pass()?;
    } else {
        test.fail()?;
    }
    test.done()?;

    let result = test.report()?;
    print!("{}", result.report);

    if !result.ok {
        std::process::exit(1);
    }
    Ok(())
}
```

The lifecycle is `expects()` → `pass()` or `fail()` → `done()`, repeated as
needed, then `report()`. Calling `done()` before a decision records a failure.
If both decision methods are called, the first decision remains. An empty suite
passes.

`report()` returns the same borrowed [`TestResult`](https://docs.rs/vanilla-test/latest/vanilla_test/struct.TestResult.html)
on every call. Its public fields are:

| Field | Meaning |
| --- | --- |
| `passed` | Numbered passing descriptions in test order. |
| `failed` | Numbered failing descriptions in test order. |
| `total` | Completed test count. |
| `failure_count` | Failed test count. |
| `ok` | `true` exactly when `failure_count == 0`. |
| `report` | Plain-text summary and outcome lists. |

Lifecycle failures return a typed [`TestError`](https://docs.rs/vanilla-test/latest/vanilla_test/enum.TestError.html)
without changing the suite.

Rust uses its own type system, comparison operators, and assertion macros. The
JavaScript-only `strong-type` validators, Web completion events, busy-loop
`delay()`, browser support, and V8 coverage CLI are intentionally not wrapped or
duplicated here.

## Development

```sh
cargo fmt --check
cargo test
cargo package
```

The JavaScript and Rust packages share major and minor versions. Patch versions
may advance independently for language-specific fixes. Every GitHub release is
an aggregate snapshot containing the current package artifact and exact version
for every supported language. Its numeric tag and title are the monotonically
increasing repository bundle version within that shared major/minor line.
