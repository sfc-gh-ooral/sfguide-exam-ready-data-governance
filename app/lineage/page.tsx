'use client';

// Exhibit C: lineage. Column lineage for the report figure comes from SNOWFLAKE.CORE.GET_LINEAGE;
// the null-rate series and the carry-forward estimate are computed from the source tables; reads come
// from SNOWFLAKE.ACCOUNT_USAGE.ACCESS_HISTORY (persona roles, last 7 days).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, ArrowLeft, Database, Eye, Table2 } from 'lucide-react';
import { data } from '@/lib/client';
import { NULL_LIMIT_PCT, THRESHOLD_PCT } from '@/lib/rules';
import type { AccessHistory, Lineage } from '@/lib/types';
import { ErrorBox, PageHeader, PageSkeleton, Powered, Sheet, SourceBadge, fmtMoney, fmtTs, short } from '@/components/ui';
import { Reasoning } from '@/components/Reasoning';

const SENSITIVE = /SSN|DOB|EMAIL|FULL_NAME|LEGACY_REF/;

export default function LineagePage() {
  const [sel, setSel] = useState<{ filing?: string; group?: string }>();
  const [l, setL] = useState<Lineage>();
  const [err, setErr] = useState<string>();
  const [ah, setAh] = useState<AccessHistory>();
  const [ahRunning, setAhRunning] = useState(false);
  const [ahErr, setAhErr] = useState<string>();
  const [pathOnly, setPathOnly] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setSel({ filing: p.get('filing') ?? undefined, group: p.get('group') ?? undefined });
  }, []);
  useEffect(() => {
    if (!sel) return;
    let live = true;
    data.lineage(sel.filing, sel.group).then((x) => { if (live) { setL(x); setErr(undefined); } }, (e) => { if (live) setErr(String(e?.message ?? e)); });
    return () => { live = false; };
  }, [sel]);
  const loadAh = useCallback(async () => {
    setAhRunning(true); setAhErr(undefined);
    try { setAh(await data.accessHistory()); } catch (e) { setAhErr(String((e as Error).message ?? e)); } finally { setAhRunning(false); }
  }, []);

  const hops = useMemo(() => {
    if (!l) return [];
    const by = new Map<number, Set<string>>();
    for (const e of l.edges) { const s = by.get(e.distance) ?? new Set(); s.add(`${e.source}.${e.source_column}`); by.set(e.distance, s); }
    return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([d, s]) => ({ d, nodes: [...s].sort() }));
  }, [l]);
  const pathObjects = useMemo(() => new Set(l ? ['REPORT.REPORT_LARGE_EXPOSURES', ...l.edges.map((e) => e.source)] : []), [l]);

  if (err) return <ErrorBox error={err} />;
  if (!l) return <PageSkeleton />;
  const r = l.row;
  const filing = l.filings.find((f) => f.filing_id === l.filingId)!;
  const spike = filing.collateral_null_pct >= NULL_LIMIT_PCT;
  const events = (ah?.events ?? []).filter((e) => !pathOnly || pathObjects.has(e.object_name));

  return (
    <div className="space-y-5">
      <PageHeader exhibit="Exhibit C · Lineage" title="Where a reported number came from"
        sub="Pick a figure from the weekly large-exposures report. Snowflake records column lineage as data moves, so the path back to the raw feed, and the quality of that feed on the day, can be shown without anyone redrawing a diagram."
        right={<SourceBadge s={l} />} />

      <Sheet>
        <div className="flex items-end gap-3 flex-wrap">
          <div className="flex flex-col gap-1"><label className="eyebrow" htmlFor="filing">Filing</label>
            <select id="filing" className="input" value={l.filingId} onChange={(e) => setSel({ filing: e.target.value, group: l.group })}>
              {l.filings.map((f) => <option key={f.filing_id} value={f.filing_id}>{f.filing_id} (reporting date {f.reporting_date})</option>)}
            </select></div>
          <div className="flex flex-col gap-1"><label className="eyebrow" htmlFor="group">Counterparty group</label>
            <select id="group" className="input" value={l.group} onChange={(e) => setSel({ filing: l.filingId, group: e.target.value })}>
              {l.report.map((x) => <option key={x.counterparty_group} value={x.counterparty_group}>{x.counterparty_group}</option>)}
            </select></div>
          <span className="ml-auto"><Powered>GET_LINEAGE (column)</Powered></span>
        </div>
      </Sheet>

      <div className="grid lg:grid-cols-3 gap-4">
        <Sheet exhibit="Reported figure" title={`${r.counterparty_group} · net exposure`} className="lg:col-span-1">
          <div className="serif text-[34px] font-semibold mono leading-none">{fmtMoney(r.net_exposure)}</div>
          <div className="mt-2 flex items-center gap-2 flex-wrap">
            <span className="mono text-[15px] font-semibold" style={{ color: r.above_threshold ? 'var(--fail)' : 'var(--ink)' }}>{r.pct_of_tier1.toFixed(2)}% of Tier 1</span>
            {r.above_threshold ? <span className="stamp" style={{ color: 'var(--fail)' }}>Above {THRESHOLD_PCT}%</span> : <span className="pill pill-plain">Below {THRESHOLD_PCT}% threshold</span>}
          </div>
          <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-[12.5px] mt-4">
            <dt className="muted">Filing</dt><dd className="mono">{r.filing_id}</dd>
            <dt className="muted">Filed</dt><dd className="mono">{fmtTs(filing.filed_ts)}</dd>
            <dt className="muted">Reporting date</dt><dd className="mono">{r.reporting_date}</dd>
            <dt className="muted">Snapshot used</dt><dd className="mono" style={{ color: r.source_snapshot_date !== r.reporting_date ? 'var(--warn)' : undefined }}>{r.source_snapshot_date}{r.source_snapshot_date !== r.reporting_date && ' (stale)'}</dd>
            <dt className="muted">Gross exposure</dt><dd className="mono">{fmtMoney(r.gross_exposure)}</dd>
            <dt className="muted">Collateral</dt><dd className="mono">{fmtMoney(r.collateral_value)}</dd>
          </dl>
        </Sheet>

        <Sheet exhibit="C.1" title="Column lineage, report to source" className="lg:col-span-2" right={<Powered>SNOWFLAKE.CORE.GET_LINEAGE</Powered>}>
          <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
            <Node name="REPORT.REPORT_LARGE_EXPOSURES.NET_EXPOSURE" kind="report" />
            {hops.map((h) => (
              <div key={h.d} className="flex items-stretch gap-2">
                <div className="flex items-center" aria-hidden><ArrowLeft className="w-4 h-4 muted" /></div>
                <div className="flex flex-col gap-2 justify-center">
                  <div className="eyebrow text-center">{h.d} hop{h.d > 1 ? 's' : ''} up</div>
                  {h.nodes.map((n) => <Node key={n} name={n} kind={n.startsWith('RAW.') ? 'raw' : 'curated'} flag={spike && n === 'RAW.RAW_BALANCES.COLLATERAL_VALUE' ? `${filing.collateral_null_pct.toFixed(2)}% null on ${r.source_snapshot_date}` : undefined} />)}
                </div>
              </div>
            ))}
          </div>
          <p className="text-[12.5px] text-2 mt-3"><code>NET_EXPOSURE</code> is <code>balance − COALESCE(collateral_value, 0)</code> in <code>CURATED.DAILY_EXPOSURE</code>, so a missing collateral value raises reported exposure.</p>
        </Sheet>
      </div>

      <div className="grid lg:grid-cols-5 gap-4">
        <Sheet exhibit="C.2" title="Collateral null rate in the source feed" className="lg:col-span-3" right={<Powered>RAW.RAW_BALANCES</Powered>}>
          <div className="h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={l.nullByDay} margin={{ left: -8, right: 12, top: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--rule)" />
                <XAxis dataKey="as_of_date" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 11, fill: 'var(--muted)' }} stroke="var(--rule)" minTickGap={18} />
                <YAxis unit="%" tick={{ fontSize: 11, fill: 'var(--muted)' }} stroke="var(--rule)" />
                <Tooltip contentStyle={{ background: 'var(--sheet)', border: '1px solid var(--rule)', borderRadius: 6, fontSize: 12 }} formatter={(v) => [`${Number(v).toFixed(2)}%`, 'Null collateral']} />
                <ReferenceLine y={NULL_LIMIT_PCT} stroke="var(--warn)" strokeDasharray="4 3" label={{ value: `${NULL_LIMIT_PCT}% expectation`, fontSize: 10, fill: 'var(--warn)', position: 'insideTopRight' }} />
                <ReferenceLine x={r.source_snapshot_date} stroke="var(--copper)" label={{ value: 'snapshot used', fontSize: 10, fill: 'var(--copper)', position: 'insideTopLeft' }} />
                <Area dataKey="null_pct" type="monotone" stroke="var(--fail)" fill="var(--fail)" fillOpacity={0.14} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Sheet>
        <Sheet exhibit="C.3" title="What the gap does to the figure" className="lg:col-span-2">
          <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-[13px]">
            <dt>Accounts in the group</dt><dd className="mono text-right">{l.contributors.accounts}</dd>
            <dt>With no collateral in the snapshot</dt><dd className="mono text-right" style={{ color: l.contributors.nullCollateral ? 'var(--fail)' : undefined }}>{l.contributors.nullCollateral}</dd>
            <dt>Last reported collateral for those accounts</dt><dd className="mono text-right">{fmtMoney(l.contributors.missingCollateralEstimate)}</dd>
            <dt className="font-semibold">Net exposure if carried forward</dt><dd className="mono text-right font-semibold">{fmtMoney(l.contributors.netIfCollateralCarried)}</dd>
            <dt className="font-semibold">Share of Tier 1</dt><dd className="mono text-right font-semibold">{l.contributors.pctIfCarried.toFixed(2)}%</dd>
          </dl>
          {l.contributors.nullCollateral > 0 ? (
            <p className="text-[12.5px] mt-3 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--warn)' }} />
              <span>The reported {r.pct_of_tier1.toFixed(2)}% depends on missing collateral. With the last reported values it would be about {l.contributors.pctIfCarried.toFixed(2)}%{r.above_threshold && l.contributors.pctIfCarried < THRESHOLD_PCT ? `, below the ${THRESHOLD_PCT}% threshold` : ''}. This is an estimate for review, not a restatement.</span></p>
          ) : <p className="text-[12.5px] mt-3 text-2">Every account had a collateral value in this snapshot.</p>}
        </Sheet>
      </div>

      <Sheet exhibit="C.4" title={`All groups in ${l.filingId}`} pad={false}>
        <div className="scroller">
          <table className="tbl">
            <thead><tr><th>Counterparty group</th><th className="text-right">Gross</th><th className="text-right">Collateral</th><th className="text-right">Net</th><th className="text-right">% of Tier 1</th><th /></tr></thead>
            <tbody>
              {l.report.map((x) => (
                <tr key={x.counterparty_group} className={`cursor-pointer ${x.counterparty_group === l.group ? 'is-selected' : ''}`} onClick={() => setSel({ filing: l.filingId, group: x.counterparty_group })}>
                  <td><button className="text-left font-semibold" onClick={(e) => { e.stopPropagation(); setSel({ filing: l.filingId, group: x.counterparty_group }); }}>{x.counterparty_group}</button></td>
                  <td className="mono text-right">{fmtMoney(x.gross_exposure)}</td><td className="mono text-right">{fmtMoney(x.collateral_value)}</td>
                  <td className="mono text-right">{fmtMoney(x.net_exposure)}</td>
                  <td className="mono text-right" style={{ color: x.above_threshold ? 'var(--fail)' : undefined, fontWeight: x.above_threshold ? 600 : undefined }}>{x.pct_of_tier1.toFixed(2)}%</td>
                  <td>{x.above_threshold && <span className="pill pill-fail">Above {THRESHOLD_PCT}%</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Sheet>

      <Sheet exhibit="C.5" title="Who read these tables" right={<><Powered>ACCOUNT_USAGE.ACCESS_HISTORY</Powered>{ah && <SourceBadge s={ah} />}</>} pad={false}>
        <div className="px-4 pb-3">
          {!ah && !ahRunning && (
            <div className="flex items-center gap-3 flex-wrap">
              <button className="btn btn-ai" onClick={loadAh}><Eye className="w-4 h-4" />Load reads from Access History</button>
              <span className="text-[12.5px] text-2">Persona-role reads of this database over the last 7 days, column by column. Access History can lag by up to 3 hours.</span>
            </div>
          )}
          {ahRunning && <Reasoning kind="access" title="Reading Access History" steps={['Scanning ACCOUNT_USAGE.ACCESS_HISTORY for the last 7 days', 'Flattening base objects and columns accessed', 'Joining QUERY_HISTORY for the role of each query', 'Keeping reads by persona roles']} />}
          {ahErr && <ErrorBox error={ahErr} />}
          {ah && (
            <label className="inline-flex items-center gap-2 text-[12.5px]"><input type="checkbox" checked={pathOnly} onChange={(e) => setPathOnly(e.target.checked)} />Only objects in this lineage path</label>
          )}
        </div>
        {ah && (
          <div className="scroller max-h-[420px] overflow-y-auto">
            <table className="tbl">
              <thead><tr><th>Time (UTC)</th><th>Role</th><th>User</th><th>Object</th><th>Columns read</th></tr></thead>
              <tbody>
                {events.map((e, i) => (
                  <tr key={i}>
                    <td className="mono text-[12px] whitespace-nowrap">{fmtTs(e.query_start_time)}</td>
                    <td><span className={`pill ${e.role_name === 'EGOV_MARKETING_ROLE' && /SSN/.test(e.columns) ? 'pill-fail' : 'pill-plain'}`}>{short(e.role_name)}</span></td>
                    <td className="mono text-[12px]">{e.user_name}</td>
                    <td className="mono text-[12px] whitespace-nowrap"><Table2 className="w-3 h-3 inline -mt-0.5 mr-1 muted" />{e.object_name}</td>
                    <td className="mono text-[11.5px]">{e.columns.split(', ').map((c, j) => <span key={c} style={{ color: SENSITIVE.test(c) ? 'var(--fail)' : undefined, fontWeight: SENSITIVE.test(c) ? 600 : undefined }}>{j ? ', ' : ''}{c}</span>)}</td>
                  </tr>
                ))}
                {events.length === 0 && <tr><td colSpan={5} className="text-center py-8 muted">No persona reads in the window yet. Access History can take up to 3 hours to show new queries.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function Node({ name, kind, flag }: { name: string; kind: 'report' | 'curated' | 'raw'; flag?: string }) {
  const [schema, table, column] = name.split('.');
  const tone = kind === 'report' ? 'var(--copper)' : kind === 'curated' ? 'var(--ai)' : 'var(--ink-2)';
  return (
    <div className="rounded-md px-3 py-2 min-w-[190px] flex flex-col justify-center" style={{ border: `1px solid ${flag ? 'var(--fail)' : 'var(--rule)'}`, background: 'var(--paper)', boxShadow: `inset 3px 0 0 ${tone}` }}>
      <div className="flex items-center gap-1.5 text-[10.5px] mono uppercase tracking-wider" style={{ color: tone }}><Database className="w-3 h-3" />{schema}</div>
      <div className="mono text-[12px] muted">{table}</div>
      <div className="mono text-[12.5px] font-semibold">{column}</div>
      {flag && <div className="pill pill-fail mt-1 self-start"><AlertTriangle className="w-3 h-3" />{flag}</div>}
    </div>
  );
}
