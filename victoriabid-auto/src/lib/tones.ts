/**
 * Colour coding used across the app. Each value is a `tone-*` class from
 * globals.css; colour always comes with a label or icon, never alone.
 */

export const CATEGORY_TONE: Record<string, string> = {
  groundskeeping: "tone-emerald",
  turf: "tone-lime",
  landscaping: "tone-teal",
  arboriculture: "tone-orange",
  invasive: "tone-violet",
  irrigation: "tone-sky",
  snow: "tone-cyan",
};

/** How the bid is handed in. */
export const METHOD_TONE: Record<string, string> = {
  email: "tone-sky",
  bonfire: "tone-orange",
  bcbid: "tone-indigo",
  portal: "tone-violet",
  hardcopy: "tone-pink",
  unknown: "tone-slate",
};

export const SOURCE_KIND_TONE: Record<string, string> = {
  rss: "tone-orange",
  html: "tone-sky",
  alerts: "tone-violet",
  sample: "tone-slate",
};

/** Go / review / no-go. */
export const DECISION_TONE: Record<string, string> = {
  go: "tone-emerald",
  review: "tone-amber",
  nogo: "tone-rose",
  pending: "tone-slate",
};

/** Time left before closing: calm, soon (5 days), urgent (48 hours). */
export function urgencyTone(msLeft: number | null): string {
  if (msLeft === null) return "tone-slate";
  if (msLeft < 48 * 3_600_000) return "tone-rose";
  if (msLeft < 5 * 86_400_000) return "tone-amber";
  return "tone-teal";
}
