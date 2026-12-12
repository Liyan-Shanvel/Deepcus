"""Which window is in front, and is anyone at the keyboard. Windows only, no extra packages.
Nothing leaves this PC. The app or site name sorts the time; the window title is kept on this PC for the
work log the local AI writes."""
import ctypes
import ctypes.wintypes as w
import os
import re

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32
user32.GetForegroundWindow.restype = w.HWND
user32.GetWindowTextLengthW.argtypes = [w.HWND]
user32.GetWindowTextW.argtypes = [w.HWND, w.LPWSTR, ctypes.c_int]
user32.GetWindowThreadProcessId.argtypes = [w.HWND, ctypes.POINTER(w.DWORD)]
kernel32.OpenProcess.restype = w.HANDLE
kernel32.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
kernel32.QueryFullProcessImageNameW.argtypes = [w.HANDLE, w.DWORD, w.LPWSTR, ctypes.POINTER(w.DWORD)]
kernel32.CloseHandle.argtypes = [w.HANDLE]
kernel32.GetTickCount.restype = w.DWORD


class LASTINPUTINFO(ctypes.Structure):
    _fields_ = [("cbSize", w.UINT), ("dwTime", w.DWORD)]


def idle_seconds():
    li = LASTINPUTINFO()
    li.cbSize = ctypes.sizeof(li)
    if not user32.GetLastInputInfo(ctypes.byref(li)):
        return 0.0
    return ((kernel32.GetTickCount() - li.dwTime) & 0xFFFFFFFF) / 1000.0


def front_hwnd():
    """The window in front, as a number (0 = none). Used to bring you back to it."""
    return int(user32.GetForegroundWindow() or 0)


def foreground():
    """(exe file name, window title) of the window in front, or None."""
    hwnd = user32.GetForegroundWindow()
    if not hwnd:
        return None
    n = user32.GetWindowTextLengthW(hwnd)
    buf = ctypes.create_unicode_buffer(n + 1)
    user32.GetWindowTextW(hwnd, buf, n + 1)
    pid = w.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    exe = ""
    h = kernel32.OpenProcess(0x1000, False, pid.value)   # PROCESS_QUERY_LIMITED_INFORMATION
    if h:
        size = w.DWORD(1024)
        pbuf = ctypes.create_unicode_buffer(1024)
        if kernel32.QueryFullProcessImageNameW(h, 0, pbuf, ctypes.byref(size)):
            exe = os.path.basename(pbuf.value)
        kernel32.CloseHandle(h)
    return exe, buf.value


BROWSERS = {"chrome", "msedge", "brave", "firefox", "opera", "vivaldi", "arc"}
NAMES = {"code": "VS Code", "windowsterminal": "Terminal", "explorer": "File Explorer",
         "winword": "Word", "excel": "Excel", "powerpnt": "PowerPoint", "claude": "Claude",
         "notion": "Notion", "obsidian": "Obsidian", "slack": "Slack", "zoom": "Zoom",
         "ms-teams": "Teams", "teams": "Teams", "spotify": "Spotify", "paper": "Paper",
         "powershell": "PowerShell", "pwsh": "PowerShell", "cmd": "Terminal", "whatsapp": "WhatsApp",
         "snippingtool": "Snipping Tool", "systemsettings": "Settings", "taskmgr": "Task Manager", "vlc": "VLC",
         "mspaint": "Paint", "photos": "Photos", "whatsapp.root": "WhatsApp"}
# Windows you pass through while doing something else: they take the category of what you were just doing.
HELPERS = {"file explorer", "new tab", "snipping tool", "settings", "task manager", "photos", "calculator",
           "unknown", "untitled", "downloads", "pickerhost", "snippingtool", "taskmgr", "systemsettings"}
# Made to pull you in: counted as distracted until the AI (or you) says this page is work.
PULL = {"youtube", "reddit", "x", "twitter", "facebook", "instagram"}
SKIP = {"lockapp.exe", "searchhost.exe", "shellexperiencehost.exe", "startmenuexperiencehost.exe"}
_BROWSER_TAIL = re.compile(r"^(google chrome|microsoft\s*edge|brave|mozilla firefox|firefox|opera|vivaldi|arc"
                           r"|profile \d+|personal|work)$", re.I)


def _parts(title):
    """A tab title without the browser's own words: "(3) Video - YouTube - Google Chrome" -> ["Video", "YouTube"]."""
    clean = re.sub(r"[\u200b-\u200f\u2060]", "", title or "")
    clean = re.sub(r"^\(\d+\+?\)\s+", "", re.sub(r"\s/\sX(?=$|\s[-–—|]\s)", " - X", clean))   # "(3) Home / X"
    parts = [p.strip() for p in re.split(r"\s+[-–—|]\s+", clean) if p.strip()]
    while parts and _BROWSER_TAIL.match(parts[-1]):
        parts.pop()
    return parts


def clean_title(app, title):
    """What was open inside the app: the title without counters, the browser's name and the app's own name."""
    parts = _parts(title)
    if len(parts) > 1 and parts[-1][:40].lower() == app.lower():
        parts.pop()
    return (" - ".join(parts) or app)[:120]


def app_name(exe, title):
    stem = exe.lower()[:-4] if exe.lower().endswith(".exe") else exe.lower()
    if stem == "applicationframehost":          # the frame around Windows store apps: the title is the app
        return (_parts(title) or ["Unknown"])[-1][:40]
    if stem in BROWSERS:
        parts = _parts(title)
        # "Video name - YouTube" -> "YouTube"; a bare tab title stays as is
        return (parts[-1] if parts else stem.title())[:40]
    if not stem:
        return "Unknown"
    return NAMES.get(stem, stem[:1].upper() + stem[1:])[:40]


def _word(pattern):
    return re.compile(r"(?<![a-z0-9])" + re.escape(pattern.lower()) + r"(?![a-z0-9])")


def rule_cat(app, rules):
    """What a rule says about this app name (word edges, first match wins), or None if no rule knows it.
    "ai" = look at each page or video and let the local AI decide."""
    low = app.lower()
    for pattern, cat in rules:
        if cat in ("focus", "distracted", "other", "ai") and _word(pattern).search(low):
            return cat
    return None


def decide(app, title, rules, verdict=None):
    """The category we are sure of, or None. Order: your fix for this page, your rule for the app,
    the AI's answer for this page."""
    cat, by = verdict or (None, None)
    rule = rule_cat(app, rules)
    if by == "you":
        return cat
    if rule and rule != "ai":
        return rule
    return cat


def guess(app, names=None):
    """Until someone decides. names = what the AI once said about the app name alone."""
    return "distracted" if app.lower() in PULL else (names or {}).get(app.lower(), "other")


def classify(exe, title, rules, ai=None, verdict=None):
    """(app, category) for the window in front."""
    app = app_name(exe, title)
    return app, decide(app, title, rules, verdict) or guess(app, ai)
