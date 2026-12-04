'use strict';
/**
 * Runs the small native helper for this operating system (see /desktop/helpers) and turns what
 * it prints into events:
 *
 *   'windows'      (rects)    [[x, y, w, h], ...] every visible window / menu, in native pixels
 *   'button'       (isDown)   the primary mouse button went down or up
 *   'unavailable'  (reason)   the helper cannot run here; the pet falls back to screen edges only
 *
 * The helper is only started in background mode and is stopped again in foreground mode.
 */
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');

const HELPERS = path.join(__dirname, 'helpers');
const MAX_QUICK_FAILURES = 3;       // helper dying within QUICK_MS this many times in a row = give up
const QUICK_MS = 5000;
const MAC_RECYCLE_MS = 2 * 60 * 1000;   // osascript slowly leaks memory, so restart it now and then

/** Turns a chunk of stdout into complete lines, keeping any partial line for next time. */
class LineSplitter {
    constructor() { this.buf = ''; }
    push(chunk) {
        this.buf += chunk;
        const lines = this.buf.split('\n');
        this.buf = lines.pop();
        return lines.map((l) => l.trim()).filter(Boolean);
    }
}

function parseMessage(line) {
    try {
        const m = JSON.parse(line);
        return m && typeof m === 'object' ? m : null;
    } catch (_) {
        return null;
    }
}

function windowsPowerShell() {
    const root = process.env.SystemRoot || 'C:\\Windows';
    const full = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return fs.existsSync(full) ? full : 'powershell.exe';
}

/**
 * @param opts.screenSize   {w, h} of the pet's display in native pixels (used by the macOS / Linux helpers)
 * @param opts.overlayId    Linux only: the overlay's X11 window id
 */
function helperCommand(platform, opts) {
    const ppid = String(process.pid);
    if (platform === 'win32') {
        return {
            cmd: windowsPowerShell(),
            args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
                '-File', path.join(HELPERS, 'windows.ps1'), '-SelfPid', ppid, '-ParentPid', ppid],
        };
    }
    if (platform === 'darwin') {
        return {
            cmd: '/usr/bin/osascript',
            args: ['-l', 'JavaScript', path.join(HELPERS, 'macos.js'), ppid,
                String(opts.screenSize.w), String(opts.screenSize.h)],
        };
    }
    if (platform === 'linux') {
        return {
            cmd: 'python3',
            args: [path.join(HELPERS, 'linux.py'), '--self', String(opts.overlayId || 0),
                '--screen', String(opts.screenSize.w), String(opts.screenSize.h), '--parent', ppid],
        };
    }
    return null;
}

class WindowWatcher extends EventEmitter {
    /** @param getOptions  () => { screenSize: {w, h}, overlayId?: number }, read every time the helper starts */
    constructor(getOptions, { platform = process.platform, debug = false } = {}) {
        super();
        this.getOptions = getOptions;
        this.platform = platform;
        this.debug = debug;
        this.child = null;
        this.running = false;
        this.quickFailures = 0;
        this.restartTimer = null;
        this.recycleTimer = null;
    }

    start() {
        if (this.running) return;
        this.running = true;
        this.quickFailures = 0;
        this._spawn();
    }

    stop() {
        this.running = false;
        clearTimeout(this.restartTimer);
        clearTimeout(this.recycleTimer);
        this._kill();
    }

    /** Restart with fresh options (e.g. the pet moved to another display). */
    restart() {
        if (!this.running) return;
        this._kill();           // the 'exit' handler spawns it again
    }

    _kill() {
        const child = this.child;
        this.child = null;
        if (child) {
            child.removeAllListeners('exit');
            try { child.kill(); } catch (_) { /* already gone */ }
        }
    }

    _spawn() {
        if (!this.running) return;
        const spec = helperCommand(this.platform, this.getOptions());
        if (!spec) {
            this.running = false;
            this.emit('unavailable', `no window helper for ${this.platform}`);
            return;
        }

        const startedAt = Date.now();
        let child;
        try {
            child = spawn(spec.cmd, spec.args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        } catch (err) {
            this._failed(`could not start ${spec.cmd}: ${err.message}`);
            return;
        }
        this.child = child;

        const lines = new LineSplitter();
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => {
            for (const line of lines.push(chunk)) {
                const m = parseMessage(line);
                if (!m) continue;
                if (m.t === 'w' && Array.isArray(m.r)) this.emit('windows', m.r);
                else if (m.t === 'b') this.emit('button', m.l === 1);
                else if (m.t === 'err') this.lastError = m.m;
                else if (m.t === 'ready' && this.debug) console.log('[window-watcher] helper ready');
            }
        });

        let stderr = '';
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });

        child.on('error', (err) => {
            if (this.child !== child) return;
            this.child = null;
            this._failed(`could not run ${spec.cmd}: ${err.message}`);
        });

        child.on('exit', (code) => {
            if (this.child !== child) return;
            this.child = null;
            if (!this.running) return;
            if (Date.now() - startedAt < QUICK_MS) {
                this._failed(this.lastError || stderr.trim().split('\n').pop() || `helper exited with code ${code}`);
            } else {
                this.quickFailures = 0;
                this.restartTimer = setTimeout(() => this._spawn(), 500);
            }
        });

        if (this.platform === 'darwin') {
            this.recycleTimer = setTimeout(() => this.restart(), MAC_RECYCLE_MS);
        }
    }

    _failed(reason) {
        this.quickFailures++;
        if (this.debug) console.warn('[window-watcher]', reason);
        if (this.quickFailures >= MAX_QUICK_FAILURES) {
            this.running = false;
            this.emit('unavailable', reason);
        } else {
            this.restartTimer = setTimeout(() => this._spawn(), 1000);
        }
    }
}

module.exports = { WindowWatcher, LineSplitter, parseMessage, helperCommand };
