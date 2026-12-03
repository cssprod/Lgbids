import type { BidPackage, Tender } from "@/generated/prisma/client";
import { buildCompliance } from "./compliance";
import type { CategoryKey } from "./constants";
import { prisma } from "./db";
import { writeLetter } from "./letter";
import { autoPrice, repriceSheet } from "./pricing";
import { complianceProfileOf, getProfile, letterProfileOf, ratesOf, type ProfileView } from "./profile";
import { ComplianceItem, ExtractedRfp, parseJson, PricingSheet, ScoreResult, StringList } from "./types";

export const EMPTY_EXTRACT: ExtractedRfp = {
  referenceNo: null, closingAt: null, siteVisit: { at: null, mandatory: false, location: null },
  submission: { method: "unknown", email: null, detail: null }, scope: [], totalAcres: null, termMonths: null,
  optionYears: null, sites: [], gates: [], addenda: [], estimatedValue: null, extractor: "rules", notes: [],
};

export function tenderView(t: Tender) {
  return {
    ...t,
    categories: parseJson(StringList, t.categories, []) as CategoryKey[],
    extracted: parseJson(ExtractedRfp, t.extracted, EMPTY_EXTRACT),
    breakdown: parseJson(ScoreResult, t.scoreBreakdown, null as unknown as ScoreResult) as ScoreResult | null,
  };
}

export function packageView(p: BidPackage) {
  return {
    ...p,
    pricingSheet: parseJson(PricingSheet, p.pricing, null as unknown as PricingSheet) as PricingSheet | null,
    complianceItems: parseJson(ComplianceItem.array(), p.compliance, []),
    acknowledged: parseJson(StringList, p.acknowledgedAddenda, []),
  };
}

async function storedDocs() {
  return prisma.complianceDoc.findMany({ select: { id: true, kind: true, fileName: true, expiresAt: true } });
}

/** Builds pricing, compliance and letter for a tender from scratch (or from an edited pricing sheet). */
async function compose(tender: Tender, profile: ProfileView, opts: { pricing?: PricingSheet; acknowledged?: string[]; letter?: string } = {}) {
  const v = tenderView(tender);
  const drive = v.breakdown?.driveMinutes ?? null;
  const rates = ratesOf(profile);
  const pricing = opts.pricing ? repriceSheet(opts.pricing, rates, drive, v.extracted.termMonths) : autoPrice(v.extracted, rates, drive);
  const acknowledged = opts.acknowledged ?? [];
  const compliance = buildCompliance(v.extracted, complianceProfileOf(profile), await storedDocs(), acknowledged, tender.closingAt);
  const letter = opts.letter ?? writeLetter({
    profile: letterProfileOf(profile),
    tender: { title: tender.title, buyer: tender.buyer, referenceNo: tender.referenceNo, locality: tender.locality, categories: v.categories },
    extracted: v.extracted,
    pricing,
    compliance,
    acknowledgedAddenda: acknowledged,
  });
  return {
    pricing: JSON.stringify(pricing),
    totalPrice: pricing.totalPrice,
    totalCost: pricing.totalCost,
    marginPct: pricing.totalPrice > 0 ? Math.round(((pricing.totalPrice - pricing.totalCost) / pricing.totalPrice) * 1000) / 10 : 0,
    compliance: JSON.stringify(compliance),
    acknowledgedAddenda: JSON.stringify(acknowledged),
    letter,
  };
}

/** Creates the draft package, or refreshes a draft nobody has edited yet. Edited and approved packages are left alone. */
export async function draftPackage(tenderId: string, profile?: ProfileView): Promise<"created" | "refreshed" | "kept"> {
  const tender = await prisma.tender.findUniqueOrThrow({ where: { id: tenderId }, include: { bidPackage: true } });
  const p = profile ?? (await getProfile());
  const existing = tender.bidPackage;
  if (existing && (existing.status !== "draft" || existing.pricingEdited || existing.letterEdited)) {
    // Keep the user's edits; only the compliance list follows new documents/profile.
    if (existing.status === "draft") await updatePackage(existing.id, {});
    return "kept";
  }
  const acknowledged = existing ? parseJson(StringList, existing.acknowledgedAddenda, []) : [];
  const data = await compose(tender, p, { acknowledged });
  await prisma.bidPackage.upsert({ where: { tenderId }, create: { tenderId, ...data }, update: data });
  if (tender.status === "ranked" || tender.status === "new") await prisma.tender.update({ where: { id: tenderId }, data: { status: "drafted" } });
  return existing ? "refreshed" : "created";
}

export interface PackageEdits {
  lines?: { id: string; crewSize?: number; hoursPerVisit?: number; visitsPerYear?: number; materialsCost?: number }[];
  marginPct?: number;
  letter?: string;
  regenerateLetter?: boolean;
  acknowledgedAddenda?: string[];
}

/** Applies edits from the inspector; totals, compliance and (unless hand-edited) the letter follow. */
export async function updatePackage(packageId: string, edits: PackageEdits) {
  const pkg = await prisma.bidPackage.findUniqueOrThrow({ where: { id: packageId }, include: { tender: true } });
  if (pkg.status !== "draft") throw new Error("This package is approved and locked.");
  const profile = await getProfile();
  const current = packageView(pkg);
  let sheet = current.pricingSheet;
  let pricingEdited = pkg.pricingEdited;
  if (sheet && (edits.lines?.length || edits.marginPct !== undefined)) {
    const byId = new Map((edits.lines ?? []).map((l) => [l.id, l]));
    sheet = {
      ...sheet,
      marginPct: edits.marginPct ?? sheet.marginPct,
      lines: sheet.lines.map((l) => {
        const e = byId.get(l.id);
        if (!e) return l;
        return {
          ...l,
          crewSize: e.crewSize !== undefined ? Math.max(1, Math.round(e.crewSize)) : l.crewSize,
          hoursPerVisit: e.hoursPerVisit !== undefined ? Math.max(0, e.hoursPerVisit) : l.hoursPerVisit,
          visitsPerYear: e.visitsPerYear !== undefined ? Math.max(0, e.visitsPerYear) : l.visitsPerYear,
          materialsCost: e.materialsCost !== undefined ? Math.max(0, e.materialsCost) : l.materialsCost,
        };
      }),
    };
    pricingEdited = true;
  }
  const letterEdited = edits.regenerateLetter ? false : edits.letter !== undefined ? true : pkg.letterEdited;
  const data = await compose(pkg.tender, profile, {
    pricing: sheet ?? undefined,
    acknowledged: edits.acknowledgedAddenda ?? current.acknowledged,
    letter: edits.regenerateLetter ? undefined : edits.letter ?? (pkg.letterEdited ? pkg.letter : undefined),
  });
  return prisma.bidPackage.update({ where: { id: packageId }, data: { ...data, pricingEdited, letterEdited } });
}
