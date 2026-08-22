const status = document.querySelector('[data-rust-browser-status]');
const detail = document.querySelector('[data-rust-browser-detail]');

try {
    const response = await fetch('./vanilla-test-tests.wasm');
    if (!response.ok) throw new Error(`WebAssembly request returned ${response.status}.`);
    const { instance } = await WebAssembly.instantiateStreaming(response);
    if (typeof instance.exports.main !== 'function') {
        throw new TypeError('The Rust WebAssembly module does not export main().');
    }
    const exitCode = instance.exports.main();
    if (exitCode !== 0) throw new Error(`The Rust test harness exited with status ${exitCode}.`);
    document.documentElement.dataset.rustBrowser = 'passed';
    status.textContent = 'Passed';
    detail.textContent = 'The same safe Rust unit-test inventory completed as WebAssembly in this browser.';
} catch (error) {
    document.documentElement.dataset.rustBrowser = 'failed';
    status.textContent = 'Failed';
    detail.textContent = error?.message || String(error);
    console.error(error);
}
