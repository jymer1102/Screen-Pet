'use strict';
const assert = require('assert');
const { parseArgs } = require('../../bin/screen-pet');

let passed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log('  ok   ' + name); }
    catch (e) { console.error('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}

test('no arguments starts the pet without changing the saved mode', () => {
    assert.deepStrictEqual(parseArgs([]).flags, []);
    assert.strictEqual(parseArgs([]).action, 'start');
});
test('background / foreground set the mode, as a word or as a flag', () => {
    assert.deepStrictEqual(parseArgs(['foreground']).flags, ['--mode=foreground']);
    assert.deepStrictEqual(parseArgs(['start', '--foreground']).flags, ['--mode=foreground']);
    assert.deepStrictEqual(parseArgs(['--background']).flags, ['--mode=background']);
});
test('show / hide / stop', () => {
    assert.deepStrictEqual(parseArgs(['show']).flags, ['--visible=true']);
    assert.deepStrictEqual(parseArgs(['hide']).flags, ['--visible=false']);
    assert.deepStrictEqual(parseArgs(['stop']).flags, ['--quit']);
});
test('help and version win over everything', () => {
    assert.strictEqual(parseArgs(['stop', '--help']).action, 'help');
    assert.strictEqual(parseArgs(['-v']).action, 'version');
});
test('unknown commands are an error, not a silent start', () => {
    const r = parseArgs(['dance']);
    assert.strictEqual(r.action, 'error');
    assert(/dance/.test(r.error));
});
test('--attach is remembered', () => {
    assert.strictEqual(parseArgs(['--attach']).attach, true);
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
