import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { COMPLIANCE_DOC_KINDS, type ComplianceDocKind } from "./constants";
import { formatLocal } from "./dates";
import { prisma } from "./db";
import { packageView, tenderView } from "./packages";
import { seasonLabel } from "./pricing";
import type { ComplianceItem, PricingSheet } from "./types";

const PAGE = { w: 612, h: 792, margin: 56 };
const INK = rgb(0.11, 0.13, 0.12);
const MUTED = rgb(0.4, 0.43, 0.41);
const ACCENT = rgb(0.13, 0.4, 0.27);

const cad = (n: number) => `$${n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** pdf-lib's standard fonts only cover WinAnsi; swap the few characters our text uses that it lacks. */
const safe = (s: string) => s.replace(/[−]/g, "-").replace(/[→]/g, "->").replace(/[^\x00-\xFF–—‘’“”•…€]/g, "");

class Writer {
  page!: PDFPage;
  y = 0;
  constructor(private doc: PDFDocument, private font: PDFFont, private bold: PDFFont, private footer: string) {
    this.newPage();
  }
  newPage() {
    this.page = this.doc.addPage([PAGE.w, PAGE.h]);
    this.y = PAGE.h - PAGE.margin;
    this.page.drawText(safe(this.footer), { x: PAGE.margin, y: 28, size: 8, font: this.font, color: MUTED });
  }
  ensure(h: number) {
    if (this.y - h < PAGE.margin) this.newPage();
  }
  wrap(text: string, size: number, font: PDFFont, width: number): string[] {
    const out: string[] = [];
    for (const para of safe(text).split("\n")) {
      let line = "";
      for (const word of para.split(/(\s+)/)) {
        const next = line + word;
        if (font.widthOfTextAtSize(next, size) > width && line.trim()) {
          out.push(line.trimEnd());
          line = word.trimStart();
        } else line = next;
      }
      out.push(line);
    }
    return out;
  }
  text(text: string, opts: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; gap?: number; x?: number; width?: number } = {}) {
    const size = opts.size ?? 10.5;
    const font = opts.bold ? this.bold : this.font;
    const x = opts.x ?? PAGE.margin;
    const lines = this.wrap(text, size, font, opts.width ?? PAGE.w - x - PAGE.margin);
    for (const l of lines) {
      this.ensure(size * 1.45);
      this.page.drawText(l, { x, y: this.y - size, size, font, color: opts.color ?? INK });
      this.y -= size * 1.45;
    }
    this.y -= opts.gap ?? 0;
  }
  row(cells: string[], widths: number[], opts: { bold?: boolean; size?: number; shade?: boolean } = {}) {
    const size = opts.size ?? 9;
    this.ensure(size * 2);
    if (opts.shade) this.page.drawRectangle({ x: PAGE.margin - 4, y: this.y - size * 1.6, width: PAGE.w - PAGE.margin * 2 + 8, height: size * 1.9, color: rgb(0.93, 0.95, 0.93) });
    let x = PAGE.margin;
    cells.forEach((c, i) => {
      const font = opts.bold ? this.bold : this.font;
      const right = i > 0;
      const t = this.wrap(c, size, font, widths[i] - 6)[0] ?? "";
      const w = font.widthOfTextAtSize(t, size);
      this.page.drawText(t, { x: right ? x + widths[i] - w - 4 : x, y: this.y - size * 1.1, size, font, color: INK });
      x += widths[i];
    });
    this.y -= size * 1.9;
  }
  rule() {
    this.ensure(10);
    this.page.drawLine({ start: { x: PAGE.margin, y: this.y - 4 }, end: { x: PAGE.w - PAGE.margin, y: this.y - 4 }, thickness: 0.6, color: rgb(0.8, 0.83, 0.8) });
    this.y -= 12;
  }
}

function pricingSection(w: Writer, sheet: PricingSheet) {
  w.newPage();
  w.text("Pricing sheet", { size: 16, bold: true, color: ACCENT, gap: 6 });
  w.text(`All prices in Canadian dollars, excluding GST. ${sheet.years > 1 ? `${sheet.years}-year term with ${sheet.escalationPct}% yearly escalation.` : "Single-year price."}`, { size: 9, color: MUTED, gap: 8 });
  const widths = [190, 70, 45, 55, 70, 70];
  w.row(["Service", "Season", "Crew", "Visits/yr", "Hours/yr", "Annual cost"], widths, { bold: true, shade: true });
  for (const l of sheet.lines) w.row([l.label, seasonLabel(l.season), String(l.crewSize), String(l.visitsPerYear), l.labourHours.toFixed(1), cad(l.directCost)], widths);
  w.row(["Travel (yard to sites)", "", "", "", sheet.travelHours.toFixed(1), cad(sheet.travelCost)], widths);
  w.rule();
  const sum = [190, 310];
  w.row(["Direct cost per year", cad(sheet.directCostPerYear)], sum);
  w.row([`Overhead (${sheet.overheadPct}%)`, cad(sheet.overheadCost)], sum);
  w.row(["Annual price", cad(sheet.annualPrice)], sum, { bold: true });
  sheet.yearlyPrices.forEach((p, i) => w.row([`Year ${i + 1}`, cad(p)], sum));
  w.row(["Total bid price", cad(sheet.totalPrice)], sum, { bold: true, shade: true, size: 10 });
  w.text(`Season split of the work: ${sheet.seasonSplit.growing}% April–October, ${sheet.seasonSplit.dormant}% November–March.`, { size: 9, color: MUTED, gap: 4 });
}

function complianceSection(w: Writer, items: ComplianceItem[]) {
  w.newPage();
  w.text("Compliance summary", { size: 16, bold: true, color: ACCENT, gap: 8 });
  for (const i of items) {
    const mark = i.status === "met" ? "[OK]" : i.status === "attention" ? "[!]" : "[MISSING]";
    w.text(`${mark}  ${i.label}`, { bold: true, size: 10 });
    w.text(i.detail, { size: 9, color: MUTED, x: PAGE.margin + 14, gap: 4 });
  }
}

export async function loadLocked(packageId: string) {
  const pkg = await prisma.bidPackage.findUniqueOrThrow({ where: { id: packageId }, include: { tender: true } });
  const view = packageView(pkg);
  return { pkg, view, tender: tenderView(pkg.tender) };
}

/** The single submission PDF: letter, pricing sheet, compliance summary, then the stored compliance PDFs. */
export async function buildProposalPdf(packageId: string): Promise<Uint8Array> {
  const { pkg, view, tender } = await loadLocked(packageId);
  const doc = await PDFDocument.create();
  doc.setTitle(`${tender.title} — proposal`);
  doc.setCreator("VictoriaBid Auto");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const footer = `${tender.referenceNo || tender.title} · ${pkg.status === "approved" ? `Final — approved ${formatLocal(pkg.approvedAt)}` : "DRAFT — not yet approved"}`;
  const w = new Writer(doc, font, bold, footer);
  w.text(pkg.letter, { size: 10.5 });
  if (view.pricingSheet) pricingSection(w, view.pricingSheet);
  complianceSection(w, view.complianceItems);

  const ids = view.complianceItems.map((i) => i.docId).filter((d): d is string => !!d);
  const docs = await prisma.complianceDoc.findMany({ where: { id: { in: ids } } });
  for (const d of docs) {
    if (d.mimeType !== "application/pdf") continue;
    try {
      const src = await PDFDocument.load(d.data, { ignoreEncryption: true });
      const pages = await doc.copyPages(src, src.getPageIndices());
      pages.forEach((p) => doc.addPage(p));
    } catch {
      // A damaged attachment is still in the ZIP; the summary page lists it.
    }
  }
  return doc.save();
}

function pricingCsv(sheet: PricingSheet): string {
  const rows = [["Service", "Season", "Crew size", "Hours per visit", "Visits per year", "Labour hours", "Labour", "Equipment", "Materials", "Annual direct cost"]];
  for (const l of sheet.lines) rows.push([l.label, seasonLabel(l.season), l.crewSize, l.hoursPerVisit, l.visitsPerYear, l.labourHours, l.labourCost, l.equipmentCost, l.materialsCost, l.directCost].map(String));
  rows.push(["Travel", "", "", "", "", String(sheet.travelHours), "", "", "", String(sheet.travelCost)]);
  rows.push(["Overhead", "", "", "", "", "", "", "", "", String(sheet.overheadCost)]);
  rows.push(["Annual price", "", "", "", "", "", "", "", "", String(sheet.annualPrice)]);
  rows.push(["Total bid price", "", "", "", "", "", "", "", "", String(sheet.totalPrice)]);
  return rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\r\n");
}

export function submissionInstructions(t: ReturnType<typeof tenderView>): string {
  const x = t.extracted;
  const lines = [`${t.title}`, `${t.buyer}${t.referenceNo ? ` — ${t.referenceNo}` : ""}`, `Closing: ${formatLocal(t.closingAt)}`, ""];
  switch (t.submissionMethod) {
    case "email":
      lines.push(`Submit by e-mail to ${t.submissionEmail}. Attach proposal.pdf and put "${t.referenceNo || t.title}" in the subject line.`);
      break;
    case "bonfire":
      lines.push("Submit through the buyer's Bonfire portal: sign in, open the opportunity, upload proposal.pdf in the requested slots, complete any questionnaires and press Submit. Bonfire accepts nothing after the closing time.");
      break;
    case "bcbid":
      lines.push("Submit through BC Bid: sign in with your Business BCeID, open the opportunity, upload proposal.pdf and complete the electronic bid form.");
      break;
    case "hardcopy":
      lines.push("Print proposal.pdf, sign the bid form and deliver it in a sealed envelope marked with the reference number to the address in the tender documents.");
      break;
    default:
      lines.push(`Submit as described in the tender documents${x.submission.detail ? `: ${x.submission.detail}` : "."}`);
  }
  if (x.addenda.length) lines.push("", `Acknowledge addenda ${x.addenda.map((a) => a.number).join(", ")} on the bid form.`);
  if (t.url) lines.push("", `Notice: ${t.url}`);
  return lines.join("\n");
}

/** The ZIP export: final PDF, pricing CSV, original compliance documents, instructions and the extracted RFP data. */
export async function buildPackageZip(packageId: string): Promise<Uint8Array> {
  const { view, tender } = await loadLocked(packageId);
  const zip = new JSZip();
  zip.file("proposal.pdf", await buildProposalPdf(packageId));
  zip.file("cover-letter.txt", view.letter);
  if (view.pricingSheet) zip.file("pricing.csv", pricingCsv(view.pricingSheet));
  zip.file("SUBMISSION-INSTRUCTIONS.txt", submissionInstructions(tender));
  zip.file("rfp-extracted.json", JSON.stringify(tender.extracted, null, 2));
  const ids = view.complianceItems.map((i) => i.docId).filter((d): d is string => !!d);
  for (const d of await prisma.complianceDoc.findMany({ where: { id: { in: ids } } })) {
    zip.file(`compliance/${COMPLIANCE_DOC_KINDS[d.kind as ComplianceDocKind] ?? d.kind} - ${d.fileName}`, d.data);
  }
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

export function fileSlug(t: { referenceNo: string; title: string }): string {
  return (t.referenceNo || t.title).replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "bid";
}
