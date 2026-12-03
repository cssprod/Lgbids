import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { analyseTender } from "@/lib/pipeline";
import { getProfile } from "@/lib/profile";

const MAX_BYTES = 25 * 1024 * 1024;

async function textOf(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  return new TextDecoder().decode(bytes);
}

/** Adds an RFP / addendum to a tender, reads it, and re-runs extraction, scoring and drafting. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tender = await prisma.tender.findUnique({ where: { id } });
  if (!tender) return Response.json({ error: "Tender not found." }, { status: 404 });
  const form = await req.formData();
  const file = form.get("file");
  const kind = ["rfp", "addendum", "form", "drawing"].includes(String(form.get("kind"))) ? String(form.get("kind")) : "rfp";
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: "Choose a PDF or text file." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "That file is larger than 25 MB." }, { status: 413 });
  let text: string;
  try {
    text = await textOf(file);
  } catch {
    return Response.json({ error: "That file could not be read. Scanned PDFs without a text layer cannot be read; type the key facts into a .txt file instead." }, { status: 422 });
  }
  if (!text.trim()) return Response.json({ error: "No text found in that file (it may be a scanned image)." }, { status: 422 });
  await prisma.tenderDocument.create({ data: { tenderId: id, kind, fileName: file.name, url: "upload", text } });
  const profile = await getProfile();
  await analyseTender(id, profile);
  revalidatePath(`/bids/${id}`);
  revalidatePath("/");
  return Response.json({ ok: true });
}
