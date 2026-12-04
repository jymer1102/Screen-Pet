'use strict';
/**
 * Screen Pet, desktop edition.
 *
 * One transparent, click-through window covers a display and shows nothing but the pet.
 * Two modes (switch them from the tray icon or the `screen-pet` command):
 *
 *   background  The pet bumps into your windows, menus, the taskbar/menu bar and the box you
 *               drag across the desktop. It tucks itself away when a window leaves it no room
 *               (maximised / full screen).
 *   foreground  The pet ignores all that and roams the whole screen on top of everything,
 *               including full-screen windows (where the operating system allows it).
 */
const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const geo = require('./geometry');
const { WindowWatcher } = require('./window-watcher');

const SITE = 'https://screen-pet.jymer1102.com';
const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const isLinux = process.platform === 'linux';
const DEBUG = process.argv.includes('--attach') || !!process.env.SCREEN_PET_DEBUG;
const log = (...a) => { if (DEBUG) console.log('[screen-pet]', ...a); };

// --- command line (also used by `screen-pet foreground`, `screen-pet stop`, ...) -------------
function readFlags(argv) {
    const get = (name) => {
        const hit = argv.find((a) => a.startsWith(`--${name}=`));
        return hit ? hit.slice(name.length + 3) : null;
    };
    const mode = get('mode');
    const visible = get('visible');
    return {
        quit: argv.includes('--quit'),
        mode: mode === 'foreground' || mode === 'background' ? mode : null,
        visible: visible === 'true' ? true : visible === 'false' ? false : null,
    };
}

if (isMac && app.dock) app.dock.hide();          // no Dock icon: the tray icon is the only UI

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
    app.quit();                                  // already running: this launch only forwards its flags
} else {
    boot();
}

