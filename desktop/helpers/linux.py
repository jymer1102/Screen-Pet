#!/usr/bin/env python3
"""Screen Pet: Linux (X11) window watcher.

    linux.py --self <overlay X window id> --screen <w> <h> --parent <pid>

Prints one JSON object per line on stdout:
    {"t":"ready"}
    {"t":"w","r":[[x,y,w,h],...]}   every viewable top-level window and menu (X pixels)
    {"t":"b","l":1}                 primary mouse button went down (l=1) / up (l=0)

Only needs Python 3 and libX11 (which any X11 desktop already has); it talks to X with ctypes.
Under a pure Wayland session there is no X server to ask, so it exits with an error.
"""
import argparse
import ctypes
import ctypes.util
import json
import os
import sys
import time
from ctypes import POINTER, Structure, byref, c_char_p, c_int, c_long, c_uint, c_ulong, c_void_p


def out(obj):
    sys.stdout.write(json.dumps(obj, separators=(',', ':')) + '\n')
    sys.stdout.flush()


class XWindowAttributes(Structure):
    _fields_ = [
        ('x', c_int), ('y', c_int), ('width', c_int), ('height', c_int),
        ('border_width', c_int), ('depth', c_int), ('visual', c_void_p), ('root', c_ulong),
        ('class', c_int), ('bit_gravity', c_int), ('win_gravity', c_int), ('backing_store', c_int),
        ('backing_planes', c_ulong), ('backing_pixel', c_ulong), ('save_under', c_int),
        ('colormap', c_ulong), ('map_installed', c_int), ('map_state', c_int),
        ('all_event_masks', c_long), ('your_event_mask', c_long), ('do_not_propagate_mask', c_long),
        ('override_redirect', c_int), ('screen', c_void_p),
    ]


INPUT_ONLY = 2
IS_VIEWABLE = 2
BUTTON1_MASK = 0x100


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--self', dest='self_id', type=int, default=0)
    ap.add_argument('--screen', nargs=2, type=int, default=[0, 0])
    ap.add_argument('--parent', type=int, default=0)
    args = ap.parse_args()
    screen_area = args.screen[0] * args.screen[1]

    try:
        x11 = ctypes.CDLL(ctypes.util.find_library('X11') or 'libX11.so.6')
    except OSError as e:
        out({'t': 'err', 'm': 'libX11 not found: %s' % e})
        return 2

    x11.XOpenDisplay.restype = c_void_p
    x11.XOpenDisplay.argtypes = [c_char_p]
    x11.XDefaultRootWindow.restype = c_ulong
    x11.XDefaultRootWindow.argtypes = [c_void_p]
    x11.XQueryTree.restype = c_int
    x11.XQueryTree.argtypes = [c_void_p, c_ulong, POINTER(c_ulong), POINTER(c_ulong),
                               POINTER(POINTER(c_ulong)), POINTER(c_uint)]
    x11.XGetWindowAttributes.restype = c_int
    x11.XGetWindowAttributes.argtypes = [c_void_p, c_ulong, POINTER(XWindowAttributes)]
    x11.XQueryPointer.restype = c_int
    x11.XQueryPointer.argtypes = [c_void_p, c_ulong, POINTER(c_ulong), POINTER(c_ulong),
                                  POINTER(c_int), POINTER(c_int), POINTER(c_int), POINTER(c_int), POINTER(c_uint)]
    x11.XFree.argtypes = [c_void_p]

    # Windows come and go while we look at them; an X error must not kill us (the default handler exits)
    handler_type = ctypes.CFUNCTYPE(c_int, c_void_p, c_void_p)
    handler = handler_type(lambda display, event: 0)
    x11.XSetErrorHandler.argtypes = [handler_type]
    x11.XSetErrorHandler(handler)

    dpy = x11.XOpenDisplay(None)
    if not dpy:
        out({'t': 'err', 'm': 'cannot open the X display (is this a Wayland-only session?)'})
        return 2
    root = x11.XDefaultRootWindow(dpy)

    def children(win):
        root_r, parent_r, count = c_ulong(), c_ulong(), c_uint()
        kids = POINTER(c_ulong)()
        if not x11.XQueryTree(dpy, win, byref(root_r), byref(parent_r), byref(kids), byref(count)):
            return []
        try:
            return [kids[i] for i in range(count.value)]
        finally:
            if kids:
                x11.XFree(kids)

    def snapshot():
        rects = []
        for win in children(root):
            if win == args.self_id:
                continue
            attrs = XWindowAttributes()
            if not x11.XGetWindowAttributes(dpy, win, byref(attrs)):
                continue
            if getattr(attrs, 'class') == INPUT_ONLY or attrs.map_state != IS_VIEWABLE:
                continue
            w = attrs.width + 2 * attrs.border_width
            h = attrs.height + 2 * attrs.border_width
            if w < 16 or h < 16:
                continue
            # Compositor overlay / see-through full-screen helpers are not real windows
            if attrs.override_redirect and screen_area and w * h >= screen_area * 0.85:
                continue
            # The pet's own overlay may sit inside a frame the window manager added around it
            if args.self_id and args.self_id in children(win):
                continue
            rects.append([attrs.x, attrs.y, w, h])
        return rects

    def primary_down():
        a, b = c_ulong(), c_ulong()
        rx, ry, wx, wy = c_int(), c_int(), c_int(), c_int()
        mask = c_uint()
        if not x11.XQueryPointer(dpy, root, byref(a), byref(b), byref(rx), byref(ry), byref(wx), byref(wy), byref(mask)):
            return False
        return bool(mask.value & BUTTON1_MASK)

    out({'t': 'ready'})

    last_down = None
    last_json = ''
    last_sent = time.time()
    tick = 0
    while True:
        down = primary_down()
        if down != last_down:
            out({'t': 'b', 'l': 1 if down else 0})
            last_down = down

        if tick % 6 == 0:
            rects = snapshot()
            as_json = json.dumps(rects, separators=(',', ':'))
            if as_json != last_json or time.time() - last_sent > 1.5:
                out({'t': 'w', 'r': rects})
                last_json = as_json
                last_sent = time.time()

        if args.parent and tick % 120 == 0:
            try:
                os.kill(args.parent, 0)
            except OSError:
                return 0

        time.sleep(0.016)
        tick += 1


if __name__ == '__main__':
    try:
        sys.exit(main())
    except BrokenPipeError:
        sys.exit(0)
    except KeyboardInterrupt:
        sys.exit(0)
