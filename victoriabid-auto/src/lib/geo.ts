import { LOCALITIES, LOCALITY_BY_KEY, type Locality } from "./constants";

const ALIASES = LOCALITIES.flatMap((l) => [l.name.toLowerCase(), ...l.aliases].map((a) => ({ alias: a, key: l.key })))
  // Longest first so "central saanich" wins over "saanich".
  .sort((a, b) => b.alias.length - a.alias.length);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Finds the locality a notice is about: buyer first, then title, then body. */
export function detectLocality(...texts: string[]): string {
  for (const text of texts) {
    const t = ` ${text.toLowerCase()} `;
    for (const { alias, key } of ALIASES) {
      if (new RegExp(`[^a-z]${escape(alias)}[^a-z]`).test(t)) return key;
    }
  }
  return "";
}

function haversineKm(a: Locality, b: Locality): number {
  const r = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

/**
 * Road distance and drive time estimate. Greater Victoria roads wind around
 * the harbour and inlets, so straight-line distance is scaled by 1.35 and
 * driven at an average 48 km/h, plus 5 minutes to load out of the yard.
 */
export function driveEstimate(fromKey: string, toKey: string): { km: number; minutes: number } | null {
  const a = LOCALITY_BY_KEY.get(fromKey);
  const b = LOCALITY_BY_KEY.get(toKey);
  if (!a || !b) return null;
  const km = Math.round(haversineKm(a, b) * 1.35 * 10) / 10;
  return { km, minutes: Math.round((km / 48) * 60 + 5) };
}
