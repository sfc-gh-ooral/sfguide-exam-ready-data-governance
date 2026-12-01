'use client';

// Exhibit A: sensitive data inventory. Columns come from INFORMATION_SCHEMA with the system
// classification tags (SYSTEM$CLASSIFY), the GOV.PII_TYPE governance tag, and the masking and row
// access policies that apply. The persona check runs one probe query under each persona role.
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, ScanSearch, ShieldAlert, ShieldCheck, Tag } from 'lucide-react';
import { data } from '@/lib/client';
import { getOverview, onOverviewChange, refreshOverview } from '@/lib/overview-cache';
import { PII_TYPES, type ClassifyResult, type InventoryColumn, type Overview, type PiiType } from '@/lib/types';
import { Drawer, ErrorBox, Kpi, PageHeader, PageSkeleton, Powered, Sheet, SourceBadge, Status, useSort } from '@/components/ui';
import { Reasoning } from '@/components/Reasoning';

const SUGGEST: Record<string, PiiType> = { TAX_IDENTIFIER: 'TAX_ID', NATIONAL_IDENTIFIER: 'TAX_ID', NAME: 'NAME', EMAIL: 'EMAIL', DATE_OF_BIRTH: 'DOB' };

export default function InventoryPage() {
  const [o, setO] = useState<Overview>();
  const [error, setError] = useState<string>();
  const [status, setStatus] = useState<'all' | 'sensitive' | InventoryColumn['status']>('sensitive');
  const [schema, setSchema] = useState('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<InventoryColumn>();

  useEffect(() => {
    const load = () => { getOverview().then((x) => { setO(x); setError(undefined); }, (e) => setError(String(e?.message ?? e))); };
    load();
    return onOverviewChange(load);
  }, []);
  // Deep link from the findings strip: /?column=RAW.RAW_ACCOUNTS.LEGACY_REF
  useEffect(() => {
    if (!o) return;
    const c = new URLSearchParams(window.location.search).get('column');
    if (c) { const hit = o.columns.find((x) => `${x.table}.${x.column}` === c); if (hit) setOpen(hit); }
  }, [o]);

  const rows = useMemo(() => (o?.columns ?? []).filter((c) =>
    (status === 'all' || (status === 'sensitive' ? c.status !== 'Not sensitive' : c.status === status)) &&
    (schema === 'all' || c.table.startsWith(`${schema}.`)) &&
    (!q || `${c.table}.${c.column} ${c.semantic_category ?? ''} ${c.pii_type ?? ''}`.toLowerCase().includes(q.toLowerCase()))), [o, status, schema, q]);
  const { sorted, Th } = useSort(rows, 'status' as keyof InventoryColumn, 'desc');

  if (error) return <ErrorBox error={error} />;
  if (!o) return <PageSkeleton />;
  const k = o.kpis;
  const current = open && o.columns.find((c) => c.table === open.table && c.column === open.column);

  return (
    <div className="space-y-5">
      <PageHeader exhibit="Exhibit A · Sensitive data inventory" title="Where sensitive data lives, and what protects it"
        sub={<>Every column in the raw, curated and report schemas, with what Snowflake&apos;s classifier found, the governance tag that drives masking, and the row access policy on its table.</>}
        right={<SourceBadge s={o} />} />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Kpi label="Sensitive columns" value={k.sensitive} sub="Classified, or tagged PII_TYPE" />
        <Kpi label="Masked" value={`${k.protected}/${k.sensitive}`} bar={(k.protected / Math.max(1, k.sensitive)) * 100} tone={k.unprotected ? 'warn' : 'pass'} sub="Tag-based masking applies" />
        <Kpi label="Unprotected" value={k.unprotected} tone={k.unprotected ? 'fail' : 'pass'} sub={k.unprotected ? 'Classified, no protection tag' : 'None'} />
        <Kpi label="Row access policy" value={`${k.tablesWithRap}/${k.tables}`} bar={(k.tablesWithRap / k.tables) * 100} sub="Tables filtered by region" />
        <Kpi label="Roles matching policy" value={`${o.personas.length - k.overGranted}/${o.personas.length}`} tone={k.overGranted ? 'fail' : 'pass'} sub={k.overGranted ? `${k.overGranted} over-granted` : 'All match'} />
      </div>

      {o.findings.length > 0 && (
        <Sheet exhibit="Open findings" title={`${o.findings.length} items an examiner would ask about`}>
          <ol className="grid md:grid-cols-2 gap-3">
            {o.findings.map((f) => (
              <li key={f.id} className="rounded-md p-3 flex gap-3" style={{ border: '1px solid var(--rule)', background: 'var(--paper)' }}>
                <span className="mono text-[12px] font-semibold h-6 w-6 shrink-0 rounded inline-flex items-center justify-center" style={{ background: 'var(--copper-soft)', color: 'var(--copper)' }}>{f.story}</span>
                <div className="min-w-0">
                  <div className="font-semibold text-[13.5px] leading-snug break-words">{f.title}</div>
                  <div className="text-[12.5px] text-2 mt-0.5">{f.detail}</div>
                  <Link href={f.href} className="text-[12.5px] font-semibold inline-flex items-center gap-1 mt-1.5" style={{ color: 'var(--copper)' }}>See the evidence <ArrowRight className="w-3.5 h-3.5" /></Link>
                </div>
              </li>
            ))}
          </ol>
        </Sheet>
      )}

      <div className="grid lg:grid-cols-5 gap-4">
        <Sheet className="lg:col-span-2" exhibit="A.1" title="Sensitive columns by classification" right={<Powered>SYSTEM$CLASSIFY</Powered>}>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={o.byCategory} layout="vertical" margin={{ left: 8, right: 12, top: 4, bottom: 4 }}>
                <CartesianGrid horizontal={false} stroke="var(--rule)" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted)' }} stroke="var(--rule)" />
                <YAxis type="category" dataKey="category" width={128} tick={{ fontSize: 11, fill: 'var(--ink-2)' }} stroke="var(--rule)" />
                <Tooltip contentStyle={{ background: 'var(--sheet)', border: '1px solid var(--rule)', borderRadius: 6, fontSize: 12 }} cursor={{ fill: 'var(--sheet-2)' }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="protected" name="Masked" stackId="a" fill="var(--pass)" isAnimationActive={false} />
                <Bar dataKey="unprotected" name="Unprotected" stackId="a" fill="var(--fail)" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Sheet>

        <Sheet className="lg:col-span-3" exhibit="A.2" title="Access check: one probe query per role" right={<Powered>Masking + row access policies</Powered>} pad={false}>
          <p className="px-4 text-[12.5px] text-2 -mt-1 mb-2">Each role runs <code>SELECT COUNT(*), COUNT_IF(ssn NOT LIKE &apos;***%&apos;) FROM CURATED.CUSTOMERS</code> under its own session.</p>
          <div className="scroller">
            <table className="tbl">
              <thead><tr><th>Role</th><th>Approved to see</th><th>Tax IDs observed</th><th className="text-right">Rows visible</th><th>Verdict</th></tr></thead>
              <tbody>
                {o.personas.map((p) => (
                  <tr key={p.role_name}>
                    <td><div className="font-semibold">{p.persona}</div><div className="mono text-[11px] muted">{p.role_name}</div></td>
                    <td className="text-[12.5px]">{p.may_see_unmasked_pii ? 'Unmasked PII' : 'Masked PII'} · {p.regions === 'ALL' ? 'all regions' : `${p.regions} only`}</td>
                    <td>{p.sees_unmasked_tax_id ? <span className="pill pill-fail">Unmasked</span> : <span className="pill pill-pass">Masked</span>}</td>
                    <td className="text-right mono">{p.visible_customers.toLocaleString('en-US')}</td>
                    <td>{p.finding ? <Link href={`/access?left=EGOV_RISK_ROLE&right=${p.role_name}`} className="pill pill-fail hover:underline">Over-granted</Link> : <Status status="Matches policy" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Sheet>
      </div>

      <Sheet exhibit="A.3" title="Column inventory" pad={false}
        right={<>
          <select className="input" value={schema} onChange={(e) => setSchema(e.target.value)} aria-label="Schema">
            <option value="all">All schemas</option><option value="RAW">RAW</option><option value="CURATED">CURATED</option><option value="REPORT">REPORT</option>
          </select>
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Status">
            <option value="sensitive">Sensitive only</option><option value="Unprotected">Unprotected</option><option value="Protected">Protected</option><option value="all">All columns</option>
          </select>
          <input className="input w-40" placeholder="Search columns" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search columns" />
        </>}>
        <div className="scroller max-h-[520px] overflow-y-auto">
          <table className="tbl">
            <thead><tr><Th k="table">Column</Th><Th k="semantic_category">Classified as</Th><Th k="pii_type">PII_TYPE tag</Th><Th k="masking_policy">Masking</Th><Th k="row_policy">Row access</Th><Th k="status">Status</Th></tr></thead>
            <tbody>
              {sorted.map((c) => (
                <tr key={`${c.table}.${c.column}`} className={`cursor-pointer ${open && open.table === c.table && open.column === c.column ? 'is-selected' : ''}`} onClick={() => setOpen(c)}>
                  <td><button className="text-left" onClick={(e) => { e.stopPropagation(); setOpen(c); }}><span className="mono text-[12px] muted">{c.table}.</span><span className="mono font-semibold">{c.column}</span></button>
                    <div className="text-[11px] muted">{c.data_type}</div></td>
                  <td>{c.semantic_category ? <><span className="mono text-[12px]">{c.semantic_category}</span><div className="text-[11px] muted">{c.privacy_category}</div></> : <span className="muted">—</span>}</td>
                  <td>{c.pii_type ? <span className="pill pill-plain"><Tag className="w-3 h-3" />{c.pii_type}</span> : <span className="muted">—</span>}</td>
                  <td className="mono text-[12px]">{c.masking_policy ?? <span className="muted">—</span>}</td>
                  <td className="mono text-[12px]">{c.row_policy ?? <span className="muted">—</span>}</td>
                  <td><Status status={c.status} /></td>
                </tr>
              ))}
              {sorted.length === 0 && <tr><td colSpan={6} className="text-center py-8 muted">No columns match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
      </Sheet>

      <Drawer open={!!current} onClose={() => setOpen(undefined)} title={current && <><div className="exhibit">Column</div><div className="mono font-semibold break-all">{current.table}.{current.column}</div></>}>
        {current && <ColumnDetail key={`${current.table}.${current.column}`} c={current} />}
      </Drawer>
    </div>
  );
}

function ColumnDetail({ c }: { c: InventoryColumn }) {
  const [cls, setCls] = useState<ClassifyResult>();
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string>();
  const [pii, setPii] = useState<PiiType>(SUGGEST[c.semantic_category ?? ''] ?? 'TAX_ID');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string>();

  const classify = useCallback(async () => {
    setRunning(true); setErr(undefined);
    try { setCls(await data.classify(c.table)); } catch (e) { setErr(String((e as Error).message ?? e)); } finally { setRunning(false); }
  }, [c.table]);
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true); setErr(undefined);
    try { await fn(); setDone(msg); refreshOverview(); } catch (e) { setErr(String((e as Error).message ?? e)); } finally { setBusy(false); }
  };
  const hit = cls?.columns.find((x) => x.column === c.column);

  return (
    <>
      <div className="flex items-center gap-2 flex-wrap"><Status status={c.status} />{c.status === 'Unprotected' && <span className="pill pill-fail"><ShieldAlert className="w-3 h-3" />Readable unmasked by every role with SELECT</span>}</div>
      <dl className="grid grid-cols-[130px_1fr] gap-y-2 text-[13px]">
        <dt className="muted">Data type</dt><dd className="mono">{c.data_type}</dd>
        <dt className="muted">Semantic category</dt><dd className="mono">{c.semantic_category ?? '—'}</dd>
        <dt className="muted">Privacy category</dt><dd className="mono">{c.privacy_category ?? '—'}</dd>
        <dt className="muted">PII_TYPE tag</dt><dd className="mono">{c.pii_type ?? 'not set'}</dd>
        <dt className="muted">Masking policy</dt><dd className="mono">{c.masking_policy ?? 'none'}</dd>
        <dt className="muted">Row access</dt><dd className="mono">{c.row_policy ?? 'none on this table'}</dd>
      </dl>
      <p className="text-[12.5px] text-2">System tags <code>SNOWFLAKE.CORE.SEMANTIC_CATEGORY</code> and <code>PRIVACY_CATEGORY</code> were set by classification during setup. Masking follows the <code>GOV.PII_TYPE</code> tag, so tagging a column is enough to protect it.</p>

      <Sheet exhibit="Classifier" title="Re-run classification on this table" right={<Powered>SYSTEM$CLASSIFY</Powered>}>
        {!cls && !running && <button className="btn btn-ai" onClick={classify}><ScanSearch className="w-4 h-4" />Classify {c.table}</button>}
        {running && <Reasoning kind="classify" title="Classifying" steps={[`Sampling rows from ${c.table}`, 'Running SYSTEM$CLASSIFY (auto_tag off, read only)', 'Matching semantic categories to columns', 'Comparing with governance tags']} />}
        {cls && (
          <div className="space-y-2 fade-up">
            <div className="flex items-center gap-2 flex-wrap"><SourceBadge s={cls} what="Classification" />{cls.source === 'mock' && <span className="pill pill-ai">Sample classifier result</span>}</div>
            <div className="scroller"><table className="tbl"><thead><tr><th>Column</th><th>Category</th><th>Confidence</th></tr></thead><tbody>
              {cls.columns.map((x) => (
                <tr key={x.column} className={x.column === c.column ? 'is-selected' : ''}><td className="mono text-[12px]">{x.column}</td>
                  <td className="mono text-[12px]">{x.semantic_category ?? <span className="muted">—</span>}{x.detail && <div className="text-[11px] muted">{x.detail}</div>}</td><td className="text-[12px]">{x.confidence ?? '—'}</td></tr>
              ))}
            </tbody></table></div>
            {hit?.semantic_category && <p className="text-[12.5px]">The classifier reads <b className="mono">{c.column}</b> as <b className="mono">{hit.semantic_category}</b>{c.masking_policy ? '.' : ', and nothing masks it.'}</p>}
            <p className="text-[11.5px] muted">The classifier reads data as the app&apos;s role, so columns that are already masked may not be recognised again; the tags set during setup stay in place.</p>
          </div>
        )}
      </Sheet>

      {(c.status === 'Unprotected' || done) && (
        <Sheet exhibit="Remediate" title="Protect this column">
          {c.status === 'Unprotected' ? (
            <div className="space-y-3">
              <p className="text-[13px] text-2">Setting the governance tag attaches the masking policy through the tag. Nothing else changes, and the change is logged for the evidence pack.</p>
              <div className="flex items-center gap-2 flex-wrap">
                <label className="text-[12.5px]" htmlFor="pii">PII_TYPE</label>
                <select id="pii" className="input" value={pii} onChange={(e) => setPii(e.target.value as PiiType)}>{PII_TYPES.map((p) => <option key={p}>{p}</option>)}</select>
                <button className="btn btn-primary" disabled={busy} onClick={() => act(() => data.protect(c.table, c.column, pii), `Tagged ${c.column} as ${pii}. Masking now applies to every role except compliance.`)}>
                  <Tag className="w-4 h-4" />{busy ? 'Applying…' : 'Apply tag'}</button>
              </div>
              <code className="block text-[11.5px] whitespace-pre-wrap">ALTER TABLE {c.table} MODIFY COLUMN {c.column} SET TAG GOV.PII_TYPE = &apos;{pii}&apos;;</code>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-[13px] flex items-start gap-2"><ShieldCheck className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--pass)' }} />{done}</p>
              <button className="btn btn-sm" disabled={busy} onClick={() => act(() => data.unprotect(c.table, c.column), 'Tag removed; the column is back to its setup state.')}>Undo (reset the example)</button>
            </div>
          )}
        </Sheet>
      )}
      {err && <ErrorBox error={err} />}
    </>
  );
}
