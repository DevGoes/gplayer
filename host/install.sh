#!/usr/bin/env bash
# Instala o host nativo do GPlayer (permite posicionar o mini player ao lado da dock).
# No Wayland instala também a extensão do GNOME Shell que move a janela.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
HOST_PATH="$DIR/gplayer_host.py"
EXT_ID="${1:-pdoilnjgpnchplofpkfpjpefmponmimo}"
NAME="com.gplayer.dock"
UUID="gplayer@lucasgoes.com"
SHELL_EXT_SRC="$DIR/../gnome-extension/$UUID"
SHELL_EXT_DST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

chmod +x "$HOST_PATH"

wayland=0
[ "${XDG_SESSION_TYPE:-}" = "wayland" ] && wayland=1

missing=()
if [ "$wayland" = 1 ]; then
  python3 -c 'from gi.repository import Gio' 2>/dev/null || missing+=("python3-gi")
  [ ${#missing[@]} -eq 0 ] || echo "Instale com: sudo apt install python3-gi"
else
  for t in xdotool xprop xwininfo xrandr; do command -v "$t" >/dev/null || missing+=("$t"); done
  python3 -c 'import gi; gi.require_version("Gdk", "3.0"); from gi.repository import Gdk' 2>/dev/null || missing+=("python3-gi")
  [ ${#missing[@]} -eq 0 ] || echo "Instale com: sudo apt install xdotool x11-utils x11-xserver-utils python3-gi gir1.2-gtk-3.0"
fi
[ ${#missing[@]} -eq 0 ] || echo "Faltam dependências: ${missing[*]}"

installed=0
for d in "$HOME/.config/google-chrome" "$HOME/.config/google-chrome-beta" "$HOME/.config/google-chrome-unstable" \
         "$HOME/.config/chromium" "$HOME/.config/BraveSoftware/Brave-Browser"; do
  [ -d "$d" ] || continue
  mkdir -p "$d/NativeMessagingHosts"
  cat > "$d/NativeMessagingHosts/$NAME.json" <<JSON
{
  "name": "$NAME",
  "description": "GPlayer - posiciona o mini player ao lado da dock",
  "path": "$HOST_PATH",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXT_ID/"]
}
JSON
  echo "Host instalado em $d/NativeMessagingHosts/$NAME.json"
  installed=1
done
[ "$installed" = 1 ] || { echo "Nenhum perfil do Chrome/Chromium encontrado em ~/.config"; exit 1; }

if [ "$wayland" = 1 ]; then
  # No Wayland só o GNOME Shell pode mover janelas: instala a extensão que faz isso.
  mkdir -p "$(dirname "$SHELL_EXT_DST")"
  rm -rf "$SHELL_EXT_DST"
  cp -r "$SHELL_EXT_SRC" "$SHELL_EXT_DST"
  echo "Extensão do GNOME instalada em $SHELL_EXT_DST"

  # Habilita na configuração (vale a partir do próximo login).
  python3 - "$UUID" <<'PY'
import ast, subprocess, sys
uuid = sys.argv[1]
def get(key):
    out = subprocess.run(['gsettings', 'get', 'org.gnome.shell', key], capture_output=True, text=True).stdout.strip()
    out = out.removeprefix('@as ')
    return ast.literal_eval(out) if out else []
def put(key, value):
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', key, str(value)], check=True)
enabled = get('enabled-extensions')
if uuid not in enabled:
    put('enabled-extensions', enabled + [uuid])
disabled = get('disabled-extensions')
if uuid in disabled:
    put('disabled-extensions', [u for u in disabled if u != uuid])
PY
  gnome-extensions enable "$UUID" 2>/dev/null || true
  if [ "$(gsettings get org.gnome.shell disable-user-extensions 2>/dev/null)" = "true" ]; then
    echo "Atenção: as extensões de usuário estão desligadas. Ligue em Extensões (app) ou rode:"
    echo "  gsettings set org.gnome.shell disable-user-extensions false"
  fi
  if gdbus call --session --dest org.gnome.Shell --object-path /com/gplayer/Shell \
       --method com.gplayer.Shell.Call '{"op":"ping"}' >/dev/null 2>&1; then
    echo "A extensão do GNOME já está ativa. Se você atualizou o GPlayer, saia da sessão e entre de novo para carregar a versão nova."
  else
    echo ">>> Saia da sessão e entre de novo (logout/login) para o GNOME carregar a extensão. Só é preciso na primeira vez."
  fi
fi
echo "Pronto. ID da extensão: $EXT_ID"
