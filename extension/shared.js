// Código compartilhado entre service worker, content script e popup.
(() => {
  const DEFAULTS = {
    preset: 'dock-left',   // onde o mini player fica (ver PRESETS)
    style: 'auto',         // 'auto' | 'bar' | 'window'
    barWidth: 380,        // largura da barra compacta (px)
    barHeight: 0,          // 0 = mesma altura da dock
    controls: 'all',       // 'all' | 'play' (só play/pausa) | 'none' | 'video' (só o vídeo)
    windowWidth: 480,      // largura do modo janela (px); altura segue o vídeo
    gap: 8,                // distância da dock (px)
    margin: 12,            // distância das bordas da tela (px)
    offsetY: 0,            // ajuste vertical fino (px, positivo = para baixo)
    monitor: 'auto',       // 'auto' = monitor da dock, ou nome do conector (HDMI-1...)
    showTitle: true,       // título e tempo do vídeo no player (false = só os controles)
    hideTitlebar: true,    // esconde a barra do Chrome (youtube.com, ✕) recortando a janela
    follow: true,          // reposiciona quando a dock muda de tamanho
    hoverButton: true,     // botão "mini player" ao passar o mouse sobre vídeos
    autoPip: false,        // abre sozinho ao trocar de aba (experimental)
  };

  // strip: true = fica na faixa da dock (fora da área de trabalho)
  const PRESETS = [
    { id: 'dock-left',    label: 'Colado à esquerda da dock', short: 'Esq. da dock', strip: true },
    { id: 'dock-right',   label: 'Colado à direita da dock',  short: 'Dir. da dock', strip: true },
    { id: 'strip-left',   label: 'Canto esquerdo, na faixa da dock', short: 'Canto esq.', strip: true },
    { id: 'strip-right',  label: 'Canto direito, na faixa da dock',  short: 'Canto dir.', strip: true },
    { id: 'top-left',     label: 'Canto superior esquerdo', short: 'Sup. esq.', strip: false },
    { id: 'top-right',    label: 'Canto superior direito',  short: 'Sup. dir.', strip: false },
    { id: 'bottom-left',  label: 'Acima da dock, à esquerda', short: 'Inf. esq.', strip: false },
    { id: 'bottom-right', label: 'Acima da dock, à direita',  short: 'Inf. dir.', strip: false },
    { id: 'free',         label: 'Livre (arraste com o mouse)', short: 'Livre', strip: false },
  ];

  const presetById = (id) => PRESETS.find((p) => p.id === id) || PRESETS[0];

  const resolveStyle = (s) =>
    s.style === 'auto' ? (presetById(s.preset).strip ? 'bar' : 'window') : s.style;

  // Mini desenho da tela (24x16) com a dock e o local do player destacado.
  function glyph(id) {
    const spot = {
      'dock-left': [3.2, 12, 4.4, 2.6],
      'dock-right': [16.4, 12, 4.4, 2.6],
      'strip-left': [1.4, 12, 4.4, 2.6],
      'strip-right': [18.2, 12, 4.4, 2.6],
      'top-left': [2, 2, 6, 3.6],
      'top-right': [16, 2, 6, 3.6],
      'bottom-left': [2, 7.4, 6, 3.6],
      'bottom-right': [16, 7.4, 6, 3.6],
      'free': [8.5, 4.6, 7, 4],
    }[id];
    const dash = id === 'free' ? ' stroke-dasharray="1.4 1"' : '';
    return `<svg viewBox="0 0 24 16" width="24" height="16" aria-hidden="true">
      <rect x="0.6" y="0.6" width="22.8" height="14.8" rx="2" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.2"/>
      <rect x="8.2" y="12.2" width="7.6" height="2.2" rx="1.1" fill="currentColor" fill-opacity=".45"/>
      <rect x="${spot[0]}" y="${spot[1]}" width="${spot[2]}" height="${spot[3]}" rx="0.9" fill="var(--accent, #ffb02e)"${dash}/>
    </svg>`;
  }

  globalThis.GPLAYER = { DEFAULTS, PRESETS, presetById, resolveStyle, glyph, HOST: 'com.gplayer.dock' };
})();
