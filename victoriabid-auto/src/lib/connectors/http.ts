/**
 * Polite fetching for live sources: honours robots.txt, identifies itself,
 * waits between requests to the same host, and reports bot checks as
 * "blocked" instead of trying to get around them.
 */

const USER_AGENT = "VictoriaBidAuto/1.0 (bid-alert reader; contact via the site operator)";
const robotsCache = new Map<string, { disallow: string[]; allow: string[] }>();
const lastHit = new Map<string, number>();
const HOST_DELAY_MS = 2_000;

export class BlockedError extends Error {}

async function robotsFor(origin: string) {
  const cached = robotsCache.get(origin);
  if (cached) return cached;
  const rules = { disallow: [] as string[], allow: [] as string[] };
  try {
    const res = await fetch(`${origin}/robots.txt`, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(10_000) });
    if (res.ok) {
      let applies = false;
      for (const raw of (await res.text()).split("\n")) {
        const line = raw.replace(/#.*/, "").trim();
        const [field, ...rest] = line.split(":");
        const value = rest.join(":").trim();
        if (/^user-agent$/i.test(field)) applies = value === "*" || /victoriabid/i.test(value);
        else if (applies && /^disallow$/i.test(field) && value) rules.disallow.push(value);
        else if (applies && /^allow$/i.test(field) && value) rules.allow.push(value);
      }
    }
  } catch {
    // No robots.txt reachable: treat as allowed, the page fetch will report its own error.
  }
  robotsCache.set(origin, rules);
  return rules;
}

export async function allowedByRobots(url: string): Promise<boolean> {
  const u = new URL(url);
  const rules = await robotsFor(u.origin);
  const path = u.pathname + u.search;
  const longest = (list: string[]) => Math.max(-1, ...list.filter((p) => path.startsWith(p.replace(/\*$/, ""))).map((p) => p.length));
  return longest(rules.allow) >= longest(rules.disallow);
}

export async function politeGet(url: string): Promise<string> {
  if (!(await allowedByRobots(url))) throw new BlockedError(`robots.txt asks automated readers not to open ${new URL(url).pathname}.`);
  const host = new URL(url).host;
  const wait = (lastHit.get(host) ?? 0) + HOST_DELAY_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastHit.set(host, Date.now());
  const res = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "text/html,application/xml,application/rss+xml;q=0.9,*/*;q=0.8" }, signal: AbortSignal.timeout(20_000) });
  const body = await res.text();
  if (res.status === 403 || res.status === 503 || /cf-chl|just a moment\.\.\.|captcha|challenge-platform/i.test(body.slice(0, 5000))) {
    throw new BlockedError(`The site answered with a bot check (HTTP ${res.status}). It is not read automatically.`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${host}.`);
  return body.slice(0, 5_000_000);
}
