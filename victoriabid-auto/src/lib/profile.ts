import type { CompanyProfile } from "@/generated/prisma/client";
import { prisma } from "./db";
import type { CategoryKey } from "./constants";
import type { ComplianceProfile } from "./compliance";
import type { LetterProfile } from "./letter";
import type { RateCard } from "./pricing";
import type { ContractorRules } from "./scoring";
import { parseJson, StringList } from "./types";

export interface ProfileView extends Omit<CompanyProfile, "certifications" | "equipment" | "services"> {
  certifications: string[];
  equipment: string[];
  services: CategoryKey[];
}

/**
 * First-run profile: clearly marked sample values so the queue fills with
 * realistic drafts straight away. Replace them in Company Profile & Rules;
 * letters only ever state what this profile says.
 */
export const SAMPLE_PROFILE = {
  id: 1,
  companyName: "Sample Grounds Co.",
  contactName: "Alex Sample",
  contactTitle: "Owner / Estimator",
  email: "bids@samplegrounds.example",
  phone: "250-555-0142",
  address: "Royal Oak, Saanich, BC",
  yardLocality: "saanich",
  yearsInBusiness: 12,
  worksafeAccount: "",
  certifications: JSON.stringify(["cor", "first_aid", "irrigation"]),
  equipment: JSON.stringify(["riding_mowers", "tractor", "dump_truck", "chipper", "salter"]),
  services: JSON.stringify(["groundskeeping", "turf", "landscaping", "invasive", "irrigation", "snow"]),
};

export const isSampleProfile = (p: { email: string }) => p.email.endsWith(".example");

export async function getProfile(): Promise<ProfileView> {
  const row = (await prisma.companyProfile.findUnique({ where: { id: 1 } })) ?? (await prisma.companyProfile.create({ data: SAMPLE_PROFILE }));
  return toView(row);
}

export function toView(row: CompanyProfile): ProfileView {
  return {
    ...row,
    certifications: parseJson(StringList, row.certifications, []),
    equipment: parseJson(StringList, row.equipment, []),
    services: parseJson(StringList, row.services, []) as CategoryKey[],
  };
}

export const rulesOf = (p: ProfileView): ContractorRules => ({
  yardLocality: p.yardLocality,
  serviceRadiusKm: p.serviceRadiusKm,
  maxDriveMinutes: p.maxDriveMinutes,
  scoreThreshold: p.scoreThreshold,
  cglCoverageMillions: p.cglCoverageMillions,
  hasWorksafeClearance: p.hasWorksafeClearance,
  certifications: p.certifications,
  equipment: p.equipment,
  services: p.services,
});

export const ratesOf = (p: ProfileView): RateCard => ({
  labourRate: p.labourRate,
  leadRate: p.leadRate,
  equipmentRate: p.equipmentRate,
  overheadPct: p.overheadPct,
  targetMarginPct: p.targetMarginPct,
  annualEscalationPct: p.annualEscalationPct,
  maxCrewSize: p.maxCrewSize,
  equipment: p.equipment,
});

export const letterProfileOf = (p: ProfileView): LetterProfile => ({
  companyName: p.companyName,
  contactName: p.contactName,
  contactTitle: p.contactTitle,
  email: p.email,
  phone: p.phone,
  address: p.address,
  website: p.website,
  yearsInBusiness: p.yearsInBusiness,
  worksafeAccount: p.worksafeAccount,
  hasWorksafeClearance: p.hasWorksafeClearance,
  cglCoverageMillions: p.cglCoverageMillions,
  certifications: p.certifications,
  safetyRecord: p.safetyRecord,
  environmentalPolicy: p.environmentalPolicy,
  referencesText: p.referencesText,
});

export const complianceProfileOf = (p: ProfileView): ComplianceProfile => ({
  hasWorksafeClearance: p.hasWorksafeClearance,
  cglCoverageMillions: p.cglCoverageMillions,
  certifications: p.certifications,
  equipment: p.equipment,
});

/** The profile is usable for sending once the letter can be signed and answered. */
export function profileGaps(p: ProfileView): string[] {
  const gaps: string[] = [];
  if (!p.companyName) gaps.push("company name");
  if (!p.contactName) gaps.push("contact name");
  if (!p.email) gaps.push("e-mail");
  if (!p.phone) gaps.push("phone");
  return gaps;
}
