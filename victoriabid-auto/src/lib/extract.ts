import { dateAfterLabel, parseLocalDate } from "./dates";
import type { Activity, ComplianceGate, ExtractedRfp, ScopeItem, Season, SubmissionMethod } from "./types";

/**
 * Rule-based reader that turns RFP / addendum text into structured JSON.
 * It is deterministic and offline. An optional AI reader (src/lib/ai) can
 * replace it when an API key is configured; both produce the same schema.
 */

const ACTIVITY_WORDS: [Activity, RegExp, Season][] = [
  ["snow_standby", /snow (?:and ice )?(?:standby|on[- ]call)|standby for snow|winter standby/i, "winter"],
  ["snow_event", /snow (?:clearing|removal|plow|plough)|salting|de-?icing|sanding/i, "winter"],
  ["leaf_cleanup", /leaf (?:collection|clean[- ]?up|removal)|fall clean[- ]?up|leaves/i, "dormant"],
  ["mowing", /mow|turf cutting|grass cutting|sports? fields?|lawn/i, "growing"],
  ["bed_maintenance", /shrub beds?|planting beds?|garden beds?|bed maintenance|weeding|mulch|planters?/i, "growing"],
  ["trimming", /trim(?:ming)?|edging|line trimming|string trimming/i, "growing"],
  ["litter", /litter|garbage (?:pick|collection)|waste receptacle/i, "year"],
  ["pruning", /prun(?:e|ing)|hedge/i, "dormant"],
  ["tree_work", /tree (?:removal|work|planting|felling)|stump|arborist|hazard tree/i, "year"],
  ["planting", /\bplant(?:ing)?\b[^.]{0,30}\b(?:trees|shrubs|annuals|perennials|plants)\b|annual displays?/i, "growing"],
  ["invasive_removal", /invasive|scotch broom|english ivy|blackberry|knotweed|daphne/i, "growing"],
  ["irrigation_service", /irrigation|sprinkler|backflow/i, "growing"],
];

const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = (s: string) => WORD_NUMBERS[s.toLowerCase()] ?? Number(s.replace(/,/g, ""));

function acresIn(text: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*(acres?|ac\b|hectares?|ha\b|m2|m²|sq\.? ?m|square met(?:re|er)s?)/i.exec(text);
  if (!m) return null;
  const n = num(m[1]);
  const unit = m[2].toLowerCase();
  if (unit.startsWith("ac")) return n;
  if (unit.startsWith("h")) return round(n * 2.47105);
  return round(n / 4046.86);
}

function countIn(text: string, activity: Activity): number | null {
  const unit = activity === "planting" ? "(?:plants?|shrubs?|trees?)" : activity === "tree_work" || activity === "pruning" ? "trees?" : activity === "snow_event" ? "(?:events?|call[- ]?outs?)" : "(?:sites?|locations?|controllers?|zones?|receptacles?|bins|parks|schools)";
  const m = new RegExp(`(\\d+)\\s*(?:[a-z-]+\\s+)?${unit}\\b`, "i").exec(text);
  return m ? Number(m[1]) : null;
}

function visitsIn(text: string, season: Season): number | null {
  const t = text.toLowerCase();
  const explicit = /(\d+)\s*(?:visits|cuts|times|cycles|services|clean[- ]?ups|rounds)\b/.exec(t);
  if (explicit) return Number(explicit[1]);
  const weeks = season === "growing" ? 30 : season === "dormant" || season === "winter" ? 21 : 52;
  if (/twice (?:a|per) week|2x weekly/.test(t)) return weeks * 2;
  if (/twice (?:a|per) month|semi-?monthly/.test(t)) return Math.round((weeks / 4.3) * 2);
  if (/bi-?weekly|every (?:two|2) weeks|fortnightly/.test(t)) return Math.round(weeks / 2);
  if (/weekly|once (?:a|per) week|every week/.test(t)) return weeks;
  if (/monthly|once (?:a|per) month/.test(t)) return Math.round(weeks / 4.3);
  if (/quarterly/.test(t)) return 4;
  if (/twice (?:a|per) (?:year|season)|semi-annual|spring and fall/.test(t)) return 2;
  if (/annual(?:ly)?|once (?:a|per) year/.test(t)) return 1;
  return null;
}

