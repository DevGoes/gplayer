const { DEFAULTS, PRESETS, presetById, resolveStyle } = GPLAYER;
const $ = (s) => document.querySelector(s);
const send = (msg) => chrome.runtime.sendMessage(msg).catch((e) => ({ ok: false, error: String(e?.message || e) }));

let settings = { ...DEFAULTS };
let dockFrac = { left: 0.22, width: 0.56 }; // proporção da dock no monitor (atualizada pelo host)

const SLIDERS = {
  barWidth: (v) => `${v}px`,
  barHeight: (v) => (+v ? `${v}px` : 'igual à dock'),
  windowWidth: (v) => `${v}px`,
  gap: (v) => `${v}px`,
  margin: (v) => `${v}px`,
  offsetY: (v) => `${v > 0 ? '+' : ''}${v}px`,
};

function save(patch) {
  Object.assign(settings, patch);
  chrome.storage.local.set(patch); // o service worker aplica na hora
  render();
}

// ---------- Diagrama da tela ----------
function slotRect(id) {
  const sw = 8.5, sh = 8.5, b = 2.2; // largura/altura do slot na faixa (% do diagrama)
  const L = dockFrac.left * 100, R = (dockFrac.left + dockFrac.width) * 100;
  const big = { w: 24, h: 20 };
  switch (id) {
    case 'dock-left': return { left: L - 1.2 - sw, bottom: b, width: sw, height: sh };
    case 'dock-right': return { left: R + 1.2, bottom: b, width: sw, height: sh };
    case 'strip-left': return { left: 1.2, bottom: b, width: sw, height: sh };
    case 'strip-right': return { left: 100 - 1.2 - sw, bottom: b, width: sw, height: sh };
    case 'top-left': return { left: 3, top: 9, width: big.w, height: big.h };
    case 'top-right': return { left: 100 - 3 - big.w, top: 9, width: big.w, height: big.h };
    case 'bottom-left': return { left: 3, bottom: 17, width: big.w, height: big.h };
    case 'bottom-right': return { left: 100 - 3 - big.w, bottom: 17, width: big.w, height: big.h };
    default: return { left: 38, top: 33, width: 24, height: 22 };
  }
}

function buildScreen() {
  const screen = $('#screen');
  screen.querySelectorAll('.slot').forEach((s) => s.remove());
  const pill = $('#dockPill');
  pill.style.left = `${dockFrac.left * 100}%`;
  pill.style.width = `${dockFrac.width * 100}%`;
  for (const p of PRESETS) {
    const r = slotRect(p.id);
    // não desenha cantos da faixa se ficarem por cima dos "ao lado da dock"
    if (p.id === 'strip-left' && r.left + r.width > slotRect('dock-left').left) continue;
    if (p.id === 'strip-right' && r.left < slotRect('dock-right').left + slotRect('dock-right').width) continue;
    const b = document.createElement('button');
    b.className = `slot${p.id === 'free' ? ' free' : ''}`;
    b.setAttribute('role', 'radio');
    b.dataset.preset = p.id;
    b.title = p.label;
    b.setAttribute('aria-label', p.label);
    for (const [k, v] of Object.entries(r)) b.style[k] = `${v}%`;
    b.onclick = () => save({ preset: p.id });
    b.onmouseenter = () => { $('#presetLabel').textContent = p.label; };
    b.onmouseleave = () => { $('#presetLabel').textContent = presetById(settings.preset).label; };
    screen.append(b);
  }
}

