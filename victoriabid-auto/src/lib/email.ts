import nodemailer from "nodemailer";
import { getProfile } from "./profile";
import { config } from "./settings";
import { buildProposalPdf, fileSlug, loadLocked } from "./output";

/** Sending is set up in Profile → Connections, or with SMTP_URL (e.g. smtps://user:app-password@smtp.gmail.com:465). */
export async function smtpConfigured(): Promise<boolean> {
  return !!(await config()).SMTP_URL;
}

/**
 * Sends an approved e-mail-channel package to the address read from the
 * notice, with a blind copy to the company. Only called from the approval
 * step, after the person has confirmed the send.
 */
export async function sendPackage(packageId: string): Promise<string> {
  const cfg = await config();
  if (!cfg.SMTP_URL) throw new Error("E-mail sending is not set up. Add it in Company Profile & Rules → Connections.");
  const { pkg, tender } = await loadLocked(packageId);
  if (pkg.status !== "approved") throw new Error("Only approved packages can be sent.");
  if (tender.submissionMethod !== "email" || !tender.submissionEmail) throw new Error("This bid is not submitted by e-mail.");
  const profile = await getProfile();
  const transport = nodemailer.createTransport(cfg.SMTP_URL);
  const subject = `${tender.referenceNo ? `${tender.referenceNo} — ` : ""}${tender.title} — Proposal from ${profile.companyName}`;
  const info = await transport.sendMail({
    from: cfg.SMTP_FROM || `${profile.companyName} <${profile.email}>`,
    to: tender.submissionEmail,
    bcc: profile.email || undefined,
    replyTo: profile.email || undefined,
    subject,
    text: pkg.letter,
    attachments: [{ filename: `${fileSlug(tender)}-proposal.pdf`, content: Buffer.from(await buildProposalPdf(packageId)), contentType: "application/pdf" }],
  });
  return info.messageId;
}
