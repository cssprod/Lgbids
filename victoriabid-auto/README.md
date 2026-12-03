# VictoriaBid Auto

Automated bid finding, go/no-go scoring, pricing and proposal drafting for groundskeeping and landscaping contractors in Greater Victoria, BC (CRD).

**Autonomous until final approval.** A background worker collects tenders, reads the RFP documents, scores every notice 0–100, and for anything at or above your threshold builds a complete draft bid package: pricing sheet, proposal letter and compliance packet. You open the **Approval Queue**, review, and press **Approve & Finalize Bid**. Nothing is sent or uploaded without that click.

## Run it

```bash
npm install
npx prisma db push
npm run dev
```

Open http://127.0.0.1:3000 (the app listens on this computer only; see *Run on a server* to open it up safely). About two seconds after start-up the first check runs and the queue fills with **sample tenders** (invented documents from real Greater Victoria buyers, labelled "Sample") under a **sample company profile**. Replace the profile with your own in *Company Profile & Rules* and turn the sample source off.

Requires Node.js 22+. No database server, no API keys. Everything optional is listed in `.env.example`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Web app + scheduler (one process) |
| `npm run build && npm start` | Production build |
| `npm run worker` | Scheduler alone (use with `DISABLE_IN_APP_SCHEDULER=1` on the web process) |
| `npm run ingest` | One check now, printed as a ranked table |
| `npm test` | Engine tests (extraction, scoring, pricing, compliance, letter, alert e-mails) |

## The three views

1. **Approval Queue** (`/`): ranked cards with fit score, bid price, margin, live deadline countdown, site-meeting and compliance badges, and **Review & Approve**. Below: tenders under your threshold, each with its main reason and a **Prepare package anyway** button, plus passed bids with Undo.
2. **Bid Package Inspector** (`/bids/[id]`): split screen. *Left:* the extracted RFP (reference, closing, submission method, term, sites, area), mandatory site-meeting alert, the score broken down with reasons, compliance status with addendum acknowledgements, the extracted scope, and document upload (adding a PDF re-reads it and re-prices). *Right:* editable pricing (crew, crew-hours per visit, visits, materials, margin slider) and the editable proposal letter (autosaves). *Bottom bar:* **Approve & Finalize Bid** (locks the package, produces the final PDF and ZIP, e-mails it when the bid is e-mail-submitted and SMTP is set up) and **Pass / Archive**.
3. **Company Profile & Rules** (`/profile`): company details, crew rates, overhead, target margin, escalation, yard location, service radius, drive limit, auto-draft threshold, services, certifications, equipment, insurance, safety and environmental text, master compliance PDFs with expiry dates, and every source with its health and a **Test** button.

## How the automation works

```
sources ──► keyword + CPV/UNSPSC filter ──► document extraction ──► scoring (0–100)
                                                                         │ ≥ threshold, no blockers
                                                                         ▼
                              Approval Queue ◄── draft package: pricing + letter + compliance
```

All engine code is plain TypeScript in `src/lib`, independent of the UI:

| File | Role |
| --- | --- |
| `connectors/` | `sample.ts` (seed data), `web.ts` (RSS feeds, municipal bid pages), `alerts.ts` (BC Bid / Bonfire / CivicInfo alert e-mails), `http.ts` (robots.txt, rate limit, bot-check detection), `registry.ts` (built-in sources) |
| `keywords.ts` | Groundskeeping, turf, landscaping, arboriculture, invasive species, irrigation and snow/salting keywords; CPV and UNSPSC codes; exclusions (janitorial, paving...) |
| `extract.ts` | RFP/addendum text → `ExtractedRfp` JSON: scope items with acreage and visits, site meeting date and whether it is mandatory, closing time, submission method, term and option years, WorkSafeBC / CGL amount / pesticide / arborist / bucket-truck / bond gates, addenda |
| `ai/` | Optional Claude reader with the prompt templates (`prompts.ts`); same output schema, falls back to the rules on any failure |
| `scoring.ts` | Geography 25 (drive time from your yard), capability 30 (certifications, equipment, insurance, services), contract value 25 (multi-year and annual value), timeline 20. **No-go** when the deadline is under 48 hours or a mandatory site meeting has passed |
| `pricing.ts` | Production rates per activity → crew size, labour hours, lead premium, equipment overhead, materials, travel from the yard, overhead %, target margin, yearly escalation, April–October vs November–March split |
| `letter.ts` | Cover and proposal letter addressed to the buyer, quoting the reference number and sites, the seasonal plan, IPM and pesticide restrictions, safety and insurance, price and acknowledged addenda |
| `compliance.ts` | Checklist from the RFP's gates, your profile and your stored documents (missing, expired, expiring before closing), addenda and site meeting |
| `pipeline.ts` | The run: fetch → filter → upsert → extract → score → auto-draft; expires closed tenders; re-scores when your profile changes |
| `output.ts`, `approve.ts`, `email.ts` | Final PDF (letter, pricing sheet, compliance summary, your compliance PDFs merged in), ZIP (PDF, pricing CSV, original documents, submission instructions, extracted JSON), approval lock, SMTP send |

The database schema is `prisma/schema.prisma` (SQLite by default; change the provider and `DATABASE_URL` for PostgreSQL).

## Sources: what is read, and how

| Source | How |
| --- | --- |
| District of Saanich | Public RSS feed (on) |
| Township of Esquimalt | Public bids page (on) |
| District of Oak Bay | Bids page (off until checked against the live page) |
| BC Bid (incl. SD61, SD62, SD63, Island Health, Oak Bay) | **Alert e-mails.** BC Bid has a browser check and is never read directly |
| Bonfire portals (Victoria, Saanich, Central/North Saanich, UVic) | **Alert e-mails.** Bonfire's robots.txt disallows automated reading |
| CivicInfo BC (Langford, Colwood, Sooke, View Royal...) | **Alert e-mails.** Its website has a Cloudflare bot check and is never read |
| CanadaBuys (federal: DND Esquimalt, Parks Canada, PSPC...) | **Alert e-mails.** Closing times without a zone are read as Eastern (the earlier, safer reading) |
| MERX | **Alert e-mails.** The site needs a login and is never read |

