import { prisma } from "@/lib/db";
import { buildPackageZip, fileSlug } from "@/lib/output";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const pkg = await prisma.bidPackage.findUnique({ where: { id }, include: { tender: true } });
  if (!pkg) return Response.json({ error: "Package not found." }, { status: 404 });
  const zip = await buildPackageZip(id);
  const name = `${fileSlug(pkg.tender)}-bid-package${pkg.status === "approved" ? "" : "-DRAFT"}.zip`;
  return new Response(Buffer.from(zip), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
}