function round(n: number, places = 2) {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

/** Splits text into scope-sized pieces: bullet lines, then sentences. */
const NOT_SCOPE = /^(?:equipment|insurance|safety|term|budget|estimated|commercial general|certified|work must|all removed|proponents?|the proponent|the contractor must|bidders?|tenders?|quotations?|closing|submit)\b/i;

function scopeLines(text: string): string[] {
  const start = text.search(/scope of (?:work|services)|services required|work includes|the work consists/i);
  let region = text;
  if (start >= 0) {
    // The scope section ends at the first blank line after its first item.
    const after = text.slice(start);
    const firstItem = after.search(/\n\s*(?:[-•*]|\d+[.)])\s+/);
    const end = after.slice(Math.max(firstItem, 0) + 1).search(/\n\s*\n/);
    region = end >= 0 ? after.slice(0, Math.max(firstItem, 0) + 1 + end) : after.slice(0, 4000);
  }
  return region
    .split(/\n|(?<=\.)\s+(?=[A-Z])/)
    .map((l) => l.replace(/^[\s•\-*\d.)]+/, "").trim())
    .filter((l) => l.length > 8 && l.length < 400)
    .filter((l) => !NOT_SCOPE.test(l))
    // Requirement sentences ("an arborist is an asset") are gates, not scope, unless they give a quantity.
    .filter((l) => !/\b(?:required|must|asset|preferred)\b/i.test(l) || /\d/.test(l) && /acre|hectare|visit|weekly|per year|times/i.test(l));
}

