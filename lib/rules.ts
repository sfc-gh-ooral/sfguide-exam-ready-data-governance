// Rules shared by Sample and Live mode: column status, masking detection, findings, and the
// fact pack and prompt for the AI evidence summary.
import type { Evidence, FilingCheck, Finding, InventoryColumn, Lineage, Overview, ReportRow } from './types';

export const ALLOWED_TABLES = [
  'RAW.RAW_CUSTOMERS', 'RAW.RAW_ACCOUNTS', 'RAW.RAW_BALANCES', 'RAW.RAW_TRANSACTIONS',
  'CURATED.CUSTOMERS', 'CURATED.ACCOUNTS', 'CURATED.DAILY_EXPOSURE', 'CURATED.ACCOUNT_ACTIVITY',
  'REPORT.REPORT_FILINGS', 'REPORT.REPORT_LARGE_EXPOSURES',
];
export const PERSONA_ROLES = ['EGOV_COMPLIANCE_ROLE', 'EGOV_RISK_ROLE', 'EGOV_BRANCH_WEST_ROLE', 'EGOV_MARKETING_ROLE'];
export const THRESHOLD_PCT = 10;
export const FEED_AGE_LIMIT_H = 24;
export const NULL_LIMIT_PCT = 2;

/** Sensitive = classification found a semantic category, or the column carries the PII_TYPE tag. Protected = a masking policy applies. */
export function columnStatus(c: Pick<InventoryColumn, 'semantic_category' | 'pii_type' | 'masking_policy'>): InventoryColumn['status'] {
  if (!c.semantic_category && !c.pii_type) return 'Not sensitive';
  return c.masking_policy ? 'Protected' : 'Unprotected';
}

/** Which columns in a result came back masked, from the masking policy's output formats. */
export function maskedColumns(rows: Record<string, string | null>[]): Record<string, boolean> {
  const all = (f: (v: string) => boolean, col: string) => rows.length > 0 && rows.every((r) => r[col] != null && f(String(r[col])));
  return {
    full_name: all((v) => v === '********', 'full_name'),
    ssn: all((v) => v.startsWith('***-**-'), 'ssn'),
    dob: all((v) => v.endsWith('-01-01'), 'dob'),
    email: all((v) => v.startsWith('*****@'), 'email'),
  };
}

export const money = (n: number) => `$${(n / 1e6).toFixed(1)}M`;
export const pct = (n: number) => `${n.toFixed(2)}%`;

export function contributors(row: ReportRow, accounts: number, nullCollateral: number, missing: number) {
  const net = row.net_exposure - missing;
  const tier1 = row.pct_of_tier1 > 0 ? (row.net_exposure / row.pct_of_tier1) * 100 : 0;
  return { accounts, nullCollateral, missingCollateralEstimate: Math.round(missing * 100) / 100, netIfCollateralCarried: Math.round(net * 100) / 100,
    pctIfCarried: tier1 ? Math.round((net / tier1) * 10000) / 100 : 0 };
}

/** The open findings, one per planted story, derived from what the screens show. */
export function buildFindings(o: Pick<Overview, 'columns' | 'personas'>, filings: FilingCheck[], report: ReportRow[]): Finding[] {
  const out: Finding[] = [];
  for (const c of o.columns.filter((x) => x.status === 'Unprotected'))
    out.push({ id: `col-${c.table}.${c.column}`, story: 1, severity: 'High', href: `/?column=${encodeURIComponent(`${c.table}.${c.column}`)}`,
      title: `${c.table}.${c.column} is classified ${c.semantic_category ?? 'sensitive'} but has no protection tag`,
      detail: 'Classification found personal data, but no PII_TYPE tag is set, so tag-based masking does not apply.' });
  for (const p of o.personas.filter((x) => x.finding))
    out.push({ id: `role-${p.role_name}`, story: 2, severity: 'High', href: `/access?left=EGOV_RISK_ROLE&right=${p.role_name}`,
      title: `${p.role_name} sees unmasked tax IDs`, detail: `${p.persona}: the access policy allows masked values only.` });
  for (const f of filings.filter((x) => x.collateral_null_pct >= NULL_LIMIT_PCT)) {
    const top = report.filter((r) => r.filing_id === f.filing_id && r.above_threshold).sort((a, b) => b.net_exposure - a.net_exposure)[0];
    out.push({ id: `null-${f.filing_id}`, story: 3, severity: 'High', href: `/lineage?filing=${f.filing_id}${top ? `&group=${encodeURIComponent(top.counterparty_group)}` : ''}`,
      title: `${f.filing_id} used a snapshot with ${pct(f.collateral_null_pct)} missing collateral`,
      detail: top ? `${top.counterparty_group} was reported at ${pct(top.pct_of_tier1)} of Tier 1 capital, above the ${THRESHOLD_PCT}% threshold.` : 'Net exposure is overstated where collateral is missing.' });
  }
  for (const f of filings.filter((x) => x.feed_age_hours > FEED_AGE_LIMIT_H))
    out.push({ id: `fresh-${f.filing_id}`, story: 4, severity: 'Medium', href: `/evidence#filings`,
      title: `${f.filing_id} was filed on a ${f.feed_age_hours.toFixed(1)}-hour-old balance feed`,
      detail: `The ${f.reporting_date} snapshot had not loaded by the filing time, so the report used ${f.source_snapshot_date}.` });
  return out;
}

