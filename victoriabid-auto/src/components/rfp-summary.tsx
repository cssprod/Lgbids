"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarClock, CheckCircle2, CircleAlert, CircleDashed, ExternalLink, FileText, Loader2, Paperclip, XCircle } from "lucide-react";
import { CategoryChip } from "@/components/bid-bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Select } from "@/components/ui/select";
import { cad, cn } from "@/lib/utils";
import type { ComplianceItem } from "@/lib/types";
import type { InspectorProps } from "./inspector";

const fmt = (iso: string | null, withTime = true) =>
  iso ? new Date(iso).toLocaleString("en-CA", { timeZone: "America/Vancouver", weekday: "short", month: "short", day: "numeric", year: "numeric", ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}) }) : "Not stated";

const METHOD: Record<string, string> = { email: "E-mail", bonfire: "Bonfire portal upload", bcbid: "BC Bid electronic bid", portal: "Online portal", hardcopy: "Sealed hard copy", unknown: "Not stated — check the notice" };

function StatusIcon({ status }: { status: ComplianceItem["status"] }) {
  if (status === "met") return <CheckCircle2 className="size-4 text-success" aria-label="Met" />;
  if (status === "attention") return <CircleAlert className="size-4 text-warning" aria-label="Needs attention" />;
  if (status === "expired") return <XCircle className="size-4 text-destructive" aria-label="Expired" />;
  return <CircleDashed className="size-4 text-destructive" aria-label="Missing" />;
}

