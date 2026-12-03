"""Persistent xdg-desktop-portal RemoteDesktop session (pointer + keyboard).

The session is created lazily on the first input and reused. The restore token
is saved in <state-dir>/portal-token so KDE only asks the user once.
"""
import itertools
import os

import dbus

import bus

PORTAL_NAME = "org.freedesktop.portal.Desktop"
PORTAL_PATH = "/org/freedesktop/portal/desktop"
START_TIMEOUT_S = 120.0
CALL_TIMEOUT_S = 30.0

BTN_LEFT, BTN_RIGHT, BTN_MIDDLE = 272, 273, 274
AXIS_VERTICAL, AXIS_HORIZONTAL = 0, 1
# xdg-desktop-portal-kde forwards NotifyPointerAxisDiscrete "steps" to KWin as raw axis units, where one
# wheel notch is 15 (libinput). Measured on Plasma 6.6: steps=10 scrolled Kate ~3 lines, i.e. under a notch.
KDE_AXIS_UNITS_PER_NOTCH = 15

DENIED_MESSAGE = (
    "O KDE não autorizou o controle de mouse e teclado (pedido do portal RemoteDesktop recusado ou expirado). "
    "Autorize o Agent Code na janela do KDE e tente novamente."
)


class PortalDenied(RuntimeError):
    pass


class RemoteDesktop:
    def __init__(self, state_dir):
        self.token_path = os.path.join(state_dir, "portal-token")
        self.session = None
        self.streams = []  # [(node_id, x, y, width, height)] in logical px
        self._counter = itertools.count(1)
        self._closed_match = None

    # --- session ---------------------------------------------------------------------------

    def _interfaces(self):
        obj = bus.session().get_object(PORTAL_NAME, PORTAL_PATH)
        return (dbus.Interface(obj, "org.freedesktop.portal.RemoteDesktop"),
                dbus.Interface(obj, "org.freedesktop.portal.ScreenCast"))

    def _request(self, method, *args, options, timeout_s=CALL_TIMEOUT_S):
        connection = bus.session()
        sender = connection.get_unique_name()[1:].replace(".", "_")
        token = f"agentcode{os.getpid()}_{next(self._counter)}"
        options["handle_token"] = token
        path = f"/org/freedesktop/portal/desktop/request/{sender}/{token}"
        response = {}

        def on_response(code, results):
            response["code"] = int(code)
            response["results"] = results

        match = connection.add_signal_receiver(
            on_response, "Response", "org.freedesktop.portal.Request", path=path)
        try:
            method(*args, options)
            bus.wait(lambda: "code" in response, timeout_s)
        finally:
            match.remove()
        if "code" not in response:
            raise PortalDenied(DENIED_MESSAGE)
        if response["code"] != 0:
            raise PortalDenied(DENIED_MESSAGE)
        return response["results"]

    def _read_token(self):
        try:
            with open(self.token_path, encoding="utf-8") as handle:
                return handle.read().strip()
        except OSError:
            return ""

    def _save_token(self, token):
        if not token:
            return
        os.makedirs(os.path.dirname(self.token_path), exist_ok=True)
        temp = self.token_path + ".tmp"
        with open(temp, "w", encoding="utf-8") as handle:
            handle.write(str(token))
        os.chmod(temp, 0o600)
        os.replace(temp, self.token_path)

    def ensure(self):
        if self.session is not None:
            return
        remote, screencast = self._interfaces()
        try:
            created = self._request(remote.CreateSession, options={
                "session_handle_token": f"agentcode{os.getpid()}_{next(self._counter)}"})
            session = str(created["session_handle"])
            devices = {"types": dbus.UInt32(3), "persist_mode": dbus.UInt32(2)}
            token = self._read_token()
            if token:
                devices["restore_token"] = token
            self._request(remote.SelectDevices, session, options=devices)
            self._request(screencast.SelectSources, session,
                          options={"types": dbus.UInt32(1), "multiple": True})
            started = self._request(remote.Start, session, "", options={}, timeout_s=START_TIMEOUT_S)
        except dbus.DBusException as error:
            raise PortalDenied(f"{DENIED_MESSAGE} Detalhe: {error.get_dbus_message()}") from None
        self._save_token(started.get("restore_token", ""))
        if (int(started.get("devices", 0)) & 3) != 3:
            self._close_quietly(session)
            raise PortalDenied(DENIED_MESSAGE)
        streams = []
        for node, props in started.get("streams", []):
            position = props.get("position", (0, 0))
            size = props.get("size", (0, 0))
            streams.append((int(node), int(position[0]), int(position[1]), int(size[0]), int(size[1])))
        if not streams:
            self._close_quietly(session)
            raise PortalDenied(DENIED_MESSAGE)
        self.session = session
        self.streams = streams
        self._closed_match = bus.session().add_signal_receiver(
            self._on_closed, "Closed", "org.freedesktop.portal.Session", path=session)

    def _on_closed(self, *_args):
        self.reset()

    def reset(self):
        if self._closed_match is not None:
            self._closed_match.remove()
            self._closed_match = None
        self.session = None
        self.streams = []

    def _close_quietly(self, session):
        try:
            obj = bus.session().get_object(PORTAL_NAME, session)
            dbus.Interface(obj, "org.freedesktop.portal.Session").Close()
        except dbus.DBusException:
            pass

    def _call(self, name, *args):
        """Calls a Notify* method, recreating the session once if it went away."""
        for attempt in range(2):
            self.ensure()
            remote, _ = self._interfaces()
            try:
                getattr(remote, name)(self.session, {}, *args)
                return
            except dbus.DBusException as error:
                self.reset()
                if attempt == 1:
                    raise RuntimeError(f"O portal recusou a entrada: {error.get_dbus_message()}") from None

    # --- input -----------------------------------------------------------------------------

    def _stream_at(self, x, y):
        for stream in self.streams:
            _, sx, sy, width, height = stream
            if sx <= x < sx + width and sy <= y < sy + height:
                return stream
        return None

    def move(self, x, y):
        """Moves the pointer to a global logical point."""
        self.ensure()
        stream = self._stream_at(x, y)
        if stream is None:
            raise ValueError("O ponto está fora de todas as telas compartilhadas com o portal.")
        node, sx, sy, _, _ = stream
        self._call("NotifyPointerMotionAbsolute", dbus.UInt32(node), float(x - sx), float(y - sy))

    def button(self, code, pressed):
        self._call("NotifyPointerButton", dbus.Int32(code), dbus.UInt32(1 if pressed else 0))

    def scroll_notches(self, axis, notches):
        """Positive notches scroll down/right, like a wheel turned toward the user."""
        self._call("NotifyPointerAxisDiscrete", dbus.UInt32(axis), dbus.Int32(notches * KDE_AXIS_UNITS_PER_NOTCH))

    def keysym(self, keysym, pressed):
        self._call("NotifyKeyboardKeysym", dbus.Int32(keysym), dbus.UInt32(1 if pressed else 0))
