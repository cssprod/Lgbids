import type { AlertItem } from "./connectors/alerts";
import { formatLocal } from "./dates";
import { prisma } from "./db";
import type { ProfileView } from "./profile";

/**
 * Addendum alerts ("Addendum No. 2 has been issued for ...") amend a bid we
 * already have. Missing an addendum acknowledgement is a common reason bids
 * are rejected, so the addendum is attached to that bid, its checklist gains
 * "Addendum No. N acknowledged", and an approved bid that has not gone out
 * yet is re-opened for a fresh approval. Links in the alert are never opened.
 */

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

export interface AddendumCandidate {
  id: string;
  title: string;
  buyer: string;
  referenceNo: string;
}

/** Pure: the bid an addendum alert belongs to, by reference number, else by title. */
export function findAddendumTarget<T extends AddendumCandidate>(item: Pick<AlertItem, "referenceNo" | "title" | "buyer" | "addendum">, candidates: T[]): T | null {
  const ref = norm(item.referenceNo);
  if (ref.length >= 4) {
    const byRef = candidates.find((c) => norm(c.referenceNo) === ref);
    if (byRef) return byRef;
  }
  const title = norm(item.addendum?.baseTitle ?? item.title);
  if (title.length < 12) return null;
  const matches = candidates.filter((c) => {
    const t = norm(c.title);
    return t.length >= 12 && (t === title || t.includes(title) || title.includes(t));
  });
  if (matches.length === 1) return matches[0];
  // Several bids with similar titles: only accept one from the same buyer.
  const buyer = norm(item.buyer);
  const sameBuyer = matches.filter((c) => buyer && (norm(c.buyer).includes(buyer) || buyer.includes(norm(c.buyer))));
  return sameBuyer.length === 1 ? sameBuyer[0] : null;
}

/** Submission states where the bid has not left yet, so it can be re-opened. */
const NOT_YET_SENT = ["none", "email_queued", "ready_to_upload", "ready_hardcopy"];

export type AddendumOutcome = { matched: false } | { matched: true; tenderId: string; duplicate: boolean; reopened: boolean; afterSubmission: boolean };

export async function applyAddendumAlert(item: AlertItem, profile: ProfileView, analyse: (id: string, profile: ProfileView) => Promise<unknown>): Promise<AddendumOutcome> {
  const candidates = await prisma.tender.findMany({
    where: { isSample: false, status: { notIn: ["filtered"] } },
    select: { id: true, title: true, buyer: true, referenceNo: true },
  });
  const target = findAddendumTarget(item, candidates);
  if (!target) return { matched: false };

  const label = `Addendum No. ${item.addendum?.number ?? "?"}`;
  const fileName = `${label} (alert e-mail)`;
  const exists = await prisma.tenderDocument.findFirst({ where: { tenderId: target.id, url: "alert", fileName } });
  if (exists) return { matched: true, tenderId: target.id, duplicate: true, reopened: false, afterSubmission: false };

  // The alert's own wording is not copied: its closing line may be in another time zone.
  const text = [
    `${label} has been issued for this opportunity.`,
    item.closingAt ? `Closing date: ${formatLocal(item.closingAt)} (as shown in the alert).` : "",
    item.url ? `The addendum is on the portal (link in the alert e-mail: ${item.url}). Download it and add it to this bid so any changes are read.` : "",
  ].filter(Boolean).join("\n\n");
  await prisma.tenderDocument.create({ data: { tenderId: target.id, kind: "addendum", fileName, url: "alert", text } });

  const pkg = await prisma.bidPackage.findUnique({ where: { tenderId: target.id } });
  let reopened = false;
  let afterSubmission = false;
  if (pkg?.status === "approved") {
    if (NOT_YET_SENT.includes(pkg.submission)) {
      await prisma.bidPackage.update({
        where: { id: pkg.id },
        data: { status: "draft", approvedAt: null, submission: "none", lockedSnapshot: "", submissionNote: `Re-opened: ${label} was issued after you approved. Read it, acknowledge it and approve again.` },
      });
      await prisma.tender.update({ where: { id: target.id }, data: { status: "drafted" } });
      reopened = true;
    } else {
      afterSubmission = true;
      await prisma.bidPackage.update({ where: { id: pkg.id }, data: { submissionNote: `${pkg.submissionNote} ${label} was issued after this bid went out; check whether the buyer needs a revised bid or an acknowledgement.`.trim() } });
    }
  }
  await analyse(target.id, profile);
  return { matched: true, tenderId: target.id, duplicate: false, reopened, afterSubmission };
}
