/* ==========================================================================
   Screen Pet
   - Runs from your cursor / finger when you chase it
   - Gets cornered against the edges of the screen ("trapped")
   - Can be picked up (drag) and thrown, and poked (click / tap)
   - Wanders around aimlessly, and gets dizzy (spinning eyes) when it hits a wall hard
   While it is chased, trapped, held or poked it turns the darker blue
   (--accent-dark in style.css).
   ========================================================================== */
(() => {
    'use strict';

    // Tweak the feel here
    const CONFIG = {
        fleeRadius: 120,            // px past the pet's edge where it notices you
        fleeAccel: 2600,            // px/s², how hard it runs
        damping: 2.6,               // friction, higher = stops sooner
        maxSpeed: 2400,             // px/s, hard speed limit
        bounce: 0.6,                // wall bounce after a throw (0 = none, 1 = perfect)
        throwBoost: 1,              // multiplier on throw speed
        trappedSpeed: 70,           // px/s: slower than this while pinned to a wall = trapped
        trappedDelay: 0.12,         // s pinned before the trapped look kicks in
        chasedLinger: 350,          // ms the chased look stays after you back off
        pokeTime: 450,              // ms the poked look lasts
        pokeKick: 220,              // px/s shove away from where you poked
        wander: true,               // drift around aimlessly when nobody is bothering it
        wanderSpeed: 95,            // px/s, average drifting speed
        wanderTurn: 0.9,            // rad/s, how sharply it curves while drifting
        dizzySpeed: 320,            // px/s: hitting a wall faster than this makes it dizzy
        dizzyTime: 1300,            // ms the eyes spin
        dizzySpin: 1.8,             // eye revolutions per second
        blinkEvery: [2000, 6000],   // ms between blinks
    };

    const pet = document.getElementById('pet');
    const body = pet.querySelector('.body');
    const eyes = Array.from(pet.querySelectorAll('.eye'));
    const pupils = Array.from(pet.querySelectorAll('.pupil'));
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const rand = (lo, hi) => lo + Math.random() * (hi - lo);

    // --- State ---------------------------------------------------------------
    let W = window.innerWidth;
    let H = window.innerHeight;
    let size = pet.offsetWidth || 150;
    let R = size / 2;

    let x = W / 2, y = H / 2;           // pet centre
    let vx = 0, vy = 0;                 // px/s

    let sx = 1, sy = 1, dsx = 0, dsy = 0;   // squash & stretch springs
    let rot = 0;
    let breathAmp = 1;

    const pointer = { x: 0, y: 0, active: false };
    let held = false;
    const grab = { id: null, x: 0, y: 0 };
    let down = null;                    // where / when the current press started
    let heldVx = 0, heldVy = 0;         // smoothed hand speed, used for throws

    let chasedUntil = 0;
    let pokedUntil = 0;
    let dizzyUntil = 0;
    let pinnedFor = 0;
    let trapped = false;

    const fleeDir = { x: 1, y: 0 };     // last "away from the cursor" direction

    // Aimless wandering: a heading that slowly curls around, plus a changing pace
    let wanderAngle = rand(0, Math.PI * 2);
    let wanderSpin = 0, wanderSpinTarget = 0;
    let wanderPace = 1, wanderPaceTarget = 1;
    let nextWanderChange = 0;

    const look = pupils.map(() => ({ x: 0, y: 0 }));   // current pupil offsets

    function measure() {
        W = window.innerWidth;
        H = window.innerHeight;
        size = pet.offsetWidth || size;
        R = size / 2;
        x = clamp(x, R, Math.max(R, W - R));
        y = clamp(y, R, Math.max(R, H - R));
    }
    window.addEventListener('resize', measure);
    measure();

    // --- Pointer tracking (mouse, pen and touch) -------------------------------
    function setPointer(e) {
        if (held && e.pointerId !== grab.id) return;    // ignore a second finger while holding
        pointer.x = e.clientX;
        pointer.y = e.clientY;
        pointer.active = true;
    }
    window.addEventListener('pointermove', setPointer, { passive: true });
    window.addEventListener('pointerdown', setPointer, { passive: true });

    // A finger that lifts is no longer "chasing" anything
    window.addEventListener('pointerup', (e) => {
        if (e.pointerType !== 'mouse' && !held) pointer.active = false;
    }, { passive: true });

    // Cursor left the window
    document.documentElement.addEventListener('mouseleave', () => {
        if (!held) pointer.active = false;
    });
    window.addEventListener('blur', () => {
        pointer.active = false;
        if (held) endHold(null);
    });

    // --- Pick up / poke -----------------------------------------------------------
    body.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();

        held = true;
        grab.id = e.pointerId;
        grab.x = e.clientX - x;
        grab.y = e.clientY - y;
        down = { x: e.clientX, y: e.clientY, t: performance.now() };

        vx = vy = 0;
        heldVx = heldVy = 0;
        trapped = false;
        pinnedFor = 0;

        try { body.setPointerCapture(e.pointerId); } catch (_) { /* not fatal */ }
    });

    body.addEventListener('pointerup', (e) => endHold(e));
    body.addEventListener('pointercancel', (e) => endHold(e));
    body.addEventListener('lostpointercapture', (e) => endHold(e));
    body.addEventListener('contextmenu', (e) => e.preventDefault());

    function endHold(e) {
        if (!held) return;
        if (e && e.pointerId !== grab.id) return;
        held = false;

        const isTap = e && e.type === 'pointerup' && down &&
            Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8 &&
            performance.now() - down.t < 350;

        if (isTap) {
            poke(e.clientX, e.clientY);
        } else {
            // Throw it with whatever speed your hand had
            const speed = Math.hypot(heldVx, heldVy);
            if (speed > 40) {
                const s = Math.min(CONFIG.maxSpeed, speed * CONFIG.throwBoost) / speed;
                vx = heldVx * s;
                vy = heldVy * s;
            }
        }

        if (e && e.pointerType !== 'mouse') pointer.active = false;
        down = null;
    }

    function poke(px, py) {
        pokedUntil = performance.now() + CONFIG.pokeTime;

        // Shoved away from the spot you poked, and squished along that direction
        let dx = x - px, dy = y - py;
        const d = Math.hypot(dx, dy) || 1;
        dx /= d; dy /= d;
        vx = dx * CONFIG.pokeKick;
        vy = dy * CONFIG.pokeKick;

        const ax = Math.abs(dx), ay = Math.abs(dy);
        sx = 1 - 0.26 * ax + 0.2 * ay;
        sy = 1 - 0.26 * ay + 0.2 * ax;
        dsx = dsy = 0;
    }

    // --- Simulation ---------------------------------------------------------------
    function update(dt, now) {
        let fleeing = false;

        if (held) {
            // Follow the hand, remembering how fast it moves so we can throw
            const tx = clamp(pointer.x - grab.x, R, Math.max(R, W - R));
            const ty = clamp(pointer.y - grab.y, R, Math.max(R, H - R));
            const k = 1 - Math.exp(-dt * 14);
            heldVx += ((tx - x) / dt - heldVx) * k;
            heldVy += ((ty - y) / dt - heldVy) * k;
            x = tx;
            y = ty;
            pinnedFor = 0;
            trapped = false;
            return;
        }

        let ax = 0, ay = 0;

        // Run from the cursor
        if (pointer.active) {
            let dx = x - pointer.x;
            let dy = y - pointer.y;
            let dist = Math.hypot(dx, dy);
            if (dist < 1) {                         // cursor dead-centre: keep the last direction
                dx = fleeDir.x; dy = fleeDir.y; dist = 1;
            } else {
                fleeDir.x = dx / dist; fleeDir.y = dy / dist;
            }
            const reach = R + CONFIG.fleeRadius;
            if (dist < reach) {
                const urgency = 0.35 + 0.65 * (1 - dist / reach);
                ax = (dx / dist) * CONFIG.fleeAccel * urgency;
                ay = (dy / dist) * CONFIG.fleeAccel * urgency;
                fleeing = true;
                chasedUntil = now + CONFIG.chasedLinger;
                wanderAngle = Math.atan2(ay, ax);      // carry on in the direction it ran
            }
        }

        vx += ax * dt;
        vy += ay * dt;

        const wandering = !fleeing && CONFIG.wander && !reduceMotion.matches;

        if (!wandering) {
            // Friction
            const damp = Math.exp(-CONFIG.damping * dt);
            vx *= damp;
            vy *= damp;
        } else {
            // Drift around aimlessly: the heading curls left and right at random
            if (now > nextWanderChange) {
                wanderSpinTarget = rand(-1, 1) * CONFIG.wanderTurn;
                wanderPaceTarget = rand(0.5, 1.4);
                nextWanderChange = now + rand(600, 2200);
            }
            wanderSpin += (wanderSpinTarget - wanderSpin) * (1 - Math.exp(-dt * 1.5));
            wanderPace += (wanderPaceTarget - wanderPace) * (1 - Math.exp(-dt * 1.2));
            wanderAngle += wanderSpin * dt;

            // Curve away from the screen edges before reaching them
            const margin = R + 70;
            let px = 0, py = 0;
            if (x < R + margin)         px += 1 - (x - R) / margin;
            if (x > W - R - margin)     px -= 1 - (W - R - x) / margin;
            if (y < R + margin)         py += 1 - (y - R) / margin;
            if (y > H - R - margin)     py -= 1 - (H - R - y) / margin;
            const push = Math.hypot(px, py);
            if (push > 0.001) {
                const want = Math.atan2(py, px);
                const diff = Math.atan2(Math.sin(want - wanderAngle), Math.cos(want - wanderAngle));
                wanderAngle += diff * (1 - Math.exp(-dt * 4 * Math.min(1, push * 1.5)));
            }

            const speed = CONFIG.wanderSpeed * wanderPace;
            const k = 1 - Math.exp(-dt * 2.5);
            vx += (Math.cos(wanderAngle) * speed - vx) * k;
            vy += (Math.sin(wanderAngle) * speed - vy) * k;
        }

        const sp = Math.hypot(vx, vy);
        if (sp > CONFIG.maxSpeed) {
            vx *= CONFIG.maxSpeed / sp;
            vy *= CONFIG.maxSpeed / sp;
        }

        // Move, and bounce / squash off the screen edges
        const minX = R, maxX = Math.max(R, W - R);
        const minY = R, maxY = Math.max(R, H - R);
        let nx = x + vx * dt;
        let ny = y + vy * dt;
        const restitution = fleeing ? 0 : CONFIG.bounce;   // a pet running into a wall stops against it

        let hitSpeed = 0;
        if (nx < minX || nx > maxX) {
            hitSpeed = Math.max(hitSpeed, Math.abs(vx));
            squashHit(Math.abs(vx), true);
            nx = clamp(nx, minX, maxX);
            vx = -vx * restitution;
        }
        if (ny < minY || ny > maxY) {
            hitSpeed = Math.max(hitSpeed, Math.abs(vy));
            squashHit(Math.abs(vy), false);
            ny = clamp(ny, minY, maxY);
            vy = -vy * restitution;
        }
        // Slammed into a wall: dizzy, eyes spin
        if (hitSpeed > CONFIG.dizzySpeed && !reduceMotion.matches) {
            dizzyUntil = now + CONFIG.dizzyTime;
        }
        x = nx;
        y = ny;

        // Trapped = being chased, pinned against an edge and going nowhere
        const atWall = x <= minX + 0.5 || x >= maxX - 0.5 || y <= minY + 0.5 || y >= maxY - 0.5;
        if (fleeing && atWall && Math.hypot(vx, vy) < CONFIG.trappedSpeed) {
            pinnedFor += dt;
        } else {
            pinnedFor = 0;
        }
        trapped = pinnedFor > CONFIG.trappedDelay;
    }

    function squashHit(speed, horizontal) {
        const amount = Math.min(0.32, speed / 2600);
        if (horizontal) {
            sx = Math.max(0.6, sx - amount);
            sy = Math.min(1.4, sy + amount * 0.7);
        } else {
            sy = Math.max(0.6, sy - amount);
            sx = Math.min(1.4, sx + amount * 0.7);
        }
    }

    // --- Drawing --------------------------------------------------------------------
    function render(dt, now) {
        const poked = now < pokedUntil;
        const chased = !held && now < chasedUntil;
        const dizzy = !held && now < dizzyUntil;

        // Read layout first, then write
        const eyeRects = eyes.map((eye) => eye.getBoundingClientRect());

        // Squash springs settle back to a circle
        dsx += ((1 - sx) * 170 - dsx * 13) * dt;
        dsy += ((1 - sy) * 170 - dsy * 13) * dt;
        sx += dsx * dt;
        sy += dsy * dt;

        // Breathing (paused while held, like the original)
        const wantBreath = held || reduceMotion.matches ? 0 : 1;
        breathAmp += (wantBreath - breathAmp) * (1 - Math.exp(-dt * 8));
        const breathe = 1 + 0.02 * (1 - Math.cos((now / 3000) * Math.PI * 2)) * breathAmp;

        // Dangle when carried, lean a little when running
        const rotTarget = held ? clamp(heldVx / 45, -24, 24) : clamp(vx / 90, -8, 8);
        rot += (rotTarget - rot) * (1 - Math.exp(-dt * 10));

        pet.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
        body.style.transform = `rotate(${rot.toFixed(2)}deg) scale(${(sx * breathe).toFixed(3)}, ${(sy * breathe).toFixed(3)})`;

        pet.classList.toggle('is-held', held);
        pet.classList.toggle('is-poked', poked);
        pet.classList.toggle('is-chased', chased);
        pet.classList.toggle('is-trapped', trapped);
        pet.classList.toggle('is-dizzy', dizzy);

        // Eyes follow the cursor; with no cursor they look where the pet is heading
        let target = null;
        if (pointer.active) {
            target = pointer;
        } else if (Math.hypot(vx, vy) > 25) {
            target = { x: x + vx * 4, y: y + vy * 4 };
        }
        const maxTravel = size * 0.04;
        const ease = 1 - Math.exp(-dt * 25);

        pupils.forEach((pupil, i) => {
            const r = eyeRects[i];
            let tx = 0, ty = 0;
            if (dizzy) {
                // Pupils run in a circle; the swirl calms down over the last moment
                const angle = (now / 1000) * CONFIG.dizzySpin * Math.PI * 2;
                const fade = Math.min(1, (dizzyUntil - now) / 250);
                tx = Math.cos(angle) * size * 0.045 * fade;
                ty = Math.sin(angle) * size * 0.045 * fade;
            } else if (target) {
                const cx = r.left + r.width / 2;
                const cy = r.top + r.height / 2;
                const angle = Math.atan2(target.y - cy, target.x - cx);
                const dist = Math.min(maxTravel, Math.hypot(target.x - cx, target.y - cy) / 15);
                tx = Math.cos(angle) * dist;
                ty = Math.sin(angle) * dist;
            }
            look[i].x += (tx - look[i].x) * ease;
            look[i].y += (ty - look[i].y) * ease;
            pupil.style.transform = `translate(${look[i].x.toFixed(2)}px, ${look[i].y.toFixed(2)}px)`;
        });
    }

    let last = performance.now();
    function frame(now) {
        const dt = clamp((now - last) / 1000, 0.001, 1 / 20);
        last = now;
        update(dt, now);
        render(dt, now);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    // --- Automatic blinking -----------------------------------------------------------
    function randomBlink() {
        setTimeout(() => {
            eyes.forEach((eye) => eye.classList.add('blink'));
            setTimeout(() => {
                eyes.forEach((eye) => eye.classList.remove('blink'));
                randomBlink();
            }, 150);
        }, rand(...CONFIG.blinkEvery));
    }
    randomBlink();
})();
