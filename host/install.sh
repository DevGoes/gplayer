#!/usr/bin/env bash
# Instala o host nativo do GPlayer (permite posicionar o mini player ao lado da dock).
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
HOST_PATH="$DIR/gplayer_host.py"
EXT_ID="${1:-pdoilnjgpnchplofpkfpjpefmponmimo}"
NAME="com.gplayer.dock"

chmod +x "$HOST_PATH"

missing=()
for t in xdotool xprop xwininfo xrandr; do command -v "$t" >/dev/null || missing+=("$t"); done
python3 -c 'import gi; gi.require_version("Gdk", "3.0"); from gi.repository import Gdk' 2>/dev/null || missing+=("python3-gi")
if [ ${#missing[@]} -gt 0 ]; then
  echo "Faltam dependências: ${missing[*]}"
  echo "Instale com: sudo apt install xdotool x11-utils x11-xserver-utils python3-gi gir1.2-gtk-3.0"
fi
if [ "${XDG_SESSION_TYPE:-}" != "x11" ]; then
  echo "Aviso: sessão '${XDG_SESSION_TYPE:-?}'. O posicionamento só funciona no Xorg (\"Ubuntu on Xorg\")."
fi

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
echo "Pronto. ID da extensão: $EXT_ID"
