'use client';

// Exhibit B: who sees what. The same SELECT runs under two persona roles, each in its own session
// (secondary roles off), so masking policies and the row access policy apply exactly as they would
// for those users. SHOW GRANTS explains how each role got its access.
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, KeyRound, RotateCcw, ShieldCheck, UserX } from 'lucide-react';
import { data } from '@/lib/client';
import { refreshOverview } from '@/lib/overview-cache';
import { PERSONA_ROLES } from '@/lib/rules';
import type { Compare, RoleView } from '@/lib/types';
import { ErrorBox, PageHeader, Powered, Sheet, SourceBadge, short } from '@/components/ui';
import { Reasoning } from '@/components/Reasoning';

const COLS = ['customer_id', 'full_name', 'ssn', 'dob', 'email', 'region'] as const;
const PERSONA: Record<string, string> = { EGOV_COMPLIANCE_ROLE: 'Compliance officer', EGOV_RISK_ROLE: 'Credit risk analyst', EGOV_BRANCH_WEST_ROLE: 'West branch operations', EGOV_MARKETING_ROLE: 'Marketing analyst' };

export default function AccessPage() {
  const [left, setLeft] = useState('EGOV_RISK_ROLE');
  const [right, setRight] = useState('EGOV_MARKETING_ROLE');
  const [res, setRes] = useState<Compare>();
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();

  const run = useCallback(async (l: string, r: string) => {
    setRunning(true); setErr(undefined);
    try { setRes(await data.compare(l, r)); } catch (e) { setErr(String((e as Error).message ?? e)); } finally { setRunning(false); }
  }, []);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const l = PERSONA_ROLES.includes(p.get('left') ?? '') ? p.get('left')! : 'EGOV_RISK_ROLE';
    const r = PERSONA_ROLES.includes(p.get('right') ?? '') ? p.get('right')! : 'EGOV_MARKETING_ROLE';
    setLeft(l); setRight(r); run(l, r);
  }, [run]);

  const fix = async (revoke: boolean) => {
    setBusy(true); setErr(undefined);
    try {
      await (revoke ? data.revokeGrant() : data.restoreGrant());
      setNote(revoke ? 'Revoked EGOV_COMPLIANCE_ROLE from EGOV_MARKETING_ROLE and logged it. The comparison below was re-run.' : 'Grant restored to the setup state.');
      refreshOverview(); await run(left, right);
    } catch (e) { setErr(String((e as Error).message ?? e)); } finally { setBusy(false); }
  };
  const over = [res?.left, res?.right].find((v) => v?.verdict === 'Over-granted');
  const marketingShown = res && [res.left.role_name, res.right.role_name].includes('EGOV_MARKETING_ROLE');

  return (
    <div className="space-y-5">
      <PageHeader exhibit="Exhibit B · Who sees what" title="The same query, run under two roles"
        sub="Pick two roles. The app opens a session as each one and runs an identical SELECT on CURATED.CUSTOMERS. Masking and row access are applied by Snowflake, not by the app." />

      <Sheet>
        <div className="flex items-end gap-3 flex-wrap">
          <RolePick id="left" label="Role A" value={left} onChange={setLeft} />
          <button className="btn btn-sm mb-0.5" onClick={() => { setLeft(right); setRight(left); }} aria-label="Swap roles"><ArrowLeftRight className="w-4 h-4" /></button>
          <RolePick id="right" label="Role B" value={right} onChange={setRight} />
          <button className="btn btn-primary" disabled={running} onClick={() => run(left, right)}>Run under both roles</button>
          <span className="ml-auto"><Powered>Masking + row access policies · SHOW GRANTS</Powered></span>
        </div>
      </Sheet>

      {running && <Reasoning kind="compare" title="Running as each role" steps={[`Opening a session as ${left} (secondary roles off)`, `Opening a session as ${right}`, 'Running the same SELECT under each role', 'Reading grants with SHOW GRANTS TO ROLE', 'Comparing with the approved access policy']} />}
      {err && <ErrorBox error={err} />}
      {note && <div className="sheet p-3 text-[13px] flex items-center gap-2 fade-up"><ShieldCheck className="w-4 h-4" style={{ color: 'var(--pass)' }} />{note}</div>}

      {res && !running && (
        <>
          {over && (
            <div className="sheet p-4 flex flex-col sm:flex-row gap-3 sm:items-start fade-up" style={{ borderColor: 'color-mix(in srgb, var(--fail) 45%, var(--rule))' }}>
              <UserX className="w-5 h-5 shrink-0" style={{ color: 'var(--fail)' }} />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{over.persona} can read unmasked tax IDs</div>
                <div className="text-[13px] text-2">{over.verdictDetail}</div>
              </div>
              {over.role_name === 'EGOV_MARKETING_ROLE' && <button className="btn btn-primary" disabled={busy} onClick={() => fix(true)}><KeyRound className="w-4 h-4" />{busy ? 'Revoking…' : 'Revoke inherited role'}</button>}
            </div>
          )}
          <div className="grid lg:grid-cols-2 gap-4">
            <RoleCard v={res.left} />
            <RoleCard v={res.right} />
          </div>
          <Sheet exhibit="Query" title="What both roles ran">
            <code className="block whitespace-pre-wrap text-[12px]">{res.left.sql};</code>
            <p className="text-[12.5px] text-2 mt-2">Masked values come from <code>GOV.MASK_PII_STRING</code> and <code>GOV.MASK_PII_DATE</code>, attached to the <code>GOV.PII_TYPE</code> tag. Row counts come from <code>GOV.REGION_RAP</code>.</p>
            {marketingShown && !over && note?.startsWith('Revoked') && <button className="btn btn-sm mt-3" disabled={busy} onClick={() => fix(false)}><RotateCcw className="w-3.5 h-3.5" />Restore the grant (reset the example)</button>}
          </Sheet>
        </>
      )}
    </div>
  );
}

