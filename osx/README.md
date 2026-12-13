# Gantty for macOS

Everything that belongs only to the Mac version lives here. The app code is shared with Windows (`src/`, `src-tauri/`).

- `tauri.conf.json`: Mac window (translucent glass, title bar blended into the window).
- `build.sh`: builds and checks the app. Signing uses `APPLE_SIGNING_IDENTITY` from your environment, never from a file.

```
sh osx/build.sh                              # build the app
sh osx/make-dmg.sh                           # build the installer (DMG) with a README inside; eject any disk named Gantty first
npm run dev:mac                              # run in development
```
