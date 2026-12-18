importScripts('shared.js');
const { DEFAULTS, HOST } = GPLAYER;

// ---------- Conexão com o host nativo (posiciona a janela; no Wayland via extensão do GNOME) ----------
let port = null;
let hostTracking = false;
let seq = 0;
let lastHostError = null;
const pending = new Map();

function connect() {
  if (port) return port;
  try {
    port = chrome.runtime.connectNative(HOST);
  } catch (e) {
    lastHostError = String(e?.message || e);
    return null;
  }
  port.onMessage.addListener((msg) => {
    if (msg.event === 'gone') { // a janela do mini player sumiu (aba recarregada/fechada etc.)
      hostTracking = false;
      setOpenTab(null);
      releaseIfIdle();
      return;
    }
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    p.resolve(msg);
  });
  port.onDisconnect.addListener(() => {
    lastHostError = chrome.runtime.lastError?.message || 'host desconectado';
    const wasTracking = hostTracking;
    port = null;
    hostTracking = false;
    // O host caiu com o mini player aberto: reconecta, senão a dock volta a
    // bloquear os cliques e a janela deixa de ser acompanhada.
    if (wasTracking) setTimeout(() => ensureTracking().catch(() => {}), 1000);
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, error: lastHostError, noHost: true });
    }
    pending.clear();
  });
  return port;
}

function host(cmd, payload = {}, timeout = 6000) {
  return new Promise((resolve) => {
    const p = connect();
    if (!p) return resolve({ ok: false, error: lastHostError, noHost: true });
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({ ok: false, error: 'o host não respondeu a tempo' });
    }, timeout);
    pending.set(id, { resolve, timer });
    try {
      p.postMessage({ id, cmd, ...payload });
    } catch (e) {
      clearTimeout(timer);
      pending.delete(id);
      resolve({ ok: false, error: String(e?.message || e) });
    }
  });
}

function releaseIfIdle() {
  if (!port || hostTracking) return;
  if (pending.size) { setTimeout(releaseIfIdle, 500); return; } // espera respostas em andamento
  port.disconnect();
  port = null;
}

// ---------- Estado do mini player ----------
const getSettings = () => chrome.storage.local.get(DEFAULTS);
const getOpenTab = async () => (await chrome.storage.session.get({ pipTab: null })).pipTab;
const setOpenTab = (pipTab) => chrome.storage.session.set({ pipTab });

async function track(geom) {
  const settings = await getSettings();
  const r = await host('track', { geom, settings });
  hostTracking = !!r.ok;
  if (!r.ok) releaseIfIdle();
  return r;
}

// Garante que o host conhece a janela (o service worker pode ter reiniciado).
async function ensureTracking() {
  if (hostTracking) return true;
  const tabId = await getOpenTab();
  if (tabId == null) return false;
  const geom = await chrome.tabs.sendMessage(tabId, { type: 'get-geom' }).catch(() => null);
  if (!geom) {
    await setOpenTab(null);
    return false;
  }
  return (await track(geom)).ok;
}

async function applyNow() {
  if (!(await ensureTracking())) return { ok: true, idle: true };
  return host('place', { settings: await getSettings() });
}

let applyTimer = null;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  clearTimeout(applyTimer);
  applyTimer = setTimeout(applyNow, 120);
});

async function toggle() {
  const openTab = await getOpenTab();
  if (openTab != null) {
    const r = await chrome.tabs.sendMessage(openTab, { type: 'close' }).catch(() => null);
    if (r) return r;
    await setOpenTab(null);
  }
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return { ok: false, error: 'nenhuma aba ativa' };
  return chrome.tabs
    .sendMessage(tab.id, { type: 'open' })
    .catch(() => ({ ok: false, error: 'Recarregue a aba (a extensão foi instalada depois que ela abriu) ou abra uma página normal.' }));
}

async function handle(msg, sender) {
  switch (msg.type) {
    case 'pip-opened':
      await setOpenTab(sender.tab?.id ?? null);
      return track(msg.geom);
    case 'pip-closed':
      await setOpenTab(null);
      if (hostTracking) {
        await host('untrack');
        hostTracking = false;
      }
      releaseIfIdle();
      return { ok: true };
    case 'pip-alive': // batida do mini player: reata com o host se ele caiu ou o SW reiniciou
      return { ok: await ensureTracking() };
    case 'pip-ar': // o vídeo mudou de proporção
      if (!(await ensureTracking())) return { ok: true, idle: true };
      return host('place', { settings: await getSettings(), ar: msg.ar });
    case 'place':
      await chrome.storage.local.set({ preset: msg.preset }); // onChanged aplica
      return { ok: true };
    case 'host-info': {
      const r = await host('info', {}, 4000);
      releaseIfIdle();
      return r;
    }
    case 'pip-state':
      return { open: (await getOpenTab()) != null };
    case 'toggle':
      return toggle();
    case 'focus-tab':
      if (sender.tab) {
        await chrome.tabs.update(sender.tab.id, { active: true });
        await chrome.windows.update(sender.tab.windowId, { focused: true });
      }
      return { ok: true };
    default:
      return { ok: false, error: 'mensagem desconhecida' };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handle(msg, sender).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
  return true;
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  if ((await getOpenTab()) === tabId) handle({ type: 'pip-closed' }, {});
});
