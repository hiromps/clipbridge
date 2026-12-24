"""PWA の再接続を模擬ネットワークで確認する。python scripts/check_pwa.py（Playwright が必要）"""
import hashlib
import hmac
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parents[1] / "app" / "web"
HUB = "https://hub.example.ts.net"
PC = "https://desk.example.ts.net"


def check(browser):
    page = browser.new_page(service_workers="block", viewport={"width": 375, "height": 812})
    page.set_default_timeout(6500)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    mode = "offline"

    def handle(route):
        url = urlsplit(route.request.url)
        if not url.path.startswith("/api/"):
            f = WEB / (url.path.strip("/") or "index.html")
            return route.fulfill(path=f) if f.is_file() else route.abort()
        headers = {"Access-Control-Allow-Origin": HUB, "Access-Control-Allow-Headers": "X-Token, Content-Type",
                   "Access-Control-Allow-Methods": "GET, POST, OPTIONS"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=headers)
        data = {"app": "ClipBridge", "peers": []}
        if url.path == "/api/health" and url.query:
            nonce = parse_qs(url.query)["nonce"][0]
            assert parse_qs(url.query)["device"] == [hashlib.sha256(b"dev_desk-key").hexdigest()[:24]]
            proof = f"clipbridge-reconnect:https://{url.netloc}:{nonce}".encode()
            key = b"dev_desk-key" if mode == "moved" and url.port == 8444 else b"wrong"
            data["connection_proof"] = hmac.digest(key, proof, "sha256").hex()
        if url.path == "/api/clip" and mode == "expired":
            return route.fulfill(status=401, json={"error": "unauthorized"}, headers=headers)
        if url.path == "/api/pair" and mode in ("refused", "unreachable"):
            return route.abort()
        if url.path == "/api/health" and mode == "unreachable":
            return route.abort()
        if url.path == "/api/pair":
            data = {"token": "new-key", "pc_name": "Desk"}
        route.fulfill(json=data, headers=headers)

    page.route("**/*", handle)
    page.add_init_script("""
      Object.defineProperty(navigator, 'standalone', {value:true});
      window.streams = [];
      window.EventSource = class extends EventTarget {
        constructor(url) { super(); this.url = url; streams.push(this); }
        close() { this.closed = true; }
      };
      window.emit = type => streams.at(-1).dispatchEvent(new Event(type));
    """)
    page.goto(HUB + "/#launch=hub-key")
    assert page.evaluate("streams[0].url") == HUB + "/api/events?t=hub-key"
    assert page.url == HUB + "/"
    page.evaluate("""pc => {
      const pcs = JSON.parse(localStorage['clipbridge.pcs']);
      pcs.push({origin:pc,token:'dev_desk-key',name:'Desk'});
      localStorage['clipbridge.pcs'] = JSON.stringify(pcs);
      localStorage['clipbridge.active'] = pc;
    }""", PC)
    page.goto(HUB + "/?t=old-key")
    assert page.evaluate("streams[0].url") == PC + "/api/events?t=dev_desk-key"
    page.evaluate("emit('error')")
    page.wait_for_selector("#recovery")
    page.wait_for_function("streams.length === 2")
    assert page.evaluate("streams[1].url === streams[0].url")
    page.evaluate("window.dispatchEvent(new Event('online')); emit('open')")
    assert page.is_hidden("#recovery") and page.evaluate("streams.filter(s=>!s.closed).length===1")
    page.evaluate("""() => {
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}));
      emit('open');
    }""")
    assert page.evaluate("streams.length===4 && streams.filter(s=>!s.closed).length===1")
    page.click("#pcSwitch")
    page.wait_for_function("document.querySelector('#pcList').textContent.includes('オンライン')")
    page.locator("#pcList .active .pc-remove").click()
    page.fill("#editName", "Studio")
    page.select_option("#editIcon", index=1)
    page.check("#editFavorite")
    page.click("#editPcForm [type=submit]")
    assert "★" in page.locator("#pcList .pc-name").first.inner_text()
    assert "Studio" in page.inner_text("#pcSwitchName")
    page.click("#pcSwitch")
    mode = "moved"
    page.evaluate("emit('error')")
    page.wait_for_function("streams.at(-1).url.includes(':8444/api/events')")
    assert page.evaluate("JSON.parse(localStorage['clipbridge.pcs']).length") == 2
    mode = "expired"
    page.evaluate("emit('open'); emit('error')")
    page.wait_for_function("document.querySelector('#recoveryHint').textContent.includes('無効')")
    page.click("#repairBtn")
    page.click("#repairCodeBtn")
    page.fill("#addCodeInput", "123456")
    page.wait_for_function("streams.at(-1).url.endsWith('t=new-key')")
    page.reload()
    assert page.evaluate("streams[0].url") == PC + ":8444/api/events?t=new-key"
    assert "Studio" in page.inner_text("#pcSwitchName")
    page.click("#pcSwitch")
    page.click("#addPcBtn")
    page.click("#addView details summary")
    for url in ("https://other.example.com/", "https://desk.elsewhere.ts.net/", PC + ":9000/"):
        page.fill("#peerUrlInput", url)
        page.click("#peerUrlBtn")
        assert not page.is_visible("#addForm")
    page.fill("#peerUrlInput", PC + ":8444/")
    page.click("#peerUrlBtn")
    # 届いているのに応答を読めない場合と、届かない場合で案内を分ける
    for mode, text in (("refused", "届いていますが"), ("unreachable", "PC に届きません")):
        page.fill("#addCodeInput", "654321")
        page.wait_for_function("t => document.querySelector('#addMsg').textContent.includes(t)", arg=text)
    mode = "offline"
    page.evaluate("""() => {
      const original = window.fetch;
      window.fetch = (url, opts) => {
        if (!url.endsWith('/api/pair')) return original(url, opts);
        window.pairSignal = opts.signal;
        return new Promise(resolve => window.finishPair = () => resolve(new Response('{"token":"late"}')));
      };
    }""")
    page.fill("#addCodeInput", "012345")
    page.wait_for_function("!!window.pairSignal")
    page.click("#addCancelBtn")
    assert page.evaluate("pairSignal.aborted")
    page.evaluate("finishPair()")
    assert "late" not in page.evaluate("localStorage['clipbridge.pcs']")
    page.evaluate("localStorage['clipbridge.pcs']='[]'")
    page.goto(HUB + "/?t=old-key")
    assert page.is_visible("#pairView") and page.evaluate("!streams.length")
    assert not errors, errors
    page.close()