function boot() {
    // --- settings ----------------------------------------------------------------------------
    const settings = { mode: 'background', displayId: null, visible: true };
    const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

    function loadSettings() {
        try {
            const saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
            if (saved.mode === 'foreground' || saved.mode === 'background') settings.mode = saved.mode;
            if (typeof saved.displayId === 'number') settings.displayId = saved.displayId;
            if (typeof saved.visible === 'boolean') settings.visible = saved.visible;
        } catch (_) { /* first run, or a damaged file: use the defaults */ }
    }
    function saveSettings() {
        try {
            fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
            fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
        } catch (err) { log('could not save settings:', err.message); }
    }

    // --- state --------------------------------------------------------------------------------
    let win = null;
    let tray = null;
    let watcher = null;
    let display = null;
    let origin = { x: 0, y: 0 };            // top-left of the pet's display, screen DIPs
    let size = { w: 0, h: 0 };              // size of the overlay
    let interactive = false;                // is the overlay currently catching mouse events?
    let helperProblem = null;               // why background mode only knows the screen edges, if so
    let windowObstacles = [];               // local space
    let lastObstacleJson = '';
    let lastCursor = { x: NaN, y: NaN, active: null };
    const selection = new geo.SelectionTracker();
    let lastSelectionJson = 'null';

    // --- displays -----------------------------------------------------------------------------
    function pickDisplay() {
        const all = screen.getAllDisplays();
        return all.find((d) => d.id === settings.displayId) || screen.getPrimaryDisplay();
    }

    function overlayBounds(d) {
        const b = d.bounds;
        // One pixel short on Windows, otherwise it counts as a full-screen app (hides the taskbar, mutes notifications)
        return { x: b.x, y: b.y, width: b.width, height: isWin ? b.height - 1 : b.height };
    }

    function placeOverlay() {
        display = pickDisplay();
        const b = overlayBounds(display);
        origin = { x: b.x, y: b.y };
        size = { w: b.width, h: b.height };
        if (win && !win.isDestroyed()) win.setBounds(b);
    }

    // --- overlay window -----------------------------------------------------------------------
    function createOverlay() {
        placeOverlay();
        const b = overlayBounds(display);
        win = new BrowserWindow({
            ...b,
            show: false,
            frame: false,
            transparent: true,
            backgroundColor: '#00000000',
            hasShadow: false,
            resizable: false,
            movable: false,
            minimizable: false,
            maximizable: false,
            fullscreenable: false,
            skipTaskbar: true,
            focusable: false,                 // never steals focus from what you are working in
            alwaysOnTop: true,
            enableLargerThanScreen: true,     // macOS: allow it to cover the menu bar
            title: 'Screen Pet Overlay',
            ...(isLinux ? { type: 'dock' } : {}),
            webPreferences: {
                preload: path.join(__dirname, 'preload.js'),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: true,
                backgroundThrottling: false,
                spellcheck: false,
            },
        });

        win.setIgnoreMouseEvents(true);
        interactive = false;
        win.webContents.on('will-navigate', (e) => e.preventDefault());
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        win.webContents.on('did-finish-load', () => {
            lastCursor = { x: NaN, y: NaN, active: null };
            lastObstacleJson = '';
            pushObstacles();
        });
        win.once('ready-to-show', () => { if (settings.visible) win.showInactive(); applyLevel(); });
        win.on('closed', () => { win = null; });
        win.loadFile(path.join(__dirname, 'overlay.html'));
    }

    // Keep it above everything. Foreground mode goes as high as the OS allows, over full-screen windows too.
    function applyLevel() {
        if (!win || win.isDestroyed()) return;
        const fg = settings.mode === 'foreground';
        win.setAlwaysOnTop(true, fg ? 'screen-saver' : 'floating');
        if (isMac) {
            win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: fg });
            app.dock && app.dock.hide();
        }
        win.moveTop();
    }

    function sendToOverlay(channel, payload) {
        if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, payload);
    }

    // --- the overlay is click-through except while the mouse is on the pet ----------------------
    ipcMain.on('pet:interactive', (event, on) => {
        if (!win || win.isDestroyed() || event.sender !== win.webContents) return;
        on = !!on;
        if (on === interactive) return;
        interactive = on;
        win.setIgnoreMouseEvents(!on);
    });

    // --- cursor + drag-selection box -------------------------------------------------------------
    function cursorLocal() {
        const p = screen.getCursorScreenPoint();
        return { x: p.x - origin.x, y: p.y - origin.y };
    }

    function tick() {
        if (!win || win.isDestroyed() || !win.isVisible()) return;
        const c = cursorLocal();
        const active = c.x >= 0 && c.y >= 0 && c.x < size.w && c.y < size.h;
        if (c.x !== lastCursor.x || c.y !== lastCursor.y || active !== lastCursor.active) {
            lastCursor = { x: c.x, y: c.y, active };
            sendToOverlay('pet:cursor', lastCursor);
        }
        if (settings.mode === 'background' && selection.down) {
            selection.move(c, size);
            pushObstacles();
        }
    }

    function onButton(isDown) {
        if (!isDown) {
            selection.release();
            pushObstacles();
            return;
        }
        const c = cursorLocal();
        const onScreen = c.x >= 0 && c.y >= 0 && c.x < size.w && c.y < size.h;
        // Only a press on bare desktop starts a selection box (not on a window, a menu, the pet, ...)
        const empty = onScreen && !interactive && !geo.pointInRects(c, windowObstacles, geo.START_PADDING);
        selection.press(c, empty);
    }

    // --- obstacles ---------------------------------------------------------------------------------
    // Native helpers report pixels; Electron wants DIPs (they differ on scaled displays)
    function toDip(r) {
        const rect = { x: r[0], y: r[1], width: r[2], height: r[3] };
        try {
            if (isWin) return screen.screenToDipRect(null, rect);
            if (isLinux) {
                const s = display ? display.scaleFactor || 1 : 1;
                return { x: rect.x / s, y: rect.y / s, width: rect.width / s, height: rect.height / s };
            }
        } catch (_) { /* fall through */ }
        return rect;
    }

    function onWindows(raw) {
        windowObstacles = geo.toLocalObstacles(raw.map(toDip), origin, size);
        pushObstacles();
    }

    function currentObstacles() {
        if (settings.mode !== 'background') return [];
        const list = windowObstacles.slice();
        if (selection.rect) list.push({ ...selection.rect, sel: true });
        return list;
    }

    function pushObstacles() {
        const list = currentObstacles();
        const json = JSON.stringify(list);
        if (json === lastObstacleJson) return;
        lastObstacleJson = json;
        sendToOverlay('pet:obstacles', list);
    }

    // --- window helper ----------------------------------------------------------------------------
    function overlayXId() {
        try { return win.getNativeWindowHandle().readUInt32LE(0); } catch (_) { return 0; }
    }

    function startWatcher() {
        if (watcher) return;
        helperProblem = null;
        watcher = new WindowWatcher(() => ({
            screenSize: isLinux && display
                ? { w: Math.round(size.w * (display.scaleFactor || 1)), h: Math.round(size.h * (display.scaleFactor || 1)) }
                : { w: size.w, h: size.h },
            overlayId: isLinux && win ? overlayXId() : 0,
        }), { debug: DEBUG });
        watcher.on('windows', onWindows);
        watcher.on('button', onButton);
        watcher.on('unavailable', (reason) => {
            helperProblem = reason;
            log('window helper unavailable:', reason);
            windowObstacles = [];
            pushObstacles();
            rebuildMenu();
        });
        watcher.start();
    }

    function stopWatcher() {
        if (watcher) { watcher.stop(); watcher.removeAllListeners(); watcher = null; }
        windowObstacles = [];
        selection.reset();
    }

    // --- modes ------------------------------------------------------------------------------------
    function applyMode() {
        applyLevel();
        const wantWatcher = settings.mode === 'background' && settings.visible;
        if (wantWatcher) startWatcher(); else stopWatcher();
        pushObstacles();
        rebuildMenu();
    }

    function setMode(mode) {
        if (mode !== 'foreground' && mode !== 'background') return;
        settings.mode = mode;
        saveSettings();
        applyMode();
    }

    function setVisible(visible) {
        settings.visible = visible;
        saveSettings();
        if (win && !win.isDestroyed()) {
            if (visible) win.showInactive(); else win.hide();
        }
        applyMode();
    }

    function setDisplay(id) {
        settings.displayId = id;
        saveSettings();
        placeOverlay();
        lastCursor = { x: NaN, y: NaN, active: null };
        windowObstacles = [];
        pushObstacles();
        if (watcher) watcher.restart();
        rebuildMenu();
    }

    // --- tray ---------------------------------------------------------------------------------------
    function trayIcon() {
        const img = nativeImage.createFromPath(path.join(__dirname, 'assets', isWin || isMac ? 'tray-small.png' : 'tray.png'));
        return img.resize({ height: isMac ? 18 : isWin ? 16 : 22 });
    }

    function rebuildMenu() {
        if (!tray) return;
        const displays = screen.getAllDisplays();
        const bg = settings.mode === 'background';
        const items = [
            { label: `Screen Pet  (${bg ? 'background' : 'foreground'} mode)`, enabled: false },
            { type: 'separator' },
            {
                label: 'Background mode: bump into windows and menus',
                type: 'radio',
                checked: bg,
                click: () => setMode('background'),
            },
            {
                label: 'Foreground mode: roam freely, even over full screen',
                type: 'radio',
                checked: !bg,
                click: () => setMode('foreground'),
            },
        ];
        if (helperProblem && bg) {
            items.push({ label: 'Windows could not be detected, only screen edges', enabled: false });
        }
        items.push({ type: 'separator' });
        items.push({
            label: 'Show pet',
            type: 'checkbox',
            checked: settings.visible,
            click: (item) => setVisible(item.checked),
        });
        if (displays.length > 1) {
            items.push({
                label: 'Display',
                submenu: displays.map((d, i) => ({
                    label: `Display ${i + 1} (${d.bounds.width}x${d.bounds.height})${d.id === screen.getPrimaryDisplay().id ? ', main' : ''}`,
                    type: 'radio',
                    checked: display && d.id === display.id,
                    click: () => setDisplay(d.id),
                })),
            });
        }
        items.push({ type: 'separator' });
        items.push({ label: 'Open website', click: () => shell.openExternal(SITE) });
        items.push({ label: 'Quit Screen Pet', click: () => app.quit() });
        tray.setContextMenu(Menu.buildFromTemplate(items));
        tray.setToolTip(`Screen Pet (${bg ? 'background' : 'foreground'} mode)`);
    }

    function createTray() {
        try {
            tray = new Tray(trayIcon());
            rebuildMenu();
            // Windows and Linux only open the menu on a right click; make a left click (or double click) open it too.
            // (macOS already opens it on any click, and would show it twice.)
            if (!isMac) {
                const openMenu = () => { try { tray.popUpContextMenu(); } catch (_) { /* tray went away */ } };
                tray.on('click', openMenu);
                tray.on('double-click', openMenu);
            }
        } catch (err) {
            log('no tray available:', err.message);   // e.g. a Linux desktop without tray support: use the CLI
        }
    }

    // --- start up -------------------------------------------------------------------------------------
    const startFlags = readFlags(process.argv.slice(1));
    if (startFlags.quit) {
        app.quit();
        return;
    }

    app.on('second-instance', (_event, argv) => {
        const f = readFlags(argv);
        log('second instance', f);
        if (f.quit) { app.quit(); return; }
        if (f.mode) setMode(f.mode);
        if (f.visible !== null) setVisible(f.visible);
    });

    app.on('window-all-closed', () => { /* stay alive: the pet lives in the tray */ });
    app.on('will-quit', () => { stopWatcher(); });

    app.whenReady().then(() => {
        loadSettings();
        if (startFlags.mode) settings.mode = startFlags.mode;
        if (startFlags.visible !== null) settings.visible = startFlags.visible;
        saveSettings();

        createOverlay();
        createTray();
        applyMode();

        setInterval(tick, 16);
        setInterval(() => {                       // other windows (and the Dock/taskbar) can claim the top spot
            if (win && !win.isDestroyed() && win.isVisible()) applyLevel();
        }, 2000);

        const resync = () => {
            placeOverlay();
            if (watcher) watcher.restart();
            rebuildMenu();
        };
        screen.on('display-added', resync);
        screen.on('display-removed', resync);
        screen.on('display-metrics-changed', resync);

        log(`running in ${settings.mode} mode on display ${display.id}`);
    });
}
