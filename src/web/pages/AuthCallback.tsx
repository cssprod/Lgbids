import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { completeHanzoCallback, startHanzoLogin } from '../lib/hanzoAuth.js';
import { syncFromHanzoBase } from '../lib/hanzoBackend.js';
import { Logo } from '../components/Layout.js';
import { ErrorBox, Loading } from '../components/ui.js';

/**
 * OAuth 2.0 OIDC PKCE callback landing page (`/auth/callback`).
 * Exchanges the authorization code with Hanzo IAM, syncs the 4 Hanzo Base
 * collections, and returns the user to where they started.
 */
export function AuthCallbackPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    completeHanzoCallback(window.location.search)
      .then(async ({ returnTo }) => {
        try {
          await syncFromHanzoBase(true);
        } catch {
          // Non-fatal here: HanzoBar will display any sync warning and retry button.
        }
        navigate(returnTo || '/', { replace: true });
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Could not finish Hanzo sign-in.');
      });
  }, [navigate]);

  return (
    <main className="center-screen">
      <div className="card login-card">
        <div className="brand-inline">
          <Logo />
          <h1>Lgbids · Hanzo IAM</h1>
        </div>
        {error ? (
          <>
            <ErrorBox message={error} />
            <div className="button-row" style={{ marginTop: '1rem' }}>
              <button type="button" className="btn btn-primary" onClick={() => void startHanzoLogin('/')}>
                Try signing in again
              </button>
              <Link to="/" className="btn btn-secondary">
                Continue in preview mode
              </Link>
            </div>
          </>
        ) : (
          <Loading label="Completing sign-in with Hanzo IAM and syncing Hanzo Base…" />
        )}
      </div>
    </main>
  );
}
