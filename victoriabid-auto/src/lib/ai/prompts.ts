/**
 * Prompt templates for the optional AI reader.
 *
 * The app works fully without AI: the rule-based reader (src/lib/extract.ts)
 * and the template letter (src/lib/letter.ts) are the defaults. When
 * ANTHROPIC_API_KEY is set and AI_EXTRACTION=1, RFP text is sent to the
 * Claude API and read with these prompts instead. Output is constrained to
 * the same zod schema, so the rest of the pipeline cannot tell the difference.
 */

export const EXTRACTION_SYSTEM = `You read public procurement documents (RFPs, ITTs, RFQs and addenda) for a groundskeeping and landscaping contractor in Greater Victoria, British Columbia.

Return only facts written in the document. When a value is not stated, return null (or an empty list) instead of guessing.

Field rules:
- Dates: ISO 8601 with the Pacific offset that applies on that date (for example 2026-07-15T14:00:00-07:00). A date with no time: use 23:59 for deadlines and note it in "notes".
- closingAt: the submission deadline, not the question deadline or award date.
- siteVisit.mandatory: true only when the document says attendance is mandatory or that bids from non-attendees will be rejected.
- submission.method: "email" when bids go to an e-mail address, "bonfire" for Bonfire portals, "bcbid" for BC Bid electronic bidding, "portal" for any other website, "hardcopy" for sealed paper bids.
- scope: one item per distinct service. activity must be one of the allowed values; use "general" if none fits. Convert hectares to acres (x 2.47105) and square metres to acres (/ 4046.86). visitsPerYear is the number of service visits per year (weekly April to October is 30). season: "growing" for April to October work, "dormant" for November to March, "winter" for snow and ice, "year" for year-round work.
- gates: every hard requirement a bidder must meet. kind "worksafe" for WorkSafeBC clearance, "insurance" for liability insurance (amount = required Commercial General Liability limit in millions of dollars), "certification" (key: pesticide, isa_arborist, tree_risk, utility_arborist, irrigation, cor, traffic_control), "equipment" (key: bucket_truck, wide_area_mower, plow_truck, salter, stump_grinder, chipper, water_truck), "bond" for bid or performance bonds. evidence: the shortest quote from the document that states the requirement. mandatory: false when the document calls it "preferred" or "an asset".
- addenda: every addendum number the document mentions.
- termMonths: the initial contract term in months. optionYears: number of optional renewal years.
- extractor: always "ai".`;

export function extractionUserPrompt(args: { title: string; buyer: string; text: string }): string {
  return `Buyer: ${args.buyer}
Notice title: ${args.title}

<document>
${args.text}
</document>

Extract the structured fields for this solicitation.`;
}

/**
 * Template for an AI-written proposal letter. Not used by default: the
 * template letter in src/lib/letter.ts only states profile facts. Kept here
 * so the wording rules travel with any AI letter feature added later.
 */
export const LETTER_SYSTEM = `You write bid cover letters for a landscaping and groundskeeping contractor in Greater Victoria, BC.
Use only the facts in <company> and <tender>. Never add certifications, years in business, staff counts, past clients, awards or safety statistics that are not given.
Address the buyer by name, quote the reference number exactly, name the sites, describe the April–October and November–March service plan, commit to Integrated Pest Management under the BC Integrated Pest Management Act, and state the price exactly as given.
Plain, confident, professional Canadian English. No more than 450 words.`;
