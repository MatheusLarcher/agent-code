"""Clipboard swap for paste-based filling (ClipboardSwap.cs) through Klipper's D-Bus API.

A Wayland client without focus cannot own the clipboard, so the Plasma clipboard service
(Klipper, inside plasmashell) sets and reads it. Only text is saved and restored: if the
user had an image or rich content, the plain-text form is what comes back.
"""
import dbus

import bus

SERVICE = "org.kde.klipper"
PATH = "/klipper"
INTERFACE = "org.kde.klipper.klipper"
PASTE_SETTLE_S = 0.2
UNAVAILABLE = "A área de transferência do KDE (Klipper) não está disponível."


def _klipper():
    try:
        return dbus.Interface(bus.session().get_object(SERVICE, PATH), INTERFACE)
    except dbus.DBusException:
        raise RuntimeError(UNAVAILABLE) from None


def get_text():
    try:
        return str(_klipper().getClipboardContents())
    except dbus.DBusException:
        raise RuntimeError(UNAVAILABLE) from None


def set_text(text):
    try:
        _klipper().setClipboardContents(dbus.String(text))
    except dbus.DBusException:
        raise RuntimeError(UNAVAILABLE) from None
    bus.pump(0.05)
    return get_text() == text


def with_text(text, paste):
    """Puts text on the clipboard, runs paste(), restores the previous text.

    Returns True when the user's clipboard was restored. A paste error is raised only
    after the restore attempt, so the clipboard is never left with the pasted text silently.
    """
    saved = get_text()
    if not set_text(text):
        set_text(saved)
        raise RuntimeError("A área de transferência está ocupada.")
    failure = None
    try:
        paste()
        bus.pump(PASTE_SETTLE_S)
    except Exception as error:  # re-raised after the restore below
        failure = error
    try:
        restored = set_text(saved)
    except RuntimeError:
        restored = False
    if failure is not None:
        raise failure
    return restored
