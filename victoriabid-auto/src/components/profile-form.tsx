"use client";

import { useState, useTransition } from "react";
import { Loader2, Save } from "lucide-react";
import { saveProfileAction, type ActionResult } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CATEGORIES, CATEGORY_KEYS, CERTIFICATIONS, EQUIPMENT, LOCALITIES } from "@/lib/constants";
import type { ProfileView } from "@/lib/profile";

export type Editable = Omit<ProfileView, "updatedAt">;

function Field({ label, name, hint, className, ...rest }: { label: string; name: string; hint?: string; className?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={className}>
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} className="mt-1.5" {...rest} />
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Checks({ name, options, selected }: { name: string; options: Record<string, string>; selected: string[] }) {
  return (
    <div className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
      {Object.entries(options).map(([key, label]) => (
        <label key={key} className="flex items-start gap-2 text-sm leading-snug">
          <Checkbox name={name} value={key} defaultChecked={selected.includes(key)} className="mt-0.5" /> {label}
        </label>
      ))}
    </div>
  );
}

const Groups = ({ names }: { names: string[] }) => <>{names.map((n) => <input key={n} type="hidden" name="groups" value={n} />)}</>;

export function CompanyFields({ p }: { p: Editable }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Company</CardTitle><CardDescription>Used in the letter heading, signature and contact line.</CardDescription></CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <Field label="Company name" name="companyName" defaultValue={p.companyName} required autoComplete="organization" />
        <Field label="Website" name="website" defaultValue={p.website} placeholder="https://" autoComplete="url" />
        <Field label="Contact / signatory" name="contactName" defaultValue={p.contactName} required autoComplete="name" />
        <Field label="Title" name="contactTitle" defaultValue={p.contactTitle} autoComplete="organization-title" />
        <Field label="E-mail" name="email" type="email" defaultValue={p.email} required hint="Receives a copy of every bid sent by e-mail." autoComplete="email" />
        <Field label="Phone" name="phone" type="tel" defaultValue={p.phone} required autoComplete="tel" />
        <Field label="Yard address" name="address" defaultValue={p.address} className="sm:col-span-2" autoComplete="street-address" />
        <Field label="Years in business" name="yearsInBusiness" type="number" min={0} defaultValue={p.yearsInBusiness ?? ""} hint="Leave blank to keep it out of letters." />
        <Field label="WorkSafeBC account number" name="worksafeAccount" defaultValue={p.worksafeAccount} />
        <Field label="GST number" name="gstNumber" defaultValue={p.gstNumber} />
      </CardContent>
    </Card>
  );
}

export function RatesFields({ p }: { p: Editable }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Crew rates &amp; margin</CardTitle><CardDescription>Every price is built from these.</CardDescription></CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <Field label="Crew member, $/hour" name="labourRate" type="number" step="0.5" min={0} defaultValue={p.labourRate} hint="All-in: wage, benefits, WorkSafeBC premium." />
        <Field label="Crew lead, $/hour" name="leadRate" type="number" step="0.5" min={0} defaultValue={p.leadRate} />
        <Field label="Equipment, $/crew-hour" name="equipmentRate" type="number" step="0.5" min={0} defaultValue={p.equipmentRate} hint="Mowers, truck, trailer, fuel." />
        <Field label="Overhead, %" name="overheadPct" type="number" step="0.5" min={0} defaultValue={p.overheadPct} />
        <Field label="Target margin, %" name="targetMarginPct" type="number" step="0.5" min={0} max={60} defaultValue={p.targetMarginPct} />
        <Field label="Yearly escalation, %" name="annualEscalationPct" type="number" step="0.5" min={0} defaultValue={p.annualEscalationPct} hint="Applied to years 2+ of multi-year bids." />
        <Field label="Largest crew" name="maxCrewSize" type="number" min={1} defaultValue={p.maxCrewSize} />
      </CardContent>
    </Card>
  );
}

