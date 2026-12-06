// © France Student [ATG] — Service worker : panneau latéral, menu contextuel & pont MCP local ATG.
import { ensureOriginRule } from "./lib/api.js";
import { getAtgStatus, pushContextToAtg, startAtgBridge } from "./lib/atg_bridge.js";

ensureOriginRule();
startAtgBridge();

const KEEPALIVE_ALARM = "fs-atg-bridge-keepalive";
function ensureKeepalive() {
  try {
    chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
  } catch (_) { /* ignore */ }
}
ensureKeepalive();

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name === KEEPALIVE_ALARM) startAtgBridge();
});

chrome.runtime.onInstalled.addListener(() => {
  ensureKeepalive();
  startAtgBridge();
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "fs-ask-selection",
      title: "Demander à France Student : « %s »",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "fs-ask-page",
      title: "Résumer cette page avec France Student",
      contexts: ["page"],
    });
    chrome.contextMenus.create({
      id: "fs-send-atg-selection",
      title: "Envoyer la sélection à Antigravity [ATG]",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "fs-send-atg-page",
      title: "Envoyer cette page (Markdown) à Antigravity [ATG]",
      contexts: ["page"],
    });
    chrome.contextMenus.create({
      id: "fs-send-atg-debug",
      title: "Envoyer diagnostic DevTools (console + réseau) à ATG",
      contexts: ["page"],
    });
  });
});

chrome.runtime.onStartup.addListener(() => {
  ensureKeepalive();
  startAtgBridge();
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "atg-status") {
    startAtgBridge();
    sendResponse({ ok: true, ...getAtgStatus() });
    return false;
  }
  if (msg?.type === "atg-push") {
    pushContextToAtg(msg.payload || {})
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }
  return false;
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab) return;
  if (info.menuItemId === "fs-send-atg-selection") {
    await pushContextToAtg({ type: "selection", tabId: tab.id, selectionText: info.selectionText || "" }).catch(() => {});
    return;
  }
  if (info.menuItemId === "fs-send-atg-page") {
    await pushContextToAtg({ type: "page", tabId: tab.id }).catch(() => {});
    return;
  }
  if (info.menuItemId === "fs-send-atg-debug") {
    await pushContextToAtg({ type: "debug_page", tabId: tab.id }).catch(() => {});
    return;
  }

  const pending =
    info.menuItemId === "fs-ask-selection"
      ? { text: `Explique ce passage :\n\n« ${info.selectionText} »`, attachPage: false }
      : { text: "Résume cette page en points clés.", attachPage: true };
  await chrome.storage.session.set({ pendingPrompt: { ...pending, at: Date.now() } });
  try {
    await chrome.sidePanel.open({ tabId: tab.id });
  } catch (_) {
    /* le panneau est peut-être déjà ouvert */
  }
});
