'use strict';
// Runs before the overlay page. It is the only bridge between the page (script.js) and the app.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('screenPetDesktop', {
    // { x, y, active }: where the real mouse is, in overlay pixels; active = it is on this display
    onCursor: (cb) => { ipcRenderer.on('pet:cursor', (_e, c) => cb(c)); },
    // [{ x, y, w, h, sel? }]: rectangles the pet must stay out of (background mode)
    onObstacles: (cb) => { ipcRenderer.on('pet:obstacles', (_e, list) => cb(list)); },
    // The overlay lets every click through except while the mouse is on the pet
    setInteractive: (on) => { ipcRenderer.send('pet:interactive', !!on); },
});
