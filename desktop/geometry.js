'use strict';
/**
 * Pure helpers for the desktop app's "background" mode: turning the raw window rectangles
 * reported by the native helpers into the obstacles the pet bumps into, and tracking the
 * desktop's drag-selection box. No Electron in here so it can be unit tested with plain Node.
 *
 * Coordinates: "screen" = the operating system's desktop space (in DIPs), "local" = relative
 * to the top-left corner of the display the pet lives on (which is what script.js uses).
 */

const MIN_THICKNESS = 16;          // ignore slivers (auto-hidden taskbars, 1px shadows, ...)
const DRAG_THRESHOLD = 4;          // px the mouse must travel before it counts as a selection box
const START_PADDING = 10;          // a press this close to a window edge is a resize, not a box

const round = (n) => Math.round(n);

function intersect(a, b) {
    const x1 = Math.max(a.x, b.x);
    const y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.width, b.x + b.width);
    const y2 = Math.min(a.y + a.height, b.y + b.height);
    return x2 > x1 && y2 > y1 ? { x: x1, y: y1, width: x2 - x1, height: y2 - y1 } : null;
}

/**
 * @param rects   [{x, y, width, height}] windows in screen space
 * @param origin  {x, y} top-left of the pet's display in screen space
 * @param size    {w, h} size of that display
 * @returns       [{x, y, w, h}] in local space, clipped to the display, in a stable order
 */
function toLocalObstacles(rects, origin, size) {
    const bounds = { x: origin.x, y: origin.y, width: size.w, height: size.h };
    const out = [];
    for (const r of rects) {
        if (!r || !isFinite(r.x + r.y + r.width + r.height)) continue;
        const c = intersect(r, bounds);
        if (!c || c.width < MIN_THICKNESS || c.height < MIN_THICKNESS) continue;
        out.push({ x: round(c.x - origin.x), y: round(c.y - origin.y), w: round(c.width), h: round(c.height) });
    }
    out.sort((a, b) => a.x - b.x || a.y - b.y || a.w - b.w || a.h - b.h);
    return out;
}

function pointInRects(p, rects, pad = 0) {
    for (const r of rects) {
        if (p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad) return true;
    }
    return false;
}

/**
 * Follows the mouse while the primary button is down and works out the rubber-band box the
 * desktop draws when you drag across empty space. A drag only counts if it STARTED on empty
 * desktop (not on a window, a menu, the taskbar or the pet itself).
 */
class SelectionTracker {
    constructor() { this.reset(); }

    reset() {
        this.down = false;
        this.armed = false;
        this.start = null;
        this.rect = null;
    }

    /** Button went down at `cursor` (local px). `onEmptyDesktop` is decided by the caller. */
    press(cursor, onEmptyDesktop) {
        this.down = true;
        this.armed = !!onEmptyDesktop;
        this.start = { x: cursor.x, y: cursor.y };
        this.rect = null;
    }

    /** Mouse moved. Returns the current box ({x, y, w, h}, clipped to the display) or null. */
    move(cursor, size) {
        if (!this.down || !this.armed) return this.rect = null;
        const dx = cursor.x - this.start.x;
        const dy = cursor.y - this.start.y;
        if (!this.rect && Math.hypot(dx, dy) < DRAG_THRESHOLD) return null;
        const x1 = Math.max(0, Math.min(this.start.x, cursor.x));
        const y1 = Math.max(0, Math.min(this.start.y, cursor.y));
        const x2 = Math.min(size.w, Math.max(this.start.x, cursor.x));
        const y2 = Math.min(size.h, Math.max(this.start.y, cursor.y));
        const w = x2 - x1, h = y2 - y1;
        this.rect = (w >= DRAG_THRESHOLD && h >= DRAG_THRESHOLD)
            ? { x: round(x1), y: round(y1), w: round(w), h: round(h) }
            : null;
        return this.rect;
    }

    release() { this.reset(); }
}

module.exports = { MIN_THICKNESS, DRAG_THRESHOLD, START_PADDING, intersect, toLocalObstacles, pointInRects, SelectionTracker };
