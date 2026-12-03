import { CERTIFICATIONS, COMPLIANCE_DOC_KINDS, EQUIPMENT, type CertificationKey, type ComplianceDocKind, type EquipmentKey } from "./constants";
import { formatLocal } from "./dates";
import type { ComplianceItem, ExtractedRfp } from "./types";

export interface StoredDoc {
  id: string;
  kind: string;
  fileName: string;
  expiresAt: Date | null;
}

export interface ComplianceProfile {
  hasWorksafeClearance: boolean;
  cglCoverageMillions: number;
  certifications: string[];
  equipment: string[];
}

function docFor(docs: StoredDoc[], kind: ComplianceDocKind, now: Date): { doc: StoredDoc | null; expired: boolean } {
  const ofKind = docs.filter((d) => d.kind === kind).sort((a, b) => (b.expiresAt?.getTime() ?? Infinity) - (a.expiresAt?.getTime() ?? Infinity));
  const doc = ofKind[0] ?? null;
  return { doc, expired: !!doc?.expiresAt && doc.expiresAt < now };
}

/**
 * Builds the compliance checklist for one package: hard gates from the RFP,
 * the standard documents every package carries, addendum acknowledgements and
 * the site meeting. "blocking" items need a person's attention before approval.
 */
export function buildCompliance(x: ExtractedRfp, profile: ComplianceProfile, docs: StoredDoc[], acknowledgedAddenda: string[], closingAt: Date | null, now = new Date()): ComplianceItem[] {
  const items: ComplianceItem[] = [];
  const closing = closingAt ?? now;

  const docItem = (key: string, label: string, kind: ComplianceDocKind, mandatory: boolean, profileOk = true, profileGap = "") => {
    const { doc, expired } = docFor(docs, kind, now);
    const expiresBeforeClose = !!doc?.expiresAt && doc.expiresAt < closing;
    if (!profileOk) items.push({ key, label, status: "missing", detail: profileGap, docId: null, blocking: mandatory });
    else if (!doc) items.push({ key, label, status: mandatory ? "missing" : "attention", detail: `Upload your ${COMPLIANCE_DOC_KINDS[kind].toLowerCase()} in Company Profile so it is attached automatically.`, docId: null, blocking: mandatory });
    else if (expired) items.push({ key, label, status: "expired", detail: `${doc.fileName} expired ${formatLocal(doc.expiresAt, false)}. Upload a current copy.`, docId: null, blocking: mandatory });
    else if (expiresBeforeClose) items.push({ key, label, status: "attention", detail: `${doc.fileName} expires ${formatLocal(doc.expiresAt, false)}, before the closing date.`, docId: doc.id, blocking: false });
    else items.push({ key, label, status: "met", detail: `Attached: ${doc.fileName}${doc.expiresAt ? ` (valid to ${formatLocal(doc.expiresAt, false)})` : ""}.`, docId: doc.id, blocking: false });
  };

  const gates = x.gates;
  const worksafeGate = gates.find((g) => g.kind === "worksafe");
  docItem("doc:worksafe", "WorkSafeBC clearance letter", "worksafe", !!worksafeGate, profile.hasWorksafeClearance, "Your profile says you do not have a WorkSafeBC clearance letter. The buyer requires one.");

  const cgl = gates.find((g) => g.kind === "insurance");
  const cglOk = !cgl?.amount || profile.cglCoverageMillions >= cgl.amount;
  docItem("doc:insurance", cgl?.amount ? `Certificate of insurance — CGL $${cgl.amount}M minimum` : "Certificate of insurance (CGL)", "insurance", !!cgl, cglOk, `The RFP requires $${cgl?.amount}M CGL; your profile shows $${profile.cglCoverageMillions}M. Raise your coverage or ask your broker for a certificate at the required limit.`);

  docItem("doc:equipment", "Equipment list", "equipment", false);
  docItem("doc:references", "References", "references", false);

  for (const g of gates) {
    if (g.kind === "certification") {
      const held = profile.certifications.includes(g.key);
      const label = CERTIFICATIONS[g.key as CertificationKey] ?? g.label;
      if (g.key === "pesticide" && held) docItem("doc:pesticide", label, "pesticide", g.mandatory);
      else items.push({ key: `cert:${g.key}`, label, status: held ? "met" : g.mandatory ? "missing" : "attention", detail: held ? "Listed in your profile." : `${g.mandatory ? "Required" : "Preferred"} by the RFP and not in your profile. Subcontract a certified person or pass on this bid. Source: “${g.evidence}”`, docId: null, blocking: !held && g.mandatory });
    } else if (g.kind === "equipment") {
      const owned = profile.equipment.includes(g.key);
      const label = EQUIPMENT[g.key as EquipmentKey] ?? g.label;
      items.push({ key: `equip:${g.key}`, label, status: owned ? "met" : "attention", detail: owned ? "In your equipment list." : `Not in your equipment list. Price a rental or subcontract before approving. Source: “${g.evidence}”`, docId: null, blocking: false });
    } else if (g.kind === "bond") {
      items.push({ key: "bond", label: g.label, status: "attention", detail: `Arrange this with your surety before submitting. Source: “${g.evidence}”`, docId: null, blocking: true });
    }
  }

  for (const a of x.addenda) {
    const done = acknowledgedAddenda.includes(a.number);
    items.push({ key: `addendum:${a.number}`, label: `Addendum No. ${a.number} acknowledged`, status: done ? "met" : "missing", detail: done ? "Acknowledged in the letter and the bid form." : `Addendum ${a.number}${a.date ? ` (${formatLocal(a.date, false)})` : ""} must be acknowledged on the bid form. Confirm you have read it.`, docId: null, blocking: !done });
  }

  if (x.siteVisit.at) {
    const at = new Date(x.siteVisit.at);
    const passed = at < now;
    items.push({
      key: "site-visit",
      label: `${x.siteVisit.mandatory ? "Mandatory" : "Optional"} site meeting`,
      status: passed && x.siteVisit.mandatory ? "missing" : "attention",
      detail: `${formatLocal(at)}${x.siteVisit.location ? ` at ${x.siteVisit.location}` : ""}.${passed ? " This date has passed." : " Add it to your calendar."}`,
      docId: null,
      blocking: passed && x.siteVisit.mandatory,
    });
  }
  return items;
}

export function complianceSummary(items: ComplianceItem[]) {
  return {
    met: items.filter((i) => i.status === "met").length,
    total: items.length,
    blocking: items.filter((i) => i.blocking).length,
  };
}
