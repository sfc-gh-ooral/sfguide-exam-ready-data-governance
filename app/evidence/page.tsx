'use client';

// Exhibit D: evidence pack. Expectation status comes from SYSTEM$EVALUATE_DATA_QUALITY_EXPECTATIONS,
// measurement history from SNOWFLAKE.LOCAL.DATA_QUALITY_MONITORING_RESULTS, filing-time checks from
// GOV.FILING_CHECKS, and the one-page summary from AI_COMPLETE over a fact pack of these results.
import { useEffect, useState } from 'react';
import { Download, FileText, Printer, Sparkles } from 'lucide-react';
import { data } from '@/lib/client';
import { FEED_AGE_LIMIT_H, NULL_LIMIT_PCT } from '@/lib/rules';
import type { Evidence, Summary } from '@/lib/types';
import { ErrorBox, Kpi, Markdown, PageHeader, PageSkeleton, Powered, Sheet, SourceBadge, Status, fmtTs } from '@/components/ui';
import { Reasoning } from '@/components/Reasoning';

export default function EvidencePage() {
  const [e, setE] = useState<Evidence>();
  const [err, setErr] = useState<string>();
  const [sum, setSum] = useState<Summary>();
  const [running, setRunning] = useState(false);
  const [sumErr, setSumErr] = useState<string>();

  useEffect(() => { data.evidence().then(setE, (x) => setErr(String(x?.message ?? x))); }, []);
  const draft = async () => {
    setRunning(true); setSumErr(undefined);
    try { setSum(await data.summarize()); } catch (x) { setSumErr(String((x as Error).message ?? x)); } finally { setRunning(false); }
  };
  const download = () => {
    if (!e || !sum) return;
    const lines = [`# Data governance evidence summary: ${e.bank}`, `As of ${e.asOf}. Synthetic data; illustrative example, not a regulatory opinion.`,
      `Drafted by AI (${sum.model}) on ${fmtTs(sum.createdAt)}${sum.source === 'mock' ? ' (sample AI response)' : ''}; reviewed by: ________`, '', sum.summary, '',
      '## Appendix: data metric expectations', '| Table | Metric | Expectation | Value | Status |', '|---|---|---|---|---|',
      ...e.expectations.map((x) => `| ${x.table} | ${x.metric} | ${x.expectation} (${x.expression}) | ${x.value ?? ''} | ${x.violated ? 'Violated' : 'Met'} |`), '',
      '## Appendix: filing-time checks', '| Filing | Filed | Snapshot used | Feed age (h) | Collateral null % |', '|---|---|---|---|---|',
      ...e.filings.map((f) => `| ${f.filing_id} | ${fmtTs(f.filed_ts)} | ${f.source_snapshot_date} | ${f.feed_age_hours.toFixed(1)} | ${f.collateral_null_pct.toFixed(2)} |`)];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/markdown' }));
    a.download = `evidence-summary-${e.asOf}.md`; a.click(); URL.revokeObjectURL(a.href);
  };

  if (err) return <ErrorBox error={err} />;
  if (!e) return <PageSkeleton />;
  const met = e.expectations.filter((x) => !x.violated).length;
  const flagged = e.filings.filter((f) => f.feed_age_hours > FEED_AGE_LIMIT_H || f.collateral_null_pct >= NULL_LIMIT_PCT).length;

  return (
    <div className="space-y-5">
      <PageHeader exhibit="Exhibit D · Evidence pack" title="Proof that the checks ran, and what they found"
        sub="Data metric functions measure the tables on every change and compare each result with an expectation. Filing-time checks ask whether the data was fresh and complete when each report was filed."
        right={<SourceBadge s={e} />} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="Expectations met" value={`${met}/${e.expectations.length}`} bar={(met / Math.max(1, e.expectations.length)) * 100} tone={met === e.expectations.length ? 'pass' : 'warn'} sub="Evaluated just now" />
        <Kpi label="Violations" value={e.expectations.length - met} tone={met === e.expectations.length ? 'pass' : 'fail'} sub={e.expectations.filter((x) => x.violated).map((x) => x.expectation).join(', ') || 'None'} />
        <Kpi label="Filings flagged" value={`${flagged}/${e.filings.length}`} tone={flagged ? 'fail' : 'pass'} sub={`Feed over ${FEED_AGE_LIMIT_H} h old, or ${NULL_LIMIT_PCT}%+ collateral missing`} />
        <Kpi label="Masking coverage" value={`${e.coverage.protected}/${e.coverage.sensitive}`} bar={(e.coverage.protected / Math.max(1, e.coverage.sensitive)) * 100} tone={e.coverage.protected === e.coverage.sensitive ? 'pass' : 'warn'}
          sub={`${e.coverage.personasMatching}/${e.coverage.personas} roles match the access policy`} />
      </div>

      <Sheet exhibit="D.1" title="Data metric expectations" right={<Powered>Data metric functions + expectations</Powered>} pad={false}>
        <div className="scroller">
          <table className="tbl">
            <thead><tr><th>Table</th><th>Metric</th><th>Expectation</th><th className="text-right">Value</th><th>Status</th></tr></thead>
            <tbody>
              {e.expectations.map((x) => (
                <tr key={`${x.table}${x.metric}${x.expectation}`}>
                  <td className="mono text-[12px]">{x.table}</td><td className="mono text-[12px]">{x.metric}</td>
                  <td><span className="mono text-[12px]">{x.expectation}</span><div className="mono text-[11px] muted">{x.expression}</div></td>
                  <td className="mono text-right">{x.value ?? '—'}</td><td><Status status={x.violated ? 'Violated' : 'Met'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="px-4 py-3 text-[12px] muted"><code>MAX_DAILY_NULL_PCT</code> and <code>LATE_LOAD_DAYS</code> are custom data metric functions in <code>GOV</code>; the rest are system functions in <code>SNOWFLAKE.CORE</code>.</p>
      </Sheet>

      <Sheet id="filings" exhibit="D.2" title="Filing-time checks" right={<Powered>GOV.FILING_CHECKS view</Powered>} pad={false}>
        <div className="scroller">
          <table className="tbl">
            <thead><tr><th>Filing</th><th>Filed</th><th>Snapshot used</th><th className="text-right">Feed age</th><th className="text-right">Collateral null</th><th>Result</th></tr></thead>
            <tbody>
              {e.filings.map((f) => {
                const late = f.feed_age_hours > FEED_AGE_LIMIT_H, nulls = f.collateral_null_pct >= NULL_LIMIT_PCT;
                return (
                  <tr key={f.filing_id}>
                    <td className="mono font-semibold">{f.filing_id}</td><td className="mono text-[12px]">{fmtTs(f.filed_ts)}</td>
                    <td className="mono text-[12px]" style={{ color: f.source_snapshot_date !== f.reporting_date ? 'var(--warn)' : undefined }}>{f.source_snapshot_date}{f.source_snapshot_date !== f.reporting_date && <span className="muted"> (wanted {f.reporting_date})</span>}</td>
                    <td className="mono text-right" style={{ color: late ? 'var(--fail)' : undefined }}>{f.feed_age_hours.toFixed(1)} h</td>
                    <td className="mono text-right" style={{ color: nulls ? 'var(--fail)' : undefined }}>{f.collateral_null_pct.toFixed(2)}%</td>
                    <td className="space-x-1">{!late && !nulls ? <Status status="Pass" /> : <>{late && <span className="pill pill-fail">Freshness failed</span>}{nulls && <span className="pill pill-fail">Null spike</span>}</>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="px-4 py-3 text-[12px] muted">Feed age is the time from the newest balance load before the filing to the filing time (expect {FEED_AGE_LIMIT_H} h or less). The null rate is for the snapshot the report actually used.</p>
      </Sheet>

      <Sheet exhibit="D.3" title="One-page summary for the examiner" right={<Powered>AI_COMPLETE</Powered>}>
        {!sum && !running && (
          <div className="flex items-center gap-3 flex-wrap">
            <button className="btn btn-ai" onClick={draft}><Sparkles className="w-4 h-4" />Draft the summary</button>
            <span className="text-[12.5px] text-2">AI_COMPLETE writes it from the facts on these four screens only, copying figures as given. A person reviews it before it goes anywhere.</span>
          </div>
        )}
        {running && <Reasoning kind="summarize" title="Drafting" steps={['Collecting inventory, access, lineage and check results', 'Building the fact pack (figures as display strings)', 'Drafting with AI_COMPLETE', 'Saving the draft to GOV.EVIDENCE_SUMMARIES']} />}
        {sumErr && <ErrorBox error={sumErr} />}
        {sum && (
          <div className="fade-up space-y-3">
            <div className="flex items-center gap-2 flex-wrap no-print">
              {sum.source === 'mock' ? <span className="pill pill-ai">Sample AI response</span> : <span className="pill pill-ai">AI-drafted · {sum.model}</span>}
              <SourceBadge s={sum} what="Summary" />
              <span className="ml-auto flex gap-2"><button className="btn btn-sm" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" />Print or save as PDF</button>
                <button className="btn btn-sm" onClick={download}><Download className="w-3.5 h-3.5" />Download Markdown</button></span>
            </div>
            <article className="rounded-md p-5" style={{ border: '1px solid var(--rule)', background: 'var(--paper)' }}>
              <div className="flex items-start justify-between gap-3 flex-wrap mb-3 pb-3 border-b" style={{ borderColor: 'var(--rule)' }}>
                <div><div className="exhibit">Evidence summary</div><div className="serif text-[18px] font-semibold">{e.bank} · data governance controls</div></div>
                <div className="text-right text-[12px] muted mono">as of {e.asOf}<br />drafted {fmtTs(sum.createdAt)}</div>
              </div>
              <Markdown text={sum.summary} />
              <p className="text-[11.5px] muted mt-4 pt-3 border-t" style={{ borderColor: 'var(--rule)' }}>Drafted by AI from synthetic data and reviewed by a person before use. Illustrative only; not a regulatory opinion.</p>
            </article>
            {sum.source === 'mock' && <p className="text-[11.5px] muted">This sample was captured from the setup state, before any fix you make in this session.</p>}
          </div>
        )}
      </Sheet>

      <div className="grid lg:grid-cols-2 gap-4">
        <Sheet exhibit="D.4" title="Recent measurements" right={<Powered>DATA_QUALITY_MONITORING_RESULTS</Powered>} pad={false}>
          <div className="scroller max-h-[340px] overflow-y-auto">
            <table className="tbl">
              <thead><tr><th>Measured (UTC)</th><th>Table</th><th>Metric</th><th className="text-right">Value</th></tr></thead>
              <tbody>
                {e.runs.map((x, i) => <tr key={i}><td className="mono text-[12px] whitespace-nowrap">{fmtTs(x.measured_at)}</td><td className="mono text-[12px]">{x.table}</td><td className="mono text-[12px]">{x.metric}</td><td className="mono text-right">{x.value ?? '—'}</td></tr>)}
                {e.runs.length === 0 && <tr><td colSpan={4} className="text-center py-6 muted">No measurements yet. Results appear about a minute after data changes.</td></tr>}
              </tbody>
            </table>
          </div>
        </Sheet>
        <Sheet exhibit="D.5" title="Remediation log" right={<Powered>GOV.REMEDIATION_LOG</Powered>} pad={false}>
          <div className="scroller max-h-[340px] overflow-y-auto">
            <table className="tbl">
              <thead><tr><th>When (UTC)</th><th>Action</th><th>Object</th><th>By</th></tr></thead>
              <tbody>
                {e.remediations.map((x, i) => <tr key={i}><td className="mono text-[12px] whitespace-nowrap">{fmtTs(x.ts)}</td><td className="text-[12.5px]">{x.action}<div className="mono text-[11px] muted break-all">{x.detail}</div></td><td className="mono text-[12px] break-all">{x.object_name}</td><td className="mono text-[12px]">{x.actor}</td></tr>)}
                {e.remediations.length === 0 && <tr><td colSpan={4} className="text-center py-6 muted"><FileText className="w-4 h-4 inline mr-1" />Nothing remediated yet. Fixes made on the Inventory and Who sees what screens are logged here.</td></tr>}
              </tbody>
            </table>
          </div>
        </Sheet>
      </div>
    </div>
  );
}
