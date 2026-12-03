"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { approvePackage, markSubmitted, passTender, restoreTender, sendApproved } from "@/lib/approve";
import { connectorFor } from "@/lib/connectors/registry";
import { CATEGORY_KEYS, CERTIFICATIONS, EQUIPMENT, LOCALITY_BY_KEY } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { draftPackage, updatePackage, type PackageEdits } from "@/lib/packages";
import { analyseTender, rescoreOpen, runIngest } from "@/lib/pipeline";
import { getProfile } from "@/lib/profile";
import { parseJson, StringList } from "@/lib/types";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

async function attempt(fn: () => Promise<string | void>): Promise<ActionResult> {
  try {
    const message = await fn();
    return { ok: true, message: message ?? undefined };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function runNowAction(): Promise<ActionResult> {
  return attempt(async () => {
    const r = await runIngest("manual");
    revalidatePath("/", "layout");
    if (r.skipped) return "A check is already running; the queue will update when it finishes.";
    return `Checked all sources: ${r.found} notices, ${r.added} new, ${r.drafted} new draft package${r.drafted === 1 ? "" : "s"}.`;
  });
}

export async function savePackageAction(packageId: string, edits: PackageEdits): Promise<ActionResult> {
  return attempt(async () => {
    await updatePackage(packageId, edits);
    revalidatePath("/");
  });
}

export async function approveAction(packageId: string, tenderId: string, opts: { send: boolean; acceptBlocking: boolean }): Promise<ActionResult> {
  return attempt(async () => {
    await approvePackage(packageId, opts);
    revalidatePath("/");
    revalidatePath(`/bids/${tenderId}`);
  });
}

export async function sendApprovedAction(packageId: string, tenderId: string): Promise<ActionResult> {
  return attempt(async () => {
    await sendApproved(packageId);
    revalidatePath(`/bids/${tenderId}`);
    return "Sent.";
  });
}

export async function markSubmittedAction(packageId: string, tenderId: string): Promise<ActionResult> {
  return attempt(async () => {
    await markSubmitted(packageId);
    revalidatePath("/");
    revalidatePath(`/bids/${tenderId}`);
  });
}

export async function passAction(tenderId: string, goHome = true): Promise<ActionResult> {
  const r = await attempt(async () => {
    await passTender(tenderId);
    revalidatePath("/");
  });
  if (r.ok && goHome) redirect("/?passed=" + tenderId);
  return r;
}

export async function restoreAction(tenderId: string): Promise<ActionResult> {
  return attempt(async () => {
    await restoreTender(tenderId);
    revalidatePath("/");
  });
}

/** Prepares a package for a tender that scored below the threshold, on request. */
export async function prepareAnywayAction(tenderId: string): Promise<ActionResult> {
  const r = await attempt(async () => {
    await draftPackage(tenderId);
    await prisma.tender.update({ where: { id: tenderId }, data: { status: "drafted" } });
    revalidatePath("/");
  });
  if (r.ok) redirect(`/bids/${tenderId}`);
  return r;
}

export async function reanalyseAction(tenderId: string): Promise<ActionResult> {
  return attempt(async () => {
    await analyseTender(tenderId, await getProfile());
    revalidatePath(`/bids/${tenderId}`);
    return "Documents re-read and the package refreshed.";
  });
}

const num = (v: FormDataEntryValue | null, fallback: number) => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isFinite(n) ? n : fallback;
};
const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

export async function saveProfileAction(form: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const current = await getProfile();
    const yard = str(form.get("yardLocality"));
    const pick = <T extends string>(name: string, allowed: readonly T[]) => form.getAll(name).map(String).filter((v): v is T => (allowed as readonly string[]).includes(v));
    const years = str(form.get("yearsInBusiness"));
    await prisma.companyProfile.update({
      where: { id: 1 },
      data: {
        companyName: str(form.get("companyName")),
        contactName: str(form.get("contactName")),
        contactTitle: str(form.get("contactTitle")),
        email: str(form.get("email")),
        phone: str(form.get("phone")),
        address: str(form.get("address")),
        website: str(form.get("website")),
        yearsInBusiness: years ? Math.max(0, Math.round(Number(years))) : null,
        worksafeAccount: str(form.get("worksafeAccount")),
        gstNumber: str(form.get("gstNumber")),
        yardLocality: LOCALITY_BY_KEY.has(yard) ? yard : current.yardLocality,
        labourRate: num(form.get("labourRate"), current.labourRate),
        leadRate: num(form.get("leadRate"), current.leadRate),
        equipmentRate: num(form.get("equipmentRate"), current.equipmentRate),
        overheadPct: num(form.get("overheadPct"), current.overheadPct),
        targetMarginPct: Math.min(60, Math.max(0, num(form.get("targetMarginPct"), current.targetMarginPct))),
        annualEscalationPct: num(form.get("annualEscalationPct"), current.annualEscalationPct),
        maxCrewSize: Math.max(1, Math.round(num(form.get("maxCrewSize"), current.maxCrewSize))),
        serviceRadiusKm: num(form.get("serviceRadiusKm"), current.serviceRadiusKm),
        maxDriveMinutes: num(form.get("maxDriveMinutes"), current.maxDriveMinutes),
        scoreThreshold: Math.min(100, Math.max(0, Math.round(num(form.get("scoreThreshold"), current.scoreThreshold)))),
        cglCoverageMillions: num(form.get("cglCoverageMillions"), current.cglCoverageMillions),
        hasWorksafeClearance: form.get("hasWorksafeClearance") === "on",
        certifications: JSON.stringify(pick("certifications", Object.keys(CERTIFICATIONS))),
        equipment: JSON.stringify(pick("equipment", Object.keys(EQUIPMENT))),
        services: JSON.stringify(pick("services", CATEGORY_KEYS)),
        safetyRecord: str(form.get("safetyRecord")),
        environmentalPolicy: str(form.get("environmentalPolicy")),
        referencesText: str(form.get("referencesText")),
      },
    });
    await rescoreOpen();
    revalidatePath("/", "layout");
    return "Saved. Every open bid has been re-scored and untouched drafts re-priced.";
  });
}