function render() {
  document.querySelectorAll('.slot').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.preset === settings.preset)));
  $('#presetLabel').textContent = presetById(settings.preset).label;
  document.querySelectorAll('#styleSeg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.style === settings.style)));
  document.querySelectorAll('#controlsSeg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.controls === settings.controls)));
  $('#controlsHint').textContent = {
    all: 'Na barra compacta do YouTube, anterior/próximo ficam no lugar do ±10 s.',
    video: 'Só o vídeo, sem título nem barra. Clique: play/pausa · botão direito: posição/fechar · teclas: espaço, ← →, J L.',
  }[settings.controls] || 'Clique no vídeo para play/pausa. Teclas: espaço, ← →, J L.';
  for (const [id, fmt] of Object.entries(SLIDERS)) {
    const input = $(`#${id}`);
    if (document.activeElement !== input) input.value = settings[id];
    document.querySelector(`output[data-for="${id}"]`).textContent = fmt(input.value);
  }
  const style = resolveStyle(settings);
  $('#barWidth').closest('label').classList.toggle('disabled', style !== 'bar' || settings.controls === 'video');
  $('#barHeight').closest('label').classList.toggle('disabled', style !== 'bar');
  $('#windowWidth').closest('label').classList.toggle('disabled', style !== 'window');
  for (const id of ['hideTitlebar', 'follow', 'hoverButton', 'autoPip']) $(`#${id}`).checked = !!settings[id];
  document.querySelectorAll('#titleSeg button').forEach((b) => b.setAttribute('aria-checked', String((b.dataset.title === '1') === !!settings.showTitle)));
  $('#titleSeg').classList.toggle('disabled', settings.controls === 'video'); // "Só vídeo" já não tem título
  $('#monitor').value = settings.monitor;
}

// ---------- Eventos ----------
document.querySelectorAll('#styleSeg button').forEach((b) => (b.onclick = () => save({ style: b.dataset.style })));
document.querySelectorAll('#controlsSeg button').forEach((b) => (b.onclick = () => save({ controls: b.dataset.controls })));

const timers = {};
for (const id of Object.keys(SLIDERS)) {
  $(`#${id}`).addEventListener('input', (e) => {
    const v = Number(e.target.value);
    document.querySelector(`output[data-for="${id}"]`).textContent = SLIDERS[id](v);
    clearTimeout(timers[id]);
    timers[id] = setTimeout(() => save({ [id]: v }), 140);
  });
}
document.querySelectorAll('#titleSeg button').forEach((b) => (b.onclick = () => save({ showTitle: b.dataset.title === '1' })));
for (const id of ['hideTitlebar', 'follow', 'hoverButton', 'autoPip']) $(`#${id}`).onchange = (e) => save({ [id]: e.target.checked });
$('#monitor').onchange = (e) => save({ monitor: e.target.value });

let pipOpen = false;
$('#openBtn').onclick = async () => {
  if (pipOpen) { // fechar: o service worker sabe em qual aba está
    const r = await send({ type: 'toggle' });
    if (r && r.ok === false) { $('#hostDetail').textContent = r.error; return; }
    return window.close();
  }
  // Abrir: manda direto do popup para a aba, ainda dentro do clique. O Chrome
  // repassa o gesto do usuário junto com a mensagem, então a aba pode abrir o
  // PiP sem pedir outro clique (se não repassar, a página mostra "Abrir").
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const r = tab && (await chrome.tabs.sendMessage(tab.id, { type: 'open' }).catch(() => null));
  if (!r) {
    $('#hostDetail').textContent = 'Esta aba não aceita o mini player: recarregue-a (F5) ou abra uma página normal.';
    return;
  }
  window.close();
};

$('#copyBtn').onclick = async () => {
  await navigator.clipboard.writeText($('#installCmd').textContent);
  $('#copyBtn').textContent = 'Copiado';
};

// ---------- Inicialização ----------
(async () => {
  settings = await chrome.storage.local.get(DEFAULTS);
  buildScreen();
  render();

  const state = await send({ type: 'pip-state' });
  pipOpen = !!state?.open;
  if (pipOpen) $('#openBtn').textContent = 'Fechar mini player';

  const info = await send({ type: 'host-info' });
  const chip = $('#hostChip');
  if (!info?.ok) {
    chip.textContent = 'sem posicionamento';
    chip.className = 'chip off';
    $('#hostHelp').hidden = false;
    return;
  }
  if (info.backend === 'shell' && info.missing?.length) {
    // Wayland: quem move a janela é a extensão do GNOME Shell do GPlayer.
    chip.textContent = 'Wayland: falta extensão';
    chip.className = 'chip off';
    $('#hostDetail').textContent = info.shellExt === 'inactive'
      ? 'A extensão do GNOME do GPlayer está instalada, mas ainda não carregou: saia da sessão e entre de novo.'
      : 'No Wayland o GPlayer precisa da sua extensão do GNOME. Rode de novo: bash ~/gplayer/host/install.sh';
  } else if (!info.backend && info.session && info.session !== 'x11') {
    chip.textContent = 'Wayland: limitado';
    chip.className = 'chip off';
    $('#hostDetail').textContent = 'Host antigo. Atualize o GPlayer e rode de novo: bash ~/gplayer/host/install.sh';
  } else if (info.missing?.length) {
    chip.textContent = 'faltam pacotes';
    chip.className = 'chip off';
    $('#hostDetail').textContent = `Instale: ${info.missing.join(', ')}`;
  } else {
    chip.textContent = 'dock conectada';
    chip.className = 'chip ok';
  }

  const sel = $('#monitor');
  for (const m of info.monitors || []) {
    const o = document.createElement('option');
    o.value = m.name;
    o.textContent = `${m.name} — ${m.w}×${m.h}${m.name === info.dockMonitor ? ' (dock)' : ''}`;
    sel.append(o);
  }
  sel.value = settings.monitor;

  const mon = (info.monitors || []).find((m) => m.name === info.dockMonitor);
  const d = info.dock?.dock;
  if (mon && d) {
    dockFrac = { left: (d.x - mon.x) / mon.w, width: d.w / mon.w };
    buildScreen();
    render();
    $('#hostDetail').textContent = `Dock ${d.detected ? 'medida' : 'estimada'}: ${d.w}×${d.h}px em ${mon.name}`;
  }
  if (info.dockConfig?.position && info.dockConfig.position !== 'BOTTOM') {
    $('#hostDetail').textContent = 'Os modos “na faixa da dock” são feitos para a dock embaixo; com ela em outro lado, usam o canto mais próximo.';
  }
})();
