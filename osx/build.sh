#!/bin/sh
# Builds the macOS app. Run from the project folder: sh osx/build.sh
# Signing: set APPLE_SIGNING_IDENTITY in your shell (never commit it). Without it the app is unsigned.
set -e
cd "$(dirname "$0")/.."
npx tauri build --config osx/tauri.conf.json --bundles app
codesign --verify --deep --strict src-tauri/target/release/bundle/macos/Gantty.app && echo "signature ok"
echo "App: src-tauri/target/release/bundle/macos/Gantty.app"
