"""Small non-focusing XWayland popup. Read activity labels only from stdin."""
import json
import math
import os
import sys
import time
import cairo
import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk

window = Gtk.Window(type=Gtk.WindowType.POPUP)
window.set_accept_focus(False)
window.set_app_paintable(True)
window.set_visual(window.get_screen().get_rgba_visual())
window.set_keep_above(True)

display = Gdk.Display.get_default()
status = {"label": "Dinliyor"}
opened = 0.0
closing = False
folding = False
last_frame = None
duration = .76
hover = False
progress = 0
energy = 0.0
target = json.loads(sys.argv[1])


drag = None
anchor = 24
saved = target.get("saved")
zoom = target.get("size",100) / 100


def resize():
    width, height = math.ceil(206 * zoom), math.ceil(44 * zoom)
    window.set_size_request(width, height)
    window.resize(width, height)
    position()


def place(x, y, area):
    global anchor
    edge = math.ceil(22 * zoom)
    x = max(area.x + edge, min(area.x + area.width - edge, round(x)))
    y = max(area.y + edge, min(area.y + area.height - edge, round(y)))
    anchor = 24 if x + 182*zoom <= area.x + area.width else 182
    window.move(round(x - anchor*zoom), round(y - 22*zoom))
    update_shape()
    return x, y


def update_shape():
    if window.get_realized():
        rect = (0, 0, 206, 44) if hover and not drag else (anchor-22, 0, 44, 44)
        window.input_shape_combine_region(cairo.Region(cairo.RectangleInt(*(round(v*zoom) for v in rect))))


