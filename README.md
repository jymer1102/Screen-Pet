<div align="center">

# Screen Pet

![README Banner](/icons/screen_pet_icon.png)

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
| Windows | `winget install OpenJS.NodeJS.LTS --source winget` |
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

The pet appears on your screen and the terminal is free again, so you can close it. A small blue icon appears in your system tray (Windows and Linux) or menu bar (macOS).

### The tray icon

Click the icon (on Windows it may be hidden behind the **^** arrow next to the clock) to open the menu:

- **Background mode** / **Foreground mode**: click one to switch. The ticked one is active.
- **Show pet**: hide or show the pet without quitting.
- **Display**: pick which monitor it lives on (only shown with more than one).
- **Open website**
- **Quit Screen Pet**

### Windows: if the install fails

On some networks (school or work PCs, or anything that inspects HTTPS traffic) the normal install fails with certificate or download errors. This does the same thing by hand in **PowerShell**. It downloads the pet and Electron yourself and links the command.

If `node -v` doesn't work and `winget` isn't available either, install Node by hand first:

```powershell
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "x64" }
curl.exe -L --ssl-no-revoke "https://nodejs.org/dist/v22.14.0/node-v22.14.0-win-$arch.zip" -o "$env:USERPROFILE\node.zip"
tar.exe -xf "$env:USERPROFILE\node.zip" -C "$env:USERPROFILE"
Rename-Item "$env:USERPROFILE\node-v22.14.0-win-$arch" "nodejs"
Remove-Item "$env:USERPROFILE\node.zip"
[Environment]::SetEnvironmentVariable("Path", "$env:USERPROFILE\nodejs;$env:APPDATA\npm;" + [Environment]::GetEnvironmentVariable("Path", "User"), "User")
$env:Path = "$env:USERPROFILE\nodejs;$env:APPDATA\npm;$env:Path"
```

Then the pet itself:

```powershell
# Download and unpack the pet
curl.exe -L --ssl-no-revoke "https://github.com/jymer1102/Screen-Pet/archive/refs/heads/main.zip" -o "$env:USERPROFILE\Screen-Pet.zip"
tar.exe -xf "$env:USERPROFILE\Screen-Pet.zip" -C "$env:USERPROFILE"
Remove-Item "$env:USERPROFILE\Screen-Pet.zip"
cd "$env:USERPROFILE\Screen-Pet-main"

# Install the dependencies, but don't let Electron download itself
npm install --ignore-scripts

# Download the Electron program by hand, matching the version npm picked
$v = (Get-Content ".\node_modules\electron\package.json" -Raw | ConvertFrom-Json).version
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "x64" }
curl.exe -L --ssl-no-revoke "https://github.com/electron/electron/releases/download/v$v/electron-v$v-win32-$arch.zip" -o "$env:TEMP\electron.zip"
New-Item -ItemType Directory -Force -Path ".\node_modules\electron\dist" | Out-Null
tar.exe -xf "$env:TEMP\electron.zip" -C ".\node_modules\electron\dist"
Remove-Item "$env:TEMP\electron.zip"
Set-Content -Path ".\node_modules\electron\path.txt" -Value "electron.exe" -NoNewline

# Make the screen-pet command available everywhere
npm install -g . --ignore-scripts
```

Then run `screen-pet` as normal. This links the command to the folder, so **keep `Screen-Pet-main` where it is**. To update, delete that folder and run the pet steps again.

If your network still rejects the downloads with certificate errors, the proper fix is to give npm and curl your network's certificate (ask whoever runs the network, then `npm config set cafile <path to the .pem>`), rather than turning certificate checking off.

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
