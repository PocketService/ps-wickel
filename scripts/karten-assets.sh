#!/bin/sh
# Schriften und Symbole der Karte (Protomaps basemaps-assets) in festem Stand holen und prüfen.
# Wird im Docker-Bau und von scripts/dev.sh genutzt; Ziel standardmäßig ./karte-assets
set -eu
STAND=028c18f713baecad011301ff7a69acc39bcc2ae7
SHA256=57e40e8c512bd8042d0a3a251f19d0d1c8523ad963c666c3c6643bada4dc92d0
ZIEL="${1:-./karte-assets}"
[ -f "$ZIEL/.stand" ] && [ "$(cat "$ZIEL/.stand")" = "$STAND" ] && exit 0
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/a.tgz" "https://github.com/protomaps/basemaps-assets/archive/$STAND.tar.gz"
echo "$SHA256  $tmp/a.tgz" | sha256sum -c - >/dev/null
tar -xzf "$tmp/a.tgz" -C "$tmp"
src="$tmp/basemaps-assets-$STAND"
rm -rf "$ZIEL" && mkdir -p "$ZIEL/fonts" "$ZIEL/sprites/v4"
for f in "Noto Sans Regular" "Noto Sans Medium" "Noto Sans Italic"; do cp -r "$src/fonts/$f" "$ZIEL/fonts/"; done
cp "$src"/sprites/v4/light* "$ZIEL/sprites/v4/"
for l in "$src"/LICENSE* "$src"/fonts/OFL* "$src"/fonts/LICENSE*; do [ -f "$l" ] && cp "$l" "$ZIEL/"; done
echo "$STAND" > "$ZIEL/.stand"
