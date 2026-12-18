# GPlayer — mini player PiP encaixado na dock

Extensão do Chrome que abre qualquer vídeo num mini player (Document Picture-in-Picture)
e o posiciona **ao lado da dock do Ubuntu**.

Página do projeto: https://gplayer.lucasgoes.com/

![Requisitos](https://img.shields.io/badge/Ubuntu-GNOME%20Xorg%20%7C%20Wayland-5e2750) ![Navegador](https://img.shields.io/badge/Chrome-116%2B-ffb02e)

```
extension/        a extensão (carregar no Chrome)
host/             host nativo em Python que move a janela
gnome-extension/  extensão do GNOME Shell usada pelo host no Wayland
docs/             página do projeto (GitHub Pages)
```

## Instalação

1. Baixe o [gplayer.zip](https://github.com/devgoes/gplayer/releases/latest/download/gplayer.zip)
   e extraia na pasta pessoal (fica em `~/gplayer`), ou clone:
   ```bash
   git clone https://github.com/devgoes/gplayer.git ~/gplayer
   ```
2. No Chrome, abra `chrome://extensions`, ative **Modo do desenvolvedor**, clique em
   **Carregar sem compactação** e escolha `~/gplayer/extension`.
   O ID fica `pdoilnjgpnchplofpkfpjpefmponmimo` (fixo pela chave pública no manifest).
3. Ative o encaixe ao lado da dock (registra o host nativo no Chrome/Chromium/Brave):
   ```bash
   bash ~/gplayer/host/install.sh
   ```
   - **Wayland** (padrão do Ubuntu; a partir do 25.10 não existe mais a sessão Xorg): o script
     também instala e habilita a extensão do GNOME `gplayer@lucasgoes.com`. Na primeira vez,
     **saia da sessão e entre de novo** para o GNOME carregá-la.
   - **Xorg**: se faltar dependência,
     ```bash
     sudo apt install xdotool x11-utils x11-xserver-utils python3-gi gir1.2-gtk-3.0
     ```
4. Recarregue as abas que já estavam abertas. O selo no popup deve mostrar **dock conectada**.

## Uso

- Passe o mouse sobre um vídeo → botão **Mini player**; ou aperte **Alt+P** na página.
- No mini player: play/pausa, ±10 s, anterior/próximo (YouTube), barra de progresso,
  e o botão de **posição** para trocar o encaixe sem sair dele.
- Teclas no mini player: espaço/K, ←/→ (5 s), J/L (10 s), M (mudo), Alt+P (fechar).
- Em **Controles no player** (popup) dá para mostrar todos, só o play/pausa ou nenhum;
  sem botões, clicar no vídeo e as teclas continuam funcionando.
- **Título no player** (popup): "Sem título" esconde o título e o tempo; o player fica só com o
  vídeo e os controles, e na barra ao lado da dock a janela encolhe para o tamanho deles.
- **Só vídeo** esconde toda a interface (título, botões e barra de progresso). Ao lado da dock,
  a janela fica na proporção do vídeo, na altura da dock. Botão direito no vídeo abre o menu
  de posições, com "Ir à aba" e "Fechar".
- O popup da extensão tem o mapa da tela para escolher a posição, o estilo (barra ou janela),
  larguras, distância da dock, ajuste vertical e monitor.

### Posições

| Posição | Onde fica |
| --- | --- |
| Colado à esquerda/direita da dock | na faixa da dock, encostado nela |
| Canto esquerdo/direito da faixa | na faixa da dock, na borda da tela |
| Cantos superiores / acima da dock | dentro da área normal de janelas |
| Livre | você arrasta; nada é forçado |

Com **Acompanhar a dock** ligado, o host mede a dock a cada 1,5 s e reposiciona o
player quando ela cresce ou encolhe (apps abertos/fechados).

## Como funciona (e limites)

- **Xorg**: o host move a janela direto (xdotool, xprop, X Shape).
- **Wayland**: nenhum app pode mover janelas de outros, só o próprio GNOME. Por isso o host fala, via
  D-Bus, com a extensão do GNOME Shell em `gnome-extension/` (objeto `/com/gplayer/Shell`). Ela acha a
  janela do PiP, move, deixa sempre visível, recorta a barra do Chrome e lê o tamanho da dock direto do
  GNOME. Sozinha a extensão não faz nada; só responde ao host. Para conferir se está ativa:
  `gnome-extensions info gplayer@lucasgoes.com`.
- O GNOME reserva a faixa da dock e não deixa janelas comuns entrarem nela. Nos modos
  "na faixa da dock" o host marca a janela do PiP como `_NET_WM_WINDOW_TYPE_DOCK` (Xorg) ou a extensão
  move como se fosse o usuário e trava a posição (Wayland), o que libera a posição. Nesses modos a
  janela não pode ser arrastada com o mouse; escolha **Livre** para isso.
- A Ubuntu Dock captura os cliques numa faixa centralizada bem maior que a parte visível
  (`height-fraction`, 90% da largura do monitor por padrão), o que deixava os botões do player
  sem resposta ao lado dela. Enquanto o mini player está na faixa da dock, o host reduz esse valor
  só o suficiente para liberar o player (nunca abaixo da largura visível da dock) e o restaura ao
  fechar. O valor original fica em `~/.cache/gplayer-dock-fraction` e volta mesmo se o host cair.
  Efeito colateral: com o player aberto ali, a dock não cresce; se abrir muitos apps, os ícones
  encolhem um pouco. Para restaurar à mão:
  `gsettings set org.gnome.shell.extensions.dash-to-dock height-fraction 0.9`
- No Xorg a dock é medida pelos pixels da tela (fundo arredondado no centro da faixa); se a medição
  falhar, o tamanho é estimado pelo número de favoritos. No Wayland o tamanho vem da própria dock.
- O Chrome desenha uma barra de título própria no PiP. Com "Esconder barra do Chrome" ligado,
  a janela é recortada (X Shape no Xorg, recorte do GNOME no Wayland) e só o player aparece, alinhado
  com a dock. No Wayland o recorte tem cantos retos.
- Com a dock em **largura total** ("estender até as bordas") não sobra espaço ao lado dela; use os
  cantos da tela.
- Feito para a dock **embaixo**; com ela em outro lado, os modos da faixa usam o canto mais próximo.
- Vídeos dentro de iframes de outros sites (ex.: YouTube incorporado num blog) não podem ser
  movidos para o PiP.

Log do host: `~/.cache/gplayer-host.log`. Para remover o host: `bash ~/gplayer/host/uninstall.sh`.

## Licença

[PolyForm Noncommercial 1.0.0](LICENSE). O código é aberto para ler, usar, modificar e
compartilhar, mas **só para fins não comerciais**: não é permitido vender o GPlayer, versões
modificadas dele ou usá-lo em produto ou serviço pago. Para uso comercial, fale com o autor.
