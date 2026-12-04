'use strict';
// Runs the real script.js in a tiny fake browser and checks how the pet behaves.
//   node desktop/test/pet-physics.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', '..', 'script.js'), 'utf8');

function fakeElement(props = {}) {
    const classes = new Set();
    return Object.assign({
        style: {},
        offsetWidth: 150,
        classList: {
            toggle: (n, on) => (on ? classes.add(n) : classes.delete(n)),
            add: (n) => classes.add(n),
            remove: (n) => classes.delete(n),
            contains: (n) => classes.has(n),
        },
        addEventListener() {},
        querySelector: () => fakeElement(),
        querySelectorAll: () => [fakeElement(), fakeElement()],
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }),
        setPointerCapture() {},
    }, props);
}

// Boots script.js. With `desktop` it also provides window.screenPetDesktop like the preload does.
function boot({ W = 1280, H = 720, desktop = false, seed = 1 } = {}) {
    let frameCb = null;
    const handlers = {};
    const sent = [];
    const pet = fakeElement();
    const bodyHandlers = {};
    const bodyEl = fakeElement({ addEventListener: (type, fn) => { bodyHandlers[type] = fn; } });
    pet.querySelector = () => bodyEl;
    const eyes = [fakeElement(), fakeElement()];
    pet.querySelectorAll = (sel) => (sel === '.eye' || sel === '.pupil' ? eyes : []);

    let t = 0;
    let s = seed;
    const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };

    const window = {
        innerWidth: W, innerHeight: H,
        addEventListener() {},
        matchMedia: () => ({ matches: false }),
    };
    if (desktop) {
        window.screenPetDesktop = {
            onCursor: (cb) => { handlers.cursor = cb; },
            onObstacles: (cb) => { handlers.obstacles = cb; },
            setInteractive: (on) => sent.push(on),
        };
    }
    const sandbox = {
        window,
        document: {
            getElementById: () => pet,
            documentElement: fakeElement(),
        },
        performance: { now: () => t },
        requestAnimationFrame: (cb) => { frameCb = cb; },
        setTimeout: () => 0,
        Math: Object.create(Math, { random: { value: rnd } }),
        console,
    };
    sandbox.window.window = window;
    vm.createContext(sandbox);
    vm.runInContext(SOURCE, sandbox, { filename: 'script.js' });

    return {
        pet, sent, handlers,
        step(ms = 16) { t += ms; const cb = frameCb; frameCb = null; cb(t); },
        run(seconds) { for (let i = 0; i < seconds * 62.5; i++) this.step(16); },
        // The pet's position is encoded in the transform string script.js writes
        pos() {
            const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(pet.style.transform);
            return { x: +m[1], y: +m[2] };
        },
        has: (c) => pet.classList.contains(c),
        // Mouse button down on the pet / up anywhere, like the browser would deliver them
        press(x, y) { bodyHandlers.pointerdown({ type: 'pointerdown', pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y, preventDefault() {} }); },
        release(x, y) { bodyHandlers.pointerup({ type: 'pointerup', pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y }); },
    };
}

const R = 75;   // pet is 150px wide in this harness
function circleHitsRect(p, o) {
    const dx = p.x - Math.max(o.x, Math.min(p.x, o.x + o.w));
    const dy = p.y - Math.max(o.y, Math.min(p.y, o.y + o.h));
    return Math.hypot(dx, dy) < R - 0.5;
}

