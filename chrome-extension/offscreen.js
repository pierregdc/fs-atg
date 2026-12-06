// Document hors écran : relaie la demande vers l'iframe du site FS, où le script fsbridge.js fait l'appel.
const f = document.getElementById("f");
let ready = false;
const waiting = [];
f.addEventListener("load", () => { ready = true; setTimeout(() => waiting.splice(0).forEach((fn) => fn()), 300); });
chrome.runtime.onMessage.addListener((m) => {
  if (m?.type !== "fs-bridge-request") return;
  const send = () => f.contentWindow?.postMessage({ fsBridge: true, ...m }, "https://ia.francestudent.org");
  if (ready) send(); else waiting.push(send);
});
