// Sample mode: lib/sample/data.json, captured from a live run of sql/setup.sql (scripts/capture-sample.mjs).
// Classification and AI outputs are the ones Snowflake returned in that run; every screen labels the
// AI text "Sample AI response". Fixes (tagging a column, revoking a grant) are kept in memory for the session.
import raw from './sample/data.json';
import type { EgovData } from './egov-data';
import { buildFindings, contributors } from './rules';
import { SAMPLE_DELAY_MS, jitter } from './sample-timing';
import type { AccessHistory, ClassifyResult, Evidence, Lineage, Overview, Remediation, RoleView, Summary } from './types';

interface Sample {
  overview: Overview;
  classify: Record<string, ClassifyResult>;
  views: Record<string, RoleView>;              // per persona role, as set up
  viewsAfterRevoke: Record<string, RoleView>;   // EGOV_MARKETING_ROLE after the revoke
  lineage: Omit<Lineage, 'filingId' | 'group' | 'row' | 'report' | 'contributors' | 'source' | 'role' | 'latencyMs'> & { report: Lineage['report']; latencyMs: number;
    contributors: Record<string, { accounts: number; nullCollateral: number; missing: number }> };
  accessHistory: AccessHistory;
  evidence: Evidence;
  summary: Summary;
}
const S = raw as unknown as Sample;
const ACTOR = 'SAMPLE_USER';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mock = { source: 'mock' as const };

const tagged = new Map<string, string>(); // TABLE.COLUMN -> PII_TYPE set in this session
let revoked = false;
const log: Remediation[] = [];
const note = (action: string, object_name: string, detail: string) => log.unshift({ action, object_name, detail, actor: ACTOR, ts: new Date().toISOString().slice(0, 19) });

function overviewNow(): Overview {
  const o = S.overview;
  const columns = o.columns.map((c) => {
    const t = tagged.get(`${c.table}.${c.column}`);
    return t ? { ...c, pii_type: t, masking_policy: c.data_type === 'DATE' ? 'MASK_PII_DATE' : 'MASK_PII_STRING', status: 'Protected' as const } : c;
  });
  const personas = o.personas.map((p) => (p.role_name === 'EGOV_MARKETING_ROLE' && revoked ? { ...p, sees_unmasked_tax_id: false, finding: null } : p));
  const sens = columns.filter((c) => c.status !== 'Not sensitive');
  const cats = new Map<string, { protected: number; unprotected: number }>();
  for (const c of sens) {
    const k = c.semantic_category ?? c.pii_type ?? 'OTHER';
    const v = cats.get(k) ?? { protected: 0, unprotected: 0 };
    if (c.status === 'Protected') v.protected++; else v.unprotected++;
    cats.set(k, v);
  }
  const findings = buildFindings({ columns, personas }, S.evidence.filings, S.lineage.report);
  return { ...o, ...mock, columns, personas, findings,
    byCategory: [...cats.entries()].map(([category, v]) => ({ category, ...v })).sort((a, b) => (b.protected + b.unprotected) - (a.protected + a.unprotected) || a.category.localeCompare(b.category)),
    kpis: { ...o.kpis, protected: sens.filter((c) => c.status === 'Protected').length, unprotected: sens.filter((c) => c.status === 'Unprotected').length,
      overGranted: personas.filter((p) => p.finding).length } };
}

const view = (role: string): RoleView => ({ ...(role === 'EGOV_MARKETING_ROLE' && revoked ? S.viewsAfterRevoke[role] : S.views[role]), ...mock });

export const mockData: EgovData = {
  async overview() { await wait(350); return overviewNow(); },
  async classify(table) {
    await wait(jitter(SAMPLE_DELAY_MS.classify));
    const c = S.classify[table];
    if (!c) throw new Error('No sample classification for this table');
    return { ...c, ...mock };
  },
  async protect(table, column, piiType) {
    await wait(900);
    tagged.set(`${table}.${column}`, piiType);
    note('Set PII_TYPE tag (tag-based masking applies)', `${table}.${column}`, `PII_TYPE = ${piiType}`);
    return { ok: true };
  },
  async unprotect(table, column) {
    await wait(700);
    tagged.delete(`${table}.${column}`);
    note('Removed PII_TYPE tag (reset for the example)', `${table}.${column}`, 'Masking no longer applies');
    return { ok: true };
  },
  async compare(left, right) {
    await wait(jitter(SAMPLE_DELAY_MS.compare));
    if (!S.views[left] || !S.views[right]) throw new Error('Unknown role');
    return { left: view(left), right: view(right) };
  },
  async revokeGrant() { await wait(900); revoked = true; note('Revoked inherited role', 'EGOV_MARKETING_ROLE', 'REVOKE ROLE EGOV_COMPLIANCE_ROLE FROM ROLE EGOV_MARKETING_ROLE'); return { ok: true }; },
  async restoreGrant() { await wait(700); revoked = false; note('Restored inherited role (reset for the example)', 'EGOV_MARKETING_ROLE', 'GRANT ROLE EGOV_COMPLIANCE_ROLE TO ROLE EGOV_MARKETING_ROLE'); return { ok: true }; },
  async lineage(fid, grp) {
    // Arguments arrive as null through JSON, so defaults are applied here.
    const filingId = fid || 'LE-2026-11-20', group = grp || 'Varnell Holdings';
    await wait(500);
    const L = S.lineage;
    const report = L.report.filter((r) => r.filing_id === filingId);
    const row = report.find((r) => r.counterparty_group === group);
    const c = L.contributors[`${filingId}|${group}`];
    if (!row || !c) throw new Error('Report figure not found');
    return { ...mock, filings: L.filings, edges: L.edges, nullByDay: L.nullByDay, filingId, group, report, row, contributors: contributors(row, c.accounts, c.nullCollateral, c.missing) };
  },
  async accessHistory() { await wait(jitter(SAMPLE_DELAY_MS.access)); return { ...S.accessHistory, ...mock }; },
  async evidence() {
    await wait(450);
    const o = overviewNow();
    const sens = o.columns.filter((c) => c.status !== 'Not sensitive');
    return { ...S.evidence, ...mock, remediations: [...log, ...S.evidence.remediations],
      coverage: { ...S.evidence.coverage, protected: sens.filter((c) => c.status === 'Protected').length, personasMatching: o.personas.filter((p) => !p.finding).length } };
  },
  async summarize() { await wait(jitter(SAMPLE_DELAY_MS.summarize)); return { ...S.summary, ...mock }; },
};
