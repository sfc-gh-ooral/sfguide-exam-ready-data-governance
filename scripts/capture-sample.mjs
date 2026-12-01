// Captures the bundled sample (lib/sample/data.json) from the running app in Live mode, so Sample
// mode shows exactly what Live mode computed, including classification results and the AI summary
// (labeled "Sample AI response") and their measured latency. Run after sql/setup.sql, with
// `npm run dev` using .env.local:   node scripts/capture-sample.mjs [http://localhost:3000]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:3000';
const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n').map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const call = async (op, ...args) => {
  const r = await fetch(`${BASE}/api/data`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, args }) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${op} ${JSON.stringify(args)}: ${j.error}`);
  const first = j.left ?? j;
  if (first.source !== 'snowflake' && !j.ok) throw new Error(`${op}: not live`);
  return j;
};
const ROLES = ['EGOV_COMPLIANCE_ROLE', 'EGOV_RISK_ROLE', 'EGOV_BRANCH_WEST_ROLE', 'EGOV_MARKETING_ROLE'];
const TABLES = ['RAW.RAW_CUSTOMERS', 'RAW.RAW_ACCOUNTS', 'RAW.RAW_BALANCES', 'RAW.RAW_TRANSACTIONS', 'CURATED.CUSTOMERS', 'CURATED.ACCOUNTS',
  'CURATED.DAILY_EXPOSURE', 'CURATED.ACCOUNT_ACTIVITY', 'REPORT.REPORT_FILINGS', 'REPORT.REPORT_LARGE_EXPOSURES'];

const out = { overview: await call('overview'), classify: {}, views: {}, viewsAfterRevoke: {} };
console.log('overview', out.overview.latencyMs, 'ms');
for (const t of TABLES) { out.classify[t] = await call('classify', t); console.log('classify', t, out.classify[t].latencyMs, 'ms'); }
for (const r of ROLES) { out.views[r] = (await call('compare', r, r)).left; console.log('view', r, out.views[r].latencyMs, 'ms'); }

const first = await call('lineage');
const base = Object.fromEntries(Object.entries(first).filter(([k]) => !["filingId", "group", "row", "contributors", "source", "role"].includes(k)));
out.lineage = { ...base, contributors: {} };
for (const f of first.filings) for (const r of first.report.length ? (await call('lineage', f.filing_id, first.report[0].counterparty_group)).report : []) {
  const l = await call('lineage', f.filing_id, r.counterparty_group);
  out.lineage.report = out.lineage.report.filter((x) => x.filing_id !== f.filing_id).concat(l.report);
  out.lineage.contributors[`${f.filing_id}|${r.counterparty_group}`] = { accounts: l.contributors.accounts, nullCollateral: l.contributors.nullCollateral, missing: l.contributors.missingCollateralEstimate };
}
console.log('lineage', Object.keys(out.lineage.contributors).length, 'figures');
out.accessHistory = await call('accessHistory'); console.log('access history', out.accessHistory.events.length, 'events', out.accessHistory.latencyMs, 'ms');
out.evidence = await call('evidence'); console.log('evidence', out.evidence.latencyMs, 'ms');
out.summary = await call('summarize'); console.log('summary', out.summary.latencyMs, 'ms');

// The remediation flow last, then put the grant back so the account is as setup left it.
await call('revokeGrant');
out.viewsAfterRevoke.EGOV_MARKETING_ROLE = (await call('compare', 'EGOV_MARKETING_ROLE', 'EGOV_MARKETING_ROLE')).left;
await call('restoreGrant');

// Never ship the account's user name in the sample.
const u = env.SNOWFLAKE_USERNAME;
const json = JSON.stringify(out).replaceAll(u.toUpperCase(), 'GOVERNANCE_ANALYST').replaceAll(u, 'governance_analyst');
mkdirSync('lib/sample', { recursive: true });
writeFileSync('lib/sample/data.json', json);
console.log('wrote lib/sample/data.json', (json.length / 1024).toFixed(0), 'KB');
