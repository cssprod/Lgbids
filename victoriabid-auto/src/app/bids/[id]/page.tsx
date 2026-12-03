import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Inspector, type InspectorProps } from "@/components/inspector";
import { TenderWatch } from "@/components/live";
import { liveStatus } from "@/lib/live";
import { CATEGORIES, LOCALITY_BY_KEY } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { smtpConfigured } from "@/lib/email";
import { packageView, tenderView } from "@/lib/packages";
import { getProfile } from "@/lib/profile";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const t = await prisma.tender.findUnique({ where: { id }, select: { title: true } });
  return { title: t?.title ?? "Bid" };
}

export default async function BidPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await prisma.tender.findUnique({ where: { id }, include: { bidPackage: true, documents: { select: { id: true, kind: true, fileName: true, url: true, createdAt: true } }, source: { select: { name: true } } } });
  if (!row) notFound();
  const t = tenderView(row);
  const pkg = row.bidPackage ? packageView(row.bidPackage) : null;
  const profile = await getProfile();

  const props: InspectorProps = {
    tender: {
      id: t.id,
      title: t.title,
      buyer: t.buyer,
      referenceNo: t.referenceNo,
      locality: LOCALITY_BY_KEY.get(t.locality)?.name ?? "",
      url: t.url,
      status: t.status,
      isSample: t.isSample,
      sourceName: row.source.name,
      closingAt: t.closingAt?.toISOString() ?? null,
      submissionMethod: t.submissionMethod,
      submissionEmail: t.submissionEmail,
      score: t.score,
      decision: t.decision,
      categories: t.categories.map((c) => CATEGORIES[c].label),
      categoryKeys: t.categories,
      extracted: t.extracted,
      breakdown: t.breakdown,
      documents: row.documents.map((d) => ({ id: d.id, kind: d.kind, fileName: d.fileName, uploaded: d.url === "upload" })),
    },
    pkg: pkg
      ? {
          id: pkg.id,
          status: pkg.status,
          updatedAt: pkg.updatedAt.toISOString(),
          pricing: pkg.pricingSheet,
          totalPrice: pkg.totalPrice,
          totalCost: pkg.totalCost,
          marginPct: pkg.marginPct,
          letter: pkg.letter,
          letterEdited: pkg.letterEdited,
          pricingEdited: pkg.pricingEdited,
          compliance: pkg.complianceItems,
          acknowledged: pkg.acknowledged,
          submission: pkg.submission,
          submissionNote: pkg.submissionNote,
          approvedAt: pkg.approvedAt?.toISOString() ?? null,
        }
      : null,
    smtpReady: await smtpConfigured(),
    companyName: profile.companyName,
    threshold: profile.scoreThreshold,
  };

  return (
    <div className="space-y-4 pb-28">
      <Link href="/" className="-ml-2 inline-flex h-9 items-center gap-1 rounded-full px-2 text-sm transition-colors hover:bg-foreground/[0.06] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Approval Queue
      </Link>
      <TenderWatch initial={await liveStatus(id)} tenderId={id} />
      <Inspector {...props} />
    </div>
  );
}
