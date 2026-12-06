"""Vérifie que la règle declarativeNetRequest remplace l'Origine des appels de l'extension (serveur local qui imite le 403 CORS de FS)."""
import json, os, shutil, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from playwright.sync_api import sync_playwright

seen = []
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*"); self.send_header("Access-Control-Allow-Headers", "*"); self.send_header("Access-Control-Allow-Methods", "*")
    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()
    def do_POST(self):
        o = self.headers.get("Origin", ""); seen.append(o)
        ok = o == "https://ia.francestudent.org"
        self.send_response(200 if ok else 403); self._cors(); self.end_headers()
        self.wfile.write(b"{}" if ok else b"Invalid CORS request")
srv = HTTPServer(("127.0.0.1", 8766), H); threading.Thread(target=srv.serve_forever, daemon=True).start()

src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "france-student-extension")
shutil.rmtree("/tmp/fs_dnr_ext", ignore_errors=True); shutil.copytree(src, "/tmp/fs_dnr_ext")
m = json.load(open("/tmp/fs_dnr_ext/manifest.json")); m["host_permissions"] += ["http://127.0.0.1/*"]; json.dump(m, open("/tmp/fs_dnr_ext/manifest.json", "w"))
shutil.rmtree("/tmp/dnr_profile", ignore_errors=True)
with sync_playwright() as pw:
    ctx = pw.chromium.launch_persistent_context("/tmp/dnr_profile", executable_path="/usr/bin/google-chrome", headless=False,
        args=["--headless=new", "--no-sandbox", "--disable-extensions-except=/tmp/fs_dnr_ext", "--load-extension=/tmp/fs_dnr_ext"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext = sw.url.split("/")[2]
    page = ctx.new_page(); page.goto(f"chrome-extension://{ext}/sidepanel.html")
    call = "fetch('http://127.0.0.1:8766/x',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer t'},body:'{}'}).then(r=>r.status)"
    before = page.evaluate(call)
    # même règle que ensureOriginRule(), visée sur le serveur local
    page.evaluate("""chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds:[9],addRules:[{id:9,priority:1,
      action:{type:'modifyHeaders',requestHeaders:[{header:'Origin',operation:'set',value:'https://ia.francestudent.org'}]},
      condition:{urlFilter:'||127.0.0.1:8766/',resourceTypes:['xmlhttprequest'],initiatorDomains:[chrome.runtime.id]}}]})""")
    after = page.evaluate(call)
    print("avant règle:", before, "| après règle:", after, "| origines vues:", seen)
    assert before == 403 and after == 200
    # la vraie règle de l'extension est bien enregistrée
    rules = page.evaluate("chrome.declarativeNetRequest.getDynamicRules()")
    assert any(r["id"] == 1 and "api.francestudent.org" in r["condition"]["urlFilter"] for r in rules), rules
    print("DNR OK")
    ctx.close()
