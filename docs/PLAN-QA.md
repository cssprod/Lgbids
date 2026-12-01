# Lgbids — quality & lead-generation improvement plan (2026-12-01)

Baseline checked today: 254 tests pass, typecheck clean, branch `ccr-4278a4d3-xh1cgu`.
Goal: make Lgbids a trustworthy **automated lead generator** (never miss a relevant Greater Victoria bid) and **quality gate** (never send a bad or wrong bid), with a UI that a non-technical owner can run in five minutes a day.

Constraints that stay (CLAUDE.md "Decisions"): no robots/bot-check workarounds, no portal logins, no LLM dependency, default mode = prepare for approval, bids state only profile facts, beta UI scope.

---

## 0. How this plan was built (and its limits)
- Codebase state read from CLAUDE.md, docs/PLAN.md and a size/structure scan (about 18.8k lines; the largest files are `db/store.ts` 1244, `web/mock.ts` 1171, `ApplicationDetail.tsx` 798, `run.ts` 703, `Settings.tsx` 604, `extract.ts` 575).
- The comparison with other products below comes from general knowledge of the category, **not a fresh web check**. Step 1.4 verifies it against the vendors' current public pages before any feature is committed to.
- Nothing has been run against live sites; coverage claims below are the main thing to verify.

## 1. Where Lgbids stands against similar tools

| Tool type | Examples | What they do well | How Lgbids compares |
|---|---|---|---|
| Bid aggregators / alert services | BidPrime, GovWin IQ, Bidnet Direct, Biddingo, MERX, Bids&Tenders, Tenderbulletin | Wide coverage via paid portal agreements, keyword/NAICS-UNSPSC alert profiles, saved searches, daily digests, award history, incumbent and "who won" data | Lgbids is free, local and has no portal agreements. It cannot match coverage on BC Bid/Bonfire/CivicInfo (blocked by design) and relies on alert e-mails. Its edge is scoring against the user's own profile and a prepared reply. Missing: award/competitor intelligence, recurring-contract tracking. |
| Procurement portals | BC Bid, Bonfire, CanadaBuys, municipal sites | Authoritative notices, addenda, Q&A, submission | Lgbids deliberately never logs in. Gap: **addenda and Q&A changes** are the biggest quality risk (missing one disqualifies a bid). |
| Proposal/response tools | Loopio, Responsive (RFPIO), PandaDoc, Qvidian | Content library, reusable answers, approval workflow, reviewer comments, version history, compliance matrix | Lgbids has a profile-driven package PDF, checklist and readiness rules. Gap: no reusable answer library, no per-requirement compliance matrix, no document version history. |
| Landscaping CRM / estimating | Jobber, LMN, Aspire, Houzz Pro, Housecall Pro | Quote builders with line items, rate cards, margin, follow-up reminders, job pipeline | Lgbids has rates in the profile but no price builder. Gap: **pricing is the step that stalls most small-contractor bids**; a line-item price sheet with margin check would help. |
| Pipeline / CRM | Pipedrive, HubSpot, Trello | Kanban stages, win/loss reasons, reminders, reporting | Lgbids has statuses and a calendar. Gap: no outcome tracking (won/lost/no-bid reason), so scoring never learns. |

Net position: strongest at *qualify → prepare*; weakest at *coverage, change-detection (addenda) and learning from outcomes*.

## 2. What matters most (ranked by effect on the stated goal)

1. **Coverage you can prove.** A lead generator is only as good as what it can see. The blocked big three depend on alert e-mails that have only been tested on invented samples.
2. **No silent misses.** Failures, empty runs, parser drift and expired alert-inbox credentials must be loud, not quiet.
3. **Change detection.** Closing-date moves, addenda, cancellations, Q&A on bids already being worked.
4. **Scoring you can trust and tune.** Explainable now (score reasons); needs feedback from user decisions and outcomes.
5. **Fast daily loop.** Open app → see new relevant bids → decide in seconds → prepare → send/upload.
6. **Code health** so the above can be changed safely (big files, mock/real drift).

---

## 3. Phased plan

Each item: **what · why · acceptance**. Sizes: S ≤ ½ day, M ≈ 1 day, L = 2–3 days. Order = priority. Checkpoint (commit + push) after each phase item per lean-build.