/** Facts for the AI summary, as display strings to copy verbatim. */
export function factPack(o: Overview, e: Evidence, l: Lineage) {
  const v = e.expectations.filter((x) => x.violated);
  return {
    bank: o.bank, as_of: o.asOf,
    inventory: `${o.kpis.sensitive} sensitive columns found by classification or tagged PII; ${o.kpis.protected} masked by tag-based masking; ${o.kpis.unprotected} unprotected (${o.columns.filter((c) => c.status === 'Unprotected').map((c) => `${c.table}.${c.column} classified ${c.semantic_category}`).join('; ') || 'none'}).`,
    row_access: `Row access policy REGION_RAP on ${o.kpis.tablesWithRap} of ${o.kpis.tables} tables (the curated customer, account and exposure tables).`,
    roles: o.personas.map((p) => `${p.role_name} (${p.persona}): policy ${p.may_see_unmasked_pii ? 'allows' : 'does not allow'} unmasked PII; observed ${p.sees_unmasked_tax_id ? 'unmasked' : 'masked'} tax IDs; ${p.visible_customers.toLocaleString('en-US')} customer rows visible${p.finding ? ' -- FINDING: over-granted' : ''}.`),
    lineage: `${l.row.filing_id} reported ${l.row.counterparty_group} net exposure ${money(l.row.net_exposure)} (${pct(l.row.pct_of_tier1)} of Tier 1). Column lineage: ${[...new Set(l.edges.filter((x) => x.distance <= 2).map((x) => `${x.source}.${x.source_column}`))].join(', ')}. In the ${l.row.source_snapshot_date} snapshot, ${l.contributors.nullCollateral} of ${l.contributors.accounts} accounts had no collateral value; carrying forward the last reported collateral gives about ${money(l.contributors.netIfCollateralCarried)} (${pct(l.contributors.pctIfCarried)}).`,
    flagged_filings: e.filings.filter((f) => f.feed_age_hours > FEED_AGE_LIMIT_H || f.collateral_null_pct >= NULL_LIMIT_PCT).map((f) => `${f.filing_id}: ${[
      f.feed_age_hours > FEED_AGE_LIMIT_H ? `freshness check failed (balance feed ${f.feed_age_hours.toFixed(1)} h old at filing; the ${f.reporting_date} snapshot had not loaded, so ${f.source_snapshot_date} was used)` : '',
      f.collateral_null_pct >= NULL_LIMIT_PCT ? `null check failed (${pct(f.collateral_null_pct)} of collateral values missing in the snapshot used)` : ''].filter(Boolean).join('; ')}`),
    filings: e.filings.map((f) => `${f.filing_id}: feed age at filing ${f.feed_age_hours.toFixed(1)} h (limit ${FEED_AGE_LIMIT_H} h); collateral null rate ${pct(f.collateral_null_pct)} (limit ${NULL_LIMIT_PCT}%); snapshot used ${f.source_snapshot_date}.`),
    expectations: `${e.expectations.length} data metric expectations evaluated; ${v.length} violated: ${v.map((x) => `${x.table} ${x.metric} ${x.expectation} (value ${x.value})`).join('; ') || 'none'}.`,
    remediations: e.remediations.length ? e.remediations.map((r) => `${r.ts.slice(0, 16).replace('T', ' ')} ${r.action} on ${r.object_name}`) : ['None recorded yet.'],
  };
}

export function summarizePrompt(facts: ReturnType<typeof factPack>) {
  return `You draft an evidence summary that a bank's compliance team gives a bank examiner about data governance controls.
Write it in Markdown, under 340 words. Start directly with "## Scope" (no title), then "## Controls in place", "## Findings", "## Remediation and next steps".
Rules: use only the facts below; copy every number, name and object exactly as written; do not compute new figures; do not say the bank is compliant or give a regulatory opinion; do not name any real company, regulator, vendor or person; refer to objects by the names given. Findings are a numbered list with one item for each of: the unprotected column, each over-granted role, and each flagged filing (keep the two filing findings separate); each item says which evidence shows it.

Facts (as of ${facts.as_of}, ${facts.bank}, synthetic data):
- Inventory: ${facts.inventory}
- Row access: ${facts.row_access}
- Roles: ${facts.roles.join(' | ')}
- Lineage: ${facts.lineage}
- Filing checks: ${facts.filings.join(' | ')}
- Flagged filings: ${facts.flagged_filings.join(' | ') || 'none'}
- Data metric expectations: ${facts.expectations}
- Remediation log: ${facts.remediations.join(' | ')}`;
}
