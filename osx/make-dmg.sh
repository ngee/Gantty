#!/bin/sh
# Builds the macOS installer (DMG) and puts a README.txt inside it. Run from the project folder: sh osx/make-dmg.sh
# Signing: set APPLE_SIGNING_IDENTITY in your shell (never commit it).
set -e
cd "$(dirname "$0")/.."
npx tauri build --config osx/tauri.conf.json --bundles dmg
DMG=$(ls src-tauri/target/release/bundle/dmg/Gantty_*.dmg | head -1)
[ -e /Volumes/Gantty ] && { echo "Eject the disk named Gantty first (it is still open in Finder)."; exit 1; }
TMP=$(mktemp -d)
hdiutil convert "$DMG" -format UDRW -o "$TMP/rw.dmg" -quiet          # editable copy (keeps the window layout)
MNT=$(hdiutil attach -nobrowse -noverify -noautoopen "$TMP/rw.dmg" | tail -1 | awk -F'\t' '{print $NF}')
cp osx/DMG-README.txt "$MNT/README.txt"
# Finder would put the new file below the visible window: give it a place under the two icons
osascript -e 'tell application "Finder" to tell disk "Gantty"
  open
  set position of item "README.txt" of container window to {330, 320}
  update without registering applications
  delay 2
  close
end tell' >/dev/null || echo "note: could not place the README icon"
sync; hdiutil detach -quiet "$MNT"
rm -f "$DMG"
hdiutil convert "$TMP/rw.dmg" -format UDZO -o "$DMG" -quiet           # back to a compressed, read-only image
rm -rf "$TMP"
[ -n "$APPLE_SIGNING_IDENTITY" ] && codesign --force --sign "$APPLE_SIGNING_IDENTITY" "$DMG"
hdiutil verify "$DMG" | tail -1
echo "DMG: $DMG"
