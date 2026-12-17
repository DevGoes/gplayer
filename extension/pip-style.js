// CSS da janela do mini player e dos elementos que aparecem na página.
globalThis.GPLAYER_PIP_CSS = `
:root {
  --bg: #121214; --surface: #1d1d21; --line: rgba(255,255,255,.09);
  --text: #f2f2f3; --muted: #9b9ba3; --accent: #ffb02e;
  color-scheme: dark;
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: var(--bg); color: var(--text); overflow: hidden;
  font: 13px/1.25 Ubuntu, "Inter", system-ui, sans-serif; -webkit-font-smoothing: antialiased; user-select: none; }
button { all: unset; box-sizing: border-box; cursor: pointer; }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
svg { display: block; }
[hidden] { display: none !important; }

/* ---------- Barra compacta (padrão quando a janela é baixa) ---------- */
.gp { position: relative; height: 100%; display: flex; align-items: center; gap: 10px; padding: 6px 10px 7px 6px; }
.gp-media { position: relative; height: 100%; aspect-ratio: 16 / 9; flex: none; border-radius: 7px; overflow: hidden; background: #000; }
.gp-media video {
  position: absolute !important; inset: 0 !important; left: 0 !important; top: 0 !important;
  width: 100% !important; height: 100% !important; max-width: none !important; max-height: none !important;
  margin: 0 !important; transform: none !important; object-fit: cover !important; background: #000;
}
.gp-bar { flex: 1; min-width: 0; height: 100%; display: flex; align-items: center; gap: 8px; }
.gp-info { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 3px; }
.gp-title { overflow: hidden; white-space: nowrap; font-weight: 600; letter-spacing: .1px; }
.gp-title span { display: inline-block; padding-right: 2px; }
.gp-title.scroll { mask-image: linear-gradient(90deg, transparent 0, #000 6px, #000 calc(100% - 14px), transparent); }
.gp-title.scroll span { animation: gp-marquee var(--gp-dur, 8s) ease-in-out infinite alternate; }
@keyframes gp-marquee { 0%, 18% { transform: translateX(0); } 82%, 100% { transform: translateX(var(--gp-shift, 0)); } }
.gp-sub { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.gp-controls, .gp-actions { display: flex; align-items: center; gap: 1px; flex: none; }
.gp-btn { width: 28px; height: 28px; display: grid; place-items: center; border-radius: 50%; color: #cfcfd5; transition: background .15s, color .15s, transform .15s; }
.gp-btn:hover { background: rgba(255,255,255,.09); color: #fff; }
.gp-btn:active { transform: scale(.92); }
.gp-play { width: 34px; height: 34px; margin: 0 3px; background: var(--text); color: var(--bg); }
.gp-play:hover { background: #fff; color: var(--bg); transform: scale(1.06); }
.gp-btn.on { color: var(--accent); }
.gp-mute, .gp-tab { display: none; }
/* barra: fechar/posição empilhados para sobrar espaço ao título */
.gp-actions { flex-direction: column; gap: 2px; }
.gp-actions .gp-btn { width: 22px; height: 22px; }
.gp.tracks .gp-skip { display: none; }

.gp-progress { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: var(--line); cursor: pointer; transition: height .12s; }
.gp-progress::before { content: ""; position: absolute; inset: -6px 0 0; }
.gp-progress:hover, .gp-progress.drag { height: 5px; }
.gp-buffer, .gp-fill { position: absolute; left: 0; top: 0; bottom: 0; width: 0; }
.gp-buffer { background: rgba(255,255,255,.14); }
.gp-fill { background: var(--accent); }
.gp.live .gp-progress { display: none; }
/* Opção "Controles": só play/pausa, ou nenhum (clique no vídeo e teclas continuam valendo) */
.gp.ctl-play .gp-prev, .gp.ctl-play .gp-next, .gp.ctl-play .gp-skip { display: none !important; }
.gp.ctl-none .gp-controls { display: none !important; }
/* Sem título: só vídeo + controles, centralizados no espaço que sobra */
.gp.no-title .gp-info { display: none !important; }
.gp.no-title .gp-controls { margin: 0 auto; }
.gp.no-title.ctl-none .gp-bar { justify-content: flex-end; }
@media (min-width: 331px) { .gp.no-title.tracks .gp-skip { display: grid; } }
/* "Só vídeo": nenhuma interface, o vídeo ocupa a janela toda (menu de posições: botão direito) */
.gp.ctl-video { display: block; padding: 0; cursor: pointer; }
.gp.ctl-video .gp-bar, .gp.ctl-video .gp-progress { display: none !important; }
.gp.ctl-video .gp-media { position: absolute; inset: 0; height: auto; aspect-ratio: auto; border-radius: 0; }
.gp.ctl-video .gp-media video { object-fit: contain !important; }
.gp-flash { position: absolute; left: 50%; top: 50%; z-index: 4; width: 34px; height: 34px; margin: -17px 0 0 -17px; display: grid; place-items: center;
  border-radius: 50%; background: rgba(0,0,0,.6); color: #fff; pointer-events: none; opacity: 0; transform: scale(.8); transition: opacity .25s, transform .25s; }
.gp-flash.show { opacity: 1; transform: none; }

/* Larguras pequenas: esconde o que sobra */
@media (max-width: 330px) { .gp-skip { display: none; } }
@media (max-width: 300px) { .gp-info { display: none; } .gp-bar { justify-content: flex-end; } }

/* ---------- Modo janela (quando a janela é alta) ---------- */
@media (min-height: 150px) {
  .gp { display: block; padding: 0; }
  .gp-media { position: absolute; inset: 0; height: auto; aspect-ratio: auto; border-radius: 0; }
  .gp-media video { object-fit: contain !important; }
  .gp-bar { position: absolute; left: 0; right: 0; bottom: 0; height: auto; padding: 28px 10px 8px 12px;
    background: linear-gradient(transparent, rgba(0,0,0,.82)); opacity: 0; transition: opacity .2s; }
  .gp:hover .gp-bar, .gp.paused .gp-bar, .gp:focus-within .gp-bar { opacity: 1; }
  .gp-sub { color: #c4c4ca; }
  .gp-mute, .gp-tab { display: grid; }
  .gp-actions { flex-direction: row; gap: 1px; }
  .gp-actions .gp-btn { width: 28px; height: 28px; }
  .gp.tracks .gp-skip { display: grid; }
  .gp-progress { left: 12px; right: 12px; bottom: 50px; border-radius: 3px; overflow: visible; opacity: 0; transition: opacity .2s, height .12s; }
  .gp-buffer, .gp-fill { border-radius: 3px; }
  .gp:hover .gp-progress, .gp.paused .gp-progress { opacity: 1; }
}

/* ---------- Menu de posições ---------- */
.gp-posmenu { position: absolute; inset: 0; z-index: 5; display: flex; align-items: center; gap: 4px; padding: 6px 8px;
  background: var(--bg); overflow-x: auto; scrollbar-width: none; }
.gp-pos { flex: none; display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 5px 6px; border-radius: 7px; color: #cfcfd5; }
.gp-pos:hover { background: rgba(255,255,255,.08); color: #fff; }
.gp-pos.active { background: rgba(255,176,46,.14); color: #fff; box-shadow: inset 0 0 0 1px rgba(255,176,46,.6); }
.gp-pos small { font-size: 9.5px; color: var(--muted); white-space: nowrap; }
@media (max-height: 70px) { .gp-pos small { display: none; } }
@media (min-height: 150px) {
  .gp-posmenu { inset: auto 0 0 0; flex-wrap: wrap; justify-content: center; padding: 10px; background: rgba(18,18,20,.96); border-top: 1px solid var(--line); }
}

/* ---------- Aviso ---------- */
.gp-toast { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 9; max-width: calc(100% - 16px);
  padding: 6px 10px; border-radius: 8px; background: #2a2a2f; color: var(--text); font-size: 11.5px; text-align: center;
  box-shadow: 0 4px 18px rgba(0,0,0,.5); pointer-events: none; opacity: 0; transition: opacity .2s; }
.gp-toast.show { opacity: 1; }
`;