let passed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log('  ok   ' + name); }
    catch (e) { console.error('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}

// ---------------------------------------------------------------------------------------------
test('website mode: no host, pet wanders and stays on screen', () => {
    const g = boot();
    g.run(20);
    const p = g.pos();
    assert(p.x >= R - 1 && p.x <= 1280 - R + 1 && p.y >= R - 1 && p.y <= 720 - R + 1, JSON.stringify(p));
    assert(!g.has('is-away'));
});

test('desktop mode: flees from the global cursor', () => {
    const g = boot({ desktop: true });
    g.run(1);
    const before = g.pos();
    g.handlers.cursor({ x: before.x - 60, y: before.y, active: true });   // right next to it, on its left
    g.run(0.5);
    assert(g.pos().x > before.x + 20, 'should have run to the right, was ' + before.x + ' now ' + g.pos().x);
    assert(g.has('is-chased'));
});

test('desktop mode: becomes clickable only while the cursor is on it', () => {
    const g = boot({ desktop: true });
    g.run(0.5);
    const p = g.pos();
    g.handlers.cursor({ x: 5, y: 5, active: true });
    g.step();
    assert.deepStrictEqual(g.sent, [], 'far cursor must not make it clickable');
    g.handlers.cursor({ x: p.x, y: p.y, active: true });
    g.step();
    assert.strictEqual(g.sent[g.sent.length - 1], true);
    g.handlers.cursor({ x: 5, y: 5, active: true });
    g.run(0.3);
    assert.strictEqual(g.sent[g.sent.length - 1], false);
});

test('background: never ends up inside a window, however long it roams', () => {
    for (const seed of [1, 7, 42, 99]) {
        const g = boot({ desktop: true, seed });
        const wins = [
            { x: 100, y: 100, w: 400, h: 300 },
            { x: 700, y: 250, w: 350, h: 380 },
            { x: 0, y: 690, w: 1280, h: 30 },    // taskbar
        ];
        g.handlers.obstacles(wins);
        for (let i = 0; i < 62.5 * 60; i++) {
            g.step();
            const p = g.pos();
            for (const o of wins) assert(!circleHitsRect(p, o), `seed ${seed} frame ${i}: pet at ${JSON.stringify(p)} overlaps ${JSON.stringify(o)}`);
        }
    }
});

test('background: a thrown pet cannot tunnel through a thin obstacle, even on a slow frame', () => {
    // Grab the pet, whip it towards a 20px wall at full throw speed, let go, then play slow 50ms frames.
    for (let off = 0; off < 130; off += 5) {
        const g = boot({ desktop: true });
        const wall = { x: 300, y: 0, w: 20, h: 720 };
        g.handlers.obstacles([wall]);
        g.step(16);
        const start = g.pos();
        g.handlers.cursor({ x: start.x, y: start.y, active: true });
        g.press(start.x, start.y);
        const releaseX = wall.x + wall.w + 75 + 40 + off;      // where the hand lets go
        const startX = releaseX + 6 * 60;                      // so the last 6 frames move 60px each
        g.handlers.cursor({ x: startX, y: 360, active: true });
        for (let i = 0; i < 40; i++) g.step(16);               // settle there (slowly)
        for (let i = 1; i <= 6; i++) {                         // the flick: 60px per 16ms = 3750px/s
            g.handlers.cursor({ x: startX - i * 60, y: 360, active: true });
            g.step(16);
        }
        g.release(releaseX, 360);
        for (let i = 0; i < 60; i++) {
            g.step(50);
            assert(!circleHitsRect(g.pos(), wall), `offset ${off}: overlapped the wall at frame ${i}`);
            assert(g.pos().x > wall.x + wall.w, `offset ${off}: tunnelled through the wall at frame ${i} (x=${g.pos().x})`);
        }
    }
});

test('background: a window dropped on top of the pet shoves it out', () => {
    const g = boot({ desktop: true });
    g.run(0.5);
    const p = g.pos();
    const win = { x: p.x - 200, y: p.y - 150, w: 400, h: 300 };    // pet centre is inside it
    g.handlers.obstacles([win]);
    g.run(0.2);
    assert(!circleHitsRect(g.pos(), win), 'still overlapping: ' + JSON.stringify(g.pos()));
});

test('background: hides when a maximised window leaves no room, comes back when it closes', () => {
    const g = boot({ desktop: true });
    g.run(0.5);
    g.handlers.obstacles([{ x: 0, y: 0, w: 1280, h: 690 }, { x: 0, y: 690, w: 1280, h: 30 }]);
    g.step();
    assert(g.has('is-away'), 'should be tucked away');
    assert.strictEqual(g.sent[g.sent.length - 1] === true, false, 'must not be clickable while away');
    g.handlers.obstacles([{ x: 0, y: 690, w: 1280, h: 30 }]);    // window closed, taskbar remains
    g.step();
    assert(!g.has('is-away'), 'should be back');
    assert(!circleHitsRect(g.pos(), { x: 0, y: 690, w: 1280, h: 30 }));
});

test('background: the temporary selection box never makes the pet vanish', () => {
    const g = boot({ desktop: true });
    g.handlers.obstacles([{ x: 0, y: 0, w: 1280, h: 720, sel: true }]);
    g.step();
    assert(!g.has('is-away'));
});

test('background: cornered against a window it shows the trapped look', () => {
    const g = boot({ desktop: true });
    g.handlers.obstacles([{ x: 0, y: 0, w: 1280 - 240, h: 720 }]);   // only a 240px strip on the right is free
    g.run(0.5);
    // chase it from the left against the window's edge... it is already pinned by the strip's walls
    let trapped = false;
    for (let i = 0; i < 300 && !trapped; i++) {
        const p = g.pos();
        g.handlers.cursor({ x: p.x - 100, y: p.y, active: true });
        g.step();
        trapped = g.has('is-trapped');
    }
    assert(trapped, 'never looked trapped');
});

test('switching back to no obstacles lets it roam the whole screen again', () => {
    const g = boot({ desktop: true });
    g.handlers.obstacles([{ x: 0, y: 0, w: 900, h: 720 }]);
    g.run(5);
    g.handlers.obstacles([]);
    let maxLeft = Infinity;
    for (let i = 0; i < 62.5 * 60; i++) { g.step(); maxLeft = Math.min(maxLeft, g.pos().x); }
    assert(maxLeft < 800, 'pet never left the strip; min x was ' + maxLeft);
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
