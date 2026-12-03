# Lgbids — project memory

Standalone web app that finds, qualifies and applies to gardening/landscaping bids in Greater Victoria, BC.
Start every session with the `lean-build` skill. Other project skills (`.claude/skills/`): `ui-design-system`, `ux-patterns`, `web-feature`, `ui-quality-pass`, `live-sources`, `release-readiness`.

## Stack & commands
Node >= 22.13, TypeScript (ESM, `.js` import suffixes), Fastify 5, built-in `node:sqlite`, zod 4, cheerio, csv-parse, luxon, nodemailer, pdfkit, unpdf; web UI = React 19 + Vite (in `src/web`, not started). Tests: vitest.
`npm test` · `npm run typecheck` · `npm run build` · `npm start` (dist/server/index.js) · `npm run dev`

## Decisions (do not revisit)
- Live check done 2026-11-17 (Phase 4): Saanich RSS + Esquimalt verified; CanadaBuys (both), all Bonfire portals (robots.txt Disallow) and CivicInfo (Cloudflare challenge) ship turned off with notes; bid.crd.ca is dead (off); Oak Bay moved to www.oakbay.ca, unverified (the user declined adding www.crd.ca / www.oakbay.ca to the cloud environment). Never work around robots.txt or bot checks. BC Bid/Bonfire bids come in through their own alert e-mails (source `email-alerts`, Phase 6): Gmail over IMAP read-only with an app password, or imported .eml; never open the alert links. Sources page must show per-source health + a "Test" action.
- BC Bid has a browser check and CanadaBuys disallows robots, so BC Bid notices are not read automatically (the CanadaBuys reader stays, turned off).
- "Apply": e-mail submissions can be sent (one-click, or automatic if opted in); portal bids (Bonfire, BC Bid, bids&tenders) and hard copy are prepared as a package and the user uploads them. No portal logins, no AI/LLM dependency.
- Automation modes: off | discover | prepare (default) | auto. Auto-send only when: status ready, channel email, address came from the notice, score >= autoSendThreshold, type in autoSendTypes, closing known and outside sendCutoffHours, under dailySendCap, profile + SMTP complete. Mark `sending` before SMTP; never auto-resend a `sending` row after a crash.
- Auto mode waives exactly one checklist item, "I have read the bid documents" (key `documents`); every other required item (forms, site meeting, bond, price) still holds the submission for a person.
- The e-mail cover note is regenerated at send time (if not hand-edited) so it carries the final price and attachments.
- Generated bids state only facts present in the profile.
- Time zones: use the tz database via luxon. BC is UTC-7 year-round since 2026 in current tz data; warn at startup if the runtime still shows UTC-8 for America/Vancouver in January. CanadaBuys zone-less times = Eastern; Bonfire `DateClose` = UTC (both the cautious reading).
- Date-only closings: stored as end of local day, precision `date`; deadlines for sending use start of that day (`closingDeadline`).
- Default host 127.0.0.1; `APP_PASSWORD` enables login; SMTP password never returned by the API.
- Add a PWA manifest (`display: standalone`), no service worker.
- Hosted beta prototype (2026-11-17): `npm run build:prototype` (scripts/prototype.mjs) → `dist/prototype`, static, on Netlify via `netlify.toml`. It is the real UI on `src/web/mock.ts` with `VITE_MOCK=1 VITE_PROTOTYPE=1`: state saved in localStorage (timestamps shifted on restore), "Run now" adds one new sample bid per run, downloads built in the browser (`src/web/prototypePdf.ts`, ICS in mock.ts), feedback via Netlify Forms (`beta-feedback`, static copy in `feedback.html`). Prototype code must stay out of `dist/web`: guard with an inline `import.meta.env.VITE_*` check (a constant imported from another module is not folded). Keep mock sources in step with `DEFAULT_SOURCES`.
- Activity is not in the menu (it is a log, not part of the find → qualify → apply flow); it is linked from Today's "Last check".
- Beta scope (2026-11-17, user decision): the UI hides fully automatic mode (shown only if the saved mode is already `auto`, so the user can switch away), offers no "Add a source"/"Edit" on Sources (on/off, Test, health only; user-added sources can still be deleted), and folds bid types, keywords, site-reading options and the service-area lists into collapsed "Advanced" sections. Server/API support for all of these stays, with its tests.

