# Aether for Windows (v1.0.000) — Open Source

Complete source code for the Aether Windows desktop app, including:
- `main.cjs` — Electron frameless window, global shortcuts (`Ctrl+Shift+Space`, `Ctrl+Shift+M`), localized EN/RU tray menu, transparent movable floating bar
- `generate-assets.mjs`, `prepare-bundle.mjs`, `split-exe.mjs` — Icon, bundle, and chunk scripts
- `build/` — Monochrome `.ico` and `.png` assets
- `web-src/` — Complete backend (`server.ts`, `pcControl.ts`) and React/TypeScript UI source

## Build Windows `.exe` Locally

Requirements: Node.js 20+.

```bash
npm install
npm run dist:win
```

Output is written to `release/Aether-1.0.000-portable.exe` and `release/Aether-1.0.000-Installer.exe`.

Licensed under the MIT License (ARLA TECH): https://arla-tech.github.io/arla-tech/#/license