export function AreaFields({ p }: { p: Editable }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Service area &amp; bid rules</CardTitle><CardDescription>How tenders are scored and when a package is drafted.</CardDescription></CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="yardLocality">Yard location</Label>
          <Select id="yardLocality" name="yardLocality" defaultValue={p.yardLocality} className="mt-1.5">
            {LOCALITIES.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
          </Select>
        </div>
        <Field label="Service radius, km" name="serviceRadiusKm" type="number" min={1} defaultValue={p.serviceRadiusKm} />
        <Field label="Longest drive, minutes" name="maxDriveMinutes" type="number" min={5} defaultValue={p.maxDriveMinutes} />
        <Field label="Auto-draft at score" name="scoreThreshold" type="number" min={0} max={100} defaultValue={p.scoreThreshold} hint="Bids at or above this are priced and drafted for you." />
      </CardContent>
    </Card>
  );
}

export function CapabilitiesFields({ p }: { p: Editable }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Capabilities</CardTitle><CardDescription>Tenders that need something you do not have lose points and show a compliance gap.</CardDescription></CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-3">
        <Groups names={["services", "certifications", "equipment"]} />
        <fieldset><legend className="mb-2 text-sm font-medium">Services you bid on</legend><Checks name="services" options={Object.fromEntries(CATEGORY_KEYS.map((k) => [k, CATEGORIES[k].label]))} selected={p.services} /></fieldset>
        <fieldset><legend className="mb-2 text-sm font-medium">Certifications held</legend><Checks name="certifications" options={CERTIFICATIONS} selected={p.certifications} /></fieldset>
        <fieldset><legend className="mb-2 text-sm font-medium">Equipment owned</legend><Checks name="equipment" options={EQUIPMENT} selected={p.equipment} /></fieldset>
      </CardContent>
    </Card>
  );
}

export function InsuranceFields({ p }: { p: Editable }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Insurance, safety &amp; letter content</CardTitle><CardDescription>Written into proposal letters exactly as you enter it.</CardDescription></CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <Groups names={["hasWorksafeClearance"]} />
        <Field label="CGL insurance, $ millions" name="cglCoverageMillions" type="number" step="0.5" min={0} defaultValue={p.cglCoverageMillions} />
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><Checkbox name="hasWorksafeClearance" defaultChecked={p.hasWorksafeClearance} /> Our WorkSafeBC account is in good standing (clearance letter available)</label>
        <div className="sm:col-span-2">
          <Label htmlFor="safetyRecord">Safety record</Label>
          <Textarea id="safetyRecord" name="safetyRecord" defaultValue={p.safetyRecord} className="mt-1.5" placeholder="e.g. No lost-time injuries since 2019; monthly toolbox talks; all crew hold Occupational First Aid Level 1." />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="environmentalPolicy">Environmental practice</Label>
          <Textarea id="environmentalPolicy" name="environmentalPolicy" defaultValue={p.environmentalPolicy} className="mt-1.5" placeholder="e.g. Battery-electric trimmers and blowers on all residential-area sites; green waste composted at a local facility." />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="referencesText">References</Label>
          <Textarea id="referencesText" name="referencesText" defaultValue={p.referencesText} className="mt-1.5" placeholder="Client, contact, phone, work done, years." />
        </div>
      </CardContent>
    </Card>
  );
}

export function ProfileForm({ profile: p, sample }: { profile: Editable; sample: boolean }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(async () => setResult(await saveProfileAction(data)));
      }}
      className="space-y-6"
    >
      {sample && (
        <p className="glass tone-amber tone-wash rounded-2xl px-4 py-3 text-sm">
          These are <strong>sample values</strong>. Replace them with your own; generated letters state only what is written here.
        </p>
      )}
      <CompanyFields p={p} />
      <div className="grid gap-6 lg:grid-cols-2">
        <RatesFields p={p} />
        <AreaFields p={p} />
      </div>
      <CapabilitiesFields p={p} />
      <InsuranceFields p={p} />

      <div className="glass-strong sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-3 rounded-full px-4 py-2.5">
        <span role="status" aria-live="polite" className="text-sm">
          {result && !result.ok && <span className="text-destructive">{result.error}</span>}
          {result?.ok && <span className="text-muted-foreground">{result.message}</span>}
        </span>
        <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} {pending ? "Saving and re-scoring…" : "Save profile & rules"}</Button>
      </div>
    </form>
  );
}
