---
name: desktop-shell
description: Build, secure, package and test the EBGW Electron desktop app (electron/, installers, CI, local-only security model, keychain, tray, auto-update). Use for any work on the desktop shell, installers, the per-launch token, start-at-login, data folder, backup/restore or release pipeline.
---

# Desktop shell (Electron)

Facts already proven (docs/PLAN-PRODUCT.md §13): Electron 45.x bundles Node 24 with `node:sqlite`; `electron/main.mjs` runs `dist/server` on a free 127.0.0.1 port; smoke test = `EBGW_SMOKE=1 xvfb-run -a npx electron --no-sandbox .` (env already sets `ELECTRON_DISABLE_SANDBOX=1`).

## Rules
- No accounts, no cloud, no vendor backend. The product build has no login page, no `APP_PASSWORD`, no non-loopback `HOST`.
- Server binds 127.0.0.1 only. Every API call needs the per-launch secret (generated in main, passed to the window, checked server-side with Host/Origin checks). Never log it.
- Data lives in `app.getPath('userData')`; never beside the program. Back up the database before every migration or update; keep the last few.
- Secrets (SMTP/IMAP passwords, licence) go to the OS keychain via `safeStorage`; SQLite holds only a reference. The API never returns them.
- Single-instance lock; closing the window minimises to tray when automation is on; "start with the computer" option; catch-up run on start/wake; shutdown must leave no row in `sending` unless a send truly was in flight.
- External links (bid notices) open in the normal browser, never in the app window. `contextIsolation` on, `nodeIntegration` off, no remote content, keep the CSP.
- Demo/mock/prototype code is excluded from the packaged app (dev, tests and the marketing preview only).

## Workflow
1. Change `electron/` (plain ESM, no extra build step) or the server; `npm run build`; run the smoke test; `npm test`; `npm run typecheck`.
2. Installers: electron-builder config in `package.json`/`electron-builder.yml`; Windows (NSIS) first, macOS dmg second. Linux container cannot prove Windows/macOS installers: build them on GitHub Actions runners (matrix), install on a clean machine, and say so when unverified.
3. Code signing and auto-update (electron-updater, signed releases on static hosting) are commercial-release work (`commercial-release` skill); the v1 personal beta may run unsigned.
4. Never commit certificates or keys; request them with `request_credential` / CI secrets.

## Checks before calling it done
Window opens, onboarding appears on empty data folder, restart keeps data, second launch focuses first, tray works, quit stops the server, no console errors, no secret in logs or API responses.
