import { prisma } from "@/lib/db";
import { buildProposalPdf, fileSlug } from "@/lib/output";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const pkg = await prisma.bidPackage.findUnique({ where: { id }, include: { tender: true } });
  if (!pkg) return Response.json({ error: "Package not found." }, { status: 404 });
  const pdf = await buildProposalPdf(id);
  const name = `${fileSlug(pkg.tender)}-proposal${pkg.status === "approved" ? "" : "-DRAFT"}.pdf`;
  return new Response(Buffer.from(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${name}"`, "cache-control": "no-store" } });
}
