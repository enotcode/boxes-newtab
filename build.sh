#!/bin/sh
# Packs the extension into dist/boxes-newtab-<version>.zip
set -e
cd "$(dirname "$0")"
version=$(sed -n 's/.*"version": "\(.*\)".*/\1/p' manifest.json)
file="dist/boxes-newtab-$version.zip"
mkdir -p dist
rm -f "$file"
zip -qrX "$file" manifest.json newtab.html newtab.js style.css icons _locales LICENSE -x '*.DS_Store'
echo "$file"
