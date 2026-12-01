import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api.js';
import type { ActionResult, ProfileResponse } from '../../shared/api.js';
import { SERVICE_KEYS, SERVICE_LABELS, type Profile } from '../../shared/schemas.js';
import { emailProblem } from '../format.js';
import { useAction, useDocumentTitle } from '../hooks.js';
import { Callout, Check, ErrorBox, Field, Live, Loading } from '../components/ui.js';
import { AlertInboxForm, EmailForm } from './Settings.js';

/**
 * The first-run guide: one question group per screen, each saved as it is left, every step after
 * the business details skippable. It opens on its own until finished or skipped, and everything
 * in it can be changed later in Company profile and Settings.
 */

type StepKey = 'welcome' | 'business' | 'services' | 'alerts' | 'email' | 'finish';
const STEPS: { key: StepKey; label: string }[] = [
  { key: 'welcome', label: 'Welcome' },
  { key: 'business', label: 'Your business' },
  { key: 'services', label: 'What you do' },
  { key: 'alerts', label: 'Bid alerts' },
  { key: 'email', label: 'Sending e-mail' },
  { key: 'finish', label: 'First search' },
];

const KEY = 'ebgw-wizard-step';
function savedStep(): number {
  try {
    const n = Number(window.localStorage.getItem(KEY));
    return Number.isInteger(n) && n >= 0 && n < STEPS.length ? n : 0;
  } catch {
    return 0;
  }
}
function rememberStep(n: number): void {
  try {
    window.localStorage.setItem(KEY, String(n));
  } catch {
    // Not remembering the step only means starting from the top after a restart.
  }
}

