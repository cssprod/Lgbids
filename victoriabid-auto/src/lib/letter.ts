import { CATEGORIES, CERTIFICATIONS, COMPLIANCE_DOC_KINDS, LOCALITY_BY_KEY, type CategoryKey, type CertificationKey } from "./constants";
import { formatLocal } from "./dates";
import { seasonLabel } from "./pricing";
import type { ComplianceItem, ExtractedRfp, PricingSheet } from "./types";

export interface LetterProfile {
  companyName: string;
  contactName: string;
  contactTitle: string;
  email: string;
  phone: string;
  address: string;
  website: string;
  yearsInBusiness: number | null;
  worksafeAccount: string;
  hasWorksafeClearance: boolean;
  cglCoverageMillions: number;
  certifications: string[];
  safetyRecord: string;
  environmentalPolicy: string;
  referencesText: string;
}

export interface LetterTender {
  title: string;
  buyer: string;
  referenceNo: string;
  locality: string;
  categories: CategoryKey[];
}

const cad = (n: number) => `$${n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function list(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * Writes the cover and proposal letter. Every claim about the company comes
 * from the profile; anything the profile leaves blank is left out rather than
 * invented. Commitments ("we will...") describe how the work will be done.
 */
export function writeLetter(args: {
  profile: LetterProfile;
  tender: LetterTender;
  extracted: ExtractedRfp;
  pricing: PricingSheet;
  compliance: ComplianceItem[];
  acknowledgedAddenda: string[];
  date?: Date;
}): string {
  const { profile: p, tender: t, extracted: x, pricing, compliance, acknowledgedAddenda } = args;
  const place = LOCALITY_BY_KEY.get(t.locality)?.name ?? "Greater Victoria";
  const ref = t.referenceNo || x.referenceNo || "";
  const out: string[] = [];

  out.push(formatLocal(args.date ?? new Date(), false));
  out.push(`${t.buyer}\nPurchasing / Procurement${x.submission.email ? `\n${x.submission.email}` : ""}`);
  out.push(`Re: ${t.title}${ref ? ` — ${ref}` : ""}`);
  out.push("To the Evaluation Committee,");

  const intro = [`${p.companyName || "We"} ${p.companyName ? "is" : "are"} pleased to submit this proposal for ${t.title}${ref ? ` (${ref})` : ""}`];
  intro[0] += x.sites.length ? ` at ${list(x.sites.slice(0, 5))}.` : ` in ${place}.`;
  const about: string[] = [];
  if (p.yearsInBusiness) about.push(`We have provided grounds and landscape services for ${p.yearsInBusiness} years`);
  if (p.address) about.push(`${about.length ? "and work" : "We work"} from our yard at ${p.address}`);
  if (about.length) intro.push(`${about.join(" ")}, so our crews are close to your sites and can respond quickly.`);
  out.push(intro.join(" "));

  const scopeLines = x.scope.slice(0, 8).map((s) => `  • ${s.description}${s.visitsPerYear ? ` (${s.visitsPerYear} visits/yr, ${seasonLabel(s.season)})` : ""}`);
  if (scopeLines.length) out.push(`Our understanding of the work\n${scopeLines.join("\n")}`);

  const growing = pricing.lines.filter((l) => l.season === "growing");
  const dormant = pricing.lines.filter((l) => l.season === "dormant" || l.season === "winter");
  const approach: string[] = [];
  if (growing.length) approach.push(`From April to October a dedicated crew of ${Math.max(...growing.map((l) => l.crewSize))} will carry out ${list(growing.map((l) => l.label.split(" — ")[0].toLowerCase()))} on a fixed weekly route, so your sites are serviced on predictable days.`);
  if (dormant.length) approach.push(`From November to March the work shifts to ${list(dormant.map((l) => l.label.split(" — ")[0].toLowerCase()))}${dormant.some((l) => l.activity === "snow_standby") ? ", with a crew on call for snow and ice events" : ""}.`);
  if (x.siteVisit.at) approach.push(`We will attend the ${x.siteVisit.mandatory ? "mandatory " : ""}site meeting on ${formatLocal(x.siteVisit.at)}${x.siteVisit.location ? ` at ${x.siteVisit.location}` : ""}.`);
  if (approach.length) out.push(`Approach and schedule\n${approach.join(" ")}`);

  const env: string[] = [
    `We will deliver this contract using Integrated Pest Management, as required by the BC Integrated Pest Management Act and in keeping with ${place === "Greater Victoria" ? "local" : `${place}'s`} restrictions on cosmetic pesticide use: cultural and mechanical controls first, and no pesticide applied on your sites without your written approval.`,
  ];
  if (t.categories.includes("invasive")) env.push("Invasive plant material (Scotch broom, English ivy and similar) will be bagged and taken to an approved disposal site, not composted, to stop it spreading.");
  if (p.certifications.includes("pesticide")) env.push("Our crew includes a BC certified pesticide applicator for any application you do approve.");
  if (p.environmentalPolicy.trim()) env.push(p.environmentalPolicy.trim());
  out.push(`Environmental standards\n${env.join(" ")}`);

  const safety: string[] = [];
  if (p.hasWorksafeClearance) safety.push(`Our WorkSafeBC account${p.worksafeAccount ? ` (${p.worksafeAccount})` : ""} is in good standing and a current clearance letter is enclosed.`);
  if (p.certifications.includes("cor")) safety.push("We hold a Certificate of Recognition (COR) for our safety program.");
  if (p.safetyRecord.trim()) safety.push(p.safetyRecord.trim());
  if (p.cglCoverageMillions > 0) safety.push(`We carry ${cad(p.cglCoverageMillions * 1_000_000).replace(".00", "")} in Commercial General Liability insurance and will name ${t.buyer} as an additional insured.`);
  const certs = p.certifications.filter((c) => c !== "cor" && c in CERTIFICATIONS).map((c) => CERTIFICATIONS[c as CertificationKey]);
  if (certs.length) safety.push(`Our team's qualifications include: ${list(certs)}.`);
  if (safety.length) out.push(`Safety, insurance and qualifications\n${safety.join(" ")}`);

  const price: string[] = [];
  if (pricing.years > 1) {
    price.push(`Our price for the ${pricing.years}-year term is ${cad(pricing.totalPrice)} (excluding GST): ${pricing.yearlyPrices.map((v, i) => `Year ${i + 1} ${cad(v)}`).join("; ")}.`);
  } else {
    price.push(`Our price for this work is ${cad(pricing.totalPrice)} (excluding GST).`);
  }
  price.push("The enclosed pricing sheet breaks this down by service and season.");
  out.push(`Price\n${price.join(" ")}`);

  if (x.addenda.length) {
    const acked = x.addenda.filter((a) => acknowledgedAddenda.includes(a.number)).map((a) => `No. ${a.number}`);
    if (acked.length) out.push(`We acknowledge receipt of Addend${acked.length > 1 ? "a" : "um"} ${list(acked)} and have included ${acked.length > 1 ? "their" : "its"} requirements in this proposal.`);
  }

  const enclosed = compliance.filter((c) => c.docId).map((c) => c.label);
  const enclosures = ["Pricing sheet", ...enclosed];
  if (p.referencesText.trim() && !compliance.some((c) => c.key === "doc:references" && c.docId)) enclosures.push(COMPLIANCE_DOC_KINDS.references);
  out.push(`Enclosed: ${list(enclosures)}.`);

  const contact = [p.phone, p.email].filter(Boolean).join(" or ");
  out.push(`Thank you for considering our proposal.${contact ? ` Please contact me at ${contact} with any questions.` : ""}`);
  out.push(["Sincerely,", "", p.contactName, p.contactTitle, p.companyName, p.website].filter((v, i) => i < 2 || v).join("\n"));
  return out.join("\n\n");
}

export function categoryLabels(keys: CategoryKey[]): string[] {
  return keys.map((k) => CATEGORIES[k].label);
}
