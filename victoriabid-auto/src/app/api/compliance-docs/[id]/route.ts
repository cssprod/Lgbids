import { prisma } from "@/lib/db";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const doc = await prisma.complianceDoc.findUnique({ where: { id } });
  if (!doc) return Response.json({ error: "Document not found." }, { status: 404 });
  return new Response(Buffer.from(doc.data), { headers: { "content-type": doc.mimeType, "content-disposition": `inline; filename="${doc.fileName.replace(/"/g, "")}"`, "cache-control": "no-store" } });
}
