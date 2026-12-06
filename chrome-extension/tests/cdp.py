"""Vérifie console, réseau, eval, mise en page et l'attache/détache du débogueur dans un vrai Chrome."""
import json, os, shutil, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from playwright.sync_api import sync_playwright

PAGE = b"""<!doctype html><meta charset=utf-8><title>Page test</title>
<button id=b onclick="console.log('clic bouton')">Valider</button><input placeholder="Prenom">
<script>console.log('bonjour console'); console.error('erreur test'); fetch('/api.json?x=1').then(r=>r.json()).then(j=>console.log('api', j.ok)); fetch('/missing').catch(()=>{});</script>"""
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.startswith("/api.json"): body, ct, st = b'{"ok": true, "secret": "abc"}', "application/json", 200
        elif self.path == "/": body, ct, st = PAGE, "text/html; charset=utf-8", 200
        else: body, ct, st = b"nope", "text/plain", 404
        self.send_response(st); self.send_header("Content-Type", ct); self.end_headers(); self.wfile.write(body)
threading.Thread(target=HTTPServer(("127.0.0.1", 8767), H).serve_forever, daemon=True).start()

src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "france-student-extension")
shutil.rmtree("/tmp/fs_cdp_ext", ignore_errors=True); shutil.copytree(src, "/tmp/fs_cdp_ext")
m = json.load(open("/tmp/fs_cdp_ext/manifest.json")); m["permissions"] += ["debugger"]; m["host_permissions"] += ["http://127.0.0.1/*"]
json.dump(m, open("/tmp/fs_cdp_ext/manifest.json", "w"))
shutil.rmtree("/tmp/cdp_profile", ignore_errors=True)
with sync_playwright() as pw:
    ctx = pw.chromium.launch_persistent_context("/tmp/cdp_profile", executable_path="/usr/bin/google-chrome", headless=False,
        args=["--headless=new", "--no-sandbox", "--disable-extensions-except=/tmp/fs_cdp_ext", "--load-extension=/tmp/fs_cdp_ext"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext = sw.url.split("/")[2]
    site = ctx.new_page(); site.goto("http://127.0.0.1:8767/")
    panel = ctx.new_page(); panel.goto(f"chrome-extension://{ext}/sidepanel.html")
    out = panel.evaluate("""async () => {
      const b = await import('./lib/browser.js'); const c = await import('./lib/cdp.js');
      const tabs = await chrome.tabs.query({url: 'http://127.0.0.1:8767/*'}); const ctx = { tabId: tabs[0].id };
      const r = {};
      await c.ensure(ctx.tabId);
      await chrome.tabs.reload(ctx.tabId); await b.settle(ctx.tabId); await new Promise(x => setTimeout(x, 600));
      r.read = (await b.execute('read', {}, ctx)).slice(0, 300);
      r.layout = await b.execute('screenshot', {}, ctx);
      r.console = await b.execute('console', {}, ctx);
      r.errors = await b.execute('console', {level: 'error'}, ctx);
      r.network = await b.execute('network', {}, ctx);
      r.failed = await b.execute('network', {failedOnly: true}, ctx);
      const id = (r.network.match(/#(\\d+) GET 200 \\w+ http:\\/\\/127.0.0.1:8767\\/api.json/) || [])[1];
      r.body = id ? await b.execute('netbody', {id}, ctx) : 'NOID';
      r.eval = await b.execute('eval', {code: 'document.title + " / " + (1+2)'}, ctx);
      r.evalAsync = await b.execute('eval', {code: 'fetch("/api.json").then(r=>r.json()).then(j=>j.ok)'}, ctx);
      await b.execute('eval', {code: 'console.log("ecrit par agent")'}, ctx);
      r.after = await b.execute('console', {limit: 3}, ctx);
      try { await b.execute('eval', {code: 'throw new Error("boum")'}, ctx); r.err = 'NOERR'; } catch (e) { r.err = e.message.slice(0, 60); }
      await c.detachAll();
      return r;
    }""")
    for k, v in out.items(): print(f"--- {k}\n{v}")
    assert "bonjour console" in out["console"] and "[error] erreur test" in out["console"]
    assert "erreur test" in out["errors"] and "bonjour console" not in out["errors"]
    assert "/api.json?x=1" in out["network"] and "404" in out["failed"]
    assert '"secret": "abc"' in out["body"].replace('":"', '": "') or "abc" in out["body"]
    assert out["eval"] == "Page test / 3" and out["evalAsync"] == "true"
    assert "ecrit par agent" in out["after"] and "boum" in out["err"]
    assert "Valider" in out["layout"] and "x=" in out["layout"]
    print("CDP OK")
    ctx.close()
