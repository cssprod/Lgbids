"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { approvePackage, markSubmitted, passTender, restoreTender, sendApproved } from "@/lib/approve";
import { connectorFor } from "@/lib/connectors/registry";
import { CATEGORY_KEYS, CERTIFICATIONS, EQUIPMENT, LOCALITY_BY_KEY } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { draftPackage, updatePackage, type PackageEdits } from "@/lib/packages";
import { analyseTender, rescoreOpen, startIngest } from "@/lib/pipeline";
import { getProfile, type ProfileView } from "@/lib/profile";
import { applySchedule } from "@/lib/scheduler";
import { saveSettings } from "@/lib/settings";
import { SECTION_FIELDS, sectionInput, testMailbox, testSending, type Section } from "@/lib/connections";
import { removeSampleData, updateSetup, type SetupStepKey } from "@/lib/setup";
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

/** Starts a check in the background; the page follows its progress through /api/status. */
export async function startCheckAction(): Promise<ActionResult> {
  return attempt(async () => {
    const r = await startIngest("manual");
    r.done.catch((error) => console.error("[VictoriaBid Auto] ingest run failed:", error));
    return r.already ? "A check is already running." : "Checking every source now.";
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

/**
 * Builds a profile update from whichever fields the form has, so the setup
 * guide can save one step at a time. Checkbox groups and the WorkSafeBC box
 * are only touched when the form lists them in a hidden "groups" field
 * (an unticked box sends nothing).
 */
function profileUpdate(form: FormData, current: ProfileView) {
  const has = (k: string) => form.has(k);
  const groups = new Set(form.getAll("groups").map(String));
  const pick = <T extends string>(name: string, allowed: readonly T[]) => form.getAll(name).map(String).filter((v): v is T => (allowed as readonly string[]).includes(v));
  const data: Record<string, unknown> = {};
  for (const k of ["companyName", "contactName", "contactTitle", "email", "phone", "address", "website", "worksafeAccount", "gstNumber", "safetyRecord", "environmentalPolicy", "referencesText"]) {
    if (has(k)) data[k] = str(form.get(k));
  }
  for (const k of ["companyName", "contactName", "email", "phone"]) {
    if (has(k) && !data[k]) throw new Error("Company name, contact, e-mail and phone are needed on every letter.");
  }
  if (has("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(data.email))) throw new Error(`"${data.email}" is not an e-mail address.`);
  if (has("yearsInBusiness")) {
    const years = str(form.get("yearsInBusiness"));
    data.yearsInBusiness = years ? Math.max(0, Math.round(Number(years))) : null;
  }
  if (has("yardLocality")) {
    const yard = str(form.get("yardLocality"));
    data.yardLocality = LOCALITY_BY_KEY.has(yard) ? yard : current.yardLocality;
  }
  const n = (k: keyof ProfileView, f: (v: number) => number = (v) => v) => {
    if (has(k)) data[k] = f(num(form.get(k), current[k] as number));
  };
  n("labourRate"); n("leadRate"); n("equipmentRate"); n("overheadPct"); n("annualEscalationPct");
  n("targetMarginPct", (v) => Math.min(60, Math.max(0, v)));
  n("maxCrewSize", (v) => Math.max(1, Math.round(v)));
  n("serviceRadiusKm"); n("maxDriveMinutes"); n("cglCoverageMillions");
  n("scoreThreshold", (v) => Math.min(100, Math.max(0, Math.round(v))));
  if (groups.has("hasWorksafeClearance")) data.hasWorksafeClearance = form.get("hasWorksafeClearance") === "on";
  if (groups.has("certifications")) data.certifications = JSON.stringify(pick("certifications", Object.keys(CERTIFICATIONS)));
  if (groups.has("equipment")) data.equipment = JSON.stringify(pick("equipment", Object.keys(EQUIPMENT)));
  if (groups.has("services")) data.services = JSON.stringify(pick("services", CATEGORY_KEYS));
  return data;
}

export async function saveProfileAction(form: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const current = await getProfile();
    await prisma.companyProfile.update({ where: { id: 1 }, data: profileUpdate(form, current) });
    await rescoreOpen();
    const step = str(form.get("setupStep"));
    if (step) await updateSetup((r) => ({ ...r, steps: { ...r.steps, [step]: "done" } }));
    revalidatePath("/", "layout");
    return step ? "Saved." : "Saved. Every open bid has been re-scored and untouched drafts re-priced.";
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
      const mailbox = await defaultMailbox();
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
      } else message += " No alert mailbox connected (Connections tab), so alerts must be saved into the folder.";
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

// ---------- Connections ----------

const SAVED: Record<Section, string> = {
  mailbox: "Alert mailbox saved. It is read on every check.",
  sending: "E-mail sending saved.",
  notices: "Notice settings saved.",
  schedule: "Schedule saved. It applies from now on; no restart needed.",
  ai: "AI reader settings saved. New and re-read bids use it.",
};

export async function saveConnectionAction(section: Section, form: FormData): Promise<ActionResult> {
  return attempt(async () => {
    await saveSettings(sectionInput(section, form));
    if (section === "schedule") await applySchedule();
    const step = str(form.get("setupStep"));
    if (step) await updateSetup((r) => ({ ...r, steps: { ...r.steps, [step]: "done" } }));
    revalidatePath("/", "layout");
    return SAVED[section];
  });
}

export async function disconnectAction(section: Section): Promise<ActionResult> {
  return attempt(async () => {
    const { input, secrets } = SECTION_FIELDS[section];
    await saveSettings(input, secrets);
    if (section === "schedule") await applySchedule();
    revalidatePath("/", "layout");
    return section === "schedule" || section === "notices" ? "Back to the defaults." : "Removed. The saved password is deleted.";
  });
}

export async function testConnectionAction(section: "mailbox" | "sending", form: FormData): Promise<ActionResult> {
  return attempt(() => (section === "mailbox" ? testMailbox(form) : testSending(form)));
}

// ---------- First-run setup ----------

export async function setupStepAction(step: SetupStepKey, outcome: "done" | "skipped"): Promise<ActionResult> {
  return attempt(async () => {
    await updateSetup((r) => ({ ...r, steps: { ...r.steps, [step]: outcome } }));
  });
}

export async function dismissSetupAction(): Promise<ActionResult> {
  return attempt(async () => {
    await updateSetup((r) => ({ ...r, dismissed: true }));
    revalidatePath("/");
  });
}

export async function finishSetupAction(opts: { removeSamples: boolean; check: boolean }): Promise<ActionResult> {
  const r = await attempt(async () => {
    if (opts.removeSamples) await removeSampleData();
    await updateSetup((s) => ({ ...s, finished: new Date().toISOString(), steps: { ...s.steps, finish: "done" } }));
    if (opts.check) {
      const run = await startIngest("manual");
      run.done.catch((error) => console.error("[VictoriaBid Auto] ingest run failed:", error));
    }
    revalidatePath("/", "layout");
  });
  if (r.ok) redirect("/");
  return r;
}