### Phase 1 — Analysis and debug baseline (≈ 1 day, no feature code)
- **1.1 Run the app in demo mode end to end** (`npm run dev` / demo CLI) with Playwright via the `ui-quality-pass` skill; record console errors, overflow, a11y, slow requests. *Acceptance: findings list appended to this file under "Findings".* (S)
- **1.2 Static health scan:** `npm run typecheck`, `npm run build`, `npm audit --omit=dev`, unused exports/dead code (ts-prune or `tsc --noUnusedLocals` trial), dependency sizes, `npm outdated`. (S)
- **1.3 Edge-case audit by reading, not rewriting** — list defects in: date parsing across DST/zone-less strings (`util/dates.ts`), dedupe false merges/splits (`store.ts` ref/title keys, 36 h window), scoring boundary cases (`analyse.ts` thresholds), crash recovery of `sending` rows, scheduler overlap, expiry of unsent drafts, email-alert UID handling after mailbox changes. Turn each confirmed defect into a failing test first. (M)
- **1.4 Verify the competitive table** against current public pages (BC Bid, Bonfire, BidPrime, Biddingo, MERX, Bidnet, Jobber/LMN) and write the confirmed differences into this plan; drop or correct anything that turns out wrong. Needs network access to those hosts. (S)
- **1.5 Coverage inventory for Greater Victoria:** list every public buyer (CRD and its 13 municipalities, School Districts 61/62/63, Island Health, UVic/Camosun/RRU, BC Transit, Capital Regional Hospital District, Provincial/federal sites such as PSPC, DND/CFB Esquimalt, Transport Canada harbours, First Nations, BC Housing, strata/property-management postings, Victoria Airport Authority, Victoria Harbour Authority) with: where they post, whether we read it, and whether alerts exist. Output: a table in the Sources page help text and a gap list. (M)

### Phase 2 — Lead generation: coverage, reliability, change detection (≈ 4–5 days)
- **2.1 Alert e-mail hardening (highest value):** get 2–3 real anonymised alerts each for BC Bid, Bonfire, CanadaBuys into `tests/fixtures/`; fix parsers; add a "format changed" health state when an alert from a known sender yields zero notices. *Acceptance: parser tests on real samples; Sources shows "N alerts read, M notices, K unparsed" with a link to see the unparsed ones.* Needs the user's samples. (M)
- **2.2 Watchdog & silent-failure alarms:** per-source "last good run", "usually returns ~N items; got 0" anomaly flag, scheduler heartbeat, Today banner and optional e-mail digest line when a source has been broken > 2 runs or alert inbox login fails. (M)
- **2.3 Change detection on known bids:** content hash already exists; surface closing-date moves, new addenda links, cancellation words ("cancelled", "withdrawn", "addendum") as a **"Changed since you looked"** badge and an Activity entry; for applications in progress, put a warning at the top of the application and block auto-send until acknowledged. (M)
- **2.4 More Greater Victoria sources that allow automated reading** found in step 1.5 (candidates: other municipal RSS/news feeds, District school board pages, CRD procurement page if reachable, Island Health, BC Transit, Camosun/UVic procurement pages). One at a time: robots check → connector config → Test → fixture → test. Never work around robots/bot checks. (L)
- **2.5 Forward-to-inbox path for the rest:** make `.eml` import and a documented mail-forward filter the standard answer for any blocked site; add a "Paste a bid link or text" quick-add on Opportunities (manual lead entry that runs the same analysis) so anything the user hears about by phone or from a neighbour enters the pipeline. (M)
- **2.6 Recurring/seasonal lead memory:** keep closed notices; show "This buyer posted similar work in <month> last year" on a new bid and a "Buyers to watch" list (organisation key already exists). Helps anticipate tenders even when a site is unreadable. (M)
- **2.7 Dedupe quality report:** counts of auto-merged duplicates with an "Unmerge" action and a log of merge reasons so false merges can be found. (S)

### Phase 3 — Qualification & quality assurance (≈ 4 days)
- **3.1 Scoring review with a golden set:** assemble 60–100 labelled notices (invented + anonymised real) covering lawn, trees, irrigation, snow, janitorial lookalikes, out-of-area, over-bonded, tiny/huge; assert decision and top reasons. Tune lexicon/thresholds only with a failing test. *Acceptance: precision/recall figures printed by a test-script; no regression in the existing 254.* (M)
- **3.2 Feedback loop:** when the user passes/pursues, ask one optional reason chip ("too far", "too big", "not our work", "bond/insurance", "timing"). Store; show "You usually pass on <x>" suggestions on Settings (suggest, never silently change the rules). (M)
- **3.3 Outcome tracking:** statuses submitted → awarded / not awarded / no response, with value and reason; Today shows a simple win rate and "bids to chase up". (M)
- **3.4 Requirement compliance matrix:** per application, a table of each extracted requirement (insurance, WCB, bond, site meeting, forms, references, format, number of copies) with state met / needs you / not applicable and the source sentence. Builds on `requirements.ts` and the checklist. (M)
- **3.5 Pre-send QA gate ("Final check")** one panel before send/package: closing time in local zone with hours left, correct recipient from the notice, subject has the bid reference, attachments present and not empty, price present and plausible vs. rates, no placeholder text, profile facts only (a scan that every sentence-template variable resolved), PDF opens. Failures block send; warnings need a tick. (M)
- **3.6 Price sheet builder:** line items (unit, qty, rate from profile rates), subtotal, GST/PST handling, margin note; feeds the cover note and package. Keeps "price needed" readiness rule meaningful. (L)
- **3.7 Reusable answers library** (insurance statement, safety program, equipment list, references, similar projects) inserted into packages; every item is user-written facts only. (M)

