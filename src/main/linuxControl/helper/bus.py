"""Session D-Bus connection with a GLib main loop, shared by the KWin and portal layers."""
import time

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

DBusGMainLoop(set_as_default=True)

_bus = None


def session():
    global _bus
    if _bus is None:
        _bus = dbus.SessionBus()
    return _bus


def wait(done, timeout_s, tick_ms=5):
    """Runs the main loop until done() is true or the timeout expires. Returns done()."""
    if done():
        return True
    loop = GLib.MainLoop()
    deadline = time.monotonic() + timeout_s

    def tick():
        if done() or time.monotonic() >= deadline:
            loop.quit()
            return False
        return True

    GLib.timeout_add(tick_ms, tick)
    loop.run()
    return done()


def pump(seconds):
    """Lets pending D-Bus signals be dispatched for a while (also a non-busy sleep)."""
    wait(lambda: False, seconds)
