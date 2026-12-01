# Lgbids — plan to turn it into a sellable downloadable product (2026-12-01)

Goal: a bought-and-installed desktop program. A buyer downloads it, enters a licence key, answers a short set-up, and it starts finding and preparing bids for their business. **No accounts, no user database, no vendor backend.** Everything the buyer owns stays on their computer.

This plan is proposals for the owner to approve. It does not change the recorded decisions in CLAUDE.md; items that would (marked ⚑) need an explicit yes first.

---

## 0. Decisions recorded 2026-12-01
- Name: **Early Bids Get Work (EBGW)**. Pricing model approved (one-time incl. 12 months updates, optional yearly renewal; exact amounts still to be tested).
- Platform: **Windows first, macOS second, one Electron codebase.** Reason: small landscaping/grounds firms and their office staff are mostly on Windows PCs; Windows needs no Apple account/notarisation to start; Mac is added from the same code once Windows is stable. A browser-only web app was rejected: it needs a server, which would reintroduce accounts and hosting.
- Release ladder: v1 Greater Victoria only, **personal beta by the owner alone** → v2 Vancouver Island → v3 BC → v4 Canada → v5 other industries (clone for other bid-driven trades).
- Consequence for v1: code signing, the licence/trial system, storefront and ads are **not** needed for a one-person beta. v1 = installer for the owner's own computer + onboarding + reliability. Licensing/signing/storefront move to the v1.5 "commercial release" gate once the beta proves the product finds real bids.
- Consequence for architecture: region and industry are **data packs** (sources, place names, service lexicon, alert parsers, wording), not code, so v2–v5 are pack additions. Keep Greater Victoria hard-coded assumptions (`defaultRegion()`, Victoria municipalities, lexicon) behind that pack boundary.

## 1. Where the product stands vs. "something people buy"

| Area | Today | Needed to sell |
|---|---|---|
| Delivery | Node server + browser (`npm start`) or Docker; Netlify mock | Double-click installer for Windows (first) and macOS; app window, tray icon, starts at login |
| Users/auth | Optional `APP_PASSWORD`, sessions table, host/port env vars | None. Single local user; the app is only reachable from itself (see 2.2) |
| Data | `./data` folder, SMTP/IMAP passwords in SQLite settings | OS app-data folder, secrets in the OS keychain, one-click backup/restore |
| Demo traces | `DEMO` badge, demo banner, fixture server, invented bids, Netlify prototype with mock API | A clearly labelled optional "Sample data" tour that can be deleted; no demo code in the shipped build; the Netlify prototype becomes the marketing preview |
| Onboarding | First-run steps on Today (good start) | One guided wizard: licence → company → services/area → alert inbox → outgoing e-mail → first scan → tour; resumable |
| Coverage | Greater Victoria only; big BC portals blocked, reached by alert e-mail | A region-pack system so one product covers BC and Canada; Victoria is the flagship pack |
| Licensing | none (`"private": true`, v0.1.0) | Offline licence key + trial |
| Updates | none | Signed auto-updates for the app and for source/region packs |
| Trust | none | Code-signed installers, privacy policy, EULA, refund policy, support channel |
| Name/brand | "Lgbids" (working name) | Real product name, domain, logo, trademark check |

## 2. Target architecture (no backend)

### 2.1 Shell ⚑
Recommended: **Electron** wrapping the existing Fastify + React app.
- Why: reuses 100% of the current code, mature installers, code-signing and auto-update (electron-builder, electron-updater), native notifications and tray, OS keychain (`safeStorage`).
- Cost: ~100–150 MB installer. Acceptable for a paid desktop tool.
- Check first (½ day): that the Electron release we pin ships a Node with `node:sqlite` (Node ≥ 22.5). If not, fall back to `better-sqlite3`, rebuilt per platform.
- Alternatives considered: Tauri + Node sidecar (smaller, but two runtimes and more packaging work); Node single-executable + default browser (simplest, but no tray/auto-update/notifications story and looks like a "dev tool"). Not recommended.

