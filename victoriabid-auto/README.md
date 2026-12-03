# VictoriaBid Auto

Automated bid finding, go/no-go scoring, pricing and proposal drafting for groundskeeping and landscaping contractors in Greater Victoria, BC (CRD).

**Autonomous until final approval.** A background worker collects tenders, reads the RFP documents, scores every notice 0–100, and for anything at or above your threshold builds a complete draft bid package: pricing sheet, proposal letter and compliance packet. You open the **Approval Queue**, review, and press **Approve & Finalize Bid**. Nothing is sent or uploaded without that click.

## Run it

```bash
npm install
npx prisma db push
npm run dev
```

Open http://localhost:3000. About two seconds after start-up the first check runs and the queue fills with **sample tenders** (invented documents from real Greater Victoria buyers, labelled "Sample") under a **sample company profile**. Replace the profile with your own in *Company Profile & Rules* and turn the sample source off.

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
| CivicInfo BC (Langford, Colwood, Sooke, View Royal...) | Off: Cloudflare bot check. Subscribe to its e-mail notices and use the alerts inbox |

Save alert e-mails as `.eml` files into `alerts-inbox/` (or set `ALERTS_DIR`). Each run files them under the right buyer (SD61, UVic, Island Health...) and moves them to `alerts-inbox/processed/`. Links in the e-mails are never opened. Portal notices arrive without documents: download the RFP from the portal and add it in the Inspector; it is read and the package re-priced straight away.

VictoriaBid Auto never logs into portals, never works around robots.txt or bot checks, and never uploads to a portal for you. Portal and hard-copy bids are approved into a ready-to-upload package with step-by-step instructions.

## Honest limits

- Pricing uses general production rates (crew-hours per acre or per item) tuned for the region. They are a starting point: check the crew-hours column the first few times and adjust your rates in the profile.
- The rule-based reader handles typical municipal RFP wording. Unusual layouts, scanned PDFs (no text layer) and tables may be missed; the Inspector shows exactly what was extracted, and the optional AI reader (`AI_EXTRACTION=1` + `ANTHROPIC_API_KEY`) handles harder documents. RFP text is sent to the Claude API only when you turn that on.
- Letters state only what your profile says. Leave a field blank and it stays out of the letter.
- Drive times are estimated from municipality centres, not routed.