globalThis.GPLAYER_PAGE_CSS = `
:host { all: initial; }
.btn { position: fixed; z-index: 2147483647; display: flex; align-items: center; gap: 6px; padding: 6px 10px 6px 8px;
  border: 0; border-radius: 999px; background: rgba(18,18,20,.88); color: #f2f2f3; cursor: pointer;
  font: 600 12px/1 Ubuntu, system-ui, sans-serif; box-shadow: 0 2px 12px rgba(0,0,0,.45);
  opacity: 0; transform: translateY(-4px); transition: opacity .15s, transform .15s; pointer-events: none; }
.btn.show { opacity: 1; transform: none; pointer-events: auto; }
.btn:hover { background: #ffb02e; color: #121214; }
.btn svg { display: block; }
.pill { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 2147483647; display: flex; align-items: center; gap: 10px;
  padding: 8px 8px 8px 14px; border-radius: 999px; background: #1d1d21; color: #f2f2f3; font: 13px/1.2 Ubuntu, system-ui, sans-serif;
  box-shadow: 0 6px 24px rgba(0,0,0,.5); }
.pill button { border: 0; border-radius: 999px; padding: 7px 12px; background: #ffb02e; color: #121214; font: 600 12.5px/1 Ubuntu, system-ui, sans-serif; cursor: pointer; }
.pill button.ghost { background: transparent; color: #9b9ba3; padding: 7px 8px; }
`;