export function WizardPage({ onDone }: { onDone: () => void }) {
  useDocumentTitle('Welcome');
  const [step, setStep] = useState(savedStep);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const finish = useAction();

  const load = () => {
    setError(null);
    api.get<ProfileResponse>('/api/profile').then((r) => setProfile(r.profile), (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };
  useEffect(load, []);

  const go = (n: number) => {
    const next = Math.max(0, Math.min(STEPS.length - 1, n));
    setStep(next);
    rememberStep(next);
    window.scrollTo({ top: 0 });
  };

  async function complete(firstSearch: boolean) {
    const ok = await finish.run(async () => {
      if (firstSearch) await api.post('/api/runs').catch(() => undefined);
      await api.post<ActionResult>('/api/wizard/complete');
      return true;
    });
    if (ok) onDone();
  }

  const current = STEPS[step]!;

  return (
    <main className="wizard" aria-labelledby="wizard-title">
      <header className="wizard-head">
        <p className="wizard-brand">Early Bids Get Work</p>
        <div className="progress" role="progressbar" aria-label="Set-up progress" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1} aria-valuetext={`Step ${step + 1} of ${STEPS.length}: ${current.label}`}>
          <span style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>
        <p className="muted small">
          Step {step + 1} of {STEPS.length} · {current.label}
        </p>
      </header>

      {error ? (
        <ErrorBox message={error} onRetry={load} />
      ) : !profile ? (
        <Loading />
      ) : (
        <div className="wizard-body">
          {current.key === 'welcome' ? (
            <section className="card form-card">
              <h1 id="wizard-title">Welcome. Let’s get your first bids in.</h1>
              <p>This takes about ten minutes. Early Bids Get Work will:</p>
              <ol className="wizard-list">
                <li><strong>Find</strong> gardening and landscaping bids around Greater Victoria, every few hours.</li>
                <li><strong>Check</strong> each one against your business and explain why it fits or does not.</li>
                <li><strong>Prepare</strong> your reply for you to review. Nothing is ever sent to a buyer without your approval.</li>
              </ol>
              <p className="hint">Everything stays on this computer. There is no account to create.</p>
              <div className="form-footer">
                <button type="button" className="btn btn-primary" onClick={() => go(1)}>
                  Start
                </button>
                <button type="button" className="btn btn-quiet" onClick={() => void complete(false)}>
                  Skip the guide
                </button>
                <Live message={finish.message} />
              </div>
            </section>
          ) : null}

          {current.key === 'business' ? (
            <BusinessStep profile={profile} onSaved={(p) => { setProfile(p); go(2); }} onBack={() => go(0)} />
          ) : null}

          {current.key === 'services' ? (
            <ServicesStep profile={profile} onSaved={(p) => { setProfile(p); go(3); }} onBack={() => go(1)} />
          ) : null}

          {current.key === 'alerts' ? (
            <>
              <section className="card form-card">
                <h1 id="wizard-title">Connect your bid alerts</h1>
                <p>
                  Most Greater Victoria bids are on BC Bid and Bonfire, which do not allow automated reading. They e-mail you about new bids instead, and
                  Early Bids Get Work reads those e-mails. This is the biggest step; you can also do it later, but you will see far fewer bids until it is done.
                </p>
              </section>
              <AlertInboxForm />
              <StepNav onBack={() => go(2)} onNext={() => go(4)} nextLabel="Next" skipLabel="Skip for now" />
            </>
          ) : null}

          {current.key === 'email' ? (
            <>
              <section className="card form-card">
                <h1 id="wizard-title">Sending e-mail</h1>
                <p>
                  To send a bid by e-mail you review and approve, Early Bids Get Work needs your e-mail account’s sending details. You can skip this and download
                  the prepared package instead.
                </p>
              </section>
              <EmailForm />
              <StepNav onBack={() => go(3)} onNext={() => go(5)} nextLabel="Next" skipLabel="Skip for now" />
            </>
          ) : null}

          {current.key === 'finish' ? (
            <section className="card form-card">
              <h1 id="wizard-title">You are ready</h1>
              <p>Start the first search now. It takes a few minutes; the bids appear on the Today page as they are found.</p>
              <Callout tone="info" title="Nothing is sent without you.">
                <p>Applications are prepared as drafts. You review each one and press send, or upload the package yourself.</p>
              </Callout>
              <div className="form-footer">
                <button type="button" className="btn btn-primary" onClick={() => void complete(true)} disabled={finish.busy}>
                  {finish.busy ? 'Starting…' : 'Run the first search'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => go(4)}>
                  Back
                </button>
                <button type="button" className="btn btn-quiet" onClick={() => void complete(false)} disabled={finish.busy}>
                  Go to Today without searching
                </button>
                <Live message={finish.message} />
              </div>
            </section>
          ) : null}
        </div>
      )}
    </main>
  );
}

function StepNav({ onBack, onNext, nextLabel, skipLabel }: { onBack: () => void; onNext: () => void; nextLabel: string; skipLabel: string }) {
  return (
    <div className="wizard-nav">
      <button type="button" className="btn btn-secondary" onClick={onBack}>
        Back
      </button>
      <button type="button" className="btn btn-primary" onClick={onNext}>
        {nextLabel}
      </button>
      <button type="button" className="btn btn-quiet" onClick={onNext}>
        {skipLabel}
      </button>
    </div>
  );
}

function BusinessStep({ profile, onSaved, onBack }: { profile: Profile; onSaved: (p: Profile) => void; onBack: () => void }) {
  const [p, setP] = useState(profile);
  const save = useAction();
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP({ ...p, [k]: v });
  const problem = emailProblem(p.email);
  const ready = p.legalName.trim() !== '' && p.contactName.trim() !== '' && p.phone.trim() !== '' && p.email.trim() !== '' && !problem;

  async function submit(e: FormEvent) {
    e.preventDefault();
    // The person who signs is, in a small business, the contact; it can be changed in Company profile.
    const next: Profile = { ...p, signatoryName: p.signatoryName || p.contactName, signatoryTitle: p.signatoryTitle || p.contactTitle };
    const r = await save.run(() => api.put<ProfileResponse>('/api/profile', next));
    if (r) onSaved(r.profile);
  }

  return (
    <form className="card form-card" onSubmit={submit} aria-labelledby="wizard-title">
      <h1 id="wizard-title">Your business</h1>
      <p className="muted">These details go on the bids you send. Only what you type here is ever stated to a buyer.</p>
      <div className="grid-2">
        <Field label="Company name" hint="The legal name, as on your business licence.">
          <input type="text" autoComplete="organization" value={p.legalName} onChange={(e) => set('legalName', e.target.value)} />
        </Field>
        <Field label="Trading name" optional hint="If you go by a different name.">
          <input type="text" value={p.tradeName} onChange={(e) => set('tradeName', e.target.value)} />
        </Field>
        <Field label="Contact person">
          <input type="text" autoComplete="name" value={p.contactName} onChange={(e) => set('contactName', e.target.value)} />
        </Field>
        <Field label="Phone">
          <input type="tel" autoComplete="tel" value={p.phone} onChange={(e) => set('phone', e.target.value)} />
        </Field>
        <Field label="E-mail" error={problem}>
          <input type="email" autoComplete="email" value={p.email} onChange={(e) => set('email', e.target.value)} />
        </Field>
        <Field label="City" optional>
          <input type="text" autoComplete="address-level2" value={p.city} onChange={(e) => set('city', e.target.value)} />
        </Field>
      </div>
      <p className="hint">Insurance, WorkSafeBC, GST, references and rates can be added later in Company profile.</p>
      <div className="form-footer">
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          Back
        </button>
        <button type="submit" className="btn btn-primary" disabled={save.busy || !ready}>
          {save.busy ? 'Saving…' : 'Save and continue'}
        </button>
        {!ready ? <p className="small muted">Fill in company name, contact, phone and e-mail to continue.</p> : null}
        <Live message={save.message} />
      </div>
    </form>
  );
}

function ServicesStep({ profile, onSaved, onBack }: { profile: Profile; onSaved: (p: Profile) => void; onBack: () => void }) {
  const [services, setServices] = useState(profile.services);
  const save = useAction();
  const any = SERVICE_KEYS.some((k) => services[k]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await save.run(() => api.put<ProfileResponse>('/api/profile', { ...profile, services }));
    if (r) onSaved(r.profile);
  }

  return (
    <form className="card form-card" onSubmit={submit} aria-labelledby="wizard-title">
      <h1 id="wizard-title">What work do you do?</h1>
      <p className="muted">Tick everything you would bid on. Bids for work you leave unticked are marked “not suitable”, so be honest rather than generous.</p>
      <div className="check-grid">
        {SERVICE_KEYS.map((k) => (
          <Check key={k} label={SERVICE_LABELS[k]} checked={services[k]} onChange={(v) => setServices({ ...services, [k]: v })} />
        ))}
      </div>
      <div className="form-footer">
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          Back
        </button>
        <button type="submit" className="btn btn-primary" disabled={save.busy || !any}>
          {save.busy ? 'Saving…' : 'Save and continue'}
        </button>
        {!any ? <p className="small muted">Tick at least one kind of work.</p> : null}
        <Live message={save.message} />
      </div>
    </form>
  );
}
