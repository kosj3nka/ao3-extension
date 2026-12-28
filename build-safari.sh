#!/bin/sh
# Builds dist/ao3e-safari-<version>.zip for App Store Connect's
# Safari Web Extension Packager. Needs only sh, sed and zip.
# Usage: sh build-safari.sh
set -eu
cd "$(dirname "$0")"

version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' manifest.json)
[ -n "$version" ] || { echo "No version found in manifest.json" >&2; exit 1; }

out="dist/ao3e-safari-$version.zip"
mkdir -p dist
rm -f "$out"
zip -qr "$out" manifest.json src pages data icons -x '*.DS_Store'
echo "✓ Safari  → $out"
