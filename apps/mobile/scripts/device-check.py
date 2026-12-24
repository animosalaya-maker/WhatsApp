"""Opens the built app on an Android device and walks through its screens with throwaway accounts.

Prints small screenshots into the log, and fails when a screen is missing or the app crashes.
"""
import base64, io, json, re, secrets, subprocess, sys, time, urllib.error, urllib.request
import xml.etree.ElementTree as ET
from PIL import Image

API = sys.argv[1].rstrip("/")
PACKAGE = "com.wasl.app"


def api(path, token=None, body=None, method=None):
    headers = {"Content-Type": "application/json", "User-Agent": "wasl-device-check"}
    if token: headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(API + path, data=json.dumps(body).encode() if body is not None else None, headers=headers, method=method or ("POST" if body is not None else "GET"))
    for left in (3, 2, 1, 0):
        try:
            with urllib.request.urlopen(request, timeout=20) as response: return json.loads(response.read() or "{}")
        except urllib.error.HTTPError as error: raise SystemExit(f"FAILED: {path} answered {error.code} {error.read()[:200]}")
        except OSError as error:  # the connection never opened, so asking again is safe
            print("retry:", path, error, flush=True)
            if not left: raise
            time.sleep(5)


def adb(*args): return subprocess.run(["adb", *args], capture_output=True, timeout=60).stdout


def nodes():
    for _ in range(4):
        raw = adb("exec-out", "uiautomator", "dump", "/dev/tty").decode("utf8", "ignore")
        if "<hierarchy" in raw: return list(ET.fromstring(raw[raw.index("<?xml"):raw.rindex(">") + 1]).iter("node"))
        time.sleep(1)
    return []


def find(text, exact=False):
    hits = [n for n in nodes() if any((v == text if exact else text in v) for v in (n.get("text", ""), n.get("content-desc", "")))]
    return hits[-1] if hits else None


def wait(text, seconds=25, exact=False):
    end = time.time() + seconds
    while time.time() < end:
        hit = find(text, exact)
        if hit is not None: return hit
        time.sleep(0.5)
    shot("missing"); print("ON SCREEN:", [n.get("text") or n.get("content-desc") for n in nodes() if n.get("text") or n.get("content-desc")])
    raise SystemExit(f"FAILED: '{text}' did not appear")


