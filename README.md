<div align="center">

# Screen Pet

![README Banner](favicon.png)

---

A fun, interactive virtual companion that lives directly inside your browser window, or right on your desktop. A little random project with a fully responsive design.

**[screen-pet.jymer1102.com](https://screen-pet.jymer1102.com)**

</div>

## Two ways to use it

| | In the browser | On your desktop |
|---|---|---|
| How | Open the website | Install it with one terminal command (below) |
| Where the pet lives | Inside the page | On your screen, with nothing else drawn: no window, no background, just the pet |
| Works with | Any device with a browser | Windows, macOS and Linux |

You can chase it (it runs away), pick it up and throw it, and poke it.

---

## Install on your computer

The desktop version works from **any terminal**: Windows Terminal, PowerShell, Command Prompt, macOS Terminal or iTerm, GNOME Terminal, Konsole, and so on. The commands are the same everywhere.

### 1. Get Node.js (version 18 or newer)

Check whether you already have it:

```
node -v
```

If that prints `v18` or higher, skip to step 2. Otherwise install it:

| System | Command |
|---|---|
| Windows | `winget install OpenJS.NodeJS.LTS` |
| macOS (Homebrew) | `brew install node` |
| Anything else | Download it from [nodejs.org](https://nodejs.org) |

Open a **new** terminal window afterwards so it picks up Node.

### 2. Install Screen Pet

```
npm install -g https://github.com/jymer1102/Screen-Pet/tarball/main
```

This downloads the pet and the small runtime it needs (Electron, roughly 100 MB). If you have Git installed, `npm install -g github:jymer1102/Screen-Pet` does the same.

> If you get a permissions error on macOS or Linux, don't use `sudo`. Fix npm's folder once ([npm's guide](https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally)) and run the command again.

### 3. Start it

```
screen-pet
```

The pet appears on your screen and the terminal is free again, so you can close it. A small icon appears in your system tray (Windows and Linux) or menu bar (macOS) with all the options.

### Updating and removing

```
npm install -g https://github.com/jymer1102/Screen-Pet/tarball/main    # update: run the install again
screen-pet stop                                                        # quit it
npm uninstall -g screen-pet                                            # remove it
```

---

## Background or foreground

Pick how the pet shares your screen. Your choice is remembered next time.

**Background** (the default). The pet stays out of your way. It bumps into:

- your **windows**, including ones you drag around (drag one onto the pet and it gets shoved aside)
- **right-click menus** and other menus and pop-ups
- the **taskbar** (Windows) or the **menu bar and Dock** (macOS)
- the **selection box** you draw when you drag across the empty desktop

When a window leaves it no room (a maximised or full-screen window) it quietly fades out, and it fades back in when there is space again.

**Foreground.** The pet ignores all of that and roams freely over the whole screen, on top of everything, **even when a window is full screen**.

Switch with the tray icon, or from any terminal:

```
screen-pet background
screen-pet foreground
```

### All commands

```
screen-pet              start the pet
screen-pet background   bump into windows and menus
screen-pet foreground   roam freely over everything
screen-pet hide         hide the pet (it keeps running)
screen-pet show         show it again
screen-pet stop         quit
screen-pet --attach     run inside this terminal and print debug output
```

### Clicking and the pet

The pet's overlay lets every click through to whatever is underneath. It only catches the mouse while your cursor is directly on the pet, which is why you can still chase, pick up and poke it.

---

## Good to know

**Windows**
- Background mode reads window positions through PowerShell, which every copy of Windows has. If your PC blocks PowerShell scripts (some work-managed PCs do), the pet still runs, but only bumps into the screen edges. The tray menu tells you when that happens.
- Foreground mode appears over full-screen *windows* (browsers, video players, borderless games). It cannot appear over games running in true exclusive full-screen mode.

**macOS**
- No special permissions are needed.
- Background mode reads window positions with the built-in `osascript` tool. Foreground mode appears over full-screen apps, and on every Space.

**Linux**
- Works best on **X11**. The window-detection part needs `python3` (already on virtually every desktop).
- On a **Wayland** session the pet runs through XWayland. It still works, but the system can't tell it where every window is or where the mouse is when it is over a Wayland-native app, so background mode is limited and the pet may not react to your cursor everywhere.
- Some window managers (GNOME, for one) keep full-screen windows above everything, so foreground mode may not get over them.
- Some desktops don't show tray icons. The `screen-pet background` / `screen-pet foreground` / `screen-pet stop` commands do everything the tray menu does.

**Everything**
- The pet lives on one screen at a time (your main one). With several monitors, choose which in the tray menu under *Display*.
- A drag that starts on an empty bit of the desktop counts as a selection box, even if you are actually dragging an icon. The pet will bump into that box too.

---

## Run it from source

```
git clone https://github.com/jymer1102/Screen-Pet.git
cd Screen-Pet
npm install
npm start
```

`npm start` runs it attached to the terminal with debug output. `npm test` runs the checks (they need no display).

## How it works

`script.js` and `style.css` drive the pet both on the website and on the desktop. On the desktop, a transparent, click-through window covers your screen (`desktop/main.js`), and a small helper per operating system (`desktop/helpers/`) reports where windows and menus are, so the pet can bump into them.

## Website

The site is plain HTML, CSS and JavaScript served from the repository root through GitHub Pages (see `CNAME`). The desktop code lives in `bin/` and `desktop/` and does not affect it.