def position(*_):
    areas = [display.get_monitor(i).get_geometry() for i in range(display.get_n_monitors())]
    if saved:
        x, y = saved["x"], saved["y"]
        for area in areas:
            if area.x <= x < area.x+area.width and area.y <= y < area.y+area.height:
                place(x, y, area)
                return
    matches = [a for a in areas if (a.width, a.height) == (target["width"], target["height"])]
    area = next((a for a in matches if (a.x, a.y) == (target["x"], target["y"])),
                (matches or areas)[0])
    place(area.x + area.width // 2, area.y + 8 + 22*zoom, area)


def motion(_, event):
    global saved
    if not drag:
        return
    x, y = event.x_root - drag[0], event.y_root - drag[1]
    area = display.get_monitor_at_point(round(x), round(y)).get_geometry()
    x, y = place(x, y, area)
    saved = {"x": x, "y": y}


def release(_, event):
    global drag
    if event.button == 1 and drag:
        drag = None
        update_shape()
        if saved:
            print("position", saved["x"], saved["y"], flush=True)


def ease(value):
    t = min(1, max(0, value))
    return t * t * (3 - 2 * t)


def tick(widget, clock):
    global last_frame, progress, opened, folding, energy
    now = clock.get_frame_time() / 1_000_000
    dt = min(.05, now - last_frame) if last_frame is not None else 0
    last_frame = now
    level = 0 if closing else status.get("level", 0)
    tau = .035 if level > energy else .16
    energy += (level - energy) * (1 - math.exp(-dt / tau))
    direction = -1 if closing or folding else 1
    opened = min(1, max(0, opened + direction * dt / duration))
    if closing and not opened:
        Gtk.main_quit()
        return False
    if folding and opened <= .37:
        folding = False
    progress = min(1, max(0, progress + (1 if hover and not drag else -1) * dt / .25))
    widget.queue_draw()
    return True


def draw(_, ctx):
    now = time.monotonic()
    controls = ease(progress) * ease((opened - .32) / .68)
    talking = status.get("talking")
    label = status["label"]
    thinking = label in ("Yanıt hazırlıyor", "Yeniden bağlanıyor")
    ctx.set_operator(cairo.OPERATOR_CLEAR)
    ctx.paint()
    ctx.set_operator(cairo.OPERATOR_OVER)
    ctx.scale(zoom, zoom)
    pop = min(1, opened / .38)
    scale = max(.001, 1 - (1 - pop)**3 * math.cos(pop*7))
    if anchor == 182:
        ctx.translate(206, 0)
        ctx.scale(-1, 1)
    ctx.translate(24,22)
    ctx.scale(scale,scale)
    ctx.translate(-24,-22)
    ctx.save()
    if controls:
        ctx.arc(24, 22, 20, math.pi / 2, 1.5 * math.pi)
        ctx.arc(24 + 160*controls, 22, 20, -math.pi / 2, math.pi / 2)
        ctx.close_path()
        ctx.set_source_rgba(.065, .12, .105, .97*controls)
        ctx.fill_preserve()
        ctx.set_source_rgba(.65, .95, .8, .45*controls)
        ctx.set_line_width(1)
        ctx.stroke_preserve()
        ctx.clip()
    ctx.save()
    ctx.translate(24, 22 + math.sin(now * 3))
    if status.get("listening") or talking or energy > .01:
        radius = 17 + 2.2 * energy
        glow = cairo.RadialGradient(0,0,13,0,0,19 + 2*energy)
        glow.add_color_stop_rgba(0,.35,1,.69,.2 + .8*energy)
        glow.add_color_stop_rgba(1,.17,.89,.54,0)
        ctx.set_source(glow)
        ctx.paint()
        ctx.save()
        ctx.rotate(now * 1.6)
        for i in range(24):
            ctx.set_source_rgba(.55,1,.94 if talking else .76,(.25 + .75*energy)*(i+1)/24)
            ctx.set_line_width(1 + 2*energy)
            ctx.arc(0,0,radius,i*.13,(i+1)*.13)
            ctx.stroke()
        ctx.restore()
    ctx.scale(1.13, 1.13)
    ctx.rotate(.13 * math.sin(now * (8 if talking else 2)))
    orb = cairo.RadialGradient(-5, -6, 1, 0, 0, 16)
    orb.add_color_stop_rgb(0, 1, 1, .91)
    orb.add_color_stop_rgb(.6, .65, .79 if talking else 1, .99 if talking else .82)
    orb.add_color_stop_rgb(1, .31, .46 if thinking else .8, .92)
    ctx.set_source(orb)
    ctx.arc(0, 0, 14 + math.sin(now * (12 if talking else 3)), 0, math.tau)
    ctx.fill()
    ctx.set_source_rgb(.06, .16, .15)
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    ctx.set_line_width(2.4)
    for x in (-5, 5):
        ctx.move_to(x, -2)
        ctx.line_to(x, -2 if now % 4 < .18 else 1)
        ctx.stroke()
    ctx.arc(0, 3, 1.1 + 2.1*energy if talking else 2, 0, math.tau if talking else math.pi)
    if talking:
        ctx.fill()
    else:
        ctx.stroke()
    ctx.restore()
    if controls:
        ctx.rectangle(45, 0, 161, 44)
        ctx.clip()
        ctx.push_group()
        ctx.translate(-160*(1-controls), 0)
        for i, x in enumerate((71, 121, 171)):
            ctx.save()
            ctx.translate(x, 22)
            ctx.set_source_rgb(*((.68,.22,.21) if i == 2 else (.2,.33,.28)))
            ctx.arc(0,0,16,0,math.tau)
            ctx.fill()
            ctx.set_source_rgb(.95,1,.96)
            ctx.set_line_width(1.7)
            ctx.set_line_cap(cairo.LINE_CAP_ROUND)
            if i == 0:
                ctx.rectangle(-2.5,-8,5,10)
                ctx.new_sub_path()
                ctx.arc(0,-1,6,0,math.pi)
                ctx.move_to(0,5)
                ctx.line_to(0,8)
                if status.get("muted"):
                    ctx.move_to(-8,-8)
                    ctx.line_to(8,8)
                ctx.stroke()
            elif i == 1:
                ctx.rectangle(-7,-6,14,10)
                ctx.move_to(-4,7)
                ctx.line_to(4,7)
                ctx.stroke()
                if status.get("screen"):
                    ctx.rectangle(-2,-3,4,4)
                    ctx.fill()
                else:
                    ctx.move_to(0,2)
                    ctx.line_to(0,-3)
                    ctx.move_to(-2.5,-1)
                    ctx.line_to(0,-3.5)
                    ctx.line_to(2.5,-1)
                    ctx.stroke()
            else:
                ctx.set_line_width(3)
                ctx.arc(0,8,11,3.83,5.6)
                ctx.stroke()
                for side in (-1,1):
                    ctx.rectangle(side*7-2,0,4,4)
                    ctx.fill()
            ctx.restore()
        ctx.pop_group_to_source()
        ctx.paint_with_alpha(controls)
    ctx.restore()


pending = b""


def receive(fd, condition):
    global status, pending, closing, folding, target, saved, zoom
    chunk = os.read(sys.stdin.fileno(), 4096)
    if not chunk:
        closing = True
        return False
    lines = (pending + chunk).split(b"\n")
    pending = lines.pop()
    for line in lines:
        next_status = json.loads(line)
        if "reset" in next_status:
            target = next_status["reset"]
            saved = None
            position()
            continue
        next_zoom = next_status.get("size",100)/100
        if next_zoom != zoom:
            zoom = next_zoom
            resize()
        if status.get("screen") and not next_status.get("screen"):
            folding = True
        status = next_status
    return True


def set_hover(_, event):
    global hover
    hover = event.type == Gdk.EventType.ENTER_NOTIFY
    update_shape()


def click(_, event):
    global drag
    if event.button != 1 or closing:
        return
    if abs(event.x/zoom-anchor) <= 21:
        drag = (event.x-anchor*zoom, event.y-22*zoom)
        update_shape()
        return
    if not hover or progress < .95 or opened < .95:
        return
    for x, action in zip((71,121,171), ("mute","stop" if status.get("screen") else "share","end")):
        if math.hypot(event.x/zoom-(206-x if anchor == 182 else x), event.y/zoom-22) <= 19:
            print(action, flush=True)


window.connect("enter-notify-event", set_hover)
window.connect("leave-notify-event", set_hover)
window.add_events(Gdk.EventMask.ENTER_NOTIFY_MASK | Gdk.EventMask.LEAVE_NOTIFY_MASK)
window.connect("draw", draw)
window.add_events(Gdk.EventMask.BUTTON_PRESS_MASK)
window.connect("button-press-event", click)
window.add_events(Gdk.EventMask.BUTTON_RELEASE_MASK | Gdk.EventMask.BUTTON1_MOTION_MASK)
window.connect("motion-notify-event", motion)
window.connect("button-release-event", release)
window.connect("realize", lambda *_: update_shape())
window.get_screen().connect("monitors-changed", position)
GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, receive)
window.add_tick_callback(tick)
resize()
window.show_all()
Gtk.main()
