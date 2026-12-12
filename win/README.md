# Gantty for Windows

Everything that belongs only to the Windows version lives here. The app code is shared with macOS (`src/`, `src-tauri/`).

- `tauri.conf.json`: Windows window (normal title bar, solid background) and the installer type.
- The installer is built by GitHub: Actions → "Windows build" → Run workflow (`.github/workflows/windows.yml`). It is not signed, so Windows SmartScreen warns once: "More info" → "Run anyway".
- Status: not tested on a real Windows PC yet.
