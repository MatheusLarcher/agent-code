"""list_apps and launch_app (WindowCatalog.ListApps/LaunchApp)."""
import subprocess

import windows


def list_apps():
    groups = {}
    for entry in windows.list_windows():
        key = entry["executablePath"] or entry["processName"]
        groups.setdefault(key.lower(), (key, []))[1].append(entry)
    apps = [{
        "id": key,
        "displayName": entries[0]["processName"],
        "executablePath": entries[0]["executablePath"],
        "windows": entries,
    } for key, entries in groups.values()]
    apps.sort(key=lambda app: app["displayName"].lower())
    return apps


def launch_app(app, arguments):
    try:
        process = subprocess.Popen([app, *arguments], start_new_session=True, stdin=subprocess.DEVNULL,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)
    except (OSError, ValueError):
        raise RuntimeError(f"O Linux não conseguiu iniciar {app}.") from None
    return {"ok": True, "processId": process.pid}
