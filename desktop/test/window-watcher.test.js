'use strict';
const assert = require('assert');
const { WindowWatcher, LineSplitter, parseMessage, helperCommand } = require('../window-watcher');

let passed = 0;
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

test('line splitter reassembles messages cut in the middle', () => {
    const s = new LineSplitter();
    assert.deepStrictEqual(s.push('{"t":"b","l"'), []);
    assert.deepStrictEqual(s.push(':1}\n{"t":"ready"}\n{"t'), ['{"t":"b","l":1}', '{"t":"ready"}']);
    assert.deepStrictEqual(s.push('":"b","l":0}\n'), ['{"t":"b","l":0}']);
});

test('garbage lines are ignored, not fatal', () => {
    assert.strictEqual(parseMessage('WARNING: something'), null);
    assert.deepStrictEqual(parseMessage('{"t":"b","l":1}'), { t: 'b', l: 1 });
});

test('every platform gets a helper command, and the pet pid is passed so it can ignore its own overlay', () => {
    const o = { screenSize: { w: 1920, h: 1080 }, overlayId: 1234 };
    const win = helperCommand('win32', o), mac = helperCommand('darwin', o), lin = helperCommand('linux', o);
    assert(/powershell/i.test(win.cmd) && win.args.includes('-SelfPid') && win.args.includes(String(process.pid)));
    assert(mac.cmd === '/usr/bin/osascript' && mac.args.includes('JavaScript') && mac.args.includes(String(process.pid)));
    assert(lin.cmd === 'python3' && lin.args.includes('1234') && lin.args.includes('--screen'));
    assert.strictEqual(helperCommand('freebsd', o), null);
});

test('a helper that cannot start is reported as unavailable instead of looping forever', async () => {
    const w = new WindowWatcher(() => ({ screenSize: { w: 100, h: 100 } }), { platform: 'win32' });
    // pretend PowerShell is somewhere that does not exist
    const realEnv = process.env.SystemRoot;
    process.env.SystemRoot = '/definitely/not/here';
    await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('never reported unavailable')), 6000);
        w.on('unavailable', () => { clearTimeout(t); resolve(); });
        w.start();
    });
    w.stop();
    process.env.SystemRoot = realEnv;
});

(async () => {
    for (const t of tests) {
        try { await t.fn(); passed++; console.log('  ok   ' + t.name); }
        catch (e) { console.error('  FAIL ' + t.name + '\n       ' + e.message); process.exitCode = 1; }
    }
    console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
})();