### Phase 4 — UX / UI refinement (≈ 4 days)
Use `ux-patterns`, `ui-design-system`, `ui-quality-pass`. Verify on phone (390) and desktop (1280), light and dark.
- **4.1 "Today" as a decision queue:** top = "needs you now" ordered by hours-to-close, then "new suitable", then "changes", then "waiting". One primary action per card (Review / Prepare / Send). Remove duplicated stats. (M)
- **4.2 Keyboard and swipe triage** on Opportunities: j/k, `p` pursue, `x` pass, `u` undo, `?` help; swipe on phone. Builds on existing Undo toasts. (S)
- **4.3 Deadline clarity:** consistent "Closes Thu Dec 4, 2:00 PM (in 2 days 5 h)" everywhere with colour + text (not colour alone), precision badge for date-only closings, calendar links on every card. (S)
- **4.4 Source-health at a glance:** traffic-light strip on Today ("7 of 9 sources healthy; BC Bid alerts: last mail 3 h ago"), each item deep-links to the fix. (S)
- **4.5 Application page simplification:** 798-line page → stepper with a persistent "what's left" panel; collapse advanced items. Split the component (see 5.2). (M)
- **4.6 First-run and empty states re-check** against the real alert flow (the biggest setup hurdle): a guided "Connect your alerts" wizard with copy-paste filter text for Gmail, test-mail button, and a progress checklist that persists. (M)
- **4.7 Plain-language pass** on every user-facing string, glossary links on jargon (bonding, RFQ vs RFP, addendum), reading-level check. (S)
- **4.8 Notifications:** daily digest e-mail and optional browser/PWA notification for "closes within 24 h and not submitted" and "bid changed"; quiet hours. (M)
- **4.9 Accessibility regression gate:** keep axe 0 violations and Lighthouse targets as a script in `release-readiness`. (S)

### Phase 5 — Refactor & test health (≈ 3 days, interleaved with the above)
- **5.1 Split `db/store.ts` (1244 lines)** into repositories (opportunities, applications, sources, settings, runs/events) behind the existing Database wrapper; no behaviour change; tests stay green at each step. (M)
- **5.2 Split `ApplicationDetail.tsx`, `Settings.tsx`, `Dashboard.tsx`** into step/section components; move shared form pieces to `components/`. (M)
- **5.3 `pipeline/run.ts` (703)**: separate stages (fetch → upsert → detail → documents → analyse → draft → send → housekeeping) into small functions with a typed stage result; makes 2.2 and 2.3 easier. (M)
- **5.4 Mock/real API parity test:** a test that fails when `src/web/mock.ts` and `contracts.ts` drift (route list, response shapes via the shared zod schemas); `mock.ts` (1171 lines) split by area. (S)
- **5.5 Integration tests** for: alert-inbox failure, scheduler overlap, crash-while-sending, addendum detected mid-application, timezone boundary on closing time. (M)
- **5.6 Remove or hide what the beta scope no longer uses only after checking** (dead routes, unused schema fields); keep server support noted as decided. (S)

### Phase 6 — Release readiness (≈ 1–2 days)
Run `release-readiness`: security (auth default, CSRF/CSP, secrets never returned), backups of the SQLite file (a one-click export and scheduled copy), Docker image run test, README honest-limits section updated with the coverage table from 1.5, versioning/changelog.

---

## 4. What to add, remove, change (summary)

**Add:** alert parsers proven on real mail; watchdog alarms; change/addendum detection; manual lead entry; buyer-watch memory; outcome tracking and win rate; compliance matrix; final QA gate; price sheet; answers library; daily digest; decision-queue Today.
**Change:** Today page priorities; deadline display; Application page flow; scoring tuned from a golden set and user reasons; setup flow focused on alert inbox.
**Refine:** dedupe transparency; source health wording; copy/glossary.
**Remove / avoid:** duplicated stats on Today; any feature that needs portal logins, scraping behind bot checks, or an LLM (stays out by decision); fully automatic mode stays hidden in beta; do not add a source editor back to the beta UI.