## VictoriaBid Auto (2026-12-03, user request: redesign as an automated bid system)
New standalone app in `victoriabid-auto/` (Next.js 16 App Router, Tailwind 4, shadcn-style components, Prisma 7 + SQLite via better-sqlite3 adapter, pdf-lib, jszip, node-cron). The original Fastify app at the repo root is untouched until the user decides to replace it.
- Run: `cd victoriabid-auto && npm install && npx prisma db push && npm run dev`. Scheduler starts from `src/instrumentation.ts`; first run fills the queue with labelled sample tenders and a sample profile (`.example` e-mail).
- Three views only: Approval Queue `/`, Bid Package Inspector `/bids/[id]`, Company Profile & Rules `/profile` (sources health + Test live there).
- Engine in `src/lib` (extract, keywords, scoring, pricing, letter, compliance, pipeline, output, approve). Single human gate: approve locks the package; e-mail bids send only if SMTP_URL is set and the person ticks "send now"; portal/hard-copy bids become a ZIP with instructions.
- Same rules carried over: never work around robots.txt / bot checks (BC Bid, Bonfire, CivicInfo come in as alert .eml files in `alerts-inbox/`), no portal logins, letters state only profile facts. AI reader is optional (AI_EXTRACTION=1 + ANTHROPIC_API_KEY), default is rule-based.
- Prisma generator uses `importFileExtension = ""` (Turbopack could not resolve the generated `./enums.js`).
- Tests: `npm test` (49 tests). Verified in a browser: queue, inspector edit → reprice, approve dialog, PDF/ZIP downloads, profile, mobile 390px no overflow.
- Stage 2 (2026-12-03): alert mailbox over IMAP read-only (`IMAP_URL`, `IMAP_FOLDER`, `IMAP_LOOKBACK_DAYS`; `src/lib/connectors/mailbox.ts` + `intake.ts`; read position in `AppState`, saved only after the notices are stored); `APP_PASSWORD` lock via `src/proxy.ts` + `/login`; dev/start bind 127.0.0.1; Dockerfile (refuses to start without APP_PASSWORD, data in `/data`). Docker image built and run here with sandbox proxy tweaks (full node image, CA); the shipped Dockerfile's apt steps (build tools, openssl) could not run in this sandbox because deb.debian.org is blocked. Real IMAP server not tested here (logic tested with a fake mailbox; imapflow code ported from the root app).
- Stage 3 (2026-12-03): notice e-mails to the owner after each check (`src/lib/notify.ts`, `Notice` table, unique tenderId+kind, recorded only after a successful send): ready / closing_soon (72 h, unapproved) / not_submitted (48 h, approved, waiting) / site_meeting (72 h, mandatory). Never for sample tenders or a sample (.example) profile. `NOTIFY_EMAIL`, `APP_URL`, `NOTIFY=off`; Profile has "Send test e-mail". Checked end to end against a local smtp-server sink.
- Stage 4 (2026-12-03): addendum alerts attach to their bid (`src/lib/addenda.ts`: match by reference, else unique title / same buyer; doc url "alert"; approved-but-unsent package re-opened, sent/submitted gets a note) and notify `addendum:N` (the bid's "ready" line is folded into it); sources failing >= 6 h (`Source.failingSince`) head the notice e-mail, all alert sources as one, once per outage (Notice row tenderId `source:<key>`); alert senders + sources for CanadaBuys (zone-less = Eastern), MERX, CivicInfo; nightly SQLite backup (`src/lib/backup.ts`, better-sqlite3 online backup, keep 14, AppState `last-backup`, Profile "Back up now"). Real CanadaBuys/MERX/CivicInfo alert formats not seen; parser tested on plausible samples.
- Stage 5 (2026-12-03, user picked live pages + in-app setup): settings in the app instead of .env (`src/lib/settings.ts`: AppState "settings", secrets AES-256-GCM with key in `SETTINGS_KEY` or `.settings-key` next to the DB, never sent to the browser; `config()` = stored settings turned into the same env names, with non-empty env vars on top; forms + tests in `src/lib/connections.ts`; schedule re-applied live via `applySchedule()`). Profile page now has tabs (company / documents / connections / sources); "three views" kept, plus the `/setup` guide (first visit with the sample profile redirects there once; `src/lib/setup.ts`, AppState "setup"; checklist card on the queue until finished or hidden; Finish clears sample bids and starts a check). Live pages: `/api/status` (version hash + current run with per-source `IngestRun.progress`), polled 15 s / 1.5 s while running, paused when hidden (`src/components/live.tsx`); "Check for new bids" starts the run in the background (`startIngest`, lock on globalThis because instrumentation and actions load separate module copies; stale "running" rows marked failed at start-up). Verified in a browser on a fresh DB: full setup walk, SMTP test (wrong/right password) and test e-mail against a local sink, live progress, second-tab banner, schedule change without restart, 390 px no overflow. Headless Chromium reports background windows as hidden, so cross-tab tests must bring the page to front.

## Done (254 tests passing; demo verified in a browser)
- Everything in docs/PLAN.md phases 1–3. App builds, runs, and works end to end in demo mode.
- UI design & usability pass (docs/PLAN.md, phases A–F): tokens, icons, nav badges, redesigned pages; verified in the browser (light/dark, 1280/390, keyboard, golden paths).
- UI pass 2 (docs/PLAN.md, phases 1–6): first-run steps leading to the alert inbox, new-since-last-visit, filters, quick decisions with Undo toasts, per-bid calendar, application autosave/step bar/preview, Help + glossary + score reasons, theme choice, skeletons, lazy loading, compressed/cached assets. axe 0 violations; Lighthouse mobile 94–96 / 100 / 100.
- Hosted beta prototype for Netlify (see Decisions); golden path, downloads, persistence, feedback and axe (0 violations) checked against a local stand-in. Fixed: application price lost when a checklist box was ticked within the 1.5 s autosave delay; Vite dev proxy swallowed `/api.ts`.
- zod runs jitless in the browser (`src/shared/zodConfig.ts`, imported first by schemas.ts) because the CSP forbids eval.
- `src/shared/schemas.ts` — all zod schemas + DTO types (Profile, AutomationSettings, EmailSettings, RegionSettings, SourceConfig/Record, Opportunity, Application, Analysis, Requirement, RunRecord, Dashboard...).
- `src/server/util/text.ts`, `util/dates.ts` (parseDate, findDates, findClosingDate, closingDeadline, formatLocal, nowIso).
- `src/server/matching/` — relevance.ts (lexicon, masks, services, mightBeRelevant, DEFAULT_SEARCH_QUERIES), geo.ts (defaultRegion, assessArea, mightBeLocal, organizationKey), notice.ts (detectNoticeType, extractReference, referenceKey, titleKey), requirements.ts (extractFacts, detectSubmission, buildRequirements), analyse.ts (analyse -> score, decision, Analysis, facts).
- `src/server/db/database.ts` — Database wrapper + full schema migration (settings, sources, opportunities, applications, application_files, documents, runs, events, sessions).
- `src/server/http/` — client.ts (HttpClient: robots, per-host delay, retries, size cap, blocked detection), robots.ts.
- `src/server/sources/` — types.ts, extract.ts (extractListing, extractDetail, parseFeed, labelledFields), connectors (canadabuysCsv, canadabuysSearch, bonfire, web = rss + htmlList), registry.ts (DEFAULT_SOURCES, connectorFor, listSource).
- `src/server/demo/` — fixtures.ts + server.ts: invented sample sites (all e-mails `.example`), dates relative to now.
- Tests: tests/dates, matching, connectors.

## Remaining work
See docs/PLAN.md (phases 1–5). Older list below is superseded.

## Remaining work (old)
- [ ] `db/store.ts`: repositories + row mappers; opportunity upsert (keep richer detail fields, detect closing-date change, content hash), cross-source dedupe via `ref_key`/`title_key` (`orgKey:refKey`, `orgKey:titleKey`, closings within 36 h) setting `duplicate_of` and merging empty fields.
- [ ] `settings.ts`: typed get/set with defaults (region default = `defaultRegion()`); clear every source `state` when region/automation settings change.
- [ ] `pipeline/run.ts`: per enabled source listSource -> upsert -> detail fetch (new items; cap ~40/source/run; national sources only for plausible rows) -> read linked PDFs with unpdf for relevant+local items (max 3 docs, 15 MB, never fatal) -> analyse -> draft applications for `suitable` (or user `pursue`) when mode >= prepare -> auto-send when mode = auto -> close past-deadline opportunities, expire unsent applications -> run stats + events. `bcSource = raw.bcSource || config.localBuyer || config.bcOnly`. Mutex against overlapping runs.
- [ ] `applications/`: draft.ts (channel, to, subject, body, checklist, missing[] -> needs_input/ready), templates.ts (cover letter + service paragraphs from profile only), pdf.ts (pdfkit package: letter, profile, services, references, rates, compliance), readiness rules (price needed unless pricing is rates/none; forms, site meeting, bond are required checklist items).
- [ ] `submission/email.ts`: nodemailer transport from settings/env, send application (package PDF + library docs + uploaded files, bcc self), test e-mail; idempotent status handling.
- [ ] `pipeline/scheduler.ts` (interval timer, next-run time) and `pipeline/notify.ts` (digest of new suitable items, needs-input, deadline reminders).
- [ ] `config.ts`, `app.ts` (Fastify factory), `routes/` (dashboard, opportunities, applications incl. send/mark-submitted/files/package PDF, profile, settings, email test, sources CRUD + test, documents upload, runs, events, calendar.ics, auth), `index.ts` (startup tz warning).
- [ ] CLI: `cli/checkSources.ts`, `cli/runOnce.ts`, `cli/demo.ts` (fixture server + local SMTP sink + separate `data-demo` dir + visible DEMO banner), `scripts/dev.mjs`.
- [ ] Web UI: Dashboard, Opportunities (list/detail with reasons), Applications (queue/detail, approve & send, download package, mark submitted), Company profile, Documents, Sources (health, test, add), Settings, Activity; manifest + icons.
- [ ] Integration tests (pipeline on fixtures, SMTP via smtp-server, API via fastify.inject), then a Playwright pass over the UI in demo mode.
- [ ] README (setup, deploy, honest limits), Dockerfile, final commit + push.

## Conventions
- Pure logic in `matching/` and `util/`, no I/O; connectors never throw out of `listSource`.
- DB columns snake_case, API/DTO camelCase; JSON columns stored as text.
- Comments explain why, in plain language; user-facing strings are full sentences.

## Open problems
(none)