export async function toggleSourceAction(key: string, enabled: boolean): Promise<ActionResult> {
  return attempt(async () => {
    await prisma.source.update({ where: { key }, data: { enabled } });
    revalidatePath("/profile");
  });
}

/** Reads one source without saving notices, to check that it works. */
export async function testSourceAction(key: string): Promise<ActionResult> {
  return attempt(async () => {
    const s = await prisma.source.findUniqueOrThrow({ where: { key } });
    let status: string;
    let message: string;
    let found: number;
    if (s.kind === "alerts") {
      const { readdir } = await import("node:fs/promises");
      const { ALERTS_DIR } = await import("@/lib/connectors/alerts");
      const { defaultMailbox } = await import("@/lib/connectors/intake");
      const waiting = await readdir(ALERTS_DIR).then((f) => f.filter((x) => x.toLowerCase().endsWith(".eml")).length).catch(() => 0);
      const mailbox = defaultMailbox();
      status = "ok";
      found = waiting;
      message = `Inbox folder is readable; ${waiting} e-mail(s) waiting.`;
      if (mailbox) {
        try {
          const { count } = await mailbox.test(new Date());
          found += count;
          message += ` Mailbox connected (read-only); ${count} alert e-mail(s) in the look-back window.`;
        } catch (error) {
          status = "error";
          message += ` Mailbox: ${error instanceof Error ? error.message : String(error)}`;
        }
      } else message += " No mailbox set up (IMAP_URL), so alerts must be saved into the folder.";
    } else {
      const connector = connectorFor(s.kind);
      if (!connector) throw new Error("This source has no reader.");
      const r = await connector({ key: s.key, name: s.name, kind: s.kind, url: s.url, buyers: parseJson(StringList, s.buyers, []) }, new Date());
      status = r.status;
      message = r.message;
      found = r.items.length;
    }
    await prisma.source.update({ where: { key }, data: { lastRunAt: new Date(), lastStatus: status, lastMessage: message, lastFound: found } });
    revalidatePath("/profile");
    return message;
  });
}

export async function deleteComplianceDocAction(id: string): Promise<ActionResult> {
  return attempt(async () => {
    await prisma.complianceDoc.delete({ where: { id } });
    await rescoreOpen();
    revalidatePath("/profile");
  });
}

export async function sendTestEmailAction(): Promise<ActionResult> {
  return attempt(async () => {
    const { sendTestNotice } = await import("@/lib/notify");
    return sendTestNotice();
  });
}

export async function backupNowAction(): Promise<ActionResult> {
  return attempt(async () => {
    const { backupDatabase } = await import("@/lib/backup");
    const r = await backupDatabase();
    revalidatePath("/profile");
    if (!r.ok) throw new Error(r.message);
    return r.message;
  });
}
