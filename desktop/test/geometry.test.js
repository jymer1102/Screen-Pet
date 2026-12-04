'use strict';
const assert = require('assert');
const g = require('../geometry');

let passed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log('  ok   ' + name); }
    catch (e) { console.error('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}

test('windows are clipped to the display and moved into local coordinates', () => {
    // second monitor starting at x=1920; a window straddles the two monitors
    const out = g.toLocalObstacles(
        [{ x: 1800, y: 100, width: 400, height: 300 }],
        { x: 1920, y: 0 }, { w: 1920, h: 1080 });
    assert.deepStrictEqual(out, [{ x: 0, y: 100, w: 280, h: 300 }]);
});

test('windows on another monitor are dropped', () => {
    const out = g.toLocalObstacles([{ x: 0, y: 0, width: 800, height: 600 }], { x: 1920, y: 0 }, { w: 1920, h: 1080 });
    assert.deepStrictEqual(out, []);
});

test('slivers and junk are dropped', () => {
    const out = g.toLocalObstacles([
        { x: 0, y: 1078, width: 1920, height: 2 },          // auto-hidden taskbar
        { x: 10, y: 10, width: NaN, height: 50 },
        null,
        { x: 100, y: 100, width: 200, height: 200 },
    ], { x: 0, y: 0 }, { w: 1920, h: 1080 });
    assert.deepStrictEqual(out, [{ x: 100, y: 100, w: 200, h: 200 }]);
});

test('output order does not depend on z-order, so unchanged windows do not trigger updates', () => {
    const a = { x: 10, y: 10, width: 100, height: 100 }, b = { x: 300, y: 50, width: 200, height: 100 };
    const o = { x: 0, y: 0 }, s = { w: 1920, h: 1080 };
    assert.deepStrictEqual(g.toLocalObstacles([a, b], o, s), g.toLocalObstacles([b, a], o, s));
});

test('selection box: starts on empty desktop, grows with the mouse, ends on release', () => {
    const t = new g.SelectionTracker();
    const size = { w: 1000, h: 800 };
    t.press({ x: 200, y: 200 }, true);
    assert.strictEqual(t.move({ x: 202, y: 201 }, size), null, 'tiny movement is a click, not a box');
    assert.deepStrictEqual(t.move({ x: 100, y: 300 }, size), { x: 100, y: 200, w: 100, h: 100 }, 'dragging up-and-left still gives a normal box');
    assert.deepStrictEqual(t.move({ x: 5000, y: 5000 }, size), { x: 200, y: 200, w: 800, h: 600 }, 'clipped to the display');
    t.release();
    assert.strictEqual(t.move({ x: 500, y: 500 }, size), null);
});

test('selection box: a drag that started on a window or the pet never counts', () => {
    const t = new g.SelectionTracker();
    t.press({ x: 200, y: 200 }, false);
    assert.strictEqual(t.move({ x: 600, y: 600 }, { w: 1000, h: 800 }), null);
});

test('pointInRects pads window edges so starting a resize is not a selection box', () => {
    const rects = [{ x: 100, y: 100, w: 200, h: 200 }];
    assert.strictEqual(g.pointInRects({ x: 305, y: 150 }, rects, 0), false);
    assert.strictEqual(g.pointInRects({ x: 305, y: 150 }, rects, g.START_PADDING), true);
    assert.strictEqual(g.pointInRects({ x: 400, y: 150 }, rects, g.START_PADDING), false);
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