### 2.2 Local security model (replaces auth)
- Server binds `127.0.0.1` on a random free port, started by the app; the window loads it with a per-launch secret token (header/cookie) so other local programs and web pages cannot call the API.
- Keep Host/Origin checks and the CSP. Remove the login page, `sessions` table use, `APP_PASSWORD`, and non-local `HOST` support from the product build (keep for self-hosters only if wanted — ⚑ decision).
- Secrets (SMTP, IMAP app password, licence) → OS keychain. SQLite keeps only a reference.
- Single-instance lock (a second launch focuses the first window); safe shutdown that finishes or marks any `sending` row as today.

### 2.3 Data and portability
- Data directory in the OS app-data folder (`%APPDATA%`, `~/Library/Application Support`, `~/.config`), never beside the program.
- Schema migrations already exist; add pre-update automatic backup of the database file, keep the last N.
- Settings → "Back up now / Restore / Open data folder / Export my bids (CSV)".

### 2.4 Background running
- A scheduler only works while the computer is on. Ship: minimise to tray, "start with the computer" option (on by default after set-up), **catch-up run on wake/start** (the scheduler already runs an overdue check at startup), native notification for "new suitable bid", "closes in 24 h", "source broken".
- Be honest in the UI: "Checks run while your computer is on."

### 2.5 Licensing and trial (offline) ⚑
- Licence = a signed token (Ed25519; public key shipped in the app) containing buyer name, e-mail, edition, issue date, "updates until" date. Verified offline; shown in Settings as "Licensed to …".
- Delivery without a vendor backend: the merchant-of-record's own licence-key feature, or a pre-generated key pool uploaded to the store; the buyer pastes the key. (A tiny serverless issuer is the seller's tool, not part of the buyer's software.)
- Trial: 14 days or a capped mode (full discovery and scoring; preparing packages and e-mail sending locked). The clock is local and can be tampered with; that is accepted.
- No phone-home required. Optional, opt-in update check only.
- Tradeoff stated plainly: offline keys can be shared. Mitigate with the buyer's name shown on the package PDF footer? (No — never put the licence on bids sent to buyers.) Accept some leakage; compete on updates.

### 2.5b Updates without a backend
- App updates: signed releases on static hosting / GitHub Releases, checked by electron-updater.
- **Source and region packs** (the part that keeps the product working as bid sites change): signed JSON files (sources, selectors, area lists, alert-parser rules) on the same static host. The app verifies the signature, installs, and shows "Source pack 2027.01". Updates included for 12 months, then optional renewal (see 6).

## 3. Remove or convert the "demo" aspects