### Addenda

An alert that announces an addendum ("Addendum No. 2 has been issued for ...") is attached to the bid it amends (matched by reference number, else by title and buyer), never added as a separate bid. The package gains a blocking "Addendum No. 2 acknowledged" item, and you get a notice e-mail. If you had already approved the bid and it has not gone out yet, the package is re-opened for a fresh approval. If it had already been sent or submitted, the notice tells you to check whether the buyer needs a revised bid. The alert carries only the announcement: download the addendum from the portal and add it in the Inspector so its changes are read.

### Alert e-mails, hands-free

Set `IMAP_URL` and every run reads new BC Bid / Bonfire / CivicInfo alerts straight from your mailbox:

```bash
# Gmail: turn on 2-step verification, create an app password, and use it here (not your normal password).
IMAP_URL="imaps://you%40gmail.com:abcd%20efgh%20ijkl%20mnop@imap.gmail.com:993"
IMAP_FOLDER="Bid alerts"      # optional: a folder or Gmail label (default INBOX)
IMAP_LOOKBACK_DAYS=14          # optional: how far back the first run looks
```

The folder is opened **read-only**: nothing is marked as read, moved or deleted, and only messages whose sender mentions BC Bid, Bonfire/Euna, CivicInfo, CanadaBuys or MERX are downloaded. The app remembers the last message it read, so each alert is processed once. *Test* on the Profile page signs in and counts the alerts it can see.

Without a mailbox, save alert e-mails as `.eml` files into `alerts-inbox/` (or set `ALERTS_DIR`); both can be used together. Each run files them under the right buyer (SD61, UVic, Island Health...) and moves them to `alerts-inbox/processed/`. Links in the e-mails are never opened. Portal notices arrive without documents: download the RFP from the portal and add it in the Inspector; it is read and the package re-priced straight away.

VictoriaBid Auto never logs into portals, never works around robots.txt or bot checks, and never uploads to a portal for you. Portal and hard-copy bids are approved into a ready-to-upload package with step-by-step instructions.

## Being told when it needs you

With `SMTP_URL` set, every check ends with at most one notice e-mail to you (the profile e-mail, or `NOTIFY_EMAIL`), listing only what is new since the last one:

- new bid packages ready for your approval;
- bids closing within 72 hours that you have not approved;
- approved bids not yet submitted, 48 hours before closing (portal and hard-copy bids, and e-mail bids not sent);
- mandatory site meetings in the next 72 hours.

If a source has been failing for 6 hours or more (a feed down, the mailbox password changed), the e-mail says so at the top, once per outage, because a silent failure means missed bids.

Each notice is sent once per bid. Nothing goes out while the profile still has the sample address, and sample tenders are never included. Set `APP_URL` to put a link to each bid in the e-mail, or `NOTIFY=off` to stop them. *Send test e-mail* on the Profile page checks the set-up. These e-mails go only to you; nothing is sent to a buyer until you approve.

## Run on a server

With no password the app is open to anyone who can reach it, so it listens on `127.0.0.1` only. To use it from other devices or host it, set `APP_PASSWORD`: every page, download and action then needs a sign-in (30-day cookie; changing the password signs everyone out).

**Docker** (database and alert folder live in the `/data` volume; the container refuses to start without `APP_PASSWORD`):

```bash
docker build -t victoriabid-auto .
docker run -d --name victoriabid -p 3000:3000 \
  -e APP_PASSWORD='choose-a-long-password' \
  -e IMAP_URL='imaps://...' -e SMTP_URL='smtps://...' -e SMTP_FROM='Your Company <you@gmail.com>' \
  -v victoriabid-data:/data --restart unless-stopped victoriabid-auto
```

Put it behind HTTPS (Caddy, nginx, or your host's proxy) before using it over the internet; the sign-in cookie is marked secure when the proxy sends `X-Forwarded-Proto: https` (or set `COOKIE_SECURE=1`). Back up the volume (`/data/victoriabid.db`) like any other business record.

**Backups.** Every night at 2:17 am (and at start-up if the last copy is over a day old) the database is copied to a `backups` folder next to it (`/data/backups` in Docker), keeping the newest 14. The Profile page shows the last backup and has *Back up now*. Copy that folder off the machine too (cloud drive, USB); a copy on the same disk does not survive a disk failure. To restore, stop the app and replace the database file with a backup. `BACKUP_DIR`, `BACKUP_KEEP` and `BACKUP_CRON` (or `off`) change this.

**Without Docker:** `npm run build`, then `APP_PASSWORD=... npx next start -H 0.0.0.0`.

## Honest limits

- Pricing uses general production rates (crew-hours per acre or per item) tuned for the region. They are a starting point: check the crew-hours column the first few times and adjust your rates in the profile.
- The rule-based reader handles typical municipal RFP wording. Unusual layouts, scanned PDFs (no text layer) and tables may be missed; the Inspector shows exactly what was extracted, and the optional AI reader (`AI_EXTRACTION=1` + `ANTHROPIC_API_KEY`) handles harder documents. RFP text is sent to the Claude API only when you turn that on.
- Letters state only what your profile says. Leave a field blank and it stays out of the letter.
- Drive times are estimated from municipality centres, not routed.
- Portal alert e-mails carry a title, buyer, reference and closing date, not the documents, so those bids are scored on less information until you add the RFP in the Inspector.