function RolePick({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <label htmlFor={id} className="eyebrow">{label}</label>
      <select id={id} className="input w-[250px]" value={value} onChange={(e) => onChange(e.target.value)}>
        {PERSONA_ROLES.map((r) => <option key={r} value={r}>{PERSONA[r]} ({r})</option>)}
      </select>
    </div>
  );
}

function RoleCard({ v }: { v: RoleView }) {
  const over = v.verdict === 'Over-granted';
  const shouldMask = (c: string) => (c === 'full_name' ? !v.policy.may_see_names : ['ssn', 'dob', 'email'].includes(c) && !v.policy.may_see_unmasked_pii);
  return (
    <Sheet exhibit={v.role_name} title={v.persona} right={<><SourceBadge s={v} /><span className="stamp" style={{ color: over ? 'var(--fail)' : 'var(--pass)' }}>{over ? 'Over-granted' : 'Matches policy'}</span></>} pad={false}>
      <div className="px-4 pb-3 grid grid-cols-2 gap-3 text-[12.5px]">
        <div><div className="eyebrow mb-1">Approved access</div>
          <div>{v.policy.may_see_unmasked_pii ? 'Unmasked PII' : 'Masked PII'}{v.policy.may_see_names ? ', names' : ', no names'}</div>
          <div className="muted">{v.policy.regions === 'ALL' ? 'All regions' : `${v.policy.regions} region only`} · {v.policy.purpose}</div></div>
        <div><div className="eyebrow mb-1">Rows visible</div>
          <div className="mono text-[18px] font-semibold">{v.total.toLocaleString('en-US')}</div>
          <div className="muted mono text-[11.5px]">{Object.entries(v.byRegion).map(([r, n]) => `${r} ${n}`).join(' · ')}</div></div>
      </div>
      <div className="scroller">
        <table className="tbl">
          <thead><tr>{COLS.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>
            {v.rows.map((r) => (
              <tr key={String(r.customer_id)}>
                {COLS.map((c) => {
                  const masked = v.masked[c];
                  const exposed = !masked && shouldMask(c);
                  return <td key={c} className={`mono text-[12px] whitespace-nowrap ${masked ? 'masked' : exposed ? 'exposed' : ''}`}>{r[c]}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3 text-[12.5px] space-y-1">
        <div className="eyebrow">How it got access</div>
        {v.grantPath.length ? v.grantPath.map((g) => (
          <div key={g.granted_role} className="flex items-center gap-2 flex-wrap">
            <span className={`pill ${g.granted_role === 'EGOV_COMPLIANCE_ROLE' && !v.policy.may_see_unmasked_pii ? 'pill-fail' : 'pill-plain'}`}>inherits {short(g.granted_role)}</span>
            <code className="text-[11px]">{g.via}</code>
          </div>
        )) : <div className="text-2">Direct grants only: USAGE on the database and schema, SELECT on the tables. No inherited roles.</div>}
        <div className="text-2 pt-1">{v.verdictDetail}</div>
      </div>
    </Sheet>
  );
}