| Item | Action |
|---|---|
| `LGBIDS_DEMO`, `cli/demo.ts`, `demo/fixtures.ts`, `demo/server.ts`, fixture SMTP sink | Dev/test only; exclude from the packaged app |
| DEMO badge (`Layout.tsx`), demo banner (`Dashboard.tsx`, `App.tsx`), `demo` flag in `config.ts`/`bootstrap.ts`/`dashboard.ts`/`routes/auth.ts`/`shared/api.ts` | Replace with an optional **Sample data** mode: "Try with 12 sample bids", clearly tagged `SAMPLE`, one-click "Remove sample data", never mixed with real data, never able to send mail |
| `src/web/mock.ts`, `prototypePdf.ts`, `prototypeFlag.ts`, `netlify.toml`, `scripts/prototype.mjs`, `feedback.html` | Keep as the **marketing "try it in your browser" preview** on the landing site, branded, with a "Download" call to action; not part of the installer |
| "beta" wording, Netlify feedback form | In-app "Send feedback / report a problem" (opens the user's mail client with a redacted diagnostics file attached) |
| Beta UI limits (no add/edit source, hidden auto mode) | ⚑ Decide per feature for v1.0: recommended — show **Add a source** (web page/RSS) under Advanced; keep full-auto hidden behind an explicit "I understand" switch |
| `"private": true`, `0.1.0`, README for developers | Product version scheme, user manual, in-app Help (already built) as the primary docs |

## 4. Onboarding that sets up each user individually

A full-screen wizard on first launch, resumable, skippable per step, with a progress bar. Each step ends in a verified "✓", not just a filled form.
1. **Licence or trial.**
2. **About your business:** name, contact, GST/WCB/insurance/bonding facts, years in business, references (the only facts bids may state).
3. **What you do and where:** services (pre-ticked list), service area (map-free city/region picker driven by the region pack), travel limit, minimum/maximum contract size, bid types.
4. **Region pack:** choose Greater Victoria / Vancouver Island / BC / Canada; shows exactly which buyers and portals it covers and which need alert e-mails.
5. **Connect bid alerts:** step-by-step with screenshots and a copy-paste Gmail filter; "Test connection" shows how many alert mails it can see; alternative = drop `.eml` files; "Skip for now" lowers the coverage banner but does not hide it.
6. **Outgoing e-mail:** provider presets (Gmail, Outlook-with-app-password, other SMTP), send-test-to-myself, optional sign-off text.
7. **First scan:** live progress, then the first real results with the "why this score" explanation.
8. **How it works in 60 seconds:** 3-card tour (find → qualify → apply), set automation mode (default: prepare; nothing is sent without approval).

Notes
- Gmail via OAuth is not practical for a small vendor (Google's restricted-scope security review is costly); keep **IMAP + app password**, with plain-language steps. Microsoft 365 mailboxes: forwarding to a Gmail/IMAP-capable mailbox or `.eml` import, as today.
- Detect and fix common mistakes (2-step verification off, wrong folder, filter not matching) with specific messages.
- Setup health lives permanently in Settings ("Setup health: 5 of 6 ✓").

## 4b. Product features to add before launch (from docs/PLAN-QA.md, in priority order)
Must-have for selling: 2.1 real alert parsers, 2.2 watchdog alarms, 2.3 change/addendum detection, 3.1 scoring calibration (the 99/100 saturation looks fake to buyers), 3.5 final pre-send check, 4.1 decision-queue Today page, 4.6 alert wizard (becomes step 5 above), 4.8 native notifications.
Strongly recommended: 3.3 outcome tracking and win rate (the "is it paying for itself" screen), 3.6 price sheet, 3.4 compliance matrix, 2.5 manual "paste a bid" entry, 5.x refactors as needed.
Nice to have: 3.7 answers library, 2.6 buyer memory.

## 5. Making it look like paid software
- **Brand system:** final name, logo, app icon set (ico/icns/png), colour/typography tokens (already tokenised — swap values), splash screen, window chrome title, About box (version, licence, source-pack version, open-source notices).
- **Polish checklist:** consistent empty/loading/error states (done in UI pass 2), native menus and shortcuts, window size/position memory, dark mode follows OS (exists), print-friendly package PDF with the buyer's branding (logo upload) — their logo, not ours.
- **Reduce "developer feel":** remove API paths/JSON from user-visible errors, never show stack traces, every error has "what happened / what to do", log files in the data folder with "Export diagnostics".
- **First 5 minutes** measured with real users (see 9) — target: first real results inside 10 minutes of install, including alert setup.
- **Accessibility and performance gates** stay (axe 0, Lighthouse ≥ 90) and run in CI.

## 6. Business model (proposal ⚑)
- One-time purchase including 12 months of app + source-pack updates; optional yearly renewal for continued updates (the pack maintenance is the real ongoing cost). Software keeps working after renewal lapses, with the last pack installed.
- Starting price to test: around CAD $149–199 one-time, $59–79/year renewal; 14-day trial; 30-day refund. These are hypotheses to test, not researched numbers.
- Editions only if demand shows it (Solo vs. "multiple regions/crews").
- Tax and invoicing: use a **merchant of record** (Paddle, Lemon Squeezy or similar) so sales tax/GST/VAT collection and remittance is handled; marketplaces with their own storefront (Gumroad, AppSumo) later for reach.
- Not recommended at first: Microsoft Store / Mac App Store (sandbox and review friction for IMAP/SMTP and background running; revisit after traction).

## 7. Legal, policy and compliance (needs a lawyer; not legal advice)
- **EULA**, **Privacy Policy** (the app stores data locally; no telemetry by default; any opt-in diagnostics described), **Terms of sale / refund**, **Disclaimer** (no guarantee of finding, scoring accuracy or award; the user reviews every bid and is responsible for what they submit).
- **Third-party names:** BC Bid, Bonfire, CanadaBuys, CivicInfo, municipalities — nominative use only, no logos implying endorsement; marketing must not claim "official" or "integrated".
- **Source terms:** the standing rule stays — respect robots.txt and bot checks; read bids by e-mail alerts the user receives. Review each portal's terms of use before advertising any claim about it.
- **Anti-spam (CASL) and e-mail:** the app sends only responses to published solicitations the user chose to answer; document this and keep "approve before send" as the default.
- **Open-source licences:** generate third-party notices (cheerio, pdfkit, etc.) and ship them in About.
- Privacy by design is a selling point: no account, no cloud, bids and credentials stay on the computer.

## 8. Distribution and marketing assets
- **Storefront site:** one page: headline benefit, 60-second demo video, screenshots (light/dark), live browser preview (the existing prototype, reskinned), how-it-works, coverage table (honest: what is read directly vs. via alert e-mails), pricing, FAQ, refund policy, system requirements, download/trial button, support e-mail. Plus a `/help` manual and changelog.
- **Honest claims only:** "finds bids from the sources you connect and prepares your reply for approval". No guaranteed wins, no "all BC Bid listings".
- **Channels to test (small budgets first):** Google search ads on intent terms (government/municipal landscaping bids, how to find landscaping contracts, bid alerts for landscapers); local industry groups and associations; landscaping/lawn-care forums and Facebook groups (post value, not ads); LinkedIn for property-management and landscape-company owners; YouTube tutorial "how to win municipal landscaping contracts" that ends with the tool; partnerships with bid-writing consultants and trade associations.
- **Validate before building everything:** put up the landing page with a waitlist/pre-order and spend a small test budget (a few hundred dollars) to learn click-to-signup rate and what people type into search. Decide on scope with that data.
- **Measurement:** analytics on the landing site only (privacy-respecting, cookie-light); none inside the app.
- **Support:** support@ mailbox, FAQ and troubleshooting articles generated from the Help content, an in-app diagnostics export, target first response within 1 business day.

## 9. Release plan

| Phase | Work | Size | Who/what is needed |
|---|---|---|---|
| 0 | Decisions: product name, price/model, first platform (Windows first recommended), regions at launch, ⚑ items above | 1 day | Owner |
| 1 | Electron shell, random-port local server + token, app-data folder, keychain secrets, single instance, tray, start-at-login, catch-up on wake; remove login/session/host options from the product build | 4–5 days | Build |
| 2 | Demo removal → Sample data mode; product build flag; version/branding/About; feedback + diagnostics export; backup/restore | 3 days | Build |
| 3 | Onboarding wizard (steps 1–8), setup-health panel, alert wizard with test and `.eml` fallback | 4 days | Build; real alert e-mails from the owner |
| 4 | Licensing + trial (offline signed keys, key-issuing script for the seller, licence screen) | 3 days | Build; store account for key delivery |
| 5 | Region/source pack format, signature check, update channel, Victoria pack from current registry, BC/Canada alert-based pack | 4–5 days | Build; coverage research needs network access (plan 1.4/1.5) |
| 6 | Must-have features from section 4b | 8–10 days | Build |
| 7 | Installers (Windows NSIS/MSI; macOS dmg), CI release pipeline (GitHub Actions matrix), signing, notarisation, auto-update, clean-machine install tests | 4 days + certificate lead time of 1–3 weeks | Windows signing certificate or cloud signing; Apple Developer account; test machines |
| 8 | Legal documents, storefront, checkout, video, screenshots, ad accounts, support setup | 5 days | Owner accounts; lawyer review |
| 9 | Closed beta with 5–10 real landscaping/grounds businesses: observe set-up, collect fixes, measure time to first result, refund/uninstall reasons | 2–3 weeks elapsed | Owner recruits testers |
| 10 | Public launch, ads at low budget, weekly source-pack releases for the first month | ongoing | Owner |

Rough total: 35–40 build days plus external lead time; **critical path = certificates, real alert samples, beta testers, legal review**.

## 10. Honest risks
1. **Coverage is the product.** Most Greater Victoria bids come through portals that refuse automated reading; value depends on alert e-mail parsing proven on real mail and on source packs kept current. If that is weak, the product is a scorer, not a lead generator — say so in marketing.
2. **Niche market size.** Landscaping firms that bid on public work are a limited audience. Validate with the landing-page test before spending months; consider widening to grounds/janitorial/snow trades and all of BC/Canada once the pack system exists.
3. **Maintenance load.** Site changes break readers; a paid product needs a support routine, monitoring of your own reference mailbox for alert formats, and a release cadence.
4. **Outward-facing automation.** Auto-sending a wrong bid under a customer's name is a reputational and legal risk; keep prepare-and-approve as default, strengthen the pre-send check (3.5), and keep the disclaimer.
5. **Platform trust.** Unsigned installers trigger OS warnings and kill conversion; signing is non-negotiable.
6. **Offline licensing leakage** is accepted; the update/pack subscription is the moat.

## 11. What I can build here vs. what needs you
- **Build in this repo (no outside access needed):** phases 1, 2, 3 (except real alert samples), 4, 5 (format and Victoria pack), most of 6, the CI pipeline files, installer configs, Help/manual, storefront page source, legal document drafts for a lawyer to review.
- **Needs you:** product name and prices; accounts (merchant of record, Apple, Windows signing, ad platforms, domain, e-mail); real alert e-mails; beta testers; lawyer; a Windows and a Mac machine (or CI runners) for clean-install tests; the decision about network access to the bid hosts for coverage verification.
- **Cannot be verified from this Linux container:** Windows/macOS installers, signing, auto-update on real machines — those are checked on CI runners and test machines.

## 12. First three steps if approved
1. Phase 0 decisions (name, platform, price hypothesis, region scope).
2. Spike (½–1 day): Electron + current server + `node:sqlite` + keychain on Linux CI, producing a runnable build; confirms the architecture before committing the rest.
3. In parallel: landing page + waitlist (no product needed) to start measuring demand.

## 13. Phase 1 spike result (2026-12-01)
- Electron 45.5.0 bundles **Node 24.22.3 with `node:sqlite`** — the open question in 2.1 is closed, no native SQLite rebuild is needed.
- `electron/main.mjs` starts the unchanged server (`dist/server`) inside Electron on a free `127.0.0.1` port with the data in the OS user-data folder, single-instance lock, external links opened in the normal browser. Smoke test under Xvfb: `/api/health` returns 200 (`EBGW_SMOKE=1 npx electron --no-sandbox .`).
- Run it: `npm run desktop` (builds, then opens the window).
- Still to do in Phase 1: per-launch API token (2.2), keychain secrets, tray + start-at-login, remove login/session/host options from the product build, installer (electron-builder) and CI.

## 14. Packaging and publishing (done 2026-12-01)
- `electron-builder.yml` + scripts `npm run pack` (unpacked app) / `npm run dist` (installer). Windows NSIS (one click, per-user, desktop and Start-menu shortcut), macOS dmg, Linux AppImage for testing.
- **The packaged app was smoke-tested**: the Linux unpacked build (asar, no repo files) serves `/api/health` and the web UI (`SMOKE 200 200`). Windows/macOS installers are built only on GitHub runners and are not yet verified on a real machine.
- `electron/main.mjs`: tray icon, closing the window keeps checking in the tray, "Start when I sign in" toggle (off by default), opens hidden when started at sign-in, single-instance fix, sandboxed renderer.
- `.github/workflows/ci.yml` (typecheck, tests, build on every push) and `release.yml` (push a `v*` tag → Windows `.exe` and Mac `.dmg` built on GitHub → draft Release). Signing is picked up automatically from secrets `CSC_LINK` / `CSC_KEY_PASSWORD`.
- `docs/PUBLISHING.md`: the five-step release routine.
- Security: loopback-only server now also refuses any Host name other than this computer (DNS-rebinding guard, tested).
- Not yet done: per-launch API token, keychain for passwords, one first-run wizard (today's first-run steps on Today remain), licence/trial, signing, auto-update, Sample-data mode replacing demo flags, region packs.

## 15. First-run wizard (done 2026-12-01)
- `src/web/pages/Wizard.tsx`: six steps — Welcome, Your business, What you do, Bid alerts, Sending e-mail, First search. Business and services are saved as the user leaves each step; alert inbox and e-mail reuse the Settings forms (test buttons included) and are skippable; "Skip the guide" is on the first screen. Opens on its own until finished or skipped (`wizardDone` on the dashboard, `POST /api/wizard/complete`, stored server-side; never shown in demo/prototype).
- Electron now prefers a fixed port (47831) so the window's saved preferences and wizard step survive restarts.
- Product name applied to all user-visible web strings (installed-app name, title, manifest: EBGW). Server-side strings (mail subjects, user agent, calendar, PDFs) still say Lgbids — rename task open.
- Verified in a real browser on a fresh data folder at 1280 and 390 px: full path to Today, continue disabled until required fields are filled, reload stays in the app, no console errors. 257 tests pass.
- Not yet: step-by-step screenshots inside the alert step, provider presets for SMTP, resume banner on Today if alerts were skipped (the existing "Finish setting up" list covers it).
- **Verified inside the Electron window** (Playwright driving the real Electron 45 app under Xvfb, fresh data folder): window title "Welcome · Early Bids Get Work", served from the fixed port 47831, full wizard path to Today, no console errors, closing the window hides it to the tray (app keeps running). Found and fixed: the app's internal name was "lgbids" (data folder name) — `productName` now set. Check script lives only in the session scratchpad; tray icon rendering and Windows/macOS behaviour are still unverified.

## 16. Visual redesign "Forest at dawn" (done 2026-12-01)
- Plan: /root/.claude/plans (session) — implemented as tokens + one appended layer in `src/web/styles.css`, plus a one-line change in `ScoreBadge` (`--pct` for the ring).
- Colour: deeper brand green + emerald + amber accent; page has soft coloured light; dark forest-gradient sidebar with amber active marker; Today's automation card is a gradient hero with a frosted facts panel; tiles have coloured top edges; primary buttons are gradient with lift/press; scores are rings; progress bars are gradient with a sheen.
- Depth: layered tinted shadows (borders+glow in dark mode), card sheen, hover lift on clickable surfaces.
- Motion (only with `prefers-reduced-motion: no-preference`): content rise-in with stagger, ring fill, progress sheen, hero glow drift, gentle pulse on the "Need your input" tile.
- Checked in a browser (demo, 1280/390, light/dark): 0 console errors, 0 overflow; Today, Opportunities, phone and dark screenshots reviewed. Not done: a numeric contrast audit (axe not installed here), Lighthouse re-run, other pages reviewed only through the overflow/console pass, Electron re-check.