def tap(text, exact=False):
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", wait(text, exact=exact).get("bounds")))
    adb("shell", "input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2)); time.sleep(1.2)


def shot(name):
    image = Image.open(io.BytesIO(adb("exec-out", "screencap", "-p"))).convert("RGB"); image.thumbnail((300, 700))
    out = io.BytesIO(); image.save(out, "JPEG", quality=60)
    print(f"SHOT {name} {base64.b64encode(out.getvalue()).decode()}", flush=True)


def back(): adb("shell", "input", "keyevent", "4"); time.sleep(1)


# The app must open by itself, whatever the server is doing.
adb("logcat", "-c"); adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1")
adb("shell", "pm", "grant", PACKAGE, "android.permission.POST_NOTIFICATIONS")
wait("البريد الإلكتروني", 60); shot("open"); print("OPENS OK", flush=True)

tag, password = secrets.token_hex(4), secrets.token_urlsafe(18).replace("-", "x").replace("_", "y")
people = []
try:
    for key in ("a", "b"):
        made = api("/auth/register", body={"email": f"device-{key}-{tag}@example.com", "password": password, "displayName": f"WASL Check {key.upper()}", "username": f"check{key}_{tag}"})
        people.append(made["session"]["token"])
    chat = api("/conversations/direct", people[1], {"username": f"checka_{tag}"})["id"]
    api(f"/conversations/{chat}/messages", people[1], {"body": "Hello from B"})

    adb("logcat", "-c"); adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1")
    wait("البريد الإلكتروني", 60); shot("login")
    tap("البريد الإلكتروني"); adb("shell", "input", "text", f"device-a-{tag}@example.com")
    back()  # closes the keyboard
    tap("كلمة المرور (10"); adb("shell", "input", "text", password); back()
    tap("دخول", exact=True)
    wait("WASL Check B", 40); shot("chats")
    x1, _, x2, _ = map(int, re.findall(r"\d+", wait("الدردشات").get("bounds")))
    if x1 < 540: raise SystemExit("FAILED: the first start is laid out from the left")
    tap("WASL Check B"); wait("Hello from B"); shot("chat")
    tap("فتح الملف الشخصي"); wait(f"checkb_{tag}"); shot("contact"); tap("بحث", exact=True); tap("كلمة البحث"); adb("shell", "input", "text", "Hello"); wait("Hello from B"); shot("search"); back(); back(); back(); wait("Hello from B"); back()
    for tab, text in (("المكالمات", "لا توجد مكالمات بعد"), ("الريلز", "ريلز WASL"), ("الحالة", "إضافة حالة"), ("حسابي", "الأجهزة المرتبطة")):
        tap(tab); wait(text); shot(tab)
    for page, text in (("الحساب", "تاريخ الانضمام"), ("الخصوصية", "من يقدر يتصل بي"), ("الأمان", "قفل التطبيق")):
        tap(page, exact=True); wait(text); shot(page); back(); wait("الأجهزة المرتبطة")
    tap("تعديل الملف الشخصي"); wait("اسم المستخدم"); shot("profile"); tap("حول", exact=True); wait("النبذة"); shot("about"); back(); back(); back(); wait("الأجهزة المرتبطة")

    # The other person calls: the notice appears, is answered and the call can be put aside.
    tap("الدردشات"); wait("WASL Check B")
    adb("shell", "pm", "grant", PACKAGE, "android.permission.RECORD_AUDIO"); adb("shell", "pm", "grant", PACKAGE, "android.permission.POST_NOTIFICATIONS"); adb("shell", "pm", "grant", PACKAGE, "android.permission.BLUETOOTH_CONNECT")
    caller = subprocess.Popen(["node", "apps/mobile/scripts/device-caller.mjs", API, people[1], chat], stdout=subprocess.PIPE, text=True)
    print(caller.stdout.readline().strip(), flush=True)
    wait("مكالمة صوتية واردة"); shot("incoming"); tap("رد", exact=True); time.sleep(4); shot("call")
    print("caller:", caller.stdout.readline().strip(), flush=True)
    tap("تصغير المكالمة"); wait("العودة إلى المكالمة"); shot("minimized"); tap("العودة إلى المكالمة"); tap("إنهاء", exact=True)
    print("caller:", caller.stdout.readline().strip(), flush=True); caller.wait(20)
    time.sleep(3)

    # The app is closed like a person closes it. A message and a call must still arrive.
    time.sleep(6)  # the phone registers for notifications after it connects
    adb("shell", "input", "keyevent", "3"); time.sleep(2); adb("shell", "am", "kill", PACKAGE); time.sleep(2)
    print("process after closing:", repr(adb("shell", "pidof", PACKAGE).decode().strip()), flush=True)
    api(f"/conversations/{chat}/messages", people[1], {"body": "Are you asleep?"})
    for _ in range(20):
        if b"Are you asleep?" in adb("shell", "dumpsys", "notification", "--noredact"): break
        time.sleep(1)
    else: raise SystemExit("FAILED: no notification of the message while the app was closed")
    print("CLOSED APP: message arrived", flush=True)
    adb("shell", "am", "kill", PACKAGE); adb("shell", "input", "keyevent", "26"); time.sleep(2)  # screen off
    caller = subprocess.Popen(["node", "apps/mobile/scripts/device-caller.mjs", API, people[1], chat], stdout=subprocess.PIPE, text=True)
    print("caller:", caller.stdout.readline().strip(), flush=True)
    print("caller:", caller.stdout.readline().strip(), flush=True)
    time.sleep(7); shot("closed-ringing")
    if find("رد") is None and find("رد", exact=True) is None: print("ON SCREEN:", [n.get("text") or n.get("content-desc") for n in nodes() if n.get("text") or n.get("content-desc")])
    tap("رد", exact=True); print("caller:", caller.stdout.readline().strip(), flush=True); time.sleep(3); shot("closed-answered")
    tap("إنهاء", exact=True); print("caller:", caller.stdout.readline().strip(), flush=True); caller.wait(20); time.sleep(4); shot("after-call")
    # Declining from the notice, while another app is used, without opening this one.
    adb("shell", "input", "keyevent", "224"); adb("shell", "wm", "dismiss-keyguard"); adb("shell", "input", "keyevent", "3"); time.sleep(2); adb("shell", "am", "kill", PACKAGE); time.sleep(1)
    caller = subprocess.Popen(["node", "apps/mobile/scripts/device-caller.mjs", API, people[1], chat], stdout=subprocess.PIPE, text=True)
    print("caller:", caller.stdout.readline().strip(), caller.stdout.readline().strip(), flush=True); time.sleep(2); shot("notice")
    # The notice belongs to the system, whose window cannot be read like an app: its red button is always here.
    adb("shell", "input", "tap", "407", "450"); print("caller:", caller.stdout.readline().strip(), flush=True); caller.wait(20)

    adb("shell", "am", "force-stop", PACKAGE)
    print(adb("shell", "am", "start", "-W", "-n", f"{PACKAGE}/.MainActivity").decode())
    started = time.time(); wait("WASL Check B", 30); print(f"second start: chats visible after {time.time() - started:.1f}s"); shot("again")
    print("DEVICE CHECK OK")
finally:
    crash = [line for line in adb("logcat", "-d").decode("utf8", "ignore").splitlines() if re.search(r"FATAL EXCEPTION|AndroidRuntime: |WaslPush|WASL notifications|ReactNativeJS.*(Error|Warning)", line)]
    print("\n".join(crash[:60]))
    for token in people:
        try: api("/account", token, {"password": password}, "DELETE")
        except Exception as error: print("cleanup:", error)
if any("FATAL EXCEPTION" in line for line in crash): raise SystemExit("FAILED: the app crashed")