function extractScope(text: string): ScopeItem[] {
  const items: ScopeItem[] = [];
  const seen = new Set<string>();
  for (const line of scopeLines(text)) {
    const hit = ACTIVITY_WORDS.find(([, re]) => re.test(line));
    if (!hit) continue;
    const [activity, , season] = hit;
    const key = `${activity}:${line.slice(0, 60)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      activity,
      description: line.replace(/\s+/g, " ").slice(0, 220),
      acres: acresIn(line),
      count: countIn(line, activity),
      visitsPerYear: visitsIn(line, season),
      season,
    });
    if (items.length >= 14) break;
  }
  return items;
}

function extractSubmission(text: string): ExtractedRfp["submission"] {
  const t = text.toLowerCase();
  const emailMatch = /(?:submi\w+|send|e-?mail(?:ed)?)[^.\n]{0,80}?([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i.exec(text);
  let method: SubmissionMethod = "unknown";
  let detail: string | null = null;
  if (/bonfire/.test(t)) { method = "bonfire"; detail = "Upload through the buyer's Bonfire portal."; }
  else if (/bc ?bid/.test(t) && /electronic|e-?bid|upload|submit/.test(t)) { method = "bcbid"; detail = "Electronic submission through BC Bid."; }
  else if (emailMatch) { method = "email"; detail = `E-mail submission to ${emailMatch[1]}.`; }
  else if (/sealed envelope|hard ?copy|delivered (?:by hand )?to|courier/.test(t)) { method = "hardcopy"; detail = "Sealed hard-copy submission."; }
  else if (/portal|upload/.test(t)) { method = "portal"; detail = "Upload through the buyer's online portal."; }
  return { method, email: method === "email" && emailMatch ? emailMatch[1].toLowerCase() : null, detail };
}

function extractGates(text: string): ComplianceGate[] {
  const gates: ComplianceGate[] = [];
  const t = text;
  const snippet = (m: RegExpExecArray) => t.slice(Math.max(0, m.index - 40), m.index + m[0].length + 60).replace(/\s+/g, " ").trim();
  let m: RegExpExecArray | null;
  if ((m = /worksafe ?bc/i.exec(t))) gates.push({ kind: "worksafe", key: "worksafe", label: "WorkSafeBC clearance letter (account in good standing)", amount: null, mandatory: true, evidence: snippet(m) });
  if ((m = /(?:commercial )?general liability[^.]{0,120}?\$\s?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(million|m\b)?/i.exec(t))) {
    const raw = Number(m[1].replace(/,/g, ""));
    const millions = m[2] ? raw : raw / 1_000_000;
    gates.push({ kind: "insurance", key: "cgl", label: `Commercial General Liability insurance of at least $${millions}M`, amount: millions, mandatory: true, evidence: snippet(m) });
  }
  const certs: [string, RegExp, string][] = [
    ["pesticide", /pesticide applicator|pesticide use (?:licen[cs]e|certificate)/i, "BC Pesticide Applicator Certificate"],
    ["isa_arborist", /isa[- ]certified|certified arborist/i, "ISA Certified Arborist on the crew"],
    ["tree_risk", /traq|tree risk assess/i, "Tree Risk Assessment Qualification (TRAQ)"],
    ["utility_arborist", /utility arborist|near (?:energi[sz]ed |overhead |power ?)lines/i, "Utility arborist qualification (work near power lines)"],
    ["irrigation", /certified irrigation|iiabc/i, "Certified irrigation technician"],
    ["cor", /\bcor\b|certificate of recognition/i, "Certificate of Recognition (COR) safety program"],
    ["traffic_control", /traffic control person|\btcp\b|traffic management plan/i, "Traffic control persons"],
  ];
  for (const [key, re, label] of certs) {
    if ((m = re.exec(t))) gates.push({ kind: "certification", key, label, amount: null, mandatory: !/preferred|an asset|is an asset/i.test(snippet(m)), evidence: snippet(m) });
  }
  const equipment: [string, RegExp, string][] = [
    ["bucket_truck", /bucket truck|aerial (?:lift|device)/i, "Bucket truck / aerial lift"],
    ["wide_area_mower", /wide[- ]area mower|(?:11|15|16)[- ]?(?:ft|foot) mower|gang mower/i, "Wide-area mower"],
    ["plow_truck", /plow truck|plough truck|truck[- ]mounted plow/i, "Plow truck"],
    ["salter", /salt(?:er| spreader)|sand(?:er| spreader)/i, "Salt / sand spreader"],
    ["stump_grinder", /stump grind/i, "Stump grinder"],
    ["chipper", /chipper/i, "Brush chipper"],
    ["water_truck", /water truck|watering truck/i, "Water truck"],
  ];
  for (const [key, re, label] of equipment) {
    if ((m = re.exec(t))) gates.push({ kind: "equipment", key, label, amount: null, mandatory: /must|required|shall|minimum/i.test(snippet(m)), evidence: snippet(m) });
  }
  if ((m = /bid (?:bond|security)|performance bond|labou?r and material (?:payment )?bond/i.exec(t))) {
    gates.push({ kind: "bond", key: "bond", label: m[0].replace(/^\w/, (c) => c.toUpperCase()), amount: null, mandatory: true, evidence: snippet(m) });
  }
  return gates;
}

function extractTerm(text: string): { termMonths: number | null; optionYears: number | null } {
  let termMonths: number | null = null;
  const years = /(?:term|contract)[^.]{0,60}?\b(one|two|three|four|five|\d)\s*(?:\(\d\)\s*)?[- ]?years?/i.exec(text) ?? /\b(one|two|three|four|five|\d)\s*(?:\(\d\)\s*)?[- ]?year (?:term|contract|agreement)/i.exec(text);
  if (years) termMonths = num(years[1]) * 12;
  const months = /(?:term|contract)[^.]{0,60}?\b(\d{1,2})\s*months?/i.exec(text);
  if (!termMonths && months) termMonths = Number(months[1]);
  const opt = /option(?:al)? (?:to (?:renew|extend)|renewal|extension)[^.]{0,40}?\b(one|two|three|four|five|\d)\s*(?:\(\d\)\s*)?(?:additional )?(?:one[- ]year|years?|terms?)/i.exec(text);
  return { termMonths, optionYears: opt ? num(opt[1]) : null };
}

function extractValue(text: string): number | null {
  const m = /(?:estimated|approximate|anticipated|budget(?:ed)?)\s*(?:annual\s*)?(?:contract\s*)?(?:value|budget|amount)?[^$\n]{0,30}\$\s?([\d,]+(?:\.\d+)?)\s*(k|million|m\b)?/i.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  const unit = (m[2] ?? "").toLowerCase();
  return unit === "k" ? n * 1000 : unit.startsWith("m") ? n * 1_000_000 : n;
}

function extractSites(text: string): string[] {
  const sites = new Set<string>();
  const re = /\b((?:[A-Z][a-z'.]+\s){1,4}(?:Park|Field|Fields|Centre|Center|School|Campus|Hall|Cemetery|Reservoir|Greenway|Trail|Boulevard|Plaza|Yard|Hospital|Library))\b/g;
  for (const m of text.matchAll(re)) {
    const name = m[1].trim();
    if (!/^(The|This|Each|All|Any|City|District|Town)\s/.test(name)) sites.add(name);
    if (sites.size >= 8) break;
  }
  return [...sites];
}

function extractSiteVisit(text: string): ExtractedRfp["siteVisit"] {
  const re = /(?:(mandatory|optional|non-mandatory|compulsory)\s+)?(?:pre-?bid |pre-?proposal |information )?(?:site (?:visit|meeting|tour)|pre-?bid meeting|walk-?through)/gi;
  for (const m of text.matchAll(re)) {
    const around = text.slice(Math.max(0, m.index! - 80), m.index! + m[0].length + 220);
    const found = parseLocalDate(text.slice(m.index!, m.index! + 260));
    if (!found) continue;
    const qualifier = (m[1] ?? "").toLowerCase();
    const mandatory = qualifier === "mandatory" || qualifier === "compulsory" || (!/optional|non-mandatory|not mandatory/i.test(around) && /mandatory|must attend|required to attend|will be rejected|will not be accepted/i.test(around));
    const loc = /(?:at|location:?|meet(?:ing)? at)\s+([A-Z][^.,\n]{3,80})/.exec(text.slice(m.index! + m[0].length, m.index! + 300));
    return { at: found.date.toISOString(), mandatory, location: loc ? loc[1].trim() : null };
  }
  return { at: null, mandatory: false, location: null };
}

export function extractRfp(text: string, fallbackClosing?: Date | null): ExtractedRfp {
  const notes: string[] = [];
  const refMatch =
    /\b(?:RFP|RFQ|RFT|ITT|ITQ|ITB|RFSQ|Tender|Bid|Quotation|Contract|Proposals?|Reference)\s*(?:No\.?|Number|#)\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/.]{3,24}[A-Z0-9])/i.exec(text) ??
    /\b([A-Z]{2,6}\d{0,2}-(?:[A-Z0-9]+-)*\d[A-Z0-9]*)\b/.exec(text);
  const closing = dateAfterLabel(text, /closing (?:date|time|location)?|submission deadline|deadline for (?:submissions|proposals|bids)|closes|must be received (?:no later than|by|before)|due (?:date|by|no later than)/i);
  if (closing && !closing.hasTime) notes.push("Closing time not stated; treated as end of the closing day.");
  const scope = extractScope(text);
  if (scope.length === 0) notes.push("No scope items recognised; pricing uses a general allowance.");
  const totalAcres = scope.reduce((sum, s) => sum + (s.acres ?? 0), 0);
  const addenda = [...text.matchAll(/addendum\s*(?:no\.?|#|number)?\s*(\d{1,2})\b/gi)].map((m) => {
    const d = parseLocalDate(text.slice(m.index!, m.index! + 120));
    return { number: m[1], date: d ? d.date.toISOString() : null };
  });
  const byNumber = new Map<string, { number: string; date: string | null }>();
  for (const a of addenda) if (!byNumber.get(a.number)?.date) byNumber.set(a.number, a);
  const uniqueAddenda = [...byNumber.values()];
  return {
    referenceNo: refMatch ? refMatch[1] : null,
    closingAt: closing ? closing.date.toISOString() : fallbackClosing ? fallbackClosing.toISOString() : null,
    siteVisit: extractSiteVisit(text),
    submission: extractSubmission(text),
    scope,
    totalAcres: totalAcres > 0 ? round(totalAcres) : null,
    ...extractTerm(text),
    sites: extractSites(text),
    gates: extractGates(text),
    addenda: uniqueAddenda,
    estimatedValue: extractValue(text),
    extractor: "rules",
    notes,
  };
}
