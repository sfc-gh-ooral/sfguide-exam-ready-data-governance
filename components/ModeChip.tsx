'use client';

// Header Live/Sample switch. Live needs a Snowflake connection on the server; without one,
// switching to Live opens setup steps instead (the app never asks for credentials in the browser).
import { Database, FlaskConical, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { HOSTED_EXAMPLE } from '@/lib/hosted';
import { type Mode, preferSample, setPreferredMode } from '@/lib/mode';
import { useDialogKeys } from '@/lib/use-dialog-keys';

const REPO = 'https://github.com/sfc-gh-ooral/sfguide-exam-ready-data-governance';

export function ModeChip({ onMode }: { onMode?: (m: Mode) => void } = {}) {
  const [configured, setConfigured] = useState<boolean>();
  const [mode, setMode] = useState<Mode>();
  const [help, setHelp] = useState(false);
  useDialogKeys(help, () => setHelp(false));

  useEffect(() => {
    const done = (c: boolean) => { const m: Mode = c && !preferSample() ? 'live' : 'sample'; setConfigured(c); setMode(m); onMode?.(m); };
    if (HOSTED_EXAMPLE) return done(false);
    fetch('/api/mode').then((r) => r.json()).then((j) => done(j.mode === 'live')).catch(() => done(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!mode) return <div className="skeleton h-8 w-36" aria-hidden />;

  const choose = (next: Mode) => {
    if (next === mode) return;
    if (next === 'live' && !configured) { setHelp(true); return; }
    setPreferredMode(next);
    window.location.reload(); // every screen refetches from the chosen source
  };
  const live = mode === 'live';

  return (
    <>
      <div className="inline-flex items-center rounded-lg p-0.5 gap-0.5" style={{ background: 'color-mix(in srgb, var(--on-slate) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--on-slate) 18%, transparent)' }} role="radiogroup" aria-label="Data source">
        <button role="radio" aria-checked={!live} onClick={() => choose('sample')} className="h-7 px-2.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5"
          style={!live ? { background: 'var(--copper)', color: 'var(--on-copper)' } : { color: 'var(--on-slate-2)' }}
          title="Bundled synthetic data; AI answers are captured samples">
          <FlaskConical className="w-3.5 h-3.5" aria-hidden />Sample
        </button>
        <button role="radio" aria-checked={live} onClick={() => choose('live')} className="h-7 px-2.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5"
          style={live ? { background: '#2B7A4B', color: '#FFFFFF' } : { color: 'var(--on-slate-2)' }}
          title={configured ? 'Data and AI answers from your Snowflake account' : 'Needs a Snowflake connection'}>
          {live ? <span className="pulse-dot" aria-hidden /> : <Database className="w-3.5 h-3.5" aria-hidden />}Live
        </button>
      </div>

      {help && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onClick={() => setHelp(false)}>
          <div role="dialog" style={{ color: 'var(--ink)' }} aria-modal="true" aria-labelledby="live-help-title" className="sheet fade-up max-w-lg w-full p-5"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 mb-3">
              <h2 id="live-help-title" className="text-base font-semibold">Connect Snowflake to use Live mode</h2>
              <button className="btn btn-sm" onClick={() => setHelp(false)} aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            {HOSTED_EXAMPLE ? (
              <p className="text-sm text-2">This hosted example runs only on synthetic data in your browser. To use Live mode,
                clone the <a className="underline" href={REPO} target="_blank" rel="noreferrer">repository</a> and follow
                &ldquo;Live mode: deploy to your account&rdquo; in the README.</p>
            ) : (
              <>
                <p className="text-sm text-2 mb-3">No Snowflake connection is configured on this server. For security, the app
                  doesn&apos;t take credentials in the browser. Set them up once on the machine running the app:</p>
                <ol className="text-sm space-y-2 list-decimal pl-5 mb-3">
                  <li>Run <code>sql/setup.sql</code> in a Snowsight worksheet as ACCOUNTADMIN.</li>
                  <li>Create a key pair and register the public key on your user (steps in <code>.env.example</code>).</li>
                  <li>Copy <code>.env.example</code> to <code>.env.local</code> and fill in:</li>
                </ol>
                <pre className="mono text-xs rounded-lg p-3 mb-3 overflow-x-auto" style={{ background: 'var(--sheet-2)' }}>{`SNOWFLAKE_ACCOUNT=<orgname>-<account_name>
SNOWFLAKE_USERNAME=<YOUR_USER>
SNOWFLAKE_PRIVATE_KEY_PATH=/absolute/path/to/egov_rsa_key.p8`}</pre>
                <p className="text-sm text-2">Then restart with <code>npm run dev</code> and switch to Live.{' '}
                  <a className="underline" href={`${REPO}#live-mode-deploy-to-your-account`} target="_blank" rel="noreferrer">Full guide</a></p>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
