// Injecté dans l'iframe ia.francestudent.org du document hors écran uniquement (jamais dans les pages normales).
if (window.top !== window) {
  window.addEventListener("message", async (e) => {
    const m = e.data;
    if (!m?.fsBridge || e.origin === location.origin && e.source === window) return;
    const headers = { ...m.headers };
    const dev = (document.cookie.match(/(?:^|;\s*)francestudent-device-id=([^;]+)/) || [])[1];
    if (dev) headers["francestudent-device-id"] = decodeURIComponent(dev);
    let out = { status: 0, json: null };
    try {
      const r = await fetch(m.path, { credentials: "include", headers });
      let json = null; try { json = await r.json(); } catch (_) {}
      out = { status: r.status, json };
    } catch (_) {}
    chrome.runtime.sendMessage({ type: "fs-bridge-result", id: m.id, ...out });
  });
}