def check_offline(browser):
    """実際の Service Worker を起動し、ネットワークを切って画面を開き直す。"""
    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args):
            super().__init__(*args, directory=str(WEB))

        def log_message(self, *args):
            pass

        def end_headers(self):
            self.send_header("X-ClipBridge-App", "ClipBridge")
            super().end_headers()

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        context = browser.new_context()
        page = context.new_page()
        page.set_default_timeout(8000)
        try:
            page.goto(base + "/")
            page.evaluate("""async () => {
              await navigator.serviceWorker.register('/sw.js');
              await navigator.serviceWorker.ready;
            }""")
            page.wait_for_function("!!navigator.serviceWorker.controller")
            context.set_offline(True)
            page.goto("about:blank")
            page.goto(base + "/#launch=hub-key")
            page.wait_for_selector("#recovery")
            assert page.evaluate("localStorage['clipbridge.active']") == base
            page.click("#retryBtn")
            page.wait_for_selector("#recovery")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        finally:
            context.close()
            server.shutdown()


if __name__ == "__main__":
    with sync_playwright() as pw:
        for engine in [pw.chromium, pw.webkit]:
            browser = engine.launch()
            check(browser)
            if engine == pw.chromium:
                check_offline(browser)
            browser.close()
            print(engine.name, "OK")
