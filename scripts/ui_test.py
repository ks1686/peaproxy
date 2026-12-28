#!/usr/bin/env python3
"""Test the browser page in headless Firefox, against made-up providers and a throwaway config.

  python3 scripts/ui_test.py                       # needs Go, Firefox, and `npm ci --prefix scripts` for axe
  python3 scripts/ui_test.py --shots docs/screenshots   # also take the README pictures

PEAPROXY_BIN and AXE_FILE can point at files built or downloaded elsewhere.
"""
import base64, http.client, http.server, json, os, pathlib, shutil, signal, socket, subprocess, sys, tempfile, threading, time

ROOT = pathlib.Path(__file__).resolve().parent.parent
EVIL = '<img src=x onerror="window.__xss=1">'
TAB, ENTER, SPACE = "\ue004", "\ue007", " "
PAGES = ["overview", "accounts", "models", "try", "apps", "usage", "requests", "settings"]
MODELS = {"/home": ["qwen3.8-35b", "llama3.2", "nomic-embed-text", EVIL], "/work": ["gpt-6-luna", "gpt-image-1"], "/spare": ["glm-5.2", "kimi-k3"]}
PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
seen, cancelled = threading.Event(), threading.Event()


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0)); return s.getsockname()[1]


class Base(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def send(self, body, status=200, kind="application/json", headers=()):
        body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body)))
        for k, v in headers: self.send_header(k, v)
        self.end_headers(); self.wfile.write(body)

    def body(self): return self.rfile.read(int(self.headers.get("Content-Length") or 0))


class Provider(Base):
    """Pretends to be three OpenAI-compatible providers."""
    def do_GET(self):
        if self.path.startswith("/bad"): return self.send({"error": {"message": "invalid api key"}}, 401)
        self.send({"object": "list", "data": [{"id": i, "object": "model"} for i in MODELS.get("/" + self.path.split("/")[1], [])]})

    def do_POST(self):
        text = self.body().decode()
        if "wait for me" in text:
            seen.set(); self.connection.settimeout(10)
            try:
                if self.connection.recv(1) == b"": cancelled.set()
            except OSError: cancelled.set()
            return
        if "busy" in text: return self.send({"error": {"message": "rate limit reached"}}, 429)
        if "/images/" in self.path: return self.send({"created": 1, "data": [{"b64_json": PNG}]})
        if "/embeddings" in self.path: return self.send({"data": [{"embedding": [0.1] * 768, "index": 0}], "model": "nomic-embed-text"})
        self.send({"id": "c", "object": "chat.completion", "choices": [{"index": 0, "message": {"role": "assistant", "content": "Hello! How can I help?"}, "finish_reason": "stop"}],
                   "usage": {"prompt_tokens": 812, "completion_tokens": 94, "total_tokens": 906}}, headers=[("x-ratelimit-remaining-requests", "4980")])


def front(port, answers, calls):
    """Passes everything to peaproxy, except addresses the test wants to answer itself."""
    class Front(Base):
        def handle_any(self):
            path, body = self.path.split("?")[0], self.body()
            calls.append((self.command, path, body))
            if path in answers: return self.send(*answers[path]) if isinstance(answers[path], tuple) else self.send(answers[path])
            c = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
            headers = {k: v for k, v in self.headers.items() if k.lower() not in ("host", "origin", "referer", "connection", "content-length")}
            c.request(self.command, self.path, body or None, headers); r = c.getresponse(); self.send(r.read(), r.status, r.getheader("Content-Type", ""))
        do_GET = do_POST = do_DELETE = handle_any
    return Front


def serve(handler):
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler); s.daemon_threads = True
    threading.Thread(target=s.serve_forever, daemon=True).start(); return s.server_port


