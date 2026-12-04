#!/usr/bin/env node
'use strict';
/**
 * `screen-pet`: starts the desktop pet and detaches from the terminal, so you can close the
 * terminal afterwards. Running it again controls the copy that is already running.
 */
const path = require('path');
const { spawn } = require('child_process');

const appDir = path.resolve(__dirname, '..');

const HELP = `Screen Pet: a little blue pet that lives on your desktop

Usage:
  screen-pet [start]       start the pet (does nothing new if it is already running)
  screen-pet background    pet bumps into windows, menus and the desktop selection box
  screen-pet foreground    pet roams freely over everything, even full-screen windows
  screen-pet show | hide   show or hide the pet without quitting
  screen-pet stop          quit the pet
  screen-pet --attach      run in this terminal and print debug output (Ctrl+C to quit)

  -h, --help               this text
  -v, --version            print the version

The pet's tray / menu-bar icon has the same options. Your choice is remembered.`;

/** Turns the command line into what to tell the app. Pure, so it is easy to test. */
function parseArgs(argv) {
    const words = argv.filter((a) => !a.startsWith('-'));
    const has = (f) => argv.includes(f);
    const result = { action: 'start', flags: [], attach: has('--attach'), error: null };

    if (has('-h') || has('--help') || words[0] === 'help') return { ...result, action: 'help' };
    if (has('-v') || has('--version') || words[0] === 'version') return { ...result, action: 'version' };

    const known = new Set(['start', 'run', 'background', 'foreground', 'show', 'hide', 'stop', 'quit']);
    const cmd = (words[0] || 'start').toLowerCase();
    if (!known.has(cmd)) return { ...result, action: 'error', error: `Unknown command "${words[0]}".` };

    if (has('--foreground') || cmd === 'foreground') result.flags.push('--mode=foreground');
    else if (has('--background') || cmd === 'background') result.flags.push('--mode=background');
    if (cmd === 'show') result.flags.push('--visible=true');
    if (cmd === 'hide') result.flags.push('--visible=false');
    if (cmd === 'stop' || cmd === 'quit') result.flags.push('--quit');
    return result;
}

function main() {
    const parsed = parseArgs(process.argv.slice(2));

    if (parsed.action === 'help') { console.log(HELP); return 0; }
    if (parsed.action === 'version') { console.log(require(path.join(appDir, 'package.json')).version); return 0; }
    if (parsed.action === 'error') { console.error(parsed.error + '\n\n' + HELP); return 1; }

    let electronPath;
    try {
        electronPath = require('electron');       // from plain Node this is the path to the Electron program
    } catch (err) {
        console.error('Electron is missing or did not install correctly.\n' +
            'Reinstall with:  npm install -g https://github.com/jymer1102/Screen-Pet/tarball/main');
        return 1;
    }

    const args = [];
    if (process.platform === 'linux') args.push('--no-sandbox');   // the npm copy of Electron has no setuid sandbox helper
    args.push(appDir, ...parsed.flags);
    if (parsed.attach) args.push('--attach');

    // Some terminals (VS Code's, for one) set this, which would make Electron behave like plain Node
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;

    if (parsed.attach) {
        const child = spawn(electronPath, args, { stdio: 'inherit', env });
        child.on('exit', (code) => process.exit(code || 0));
        return null;
    }

    const child = spawn(electronPath, args, { detached: true, stdio: 'ignore', windowsHide: true, env });
    child.on('error', (err) => { console.error('Could not start Screen Pet: ' + err.message); process.exit(1); });
    child.unref();

    const flag = parsed.flags.join(' ');
    if (flag.includes('--quit')) console.log('Screen Pet stopped.');
    else if (flag.includes('--mode=foreground')) console.log('Screen Pet is on, in foreground mode.');
    else if (flag.includes('--mode=background')) console.log('Screen Pet is on, in background mode.');
    else if (flag.includes('--visible=false')) console.log('Screen Pet hidden. Run "screen-pet show" to bring it back.');
    else console.log('Screen Pet is on. Run "screen-pet stop" to quit it.');
    return 0;
}

if (require.main === module) {
    const code = main();
    if (code !== null) process.exitCode = code;
}

module.exports = { parseArgs };
