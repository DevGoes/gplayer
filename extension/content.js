(() => {
  if (window.top !== window || window.__gplayerLoaded) return;
  window.__gplayerLoaded = true;

  const { DEFAULTS, PRESETS, resolveStyle, glyph } = GPLAYER;
  const STRIP_IDS = new Set(PRESETS.filter((p) => p.strip).map((p) => p.id));
  const hasDocPip = 'documentPictureInPicture' in window;

  const ICON = {
    play: '<svg width="16" height="16" viewBox="0 0 16 16"><path fill="currentColor" d="M4.5 2.6v10.8a.6.6 0 0 0 .9.5l8.6-5.4a.6.6 0 0 0 0-1L5.4 2.1a.6.6 0 0 0-.9.5z"/></svg>',
    pause: '<svg width="16" height="16" viewBox="0 0 16 16"><rect x="3.5" y="2.5" width="3.2" height="11" rx=".8" fill="currentColor"/><rect x="9.3" y="2.5" width="3.2" height="11" rx=".8" fill="currentColor"/></svg>',
    back: '<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9a6.5 6.5 0 1 1 1.6 5"/><path d="M4 4.5V9h4.5"/><text x="10.4" y="13.2" font-size="6.4" font-family="system-ui" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle">10</text></svg>',
    fwd: '<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16 9a6.5 6.5 0 1 0-1.6 5"/><path d="M16 4.5V9h-4.5"/><text x="9.6" y="13.2" font-size="6.4" font-family="system-ui" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle">10</text></svg>',
    prev: '<svg width="16" height="16" viewBox="0 0 16 16"><rect x="2.5" y="3" width="1.8" height="10" rx=".9" fill="currentColor"/><path fill="currentColor" d="M13.5 3.6v8.8a.6.6 0 0 1-.9.5L6 8.5a.6.6 0 0 1 0-1l6.6-4.4a.6.6 0 0 1 .9.5z"/></svg>',
    next: '<svg width="16" height="16" viewBox="0 0 16 16"><rect x="11.7" y="3" width="1.8" height="10" rx=".9" fill="currentColor"/><path fill="currentColor" d="M2.5 3.6v8.8a.6.6 0 0 0 .9.5L10 8.5a.6.6 0 0 0 0-1L3.4 3.1a.6.6 0 0 0-.9.5z"/></svg>',
    vol: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6h2.3L8.5 3v10L4.8 10H2.5z" fill="currentColor"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.6a6 6 0 0 1 0 8.8"/></svg>',
    muted: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6h2.3L8.5 3v10L4.8 10H2.5z" fill="currentColor"/><path d="M11 6l3.5 4M14.5 6L11 10"/></svg>',
    layout: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1.5" y="2.5" width="13" height="10" rx="1.6"/><rect x="3.4" y="9.6" width="4.4" height="1.6" rx=".6" fill="currentColor" stroke="none"/><path d="M6 14.5h4" stroke-linecap="round"/></svg>',
    close: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
    tab: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2.5h4.5V7"/><path d="M13.5 2.5L8 8"/><path d="M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3"/></svg>',
    pip: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1.5" y="2.5" width="13" height="11" rx="1.6"/><rect x="7.5" y="8" width="5.5" height="4" rx=".8" fill="currentColor" stroke="none"/></svg>',
  };

  let settings = { ...DEFAULTS };
  let state = null; // mini player aberto

  chrome.storage.local.get(DEFAULTS).then((s) => {
    settings = s;
    setupAutoPip();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const k in changes) settings[k] = changes[k].newValue;
    setupAutoPip();
    if (state) { state.markPreset(); state.applyControls(); }
  });

  // Depois de recarregar a extensão, scripts antigos nas abas perdem a conexão.
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  const STALE = 'A extensão foi atualizada: recarregue esta aba (F5).';
  async function send(msg) {
    if (!alive()) return { ok: false, error: STALE, stale: true };
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch (e) {
      return { ok: false, error: alive() ? String(e?.message || e) : STALE, stale: !alive() };
    }
  }

  // ---------- Encontrar o vídeo ----------
  function visibleArea(v) {
    const r = v.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    return w * h;
  }
  function findVideo() {
    const vids = [...document.querySelectorAll('video')].filter((v) => v.readyState > 0 || v.currentSrc);
    if (!vids.length) return null;
    const score = (v) => (!v.paused && !v.ended ? 1e9 : 0) + visibleArea(v) + (v.duration > 0 ? 1 : 0);
    return vids.sort((a, b) => score(b) - score(a))[0];
  }

  // ---------- Elementos na página (botão sobre vídeo, avisos) ----------
  let shadow = null;
  function pageUI() {
    if (shadow) return shadow;
    const hostEl = document.createElement('gplayer-ui');
    shadow = hostEl.attachShadow({ mode: 'closed' });
    const st = document.createElement('style');
    st.textContent = GPLAYER_PAGE_CSS;
    shadow.append(st);
    document.documentElement.append(hostEl);
    return shadow;
  }

  function toastPage(text) {
    const ui = pageUI();
    ui.querySelector('.pill')?.remove();
    const pill = document.createElement('div');
    pill.className = 'pill';
    pill.textContent = text;
    ui.append(pill);
    setTimeout(() => pill.remove(), 3200);
  }

  // Quando o Chrome exige um clique na página para abrir o PiP.
  function askToOpen(video) {
    const ui = pageUI();
    ui.querySelector('.pill')?.remove();
    const pill = document.createElement('div');
    pill.className = 'pill';
    pill.innerHTML = '<span>Mini player pronto</span><button class="go">Abrir</button><button class="ghost" aria-label="Fechar">✕</button>';
    pill.querySelector('.go').onclick = () => { pill.remove(); openPip(video); };
    pill.querySelector('.ghost').onclick = () => pill.remove();
    ui.append(pill);
    setTimeout(() => pill.remove(), 8000);
  }

  // Botão "Mini player" que aparece ao passar o mouse sobre um vídeo.
  let hoverBtn = null, hoverVideo = null, hideTimer = null, rafPending = false, lastPt = null;
  function ensureHoverBtn() {
    if (hoverBtn) return hoverBtn;
    hoverBtn = document.createElement('button');
    hoverBtn.className = 'btn';
    hoverBtn.innerHTML = `${ICON.pip}<span>Mini player</span>`;
    for (const ev of ['pointerdown', 'mousedown', 'mouseup', 'dblclick']) hoverBtn.addEventListener(ev, (e) => e.stopPropagation());
    hoverBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      hoverBtn.classList.remove('show');
      openPip(hoverVideo);
    });
    pageUI().append(hoverBtn);
    return hoverBtn;
  }
  function onPointerMove(e) {
    lastPt = [e.clientX, e.clientY];
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      if (!settings.hoverButton || state || !hasDocPip || document.fullscreenElement) return hideHover();
      const [x, y] = lastPt;
      const v = [...document.querySelectorAll('video')].find((el) => {
        const r = el.getBoundingClientRect();
        return r.width >= 240 && r.height >= 135 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      });
      if (!v) return hideHover(400);
      clearTimeout(hideTimer);
      hoverVideo = v;
      const r = v.getBoundingClientRect();
      const b = ensureHoverBtn();
      b.style.top = `${Math.max(8, r.top + 12)}px`;
      b.style.left = `${Math.min(innerWidth - 130, r.right - 130)}px`;
      b.classList.add('show');
    });
  }
  function hideHover(delay = 0) {
    if (!hoverBtn) return;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => hoverBtn.classList.remove('show'), delay);
  }
  document.addEventListener('pointermove', onPointerMove, { passive: true, capture: true });

  // Atalho Alt+P tratado na própria página: a tecla conta como gesto do
  // usuário, então o Chrome deixa abrir o PiP sem pedir clique.
  window.addEventListener('keydown', (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyP') {
      e.preventDefault();
      e.stopPropagation();
      if (state) closePip(); else openPip();
    }
  }, true);

  // PiP automático ao trocar de aba (Chrome decide quando permitir).
  let autoPipSet = false;
  function setupAutoPip() {
    if (!('mediaSession' in navigator)) return;
    try {
      if (settings.autoPip) {
        navigator.mediaSession.setActionHandler('enterpictureinpicture', () => openPip());
        autoPipSet = true;
      } else if (autoPipSet) {
        navigator.mediaSession.setActionHandler('enterpictureinpicture', null);
        autoPipSet = false;
      }
    } catch { /* ação não suportada nesta versão */ }
  }

  // ---------- Mini player ----------
  function mediaInfo() {
    const md = navigator.mediaSession?.metadata;
    let title = md?.title || document.title || location.hostname;
    title = title.replace(/^\(\d+\)\s*/, '').replace(/\s+[-–|]\s+YouTube( Music)?$/, '');
    const sub = md?.artist || location.hostname.replace(/^www\./, '');
    return { title, sub };
  }

  const fmt = (t) => {
    if (!isFinite(t) || t < 0) return '0:00';
    t = Math.floor(t);
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  };

  // Botões de faixa anterior/próxima de players conhecidos (YouTube e YouTube Music).
  // Seletores específicos para nunca clicar em "próximo" de carrosséis etc.
  const TRACK_BUTTONS = {
    next: ['.ytp-next-button', 'ytmusic-player-bar .next-button'],
    prev: ['.ytp-prev-button', 'ytmusic-player-bar .previous-button'],
  };
  const usable = (el) =>
    el && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && getComputedStyle(el).display !== 'none';
  const siteButton = (which) => {
    for (const sel of TRACK_BUTTONS[which]) {
      const el = document.querySelector(sel);
      if (usable(el)) return el;
    }
    return null;
  };

  let opening = false;
  async function openPip(video) {
    if (!hasDocPip) return toastPage('Este Chrome não suporta Document Picture-in-Picture.');
    if (state) return closePip();
    if (opening) return;
    if (!alive()) return toastPage(STALE);
    video = video && video.isConnected ? video : findVideo();
    if (!video) return toastPage('Nenhum vídeo encontrado nesta página.');

    const ar = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
    const style = resolveStyle(settings);
    const barH = settings.barHeight || 64;
    const size = style === 'bar'
      ? { width: settings.controls === 'video' ? Math.round(barH * ar) : settings.barWidth, height: barH }
      : { width: settings.windowWidth, height: Math.round(settings.windowWidth / ar) };

    let win;
    opening = true;
    try {
      win = await documentPictureInPicture.requestWindow(size);
    } catch (e) {
      if (e?.name === 'NotAllowedError') return askToOpen(video);
      return toastPage(`Não foi possível abrir: ${e?.message || e}`);
    } finally {
      opening = false;
    }
    mount(win, video, ar);
  }

  function closePip() {
    state?.win.close();
  }

  function mount(win, video, ar) {
    const doc = win.document;
    doc.title = 'GPlayer';
    const st = doc.createElement('style');
    st.textContent = GPLAYER_PIP_CSS;
    doc.head.append(st);

    const wasPlaying = !video.paused;
    const marker = document.createComment('gplayer');
    const home = video.parentNode;
    video.before(marker);

    const root = doc.createElement('div');
    root.className = 'gp';
    root.innerHTML = `
      <div class="gp-media"></div>
      <div class="gp-bar">
        <div class="gp-info"><div class="gp-title"><span></span></div><div class="gp-sub"><span class="gp-site"></span><span class="gp-time"></span></div></div>
        <div class="gp-controls">
          <button class="gp-btn gp-prev" title="Anterior" aria-label="Anterior">${ICON.prev}</button>
          <button class="gp-btn gp-skip gp-back" title="Voltar 10s (←)" aria-label="Voltar 10 segundos">${ICON.back}</button>
          <button class="gp-btn gp-play" title="Play/Pausa (espaço)" aria-label="Play ou pausa"></button>
          <button class="gp-btn gp-skip gp-fwd" title="Avançar 10s (→)" aria-label="Avançar 10 segundos">${ICON.fwd}</button>
          <button class="gp-btn gp-next" title="Próximo" aria-label="Próximo">${ICON.next}</button>
        </div>
        <div class="gp-actions">
          <button class="gp-btn gp-mute" title="Mudo (M)" aria-label="Mudo"></button>
          <button class="gp-btn gp-layout" title="Posição na tela" aria-label="Posição na tela">${ICON.layout}</button>
          <button class="gp-btn gp-tab" title="Voltar para a aba" aria-label="Voltar para a aba">${ICON.tab}</button>
          <button class="gp-btn gp-close" title="Fechar (Alt+P)" aria-label="Fechar">${ICON.close}</button>
        </div>
      </div>
      <div class="gp-progress" role="slider" aria-label="Progresso"><div class="gp-buffer"></div><div class="gp-fill"></div></div>
      <div class="gp-posmenu" hidden>
        <button class="gp-btn gp-posclose" title="Voltar" aria-label="Voltar">${ICON.close}</button>
        <button class="gp-pos gp-postab" title="Voltar para a aba e fechar">${ICON.tab}<small>Ir à aba</small></button>
        <button class="gp-pos gp-posquit" title="Fechar o mini player (Alt+P)">${ICON.close}<small>Fechar</small></button>
        ${PRESETS.map((p) => `<button class="gp-pos" data-preset="${p.id}" title="${p.label}">${glyph(p.id)}<small>${p.short}</small></button>`).join('')}
      </div>
      <div class="gp-flash"></div>
      <div class="gp-toast"></div>`;
    doc.body.append(root);
    root.querySelector('.gp-media').append(video); // move o <video> real para o mini player

    const $ = (s) => root.querySelector(s);
    const playBtn = $('.gp-play'), muteBtn = $('.gp-mute'), titleEl = $('.gp-title'), titleSpan = $('.gp-title span');
    const fill = $('.gp-fill'), buffer = $('.gp-buffer'), progress = $('.gp-progress'), menu = $('.gp-posmenu');

    // --- atualização da interface ---
    const sync = () => {
      const paused = video.paused;
      playBtn.innerHTML = paused ? ICON.play : ICON.pause;
      root.classList.toggle('paused', paused);
      muteBtn.innerHTML = video.muted || video.volume === 0 ? ICON.muted : ICON.vol;
      const live = !isFinite(video.duration);
      root.classList.toggle('live', live);
      $('.gp-time').textContent = live ? ' · ao vivo' : ` · ${fmt(video.currentTime)} / ${fmt(video.duration)}`;
      const pct = live || !video.duration ? 0 : (video.currentTime / video.duration) * 100;
      fill.style.width = `${pct}%`;
      try {
        const b = video.buffered;
        buffer.style.width = b.length && video.duration ? `${(b.end(b.length - 1) / video.duration) * 100}%` : '0';
      } catch { /* ignora */ }
      const hasPrev = !!siteButton('prev'), hasNext = !!siteButton('next');
      $('.gp-prev').hidden = !hasPrev;
      $('.gp-next').hidden = !hasNext;
      root.classList.toggle('tracks', hasPrev || hasNext);
    };
    let lastTitle = '';
    const syncInfo = () => {
      const { title, sub } = mediaInfo();
      $('.gp-site').textContent = sub;
      if (title === lastTitle) return;
      lastTitle = title;
      titleSpan.textContent = title;
      marquee();
    };
    const marquee = () => {
      titleEl.classList.remove('scroll');
      const over = titleSpan.scrollWidth - titleEl.clientWidth;
      if (over > 4) {
        titleEl.style.setProperty('--gp-shift', `${-(over + 14)}px`);
        titleEl.style.setProperty('--gp-dur', `${Math.max(4, over / 22)}s`);
        titleEl.classList.add('scroll');
      }
    };

    const events = ['play', 'pause', 'timeupdate', 'durationchange', 'loadedmetadata', 'volumechange', 'progress', 'emptied'];
    events.forEach((ev) => video.addEventListener(ev, sync));
    const infoTimer = setInterval(() => {
      if (!alive()) return onStale();
      syncInfo();
      sync();
    }, 1000);
    // Batida a cada 15 s: mantém o service worker vivo e faz ele reatar com o host
    // se algo caiu (sem o host, a dock volta a engolir os cliques do player).
    const beat = setInterval(() => { if (alive()) send({ type: 'pip-alive' }); }, 15000);
    // A extensão foi recarregada com o player aberto: este script ficou órfão e não
    // consegue mais falar com o host. Na faixa da dock os botões param de receber
    // cliques, então fecha o player (o vídeo volta para a página) e avisa.
    let staleHandled = false;
    const onStale = () => {
      if (staleHandled) return;
      staleHandled = true;
      clearInterval(beat);
      if (STRIP_IDS.has(settings.preset)) {
        win.close();
        toastPage(STALE);
      } else {
        toast(STALE, 8000);
      }
    };
    win.addEventListener('resize', marquee);

    // --- controles ---
    const toggle = () => (video.paused ? video.play().catch(() => {}) : video.pause());
    const seek = (d) => { video.currentTime = Math.max(0, Math.min((video.duration || Infinity) - 0.1, video.currentTime + d)); };
    playBtn.onclick = toggle;
    $('.gp-back').onclick = () => seek(-10);
    $('.gp-fwd').onclick = () => seek(10);
    $('.gp-prev').onclick = () => siteButton('prev')?.click();
    $('.gp-next').onclick = () => siteButton('next')?.click();
    muteBtn.onclick = () => { video.muted = !video.muted; };
    const backToTab = async () => { await send({ type: 'focus-tab' }); win.close(); };
    $('.gp-tab').onclick = backToTab;
    $('.gp-postab').onclick = backToTab;
    $('.gp-close').onclick = () => win.close();
    $('.gp-posquit').onclick = () => win.close();
    // Botão direito abre o menu de posições (único acesso a ele no modo "Só vídeo").
    root.addEventListener('contextmenu', (e) => { e.preventDefault(); markPreset(); menu.hidden = !menu.hidden; });
    // No modo "Só vídeo" não há botão de play: mostra um ícone rápido ao pausar/retomar.
    const flash = $('.gp-flash');
    let flashTimer;
    const flashState = () => {
      if (settings.controls !== 'video') return;
      flash.innerHTML = video.paused ? ICON.pause : ICON.play;
      flash.classList.add('show');
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => flash.classList.remove('show'), 600);
    };
    video.addEventListener('play', flashState);
    video.addEventListener('pause', flashState);
    // O site trocou de vídeo com outra proporção (ex.: Shorts 9:16): ajusta a janela.
    const onResize = () => {
      if (!video.videoWidth || !video.videoHeight) return;
      const nar = video.videoWidth / video.videoHeight;
      if (Math.abs(nar - ar) / ar < 0.02) return;
      ar = nar;
      send({ type: 'pip-ar', ar });
    };
    video.addEventListener('resize', onResize);
    $('.gp-media').addEventListener('click', toggle);

    const seekTo = (e) => {
      const r = progress.getBoundingClientRect();
      if (video.duration) video.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * video.duration;
    };
    progress.addEventListener('pointerdown', (e) => {
      progress.setPointerCapture(e.pointerId);
      progress.classList.add('drag');
      seekTo(e);
      const move = (ev) => seekTo(ev);
      const up = () => {
        progress.classList.remove('drag');
        progress.removeEventListener('pointermove', move);
        progress.removeEventListener('pointerup', up);
        progress.removeEventListener('pointercancel', up);
      };
      progress.addEventListener('pointermove', move);
      progress.addEventListener('pointerup', up);
      progress.addEventListener('pointercancel', up);
    });

    doc.addEventListener('keydown', (e) => {
      if (e.altKey && e.code === 'KeyP') return win.close();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === ' ' || k === 'k') { e.preventDefault(); toggle(); }
      else if (k === 'ArrowLeft' || k === 'j') { e.preventDefault(); seek(k === 'j' ? -10 : -5); }
      else if (k === 'ArrowRight' || k === 'l') { e.preventDefault(); seek(k === 'l' ? 10 : 5); }
      else if (k === 'm') video.muted = !video.muted;
      else if (k === 'Escape') menu.hidden = true;
    });

    // --- menu de posições ---
    const applyControls = () => {
      root.classList.toggle('ctl-play', settings.controls === 'play');
      root.classList.toggle('ctl-none', settings.controls === 'none');
      root.classList.toggle('ctl-video', settings.controls === 'video');
      root.classList.toggle('no-title', !settings.showTitle);
      marquee();
    };
    const markPreset = () => menu.querySelectorAll('.gp-pos').forEach((b) => b.classList.toggle('active', b.dataset.preset === settings.preset));
    $('.gp-layout').onclick = () => { markPreset(); menu.hidden = false; };
    $('.gp-posclose').onclick = () => { menu.hidden = true; };
    menu.querySelectorAll('.gp-pos[data-preset]').forEach((b) => {
      b.onclick = async () => {
        menu.hidden = true;
        await send({ type: 'place', preset: b.dataset.preset });
      };
    });

    let toastTimer;
    const toast = (text, ms = 3500) => {
      const t = $('.gp-toast');
      t.textContent = text;
      t.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => t.classList.remove('show'), ms);
    };

    const geom = () => ({
      x: win.screenX, y: win.screenY, ow: win.outerWidth, oh: win.outerHeight,
      iw: win.innerWidth, ih: win.innerHeight, dpr: win.devicePixelRatio || 1, ar, title: document.title,
    });

    state = { win, video, markPreset, applyControls, geom };
    applyControls();
    hideHover();
    syncInfo();
    sync();
    if (wasPlaying && video.paused) video.play().catch(() => {});

    // Avisa o service worker para posicionar a janela.
    setTimeout(async () => {
      const r = await send({ type: 'pip-opened', geom: geom() });
      if (!r?.ok && settings.preset !== 'free') {
        toast(r?.noHost ? 'Posicionamento indisponível: instale o host (abra o popup da extensão).' : `Não consegui posicionar: ${r?.error || 'erro'}`, 5000);
      }
    }, 150);

    // --- fechar: devolve o vídeo para a página ---
    win.addEventListener('pagehide', () => {
      const playing = !video.paused;
      events.forEach((ev) => video.removeEventListener(ev, sync));
      video.removeEventListener('play', flashState);
      video.removeEventListener('pause', flashState);
      video.removeEventListener('resize', onResize);
      clearInterval(infoTimer);
      clearInterval(beat);
      // O site pode ter refeito o player enquanto o vídeo estava fora (ex.: YouTube):
      // volta para o marcador, ou para o container original, ou para o player atual.
      const slot = document.querySelector('#movie_player .html5-video-container');
      if (marker.isConnected) marker.replaceWith(video);
      else if (home?.isConnected) home.prepend(video);
      else if (slot) slot.prepend(video);
      marker.remove();
      if (playing && video.paused) video.play().catch(() => {});
      state = null;
      send({ type: 'pip-closed' });
    }, { once: true });
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'open') {
      if (state) closePip(); else openPip();
      sendResponse({ ok: true });
    } else if (msg.type === 'close') {
      closePip();
      sendResponse({ ok: true });
    } else if (msg.type === 'get-geom') {
      sendResponse(state ? state.geom() : null);
    }
  });
})();