class Firefox:
    """Drives Firefox through Marionette, its built-in remote control."""
    def __init__(self, work):
        port = free_port(); profile = work / "profile"; profile.mkdir()
        prefs = {"marionette.port": port, "focusmanager.testmode": True, "ui.prefersReducedMotion": 1, "accessibility.tabfocus": 7, "datareporting.policy.dataSubmissionEnabled": False, "browser.shell.checkDefaultBrowser": False}
        (profile / "user.js").write_text("".join(f"user_pref({json.dumps(k)}, {json.dumps(v)});\n" for k, v in prefs.items()))
        self.p = subprocess.Popen(["firefox", "--headless", "--no-remote", "--marionette", "--profile", str(profile)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
                                  env={**os.environ, "MOZ_REMOTE_ALLOW_SYSTEM_ACCESS": "1", "MOZ_HEADLESS_WIDTH": "1280", "MOZ_HEADLESS_HEIGHT": "900"})
        for _ in range(300):
            try: self.s = socket.create_connection(("127.0.0.1", port), 90); break
            except OSError: time.sleep(0.2)
        else: self.close(); raise RuntimeError("Firefox did not start")
        self.f, self.i = self.s.makefile("rb"), 0
        self.read(); self("WebDriver:NewSession"); self("WebDriver:SetTimeouts", script=60000, pageLoad=30000)

    def read(self):
        n = b""
        while (c := self.f.read(1)) != b":":
            if not c: raise RuntimeError("Firefox closed")
            n += c
        return json.loads(self.f.read(int(n)))

    def __call__(self, cmd, **args):
        self.i += 1; m = json.dumps([0, self.i, cmd, args]).encode()
        self.s.sendall(str(len(m)).encode() + b":" + m); _, _, err, res = self.read()
        if err: raise RuntimeError(f"{cmd}: {err.get('message')}")
        return res["value"] if isinstance(res, dict) and set(res) == {"value"} else res

    def js(self, script, *args): return self("WebDriver:ExecuteScript", script=script, args=list(args), sandbox=None)

    def chrome(self, script):
        self("Marionette:SetContext", value="chrome")
        try: return self("WebDriver:ExecuteScript", script=script, args=[])
        finally: self("Marionette:SetContext", value="content")

    def key(self, *keys): self("WebDriver:PerformActions", actions=[{"type": "key", "id": "k", "actions": [{"type": t, "value": k} for k in keys for t in ("keyDown", "keyUp")]}])

    def wait(self, script, what, *args, seconds=12):
        end = time.time() + seconds
        while time.time() < end:
            if v := self.js(script, *args): return v
            time.sleep(0.05)
        raise AssertionError(f"timed out: {what}\non the page: {self.js('return document.body.innerText')[:700]}")

    def text(self, text): return self.wait("return document.body.innerText.includes(arguments[0])", f"text {text!r}", text)

    def click(self, selector):
        """A real click in the middle of a control, so a covered or hidden one fails."""
        self.wait("const e=document.querySelector(arguments[0]); return !!e && e.checkVisibility() && !e.disabled", f"control {selector}", selector)
        ref = self("WebDriver:FindElement", using="css selector", value=selector); self("WebDriver:ElementClick", id=next(iter(ref.values())))

    def type(self, selector, text):
        self.js("const e=document.querySelector(arguments[0]); e.focus(); e.select && e.select()", selector); self.key(*text)

    def choose(self, selector, value): self.js("const e=document.querySelector(arguments[0]); e.value=arguments[1]; e.dispatchEvent(new Event('change',{bubbles:true}))", selector, value)

    def go(self, name):
        self.js("location.hash=arguments[0]", name)
        self.wait("return document.querySelector(`nav [data-page=\"${arguments[0]}\"]`).getAttribute('aria-current')==='page' && !document.querySelector('main').innerText.includes('Loading…')", f"page {name}", name)

    def dark(self, on): self.chrome(f"Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override', {0 if on else 1})")
    def zoom(self, z): self.chrome(f"gBrowser.selectedBrowser.fullZoom = {z}"); time.sleep(0.25)
    def shot(self, path): pathlib.Path(path).write_bytes(base64.b64decode(self("WebDriver:TakeScreenshot", full=False)))

    def close(self):
        try: os.killpg(self.p.pid, signal.SIGTERM); self.p.wait(15)
        except (ProcessLookupError, subprocess.TimeoutExpired): pass


FOCUS = """const e=document.activeElement; if(!e||e===document.body||e===document.documentElement) return null;
window.__n=window.__n||new Map(); if(!__n.has(e)) __n.set(e,__n.size); const s=getComputedStyle(e), r=e.getClientRects()[0]; if(!r) return {n:-1,name:e.outerHTML.slice(0,80)};
const x=Math.min(Math.max(r.left+Math.min(r.width/2,30),1),innerWidth-2), y=Math.min(Math.max(r.top+Math.min(r.height/2,12),1),innerHeight-2), t=document.elementFromPoint(x,y);
return {n:__n.get(e), name:(e.getAttribute('aria-label')||e.textContent||e.id).trim().slice(0,40), ring:s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>=2, seen:r.bottom>0&&r.top<innerHeight&&!!t&&(e.contains(t)||t.contains(e))}"""
STOPS = "return [...document.querySelectorAll('a[href],button,input,summary,select,textarea,.scroll')].filter(e=>!e.disabled&&e.tabIndex>=0&&e.checkVisibility({visibilityProperty:true})).length"
SCAN = """;const done=arguments[arguments.length-1];
axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']}).then(a=>done({v:a.violations.map(v=>v.id+': '+v.nodes.slice(0,2).map(n=>n.html.slice(0,140)).join(' | ')),over:document.documentElement.scrollWidth-innerWidth}),e=>done({v:[String(e)],over:0}))"""


def check_access(fx, base, axe):
    """Every page: axe, light and dark, 400% zoom, and Tab reaching everything visibly."""
    bad = []
    for name in PAGES:
        fx("WebDriver:Navigate", url="about:blank"); fx("WebDriver:Navigate", url=f"{base}/#{name}"); fx.go(name)
        for dark in (False, True):
            fx.dark(dark)
            for zoom in (1, 4):
                fx.zoom(zoom); r = fx("WebDriver:ExecuteAsyncScript", script=axe + SCAN, args=[], sandbox=None)
                where = f"{name}, {'dark' if dark else 'light'}, {zoom * 100}%"
                bad += [f"{where}: {v}" for v in r["v"]]
                if r["over"] > 0: bad.append(f"{where}: scrolls sideways by {r['over']} px")
        fx.zoom(1)
        want, got = fx.js(STOPS), 0
        fx.js("window.__n=undefined; document.activeElement.blur(); getSelection().removeAllRanges()")
        while got < want + 20:
            fx.key(TAB); f = fx.js(FOCUS)
            if f is None or (got and f["n"] == 0): break
            if f["n"] != got: bad.append(f"{name}: focus jumped to {f['name']!r}"); break
            if not f["ring"]: bad.append(f"{name}: no visible focus on {f['name']!r}")
            if not f["seen"]: bad.append(f"{name}: {f['name']!r} is covered when focused")
            got += 1
        if got < want: bad.append(f"{name}: Tab reached {got} of {want} controls")
    fx.dark(False)
    assert not bad, "\n".join(bad)


def check_use(fx, base, answers, calls, home, provider, port):
    fx("WebDriver:Navigate", url=base + "/"); fx.text("Your address")

    # A model name from a provider is text, never markup.
    fx.go("models"); fx.text(EVIL)
    assert not fx.js("return document.querySelectorAll('#cat-table img, #cat-table script').length"), "a model name became markup"

    # Finding, pinning, hiding and renaming.
    fx.type("#find", "llama3"); fx.wait("return document.querySelectorAll('#cat-table li').length===1", "search")
    fx.click('[data-pin="llama3.2"]'); fx.wait("return document.querySelector('[data-pin=\"llama3.2\"]')?.textContent==='Unpin'", "pin")
    fx.click('[data-hide="llama3.2"]'); fx.wait("return document.querySelector('[data-hide=\"llama3.2\"]')?.textContent==='Show'", "hide")
    fx.click('[data-hide="llama3.2"]'); fx.wait("return document.querySelector('[data-hide=\"llama3.2\"]')?.textContent==='Hide'", "show again")
    fx.click('[aria-label="Rename llama3.2"]'); fx.type('[data-rename="llama3.2"] input', "Llama at home"); fx.key(ENTER); fx.wait("return document.querySelector('#cat-table .name')?.textContent.startsWith('Llama at home')", "rename")

    # Adding an account: grouped providers, nothing unreleased, warnings where they belong.
    fx.go("accounts"); fx.click('.title [data-add=""]')
    groups = fx.wait("const g=[...document.querySelectorAll('#preset optgroup')].map(x=>x.label); return g.length&&g", "providers")
    assert groups[0] == "On this computer" and len(set(groups)) == len(groups) > 2, f"provider groups: {groups}"
    assert not fx.js("return document.querySelectorAll('#preset [value=\"qwen-oauth\"], #preset [value=\"factory-oauth\"], #preset img').length"), "an unreleased provider is offered"
    fx.choose("#preset", "deepseek-key"); fx.wait("return /not live-verified/i.test(document.querySelector('#preset-note').textContent)", "note on an unverified provider")
    assert fx.js("return document.querySelector('#ban').hidden"), "an API key shows the ban warning"
    fx.choose("#preset", "copilot-oauth")
    assert fx.js("return !document.querySelector('#ban').hidden && document.querySelector('#acc-key-wrap').hidden"), "a subscription must warn and must not ask for a key"
    fx.click("#more summary"); fx.type("#acc-id", "work-copilot")

    # Signing in with a device code: the code and link stay up, and it starts only once.
    answers["/admin/oauth/start"] = {"status": "pending", "id": "work-copilot", "loginURL": "https://github.com.invalid/login/device", "userCode": "ABCD-1234"}
    answers["/admin/oauth/status"] = {"status": "pending"}
    fx.chrome("Services.prefs.setBoolPref('dom.disable_open_during_load', true)")
    first = fx("WebDriver:GetWindowHandle"); fx.click("#acc-add"); time.sleep(0.6); fx("WebDriver:SwitchToWindow", handle=first)
    fx.text("ABCD-1234"); time.sleep(2.2)
    assert sum(p == "/admin/oauth/start" for _, p, _ in calls) == 1, "sign-in started more than once"
    assert fx.js("const a=document.querySelector('.oauth-panel a'); return a.href==='https://github.com.invalid/login/device' && a.rel==='noopener' && document.querySelector('[data-oauth]').disabled"), "sign-in link or button"
    assert "--id 'work-copilot'" in fx.js("return document.querySelector('[data-account=\"work-copilot\"] details code').textContent"), "terminal command"
    fx.go("usage"); fx.go("accounts"); fx.text("ABCD-1234")  # still there after looking elsewhere
    answers["/admin/oauth/status"] = {"status": "error", "error": "the code expired"}; fx.text("the code expired")
    for path in ("/admin/oauth/start", "/admin/oauth/status"): del answers[path]
    for h in fx("WebDriver:GetWindowHandles"):
        if h != first: fx("WebDriver:SwitchToWindow", handle=h); fx("WebDriver:CloseWindow")
    fx("WebDriver:SwitchToWindow", handle=first)

    # Removing asks first, and keeping is the safe answer.
    fx.click('[data-remove="work-copilot"]'); fx.click('#ask [value="no"]'); time.sleep(0.2)
    assert fx.js("return !!document.querySelector('[data-account=\"work-copilot\"]')"), "removed without a yes"
    fx.click('[data-remove="work-copilot"]'); fx.click("#ask-yes"); fx.wait("return !document.querySelector('[data-account=\"work-copilot\"]')", "remove")

    # Try it.
    fx.go("try"); fx.choose("#show-model", "gpt-6-luna"); fx.click("#show-send"); fx.text("Hello! How can I help?")
    fx.choose("#show-model", "gpt-image-1"); fx.click("#show-send"); fx.wait("return !!document.querySelector('#show-out img')?.alt", "a picture")
    fx.choose("#show-model", "nomic-embed-text"); fx.click("#show-send"); fx.text("768 numbers")

    # Usage shows what is on, and an unset limit is not a zero budget.
    fx.go("usage")
    for t in ("Automatic savings", "Free only", "Context optimization", "Local assistant", "None set"): fx.text(t)

    # Apps: connect really writes the settings, disconnect really undoes it, a manual one says so.
    fx.go("apps"); fx.click('[data-connect="opencode"]'); fx.text("opencode needs manual setup")
    assert not (home / "opencode.json").exists(), "a manual setup wrote a file"
    origin = f"http://127.0.0.1:{port}"; claude = home / ".claude/settings.json"; pi = home / ".pi/agent/models.json"
    fx.click('[data-connect="claude-code"]'); fx.text("Connected claude-code"); env = json.loads(claude.read_text())["env"]
    assert env["ANTHROPIC_BASE_URL"] == origin and env["ANTHROPIC_API_KEY"] == "peaproxy", env
    answers["/admin/clients/claude-code/verify"] = ({"error": "it did not answer"}, 502); fx.click('[data-probe="claude-code"]'); fx.text("it did not answer")
    fx.click('[data-disconnect="claude-code"]'); fx.text("Disconnected claude-code"); assert "ANTHROPIC_" not in claude.read_text(), "disconnect left settings behind"
    fx.click('[data-connect="pi"]'); fx.text("Connected pi"); found = json.loads(pi.read_text())["providers"]
    assert found["anthropic"]["baseUrl"] == origin and found["openai"]["baseUrl"] == origin + "/v1" and found["anthropic"]["apiKey"] == "peaproxy", found
    fx.click('[data-disconnect="pi"]'); fx.text("Disconnected pi"); assert "peaproxy" not in pi.read_text(), "disconnect left settings behind"
    assert not fx.js("return !!document.querySelector('[data-connect=\"cursor\"]')"), "cursor cannot be connected for you"

    # A rejected sign-in offers to sign in; a failure logged with status 200 still reads as failed.
    answers["/admin/accounts"] = {"accounts": [{"id": "my-copilot", "adapter": "copilot_oauth", "tier": "paid", "status": "oauth-ready"}]}
    answers["/admin/health"] = {"adapterHealth": [{"accountId": "my-copilot", "status": "error", "error": "sign in again; the saved refresh token was rejected"}]}
    answers["/admin/requests"] = {"enabled": True, "events": [{"time": "2026-10-10T12:00:00Z", "model": "m", "accountId": "a", "status": 200, "error": "unsupported_api_for_model"}]}
    fx.go("overview"); fx.text("1 account needs attention"); fx.wait("return !!document.querySelector('[data-signin=\"my-copilot\"]')", "sign-in button")
    fx.go("requests"); fx.text("unsupported_api_for_model"); fx.text("Failed")
    answers.clear()

    # Old addresses still work, the skip link works, and a stopped gateway says so plainly.
    fx.js("location.hash='catalog'"); fx.wait("return document.title.startsWith('Models')", "old address")
    fx.js("document.querySelector('.skip-link').focus()"); fx.key(ENTER); assert fx.js("return document.activeElement.id") == "page", "skip link"
    answers["/admin/usage"] = ({"error": "the disk is full"}, 500); fx.go("usage"); fx.text("the disk is full"); fx.wait("return !!document.querySelector('[data-reload]')", "try again"); answers.clear()

    # A client that hangs up stops the request to the provider.
    c = http.client.HTTPConnection("127.0.0.1", port); c.request("POST", "/v1/chat/completions", json.dumps({"model": "llama3.2", "messages": [{"role": "user", "content": "wait for me"}]}), {"Content-Type": "application/json"})
    assert seen.wait(5), "the request never reached the provider"
    c.sock.shutdown(socket.SHUT_RDWR); c.close(); assert cancelled.wait(5), "hanging up did not cancel the request"
    assert not fx.js("return window.wrappedJSObject ? window.wrappedJSObject.__xss : window.__xss"), "a model name ran as code"


def main():
    shots = pathlib.Path(sys.argv[sys.argv.index("--shots") + 1]).resolve() if "--shots" in sys.argv else None
    axe = pathlib.Path(os.environ.get("AXE_FILE") or ROOT / "scripts/node_modules/axe-core/axe.min.js").read_text()
    work = pathlib.Path(tempfile.mkdtemp(prefix="peaproxy-ui-")); home = work / "home"; home.mkdir(); fx = proxy = None
    try:
        binary = os.environ.get("PEAPROXY_BIN")
        if not binary: binary = str(work / "peaproxy"); subprocess.run(["go", "build", "-o", binary, "./cmd/peaproxy"], cwd=ROOT, check=True)
        provider, port, answers, calls = serve(Provider), free_port(), {}, []
        account = lambda name, tier: f"  - {{id: {name[1:]}-models, adapter: openai_compat, tier: {tier}, baseURL: 'http://127.0.0.1:{provider}{name}/v1'}}\n"
        config = work / "peaproxy.yaml"
        config.write_text(f"schemaVersion: 1\nbind: 127.0.0.1\nport: {port}\nrequestLog: true\ncatalog:\n  pin: [qwen3.8-35b]\n  rename: {{qwen3.8-35b: Qwen at home}}\nproviders:\n" + account("/home", "local") + account("/work", "paid") + account("/spare", "free"))
        config.chmod(0o600)
        proxy = subprocess.Popen([binary, "serve", "--config", str(config)], cwd=work, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env={**os.environ, "PEAPROXY_SECRET_BACKEND": "file", "PEAPROXY_CLIENT_ROOT": str(home)})
        for _ in range(100):
            try: socket.create_connection(("127.0.0.1", port), 1).close(); break
            except OSError: time.sleep(0.1)
        def chat(model, text):
            c = http.client.HTTPConnection("127.0.0.1", port, timeout=20); c.request("POST", "/v1/chat/completions", json.dumps({"model": model, "messages": [{"role": "user", "content": text}]}), {"Content-Type": "application/json"}); c.getresponse().read()
        time.sleep(1)
        for i in range(4):
            for m in ("qwen3.8-35b", "gpt-6-luna", "glm-5.2"): chat(m, "hello")
        base = f"http://127.0.0.1:{serve(front(port, answers, calls))}"
        fx = Firefox(work)
        if shots:
            MODELS["/home"].remove(EVIL)
            c = http.client.HTTPConnection("127.0.0.1", port); c.request("POST", "/admin/catalog/refresh", "{}", {"Content-Type": "application/json"}); c.getresponse().read()
            fx("WebDriver:Navigate", url=f"http://127.0.0.1:{port}/"); shots.mkdir(parents=True, exist_ok=True)
            for name in PAGES: fx.go(name); time.sleep(0.4); fx.shot(shots / f"{name}.png")
            print("pictures in", shots); return
        check_access(fx, base, axe); print("ok  every page: accessibility, light and dark, 400% zoom, keyboard")
        check_use(fx, base, answers, calls, home, provider, port); print("ok  accounts, sign-in, models, try it, apps, usage, requests")
    finally:
        if fx: fx.close()
        if proxy: proxy.terminate(); proxy.wait(10)
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__": main()
