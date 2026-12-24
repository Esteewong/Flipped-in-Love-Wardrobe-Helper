#!/bin/bash
set -e
cd "$(dirname "$0")"
mkdir -p dist
rm -f dist/pengran-helper-chrome-store.zip
zip -r dist/pengran-helper-chrome-store.zip manifest.json icons src -x "*.DS_Store"
echo "✅ Packed: dist/pengran-helper-chrome-store.zip"
unzip -l dist/pengran-helper-chrome-store.zip
