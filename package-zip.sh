#!/bin/bash
set -e
cd "$(dirname "$0")"
mkdir -p dist

# 1. Chrome / Edge Web Store package
rm -f dist/pengran-helper-chrome-store.zip
zip -r dist/pengran-helper-chrome-store.zip manifest.json icons src -x "*.DS_Store"
echo "✅ Packed Chrome/Edge: dist/pengran-helper-chrome-store.zip"

# 2. Firefox Add-ons (Desktop + Android) package
rm -f dist/pengran-helper-firefox.zip
TMP_FF=$(mktemp -d)
cp manifest.firefox.json "$TMP_FF/manifest.json"
cp -R icons src "$TMP_FF/"
(cd "$TMP_FF" && zip -r "$OLDPWD/dist/pengran-helper-firefox.zip" manifest.json icons src -x "*.DS_Store")
rm -rf "$TMP_FF"
echo "✅ Packed Firefox (Desktop + Android): dist/pengran-helper-firefox.zip"

# 3. Single-file Userscript (iPhone Safari Stay/Userscripts + Android + Desktop Tampermonkey)
node scripts/build-userscript.js

echo ""
ls -lh dist/
