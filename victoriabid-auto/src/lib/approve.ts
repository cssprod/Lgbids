import { prisma } from "./db";
import { sendPackage, smtpConfigured } from "./email";
import { packageView, tenderView } from "./packages";

export interface ApproveOptions {
  /** E-mail channel only: send now (true) or keep it ready to send by hand. */
  send: boolean;
  /** The person confirmed they have dealt with the blocking checklist items. */
  acceptBlocking: boolean;
}

/**
 * The single human gate. Locks the package (pricing, letter, compliance are
 * frozen into lockedSnapshot), then e-mails it or marks it ready to upload.
 */
export async function approvePackage(packageId: string, opts: ApproveOptions) {
  const pkg = await prisma.bidPackage.findUniqueOrThrow({ where: { id: packageId }, include: { tender: true } });
  if (pkg.status !== "draft") throw new Error("This package has already been approved or archived.");
  const view = packageView(pkg);
  const tender = tenderView(pkg.tender);
  const blocking = view.complianceItems.filter((i) => i.blocking);
  if (blocking.length && !opts.acceptBlocking) throw new Error(`Confirm the ${blocking.length} open checklist item(s) before approving.`);
  if (tender.closingAt && tender.closingAt < new Date()) throw new Error("This tender has closed.");

  const method = tender.submissionMethod;
  const submission = method === "email" ? "email_queued" : method === "hardcopy" ? "ready_hardcopy" : "ready_to_upload";
  await prisma.bidPackage.update({
    where: { id: packageId },
    data: {
      status: "approved",
      approvedAt: new Date(),
      submission,
      submissionNote: method === "email" ? `Ready to e-mail to ${tender.submissionEmail}.` : "Download the package and upload it through the portal before the closing time.",
      lockedSnapshot: JSON.stringify({ pricing: view.pricingSheet, letter: pkg.letter, compliance: view.complianceItems, extracted: tender.extracted, approvedAt: new Date().toISOString() }),
    },
  });
  await prisma.tender.update({ where: { id: pkg.tenderId }, data: { status: "approved" } });

  if (method === "email" && opts.send && (await smtpConfigured())) {
    // Mark before sending so a crash mid-send is never retried automatically.
    await prisma.bidPackage.update({ where: { id: packageId }, data: { submission: "email_sending" } });
    try {
      const id = await sendPackage(packageId);
      await prisma.bidPackage.update({ where: { id: packageId }, data: { submission: "email_sent", submissionNote: `Sent to ${tender.submissionEmail} (message ${id}).` } });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await prisma.bidPackage.update({ where: { id: packageId }, data: { submission: "email_queued", submissionNote: `Sending failed: ${message} The package is approved; send it again or e-mail it yourself.` } });
    }
  }
}

/** Retry for an approved e-mail package whose send failed or was deferred. */
export async function sendApproved(packageId: string) {
  const pkg = await prisma.bidPackage.findUniqueOrThrow({ where: { id: packageId }, include: { tender: true } });
  if (pkg.status !== "approved" || pkg.submission !== "email_queued") throw new Error("Only approved e-mail packages waiting to be sent can be sent.");
  await prisma.bidPackage.update({ where: { id: packageId }, data: { submission: "email_sending" } });
  try {
    const id = await sendPackage(packageId);
    await prisma.bidPackage.update({ where: { id: packageId }, data: { submission: "email_sent", submissionNote: `Sent to ${pkg.tender.submissionEmail} (message ${id}).` } });
  } catch (error) {
    await prisma.bidPackage.update({ where: { id: packageId }, data: { submission: "email_queued", submissionNote: `Sending failed: ${error instanceof Error ? error.message : String(error)}` } });
    throw error;
  }
}

export async function markSubmitted(packageId: string) {
  await prisma.bidPackage.update({ where: { id: packageId }, data: { submission: "submitted", submissionNote: `Marked as submitted on ${new Date().toLocaleDateString("en-CA")}.` } });
}

/** "Pass / Archive": the tender leaves the queue; nothing is sent. */
export async function passTender(tenderId: string) {
  await prisma.tender.update({ where: { id: tenderId }, data: { status: "passed" } });
  await prisma.bidPackage.updateMany({ where: { tenderId, status: "draft" }, data: { status: "archived" } });
}

/** Undo a pass: back into the ranked list, draft restored if there was one. */
export async function restoreTender(tenderId: string) {
  const pkg = await prisma.bidPackage.findUnique({ where: { tenderId } });
  await prisma.tender.update({ where: { id: tenderId }, data: { status: pkg ? "drafted" : "ranked" } });
  if (pkg?.status === "archived") await prisma.bidPackage.update({ where: { tenderId }, data: { status: "draft" } });
}