export function RfpSummary({ tender, pkg, locked, onAcknowledge }: Pick<InspectorProps, "tender" | "pkg"> & { locked: boolean; onAcknowledge: (numbers: string[]) => void }) {
  const x = tender.extracted;
  const sv = x.siteVisit;
  const svPassed = sv.at ? new Date(sv.at) < new Date() : false;
  const blocking = pkg?.compliance.filter((c) => c.blocking).length ?? 0;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap gap-1.5">
            {tender.isSample && <Badge variant="outline">Sample</Badge>}
            {tender.categories.map((c, i) => <CategoryChip key={c} category={tender.categoryKeys[i]} label={c} />)}
          </div>
          <CardTitle className="text-lg">{tender.title}</CardTitle>
          <p className="text-sm text-muted-foreground">{tender.buyer}{tender.locality && ` · ${tender.locality}`} · via {tender.sourceName}</p>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Reference</dt><dd className="font-medium">{tender.referenceNo || x.referenceNo || "Not stated"}</dd>
            <dt className="text-muted-foreground">Closes</dt><dd className="font-medium">{fmt(tender.closingAt)}</dd>
            <dt className="text-muted-foreground">Submit by</dt><dd>{METHOD[tender.submissionMethod]}{tender.submissionEmail && <> — <span className="break-all">{tender.submissionEmail}</span></>}</dd>
            <dt className="text-muted-foreground">Term</dt><dd>{x.termMonths ? `${x.termMonths >= 12 ? `${Math.round(x.termMonths / 12)} year${x.termMonths >= 24 ? "s" : ""}` : `${x.termMonths} months`}${x.optionYears ? ` + ${x.optionYears} option year${x.optionYears > 1 ? "s" : ""}` : ""}` : "Not stated"}</dd>
            {x.totalAcres && <><dt className="text-muted-foreground">Area</dt><dd>{x.totalAcres} acres</dd></>}
            {x.estimatedValue && <><dt className="text-muted-foreground">Buyer estimate</dt><dd>{cad(x.estimatedValue)}</dd></>}
            {x.sites.length > 0 && <><dt className="text-muted-foreground">Sites</dt><dd>{x.sites.join(", ")}</dd></>}
          </dl>
          {tender.url && (
            <a href={tender.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex h-9 items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
              Open the notice <ExternalLink className="size-3.5" aria-hidden />
            </a>
          )}
        </CardContent>
      </Card>

      {sv.at && (
        <div role={sv.mandatory ? "alert" : undefined} className={cn("flex gap-3 rounded-xl border p-4 text-sm", sv.mandatory ? (svPassed ? "border-destructive/40 bg-destructive/10" : "border-warning/50 bg-warning/10") : "bg-card")}>
          <CalendarClock className={cn("mt-0.5 size-5 shrink-0", sv.mandatory ? (svPassed ? "text-destructive" : "text-warning") : "text-muted-foreground")} aria-hidden />
          <div>
            <p className="font-semibold">{sv.mandatory ? "Mandatory site meeting" : "Optional site meeting"}{svPassed && " — date has passed"}</p>
            <p>{fmt(sv.at)}{sv.location && ` · ${sv.location}`}</p>
            {sv.mandatory && !svPassed && <p className="mt-1 text-muted-foreground">Bids from companies that do not attend will be rejected.</p>}
          </div>
        </div>
      )}

      {tender.breakdown && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Why it scored {tender.score}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {tender.breakdown.blockers.map((b) => (
              <p key={b} className="flex gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {b}</p>
            ))}
            {tender.breakdown.factors.map((f) => (
              <div key={f.key}>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">{f.label}</span>
                  <span className="tabular-nums text-muted-foreground">{f.points}/{f.max}</span>
                </div>
                <Progress value={(f.points / f.max) * 100} label={f.label} className="mt-1" indicatorClassName={f.points / f.max >= 0.75 ? "from-success to-success" : f.points / f.max >= 0.45 ? "from-warning to-warning" : "from-destructive to-destructive"} />
                <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">{f.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {pkg && (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base">Compliance</CardTitle>
              <Badge variant={blocking ? "destructive" : "success"}>{blocking ? `${blocking} to resolve` : "Ready"}</Badge>
            </div>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2.5">
              {pkg.compliance.map((c) => {
                const addendum = c.key.startsWith("addendum:") ? c.key.slice(9) : null;
                return (
                  <li key={c.key} className="flex gap-2.5 text-sm">
                    <span className="mt-0.5"><StatusIcon status={c.status} /></span>
                    <div className="min-w-0 flex-1">
                      {addendum && !locked ? (
                        <label className="flex items-center gap-2 font-medium">
                          <Checkbox
                            checked={pkg.acknowledged.includes(addendum)}
                            onChange={(e) => onAcknowledge(e.target.checked ? [...pkg.acknowledged, addendum] : pkg.acknowledged.filter((a) => a !== addendum))}
                          />
                          I have read Addendum No. {addendum}
                        </label>
                      ) : (
                        <p className="font-medium">{c.label}</p>
                      )}
                      <p className="text-xs text-muted-foreground">{c.detail}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Extracted scope</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {x.scope.length === 0 ? <p className="text-sm text-muted-foreground">No scope items were recognised. Add the RFP document below so it can be read.</p> : (
            <ul className="space-y-1.5 text-sm">
              {x.scope.map((s, i) => (
                <li key={i} className="flex gap-2"><span className="text-muted-foreground">•</span><span>{s.description}</span></li>
              ))}
            </ul>
          )}
          {x.notes.length > 0 && <ul className="space-y-1 text-xs text-muted-foreground">{x.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          <p className="text-xs text-muted-foreground">Read by the {x.extractor === "ai" ? "AI reader" : "rule-based reader"}.</p>
        </CardContent>
      </Card>

      <Documents tenderId={tender.id} documents={tender.documents} />
    </div>
  );
}

function Documents({ tenderId, documents }: { tenderId: string; documents: InspectorProps["tender"]["documents"] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState("rfp");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const upload = (file: File) =>
    start(async () => {
      setError(null);
      const body = new FormData();
      body.set("file", file);
      body.set("kind", kind);
      const res = await fetch(`/api/tenders/${tenderId}/documents`, { method: "POST", body });
      if (!res.ok) setError((await res.json().catch(() => ({ error: "Upload failed." }))).error);
      else router.refresh();
    });
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">RFP documents &amp; addenda</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <ul className="space-y-1.5 text-sm">
          {documents.map((d) => (
            <li key={d.id} className="flex items-center gap-2"><FileText className="size-4 text-muted-foreground" aria-hidden /> <span className="min-w-0 truncate">{d.fileName}</span> <Badge variant="outline">{d.kind}</Badge></li>
          ))}
          {documents.length === 0 && <li className="text-muted-foreground">No documents yet. Portal notices (BC Bid, Bonfire) arrive without them: download the RFP from the portal and add it here.</li>}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={kind} onChange={(e) => setKind(e.target.value)} className="w-36" aria-label="Document type">
            <option value="rfp">RFP / tender</option>
            <option value="addendum">Addendum</option>
            <option value="form">Bid form</option>
          </Select>
          <input ref={input} type="file" aria-label="Document file" tabIndex={-1} accept=".pdf,.txt,application/pdf,text/plain" className="sr-only" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <Button variant="outline" size="sm" onClick={() => input.current?.click()} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Paperclip aria-hidden />} {pending ? "Reading…" : "Add document"}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">New documents are read straight away; the score, price and letter update unless you have edited them.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
