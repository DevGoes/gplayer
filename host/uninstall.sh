#!/usr/bin/env bash
# Remove o host nativo do GPlayer e a extensão do GNOME (se instalada).
for d in "$HOME/.config/google-chrome" "$HOME/.config/google-chrome-beta" "$HOME/.config/google-chrome-unstable" \
         "$HOME/.config/chromium" "$HOME/.config/BraveSoftware/Brave-Browser"; do
  f="$d/NativeMessagingHosts/com.gplayer.dock.json"
  [ -f "$f" ] && rm "$f" && echo "Removido: $f"
done
UUID="gplayer@lucasgoes.com"
EXT="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"
if [ -d "$EXT" ]; then
  gnome-extensions disable "$UUID" 2>/dev/null || true
  python3 - "$UUID" <<'PY'
import ast, subprocess, sys
uuid = sys.argv[1]
out = subprocess.run(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'], capture_output=True, text=True).stdout.strip()
enabled = ast.literal_eval(out.removeprefix('@as ')) if out else []
if uuid in enabled:
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', str([u for u in enabled if u != uuid])])
PY
  rm -rf "$EXT" && echo "Removido: $EXT"
fi
exit 0
