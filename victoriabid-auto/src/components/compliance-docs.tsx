"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, Loader2, Trash2, Upload } from "lucide-react";
import { deleteComplianceDocAction } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { COMPLIANCE_DOC_KINDS, type ComplianceDocKind } from "@/lib/constants";

type Doc = { id: string; kind: string; fileName: string; expiresAt: string | null; uploadedAt: string };

export function ComplianceDocs({ docs }: { docs: Doc[] }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const now = Date.now();
  const missing = (Object.keys(COMPLIANCE_DOC_KINDS) as ComplianceDocKind[]).filter((k) => k !== "other" && k !== "pesticide" && !docs.some((d) => d.kind === k));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Master compliance documents</CardTitle>
        <CardDescription>Attached automatically to every bid package and merged into the final PDF. Expiry dates are checked against each closing date.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {missing.length > 0 && <p className="text-sm text-muted-foreground">Not uploaded yet: {missing.map((k) => COMPLIANCE_DOC_KINDS[k]).join(", ")}.</p>}
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card/40">
          {docs.map((d) => {
            const expired = d.expiresAt && new Date(d.expiresAt).getTime() < now;
            const soon = d.expiresAt && !expired && new Date(d.expiresAt).getTime() < now + 30 * 86_400_000;
            return (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <FileText className="size-4 text-muted-foreground" aria-hidden />
                <a href={`/api/compliance-docs/${d.id}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline">{d.fileName}</a>
                <Badge variant="secondary">{COMPLIANCE_DOC_KINDS[d.kind as ComplianceDocKind] ?? d.kind}</Badge>
                {d.expiresAt && <Badge variant={expired ? "destructive" : soon ? "warning" : "outline"}>{expired ? "Expired" : "Valid to"} {new Date(d.expiresAt).toLocaleDateString("en-CA", { timeZone: "America/Vancouver" })}</Badge>}
                <Button variant="ghost" size="icon" aria-label={`Delete ${d.fileName}`} onClick={() => start(async () => { await deleteComplianceDocAction(d.id); router.refresh(); })}>
                  <Trash2 aria-hidden />
                </Button>
              </li>
            );
          })}
          {docs.length === 0 && <li className="px-3 py-4 text-sm text-muted-foreground">No documents yet.</li>}
        </ul>
        <form
          ref={form}
          className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_15rem_10rem_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            const body = new FormData(e.currentTarget);
            start(async () => {
              setError(null);
              const res = await fetch("/api/compliance-docs", { method: "POST", body });
              if (!res.ok) setError((await res.json().catch(() => ({ error: "Upload failed." }))).error);
              else {
                form.current?.reset();
                router.refresh();
              }
            });
          }}
        >
          <div>
            <Label htmlFor="doc-file">File (PDF)</Label>
            <Input id="doc-file" name="file" type="file" accept="application/pdf,.pdf,image/*" required className="mt-1.5" />
          </div>
          <div>
            <Label htmlFor="doc-kind">Document</Label>
            <Select id="doc-kind" name="kind" className="mt-1.5" defaultValue="worksafe">
              {Object.entries(COMPLIANCE_DOC_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor="doc-exp">Expires (optional)</Label>
            <Input id="doc-exp" name="expiresAt" type="date" className="mt-1.5" />
          </div>
          <Button type="submit" variant="outline" disabled={pending}>{pending ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />} Upload</Button>
        </form>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
