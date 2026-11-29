import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from './Icon.js';
import { useToast } from './Toast.js';
import { startHanzoLogin, signOutHanzo } from '../lib/hanzoAuth.js';
import {
  getHanzoSyncState,
  onHanzoSyncChange,
  resetPreviewWorkspace,
  seedGreaterVictoriaToHanzoBase,
  syncFromHanzoBase,
  type HanzoSyncState,
} from '../lib/hanzoBackend.js';

/**
 * Top bar rendered only in the Hanzo cloud build (`VITE_HANZO=1`).
 *
 * - Signed out: shows instant preview status and a primary "Sign in with Hanzo"
 *   button so visitors can immediately explore Greater Victoria bids and switch
 *   to live Hanzo Base cloud sync whenever ready.
 * - Signed in: shows user identity, live Hanzo Base sync state, a 1-click
 *   "Seed Greater Victoria sample bids to Hanzo Base" action when collections
 *   are empty, manual Sync, and Sign out.
 */
export function HanzoBar() {
  const [sync, setSync] = useState<HanzoSyncState>(() => getHanzoSyncState());
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    const off = onHanzoSyncChange(setSync);
    // Ensure initial sync check runs so we know whether Base is empty right away.
    void syncFromHanzoBase().catch(() => {});
    return off;
  }, []);

  async function handleSignIn() {
    setBusy(true);
    try {
      await startHanzoLogin();
    } catch (err) {
      setBusy(false);
      toast({ ok: false, text: err instanceof Error ? err.message : 'Could not start Hanzo sign-in.' });
    }
  }

  async function handleSeed() {
    setBusy(true);
    try {
      const counts = await seedGreaterVictoriaToHanzoBase();
      toast({
        ok: true,
        text: `Seeded ${counts.opportunities} Greater Victoria bids, ${counts.applications} applications, and ${counts.calendarEvents} calendar events to Hanzo Base.`,
      });
      navigate(0);
    } catch (err) {
      toast({ ok: false, text: err instanceof Error ? err.message : 'Could not seed Hanzo Base.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSync() {
    setBusy(true);
    try {
      await syncFromHanzoBase(true);
      toast({ ok: true, text: 'Synced latest records from Hanzo Base.' });
      navigate(0);
    } catch (err) {
      toast({ ok: false, text: err instanceof Error ? err.message : 'Sync failed.' });
    } finally {
      setBusy(false);
    }
  }

  function handleSignOut() {
    signOutHanzo();
    toast({ ok: true, text: 'Signed out. Switched back to local preview mode.' });
    navigate(0);
  }

  function handleResetPreview() {
    resetPreviewWorkspace();
    toast({ ok: true, text: 'Preview data reset to Greater Victoria sample bids.' });
    navigate(0);
  }

  if (sync.mode === 'preview') {
    return (
      <div className="hanzo-bar" role="region" aria-label="Hanzo cloud status">
        <div className="hanzo-bar-info">
          <span className="chip chip-info">Preview mode</span>
          <p className="small">
            Greater Victoria sample bids saved locally in this browser. Sign in with Hanzo to sync live with Hanzo Base.
          </p>
        </div>
        <div className="hanzo-bar-actions">
          <button type="button" className="btn btn-ghost btn-small" onClick={handleResetPreview} disabled={busy}>
            Reset preview
          </button>
          <button type="button" className="btn btn-primary btn-small" onClick={() => void handleSignIn()} disabled={busy}>
            Sign in with Hanzo
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="hanzo-bar hanzo-bar-cloud" role="region" aria-label="Hanzo Base sync status">
      <div className="hanzo-bar-info">
        <span className={`chip ${sync.error ? 'chip-bad' : sync.syncing ? 'chip-warn' : 'chip-good'}`}>
          {sync.error ? 'Sync error' : sync.syncing ? 'Syncing…' : 'Hanzo Base'}
        </span>
        <p className="small">
          <strong>{sync.userName || sync.userEmail || 'Signed in'}</strong>
          {sync.userEmail && sync.userName && sync.userEmail !== sync.userName ? <span className="muted"> ({sync.userEmail})</span> : null}
          {sync.error ? (
            <span className="text-bad"> · {sync.error}</span>
          ) : sync.isEmpty ? (
            <span className="muted"> · Your cloud Base has no bids yet.</span>
          ) : (
            <span className="muted"> · Live cloud sync active.</span>
          )}
        </p>
      </div>
      <div className="hanzo-bar-actions">
        {sync.isEmpty ? (
          <button type="button" className="btn btn-primary btn-small" onClick={() => void handleSeed()} disabled={busy || sync.syncing}>
            Seed Greater Victoria sample bids to Hanzo Base
          </button>
        ) : null}
        <button type="button" className="btn btn-secondary btn-small" onClick={() => void handleSync()} disabled={busy || sync.syncing}>
          Sync now
        </button>
        <button type="button" className="btn btn-ghost btn-small" onClick={handleSignOut} disabled={busy}>
          <Icon name="logout" size={14} /> Sign out
        </button>
      </div>
    </div>
  );
}
