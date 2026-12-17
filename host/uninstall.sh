#!/usr/bin/env bash
# Remove o host nativo do GPlayer.
for d in "$HOME/.config/google-chrome" "$HOME/.config/google-chrome-beta" "$HOME/.config/google-chrome-unstable" \
         "$HOME/.config/chromium" "$HOME/.config/BraveSoftware/Brave-Browser"; do
  f="$d/NativeMessagingHosts/com.gplayer.dock.json"
  [ -f "$f" ] && rm "$f" && echo "Removido: $f"
done
exit 0
