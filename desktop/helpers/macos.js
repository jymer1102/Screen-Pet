// Screen Pet: macOS window watcher (JavaScript for Automation).
//   osascript -l JavaScript macos.js <parentPid> <screenWidth> <screenHeight>
// Prints one JSON object per line on stdout:
//   {"t":"ready"}
//   {"t":"w","r":[[x,y,w,h],...]}   every on-screen window, menu and bar (points, top-left origin)
//   {"t":"b","l":1}                 primary mouse button went down (l=1) / up (l=0)
// Needs no special permissions: window positions are not protected, only window titles are.
ObjC.import('Foundation');
ObjC.import('AppKit');
ObjC.import('CoreGraphics');
ObjC.import('stdlib');

function emit(obj) {
    const data = $(JSON.stringify(obj) + '\n').dataUsingEncoding($.NSUTF8StringEncoding);
    $.NSFileHandle.fileHandleWithStandardOutput.writeData(data);
}

function snapshot(selfPid, screenArea) {
    // 1 = on screen only, 16 = without the wallpaper and desktop icons
    const raw = $.CGWindowListCopyWindowInfo(17, 0);
    const list = ObjC.deepUnwrap(ObjC.castRefToObject(raw)) || [];
    const rects = [];
    for (let i = 0; i < list.length; i++) {
        const w = list[i];
        if (w.kCGWindowOwnerPID === selfPid) continue;                 // the pet's own overlay
        const layer = w.kCGWindowLayer || 0;
        if (layer < 0) continue;                                       // wallpaper / desktop icons
        if (w.kCGWindowAlpha !== undefined && w.kCGWindowAlpha < 0.05) continue;
        const b = w.kCGWindowBounds;
        if (!b || b.Width < 16 || b.Height < 16) continue;
        // Big see-through helper windows at special layers would block the whole screen
        if (layer !== 0 && screenArea > 0 && b.Width * b.Height > screenArea * 0.5) continue;
        rects.push([Math.round(b.X), Math.round(b.Y), Math.round(b.Width), Math.round(b.Height)]);
    }
    return rects;
}

function run(argv) {
    const parentPid = parseInt(argv[0], 10) || 0;
    const screenArea = (parseInt(argv[1], 10) || 0) * (parseInt(argv[2], 10) || 0);
    const selfPid = parentPid;                      // the overlay belongs to the pet's main process

    emit({ t: 'ready' });

    let lastDown = null;
    let lastJson = '';
    let tick = 0;
    let lastSent = Date.now();

    while (true) {
        const pool = $.NSAutoreleasePool.alloc.init;

        const down = ($.NSEvent.pressedMouseButtons & 1) === 1;
        if (down !== lastDown) {
            emit({ t: 'b', l: down ? 1 : 0 });
            lastDown = down;
        }

        // ~5 times a second; the list call is the expensive bit
        if (tick % 12 === 0) {
            const json = JSON.stringify(snapshot(selfPid, screenArea));
            if (json !== lastJson || Date.now() - lastSent > 1500) {
                emit({ t: 'w', r: JSON.parse(json) });
                lastJson = json;
                lastSent = Date.now();
            }
        }

        // Quit when the pet's main process is gone (the app also kills us on a normal exit)
        if (parentPid > 0 && tick % 120 === 0) {
            try {
                const parent = $.NSRunningApplication.runningApplicationWithProcessIdentifier(parentPid);
                if (parent && parent.isTerminated) $.exit(0);
            } catch (e) { /* cannot tell: keep running */ }
        }

        pool.drain;
        $.NSThread.sleepForTimeInterval(0.016);
        tick++;
    }
}
