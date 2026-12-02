"""KWin scripting bridge: window list, screens and activation on Plasma Wayland.

A Wayland client cannot enumerate or raise other windows, so each query loads a
short KWin script that reports back through callDBus to an object exported here.
"""
import itertools
import json
import os
import tempfile

import dbus
import dbus.service

import bus

RECV_PATH = "/dev/agentcode/LinuxControl"
RECV_IFACE = "dev.agentcode.LinuxControl"
SCRIPT_TIMEOUT_S = 3.0

_counter = itertools.count(1)
_receiver = None

_WINDOW_JS = """
function rect(r) { return {x: r.x, y: r.y, width: r.width, height: r.height}; }
function describe(w) {
  return {
    id: w.internalId.toString().toLowerCase(), title: w.caption || "", resourceClass: w.resourceClass || "",
    pid: w.pid, frame: rect(w.frameGeometry), client: rect(w.clientGeometry), minimized: !!w.minimized,
    normalWindow: !!w.normalWindow, dialog: !!w.dialog, modal: !!w.modal,
    transientFor: w.transientFor ? w.transientFor.internalId.toString().toLowerCase() : null,
    popup: !!(w.popupWindow || w.popupMenu || w.dropdownMenu || w.tooltip || w.comboBox),
    menu: !!(w.popupMenu || w.dropdownMenu), skip: !!(w.desktopWindow || w.dock || w.specialWindow),
    visible: !w.minimized && !w.hidden &&
      (w.onAllDesktops || w.desktops.some(d => d.id === workspace.currentDesktop.id))
  };
}
"""

_STATE_JS = _WINDOW_JS + """
const windows = [];
for (const w of workspace.stackingOrder) if (!w.deleted) windows.push(describe(w));
const screens = [];
for (const s of workspace.screens) screens.push({name: s.name, geometry: rect(s.geometry), scale: s.devicePixelRatio});
const active = workspace.activeWindow ? workspace.activeWindow.internalId.toString().toLowerCase() : null;
report({windows: windows, screens: screens, active: active});
"""

_ACTIVATE_JS = """
let found = null;
for (const w of workspace.windowList()) if (w.internalId.toString().toLowerCase() === TARGET) found = w;
if (found) {
  if (found.minimized) found.minimized = false;
  workspace.activeWindow = found;
}
report({found: !!found});
"""

_CLOSE_JS = """
let found = false;
for (const w of workspace.windowList()) if (w.internalId.toString().toLowerCase() === TARGET) { found = true; w.closeWindow(); }
report({found: found});
"""


class _Receiver(dbus.service.Object):
    def __init__(self, connection):
        super().__init__(connection, RECV_PATH)
        self.results = {}

    @dbus.service.method(RECV_IFACE, in_signature="ss")
    def Data(self, token, payload):
        self.results[str(token)] = str(payload)


def _ensure_receiver():
    global _receiver
    if _receiver is None:
        _receiver = _Receiver(bus.session())
    return _receiver


def run_script(body, target=None):
    """Runs a KWin script body that calls report(obj) once; returns obj."""
    receiver = _ensure_receiver()
    connection = bus.session()
    token = f"ac{os.getpid()}_{next(_counter)}"
    prelude = (
        f"const TARGET = {json.dumps(target)};\n"
        f"function report(o) {{ callDBus({json.dumps(connection.get_unique_name())}, "
        f"{json.dumps(RECV_PATH)}, {json.dumps(RECV_IFACE)}, 'Data', {json.dumps(token)}, JSON.stringify(o)); }}\n"
    )
    handle = tempfile.NamedTemporaryFile("w", suffix=".js", prefix="agentcode-", delete=False, encoding="utf-8")
    try:
        handle.write(prelude + body)
        handle.close()
        scripting = dbus.Interface(connection.get_object("org.kde.KWin", "/Scripting"), "org.kde.kwin.Scripting")
        try:
            script_id = scripting.loadScript(handle.name, token, signature="ss")
            if int(script_id) < 0:
                raise RuntimeError("O KWin recusou carregar o script de controle.")
            script = connection.get_object("org.kde.KWin", f"/Scripting/Script{int(script_id)}")
            dbus.Interface(script, "org.kde.kwin.Script").run()
            bus.wait(lambda: token in receiver.results, SCRIPT_TIMEOUT_S)
        except dbus.DBusException as error:
            raise RuntimeError(f"Falha ao falar com o KWin: {error.get_dbus_message()}") from None
        finally:
            try:
                scripting.unloadScript(token)
            except dbus.DBusException:
                pass
    finally:
        try:
            os.unlink(handle.name)
        except OSError:
            pass
    payload = receiver.results.pop(token, None)
    if payload is None:
        raise RuntimeError("O KWin não respondeu ao script de controle em 3 s.")
    return json.loads(payload)


def state():
    """{windows: [bottom..top stacking order], screens: [...], active: id|None}."""
    return run_script(_STATE_JS)


def activate(window_id):
    return bool(run_script(_ACTIVATE_JS, window_id).get("found"))


def close(window_id):
    return bool(run_script(_CLOSE_JS, window_id).get("found"))
