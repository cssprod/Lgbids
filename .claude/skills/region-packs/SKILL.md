---
name: region-packs
description: Make region (Greater Victoria → Island → BC → Canada) and industry (landscaping → other trades) into data packs instead of code, and keep v1 Greater Victoria correct. Use when touching sources, place names, service lexicon, alert parsers, region defaults or when preparing v2–v5.
---

# Region and industry packs

Release ladder (user decision 2026-12-01): v1 Greater Victoria only (owner-only beta) → v2 Vancouver Island → v3 BC → v4 Canada → v5 other industries. v1 must not hard-wire anything that blocks v2–v5.

## Pack = signed data, not code
- **Region pack:** sources (id, kind, config, notes, default on/off), place names and municipality aliases, area assessment rules, buyer names (`organizationKey` inputs), time-zone default, alert-sender list and parser rules.
- **Industry pack:** service lexicon and masks, search queries, bid-type words, default services list, wording for generated bids (facts still come only from the profile).
- Files are versioned JSON (zod-validated in `src/shared`), signed (Ed25519) for updates, with a `minAppVersion`. A bad or unsigned pack is rejected and the previous one kept.

## Steps for any change
1. Find hard-coded Victoria/landscaping assumptions: `defaultRegion()` and `assessArea` in `matching/geo.ts`, lexicon/`DEFAULT_SEARCH_QUERIES` in `matching/relevance.ts`, `DEFAULT_SOURCES` in `sources/registry.ts`, mock sources in `src/web/mock.ts` (keep in step), UI copy mentioning Victoria.
2. Move them behind a pack loader with the current Victoria/landscaping data as the built-in v1 pack; tests must give identical results (the 255 existing tests are the guard).
3. A new region adds a pack and fixtures only; it needs the live-source check (`live-sources` skill) and honest coverage notes per buyer: read directly, via alert e-mail, or not covered.
4. Never work around robots.txt or bot checks; BC Bid/Bonfire/CanadaBuys/CivicInfo come via the user's own alert e-mails.
5. UI shows which pack and pack version is active and what it covers (Sources page + onboarding step "Region").
