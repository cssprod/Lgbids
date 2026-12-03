import { revalidatePath } from "next/cache";
import { DateTime } from "luxon";
import { COMPLIANCE_DOC_KINDS, ZONE } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { rescoreOpen } from "@/lib/pipeline";

const MAX_BYTES = 15 * 1024 * 1024;

/** Stores a master compliance PDF (WorkSafeBC letter, insurance certificate...) attached to every package. */
export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("file");
  const kind = String(form.get("kind"));
  const expires = String(form.get("expiresAt") ?? "");
  if (!(kind in COMPLIANCE_DOC_KINDS)) return Response.json({ error: "Choose what kind of document this is." }, { status: 400 });
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: "Choose a file." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "That file is larger than 15 MB." }, { status: 413 });
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  await prisma.complianceDoc.create({
    data: {
      kind,
      fileName: file.name,
      mimeType: isPdf ? "application/pdf" : file.type || "application/octet-stream",
      data: new Uint8Array(await file.arrayBuffer()),
      // Expiry dates are read as the end of that day in Victoria.
      expiresAt: /^\d{4}-\d{2}-\d{2}$/.test(expires) ? DateTime.fromISO(expires, { zone: ZONE }).endOf("day").toJSDate() : null,
    },
  });
  await rescoreOpen();
  revalidatePath("/profile");
  revalidatePath("/");
  return Response.json({ ok: true });
}
