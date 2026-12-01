---
name: commercial-release
description: Everything needed to sell EBGW as a downloadable product — offline licence keys and trial, code signing, auto-update, storefront and checkout through a merchant of record, legal documents, support, marketing claims and ad tests. Use when asked about pricing, licensing, selling, launch, marketplaces, advertising or legal wording.
---

# Commercial release (after the owner-only v1 beta proves the product)

Decided: product name Early Bids Get Work (EBGW); one-time price with 12 months of app + pack updates, optional yearly renewal (amounts to be tested, hypothesis CAD 149–199 / 59–79); Windows first, macOS second. Not needed for the personal beta.

## Licensing (offline, no vendor backend in the app)
Signed token (Ed25519, public key in the app): name, e-mail, edition, issued, updatesUntil. Verified offline; trial 14 days or capped (discovery on, package/send locked). Private key lives only with the seller (CI secret / offline), never in the repo or the app. After renewal lapses the app keeps working with the last pack.

## Signing and updates
Windows signing certificate or cloud signing; Apple Developer ID + notarisation for macOS; signed releases + packs on static hosting; electron-updater. Request credentials with `request_credential`; never commit them.

## Selling
Merchant of record (Paddle / Lemon Squeezy or similar) for tax and invoices; own landing site first, marketplaces later; app stores not at first. Storefront page: headline, 60-second video, screenshots (light/dark), browser preview (the prototype, reskinned), honest coverage table, pricing, FAQ, refund, requirements, support e-mail.

## Claims and legal (a lawyer must review; not legal advice)
- Honest claims only: "finds bids from the sources you connect and prepares your reply for approval". No guaranteed wins or "all BC Bid listings".
- Nominative use of BC Bid, Bonfire, CanadaBuys, CivicInfo; no logos or "official/integrated" wording.
- EULA, privacy policy (local-only, no telemetry by default), terms/refund, disclaimer (user reviews and owns every submission), CASL note (sends only replies to published solicitations, approval default), third-party licence notices in About.

## Validation before spend
Landing page + waitlist and a small ad test first; track click-to-signup and search terms; analytics on the site only, none in the app. Channels to test: search ads on intent terms, trade associations and forums, LinkedIn, tutorial video, bid-writing consultants.

## Support
support mailbox, FAQ from Help content, in-app "Export diagnostics" (redacted), changelog, first response within one business day.
