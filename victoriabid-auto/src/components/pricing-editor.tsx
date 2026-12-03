"use client";

import { useEffect, useState } from "react";
import { Info } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cad, cn } from "@/lib/utils";
import type { PricingSheet } from "@/lib/types";

export type LineEdit = { id: string; crewSize?: number; hoursPerVisit?: number; visitsPerYear?: number; materialsCost?: number };

const SEASON: Record<string, string> = { growing: "Apr–Oct", dormant: "Nov–Mar", winter: "Nov–Mar", year: "Year-round" };

function NumberCell({ value, onCommit, step = 1, disabled, label, className }: { value: number; onCommit: (v: number) => void; step?: number; disabled: boolean; label: string; className?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number(text);
    if (Number.isFinite(n) && n >= 0 && n !== value) onCommit(n);
    else setText(String(value));
  };
  return (
    <Input
      type="number"
      inputMode="decimal"
      min={0}
      step={step}
      value={text}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className={cn("h-8 w-[4.5rem] px-2 text-right tabular-nums", className)}
    />
  );
}

export function PricingEditor({ sheet, locked, saving, onEdit, onMargin, edited }: { sheet: PricingSheet; locked: boolean; saving: boolean; edited: boolean; onEdit: (edit: LineEdit) => void; onMargin: (m: number) => void }) {
  const [margin, setMargin] = useState(sheet.marginPct);
  useEffect(() => setMargin(sheet.marginPct), [sheet.marginPct]);
  const profit = sheet.totalPrice - sheet.totalCost;
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Pricing</CardTitle>
            <CardDescription>{edited ? "Edited by you." : "Auto-priced from the extracted scope and your rates."} Change crew, hours, visits or materials; totals update.</CardDescription>
          </div>
          <span className={cn("text-xs text-muted-foreground transition-opacity", saving ? "opacity-100" : "opacity-0")} aria-live="polite">{saving ? "Recalculating…" : ""}</span>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="-mx-5 overflow-x-auto px-5">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-2 font-medium">Service</th>
                <th className="px-1 py-2 font-medium">Season</th>
                <th className="px-1 py-2 text-right font-medium">Crew</th>
                <th className="px-1 py-2 text-right font-medium">Crew-hrs/visit</th>
                <th className="px-1 py-2 text-right font-medium">Visits/yr</th>
                <th className="px-1 py-2 text-right font-medium">Materials</th>
                <th className="py-2 pl-2 text-right font-medium">Annual cost</th>
              </tr>
            </thead>
            <tbody>
              {sheet.lines.map((l) => (
                <tr key={l.id} className="border-b last:border-0">
                  <td className="py-2 pr-2 font-medium">{l.label}</td>
                  <td className="px-1 py-2 text-xs text-muted-foreground">{SEASON[l.season]}</td>
                  <td className="px-1 py-2 text-right"><NumberCell label={`${l.label} crew size`} value={l.crewSize} disabled={locked} onCommit={(v) => onEdit({ id: l.id, crewSize: v })} className="w-14" /></td>
                  <td className="px-1 py-2 text-right"><NumberCell label={`${l.label} crew-hours per visit`} value={l.hoursPerVisit} step={0.25} disabled={locked} onCommit={(v) => onEdit({ id: l.id, hoursPerVisit: v })} /></td>
                  <td className="px-1 py-2 text-right"><NumberCell label={`${l.label} visits per year`} value={l.visitsPerYear} disabled={locked} onCommit={(v) => onEdit({ id: l.id, visitsPerYear: v })} className="w-16" /></td>
                  <td className="px-1 py-2 text-right"><NumberCell label={`${l.label} materials per year`} value={Math.round(l.materialsCost)} step={10} disabled={locked} onCommit={(v) => onEdit({ id: l.id, materialsCost: v })} className="w-20" /></td>
                  <td className="py-2 pl-2 text-right tabular-nums">{cad(l.directCost)}</td>
                </tr>
              ))}
              <tr className="text-muted-foreground">
                <td className="py-2 pr-2">Travel from yard</td>
                <td colSpan={5} className="px-1 py-2 text-xs">{sheet.travelHours.toFixed(1)} crew-hours a year</td>
                <td className="py-2 pl-2 text-right tabular-nums">{cad(sheet.travelCost)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="grid gap-4 rounded-2xl bg-foreground/[0.05] p-4 sm:grid-cols-2">
          <div className="space-y-1.5">
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Direct cost / year</dt><dd className="tabular-nums">{cad(sheet.directCostPerYear)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Overhead ({sheet.overheadPct}%)</dt><dd className="tabular-nums">{cad(sheet.overheadCost)}</dd></div>
            <div className="flex justify-between font-medium"><dt>Annual price</dt><dd className="tabular-nums">{cad(sheet.annualPrice)}</dd></div>
            {sheet.years > 1 && <div className="flex justify-between text-xs text-muted-foreground"><dt>By year (+{sheet.escalationPct}%/yr)</dt><dd className="tabular-nums">{sheet.yearlyPrices.map((p) => cad(p)).join(" · ")}</dd></div>}
            </dl>
          <p className="text-xs text-muted-foreground">Work split: {sheet.seasonSplit.growing}% Apr–Oct mowing season · {sheet.seasonSplit.dormant}% Nov–Mar leaf/snow</p>
          </div>
          <div className="space-y-2">
            <label htmlFor="margin" className="flex items-center justify-between text-sm font-medium">
              Target margin <span className="tabular-nums">{margin}%</span>
            </label>
            <input
              id="margin"
              type="range"
              min={5}
              max={45}
              step={1}
              value={margin}
              disabled={locked}
              onChange={(e) => setMargin(Number(e.target.value))}
              onPointerUp={() => margin !== sheet.marginPct && onMargin(margin)}
              onKeyUp={() => margin !== sheet.marginPct && onMargin(margin)}
              className="h-6 w-full cursor-pointer accent-[var(--primary)] disabled:cursor-not-allowed"
            />
            <div className="flex items-end justify-between border-t pt-2">
              <div>
                <p className="text-xs text-muted-foreground">Total bid price{sheet.years > 1 ? ` (${sheet.years} years)` : ""}</p>
                <p className="text-2xl font-semibold tabular-nums">{cad(sheet.totalPrice)}</p>
              </div>
              <p className="text-right text-xs text-muted-foreground">{cad(profit)} profit<br />{sheet.totalPrice ? Math.round((profit / sheet.totalPrice) * 1000) / 10 : 0}% of price</p>
            </div>
          </div>
        </div>

        {sheet.assumptions.length > 0 && (
          <details className="text-xs text-muted-foreground">
            <summary className="-mx-2 inline-flex h-8 cursor-pointer list-none items-center gap-1 rounded-full px-2 transition-colors hover:bg-foreground/[0.06] hover:text-foreground"><Info className="size-3.5" aria-hidden /> {sheet.assumptions.length} pricing assumption{sheet.assumptions.length > 1 ? "s" : ""} to check</summary>
            <ul className="mt-2 list-disc space-y-0.5 pl-5">{sheet.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