## 5. Inspiration worth borrowing (idea only)
- BidPrime/GovWin: saved-search "profiles" and a daily digest ordered by closing date → 4.1, 4.8.
- Loopio: answer library and reviewer checklist → 3.4, 3.7.
- Jobber/LMN: line-item quote with margin → 3.6.
- Pipedrive: stage board with win/loss reason → 3.3.
- Linear/Superhuman: keyboard triage and instant undo → 4.2.

## 6. Risks and open questions
1. Real alert e-mail samples are required for 2.1 — **needed from the user.**
2. Network access to bid hosts is blocked in the cloud environment (user declined adding www.crd.ca / www.oakbay.ca); 1.4, 1.5 verification and 2.4 need a session on the user's machine or those hosts allowed.
3. Which mail provider receives alerts (Gmail assumed).
4. Anything in 3.5/4.8 that sends mail stays opt-in; defaults unchanged.
5. Effort total ≈ 17–20 working days; if time is short, do in this order: 1.1–1.3, 2.1, 2.2, 2.3, 4.1, 3.5, 3.1, 5.1/5.3.

## 7. Definition of done
- All tests plus new ones pass; typecheck and build clean; axe 0 violations; Lighthouse mobile ≥ 90.
- Every enabled source and the alert inbox shows a truthful health line and fails loudly.
- A bid whose closing date or documents change is flagged before it can be sent.
- Golden-set precision/recall recorded in this file, with a before/after.
- CLAUDE.md "Done" and "Remaining work" updated; changes committed and pushed on `ccr-4278a4d3-xh1cgu`.

## Findings
### 1.2 Static health (2026-12-01)
- Build OK (largest JS chunk 258 kB, 79 kB gzip); `npm audit --omit=dev`: 0 vulnerabilities; typecheck clean.
- Only unused-variable hits: `$` in `sources/alerts/parse.ts:97` and `sources/extract.ts:29` (cosmetic).
- Patch-level updates available (nodemailer 10.6.2, mailparser 3.15.1, imapflow 2.12.2, vite 8.4.0, vitest 5.1.2, smtp-server 3.21.8, fastify static/multipart). Major: unpdf 2.x, @fastify/static 11, pdfkit 0.21 — defer; test PDF reading first.

### 1.3 Defects found by reading
- **D1 (fixed, test added):** `linkDuplicate` treated a matching reference number as decisive with no date check, so a buyer reusing a reference for the yearly re-tender merged the new bid into last year's closed notice and hid it. Now a reference match also needs closings within 6 months (or unknown).
- **D2 (open → Phase 3.1):** scores saturate. In the demo data 12 suitable bids score 91–100 (seven of them 98–100) and every unsuitable bid is capped at exactly 39, so the number cannot rank the list or show "how good" a bid is. Fix with a calibrated golden set: spread the weights so the top is rare, keep reasons, and show a band (Strong / Good / Possible) beside the number.
- **D3 (low, note only):** all-numeric dates such as `04/12/2026` return no date (safe, but the closing shows "not stated"). `12:00 midnight` is read as noon (earlier, so the cautious direction). Both are covered by the existing "check the notice" wording; add tests when 2.1 brings real samples.
- Date parsing checked on 18 phrasings (PST/PDT words, ISO offsets, "local time", noon, 24 h, closing vs site-meeting vs addendum): correct, and an addendum "closing extended to…" beats "previously…".
- Reviewed and found sound: crash recovery of `sending` rows (run.ts:124), scheduler overlap/arming (scheduler.ts), cross-source-only dedupe.

### 1.1 Demo-mode browser pass (2026-12-01)
- 9 routes x phone (390) / desktop (1280) x light / dark: **0 console errors or warnings, 0 failed requests, 0 horizontal overflow**; every route loads in under 1 s.
- UX observations feeding Phase 4: (a) Today puts the automation explainer and six stat tiles above the setup list and the actual bids, so the "what do I do now" answer is below the fold (4.1); (b) the Opportunities phone card gives a long title three lines plus meta, so only ~2 bids fit per screen (tighten, 4.1/4.3); (c) 99/100 on every card says nothing (D2); (d) "Next check: this minute" reads oddly right after a run (copy, 4.7).
- Still to do in Phase 1: 1.5 coverage inventory (needs the network/host decision), 1.4 vendor check (needs network).
